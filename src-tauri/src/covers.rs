//! Recherche et téléchargement des jaquettes : Steam (sans clé) et SteamGridDB (avec la clé de l'utilisateur).
use crate::config::Game;
use serde::Serialize;
use serde_json::{json, Value};
use std::{fs, io::Read, thread, time::{Duration, SystemTime, UNIX_EPOCH}};
use tauri::AppHandle;

const API: &str = "https://www.steamgriddb.com/api/v2";
const STEAM_ASSETS: &str = "https://shared.steamstatic.com/store_item_assets";
/// Nombre de jeux de même nom dont on montre les jaquettes, et nombre total d'images proposées.
const MAX_MATCHES: usize = 3;
const MAX_COVERS: usize = 60;

fn download(url: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    // Beaucoup de sites refusent leurs images à un programme qui ne se présente pas comme un navigateur
    let response = ureq::get(url).set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MyLauncher").timeout(Duration::from_secs(15)).call().ok()?;
    response.into_reader().take(10_000_000).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

fn api(path: &str, key: &str) -> Result<Value, String> {
    ureq::get(&format!("{API}/{path}"))
        .set("Authorization", &format!("Bearer {key}"))
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(401 | 403, _) => "SteamGridDB refuse ta clé : vérifie-la dans Réglages › Jaquettes.".to_string(),
            _ => "SteamGridDB ne répond pas.".to_string(),
        })?
        .into_json()
        .map_err(|e| e.to_string())
}

/// Encode un texte pour le placer dans une adresse web.
pub(crate) fn encode(text: &str) -> String {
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

/// Une jaquette proposée : `thumb` pour l'aperçu, `url` pour l'image à télécharger.
#[derive(Serialize, Debug, PartialEq)]
pub struct Cover {
    name: String,
    thumb: String,
    url: String,
}

#[derive(Serialize)]
pub struct CoverSearch {
    covers: Vec<Cover>,
    /// Source en panne ou clé refusée, alors que l'autre source a répondu.
    notice: Option<String>,
}

fn steam_json(url: &str) -> Result<Value, String> {
    ureq::get(url)
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|_| "Steam ne répond pas.".to_string())?
        .into_json()
        .map_err(|e| e.to_string())
}

/// Jaquettes officielles. Leur adresse contient un code imprévisible pour les jeux récents : seul le magasin la connaît.
fn steam_covers(query: &str, appid: Option<u64>) -> Result<Vec<Cover>, String> {
    let search = steam_json(&format!("https://store.steampowered.com/api/storesearch/?term={}&l=french&cc=FR", encode(query)))?;
    let mut ids: Vec<u64> = appid.into_iter().collect();
    for id in search["items"].as_array().into_iter().flatten().filter_map(|item| item["id"].as_u64()) {
        if !ids.contains(&id) { ids.push(id); }
    }
    if ids.is_empty() { return Ok(Vec::new()); }
    let request = json!({
        "ids": ids.iter().map(|id| json!({ "appid": id })).collect::<Vec<_>>(),
        "context": { "language": "french", "country_code": "FR" },
        "data_request": { "include_assets": true },
    });
    let items = steam_json(&format!("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json={}", encode(&request.to_string())))?;
    Ok(parse_steam(&items))
}

/// Les musiques et extensions n'ont pas de jaquette verticale : elles sont écartées d'elles-mêmes.
fn parse_steam(items: &Value) -> Vec<Cover> {
    items["response"]["store_items"].as_array().into_iter().flatten().filter_map(|item| {
        let assets = &item["assets"];
        let format = assets["asset_url_format"].as_str()?;
        let address = |file: &str| format!("{STEAM_ASSETS}/{}", format.replace("${FILENAME}", file));
        let small = assets["library_capsule"].as_str()?;
        let large = assets["library_capsule_2x"].as_str().unwrap_or(small);
        Some(Cover { name: item["name"].as_str()?.into(), thumb: address(small), url: address(large) })
    }).collect()
}

fn grid_db_covers(query: &str, key: &str) -> Result<Vec<Cover>, String> {
    let search = api(&format!("search/autocomplete/{}", encode(query)), key)?;
    let mut covers = Vec::new();
    for game in search["data"].as_array().into_iter().flatten().take(MAX_MATCHES) {
        let (Some(id), Some(name)) = (game["id"].as_u64(), game["name"].as_str()) else { continue };
        let grids = api(&format!("grids/game/{id}?dimensions=600x900,660x930&types=static&nsfw=false&humor=false"), key)?;
        covers.extend(parse_grids(&grids, name));
        if covers.len() >= MAX_COVERS { break; }
    }
    Ok(covers)
}

