//! Logs and panic backtraces remain available after a desktop process exits.
use crate::diagnostics::{DiagnosticLog, FILE, KEPT_LINES};
use std::{backtrace::Backtrace, sync::Mutex};
use tracing_subscriber::{EnvFilter, fmt, prelude::*};
pub fn install(data: &std::path::Path) {
    let path = data.join(FILE);
    let (log, error) = match DiagnosticLog::open(&path, KEPT_LINES) {
        Ok(log) => (Some(log), None),
        Err(error) => (None, Some(error)),
    };
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_env("STUDY_LOG").unwrap_or_else(|_| EnvFilter::new("info")))
        .with(fmt::layer().with_writer(std::io::stderr))
        .with(log.map(|log| fmt::layer().with_ansi(false).with_writer(Mutex::new(log))))
        .init();
    match error {
        None => tracing::info!(path = %path.display(), "writing the diagnostic log"),
        Some(error) => tracing::warn!(%error, "cannot open diagnostic log"),
    }
    std::panic::set_hook(Box::new(|panic| {
        tracing::error!(%panic, backtrace = %Backtrace::force_capture(), "the app panicked");
    }));
}
