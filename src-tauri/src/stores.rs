//! Détection des jeux installés via Epic, Ubisoft Connect, Rockstar et Battle.net.
use crate::config::Game;
use crate::games::best_exe;
use serde_json::Value;
use std::{env, fs, path::{Path, PathBuf}};
use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};

fn make(name: String, exe: PathBuf, root: &Path, source: &str, id: Option<String>, uri: Option<String>) -> Game {
    // Chemins en « \\ » partout : Battle.net et Ubisoft écrivent parfois des « / »
    let slashes = |p: &Path| p.to_string_lossy().replace('/', "\\");
    let mut game = Game { name, exe: slashes(&exe), source: source.into(), ..Game::default() };
    // Dossier d'installation : sert à reconnaître un jeu déjà présent dans la liste
    game.extra.insert("root".into(), slashes(root).into());
    if let Some(id) = id {
        game.extra.insert("store_id".into(), id.into());
    }
    if let Some(uri) = uri {
        game.extra.insert("uri".into(), uri.into());
    }
    game
}

fn program_data() -> PathBuf {
    PathBuf::from(env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".into()))
}

/// Premier exécutable à la racine d'un dossier dont le nom répond au critère.
fn root_exe(dir: &Path, wanted: impl Fn(&str) -> bool) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        p.file_name().map_or(false, |n| {
            let n = n.to_string_lossy().to_lowercase();
            n.ends_with(".exe") && wanted(&n)
        })
    })
}

fn text<'a>(item: &'a Value, key: &str) -> &'a str {
    item[key].as_str().unwrap_or("")
}

/// Catégories Epic qui ne sont pas des jeux (extensions, plugins Unreal, contenus bonus, éditeurs)
const NOT_GAMES: [&str; 4] = ["addons", "plugins", "digitalextras", "editors"];

fn epic_manifest(item: &Value) -> Result<Game, String> {
    let (app, name, install, main) = (text(item, "AppName"), text(item, "DisplayName"), text(item, "InstallLocation"), text(item, "MainGameAppName"));
    let categories: Vec<&str> = item["AppCategories"].as_array().map_or_else(Vec::new, |c| c.iter().filter_map(Value::as_str).collect());
    if app.is_empty() || name.is_empty() {
        return Err("nom ou identifiant manquant".into());
    }
    if categories.iter().any(|c| NOT_GAMES.iter().any(|bad| c.starts_with(bad))) {
        return Err(format!("catégorie {categories:?} : pas un jeu"));
    }
    if !main.is_empty() && main != app {
        return Err("extension d'un autre jeu (DLC)".into());
    }
    if app.starts_with("UE_") {
        return Err("outil Unreal Engine".into());
    }
    if item["bIsIncompleteInstall"].as_bool() == Some(true) {
        return Err("installation inachevée".into());
    }
    let launch = Path::new(install).join(text(item, "LaunchExecutable"));
    let exe = if launch.is_file() {
        launch
    } else if let Some((path, _)) = best_exe(Path::new(install)) {
        path
    } else {
        return Err(format!("aucun exécutable trouvé dans {install}"));
    };
    let uri = format!("com.epicgames.launcher://apps/{app}?action=launch&silent=true");
    Ok(make(name.to_string(), exe, Path::new(install), "epic", Some(app.to_string()), Some(uri)))
}

/// Epic : un fichier .item par jeu installé (complété par LauncherInstalled.dat). Le lancement passe par le launcher
/// (DRM, mises à jour). Renvoie aussi un compte rendu lisible, écrit à côté de la config pour comprendre un oubli.
fn epic() -> (Vec<Game>, String) {
    let mut report = String::new();
    let mut found: Vec<Game> = Vec::new();
    let dir = program_data().join(r"Epic\EpicGamesLauncher\Data\Manifests");
    report.push_str(&format!("Manifestes Epic : {} ({})\n", dir.display(), if dir.is_dir() { "présent" } else { "INTROUVABLE" }));
    for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
        if entry.path().extension().map_or(true, |e| e != "item") {
            continue;
        }
        let file = entry.file_name().to_string_lossy().into_owned();
        let item = fs::read_to_string(entry.path())
            .map_err(|e| format!("lecture impossible ({e})"))
            .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')).map_err(|e| format!("JSON invalide ({e})")));
        match item.and_then(|item| epic_manifest(&item)) {
            Ok(game) => {
                report.push_str(&format!("  OK      {file} : {} -> {}\n", game.name, game.exe));
                found.push(game);
            }
            Err(reason) => report.push_str(&format!("  IGNORÉ  {file} : {reason}\n")),
        }
    }
    // Deuxième source : la liste que le launcher tient lui-même des jeux installés
    let list = program_data().join(r"Epic\UnrealEngineLauncher\LauncherInstalled.dat");
    let parsed = fs::read_to_string(&list).ok().and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')).ok());
    report.push_str(&format!("LauncherInstalled.dat : {}\n", if parsed.is_some() { "lu" } else { "absent ou illisible" }));
    for item in parsed.iter().flat_map(|v| v["InstallationList"].as_array()).flatten() {
        let (app, install) = (text(item, "AppName"), text(item, "InstallLocation").replace('/', "\\"));
        let dir = PathBuf::from(&install);
        let known = found.iter().any(|g| g.extra.get("store_id").and_then(Value::as_str) == Some(app));
        if known || app.is_empty() || app.starts_with("UE_") || !dir.is_dir() {
            continue;
        }
        let Some((exe, _)) = best_exe(&dir) else { continue };
        let name = dir.file_name().map_or_else(|| app.to_string(), |n| n.to_string_lossy().into_owned());
        let uri = format!("com.epicgames.launcher://apps/{app}?action=launch&silent=true");
        report.push_str(&format!("  OK (liste) {app} : {name} -> {}\n", exe.display()));
        found.push(make(name, exe, &dir, "epic", Some(app.to_string()), Some(uri)));
    }
    (found, report)
}

