//! Téléchargement des jaquettes : Steam d'abord, puis SteamGridDB.
use crate::config::Game;
use serde_json::Value;
use std::{fs, io::Read, time::{Duration, SystemTime, UNIX_EPOCH}};
use tauri::AppHandle;

const API: &str = "https://www.steamgriddb.com/api/v2";

fn download(url: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let response = ureq::get(url).timeout(Duration::from_secs(15)).call().ok()?;
    response.into_reader().take(10_000_000).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

fn api(path: &str, key: &str) -> Result<Value, String> {
    ureq::get(&format!("{API}/{path}"))
        .set("Authorization", &format!("Bearer {key}"))
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| format!("SteamGridDB : {e}"))?
        .into_json()
        .map_err(|e| e.to_string())
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn from_grid_db(name: &str, key: &str) -> Result<Option<Vec<u8>>, String> {
    let search = api(&format!("search/autocomplete/{}", encode(name)), key)?;
    let Some(id) = search["data"][0]["id"].as_u64() else { return Ok(None) };
    let grids = api(&format!("grids/game/{id}?dimensions=600x900&types=static"), key)?;
    Ok(grids["data"][0]["url"].as_str().and_then(download))
}

#[tauri::command(async)]
pub fn fetch_cover(app: AppHandle, game: Game, key: String) -> Result<Option<String>, String> {
    let appid = game.extra.get("steam_appid").and_then(Value::as_str);
    let mut image = appid.and_then(|id| download(&format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900.jpg")));
    if image.is_none() && !key.is_empty() {
        image = from_grid_db(&game.name, &key)?;
    }
    let Some(image) = image else { return Ok(None) };
    store(&app, &game.name, &image).map(Some)
}

#[tauri::command(async)]
pub fn cover_from_url(app: AppHandle, name: String, url: String) -> Result<String, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("L’adresse doit commencer par http:// ou https://".into());
    }
    let image = download(&url).ok_or("Téléchargement impossible")?;
    // Signatures JPEG, PNG et WebP
    let is_image = image.starts_with(&[0xFF, 0xD8, 0xFF])
        || image.starts_with(b"\x89PNG")
        || (image.starts_with(b"RIFF") && image.get(8..12) == Some(&b"WEBP"[..]));
    if !is_image {
        return Err("Ce lien ne mène pas à une image JPG, PNG ou WebP (utilise « Copier le lien de l’image »)".into());
    }
    store(&app, &name, &image)
}

/// Ouvre le navigateur sur « <nom> cover png » dans Google Images.
#[tauri::command]
pub fn search_cover(name: String) -> Result<(), String> {
    let url = format!("https://www.google.com/search?udm=2&q={}", encode(&format!("{name} cover png")));
    open::that_detached(url).map_err(|e| e.to_string())
}

/// Nom daté pour que l’ancienne image en cache ne reste pas affichée.
fn store(app: &AppHandle, name: &str, image: &[u8]) -> Result<String, String> {
    let dir = crate::config::data_dir(app)?.join("covers");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)).collect();
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let file = dir.join(format!("{safe}-{stamp}.jpg"));
    fs::write(&file, image).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}
