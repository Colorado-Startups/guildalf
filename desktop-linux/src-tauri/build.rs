fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&[
                "secret_get",
                "secret_has",
                "secret_set",
                "secret_delete",
                "approve_ready",
                "approve_answer",
                "cf_connect",
                "cf_disconnect",
                "cf_accounts",
                "cf_deploy_guildalf",
                "gh_device_start",
                "gh_device_poll",
                "gh_disconnect",
                "gh_create_and_seed_repo",
                "save_download",
            ])),
    )
    .expect("Guildalf Desktop build script failed");
}
