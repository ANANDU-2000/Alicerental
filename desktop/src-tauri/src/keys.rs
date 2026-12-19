//! The offline database key. On Windows it lives in Windows Credential Manager (protected by the
//! user's Windows sign-in). Elsewhere (developer machines only) it falls back to a file next to the
//! database, readable only by the user.

use crate::store::{b64, random_key, unb64, StoreError};
use std::path::Path;

#[cfg(windows)]
pub const KEY_STORE: &str = "Windows Credential Manager";
#[cfg(not(windows))]
pub const KEY_STORE: &str = "key file (developer build)";

fn decode(s: &str) -> Option<[u8; 32]> {
    let v = unb64(s.trim()).ok()?;
    v.try_into().ok()
}

#[cfg(windows)]
pub fn load_or_create(_data_dir: &Path) -> Result<[u8; 32], StoreError> {
    let entry = keyring::Entry::new("Alico Haven", "offline-database-key")
        .map_err(|e| StoreError(format!("Credential Manager is not available: {e}")))?;
    match entry.get_password() {
        Ok(s) => decode(&s).ok_or_else(|| StoreError("The saved key is damaged".into())),
        Err(keyring::Error::NoEntry) => {
            let k = random_key();
            entry
                .set_password(&b64(&k))
                .map_err(|e| StoreError(format!("Could not save the key in Credential Manager: {e}")))?;
            Ok(k)
        }
        Err(e) => Err(StoreError(format!("Could not read the key from Credential Manager: {e}"))),
    }
}

#[cfg(not(windows))]
pub fn load_or_create(data_dir: &Path) -> Result<[u8; 32], StoreError> {
    let p = data_dir.join("local.key");
    if let Ok(s) = std::fs::read_to_string(&p) {
        return decode(&s).ok_or_else(|| StoreError("The key file is damaged".into()));
    }
    std::fs::create_dir_all(data_dir)?;
    let k = random_key();
    std::fs::write(&p, b64(&k))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600))?;
    }
    Ok(k)
}
