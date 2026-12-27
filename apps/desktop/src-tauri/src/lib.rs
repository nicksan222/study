//! Native window hosting the shared web app and its private TypeScript server.
mod diagnostics;
mod logging;
mod microphone;
mod server;
mod sign_in;
#[cfg(target_os = "linux")]
mod single_instance;
mod transport;
mod update_menu;
mod updater;
use std::path::PathBuf;
use tauri::Manager as _;
use transport::NativeError;

#[tauri::command]
fn server_connection(server: tauri::State<'_, server::Server>) -> transport::Connection {
    server.connection.clone()
}
/// Records that the rendered client received its first healthy live RPC snapshot.
#[tauri::command]
fn report_server_connected() {
    tracing::info!("WebView received a healthy server snapshot");
}
/// Returns a bounded snapshot of the canonical desktop diagnostic log.
#[tauri::command]
async fn diagnostic_log(app: tauri::AppHandle) -> Result<String, NativeError> {
    let data = app.path().app_data_dir()?;
    Ok(diagnostics::recent(&data.join(diagnostics::FILE))?)
}
/// A path from the environment, for development and tests, or the packaged default.
fn path_override(name: &str, default: impl FnOnce() -> PathBuf) -> PathBuf {
    std::env::var_os(name).map_or_else(default, PathBuf::from)
}
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(feature = "desktop-e2e")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    #[cfg(target_os = "linux")]
    let single_instance = single_instance::init(show_main_window);
    #[cfg(not(target_os = "linux"))]
    let single_instance = tauri_plugin_single_instance::init(|app, _, _| show_main_window(app));

    let result = builder
        .on_menu_event(update_menu::on_menu_event)
        .on_permission_request(microphone::permission)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::PendingUpdate::default())
        .plugin(single_instance)
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            logging::install(&data);
            let resources = app.path().resource_dir()?;
            let bun = path_override("STUDY_BUN_PATH", || {
                if cfg!(debug_assertions) {
                    "bun".into()
                } else {
                    resources.join(if cfg!(windows) { "bun.exe" } else { "bun" })
                }
            });
            let directory = path_override("STUDY_SERVER_DIR", || {
                if cfg!(debug_assertions) {
                    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../packages/server")
                } else {
                    resources.join("server/packages/server")
                }
            });
            let database = path_override("STUDY_DATABASE", || data.join("study.sqlite"));
            let server =
                tauri::async_runtime::block_on(server::Server::start(&bun, &directory, &database))
                    .map_err(|e| std::io::Error::other(e.message))?;
            tracing::info!("private server is ready");
            app.manage(server);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            server_connection,
            report_server_connected,
            diagnostic_log,
            sign_in::open_sign_in_page,
            update_menu::set_desktop_update_menu,
            updater::desktop_update_status,
            updater::check_for_update,
            updater::install_update
        ])
        .build(tauri::generate_context!());
    match result {
        Ok(application) => application.run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                tauri::async_runtime::block_on(shutdown_server(app));
            }
        }),
        Err(error) => {
            tracing::error!(%error, "desktop failed");
            std::process::exit(1);
        }
    }
}

async fn shutdown_server(app: &tauri::AppHandle) {
    if let Err(error) = app.state::<server::Server>().shutdown().await {
        tracing::error!(message=%error.message, "server shutdown failed");
    }
}
