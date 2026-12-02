//! Native command errors and private server discovery for the shared web client.
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct NativeError {
    pub code: String,
    pub message: String,
}
impl NativeError {
    pub fn internal(message: impl Into<String>) -> Self {
        Self {
            code: "internal".into(),
            message: message.into(),
        }
    }
}
impl<E: std::error::Error> From<E> for NativeError {
    fn from(error: E) -> Self {
        Self::internal(error.to_string())
    }
}

/// The browser client connects directly to the private loopback service.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub base_url: String,
}
