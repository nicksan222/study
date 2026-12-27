//! Keeps one Study running per Linux session, over D-Bus.
//!
//! `tauri-plugin-single-instance` still builds on zbus 5, which any program on the session bus
//! can stop from answering (RUSTSEC-2026-0724), so Linux has its own implementation. The bus
//! name, path and method are the plugin's, so either one recognizes a copy that runs the other.
use tauri::{
    AppHandle, Manager as _, Runtime,
    async_runtime::block_on,
    plugin::{self, TauriPlugin},
};
use zbus::{Connection, connection::Builder, interface};

struct Instance<F> {
    launched: F,
}

#[interface(name = "org.SingleInstance.DBus")]
impl<F: Fn() + Send + Sync + 'static> Instance<F> {
    /// Another launch sends its arguments and directory; Study only comes to the front.
    fn execute_callback(&self, _arguments: Vec<String>, _directory: String) {
        (self.launched)();
    }
}

/// Holds the bus name until it is dropped, which a restart does before it starts the new process.
struct InstanceLock {
    connection: Connection,
    name: String,
}

impl tauri::Resource for InstanceLock {}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        let _ = block_on(self.connection.release_name(self.name.as_str()));
    }
}

enum Claim {
    First(InstanceLock),
    AlreadyRunning,
}

/// Takes the name, or tells the Study that has it about this launch.
async fn claim(
    bus: impl Fn() -> Builder<'static>,
    identifier: &str,
    launched: impl Fn() + Send + Sync + 'static,
) -> zbus::Result<Claim> {
    let name = format!("{identifier}.SingleInstance");
    let path = format!("/{}", name.replace('.', "/").replace('-', "_"));
    let first = bus()
        .name(name.clone())
        .replace_existing_names(false)
        .allow_name_replacements(false)
        .serve_at(path.clone(), Instance { launched })
        .build()
        .await;
    match first {
        Ok(connection) => Ok(Claim::First(InstanceLock { connection, name })),
        Err(zbus::Error::NameTaken) => {
            let arguments: Vec<_> = std::env::args_os()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect();
            let directory = std::env::current_dir().unwrap_or_default();
            bus()
                .build()
                .await?
                .call_method(
                    Some(name.as_str()),
                    path.as_str(),
                    Some("org.SingleInstance.DBus"),
                    "ExecuteCallback",
                    &(arguments, directory.to_string_lossy().as_ref()),
                )
                .await?;
            Ok(Claim::AlreadyRunning)
        }
        Err(error) => Err(error),
    }
}

