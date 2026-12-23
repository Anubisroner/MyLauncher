"""MyLauncher - Dev Tool : lance le mode dev, remet les données à zéro, compile et publie les versions sur GitHub. À placer à côté de package.json."""
import os
import queue
import datetime
import hashlib
import json
import re
import shutil
import subprocess
import threading
import webbrowser
import zipfile
import tkinter as tk
from tkinter import messagebox, ttk

ROOT = os.path.dirname(os.path.abspath(__file__))
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

# Dossier où MyLauncher enregistre ses données (identifiant défini dans tauri.conf.json)
APPDATA = os.environ.get("APPDATA", "")
DATA_DEV = os.path.join(APPDATA, "mylauncher_dev")  # lancé avec « npm run dev »
REPO = "Anubisroner/MyLauncher"                      # dépôt GitHub : code, site et versions
REPO_URL = f"https://github.com/{REPO}"
SITE_URL = "https://anubisroner.github.io/MyLauncher/"
DATA_APP = os.path.join(APPDATA, "mylauncher")      # version compilée
CONFIG_FILES = ("config.json", "config.tmp", "config.bak", "config.json.bak", ".window-state.json")

# Compilation : dossier « compilé » à côté de ce script, un sous-dossier par version
OUT = os.path.join(ROOT, "compilé")
TAURI = os.path.join(ROOT, "src-tauri")
SETTINGS = os.path.join(ROOT, "mylauncher_dev_tool.json")
OLD_SETTINGS = os.path.join(ROOT, "dev_launcher.json")  # ancien nom, lu une fois pour garder les réglages
LATEST = os.path.join(ROOT, "site", "latest.json")  # publié avec le site, lu par le site et par l'appli
PATCHNOTES = os.path.join(ROOT, "patchnotes.json")  # historique des nouveautés, une entrée par version
VERSION_RE = re.compile(r"^\d+(\.\d+){1,2}$")
CRT_STATIC = '[target.x86_64-pc-windows-msvc]\nrustflags = ["-C", "target-feature=+crt-static"]\n'

proc = None
compiling = False
deploying = False
clear_notes = False
lines = queue.Queue()


def running():
    return proc is not None and proc.poll() is None


def read_output(p):
    for line in p.stdout:
        lines.put(ANSI.sub("", line))
    lines.put(f"\n--- Arrêté (code {p.wait()}) ---\n")


def start():
    global proc
    if running():
        return
    if not os.path.isfile(os.path.join(ROOT, "package.json")):
        messagebox.showerror("MyLauncher", "package.json introuvable : place ce script dans le dossier du projet.")
        return
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        messagebox.showerror("MyLauncher", "npm introuvable. Installe Node.js.")
        return
    env = os.environ.copy()
    env["PATH"] += os.pathsep + os.path.expanduser(r"~\.cargo\bin")
    log.delete("1.0", "end")
    proc = subprocess.Popen(
        [npm, "run", "dev"], cwd=ROOT, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
        text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW,
    )
    threading.Thread(target=read_output, args=(proc,), daemon=True).start()


def stop():
    if running():
        # Fermeture normale d'abord : l'application enregistre sa position
        subprocess.run(["taskkill", "/IM", "mylauncher.exe"],
                       capture_output=True, creationflags=NO_WINDOW)
        try:
            proc.wait(timeout=5)
            return
        except subprocess.TimeoutExpired:
            pass
        # /T ferme aussi node, cargo et la fenêtre de l'application
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                       capture_output=True, creationflags=NO_WINDOW)


def wipe(data_dir, covers):
    """Supprime la configuration (et les jaquettes si demandé). Ne touche ni aux jeux ni aux icônes des raccourcis."""
    removed = []
    for name in CONFIG_FILES:
        path = os.path.join(data_dir, name)
        if os.path.isfile(path):
            os.remove(path)
            removed.append(name)
    folder = os.path.join(data_dir, "covers")
    if covers and os.path.isdir(folder):
        count = len(os.listdir(folder))
        shutil.rmtree(folder)
        removed.append(f"covers ({count} fichiers)")
    return removed


