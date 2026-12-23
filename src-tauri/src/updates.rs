//! Mises à jour : lit `latest.json` sur GitHub Pages, télécharge le zip (GitHub Releases), vérifie son empreinte SHA-256,
//! remplace l'exécutable (l'ancien est renommé, pas supprimé) puis relance l'application.
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, io::{Cursor, Read}, path::{Path, PathBuf}, time::Duration};
use tauri::{AppHandle, Emitter};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const BASE: &str = "https://anubisroner.github.io/MyLauncher/";
const MAX_SIZE: u64 = 300_000_000;

/// Une version et ses nouveautés (patch note).
#[derive(Serialize, Clone)]
pub struct Release {
    version: String,
    date: String,
    notes: Vec<String>,
}

#[derive(Serialize)]
pub struct UpdateInfo {
    current: String,
    latest: String,
    newer: bool,
    url: String,
    sha256: Option<String>,
    /// Patch notes des versions plus récentes que celle installée, de la plus récente à la plus ancienne.
    releases: Vec<Release>,
    /// Patch note de la version installée (ou, à défaut, de la plus récente qui ne la dépasse pas).
    installed: Option<Release>,
}

struct Manifest {
    version: String,
    url: String,
    sha256: Option<String>,
    history: Vec<Release>,
}

/// Accepte `1.0`, `"1.0"` ou `{"version": "1.0", "url": "MyLauncher-1.0.zip", "sha256": "…"}`.
fn parse_manifest(body: &str) -> Option<Manifest> {
    let text = body.trim().trim_start_matches('\u{feff}');
    let value = serde_json::from_str::<Value>(text).unwrap_or_else(|_| Value::String(text.to_string()));
    let field = |name: &str| value.get(name).and_then(Value::as_str).map(str::to_string);
    let raw = match &value {
        Value::Object(map) => map.get("version")?.to_string(),
        other => other.to_string(),
    };
    let version = raw.trim_matches('"').trim_start_matches(['v', 'V']).trim().to_string();
    if version.is_empty() {
        return None;
    }
    let url = field("url").unwrap_or_else(|| format!("MyLauncher-{version}.zip"));
    let url = if url.starts_with("https://") { url } else { format!("{BASE}{}", url.trim_start_matches('/')) };
    let text_of = |item: &Value, key: &str| item.get(key).and_then(Value::as_str).unwrap_or("").trim().to_string();
    let history = value.get("history").and_then(Value::as_array).map_or_else(Vec::new, |list| {
        list.iter()
            .map(|item| Release {
                version: text_of(item, "version").trim_start_matches(['v', 'V']).to_string(),
                date: text_of(item, "date"),
                notes: item.get("notes").and_then(Value::as_array).map_or_else(Vec::new, |notes| {
                    notes.iter().filter_map(Value::as_str).map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).collect()
                }),
            })
            .filter(|release| !release.version.is_empty())
            .collect()
    });
    Some(Manifest { version, url, sha256: field("sha256").map(|s| s.trim().to_lowercase()), history })
}

fn parts(version: &str) -> Vec<u64> {
    version.split('.').map(|p| p.trim().parse().unwrap_or(0)).collect()
}

