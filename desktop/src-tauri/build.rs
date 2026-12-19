fn main() {
    // Each app command gets its own permission (allow-<command>), so the launcher page and the
    // cloud app can be given exactly the commands they need in capabilities/.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "launch_info", "set_server", "open_server", "mark_ready",
        "store_get", "store_set", "store_del", "store_all", "store_clear",
        "history_add", "history_list", "desktop_info", "notify",
        "backup_local", "backup_list", "backup_validate", "backup_restore", "open_backups_folder",
        "print_page", "update_check", "update_install",
    ])))
    .expect("failed to run tauri-build");
}
