//! Icône de l'application selon le thème : la fenêtre (donc le bouton de la barre des tâches pendant que
//! l'appli tourne) suit le thème en direct ; les raccourcis Windows ne sont modifiés que sur demande.
use std::{fs, path::Path, process::Command};
use tauri::{image::Image, AppHandle, WebviewWindow};

fn bytes(theme: &str) -> (&'static [u8], &'static [u8], &'static str) {
    match theme {
        "matrix" => (&include_bytes!("../icons/icon-matrix.png")[..], &include_bytes!("../icons/icon-matrix.ico")[..], "icon-matrix.ico"),
        "thunder" => (&include_bytes!("../icons/icon-thunder.png")[..], &include_bytes!("../icons/icon-thunder.ico")[..], "icon-thunder.ico"),
        "fire" => (&include_bytes!("../icons/icon-fire.png")[..], &include_bytes!("../icons/icon-fire.ico")[..], "icon-fire.ico"),
        "noel" => (&include_bytes!("../icons/icon-noel.png")[..], &include_bytes!("../icons/icon-noel.ico")[..], "icon-noel.ico"),
        _ => (&include_bytes!("../icons/icon.png")[..], &include_bytes!("../icons/icon.ico")[..], "icon.ico"),
    }
}

/// Change l'icône de la fenêtre (et du bouton de la barre des tâches tant que l'appli est ouverte).
#[tauri::command(async)]
pub fn set_app_icon(window: WebviewWindow, theme: String) -> Result<(), String> {
    let (png, _, _) = bytes(&theme);
    window.set_icon(Image::from_bytes(png).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Applique l'icône du thème aux raccourcis MyLauncher (barre des tâches épinglée, Bureau, menu Démarrer).
/// Seule l'icône du raccourci change : ni l'exécutable ni le reste du raccourci ne sont touchés.
/// Renvoie le nombre de raccourcis mis à jour.
#[tauri::command(async)]
pub fn apply_shortcut_icon(app: AppHandle, theme: String) -> Result<u32, String> {
    let (_, ico, name) = bytes(&theme);
    // Le fichier .ico doit exister durablement : un raccourci ne contient qu'un chemin vers lui
    let dir = crate::config::data_dir(&app)?.join("icons");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(name);
    fs::write(&file, ico).map_err(|e| e.to_string())?;
    update_shortcuts(&file)
}

/// Crée « MyLauncher » dans le menu Démarrer (avec l'icône du thème) puis l'affiche dans l'Explorateur :
/// Windows interdit à une appli de s'épingler elle-même, l'épinglage se fait donc d'un clic droit sur ce raccourci.
#[tauri::command(async)]
pub fn create_start_shortcut(app: AppHandle, theme: String) -> Result<String, String> {
    let (_, ico, name) = bytes(&theme);
    let dir = crate::config::data_dir(&app)?.join("icons");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(name);
    fs::write(&file, ico).map_err(|e| e.to_string())?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    make_start_shortcut(&exe, &file)
}

#[cfg(windows)]
fn make_start_shortcut(exe: &Path, ico: &Path) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let q = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let script = format!(r#"
$dir = Join-Path ([Environment]::GetFolderPath('Programs')) ''
$lnk = Join-Path $dir 'MyLauncher.lnk'
$l = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$l.TargetPath = '{exe}'
$l.WorkingDirectory = Split-Path '{exe}'
$l.IconLocation = '{ico},0'
$l.Description = 'MyLauncher'
$l.Save()
Start-Process explorer.exe -ArgumentList "/select,`"$lnk`""
Write-Output $lnk
"#, exe = q(exe), ico = q(ico));
    let out = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| format!("PowerShell indisponible ({e})"))?;
    let path = String::from_utf8_lossy(&out.stdout).lines().last().unwrap_or("").trim().to_string();
    if out.status.success() && !path.is_empty() { Ok(path) } else { Err("Impossible de créer le raccourci.".into()) }
}

#[cfg(not(windows))]
fn make_start_shortcut(_exe: &Path, _ico: &Path) -> Result<String, String> { Err("Windows uniquement.".into()) }

#[cfg(windows)]
fn update_shortcuts(ico: &Path) -> Result<u32, String> {
    use std::os::windows::process::CommandExt;
    let path = ico.to_string_lossy().replace('\'', "''");
    let script = format!(r#"
$ico = '{path}'
$shell = New-Object -ComObject WScript.Shell
$dirs = @(
  [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory'),
  [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'),
  (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
)
$n = 0
foreach ($d in $dirs) {{
  if (-not (Test-Path $d)) {{ continue }}
  foreach ($f in Get-ChildItem -Path $d -Filter *.lnk -Recurse -Depth 2 -ErrorAction SilentlyContinue) {{
    try {{
      $l = $shell.CreateShortcut($f.FullName)
      if ($l.TargetPath -like '*\mylauncher.exe') {{ $l.IconLocation = "$ico,0"; $l.Save(); $n++ }}
    }} catch {{}}
  }}
}}
Add-Type -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);' -Name N -Namespace W
[W.N]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
& "$env:SystemRoot\System32\ie4uinit.exe" -show
Write-Output $n
"#);
    // CREATE_NO_WINDOW : pas de fenêtre PowerShell qui clignote
    let out = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| format!("PowerShell indisponible ({e})"))?;
    String::from_utf8_lossy(&out.stdout).lines().last().and_then(|l| l.trim().parse().ok()).ok_or_else(|| "Raccourcis illisibles.".to_string())
}

#[cfg(not(windows))]
fn update_shortcuts(_ico: &Path) -> Result<u32, String> { Ok(0) }
