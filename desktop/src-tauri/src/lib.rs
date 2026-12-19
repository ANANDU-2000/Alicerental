//! Alico Haven for Windows.
//!
//! The window shows the same Alico Haven web app as the browser and phone, from the same server,
//! so every business rule (availability, payments, permissions) stays on the server. This shell
//! adds what a browser can't do well: an encrypted offline database (SQLite), local backups,
//! printing, desktop notifications and app updates. No database passwords, API keys or admin
//! passwords are packaged in the app.

mod keys;
pub mod store;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use store::{BackupCheck, Counts, HistoryEntry, Store};
use tauri::webview::{DownloadEvent, PageLoadEvent};
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

pub const DEFAULT_SERVER: &str = "https://alicerental.vercel.app";
#[cfg(not(feature = "signed-updates"))]
const RELEASES_API: &str = "https://api.github.com/repos/ANANDU-2000/Alicerental/releases/latest";
const BACKUP_KEEP: usize = 60;

/// Commands the cloud app may call. The launcher page only gets the launch commands.
const SERVER_COMMANDS: &[&str] = &[
    "store_get", "store_set", "store_del", "store_all", "store_clear",
    "history_add", "history_list", "desktop_info", "notify", "mark_ready",
    "backup_local", "backup_list", "backup_validate", "backup_restore", "open_backups_folder",
    "print_page", "update_check", "update_install",
];

struct AppState {
    store: Mutex<Option<Store>>,
    key: [u8; 32],
    db_path: PathBuf,
    backups_dir: PathBuf,
    config_path: PathBuf,
    server: Mutex<Url>,
    open_note: Mutex<Option<String>>,
}

type CmdResult<T> = Result<T, String>;

fn with_store<T>(state: &AppState, f: impl FnOnce(&mut Store) -> store::Result<T>) -> CmdResult<T> {
    let mut guard = state.store.lock().map_err(|_| "The local database is busy. Restart the app.".to_string())?;
    let s = guard.as_mut().ok_or_else(|| "The local database is not open".to_string())?;
    f(s).map_err(|e| e.to_string())
}

/// Only an https server, or a server on this computer for testing, is accepted.
fn parse_server(raw: &str) -> Result<Url, String> {
    let u = Url::parse(raw.trim()).map_err(|_| "That is not a web address".to_string())?;
    let local = matches!(u.host_str(), Some("localhost") | Some("127.0.0.1"));
    if !(u.scheme() == "https" || (u.scheme() == "http" && local)) {
        return Err("The server address must start with https://".into());
    }
    if u.host_str().is_none() {
        return Err("That is not a web address".into());
    }
    let mut origin = Url::parse(&u.origin().ascii_serialization()).map_err(|e| e.to_string())?;
    origin.set_path("/");
    Ok(origin)
}

fn read_config_server(path: &PathBuf) -> Url {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("server").and_then(|s| s.as_str()).map(String::from))
        .and_then(|s| parse_server(&s).ok())
        .unwrap_or_else(|| Url::parse(DEFAULT_SERVER).unwrap())
}

/// Lets pages from the chosen server call the app's commands. The default server is also allowed
/// in capabilities/server.json; another server (a test copy) is added here at start-up.
fn allow_server(app: &AppHandle, server: &Url) -> tauri::Result<()> {
    if server.as_str() == Url::parse(DEFAULT_SERVER).unwrap().as_str() {
        return Ok(());
    }
    let pattern = format!("{}*", server.as_str());
    let mut cap = tauri::ipc::CapabilityBuilder::new("custom-server").remote(pattern).window("main");
    for c in SERVER_COMMANDS {
        cap = cap.permission(format!("allow-{}", c.replace('_', "-")));
    }
    app.add_capability(cap)
}

fn same_origin(a: &Url, b: &Url) -> bool {
    a.origin() == b.origin()
}

fn is_app_page(url: &Url) -> bool {
    url.scheme() == "tauri" || matches!(url.host_str(), Some("tauri.localhost"))
}

// ---------- Launcher ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchInfo {
    server: String,
    is_default_server: bool,
    version: String,
    ever_opened: bool,
    note: Option<String>,
}

#[tauri::command]
async fn launch_info(app: AppHandle, state: State<'_, AppState>) -> CmdResult<LaunchInfo> {
    let server = state.server.lock().unwrap().clone();
    let ever = with_store(&state, |s| s.meta("ever_opened")).unwrap_or(None).is_some();
    Ok(LaunchInfo {
        is_default_server: server.as_str() == Url::parse(DEFAULT_SERVER).unwrap().as_str(),
        server: server.to_string(),
        version: app.package_info().version.to_string(),
        ever_opened: ever,
        note: state.open_note.lock().unwrap().clone(),
    })
}

