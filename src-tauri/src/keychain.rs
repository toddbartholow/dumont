//! The OS keychain, for the AI API key (SECURITY-01).
//!
//! keyring-core does the entry bookkeeping and leaves the choice of credential store to
//! the app: macOS Keychain, Windows Credential Manager, or the Secret Service on Linux
//! and the BSDs (through libdbus). Each store names and encodes entries the way keyring 3
//! did, so a key saved by an earlier release is found where it was left:
//!
//! - macOS: a generic password in the login keychain, keyed by service and account.
//! - Windows: a generic credential whose target name is `account.service`, holding the
//!   password as little-endian UTF-16.
//! - Secret Service: looked up by the `service` and `username` attributes. Items keyring
//!   3 wrote also carry `target` and `application`, and a lookup on a subset of an
//!   item's attributes still matches it.

use std::sync::Mutex;

pub use keyring_core::Error;

/// The entry for `account` under `service`, in the platform's credential store.
pub fn entry(service: &str, account: &str) -> Result<keyring_core::Entry, String> {
    ensure_store()?;
    keyring_core::Entry::new(service, account).map_err(|e| e.to_string())
}

/// Install the platform's store as keyring-core's default, on first use rather than at
/// startup: connecting to the Secret Service can wait on an unlock prompt, and nothing
/// should do that before the user asks for the AI. A failure is not remembered, so a
/// keyring daemon that starts after the app is picked up by the next call.
fn ensure_store() -> Result<(), String> {
    static INSTALLING: Mutex<()> = Mutex::new(());
    let _guard = INSTALLING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if keyring_core::get_default_store().is_some() {
        return Ok(());
    }
    keyring_core::set_default_store(platform_store()?);
    Ok(())
}

#[cfg(target_os = "macos")]
fn platform_store() -> Result<std::sync::Arc<keyring_core::CredentialStore>, String> {
    Ok(apple_native_keyring_store::keychain::Store::new().map_err(|e| e.to_string())?)
}

#[cfg(windows)]
fn platform_store() -> Result<std::sync::Arc<keyring_core::CredentialStore>, String> {
    Ok(windows_native_keyring_store::Store::new().map_err(|e| e.to_string())?)
}

#[cfg(all(unix, not(any(target_os = "macos", target_os = "ios", target_os = "android"))))]
fn platform_store() -> Result<std::sync::Arc<keyring_core::CredentialStore>, String> {
    Ok(dbus_secret_service_keyring_store::Store::new().map_err(|e| e.to_string())?)
}

#[cfg(any(target_os = "ios", target_os = "android"))]
fn platform_store() -> Result<std::sync::Arc<keyring_core::CredentialStore>, String> {
    Err("no OS keychain is wired up on this platform".to_string())
}
