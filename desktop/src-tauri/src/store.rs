//! The offline database: one SQLite file in the user's app-data folder.
//!
//! * `kv` holds the web app's two stores: `cache` (copies of data last loaded from the server)
//!   and `drafts` (bookings, expenses and payments saved while offline, waiting to sync).
//! * `history` is this computer's own log of what was queued, sent, refused or discarded.
//! * `meta` holds the schema version, a key check and backup times.
//!
//! Every value is encrypted with AES-256-GCM. The key is random per Windows account and kept in
//! Windows Credential Manager, so copying the file to another computer or account does not reveal
//! guest details. The row's store and key are bound into each value, so values can't be swapped.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use rand::RngCore;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const SCHEMA: i64 = 1;
pub const STORES: [&str; 2] = ["cache", "drafts"];
const KEY_CHECK: &[u8] = b"alico-haven-local-db";
const HISTORY_KEEP: i64 = 5000;

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

#[derive(Debug)]
pub struct StoreError(pub String);
impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        StoreError(format!("Local database error: {e}"))
    }
}
impl From<std::io::Error> for StoreError {
    fn from(e: std::io::Error) -> Self {
        StoreError(format!("File error: {e}"))
    }
}
pub type Result<T> = std::result::Result<T, StoreError>;

fn check_store(store: &str) -> Result<()> {
    if STORES.contains(&store) {
        Ok(())
    } else {
        Err(StoreError(format!("Unknown store {store}")))
    }
}

#[derive(Clone)]
pub struct Cipher(Aes256Gcm);

impl Cipher {
    pub fn new(key: &[u8; 32]) -> Self {
        Cipher(Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key)))
    }
    fn seal(&self, aad: &[u8], plain: &[u8]) -> Result<Vec<u8>> {
        let mut nonce = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce);
        let mut out = nonce.to_vec();
        let ct = self
            .0
            .encrypt(Nonce::from_slice(&nonce), Payload { msg: plain, aad })
            .map_err(|_| StoreError("Could not encrypt".into()))?;
        out.extend(ct);
        Ok(out)
    }
    fn open(&self, aad: &[u8], sealed: &[u8]) -> Result<Vec<u8>> {
        if sealed.len() < 12 {
            return Err(StoreError("Damaged value".into()));
        }
        let (nonce, ct) = sealed.split_at(12);
        self.0
            .decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad })
            .map_err(|_| StoreError("This data can't be read with this computer's key".into()))
    }
}