/// Ubisoft Connect : une clé de registre par jeu, avec son dossier d'installation.
fn ubisoft() -> Vec<Game> {
    let Ok(installs) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") else {
        return Vec::new();
    };
    installs.enum_keys().flatten().filter_map(|id| {
        let dir: String = installs.open_subkey(&id).ok()?.get_value("InstallDir").ok()?;
        let dir = PathBuf::from(dir.replace('/', "\\"));
        let name = dir.file_name()?.to_string_lossy().into_owned();
        let (exe, _) = best_exe(&dir)?;
        Some(make(name, exe, &dir, "ubisoft", Some(id.clone()), Some(format!("uplay://launch/{id}/0"))))
    }).collect()
}

/// Rockstar : une clé de registre par jeu. GTA V se lance par « PlayGTAV.exe », pas par GTA5.exe.
fn rockstar() -> Vec<Game> {
    let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\Rockstar Games") else {
        return Vec::new();
    };
    root.enum_keys().flatten().filter_map(|name| {
        let lower = name.to_lowercase();
        if lower.contains("launcher") || lower.contains("social") {
            return None;
        }
        let folder: String = root.open_subkey(&name).ok()?.get_value("InstallFolder").ok()?;
        let dir = PathBuf::from(folder);
        let exe = root_exe(&dir, |n| n.starts_with("play")).or_else(|| best_exe(&dir).map(|(path, _)| path))?;
        Some(make(name, exe, &dir, "rockstar", None, None))
    }).collect()
}

/// Suites de caractères imprimables d'un fichier binaire.
fn printable_runs(bytes: &[u8]) -> Vec<String> {
    bytes.split(|b| !(0x20..=0x7E).contains(b)).filter(|run| run.len() >= 4)
        .map(|run| String::from_utf8_lossy(run).into_owned()).collect()
}

/// Battle.net garde ses installations dans product.db (format binaire) : on y repère les chemins de dossiers.
fn battlenet() -> Vec<Game> {
    let Ok(bytes) = fs::read(program_data().join(r"Battle.net\Agent\product.db")) else { return Vec::new() };
    let mut dirs: Vec<PathBuf> = Vec::new();
    for run in printable_runs(&bytes) {
        let chars: Vec<char> = run.chars().collect();
        let start = (1..chars.len().saturating_sub(1)).find(|&i| {
            chars[i] == ':' && (chars[i + 1] == '\\' || chars[i + 1] == '/') && chars[i - 1].is_ascii_alphabetic()
        });
        let Some(colon) = start else { continue };
        let mut path: String = chars[colon - 1..].iter().collect();
        // Des octets du format peuvent coller à la fin : on les retire jusqu'à retrouver un dossier existant
        let mut trimmed = 0;
        while !Path::new(&path).is_dir() && trimmed < 8 && path.pop().is_some() {
            trimmed += 1;
        }
        let dir = PathBuf::from(&path);
        if dir.is_dir() && dir.parent().is_some() && !path.to_lowercase().contains("battle.net") && !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    // On garde les dossiers les plus profonds : un dossier qui en contient un autre est une bibliothèque, pas un jeu
    let all = dirs.clone();
    dirs.retain(|d| !all.iter().any(|other| other != d && other.starts_with(d)));
    dirs.into_iter().filter_map(|dir| {
        let name = dir.file_name()?.to_string_lossy().into_owned();
        // Le « Launcher » des jeux Blizzard demande à Battle.net de lancer le jeu : c'est le plus fiable
        let exe = root_exe(&dir, |n| n.contains("launcher")).or_else(|| best_exe(&dir).map(|(path, _)| path))?;
        Some(make(name, exe, &dir, "battlenet", None, None))
    }).collect()
}

pub fn all() -> (Vec<Game>, String) {
    let (mut games, epic_report) = epic();
    games.extend(ubisoft());
    games.extend(rockstar());
    games.extend(battlenet());
    (games, epic_report)
}
