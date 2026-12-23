//! Lancement et détection des jeux.
use crate::config::Game;
use std::{fs, path::{Path, PathBuf}, process::Command};

const IGNORED: &[&str] = &["unins", "setup", "redist", "crash", "dedicatedserver", "dxwebsetup", "vc_", "dotnet", "report", "prereq", "installer", "easyanticheat", "helper", "subprocess"];
const SKIP_DIRS: &[&str] = &["content", "paks", "engine", "saved", "logs", "mods", "_commonredist", "directx", "redist"];

#[tauri::command(async)]
pub fn launch(game: Game) -> Result<(), String> {
    let appid = game.extra.get("steam_appid").and_then(|v| v.as_str());
    if let Some(id) = appid.filter(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_digit())) {
        return open::that_detached(format!("steam://rungameid/{id}")).map_err(|e| e.to_string());
    }
    // Epic et Ubisoft se lancent par leur launcher
    if let Some(uri) = game.extra.get("uri").and_then(|v| v.as_str()).filter(|u| !u.is_empty()) {
        return open::that_detached(uri).map_err(|e| e.to_string());
    }
    let exe = Path::new(&game.exe);
    if !exe.is_file() {
        return Err(format!("Exécutable introuvable : {}", game.exe));
    }
    let dir = exe.parent().ok_or("Dossier introuvable")?;
    let mut command = Command::new(exe);
    command.current_dir(dir);
    // Arguments saisis tels quels (ex. --exec="launch Fen"), sans que Rust ne les re-quote
    #[cfg(windows)]
    if let Some(args) = game.extra.get("args").and_then(|v| v.as_str()).filter(|a| !a.trim().is_empty()) {
        use std::os::windows::process::CommandExt;
        command.raw_arg(args);
    }
    match command.spawn() {
        Ok(mut child) => {
            // Un code d'erreur dans les 4 premières secondes = probablement le mauvais exécutable
            for _ in 0..16 {
                std::thread::sleep(std::time::Duration::from_millis(250));
                if let Ok(Some(status)) = child.try_wait() {
                    return match status.code() {
                        Some(code) if code != 0 => Err(format!("Le jeu s'est fermé aussitôt (code {code}). Mauvais exécutable, ou jeu qui doit être lancé depuis son launcher (Battle.net, Epic…) ? Clic droit sur la jaquette pour modifier.")),
                        _ => Ok(()),
                    };
                }
            }
            Ok(())
        }
        // 740 : droits administrateur requis, Windows affichera la demande
        Err(e) if e.raw_os_error() == Some(740) => open::that_detached(exe).map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    }
}

struct Exe { score: f64, size: u64, path: PathBuf }

fn collect(dir: &Path, depth: u8, out: &mut Vec<Exe>) {
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_lowercase();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            if depth > 0 && !SKIP_DIRS.contains(&name.as_str()) {
                collect(&path, depth - 1, out);
            }
        } else if name.ends_with(".exe") && !IGNORED.iter().any(|word| name.contains(word)) {
            let size = entry.metadata().map_or(0, |m| m.len());
            // Unreal Engine : le vrai jeu est dans Binaries\Win64 et se termine par -Shipping
            // Un « launcher » ouvre souvent seulement Battle.net ou une page du jeu : on le range après le vrai exécutable
            let boost = if name.contains("shipping") { 100.0 } else if name.contains("launcher") { 0.3 } else { 1.0 };
            out.push(Exe { score: size as f64 * boost, size, path });
        }
    }
}

/// Tous les exécutables plausibles d'un dossier de jeu (4 niveaux), du plus probable au moins probable.
fn candidates(dir: &Path) -> Vec<Exe> {
    let mut found = Vec::new();
    collect(dir, 4, &mut found);
    found.sort_by(|a, b| b.score.total_cmp(&a.score));
    found
}

/// Meilleur exécutable, et un drapeau « à vérifier » quand le choix est incertain.
pub(crate) fn best_exe(dir: &Path) -> Option<(PathBuf, bool)> {
    let found = candidates(dir);
    let best = found.first()?;
    let shipping = best.path.to_string_lossy().to_lowercase().contains("shipping");
    let doubt = !shipping && found.get(1).map_or(false, |next| next.size * 10 >= best.size * 3);
    Some((best.path.clone(), doubt))
}

/// Autres exécutables du dossier du jeu, pour corriger un mauvais choix.
#[tauri::command(async)]
pub fn list_exes(folders: Vec<String>, exe: String) -> Vec<String> {
    let exe = PathBuf::from(exe);
    let root = exe.ancestors().skip(1).find(|dir| dir.parent().map_or(false, |parent| {
        parent.file_name().map_or(false, |n| n.eq_ignore_ascii_case("common"))
            || folders.iter().any(|f| parent.to_string_lossy().eq_ignore_ascii_case(f.trim_end_matches('\\')))
    })).or_else(|| exe.parent()).unwrap_or(exe.as_path()).to_path_buf();
    candidates(&root).into_iter().map(|e| e.path.to_string_lossy().into_owned()).collect()
}

#[tauri::command]
pub fn open_key_page() -> Result<(), String> {
    open::that_detached("https://www.steamgriddb.com/profile/preferences/api").map_err(|e| e.to_string())
}