fn aad(store: &str, key: &str) -> Vec<u8> {
    let mut a = store.as_bytes().to_vec();
    a.push(0);
    a.extend_from_slice(key.as_bytes());
    a
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HistoryEntry {
    pub at: i64,
    pub kind: String,
    #[serde(rename = "ref")]
    pub reference: Option<String>,
    pub text: String,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Counts {
    pub cache: i64,
    pub drafts: i64,
    pub history: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupCheck {
    pub ok: bool,
    pub problem: Option<String>,
    pub drafts: i64,
    pub cache: i64,
    pub schema: i64,
}

pub struct Store {
    conn: Connection,
    cipher: Cipher,
    path: PathBuf,
}

fn init_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "pragma journal_mode = wal;
         pragma synchronous = full;
         pragma foreign_keys = on;
         create table if not exists meta (k text primary key, v text not null);
         create table if not exists kv (
           store text not null, key text not null, value blob not null, updated_at integer not null,
           primary key (store, key));
         create table if not exists history (
           id integer primary key autoincrement, at integer not null, kind text not null, ref text, text blob not null);",
    )?;
    Ok(())
}

impl Store {
    /// Opens (or creates) the database. If the file exists but was made with another key (for
    /// example Windows Credential Manager was reset), it is moved aside, never deleted, and a
    /// fresh database is started. The returned string says what happened in that case.
    pub fn open(path: &Path, key: &[u8; 32]) -> Result<(Store, Option<String>)> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let cipher = Cipher::new(key);
        let mut note = None;
        if path.exists() {
            match Self::open_existing(path, &cipher) {
                Ok(s) => return Ok((s, None)),
                Err(e) => {
                    let aside = path.with_file_name(format!("unreadable-{}-{}", now_ms(), file_name(path)));
                    std::fs::rename(path, &aside)?;
                    for ext in ["-wal", "-shm"] {
                        let side = PathBuf::from(format!("{}{}", path.display(), ext));
                        let _ = std::fs::remove_file(side);
                    }
                    note = Some(format!(
                        "The previous offline database could not be opened ({}). It was kept as {} and a new one was started.",
                        e,
                        aside.display()
                    ));
                }
            }
        }
        let conn = Connection::open(path)?;
        init_schema(&conn)?;
        let check = cipher.seal(b"meta\0key_check", KEY_CHECK)?;
        conn.execute("insert or replace into meta (k, v) values ('schema', ?1)", params![SCHEMA.to_string()])?;
        conn.execute("insert or replace into meta (k, v) values ('key_check', ?1)", params![b64(&check)])?;
        conn.execute("insert or replace into meta (k, v) values ('created_at', ?1)", params![now_ms().to_string()])?;
        Ok((Store { conn, cipher, path: path.to_path_buf() }, note))
    }

    fn open_existing(path: &Path, cipher: &Cipher) -> Result<Store> {
        let conn = Connection::open(path)?;
        let ok: String = conn.query_row("pragma quick_check", [], |r| r.get(0))?;
        if ok != "ok" {
            return Err(StoreError(format!("integrity check failed: {ok}")));
        }
        init_schema(&conn)?;
        let check: Option<String> = conn.query_row("select v from meta where k = 'key_check'", [], |r| r.get(0)).optional()?;
        let check = check.ok_or_else(|| StoreError("no key check".into()))?;
        let sealed = unb64(&check)?;
        cipher.open(b"meta\0key_check", &sealed)?;
        let schema: i64 = conn
            .query_row("select v from meta where k = 'schema'", [], |r| r.get::<_, String>(0))
            .optional()?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        if schema > SCHEMA {
            return Err(StoreError(format!("made by a newer version of the app (schema {schema})")));
        }
        conn.execute("insert or replace into meta (k, v) values ('schema', ?1)", params![SCHEMA.to_string()])?;
        Ok(Store { conn, cipher: cipher.clone(), path: path.to_path_buf() })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn get(&self, store: &str, key: &str) -> Result<Option<serde_json::Value>> {
        check_store(store)?;
        let row: Option<Vec<u8>> = self
            .conn
            .query_row("select value from kv where store = ?1 and key = ?2", params![store, key], |r| r.get(0))
            .optional()?;
        match row {
            None => Ok(None),
            Some(sealed) => {
                let plain = self.cipher.open(&aad(store, key), &sealed)?;
                Ok(Some(serde_json::from_slice(&plain).map_err(|e| StoreError(e.to_string()))?))
            }
        }
    }

    pub fn set(&mut self, store: &str, key: &str, value: &serde_json::Value) -> Result<()> {
        check_store(store)?;
        let plain = serde_json::to_vec(value).map_err(|e| StoreError(e.to_string()))?;
        let sealed = self.cipher.seal(&aad(store, key), &plain)?;
        let tx = self.conn.transaction()?;
        tx.execute(
            "insert into kv (store, key, value, updated_at) values (?1, ?2, ?3, ?4)
             on conflict (store, key) do update set value = excluded.value, updated_at = excluded.updated_at",
            params![store, key, sealed, now_ms()],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn del(&mut self, store: &str, key: &str) -> Result<()> {
        check_store(store)?;
        self.conn.execute("delete from kv where store = ?1 and key = ?2", params![store, key])?;
        Ok(())
    }

    /// All values of a store, oldest change first. A value that can't be read is skipped.
    pub fn all(&self, store: &str) -> Result<Vec<serde_json::Value>> {
        check_store(store)?;
        let mut stmt = self.conn.prepare("select key, value from kv where store = ?1 order by updated_at, key")?;
        let rows = stmt.query_map(params![store], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?)))?;
        let mut out = Vec::new();
        for row in rows {
            let (key, sealed) = row?;
            if let Ok(plain) = self.cipher.open(&aad(store, &key), &sealed) {
                if let Ok(v) = serde_json::from_slice(&plain) {
                    out.push(v);
                }
            }
        }
        Ok(out)
    }

    pub fn clear(&mut self, store: &str) -> Result<()> {
        check_store(store)?;
        self.conn.execute("delete from kv where store = ?1", params![store])?;
        Ok(())
    }

    pub fn log(&mut self, kind: &str, reference: Option<&str>, text: &str) -> Result<()> {
        let kind: String = kind.chars().take(24).collect();
        let text: String = text.chars().take(500).collect();
        let sealed = self.cipher.seal(b"history", text.as_bytes())?;
        let tx = self.conn.transaction()?;
        tx.execute(
            "insert into history (at, kind, ref, text) values (?1, ?2, ?3, ?4)",
            params![now_ms(), kind, reference.map(|r| r.chars().take(64).collect::<String>()), sealed],
        )?;
        tx.execute(
            "delete from history where id <= (select max(id) from history) - ?1",
            params![HISTORY_KEEP],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn history(&self, limit: i64) -> Result<Vec<HistoryEntry>> {
        let mut stmt = self.conn.prepare("select at, kind, ref, text from history order by id desc limit ?1")?;
        let rows = stmt.query_map(params![limit.clamp(1, 1000)], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Vec<u8>>(3)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (at, kind, reference, sealed) = row?;
            let text = self
                .cipher
                .open(b"history", &sealed)
                .map(|p| String::from_utf8_lossy(&p).into_owned())
                .unwrap_or_else(|_| "(unreadable)".into());
            out.push(HistoryEntry { at, kind, reference, text });
        }
        Ok(out)
    }

    pub fn counts(&self) -> Result<Counts> {
        let c = |sql: &str| -> Result<i64> { Ok(self.conn.query_row(sql, [], |r| r.get(0))?) };
        Ok(Counts {
            cache: c("select count(*) from kv where store = 'cache'")?,
            drafts: c("select count(*) from kv where store = 'drafts'")?,
            history: c("select count(*) from history")?,
        })
    }

    pub fn meta(&self, k: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("select v from meta where k = ?1", params![k], |r| r.get(0)).optional()?)
    }

    pub fn set_meta(&self, k: &str, v: &str) -> Result<()> {
        self.conn.execute("insert or replace into meta (k, v) values (?1, ?2)", params![k, v])?;
        Ok(())
    }

    /// Writes a consistent copy of the whole database to `dest` (SQLite's VACUUM INTO).
    pub fn backup_to(&self, dest: &Path) -> Result<()> {
        if dest.exists() {
            return Err(StoreError("A backup with that name already exists".into()));
        }
        let d = dest.to_str().ok_or_else(|| StoreError("Backup path is not valid text".into()))?;
        self.conn.execute("vacuum into ?1", params![d])?;
        Ok(())
    }

    /// Flushes the write-ahead log into the main file, for a clean shutdown.
    pub fn checkpoint(&self) {
        let _ = self.conn.execute_batch("pragma wal_checkpoint(truncate);");
    }
}

/// Checks a backup file without changing anything: it must be a healthy database of a schema this
/// app knows, readable with this computer's key.
pub fn validate_backup(path: &Path, key: &[u8; 32]) -> BackupCheck {
    let fail = |p: String| BackupCheck { ok: false, problem: Some(p), drafts: 0, cache: 0, schema: 0 };
    let conn = match Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY) {
        Ok(c) => c,
        Err(e) => return fail(format!("Can't open the file: {e}")),
    };
    let integrity: std::result::Result<String, _> = conn.query_row("pragma integrity_check", [], |r| r.get(0));
    match integrity {
        Ok(s) if s == "ok" => {}
        Ok(s) => return fail(format!("The file is damaged: {s}")),
        Err(_) => return fail("This is not an Alico Haven backup".into()),
    }
    let get = |k: &str| -> Option<String> { conn.query_row("select v from meta where k = ?1", params![k], |r| r.get(0)).ok() };
    let schema: i64 = get("schema").and_then(|s| s.parse().ok()).unwrap_or(0);
    if schema == 0 {
        return fail("This is not an Alico Haven backup".into());
    }
    if schema > SCHEMA {
        return fail("This backup was made by a newer version of the app. Update the app first.".into());
    }
    let cipher = Cipher::new(key);
    let readable = get("key_check")
        .and_then(|c| unb64(&c).ok())
        .map(|sealed| cipher.open(b"meta\0key_check", &sealed).is_ok())
        .unwrap_or(false);
    if !readable {
        return fail("This backup was made on another computer or Windows account, so it can't be read here.".into());
    }
    let count = |store: &str| -> i64 {
        conn.query_row("select count(*) from kv where store = ?1", params![store], |r| r.get(0)).unwrap_or(0)
    };
    BackupCheck { ok: true, problem: None, drafts: count("drafts"), cache: count("cache"), schema }
}

pub fn file_name(p: &Path) -> String {
    p.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

pub fn b64(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

pub fn unb64(s: &str) -> Result<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(s).map_err(|_| StoreError("Bad encoding".into()))
}

pub fn random_key() -> [u8; 32] {
    let mut k = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut k);
    k
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fresh() -> (tempfile::TempDir, Store, [u8; 32]) {
        let dir = tempfile::tempdir().unwrap();
        let key = random_key();
        let (s, note) = Store::open(&dir.path().join("local.sqlite"), &key).unwrap();
        assert!(note.is_none());
        (dir, s, key)
    }

    #[test]
    fn set_get_all_del_clear() {
        let (_d, mut s, _) = fresh();
        s.set("drafts", "a", &json!({"id": "a", "n": 1})).unwrap();
        s.set("drafts", "b", &json!({"id": "b"})).unwrap();
        s.set("drafts", "a", &json!({"id": "a", "n": 2})).unwrap();
        assert_eq!(s.get("drafts", "a").unwrap(), Some(json!({"id": "a", "n": 2})));
        assert_eq!(s.all("drafts").unwrap().len(), 2);
        assert_eq!(s.get("cache", "a").unwrap(), None);
        s.del("drafts", "a").unwrap();
        assert_eq!(s.all("drafts").unwrap(), vec![json!({"id": "b"})]);
        s.clear("drafts").unwrap();
        assert!(s.all("drafts").unwrap().is_empty());
    }

    #[test]
    fn rejects_unknown_store() {
        let (_d, mut s, _) = fresh();
        assert!(s.set("users", "x", &json!(1)).is_err());
        assert!(s.get("sqlite_master", "x").is_err());
    }

    #[test]
    fn values_are_encrypted_on_disk() {
        let (d, mut s, _) = fresh();
        s.set("cache", "GET /api/bookings", &json!({"guest": "Priya Menon", "phone": "9847000000"})).unwrap();
        s.log("queued", Some("x"), "Booking for Priya Menon").unwrap();
        s.checkpoint();
        drop(s);
        let raw = std::fs::read(d.path().join("local.sqlite")).unwrap();
        let hay = String::from_utf8_lossy(&raw);
        assert!(!hay.contains("Priya"));
        assert!(!hay.contains("9847000000"));
    }

    #[test]
    fn values_cannot_be_moved_between_rows() {
        let (_d, mut s, _) = fresh();
        s.set("drafts", "a", &json!("A")).unwrap();
        s.conn.execute("update kv set key = 'b' where key = 'a'", []).unwrap();
        assert!(s.get("drafts", "b").is_err());
    }

    #[test]
    fn survives_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let key = random_key();
        let p = dir.path().join("local.sqlite");
        {
            let (mut s, _) = Store::open(&p, &key).unwrap();
            s.set("drafts", "p1", &json!({"kind": "payment"})).unwrap();
        }
        let (s, note) = Store::open(&p, &key).unwrap();
        assert!(note.is_none());
        assert_eq!(s.get("drafts", "p1").unwrap(), Some(json!({"kind": "payment"})));
    }

    #[test]
    fn wrong_key_moves_file_aside_instead_of_deleting() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("local.sqlite");
        {
            let (mut s, _) = Store::open(&p, &random_key()).unwrap();
            s.set("drafts", "x", &json!(1)).unwrap();
        }
        let (s, note) = Store::open(&p, &random_key()).unwrap();
        assert!(note.unwrap().contains("kept as"));
        assert!(s.all("drafts").unwrap().is_empty());
        let kept = std::fs::read_dir(dir.path()).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with("unreadable-")).count();
        assert_eq!(kept, 1);
    }

    #[test]
    fn history_is_newest_first_and_capped_in_length() {
        let (_d, mut s, _) = fresh();
        s.log("queued", Some("r1"), "first").unwrap();
        s.log("synced", Some("r1"), &"x".repeat(900)).unwrap();
        let h = s.history(10).unwrap();
        assert_eq!(h[0].kind, "synced");
        assert_eq!(h[0].text.len(), 500);
        assert_eq!(h[1].text, "first");
    }

    #[test]
    fn backup_validate_and_counts() {
        let (d, mut s, key) = fresh();
        s.set("drafts", "a", &json!(1)).unwrap();
        s.set("cache", "k", &json!(2)).unwrap();
        let dest = d.path().join("b.sqlite");
        s.backup_to(&dest).unwrap();
        assert!(s.backup_to(&dest).is_err(), "never overwrites a backup");
        let c = validate_backup(&dest, &key);
        assert!(c.ok, "{:?}", c.problem);
        assert_eq!((c.drafts, c.cache, c.schema), (1, 1, SCHEMA));
        let other = validate_backup(&dest, &random_key());
        assert!(!other.ok);
        assert!(other.problem.unwrap().contains("another computer"));
        std::fs::write(d.path().join("junk.sqlite"), b"not a database").unwrap();
        assert!(!validate_backup(&d.path().join("junk.sqlite"), &key).ok);
    }
}