fn parse_grids(grids: &Value, name: &str) -> Vec<Cover> {
    grids["data"].as_array().into_iter().flatten().filter_map(|grid| {
        let url = grid["url"].as_str()?;
        let thumb = grid["thumb"].as_str().unwrap_or(url);
        Some(Cover { name: name.into(), thumb: thumb.into(), url: url.into() })
    }).collect()
}

/// Réunit les deux sources. L'échec de l'une n'empêche pas de montrer les résultats de l'autre.
fn merge(first: Result<Vec<Cover>, String>, second: Result<Vec<Cover>, String>) -> Result<CoverSearch, String> {
    let (mut covers, mut notice) = (Vec::new(), None);
    for result in [first, second] {
        match result {
            Ok(found) => covers.extend(found),
            Err(error) => notice = Some(error),
        }
    }
    covers.retain(|cover: &Cover| cover.thumb.starts_with("https://") && cover.url.starts_with("https://"));
    covers.truncate(MAX_COVERS);
    match notice {
        Some(error) if covers.is_empty() => Err(error),
        notice => Ok(CoverSearch { covers, notice }),
    }
}

/// Jaquettes au format vertical correspondant à un nom de jeu.
#[tauri::command(async)]
pub fn find_covers(query: String, appid: Option<String>, key: String) -> Result<CoverSearch, String> {
    let appid = appid.and_then(|id| id.parse().ok());
    let (steam, grid_db) = thread::scope(|scope| {
        let steam = scope.spawn(|| steam_covers(&query, appid));
        let grid_db = if key.is_empty() { Ok(Vec::new()) } else { grid_db_covers(&query, &key) };
        (steam.join().unwrap_or_else(|_| Err("Steam ne répond pas.".into())), grid_db)
    });
    // Jeu Steam : l'image officielle d'abord. Sinon, SteamGridDB est plus fiable que la recherche du magasin.
    if appid.is_some() { merge(steam, grid_db) } else { merge(grid_db, steam) }
}

#[tauri::command(async)]
pub fn cover_from_url(app: AppHandle, name: String, url: String) -> Result<String, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("L’adresse doit commencer par http:// ou https://".into());
    }
    let image = download(&url).ok_or("Le site refuse le téléchargement de cette image : choisis-en une autre.")?;
    // Signatures JPEG, PNG et WebP
    let is_image = image.starts_with(&[0xFF, 0xD8, 0xFF])
        || image.starts_with(b"\x89PNG")
        || (image.starts_with(b"RIFF") && image.get(8..12) == Some(&b"WEBP"[..]));
    if !is_image {
        return Err("Ce lien ne donne pas une image JPG, PNG ou WebP : choisis-en une autre.".into());
    }
    store(&app, &name, &image)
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

#[cfg(test)]
mod tests {
    use super::*;

    fn cover(url: &str) -> Cover {
        Cover { name: "Jeu".into(), thumb: url.into(), url: url.into() }
    }

    #[test]
    fn lit_les_jaquettes_steam() {
        let items = json!({ "response": { "store_items": [
            { "name": "Récent", "assets": { "asset_url_format": "steam/apps/1/${FILENAME}?t=5", "library_capsule": "abc/library_600x900.jpg", "library_capsule_2x": "abc/library_600x900_2x.jpg" } },
            { "name": "Musique", "assets": { "asset_url_format": "steam/apps/2/${FILENAME}?t=5" } },
            { "appid": 0 },
        ] } });
        let covers = parse_steam(&items);
        assert_eq!(covers.len(), 1);
        assert_eq!(covers[0].thumb, "https://shared.steamstatic.com/store_item_assets/steam/apps/1/abc/library_600x900.jpg?t=5");
        assert_eq!(covers[0].url, "https://shared.steamstatic.com/store_item_assets/steam/apps/1/abc/library_600x900_2x.jpg?t=5");
    }

    #[test]
    fn lit_les_jaquettes_steamgriddb() {
        let grids = json!({ "success": true, "data": [{ "url": "https://a/1.png", "thumb": "https://a/t1.jpg" }, { "url": "https://a/2.png" }, {}] });
        let covers = parse_grids(&grids, "Jeu");
        assert_eq!(covers, [Cover { name: "Jeu".into(), thumb: "https://a/t1.jpg".into(), url: "https://a/1.png".into() }, cover("https://a/2.png")]);
        assert!(parse_grids(&json!({ "success": false }), "Jeu").is_empty());
    }

    #[test]
    fn une_source_en_panne_ne_bloque_pas_l_autre() {
        let found = merge(Err("panne".into()), Ok(vec![cover("https://a/1.png"), cover("file:///c:/x.png")])).unwrap();
        assert_eq!((found.covers.len(), found.notice.as_deref()), (1, Some("panne")));
        assert!(merge(Err("panne".into()), Ok(Vec::new())).is_err());
        assert!(merge(Ok(Vec::new()), Ok(Vec::new())).unwrap().covers.is_empty());
    }
}