#[tauri::command]
async fn set_server(app: AppHandle, state: State<'_, AppState>, server: String) -> CmdResult<String> {
    let url = parse_server(&server)?;
    let cfg = serde_json::json!({ "server": url.as_str() });
    if let Some(dir) = state.config_path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&state.config_path, serde_json::to_vec_pretty(&cfg).unwrap()).map_err(|e| e.to_string())?;
    // Saved data belongs to the server it came from.
    with_store(&state, |s| {
        s.clear("cache")?;
        s.log("server", None, &format!("Server changed to {}", url))
    })?;
    allow_server(&app, &url).map_err(|e| e.to_string())?;
    *state.server.lock().unwrap() = url.clone();
    Ok(url.to_string())
}

#[tauri::command]
async fn open_server(window: WebviewWindow, state: State<'_, AppState>) -> CmdResult<()> {
    let url = state.server.lock().unwrap().clone();
    window.navigate(url).map_err(|e| e.to_string())
}

/// Called by the web app once it has loaded and its offline copy is in place, so the next start
/// without internet opens that copy instead of asking to connect.
#[tauri::command]
async fn mark_ready(state: State<'_, AppState>) -> CmdResult<()> {
    with_store(&state, |s| s.set_meta("ever_opened", &store::now_ms().to_string()))
}

// ---------- Offline database ----------

