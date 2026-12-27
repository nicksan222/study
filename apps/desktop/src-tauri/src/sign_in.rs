//! Opens the account sign-in pages, and nothing else, in the system browser.
use crate::transport::NativeError;

const PAGES: [(&str, &str); 3] = [
    ("https://openrouter.ai", "/auth"),
    ("https://huggingface.co", "/oauth/authorize"),
    ("https://auth.openai.com", "/api/accounts/authorize"),
];

fn is_sign_in_page(url: &url::Url) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && PAGES.contains(&(url.origin().ascii_serialization().as_str(), url.path()))
}

/// Opens a sign-in page without waiting for the browser.
#[tauri::command(async)]
pub fn open_sign_in_page(url: url::Url) -> Result<(), NativeError> {
    if !is_sign_in_page(&url) {
        return Err(NativeError::internal("Study opens only its sign-in pages"));
    }
    open::that_detached(url.as_str())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::is_sign_in_page;

    #[test]
    fn only_the_exact_sign_in_pages_open() {
        for (address, allowed) in [
            ("https://openrouter.ai/auth?callback_url=x", true),
            ("https://huggingface.co/oauth/authorize?state=x", true),
            (
                "https://auth.openai.com/api/accounts/authorize?state=x",
                true,
            ),
            ("http://openrouter.ai/auth?callback_url=x", false),
            ("https://openrouter.ai/auth/../settings?x", false),
            ("https://openrouter.ai:8443/auth?x", false),
            ("https://openrouter.ai.example.com/auth?x", false),
            ("https://openrouter.ai@example.com/auth?x", false),
            ("https://user:secret@openrouter.ai/auth?x", false),
            ("https://example.com/?https://openrouter.ai/auth?x", false),
            ("file:///etc/passwd", false),
            ("javascript:alert(1)", false),
        ] {
            let url = url::Url::parse(address).unwrap();
            assert_eq!(is_sign_in_page(&url), allowed, "{address}");
        }
    }
}
