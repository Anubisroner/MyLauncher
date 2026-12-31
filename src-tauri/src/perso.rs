//! Image personnelle du menu pour le thème Montagne de feu, lue dans src-tauri/perso.
//! Mode dev uniquement : ce dossier est ignoré par Git et n'entre jamais dans l'exécutable publié.
use std::path::Path;

/// Chemins de l'image éteinte, puis allumée. Vide si l'une d'elles manque.
#[tauri::command]
pub fn perso_images() -> Vec<String> {
    if !cfg!(debug_assertions) { return Vec::new(); }
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("perso");
    let files: Vec<_> = ["menu-eteint.png", "menu-allume.png"].iter().map(|name| dir.join(name)).collect();
    if !files.iter().all(|file| file.is_file()) { return Vec::new(); }
    files.iter().map(|file| file.to_string_lossy().into_owned()).collect()
}
