$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Update-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' +
                [Environment]::GetEnvironmentVariable('Path','User') + ";$env:USERPROFILE\.cargo\bin"
}
function Test-Cmd($n) { [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Test-VC {
    $w = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    (Test-Path $w) -and (& $w -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)
}
function Install-Pkg($id, $extra) {
    Write-Host "Installation de $id..." -ForegroundColor Cyan
    winget install --id $id -e --force --accept-source-agreements --accept-package-agreements @extra
    Update-Path
}
function Invoke-Step($bloc) {
    & $bloc
    if ($LASTEXITCODE -ne 0) { throw "La commande a échoué : $bloc" }
}

try {
    Update-Path
    if (-not (Test-Cmd winget)) { throw "winget manquant : installe 'Programme d'installation d'application' depuis le Microsoft Store." }
    if (-not (Test-Cmd npm))    { Install-Pkg 'OpenJS.NodeJS.LTS' @() }
    if (-not (Test-Cmd rustup)) { Install-Pkg 'Rustlang.Rustup' @() }
    if (-not (Test-VC)) {
        Install-Pkg 'Microsoft.VisualStudio.2022.BuildTools' @('--override','--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
    }
    if (-not (Test-VC)) { throw "Outils C++ introuvables. Ajoute 'Développement Desktop en C++' via Visual Studio Installer." }

    Invoke-Step { rustup default stable-msvc }

    # Runtime C++ intégré à l'exe
    New-Item -ItemType Directory -Force 'src-tauri\.cargo' | Out-Null
    [IO.File]::WriteAllText("$PWD\src-tauri\.cargo\config.toml", "[target.x86_64-pc-windows-msvc]`nrustflags = [`"-C`", `"target-feature=+crt-static`"]`n")

    # Activation de l'installateur NSIS
    $conf = "$PWD\src-tauri\tauri.conf.json"
    $json = [IO.File]::ReadAllText($conf) | ConvertFrom-Json
    $json.bundle = [ordered]@{
        active  = $true
        targets = @('nsis')
        icon    = @('icons/icon.ico')
        windows = @{ webviewInstallMode = @{ type = 'embedBootstrapper' } }
    }
    [IO.File]::WriteAllText($conf, ($json | ConvertTo-Json -Depth 10))

    Invoke-Step { npm.cmd install }
    Invoke-Step { npm.cmd run build }

    $out = "$PWD\src-tauri\target\release\bundle\nsis"
    Write-Host "`nTerminé ! Installateur dans : $out" -ForegroundColor Green
    explorer.exe $out
}
catch {
    Write-Host "`nERREUR : $_" -ForegroundColor Red
}
Read-Host 'Entrée pour fermer'
