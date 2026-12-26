#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod config;
mod covers;
mod games;
mod icon;
mod picker;
mod stores;
mod updates;

use tauri_plugin_window_state::StateFlags;

fn main() {
    updates::cleanup();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::default()
            .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
            .build())
        .invoke_handler(tauri::generate_handler![
            config::load_config,
            config::save_config,
            games::launch,
            games::scan,
            games::missing,
            icon::set_app_icon,
            icon::apply_shortcut_icon,
            icon::create_start_shortcut,
            games::list_exes,
            games::open_key_page,
            covers::fetch_cover,
            covers::find_covers,
            covers::cover_from_url,
            picker::open_picker,
            updates::check_update,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("erreur au démarrage");
}