#[tauri::command]
async fn store_get(state: State<'_, AppState>, store: String, key: String) -> CmdResult<Option<serde_json::Value>> {
    with_store(&state, |s| s.get(&store, &key))
}
#[tauri::command]
async fn store_set(state: State<'_, AppState>, store: String, key: String, value: serde_json::Value) -> CmdResult<()> {
    with_store(&state, |s| s.set(&store, &key, &value))
}
#[tauri::command]
async fn store_del(state: State<'_, AppState>, store: String, key: String) -> CmdResult<()> {
    with_store(&state, |s| s.del(&store, &key))
}
#[tauri::command]
async fn store_all(state: State<'_, AppState>, store: String) -> CmdResult<Vec<serde_json::Value>> {
    with_store(&state, |s| s.all(&store))
}
#[tauri::command]
async fn store_clear(state: State<'_, AppState>, store: String) -> CmdResult<()> {
    with_store(&state, |s| s.clear(&store))
}
#[tauri::command]
async fn history_add(state: State<'_, AppState>, kind: String, r#ref: Option<String>, text: String) -> CmdResult<()> {
    with_store(&state, |s| s.log(&kind, r#ref.as_deref(), &text))
}
#[tauri::command]
async fn history_list(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult<Vec<HistoryEntry>> {
    with_store(&state, |s| s.history(limit.unwrap_or(100)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    version: String,
    server: String,
    db_path: String,
    db_bytes: u64,
    encrypted: bool,
    key_store: String,
    backups_dir: String,
    last_local_backup: Option<i64>,
    last_cloud_backup: Option<i64>,
    counts: Counts,
}

#[tauri::command]
async fn desktop_info(app: AppHandle, state: State<'_, AppState>) -> CmdResult<DesktopInfo> {
    let (counts, local, cloud) = with_store(&state, |s| {
        Ok((
            s.counts()?,
            s.meta("last_local_backup")?.and_then(|v| v.parse().ok()),
            s.meta("last_cloud_backup")?.and_then(|v| v.parse().ok()),
        ))
    })?;
    let bytes = ["", "-wal"]
        .iter()
        .filter_map(|ext| std::fs::metadata(format!("{}{}", state.db_path.display(), ext)).ok())
        .map(|m| m.len())
        .sum();
    Ok(DesktopInfo {
        version: app.package_info().version.to_string(),
        server: state.server.lock().unwrap().to_string(),
        db_path: state.db_path.display().to_string(),
        db_bytes: bytes,
        encrypted: true,
        key_store: keys::KEY_STORE.into(),
        backups_dir: state.backups_dir.display().to_string(),
        last_local_backup: local,
        last_cloud_backup: cloud,
        counts,
    })
}

#[tauri::command]
async fn notify(app: AppHandle, title: String, body: String) -> CmdResult<()> {
    show_notification(&app, &title, &body);
    Ok(())
}

fn show_notification(app: &AppHandle, title: &str, body: &str) {
    let title: String = title.chars().take(80).collect();
    let body: String = body.chars().take(240).collect();
    let _ = app.notification().builder().title(title).body(body).show();
}

// ---------- Backups ----------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BackupFile {
    name: String,
    path: String,
    bytes: u64,
    modified: i64,
}

fn backup_file(p: &PathBuf) -> Option<BackupFile> {
    let m = std::fs::metadata(p).ok()?;
    let modified = m
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some(BackupFile { name: store::file_name(p), path: p.display().to_string(), bytes: m.len(), modified })
}

/// A backup is named by the app; anything else (paths, other files) is refused.
fn backup_path(state: &AppState, name: &str) -> CmdResult<PathBuf> {
    let ok = name.starts_with("alico-haven-")
        && name.ends_with(".sqlite")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
        && !name.contains("..");
    if !ok {
        return Err("That is not a backup file of this app".into());
    }
    Ok(state.backups_dir.join(name))
}

fn make_backup(state: &AppState, prefix: &str) -> CmdResult<BackupFile> {
    std::fs::create_dir_all(&state.backups_dir).map_err(|e| format!("Can't create the backups folder: {e}"))?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let path = state.backups_dir.join(format!("alico-haven-{prefix}-{stamp}.sqlite"));
    with_store(state, |s| {
        s.backup_to(&path)?;
        s.set_meta("last_local_backup", &store::now_ms().to_string())?;
        s.log("backup", None, &format!("Local backup saved: {}", store::file_name(&path)))
    })?;
    prune_backups(state);
    backup_file(&path).ok_or_else(|| "The backup was written but can't be read back".into())
}

fn list_backups(state: &AppState) -> Vec<BackupFile> {
    let mut out: Vec<BackupFile> = std::fs::read_dir(&state.backups_dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path())
                .filter(|p| {
                    let n = store::file_name(p);
                    n.starts_with("alico-haven-") && n.ends_with(".sqlite")
                })
                .filter_map(|p| backup_file(&p))
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out
}

/// Keeps the newest automatic backups; backups made by hand or before a restore are never removed.
fn prune_backups(state: &AppState) {
    let autos: Vec<BackupFile> = list_backups(state).into_iter().filter(|b| b.name.starts_with("alico-haven-auto-")).collect();
    for b in autos.iter().skip(BACKUP_KEEP) {
        let _ = std::fs::remove_file(&b.path);
    }
}

#[tauri::command]
async fn backup_local(app: AppHandle, state: State<'_, AppState>) -> CmdResult<BackupFile> {
    make_backup(&state, "manual").map_err(|e| {
        show_notification(&app, "Alico Haven: backup failed", &e);
        e
    })
}

#[tauri::command]
async fn backup_list(state: State<'_, AppState>) -> CmdResult<Vec<BackupFile>> {
    Ok(list_backups(&state))
}

#[tauri::command]
async fn backup_validate(state: State<'_, AppState>, name: String) -> CmdResult<BackupCheck> {
    let p = backup_path(&state, &name)?;
    Ok(store::validate_backup(&p, &state.key))
}

/// Replaces this computer's offline database with a backup. The current database is backed up
/// first, so a restore can always be undone. Nothing on the server is changed.
#[tauri::command]
async fn backup_restore(state: State<'_, AppState>, name: String) -> CmdResult<BackupFile> {
    let src = backup_path(&state, &name)?;
    let check = store::validate_backup(&src, &state.key);
    if !check.ok {
        return Err(check.problem.unwrap_or_else(|| "The backup can't be used".into()));
    }
    let before = make_backup(&state, "before-restore")?;
    let mut guard = state.store.lock().map_err(|_| "The local database is busy".to_string())?;
    if let Some(s) = guard.take() {
        s.checkpoint();
        drop(s);
    }
    for ext in ["-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{}", state.db_path.display(), ext));
    }
    let copied = std::fs::copy(&src, &state.db_path);
    let (mut s, _) = Store::open(&state.db_path, &state.key).map_err(|e| e.to_string())?;
    copied.map_err(|e| format!("Restore failed: {e}. Your data before the restore is in {}", before.name))?;
    let _ = s.log("restore", None, &format!("Restored from {name}. The previous data was saved as {}", before.name));
    *guard = Some(s);
    Ok(before)
}

#[tauri::command]
async fn open_backups_folder(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    std::fs::create_dir_all(&state.backups_dir).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(state.backups_dir.display().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

// ---------- Printing ----------

/// Opens Windows' print dialog for the page on screen (printer, paper size, copies).
#[tauri::command]
async fn print_page(webview: tauri::Webview) -> CmdResult<()> {
    webview.print().map_err(|e| format!("Couldn't open the print dialog: {e}"))
}

// ---------- Updates ----------

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    available: bool,
    current: String,
    version: Option<String>,
    notes: Option<String>,
    date: Option<String>,
}

#[cfg(feature = "signed-updates")]
#[tauri::command]
async fn update_check(app: AppHandle) -> CmdResult<UpdateInfo> {
    use tauri_plugin_updater::UpdaterExt;
    let current = app.package_info().version.to_string();
    let upd = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| format!("Couldn't check for updates: {e}"))?;
    Ok(match upd {
        Some(u) => UpdateInfo { available: true, current, version: Some(u.version.clone()), notes: u.body.clone(), date: u.date.map(|d| d.to_string()) },
        None => UpdateInfo { current, ..Default::default() },
    })
}

/// Downloads the update, checks its signature, backs up the offline database, then installs.
#[cfg(feature = "signed-updates")]
#[tauri::command]
async fn update_install(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    use tauri_plugin_updater::UpdaterExt;
    let upd = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "No update is available".to_string())?;
    make_backup(&state, "before-update")?;
    if let Ok(g) = state.store.lock() {
        if let Some(s) = g.as_ref() {
            s.checkpoint();
        }
    }
    upd.download_and_install(|_, _| {}, || {}).await.map_err(|e| format!("The update failed and nothing was changed: {e}"))?;
    app.restart();
}

#[cfg(not(feature = "signed-updates"))]
fn latest_release() -> Result<(String, String, Option<String>, Option<String>), String> {
    let resp: serde_json::Value = ureq::get(RELEASES_API)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "alico-haven-desktop")
        .timeout(std::time::Duration::from_secs(15))
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(404, _) => "No release has been published yet".to_string(),
            e => format!("Couldn't check for updates: {e}"),
        })?
        .into_json()
        .map_err(|e| e.to_string())?;
    let tag = resp["tag_name"].as_str().unwrap_or_default().trim_start_matches("desktop-v").trim_start_matches('v').to_string();
    let page = resp["html_url"].as_str().unwrap_or_default().to_string();
    Ok((tag, page, resp["body"].as_str().map(String::from), resp["published_at"].as_str().map(String::from)))
}

