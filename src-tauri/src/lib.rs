mod commands;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::write_file,
            commands::read_file_chunk,
            commands::file_size,
            commands::file_exists,
            commands::write_file_append,
            commands::proxy_local,
            commands::strip_document_metadata
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