/// Valeurs d'une clé dans un fichier Valve (.vdf / .acf).
fn values<'a>(text: &'a str, key: &'a str) -> impl Iterator<Item = String> + 'a {
    text.lines().filter_map(move |line| {
        let mut parts = line.split('"').skip(1).step_by(2);
        (parts.next()? == key).then(|| parts.next().map(|v| v.replace("\\\\", "\\")))?
    })
}

fn steam_libraries() -> Vec<String> {
    let registry = Command::new("reg")
        .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
        .output()
        .ok()
        .and_then(|out| String::from_utf8_lossy(&out.stdout).split("REG_SZ").nth(1).map(|s| s.trim().to_string()));
    let root = registry.unwrap_or_else(|| r"C:\Program Files (x86)\Steam".into());
    let vdf = fs::read_to_string(Path::new(&root).join("steamapps/libraryfolders.vdf")).unwrap_or_default();
    values(&vdf, "path").collect()
}

fn steam_games() -> Vec<Game> {
    let mut found = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for library in steam_libraries() {
        let apps = Path::new(&library).join("steamapps");
        for entry in fs::read_dir(&apps).into_iter().flatten().flatten() {
            if entry.path().extension().map_or(true, |e| e != "acf") {
                continue;
            }
            let text = fs::read_to_string(entry.path()).unwrap_or_default();
            let first = |key| values(&text, key).next();
            let (Some(id), Some(name), Some(dir)) = (first("appid"), first("name"), first("installdir")) else { continue };
            // 228980 : redistribuables Steam, pas un jeu
            if id == "228980" || !seen.insert(id.clone()) {
                continue;
            }
            let Some((exe, _)) = best_exe(&apps.join("common").join(dir)) else { continue };
            let mut game = Game { name, exe: exe.to_string_lossy().into_owned(), source: "steam".into(), ..Game::default() };
            game.extra.insert("steam_appid".into(), id.into());
            found.push(game);
        }
    }
    found
}

/// Indique, pour chaque chemin, s'il a disparu du disque (désinstallation).
/// Un disque ou un dossier réseau injoignable n'est pas considéré comme « disparu ».
#[tauri::command(async)]
pub fn missing(paths: Vec<String>) -> Vec<bool> {
    paths
        .iter()
        .map(|p| {
            let path = Path::new(p);
            // Racine du disque (« F:\ ») : si elle n'existe pas, le disque est débranché, pas le jeu désinstallé
            let top = path.components().next().map(|c| PathBuf::from(format!("{}\\", c.as_os_str().to_string_lossy().trim_end_matches(['\\', '/']))));
            let reachable = top.is_some_and(|t| t.exists());
            reachable && !path.exists()
        })
        .collect()
}

/// Propose un jeu par sous-dossier dont aucun exécutable n'est déjà connu.
#[tauri::command(async)]
pub fn scan(app: tauri::AppHandle, folders: Vec<String>, known: Vec<String>, appids: Vec<String>, roots: Vec<String>) -> Vec<Game> {
    let mut known: Vec<PathBuf> = known.iter().map(|k| PathBuf::from(k.to_lowercase())).collect();
    // Les jeux déjà connus (même exécutable, même identifiant ou même dossier) sont marqués : l'interface
    // peut ainsi les reclasser (ex. un jeu Battle.net d'abord trouvé comme « Autres »).
    // Dossiers d'installation déjà associés à un jeu de la liste, même renommé ou modifié par l'utilisateur
    let known_roots: Vec<PathBuf> = roots.iter().map(|r| PathBuf::from(r.to_lowercase())).collect();
    let (stores, epic_report) = crate::stores::all();
    // Compte rendu Epic (utile si un jeu Epic n'est pas reconnu) : %APPDATA%\mylauncher\epic-scan.txt
    if let Ok(dir) = crate::config::data_dir(&app) {
        let _ = fs::write(dir.join("epic-scan.txt"), epic_report);
    }
    let mut found: Vec<Game> = steam_games()
        .into_iter()
        .chain(stores)
        .map(|mut g| {
            let id = g.extra.get("steam_appid").or_else(|| g.extra.get("store_id")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let root = g.extra.get("root").and_then(|v| v.as_str()).map(|r| PathBuf::from(r.to_lowercase()));
            let already = known.contains(&PathBuf::from(g.exe.to_lowercase()))
                || (!id.is_empty() && appids.iter().any(|known_id| *known_id == id))
                || root.map_or(false, |r| known_roots.contains(&r) || known.iter().any(|k| k.starts_with(&r)));
            if already {
                g.extra.insert("already".into(), true.into());
            }
            g
        })
        .collect();
    let mut seen = std::collections::HashSet::new();
    found.retain(|g| seen.insert(g.exe.to_lowercase()));
    // Le scan des dossiers ne reproposera pas ces jeux
    known.extend(found.iter().map(|g| PathBuf::from(g.exe.to_lowercase())));
    for entry in folders.iter().filter_map(|f| fs::read_dir(f).ok()).flat_map(|d| d.flatten()) {
        let dir = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = PathBuf::from(dir.to_string_lossy().to_lowercase());
        if name.eq_ignore_ascii_case("steam") || name.eq_ignore_ascii_case("steamlibrary") || known.iter().any(|k| k.starts_with(&lower)) {
            continue;
        }
        if let Some((exe, doubt)) = best_exe(&dir) {
            let mut game = Game { name, exe: exe.to_string_lossy().into_owned(), source: "other".into(), ..Game::default() };
            if doubt {
                game.extra.insert("check".into(), true.into());
            }
            found.push(game);
        }
    }
    found
}