/// Without a signing key the app can't install updates by itself: it checks the newest published
/// release and opens its download page.
#[cfg(not(feature = "signed-updates"))]
#[tauri::command]
async fn update_check(app: AppHandle) -> CmdResult<UpdateInfo> {
    let current = app.package_info().version.to_string();
    let (tag, _page, notes, date) = tauri::async_runtime::spawn_blocking(latest_release).await.map_err(|e| e.to_string())??;
    let newer = match (semver::Version::parse(&tag), semver::Version::parse(&current)) {
        (Ok(a), Ok(b)) => a > b,
        _ => false,
    };
    Ok(UpdateInfo { available: newer, current, version: Some(tag), notes, date })
}

#[cfg(not(feature = "signed-updates"))]
#[tauri::command]
async fn update_install(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let (_tag, page, _, _) = tauri::async_runtime::spawn_blocking(latest_release).await.map_err(|e| e.to_string())??;
    let page = Url::parse(&page).map_err(|_| "No download page found".to_string())?;
    if page.host_str() != Some("github.com") {
        return Err("Unexpected download address".into());
    }
    make_backup(&state, "before-update")?;
    app.opener().open_url(page.as_str(), None::<&str>).map_err(|e| e.to_string())
}

// ---------- Window ----------

fn build_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    let nav_handle = app.clone();
    let dl_handle = app.clone();
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()));
    #[cfg(feature = "e2e")]
    let builder = builder.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=9222");
    builder
        .title("Alico Haven")
        .inner_size(1280.0, 820.0)
        .min_inner_size(1024.0, 640.0) // below 1024 px the screens switch to the phone layout
        .center()
        .visible(true)
        // Links to other sites (WhatsApp, maps) open in the normal browser, not in this window.
        .on_navigation(move |url| {
            let server = nav_handle.state::<AppState>().server.lock().unwrap().clone();
            if is_app_page(url) || same_origin(url, &server) || url.scheme() == "about" || url.scheme() == "blob" || url.scheme() == "data" {
                return true;
            }
            if matches!(url.scheme(), "http" | "https" | "mailto" | "tel" | "upi" | "whatsapp") {
                let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
            }
            false
        })
        .on_download(move |_webview, event| {
            match event {
                DownloadEvent::Requested { destination, .. } => {
                    if let Ok(dir) = dl_handle.path().download_dir() {
                        let name = destination.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "download".into());
                        *destination = dir.join(name);
                    }
                }
                DownloadEvent::Finished { path, success, .. } => {
                    if let (true, Some(p)) = (success, path) {
                        let name = store::file_name(&p);
                        let state = dl_handle.state::<AppState>();
                        // A cloud backup downloaded in the app is also kept in the backups folder.
                        if name.starts_with("alico-haven-backup-") && name.ends_with(".json") {
                            let _ = std::fs::create_dir_all(&state.backups_dir);
                            let copy = state.backups_dir.join(&name);
                            if std::fs::copy(&p, &copy).is_ok() {
                                let _ = with_store(&state, |s| {
                                    s.set_meta("last_cloud_backup", &store::now_ms().to_string())?;
                                    s.log("cloud-backup", None, &format!("Cloud backup saved: {name}"))
                                });
                            }
                        }
                        show_notification(&dl_handle, "Download finished", &format!("Saved to Downloads: {name}"));
                    } else if !success {
                        show_notification(&dl_handle, "Download failed", "The file could not be saved. Try again.");
                    }
                }
                _ => {}
            }
            true
        })
        .on_page_load(move |window, payload| {
            if payload.event() == PageLoadEvent::Finished {
                let url = payload.url();
                let title = if is_app_page(url) { "Alico Haven".to_string() } else { format!("Alico Haven {}", handle.package_info().version) };
                let _ = window.set_title(&title);
            }
        })
        .build()
}