/// Runs `launched` in the first Study each time another one starts, and ends the other one.
pub fn init<R: Runtime>(launched: fn(&AppHandle<R>)) -> TauriPlugin<R> {
    plugin::Builder::new("single-instance")
        .setup(move |app, _| {
            let handle = app.clone();
            let identifier = &app.config().identifier;
            match block_on(claim(Builder::session, identifier, move || {
                launched(&handle);
            })) {
                Ok(Claim::First(lock)) => {
                    app.resources_table().add(lock);
                }
                Ok(Claim::AlreadyRunning) => {
                    app.cleanup_before_exit();
                    std::process::exit(0);
                }
                // Without a session bus there is no way to find another Study.
                Err(error) => tracing::warn!(%error, "cannot look for another running Study"),
            }
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::{Claim, InstanceLock, claim};
    use std::io::{BufRead as _, BufReader, Write as _};
    use std::os::unix::{fs::MetadataExt as _, net::UnixStream};
    use std::process::{Child, Command, Stdio};
    use tauri::async_runtime::block_on;
    use tokio::sync::mpsc;
    use zbus::{connection::Builder, message::Message};

    const IDENTIFIER: &str = "io.github.nicksan222.Study";
    const NAME: &str = "io.github.nicksan222.Study.SingleInstance";
    const PATH: &str = "/io/github/nicksan222/Study/SingleInstance";

    /// A private session bus.
    struct Bus {
        daemon: Child,
        address: String,
        directory: tempfile::TempDir,
    }

    impl Bus {
        fn start() -> Self {
            let directory = tempfile::tempdir().unwrap();
            let mut daemon = Command::new("dbus-daemon")
                .args(["--session", "--nofork", "--print-address"])
                .arg(format!(
                    "--address=unix:path={}",
                    directory.path().join("bus").display()
                ))
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            let mut address = String::new();
            BufReader::new(daemon.stdout.as_mut().unwrap())
                .read_line(&mut address)
                .unwrap();
            Self {
                daemon,
                address: address.trim().to_owned(),
                directory,
            }
        }

        fn launch(&self, launched: &mpsc::UnboundedSender<()>) -> Claim {
            let launched = launched.clone();
            let address = self.address.clone();
            block_on(claim(
                move || Builder::address(address.as_str()),
                IDENTIFIER,
                move || launched.send(()).unwrap(),
            ))
            .unwrap()
        }

        fn launch_first(&self, launched: &mpsc::UnboundedSender<()>) -> InstanceLock {
            match self.launch(launched) {
                Claim::First(lock) => lock,
                Claim::AlreadyRunning => panic!("another instance holds the name"),
            }
        }

        /// Sends messages as they are, which a zbus connection would not.
        fn send_raw(&self, messages: &[Vec<u8>]) -> UnixStream {
            let mut stream = UnixStream::connect(self.directory.path().join("bus")).unwrap();
            let user: String = std::fs::metadata(self.directory.path())
                .unwrap()
                .uid()
                .to_string()
                .bytes()
                .map(|digit| format!("{digit:02x}"))
                .collect();
            write!(stream, "\0AUTH EXTERNAL {user}\r\n").unwrap();
            let mut reply = String::new();
            BufReader::new(&stream).read_line(&mut reply).unwrap();
            assert!(reply.starts_with("OK "), "{reply}");
            stream.write_all(b"BEGIN\r\n").unwrap();
            for message in messages {
                stream.write_all(message).unwrap();
            }
            stream
        }
    }

    impl Drop for Bus {
        fn drop(&mut self) {
            let _ = self.daemon.kill();
            let _ = self.daemon.wait();
        }
    }

    #[test]
    fn a_second_launch_brings_the_first_to_the_front() {
        let bus = Bus::start();
        let (launched, mut launches) = mpsc::unbounded_channel();
        let _first = bus.launch_first(&launched);

        assert!(matches!(bus.launch(&launched), Claim::AlreadyRunning));
        block_on(launches.recv()).unwrap();
    }

    #[test]
    fn a_released_name_is_free_for_the_next_launch() {
        let bus = Bus::start();
        let (launched, _launches) = mpsc::unbounded_channel();
        let first = bus.launch_first(&launched);

        // A message still being handled keeps the connection open.
        let _open = first.connection.clone();
        drop(first);
        bus.launch_first(&launched);
    }

    #[test]
    fn a_message_with_an_unknown_flag_leaves_study_listening() {
        let bus = Bus::start();
        let (launched, mut launches) = mpsc::unbounded_channel();
        let first = bus.launch_first(&launched);
        let hello = Message::method_call("/org/freedesktop/DBus", "Hello")
            .destination("org.freedesktop.DBus")
            .interface("org.freedesktop.DBus")
            .build(&())
            .unwrap();
        let call = Message::method_call(PATH, "ExecuteCallback")
            .destination(NAME)
            .interface("org.SingleInstance.DBus")
            .build(&(Vec::<String>::new(), ""))
            .unwrap();
        let mut unknown_flag = call.data().to_vec();
        unknown_flag[2] |= 0x80;

        let _peer = bus.send_raw(&[hello.data().to_vec(), unknown_flag]);
        block_on(async {
            tokio::select! {
                launch = launches.recv() => launch.unwrap(),
                () = first.connection.closed() => panic!("the message ended the connection"),
            }
        });
        assert!(matches!(bus.launch(&launched), Claim::AlreadyRunning));
    }
}
