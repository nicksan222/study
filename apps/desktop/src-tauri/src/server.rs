//! Owns the Bun server process and its loopback transport.
use crate::transport::{Connection, NativeError};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, Command},
    sync::Mutex,
};

/// The line the server prints on stdout once it accepts connections.
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Readiness {
    url: url::Url,
}

pub struct Server {
    child: Mutex<Option<Child>>,
    pub connection: Connection,
}
impl Server {
    /// Runs `src/main.ts` from the server package directory, which owns its TypeScript settings.
    pub async fn start(bun: &Path, directory: &Path, database: &Path) -> Result<Self, NativeError> {
        let mut child = Command::new(bun)
            .arg("src/main.ts")
            .current_dir(directory)
            .env("STUDY_DATABASE", database)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| NativeError::internal(format!("cannot launch server: {e}")))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| NativeError::internal("server stdout unavailable"))?;
        let mut lines = BufReader::new(stdout).lines();
        let ready = tokio::time::timeout(Duration::from_secs(30), lines.next_line())
            .await
            .map_err(|_| NativeError::internal("server readiness timed out"))??
            .ok_or_else(|| NativeError::internal("server exited before readiness"))?;
        let Readiness { url } = serde_json::from_str(&ready)
            .map_err(|e| NativeError::internal(format!("invalid server readiness: {e}")))?;
        if url.scheme() != "http"
            || url.host_str() != Some("127.0.0.1")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_none()
            || url.path() != "/"
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(NativeError::internal("server URL must be loopback HTTP"));
        }
        let base_url = url.as_str().trim_end_matches('/').to_owned();
        tokio::spawn(async move {
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::warn!(%line, "unexpected server stdout");
            }
        });
        Ok(Self {
            child: Mutex::new(Some(child)),
            connection: Connection { base_url },
        })
    }
    pub async fn shutdown(&self) -> Result<(), NativeError> {
        let mut guard = self.child.lock().await;
        if let Some(mut child) = guard.take() {
            drop(child.stdin.take());
            match tokio::time::timeout(Duration::from_secs(15), child.wait()).await {
                Ok(Ok(status)) if status.success() => (),
                Ok(Ok(status)) => {
                    return Err(NativeError::internal(format!("server exited: {status}")));
                }
                Ok(Err(e)) => return Err(e.into()),
                Err(_) => {
                    child.kill().await?;
                    child.wait().await?;
                    return Err(NativeError::internal("server shutdown timed out"));
                }
            }
        }
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[tokio::test]
    async fn process_starts_without_token_and_exits_after_stdin_closes() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("src/main.ts");
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        std::fs::write(
            &script,
            "test -z \"${STUDY_SERVER_TOKEN+x}\" || exit 1\nprintf '{\"url\":\"http://127.0.0.1:4321/\"}\\n'\ncat >/dev/null\n",
        )
        .unwrap();
        let server = Server::start("/bin/sh".as_ref(), dir.path(), &dir.path().join("db"))
            .await
            .unwrap();
        // Discovery exposes only the loopback URL, without its trailing slash.
        assert_eq!(
            serde_json::to_value(&server.connection).unwrap(),
            serde_json::json!({ "baseUrl": "http://127.0.0.1:4321" })
        );
        server.shutdown().await.unwrap();
    }
    #[tokio::test]
    async fn process_rejects_invalid_readiness() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("src/main.ts");
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        for readiness in [
            r#"{"url":"http://example.com:4321"}"#,
            r#"{"url":"http://user@127.0.0.1:4321"}"#,
            r#"{"url":"http://127.0.0.1:4321","extra":true}"#,
        ] {
            std::fs::write(&script, format!("echo '{readiness}'\n")).unwrap();
            assert!(
                Server::start("/bin/sh".as_ref(), dir.path(), &dir.path().join("db"))
                    .await
                    .is_err()
            );
        }
    }
}