fn daily_backup(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(20));
        let state = app.state::<AppState>();
        let last: i64 = with_store(&state, |s| s.meta("last_local_backup")).ok().flatten().and_then(|v| v.parse().ok()).unwrap_or(0);
        if store::now_ms() - last > 24 * 3600 * 1000 {
            if let Err(e) = make_backup(&state, "auto") {
                show_notification(&app, "Alico Haven: daily backup failed", &e);
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(feature = "signed-updates")]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder = builder.setup(|app| {
        let data_dir = app.path().app_data_dir()?;
        let config_path = app.path().app_config_dir()?.join("config.json");
        let backups_dir = app
            .path()
            .document_dir()
            .unwrap_or_else(|_| data_dir.clone())
            .join("Alico Haven")
            .join("Backups");
        let db_path = data_dir.join("alico-haven-offline.sqlite");
        let key = keys::load_or_create(&data_dir).map_err(|e| e.to_string())?;
        let (store, note) = Store::open(&db_path, &key).map_err(|e| e.to_string())?;
        let server = read_config_server(&config_path);
        allow_server(app.handle(), &server)?;
        if let Some(n) = &note {
            show_notification(app.handle(), "Alico Haven: offline data reset", n);
        }
        app.manage(AppState {
            store: Mutex::new(Some(store)),
            key,
            db_path,
            backups_dir,
            config_path,
            server: Mutex::new(server),
            open_note: Mutex::new(note),
        });
        build_window(app.handle())?;
        daily_backup(app.handle().clone());
        Ok(())
    });
    let app = builder
        .invoke_handler(tauri::generate_handler![
            launch_info, set_server, open_server, mark_ready,
            store_get, store_set, store_del, store_all, store_clear,
            history_add, history_list, desktop_info, notify,
            backup_local, backup_list, backup_validate, backup_restore, open_backups_folder,
            print_page, update_check, update_install
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Alico Haven");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            // Clean shutdown: write everything from the journal into the database file.
            if let Some(state) = handle.try_state::<AppState>() {
                if let Ok(g) = state.store.lock() {
                    if let Some(s) = g.as_ref() {
                        s.checkpoint();
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_addresses() {
        assert_eq!(parse_server("https://alicerental.vercel.app/bookings?x=1").unwrap().as_str(), "https://alicerental.vercel.app/");
        assert_eq!(parse_server("http://localhost:3000").unwrap().as_str(), "http://localhost:3000/");
        assert!(parse_server("http://example.com").is_err());
        assert!(parse_server("file:///C:/x").is_err());
        assert!(parse_server("javascript:alert(1)").is_err());
    }
}
