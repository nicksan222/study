//! Signed desktop updates; only an update checked by the native shell can be installed.
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use tauri_plugin_updater::UpdaterExt as _;

use crate::transport::NativeError;

#[derive(Default)]
pub struct PendingUpdate {
    update: tokio::sync::Mutex<Option<tauri_plugin_updater::Update>>,
    shutdown_started: Arc<AtomicBool>,
}

#[derive(serde::Serialize)]
pub struct UpdateStatus {
    version: String,
    pub(crate) supported: bool,
}

#[tauri::command]
pub fn desktop_update_status(app: tauri::AppHandle) -> UpdateStatus {
    let key = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(serde_json::Value::as_str);
    let supported = updater_supported(cfg!(debug_assertions), key);
    UpdateStatus {
        version: app.package_info().version.to_string(),
        supported,
    }
}

fn updater_supported(debug: bool, key: Option<&str>) -> bool {
    !debug && key.is_some_and(|key| !key.is_empty())
}

#[tauri::command]
pub async fn check_for_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<Option<String>, NativeError> {
    let mut update = pending.update.lock().await;
    // A failed check retains the previous checked update; unsupported builds clear it.
    *update = if desktop_update_status(app.clone()).supported {
        check(app, pending.shutdown_started.clone()).await?
    } else {
        None
    };
    Ok(update.as_ref().map(|update| update.version.clone()))
}

async fn check(
    app: tauri::AppHandle,
    shutdown_started: Arc<AtomicBool>,
) -> Result<Option<tauri_plugin_updater::Update>, NativeError> {
    shutdown_started.store(false, Ordering::Release);
    let handle = app.clone();
    let updater = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(30 * 60))
        .on_before_exit(move || {
            shutdown_started.store(true, Ordering::Release);
            tauri::async_runtime::block_on(crate::shutdown_server(&handle));
            handle.cleanup_before_exit();
        })
        .build()
        .map_err(update_error)?;
    tokio::time::timeout(std::time::Duration::from_secs(30), updater.check())
        .await?
        .map_err(update_error)
}

#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
    expected_version: String,
) -> Result<(), NativeError> {
    install_checked(
        &pending.update,
        &expected_version,
        |update| update.version.as_str(),
        async |update: tauri_plugin_updater::Update| {
            let bytes = update
                .download(|_, _| {}, || {})
                .await
                .map_err(update_error)?;
            // Windows invokes its synchronous pre-exit callback during installation.
            // Keep the async runtime available while that callback waits for server shutdown.
            tauri::async_runtime::spawn_blocking(move || update.install(bytes))
                .await?
                .map_err(update_error)
        },
        async || crate::shutdown_server(&app).await,
        || app.restart(),
        || cfg!(windows) && pending.shutdown_started.load(Ordering::Acquire),
    )
    .await
}

/// Downloads and installs the checked update, then stops the server and restarts.
/// The checked update stays locked until installation finishes and is kept on failure,
/// so a failed download or install can be retried.
async fn install_checked<U: Clone>(
    pending: &tokio::sync::Mutex<Option<U>>,
    expected: &str,
    version: impl Fn(&U) -> &str,
    install: impl AsyncFnOnce(U) -> Result<(), NativeError>,
    shutdown: impl AsyncFnOnce(),
    restart: impl FnOnce(),
    restart_after_failure: impl FnOnce() -> bool,
) -> Result<(), NativeError> {
    let checked = pending
        .try_lock()
        .map_err(|_| NativeError::internal("update operation already in progress"))?;
    let update = checked
        .as_ref()
        .ok_or_else(|| NativeError::internal("no checked update"))?;
    // Reject stale notice actions before downloading or stopping the private server.
    if version(update) != expected {
        return Err(NativeError::internal(
            "announced update is no longer pending",
        ));
    }
    if let Err(error) = install(update.clone()).await {
        if restart_after_failure() {
            restart();
        }
        return Err(error);
    }
    shutdown().await;
    restart();
    Ok(())
}

fn update_error(error: tauri_plugin_updater::Error) -> NativeError {
    tracing::warn!(%error, "desktop update failed");
    error.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn support_requires_a_release_build_and_public_key() {
        assert!(!updater_supported(true, Some("key")));
        assert!(!updater_supported(false, None));
        assert!(!updater_supported(false, Some("")));
        assert!(updater_supported(false, Some("key")));
    }

    /// Runs an installation whose steps record their calls and fail as asked.
    async fn install(
        pending: &tokio::sync::Mutex<Option<String>>,
        expected: &str,
        fail: Option<&'static str>,
        restart_after_failure: bool,
    ) -> (Result<(), NativeError>, Vec<&'static str>) {
        let calls = std::cell::RefCell::new(Vec::new());
        let record = |call| {
            calls.borrow_mut().push(call);
            if fail == Some(call) {
                Err(NativeError::internal(call))
            } else {
                Ok(())
            }
        };
        let result = install_checked(
            pending,
            expected,
            String::as_str,
            async |_| {
                record("download")?;
                record("install")
            },
            async || record("shutdown").unwrap(),
            || record("restart").unwrap(),
            || restart_after_failure,
        )
        .await;
        (result, calls.into_inner())
    }

    #[tokio::test]
    async fn installation_rejects_missing_stale_and_concurrent_requests() {
        let pending = tokio::sync::Mutex::new(None::<String>);
        assert!(install(&pending, "1", None, false).await.0.is_err());
        *pending.lock().await = Some("2".into());
        for expected in ["1", ""] {
            let (result, calls) = install(&pending, expected, None, false).await;
            assert!(result.is_err() && calls.is_empty());
        }
        let held = pending.lock().await;
        let (result, calls) = install(&pending, "2", None, false).await;
        assert!(result.is_err() && calls.is_empty());
        drop(held);
    }

    #[tokio::test]
    async fn failed_download_or_install_stays_retryable_and_success_shuts_down_before_restart() {
        let pending = tokio::sync::Mutex::new(Some("1".to_string()));
        let (result, calls) = install(&pending, "1", Some("download"), false).await;
        assert!(result.is_err());
        assert_eq!(calls, ["download"]);
        let (result, calls) = install(&pending, "1", Some("install"), false).await;
        assert!(result.is_err());
        assert_eq!(calls, ["download", "install"]);
        let (result, calls) = install(&pending, "1", None, false).await;
        result.unwrap();
        assert_eq!(calls, ["download", "install", "shutdown", "restart"]);
    }

    #[tokio::test]
    async fn failed_windows_install_restarts_if_callback_already_shut_down() {
        let pending = tokio::sync::Mutex::new(Some("1".to_string()));
        let (result, calls) = install(&pending, "1", Some("install"), true).await;
        assert!(result.is_err());
        assert_eq!(calls, ["download", "install", "restart"]);
    }
}

#[cfg(test)]
#[path = "updater_tests.rs"]
mod integration_tests;