def load_settings():
    for path in (SETTINGS, OLD_SETTINGS):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            data.pop("nas", None)  # ancien réglage, plus utilisé
            return data
        except (OSError, ValueError):
            continue
    return {}


def save_settings(**values):
    data = {**load_settings(), **values}
    try:
        with open(SETTINGS, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except OSError:
        pass


def current_version():
    """Dernière version connue : la plus haute parmi latest.json, dossiers compilés, patchnotes.json,
    dernière compilation réussie et tauri.conf.json (qui peut être écrasé par un zip du projet)."""
    found = []

    def add(value):
        value = str(value or "").strip().lstrip("vV")
        if VERSION_RE.match(value):
            found.append(value)

    def read_json(path):
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    settings = load_settings()
    add(settings.get("last_version"))
    latest = read_json(LATEST)
    add(latest.get("version") if isinstance(latest, dict) else None)
    for entry in read_json(PATCHNOTES) or []:
        add(entry.get("version") if isinstance(entry, dict) else None)
    try:
        for name in os.listdir(OUT):
            add(name.replace("MyLauncher", "").strip())
    except OSError:
        pass
    conf = read_json(os.path.join(TAURI, "tauri.conf.json"))
    add(conf.get("version") if isinstance(conf, dict) else None)
    key = lambda v: [int(x) for x in v.split(".")]
    return max(found, key=key) if found else "1.0.0"


def version_choices(current):
    """Propositions du menu : même version, correctif, nouveauté, version majeure."""
    parts = [int(x) for x in current.split(".")] + [0] * 3
    major, minor, patch = parts[:3]
    return [
        f"{major}.{minor}.{patch + 1} — correctif",
        f"{major}.{minor + 1}.0 — nouveautés",
        f"{major + 1}.0.0 — version majeure",
        f"{current} — recompiler la même version",
    ]


def set_version(version):
    """Écrit le numéro de version dans tauri.conf.json, Cargo.toml et package.json."""
    def patch(path, pattern):
        if not os.path.isfile(path):
            return
        with open(path, encoding="utf-8") as f:
            text = f.read()
        text = re.sub(pattern, lambda m: m.group(1) + version + m.group(3), text, count=1, flags=re.M)
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(text)
    patch(os.path.join(TAURI, "tauri.conf.json"), r'("version"\s*:\s*")([^"]*)(")')
    patch(os.path.join(TAURI, "Cargo.toml"), r'(^version\s*=\s*")([^"]*)(")')
    patch(os.path.join(ROOT, "package.json"), r'("version"\s*:\s*")([^"]*)(")')


def command_env():
    env = os.environ.copy()
    env["PATH"] += os.pathsep + os.path.expanduser(r"~\.cargo\bin")
    env.update(GIT_TERMINAL_PROMPT="0", GH_PROMPT_DISABLED="1", GH_NO_UPDATE_NOTIFIER="1")  # aucune question invisible
    return env


def run_logged(command):
    """Lance une commande en envoyant sa sortie dans le journal ; renvoie son code de sortie."""
    env = command_env()
    p = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace",
                         creationflags=NO_WINDOW)
    for line in p.stdout:
        lines.put(ANSI.sub("", line))
    return p.wait()


def make_zip(exe, version):
    """Zip contenant uniquement MyLauncher.exe (jamais de dossier data) + son empreinte SHA-256."""
    path = os.path.join(OUT, f"MyLauncher-{version}.zip")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(exe, "MyLauncher.exe")
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return path, digest.hexdigest()


def record_notes(version, notes):
    """Ajoute (ou remplace) les nouveautés de cette version dans patchnotes.json ; renvoie l'historique, récent d'abord."""
    try:
        with open(PATCHNOTES, encoding="utf-8") as f:
            history = json.load(f)
    except (OSError, ValueError):
        history = []
    history = [h for h in history if h.get("version") != version]
    history.append({"version": version, "date": datetime.date.today().strftime("%d/%m/%Y"), "notes": notes})
    key = lambda h: [int(x) if x.isdigit() else 0 for x in h["version"].split(".")]
    history.sort(key=key, reverse=True)
    with open(PATCHNOTES, "w", encoding="utf-8", newline="\n") as f:
        json.dump(history, f, ensure_ascii=False, indent=2)
    return history