fn is_newer(latest: &str, current: &str) -> bool {
    let (a, b) = (parts(latest), parts(current));
    (0..a.len().max(b.len())).map(|i| (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0)))
        .find(|(x, y)| x != y)
        .is_some_and(|(x, y)| x > y)
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    let body = tauri::async_runtime::spawn_blocking(|| {
        ureq::get(&format!("{BASE}latest.json"))
            .timeout(Duration::from_secs(10))
            .call()
            .map_err(|e| format!("Serveur de mises à jour injoignable ({e})"))?
            .into_string()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let m = parse_manifest(&body).ok_or("latest.json illisible (version introuvable)")?;
    let mut sorted = m.history;
    sorted.sort_by(|a, b| parts(&b.version).cmp(&parts(&a.version)));
    let installed = sorted.iter().find(|r| !is_newer(&r.version, &current) && !r.notes.is_empty()).cloned();
    let releases: Vec<Release> = sorted.into_iter().filter(|r| is_newer(&r.version, &current)).collect();
    Ok(UpdateInfo { newer: is_newer(&m.version, &current), current, latest: m.version, url: m.url, sha256: m.sha256, releases, installed })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn download(app: &AppHandle, url: &str) -> Result<Vec<u8>, String> {
    let response = ureq::get(url)
        .timeout(Duration::from_secs(600))
        .call()
        .map_err(|e| format!("Téléchargement impossible ({e})"))?;
    let total: u64 = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut reader = response.into_reader();
    let (mut data, mut chunk, mut last) = (Vec::new(), [0u8; 65536], 0u64);
    loop {
        let n = reader.read(&mut chunk).map_err(|e| format!("Téléchargement interrompu ({e})"))?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&chunk[..n]);
        if data.len() as u64 > MAX_SIZE {
            return Err("Fichier de mise à jour trop gros.".into());
        }
        let done = data.len() as u64;
        if done - last > 200_000 || done == total {
            last = done;
            let _ = app.emit("update-progress", json!({ "done": done, "total": total }));
        }
    }
    let _ = app.emit("update-progress", json!({ "done": data.len(), "total": data.len() }));
    Ok(data)
}

/// Extrait MyLauncher.exe du zip et le met à la place de `exe` ; l'ancien devient `<exe>.old`.
fn apply_zip(zip_bytes: &[u8], exe: &Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(zip_bytes)).map_err(|e| format!("Zip illisible ({e})"))?;
    let index = (0..archive.len())
        .find(|&i| archive.by_index(i).is_ok_and(|f| f.name().rsplit('/').next().is_some_and(|n| n.eq_ignore_ascii_case("MyLauncher.exe"))))
        .ok_or("MyLauncher.exe absent du zip")?;
    let mut fresh = Vec::new();
    archive.by_index(index).map_err(|e| e.to_string())?.read_to_end(&mut fresh).map_err(|e| e.to_string())?;
    if !fresh.starts_with(b"MZ") {
        return Err("Le fichier extrait n'est pas un exécutable Windows.".into());
    }
    let (new, old) = (exe.with_extension("exe.new"), exe.with_extension("exe.old"));
    fs::write(&new, &fresh).map_err(|e| format!("Écriture impossible dans le dossier de l'application ({e})"))?;
    let _ = fs::remove_file(&old);
    fs::rename(exe, &old).map_err(|e| format!("Remplacement impossible ({e})"))?;
    if let Err(e) = fs::rename(&new, exe) {
        let _ = fs::rename(&old, exe); // on remet l'ancienne version : l'appli reste utilisable
        return Err(format!("Remplacement impossible ({e})"));
    }
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, url: String, sha256: Option<String>) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("La mise à jour automatique ne fonctionne que sur la version compilée.".into());
    }
    if !url.starts_with("https://") {
        return Err("Adresse de mise à jour invalide.".into());
    }
    let expected = sha256.filter(|s| !s.is_empty()).ok_or("latest.json ne contient pas d'empreinte sha256 : mise à jour refusée.")?;
    let exe: PathBuf = std::env::current_exe().map_err(|e| e.to_string())?;
    let worker = app.clone();
    let target = exe.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let data = download(&worker, &url)?;
        if hex(&Sha256::digest(&data)) != expected.to_lowercase() {
            return Err("Empreinte du fichier incorrecte : téléchargement corrompu, mise à jour annulée.".to_string());
        }
        apply_zip(&data, &target)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.save_window_state(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED);
    std::process::Command::new(&exe)
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .spawn()
        .map_err(|e| format!("Relance impossible ({e})"))?;
    app.exit(0);
    Ok(())
}

/// Supprime l'ancien exécutable laissé par la dernière mise à jour.
pub fn cleanup() {
    if let Ok(exe) = std::env::current_exe() {
        let _ = fs::remove_file(exe.with_extension("exe.old"));
        let _ = fs::remove_file(exe.with_extension("exe.new"));
    }
}
