//! Lecture, écriture et import de config.json.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{fs, path::{Path, PathBuf}, sync::OnceLock};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Game {
    pub name: String,
    pub exe: String,
    pub cover: Option<String>,
    pub hidden: bool,
    pub source: String,
    /// Champs non gérés (steam_appid, manually_removed…) : conservés tels quels.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Config {
    pub folders: Vec<String>,
    pub games: Vec<Game>,
    pub card_scale: Option<f64>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Dossier des données : %APPDATA%\mylauncher (config.json, covers, icons).
/// L'exécutable peut ainsi être déplacé n'importe où sans perdre sa configuration.
pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    if let Some(dir) = DIR.get() {
        return Ok(dir.clone());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("covers")).map_err(|e| e.to_string())?;
    Ok(DIR.get_or_init(|| dir).clone())
}

fn read(path: &Path) -> Result<Config, String> {
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("config.json invalide : {e}"))
}

#[tauri::command]
pub fn load_config(app: AppHandle) -> Result<Config, String> {
    let file = data_dir(&app)?.join("config.json");
    if file.exists() { read(&file) } else { Ok(Config::default()) }
}

/// Écriture via un fichier temporaire pour ne jamais laisser un JSON tronqué.
#[tauri::command]
pub fn save_config(app: AppHandle, config: Config) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let tmp = dir.join("config.tmp");
    let json = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(tmp, dir.join("config.json")).map_err(|e| e.to_string())
}