def find_tool(name, fallback):
    """Trouve git ou gh, même si le PATH n'est pas encore à jour après leur installation."""
    path = shutil.which(name) or os.path.join(os.environ.get("ProgramFiles", ""), fallback)
    if not os.path.isfile(path):
        raise RuntimeError(f"{name} introuvable. Installe-le avec winget (Git.Git ou GitHub.cli).")
    return path


def git(*args):
    return [find_tool("git", r"Git\cmd\git.exe"), *args]


def gh(*args):
    return [find_tool("gh", r"GitHub CLI\gh.exe"), *args]


def ask(command):
    """Lance une commande sans l'afficher ; renvoie (réussite, texte)."""
    p = subprocess.run(command, cwd=ROOT, env=command_env(), capture_output=True, stdin=subprocess.DEVNULL,
                       text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
    return p.returncode == 0, (p.stdout if p.returncode == 0 else p.stderr).strip()


def must(command, message):
    if run_logged(command) != 0:
        raise RuntimeError(message)


def check_github():
    """Vérifie que la publication est possible : dépôt, branche, connexion et visibilité."""
    ok, branch = ask(git("symbolic-ref", "--short", "HEAD"))
    if not ok:
        raise RuntimeError(f"Ce dossier n'est pas un dépôt Git utilisable : {branch}")
    if branch != "main":
        raise RuntimeError(f"Tu es sur la branche « {branch} ». Reviens sur main avant de publier.")
    if not ask(git("remote", "get-url", "origin"))[0]:
        raise RuntimeError("Le dossier n'est pas encore relié à GitHub (gh repo create).")
    ok, visibility = ask(gh("repo", "view", REPO, "--json", "visibility", "-q", ".visibility"))
    if not ok:
        raise RuntimeError(f"GitHub ne répond pas ou tu n'es pas connecté (gh auth login) : {visibility}")
    if visibility.upper() != "PUBLIC":
        raise RuntimeError("Le dépôt est privé : personne ne pourrait télécharger la version. Rends-le public d'abord.")
    must(git("fetch", "origin", "main"), "Impossible de lire le dépôt GitHub.")
    if not ask(git("merge-base", "--is-ancestor", "origin/main", "HEAD"))[0]:
        raise RuntimeError("GitHub contient des modifications que tu n'as pas ici. Lance « git pull » avant de publier.")


def commit_and_push(message):
    """Enregistre les fichiers déjà indexés, s'il y en a, puis envoie sur GitHub."""
    if not ask(git("diff", "--cached", "--quiet"))[0]:
        must(git("commit", "-m", message), "Le commit a échoué.")
    must(git("push", "origin", "HEAD:main"), "L'envoi sur GitHub a échoué.")


def publish(version, zip_path, sha, notes, history, exe_path):
    """Envoie le code, crée la Release, puis publie latest.json (dans cet ordre : jamais de json sans son zip)."""
    lines.put(f"\n=== Publication de MyLauncher {version} sur GitHub ===\n")
    tag = f"v{version}"
    must(git("add", "-u"), "git add a échoué.")  # seulement les fichiers déjà suivis : rien n'est publié par accident
    ok, extra = ask(git("-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard"))
    if ok and extra:
        lines.put("⚠ Nouveaux fichiers non envoyés (« git add » pour les ajouter) :\n  " + extra.replace("\n", "\n  ") + "\n")
    commit_and_push(f"MyLauncher {version}")

    text = "\n".join(f"- {note}" for note in notes) or "Améliorations diverses."
    if ask(gh("release", "view", tag, "--repo", REPO))[0]:  # même version republiée : on remplace ses fichiers
        must(gh("release", "upload", tag, exe_path, zip_path, "--clobber", "--repo", REPO), "L'envoi des fichiers a échoué.")
        must(gh("release", "edit", tag, "--notes", text, "--repo", REPO), "La mise à jour de la Release a échoué.")
    else:
        must(gh("release", "create", tag, exe_path, zip_path, "--title", f"MyLauncher {version}", "--notes", text,
                "--target", "main", "--latest", "--repo", REPO), "La création de la Release a échoué.")
    lines.put(f"✔ Version en ligne : {REPO_URL}/releases/tag/{tag}\n")

    manifest = {"version": version, "url": f"{REPO_URL}/releases/download/{tag}/{os.path.basename(zip_path)}",
                "sha256": sha, "size": os.path.getsize(exe_path), "history": history}
    with open(LATEST, "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    must(git("add", "site/latest.json"), "git add a échoué.")
    commit_and_push(f"Publie la mise à jour {version}")
    lines.put(f"✔ Mise à jour {version} publiée. Le site et l'appli la verront d'ici quelques minutes : {SITE_URL}\n")


def build(version, deploy, notes):
    global compiling, clear_notes
    try:
        if deploy:  # avant de compiler : inutile d'attendre plusieurs minutes si la publication est impossible
            check_github()
        lines.put(f"\n=== Compilation de MyLauncher {version} (quelques minutes) ===\n")
        subprocess.run(["taskkill", "/IM", "mylauncher.exe", "/F"], capture_output=True, creationflags=NO_WINDOW)
        set_version(version)
        cargo_dir = os.path.join(TAURI, ".cargo")
        os.makedirs(cargo_dir, exist_ok=True)
        config = os.path.join(cargo_dir, "config.toml")
        if not os.path.isfile(config):  # exécutable sans dépendance au runtime Visual C++
            with open(config, "w", encoding="utf-8", newline="\n") as f:
                f.write(CRT_STATIC)
        npm = shutil.which("npm.cmd") or shutil.which("npm")
        if not npm:
            raise RuntimeError("npm introuvable. Installe Node.js.")
        if not os.path.isdir(os.path.join(ROOT, "node_modules")) and run_logged([npm, "install"]) != 0:
            raise RuntimeError("npm install a échoué.")
        if run_logged([npm, "run", "build", "--", "--no-bundle"]) != 0:
            raise RuntimeError("La compilation a échoué (voir le journal ci-dessus).")
        exe = os.path.join(TAURI, "target", "release", "mylauncher.exe")
        if not os.path.isfile(exe):
            raise RuntimeError(f"Exécutable introuvable : {exe}")
        folder = os.path.join(OUT, f"MyLauncher {version}")
        if os.path.isdir(folder):
            shutil.rmtree(folder)  # repart d'un dossier vierge : aucun config.json ni jaquette
        os.makedirs(folder)
        packaged = os.path.join(folder, "MyLauncher.exe")
        shutil.copy2(exe, packaged)
        zip_path, sha = make_zip(packaged, version)
        lines.put(f"✔ Version portable prête : {folder}\n✔ Zip de mise à jour : {zip_path}\n")
        history = record_notes(version, notes)
        shutil.copy2(PATCHNOTES, os.path.join(folder, "patchnotes.json"))
        lines.put(f"✔ Patch note enregistré ({len(notes)} ligne(s)) : {PATCHNOTES}\n")
        save_settings(last_version=version)
        if deploy:
            publish(version, zip_path, sha, notes, history, packaged)
        clear_notes = True  # seulement si tout a réussi : en cas d'échec, les nouveautés restent dans la zone
        os.startfile(folder)
    except Exception as error:
        lines.put(f"✖ {error}\n")
    finally:
        compiling = False


def reset_data(label, data_dir, covers, kill_all):
    """Remet à zéro les données d'une version (dev ou compilée) après confirmation."""
    if not messagebox.askyesno(
        f"Remettre {label} à zéro",
        f"MyLauncher ({label}) va être fermé, puis sa configuration supprimée :\n"
        "• liste des jeux, dossiers, clé SteamGridDB, thème\n"
        "• position de la fenêtre"
        + ("\n• jaquettes téléchargées" if covers else "")
        + f"\n\nDossier : {data_dir}\nTes jeux ne sont pas touchés."
        + ("\n\nLe mode dev sera aussi fermé." if kill_all else ""),
        icon="warning",
    ):
        return
    was_running = running()
    stop()
    if proc:
        proc.wait()
    # Ferme l'appli qui tournerait encore, sinon elle réécrirait sa configuration
    subprocess.run(["taskkill", "/IM", "mylauncher.exe", "/F"], capture_output=True, creationflags=NO_WINDOW)
    try:
        removed = wipe(data_dir, covers)
        report = f"--- {label} remis à zéro : " + (", ".join(removed) if removed else "rien à supprimer") + " ---\n"
    except OSError as error:
        report = f"--- Échec : {error} ---\n"
    if was_running:
        start()
    lines.put(report)


def compile_app(deploy):
    global compiling, deploying
    if compiling:
        return
    version = (version_var.get().split() or [""])[0].lstrip("vV")  # « 0.4.1 — correctif » → « 0.4.1 »
    if not VERSION_RE.match(version):
        messagebox.showerror("Compiler", "Numéro de version invalide. Exemple : 1.0.0")
        return
    if not os.path.isfile(os.path.join(ROOT, "package.json")):
        messagebox.showerror("Compiler", "package.json introuvable : place ce script dans le dossier du projet.")
        return
    raw = notes_box.get("1.0", "end")
    notes = [line.strip(" \t-•*") for line in raw.splitlines() if line.strip(" \t-•*")]
    save_settings(notes=raw.strip())
    stop()
    if proc:
        proc.wait()
    compiling, deploying = True, deploy
    log.delete("1.0", "end")
    threading.Thread(target=build, args=(version, deploy, notes), daemon=True).start()


def open_folder(path):
    os.makedirs(path, exist_ok=True)
    os.startfile(path)


def restart():
    stop()
    if proc:
        proc.wait()
    start()


def quit_app():
    stop()
    remember_window()
    win.update()
    win.after(600, win.destroy)


was_compiling = False


def refresh():
    global clear_notes, was_compiling
    if was_compiling and not compiling:  # compilation terminée : la « dernière version » a changé
        refresh_version()
    was_compiling = compiling
    if clear_notes:  # version publiée : les nouveautés lui appartiennent, on repart d'une zone vide
        clear_notes = False
        notes_box.delete("1.0", "end")
        save_settings(notes="")
    while not lines.empty():
        log.insert("end", lines.get())
        log.see("end")
    on = running()
    enable(btn_start, not (on or compiling))
    enable(btn_stop, on)
    enable(btn_restart, on)
    enable(btn_compile, not compiling)
    enable(btn_deploy, not compiling)
    btn_compile["text"] = "⏳ Compilation…" if compiling and not deploying else "📦  Compiler"
    btn_deploy["text"] = "⏳ Compilation…" if compiling and deploying else "🚀  Compiler et publier"
    if compiling:
        state.set("⏳ Compilation en cours")
        state_label["fg"] = AMBER
    else:
        state.set("● Mode dev en cours" if on else "● Mode dev arrêté")
        state_label["fg"] = GREEN if on else MUTED
    win.after(150, refresh)


# ───────────────────────── Interface ─────────────────────────
BG, CARD, FIELD, LINE = "#13101f", "#1c1830", "#110e1c", "#2d2748"
TEXT, MUTED = "#efeaff", "#9a92b8"
GREEN, AMBER, RED = "#5fd38d", "#ffb547", "#ff7b72"
KINDS = {  # fond, texte, survol
    "primary": (GREEN, BG, "#7fe3a6"),
    "accent": (AMBER, BG, "#ffc873"),
    "danger": ("#3a1f2a", RED, "#4d2535"),
    "ghost": ("#2a2442", TEXT, "#383058"),
}
OFF = "#221d38"  # fond d'un bouton désactivé
FONT = "Segoe UI"

win = tk.Tk()
win.option_add("*TCombobox*Listbox.background", "#1c1830")
win.option_add("*TCombobox*Listbox.foreground", "#efeaff")
win.option_add("*TCombobox*Listbox.selectBackground", "#5fd38d")
win.option_add("*TCombobox*Listbox.selectForeground", "#13101f")
win.title("MyLauncher - Dev Tool")
win.geometry("920x880")
GEOMETRY = re.compile(r"^(\d+)x(\d+)\+(-?\d+)\+(-?\d+)$")


def screen_area():
    """Zone couverte par tous les écrans (négative si un écran est à gauche/au-dessus du principal)."""
    try:
        import ctypes
        get = ctypes.windll.user32.GetSystemMetrics
        return get(76), get(77), get(76) + get(78), get(77) + get(79)
    except (AttributeError, OSError):
        return 0, 0, win.winfo_screenwidth(), win.winfo_screenheight()


def restore_window():
    saved = load_settings().get("window", {})
    match = GEOMETRY.match(saved.get("geometry", ""))
    if not match:
        return
    w, h, x, y = map(int, match.groups())
    left, top, right, bottom = screen_area()
    # Ne restaure que si la barre de titre reste atteignable (écran débranché, résolution changée…)
    if left - w + 120 <= x <= right - 120 and top <= y <= bottom - 60:
        win.geometry(f"{w}x{h}+{x}+{y}")
    if saved.get("zoomed"):
        win.state("zoomed")


save_timer = None


def remember_window(_event=None):
    global save_timer
    if _event is not None and _event.widget is not win:
        return
    if save_timer:
        win.after_cancel(save_timer)

    def write():
        zoomed = win.state() == "zoomed"
        if not zoomed:  # en plein écran on garde la dernière taille « normale »
            save_settings(window={"geometry": win.geometry(), "zoomed": False})
        else:
            previous = load_settings().get("window", {})
            save_settings(window={"geometry": previous.get("geometry", ""), "zoomed": True})
    save_timer = win.after(500, write)


restore_window()
win.bind("<Configure>", remember_window)
win.minsize(780, 700)
win.configure(bg=BG)
style = ttk.Style(win)  # après la création de la fenêtre (sinon Tk ouvre une seconde fenêtre vide)
style.theme_use("clam")
style.configure("TCombobox", fieldbackground=FIELD, background=LINE, foreground=TEXT, arrowcolor=TEXT,
                      bordercolor=LINE, lightcolor=FIELD, darkcolor=FIELD, selectbackground=FIELD, selectforeground=TEXT)
style.map("TCombobox", fieldbackground=[("readonly", FIELD)], foreground=[("readonly", TEXT)])


def btn(parent, text, command, kind="ghost", **options):
    bg, fg, hover = KINDS[kind]
    b = tk.Button(parent, text=text, command=command, bg=bg, fg=fg, activebackground=hover, activeforeground=fg,
                  disabledforeground="#6d6688", relief="flat", bd=0, highlightthickness=0, padx=14, pady=7, cursor="hand2",
                  font=(FONT, 10, "bold" if kind in ("primary", "accent") else "normal"), **options)
    b.base = bg
    b.bind("<Enter>", lambda e: b["state"] == "normal" and b.config(bg=hover))
    b.bind("<Leave>", lambda e: b.config(bg=bg if b["state"] == "normal" else OFF))
    return b


def enable(b, on):
    b["state"] = "normal" if on else "disabled"
    b["cursor"] = "hand2" if on else "arrow"
    b.config(bg=b.base if on else OFF)


def card(parent, title, subtitle):
    frame = tk.Frame(parent, bg=CARD, highlightbackground=LINE, highlightthickness=1)
    tk.Label(frame, text=title, bg=CARD, fg=TEXT, font=(FONT, 12, "bold")).pack(anchor="w", padx=16, pady=(14, 0))
    note = tk.Label(frame, text=subtitle, bg=CARD, fg=MUTED, font=(FONT, 9), justify="left", wraplength=360)
    note.pack(anchor="w", padx=16, pady=(2, 10))
    frame.bind("<Configure>", lambda e: note.config(wraplength=max(200, e.width - 36)))
    body = tk.Frame(frame, bg=CARD)
    body.pack(fill="x", padx=16, pady=(0, 14))
    return frame, body


def entry(parent, variable, width=None):
    return tk.Entry(parent, textvariable=variable, width=width, relief="flat", bg=FIELD, fg=TEXT, insertbackground=TEXT,
                    font=(FONT, 10), highlightthickness=1, highlightbackground=LINE, highlightcolor=GREEN)


def check(parent, text, variable):
    return tk.Checkbutton(parent, text=text, variable=variable, bg=CARD, fg=MUTED, selectcolor=FIELD, activebackground=CARD,
                          activeforeground=TEXT, font=(FONT, 9), bd=0, highlightthickness=0, cursor="hand2")


top = tk.Frame(win, bg=BG)
top.pack(fill="x", padx=18, pady=(16, 10))
tk.Label(top, text="My", bg=BG, fg=TEXT, font=(FONT, 18, "bold italic")).pack(side="left")
tk.Label(top, text="Launcher", bg=BG, fg=GREEN, font=(FONT, 18, "bold italic")).pack(side="left")
tk.Label(top, text="  Dev Tool", bg=BG, fg=MUTED, font=(FONT, 12)).pack(side="left", pady=(6, 0))
state = tk.StringVar()
state_label = tk.Label(top, textvariable=state, bg=BG, font=(FONT, 10, "bold"))
state_label.pack(side="right")

columns = tk.Frame(win, bg=BG)
columns.pack(fill="x", padx=18)
columns.columnconfigure((0, 1), weight=1, uniform="cards")

dev_card, dev = card(columns, "🧪  Mode développement", "Lance l'appli avec « npm run dev ». Ses données sont à part (mylauncher_dev) : la version compilée n'est jamais touchée.")
dev_card.grid(row=0, column=0, sticky="nsew", padx=(0, 6))
row = tk.Frame(dev, bg=CARD)
row.pack(fill="x")
btn_start = btn(row, "▶  Lancer", start, "primary")
btn_stop = btn(row, "■  Arrêter", stop)
btn_restart = btn(row, "⟳  Relancer", restart, "accent")
for b in (btn_start, btn_stop, btn_restart):
    b.pack(side="left", padx=(0, 6))
dev_covers = tk.BooleanVar(value=True)
btn(dev, "↺  Remettre le mode dev à zéro", lambda: reset_data("le mode dev", DATA_DEV, dev_covers.get(), False), "danger").pack(fill="x", pady=(12, 0))
check(dev, "supprimer aussi les jaquettes", dev_covers).pack(anchor="w", pady=(4, 0))
btn(dev, "📁  Ouvrir les données du mode dev", lambda: open_folder(DATA_DEV)).pack(fill="x", pady=(8, 0))

app_card, app = card(columns, "📦  Version compilée", "L'appli telle que la verront les utilisateurs. Ses données sont dans %APPDATA%\\mylauncher.")
app_card.grid(row=0, column=1, sticky="nsew", padx=(6, 0))
app_covers = tk.BooleanVar(value=True)
btn(app, "↺  Remettre la version compilée à zéro", lambda: reset_data("la version compilée", DATA_APP, app_covers.get(), True), "danger").pack(fill="x")
check(app, "supprimer aussi les jaquettes", app_covers).pack(anchor="w", pady=(4, 0))
btn(app, "📁  Ouvrir les données de la version compilée", lambda: open_folder(DATA_APP)).pack(fill="x", pady=(8, 0))
btn(app, "📁  Ouvrir le dossier des versions compilées", lambda: open_folder(OUT)).pack(fill="x", pady=(8, 0))

settings = load_settings()
latest_version = current_version()
version_choices_list = version_choices(latest_version)
version_var = tk.StringVar(value=version_choices_list[0])
release_card, release = card(win, "🚀  Nouvelle version", "Compiler crée l'appli dans le dossier « compilé ». Publier fait la même chose, puis envoie le code, le site et la version sur GitHub : les utilisateurs verront alors la mise à jour.")
release_card.pack(fill="x", padx=18, pady=(12, 0))
release.columnconfigure(1, weight=1)
version_label = tk.Label(release, text="", bg=CARD, fg=MUTED, font=(FONT, 9))
version_label.grid(row=0, column=0, sticky="w")
version_row = tk.Frame(release, bg=CARD)
version_row.grid(row=1, column=0, sticky="w", padx=(0, 14))
version_box = ttk.Combobox(version_row, textvariable=version_var, width=30, font=(FONT, 10))
version_box.pack(side="left", ipady=3)


def refresh_version():
    """Relit la dernière version (latest.json, dossier compilé, notes) et remet les propositions à jour."""
    latest = current_version()
    choices = version_choices(latest)
    version_label.config(text=f"Version à publier (dernière : {latest})")
    version_box["values"] = choices
    version_var.set(choices[0])


btn(version_row, "⟳", refresh_version).pack(side="left", padx=(6, 0))
refresh_version()
tk.Label(release, text="En ligne", bg=CARD, fg=MUTED, font=(FONT, 9)).grid(row=0, column=1, sticky="w")
links_row = tk.Frame(release, bg=CARD)
links_row.grid(row=1, column=1, sticky="w")
btn(links_row, "🌐  Site", lambda: webbrowser.open(SITE_URL)).pack(side="left")
btn(links_row, "🏷  Versions", lambda: webbrowser.open(f"{REPO_URL}/releases")).pack(side="left", padx=(6, 0))
btn(links_row, "Dépôt GitHub", lambda: webbrowser.open(REPO_URL)).pack(side="left", padx=(6, 0))
tk.Label(release, text="Nouveautés de cette version (une ligne = une nouveauté)", bg=CARD, fg=MUTED, font=(FONT, 9)).grid(row=2, column=0, columnspan=2, sticky="w", pady=(12, 0))
notes_box = tk.Text(release, height=3, relief="flat", bg=FIELD, fg=TEXT, insertbackground=TEXT, font=(FONT, 10), wrap="word",
                    highlightthickness=1, highlightbackground=LINE, highlightcolor=GREEN, padx=8, pady=6)
notes_box.grid(row=3, column=0, columnspan=2, sticky="ew", pady=(4, 0))
notes_box.insert("1.0", settings.get("notes", ""))
actions = tk.Frame(release, bg=CARD)
actions.grid(row=4, column=0, columnspan=2, sticky="ew", pady=(12, 0))
btn_compile = btn(actions, "📦  Compiler", lambda: compile_app(False))
btn_compile.pack(side="left")
btn_deploy = btn(actions, "🚀  Compiler et publier", lambda: compile_app(True), "primary")
btn_deploy.pack(side="left", padx=(8, 0))
tk.Label(actions, text="Publier = code modifié + version + site envoyés sur GitHub (public)", bg=CARD, fg=MUTED, font=(FONT, 9)).pack(side="left", padx=(12, 0))

tk.Label(win, text="Journal", bg=BG, fg=MUTED, font=(FONT, 9)).pack(anchor="w", padx=20, pady=(12, 2))
log_frame = tk.Frame(win, bg=BG)
log_frame.pack(fill="both", expand=True, padx=18, pady=(0, 16))
log = tk.Text(log_frame, bg=CARD, fg=TEXT, relief="flat", font=("Consolas", 9), wrap="word", highlightthickness=1,
              highlightbackground=LINE, padx=10, pady=8)
scroll = tk.Scrollbar(log_frame, command=log.yview, relief="flat", troughcolor=BG, bd=0)
log["yscrollcommand"] = scroll.set
scroll.pack(side="right", fill="y")
log.pack(side="left", fill="both", expand=True)

win.protocol("WM_DELETE_WINDOW", quit_app)
refresh()
win.mainloop()
