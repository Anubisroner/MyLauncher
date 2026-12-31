// Interface de MyLauncher. Le moteur (détection, lancement, fichiers) est en Rust : on l'appelle avec invoke().
// Chargés à côté : effects.js (décors animés), support.js (formulaire de support) et gamepad.js (manette).
const { invoke, convertFileSrc } = window.__TAURI__.core;
const { open } = window.__TAURI__.dialog;
const $ = selector => document.querySelector(selector);
const editor = $("#editor"), form = editor.querySelector("form");
const LABELS = { all: "Tous les jeux", recent: "Récents", steam: "Steam", epic: "Epic Games", ubisoft: "Ubisoft", battlenet: "Battle.net", rockstar: "Rockstar", other: "Autres", hidden: "Masqués" };
// Thèmes : en ajouter un = une ligne ici et un bloc [data-theme] dans style.css.
// `secret` = l'énigme de l'easter egg qui le débloque : elle s'affiche toute seule dans « À savoir ».
// `season` = thème saisonnier : "on" le propose, "off" le retire de la liste. Se règle avec la case à cocher du Dev Tool.
const THEMES = [
  { id: "xbox", label: "🎮 Xbox", logo: "logo.png" },
  { id: "noel", label: "🎄 Noël", logo: "logo-noel.png", animated: true, season: "off" },
  { id: "matrix", label: "💊 Matrix", logo: "logo-matrix.png", animated: true, secret: "Pour qui parle tous les langages, la lumière se fait." },
  { id: "thunder", label: "⚡ Thunder", logo: "logo-thunder.png", animated: true, secret: "Qui cherche mon nom récolte la tempête." },
  { id: "fire", label: "🌋 Anniversary", logo: "logo-fire.png", animated: true, secret: "Quarante coups auront servi à le forger." },
];
const isUnlocked = id => (config.unlocked ?? []).includes(id);
const availableThemes = () => THEMES.filter(theme => theme.season !== "off" && (!theme.secret || isUnlocked(theme.id)));
const currentTheme = () => availableThemes().find(theme => theme.id === config.theme) ?? THEMES[0];
const LOGOS = ["steam", "epic", "ubisoft", "battlenet", "rockstar"]; // onglets affichés avec leur logo (ui/logos/)
const ORDER = ["all", "recent", "steam", "epic", "ubisoft", "battlenet", "rockstar", "other", "hidden"];

let config = { folders: [], games: [] };
let filter = "all", letter = null;
let shown = []; // jeux affichés dans la grille : filtre, lettre et recherche compris

// Barre d'état en bas de la fenêtre : un message à la fois, effacé après 12 s (sauf pendant un scan)
let clearTimer;
const busy = () => $("#statusbar").classList.contains("busy");
function settle() {
  clearTimeout(clearTimer);
  if (!busy() && $("#status").textContent) clearTimer = setTimeout(() => say(""), 12000);
}
function say(text, detail = text) {
  $("#status").textContent = text;
  $("#status").title = detail;
  $("#statusbar").classList.toggle("show", !!text);
  settle();
}
const active = () => config.games.filter(game => !game.manually_removed);
const matches = (game, key) => key === "hidden" ? game.hidden
  : !game.hidden && (key === "all" || (key === "recent" ? game.last_played : game.source === key));
// Lettre de classement : sans accent, « # » pour les chiffres et symboles
const initial = name => {
  const first = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
};
const save = () => invoke("save_config", { config }).catch(say);

function node(tag, props, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

// Notification de lancement : un seul message à la fois, qui se ferme tout seul.
function toast(game, text) {
  const thumb = node("div", { className: "thumb" }, game.name.charAt(0));
  if (game.cover) thumb.replaceChildren(node("img", { src: convertFileSrc(game.cover), alt: "" }));
  const label = node("small", {}, text);
  const element = node("div", { className: "toast busy", role: "status" },
    thumb, node("div", {}, node("strong", {}, game.name), label), node("i", { className: "bar" }));
  $("#toasts").replaceChildren(element);
  return {
    done(message, kind = "ok", delay = 2200) {
      element.className = `toast ${kind}`;
      label.textContent = message;
      setTimeout(() => element.classList.add("leaving"), delay);
      setTimeout(() => element.remove(), delay + 300);
    },
  };
}

/* ───── Grille et filtres ───── */
// Jaquette du jeu, ou sa première lettre s'il n'en a pas
function coverBox(game) {
  const cover = node("div", { className: "cover" }, game.name.charAt(0));
  if (game.cover) {
    const img = node("img", { src: convertFileSrc(game.cover), loading: "lazy", decoding: "async", alt: "" });
    img.onerror = () => img.replaceWith(game.name.charAt(0));
    cover.replaceChildren(img);
  }
  return cover;
}

async function launch(game) {
  const t = toast(game, "Lancement en cours…");
  try {
    await invoke("launch", { game });
    game.last_played = Date.now();
    save();
    tabs();
    t.done("C’est parti !");
  } catch (error) {
    t.done(String(error), "error", 7000);
  }
}

function card(game) {
  const cover = coverBox(game);
  if (game.check) cover.append(node("span", { className: "warn", textContent: "⚠", title: "Plusieurs exécutables possibles : vérifie celui-ci (clic droit)" }));
  return node("button", {
    className: "game",
    title: "Clic : lancer · Clic droit : modifier",
    onclick: () => launch(game),
    oncontextmenu: event => { event.preventDefault(); edit(game); },
  }, cover, node("span", {}, game.name));
}

// Onglets : « Tous », « Récents », une plateforme par onglet, « Masqués ». Seuls ceux qui ont des jeux s'affichent.
function tabs() {
  const others = [...new Set(active().map(game => game.source))].filter(source => source && !ORDER.includes(source));
  const keys = [...ORDER.slice(0, -1), ...others, "hidden"]
    .filter(key => key === "all" || key === "hidden" || active().some(game => matches(game, key)));
  if (!keys.includes(filter)) filter = "all";
  $("#filters").replaceChildren(...keys.map(key => {
    const name = LABELS[key] ?? key, logo = LOGOS.includes(key);
    return node("button", {
      className: logo ? "logo-tab" : "",
      title: `${name} (${active().filter(game => matches(game, key)).length})`,
      ariaLabel: name,
      ariaPressed: String(key === filter),
      onclick: () => { filter = key; letter = null; render(); },
    }, logo ? node("img", { src: `logos/${key}.png`, alt: "", draggable: false }) : name);
  }));
  $("#filters [aria-pressed=true]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

// Écran du premier lancement : repris des couleurs et du logo du thème actif
function welcome() {
  const step = (icon, text) => node("li", {}, node("span", { className: "ico" }, icon), text);
  return node("section", { className: "welcome" },
    node("img", { className: "app-logo hero", src: currentTheme().logo, alt: "" }),
    node("p", { className: "kicker" }, "Bienvenue sur"),
    node("div", { className: "brand big" }, "My", node("b", {}, "Launcher")),
    node("p", { className: "tagline" }, "Tous tes jeux, au même endroit."),
    node("ul", { className: "steps" },
      step("📁", "Choisis tes dossiers de jeux"),
      step("✨", "On trouve tes jeux et leurs jaquettes"),
      step("🎮", "Tu n’as plus qu’à jouer")),
    node("button", { className: "primary cta", textContent: "Commencer", onclick: openPrefs }),
    node("small", {}, "Steam, Epic, Ubisoft, Battle.net et Rockstar sont détectés automatiquement."));
}

const collator = new Intl.Collator("fr", { numeric: true }); // créé une fois : bien plus rapide que localeCompare

function render() {
  tabs();
  const query = $("#search").value.trim().toLowerCase();
  let games = active().filter(game => matches(game, filter) && game.name.toLowerCase().includes(query));

  const present = new Set(games.map(game => initial(game.name)));
  if (letter && !present.has(letter)) letter = null;
  $("#letters").replaceChildren(...["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(char => node("button", {
    textContent: char, disabled: !present.has(char), ariaPressed: String(char === letter),
    onclick: () => { letter = letter === char ? null : char; render(); },
  })));
  if (letter) games = games.filter(game => initial(game.name) === letter);

  games = filter === "recent"
    ? games.sort((a, b) => b.last_played - a.last_played).slice(0, 24)
    : games.sort((a, b) => collator.compare(a.name, b.name));
  shown = games;
  $("#grid").replaceChildren(...games.map(card));

  const empty = !active().length;
  document.body.classList.toggle("empty", empty);
  $("#grid").classList.toggle("empty", empty);
  $("#total").textContent = empty ? "" : `${LABELS[filter] ?? filter} · ${games.length} jeu${games.length > 1 ? "x" : ""}`;
  if (empty) $("#grid").replaceChildren(welcome());
}

/* ───── Jeu au hasard : propose un jeu parmi ceux affichés, sans le lancer ───── */
let drawn = null;

function drawGame() {
  if (!shown.length) { say("Aucun jeu à proposer ici : change de filtre ou de recherche."); return; }
  const others = shown.filter(game => game !== drawn); // jamais deux fois de suite le même
  const pool = others.length ? others : shown;
  drawn = pool[Math.floor(Math.random() * pool.length)];
  $("#random-cover").replaceChildren(coverBox(drawn));
  $("#random-name").replaceChildren(node("span", { textContent: drawn.name, title: drawn.name }));
  $("#random-from").textContent = $("#total").textContent;
  $("#random-next").disabled = shown.length < 2;
  if (!$("#random-modal").open) $("#random-modal").showModal();
}

$("#random").onclick = drawGame;
$("#random-next").onclick = drawGame;
$("#random-play").onclick = () => { $("#random-modal").close(); launch(drawn); };

/* ───── Fiche d'un jeu ───── */
function edit(game) {
  const isNew = !game;
  game ??= { name: "", exe: "", cover: null, hidden: false, source: "other" };
  form.elements.title.value = game.name;
  form.elements.exe.value = game.exe;
  // Plateforme : celle détectée, modifiable à la main (le jeu se range alors dans le bon filtre)
  const platforms = ORDER.filter(key => !["all", "recent", "hidden"].includes(key));
  if (!platforms.includes(game.source)) platforms.push(game.source);
  form.elements.source.replaceChildren(...platforms.map(key =>
    node("option", { value: key, textContent: key === "other" ? "Aucune (Autres)" : LABELS[key] ?? key })));
  form.elements.source.value = game.source || "other";
  form.elements.cover.value = game.cover ?? "";
  form.elements.hidden.checked = game.hidden;
  form.elements.args.value = game.args ?? "";
  form.elements.url.value = "";
  $("#cand-row").hidden = true;
  $("#exe-hint").textContent = game.check ? "Plusieurs exécutables possibles dans ce dossier : vérifie celui-ci." : "";
  if (!isNew) {
    invoke("list_exes", { folders: config.folders, exe: game.exe }).then(list => {
      const others = list.filter(path => path.toLowerCase() !== game.exe.toLowerCase());
      $("#candidates").replaceChildren(
        node("option", { value: "", textContent: "Choisir un autre exécutable…" }),
        ...others.map(path => node("option", { value: path, textContent: path.split("\\").slice(-3).join("\\") })));
      $("#cand-row").hidden = !others.length;
    }).catch(() => {});
  }
  $("#hint").textContent = "";
  resetFinder(game);
  preview();
  $("#delete").hidden = isNew;
  editor.returnValue = "cancel";
  editor.onclose = async () => {
    // Échap ou croix : rien à enregistrer
    if (!["save", "delete"].includes(editor.returnValue)) return;
    if (editor.returnValue === "delete") {
      // Conservé dans le fichier pour que le scan ne le repropose pas
      Object.assign(game, { hidden: true, manually_removed: true });
    } else {
      const exe = form.elements.exe.value.trim();
      // Un autre exécutable ne doit plus passer par l'ancien identifiant Steam
      if (!isNew && exe !== game.exe) delete game.steam_appid;
      Object.assign(game, {
        name: form.elements.title.value.trim(), exe,
        cover: form.elements.cover.value.trim() || null,
        hidden: form.elements.hidden.checked,
      });
      delete game.check;
      const source = form.elements.source.value;
      if (source !== (game.source || "other")) {
        // Plateforme choisie à la main : le jeu se lance par son exécutable, sans l'ancien lancement automatique
        for (const key of ["steam_appid", "store_id", "uri"]) delete game[key];
        game.source = source;
      }
      const args = form.elements.args.value.trim();
      if (args) game.args = args; else delete game.args;
      if (isNew) config.games.push(game);
    }
    await save();
    render();
  };
  editor.showModal();
}

editor.addEventListener("click", async event => {
  const kind = event.target.dataset.pick;
  if (!kind) return;
  const extensions = kind === "exe" ? ["exe"] : ["jpg", "jpeg", "png", "webp"];
  const path = await open({ filters: [{ name: kind, extensions }] });
  if (path) form.elements[kind].value = path;
  if (path && kind === "cover") choose(null);
  preview();
});

$("#add").onclick = () => edit();
$("#candidates").onchange = event => { if (event.target.value) form.elements.exe.value = event.target.value; };

document.querySelectorAll("[data-window]").forEach(button => {
  button.onclick = () => window.__TAURI__.window.getCurrentWindow()[button.dataset.window]();
});

document.querySelectorAll(".close").forEach(button => {
  button.onclick = () => button.closest("dialog").close("cancel");
});

// Clic dans le vide, autour d'une fenêtre : comme sa croix (sans effet si elle est désactivée, pendant une mise à jour).
// Le clic doit commencer et finir dehors : sélectionner du texte en débordant ne ferme rien.
document.querySelectorAll("dialog").forEach(dialog => {
  const isOutside = event => {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
  };
  let startedOutside = false;
  dialog.addEventListener("pointerdown", event => { startedOutside = isOutside(event); });
  dialog.addEventListener("click", event => {
    if (startedOutside && isOutside(event)) dialog.querySelector(".close").click();
  });
});

function preview() {
  const path = form.elements.cover.value.trim();
  $("#preview").hidden = !path && !chosen;
  if (chosen) $("#preview").src = chosen.thumb;
  else if (path) $("#preview").src = convertFileSrc(path);
}

// Jaquettes : Google Images dans une fenêtre de l'appli (picker.rs), ou liste de Steam et SteamGridDB (covers.rs).
// L'image choisie n'est téléchargée qu'au moment d'enregistrer.
let chosen = null, finderGame = null, searchId = 0;

function choose(cover) {
  chosen = cover;
  document.querySelectorAll("#covers button").forEach(tile => { tile.ariaPressed = String(tile.cover === cover); });
}

function resetFinder(game) {
  searchId++; // une recherche encore en cours est ignorée
  finderGame = game;
  $("#finder").hidden = true;
  $("#cover-link").open = false;
  $("#cover-query").value = "";
  $("#covers").replaceChildren();
  choose(null);
}

function coverTile(cover) {
  const img = node("img", { src: cover.thumb, alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer" });
  const tile = node("button", { type: "button", title: cover.name, ariaLabel: `Jaquette : ${cover.name}`, ariaPressed: "false", cover }, img);
  img.onerror = () => tile.remove();
  tile.onclick = () => { choose(cover); $("#hint").textContent = ""; preview(); };
  return tile;
}

async function findCovers() {
  const query = $("#cover-query").value.trim(), status = $("#finder-status");
  if (!query) { status.textContent = "Écris le nom du jeu à chercher."; $("#cover-query").focus(); return; }
  const id = ++searchId, key = config.api_key ?? "";
  // L'identifiant Steam donne la bonne jaquette à coup sûr, sauf si on cherche un autre nom
  const appid = query === finderGame.name ? finderGame.steam_appid ?? null : null;
  status.textContent = "Recherche des jaquettes…";
  $("#covers").replaceChildren();
  choose(null);
  preview();
  try {
    const { covers, notice } = await invoke("find_covers", { query, appid, key });
    if (id !== searchId) return;
    $("#covers").replaceChildren(...covers.map(coverTile));
    const result = covers.length ? "Clique sur une jaquette, puis sur Enregistrer." : "Aucune jaquette trouvée : essaie un nom plus court ou le nom anglais.";
    const advice = notice ?? (key ? "" : "Pour en avoir beaucoup plus, ajoute ta clé gratuite dans Réglages › Jaquettes.");
    status.textContent = `${result} ${advice}`.trim();
    $("#finder").scrollIntoView({ block: "nearest" });
  } catch (error) {
    if (id === searchId) status.textContent = String(error);
  }
}

$("#find-cover").onclick = () => {
  const name = form.elements.title.value.trim();
  if (!name) { $("#hint").textContent = "Saisis d’abord le nom du jeu."; return; }
  $("#hint").textContent = "";
  invoke("open_picker", { name }).catch(error => { $("#hint").textContent = String(error); });
};
window.__TAURI__.event.listen("cover-picked", ({ payload: url }) => {
  if (!editor.open) return;
  choose({ name: "", thumb: url, url });
  $("#hint").textContent = "Clique sur Enregistrer pour garder cette jaquette.";
  preview();
  $("#preview").scrollIntoView({ block: "nearest" });
});

$("#find-official").onclick = () => {
  $("#finder").hidden = false;
  $("#cover-query").value = form.elements.title.value.trim();
  findCovers();
};
$("#cover-search").onclick = findCovers;
$("#cover-query").onkeydown = event => {
  if (event.key !== "Enter") return;
  event.preventDefault(); // sinon Entrée enregistrerait la fiche
  findCovers();
};

form.addEventListener("submit", async event => {
  if (event.submitter?.value !== "save" || !chosen) return;
  event.preventDefault(); // la fiche reste ouverte jusqu'à la fin du téléchargement
  const save = event.submitter, id = searchId;
  if (save.disabled) return;
  save.disabled = true;
  $("#hint").textContent = "Téléchargement de la jaquette…";
  try {
    const path = await invoke("cover_from_url", { name: form.elements.title.value, url: chosen.url });
    if (!editor.open || id !== searchId) return; // fermée entre-temps
    form.elements.cover.value = path;
    editor.close("save");
  } catch (error) {
    $("#hint").textContent = String(error);
    $("#hint").scrollIntoView({ block: "nearest" });
  } finally {
    save.disabled = false;
  }
});

async function useUrl() {
  const url = form.elements.url.value.trim();
  if (!url) return;
  const submit = form.querySelector('[value="save"]');
  submit.disabled = true;
  $("#hint").textContent = "Téléchargement de l’image…";
  try {
    form.elements.cover.value = await invoke("cover_from_url", { name: form.elements.title.value, url });
    choose(null);
    $("#hint").textContent = "";
    preview();
  } catch (error) {
    $("#hint").textContent = String(error);
  }
  submit.disabled = false;
}

form.elements.url.onchange = useUrl;
form.elements.cover.onchange = () => { choose(null); preview(); };
$("#paste").onclick = async () => {
  try {
    form.elements.url.value = (await window.__TAURI__.clipboardManager.readText()).trim();
    useUrl();
  } catch {
    $("#hint").textContent = "Le presse-papiers ne contient pas de texte.";
  }
};

/* ───── Détection des jeux ───── */
// Identifiant du jeu chez sa plateforme, s'il en a un
const idOf = game => game.steam_appid ?? game.store_id;

// Retire les jeux présents plusieurs fois (même identifiant), en gardant le plus ancien.
function dedupe() {
  const seen = new Set();
  const before = config.games.length;
  config.games = config.games.filter(game => {
    const id = idOf(game);
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return before - config.games.length;
}

async function refresh() {
  const button = $("#refresh");
  if (button.disabled) return;
  button.disabled = true;
  $("#statusbar").classList.add("busy");
  let failure = "";
  try {
    say("Recherche des jeux…");
    const duplicates = dedupe();
    const detected = await invoke("scan", {
      folders: config.folders,
      known: config.games.map(game => game.exe),
      appids: config.games.map(idOf).filter(Boolean),
      roots: config.games.map(game => game.root).filter(Boolean),
    });
    // Chemins comparables : minuscules, « \ » partout, sans barre finale
    const key = path => path.toLowerCase().replaceAll("/", "\\").replace(/\\+$/, "");
    const names = {};
    const found = [], counts = {};
    for (const item of detected) {
      if (item.source !== "other") {
        counts[item.source] = (counts[item.source] ?? 0) + 1;
        (names[item.source] ??= []).push(item.name);
      }
      const root = item.root ? key(item.root) : "";
      if (!item.already) { found.push(item); continue; }
      delete item.already;
      // Déjà dans la liste : on corrige seulement sa plateforme et ses infos de lancement
      const existing = config.games.find(game => (idOf(item) && idOf(game) === idOf(item))
        || key(game.exe) === key(item.exe)
        || (game.root && key(game.root) === root)
        || (root && key(game.exe).startsWith(root + "\\")));
      // Le dossier d'installation est mémorisé : le jeu reste reconnu même si on change son nom ou son exécutable
      if (existing) existing.root ??= item.root;
      if (existing?.source === "other") {
        existing.source = item.source;
        for (const field of ["uri", "store_id", "steam_appid"]) if (item[field] && !existing[field]) existing[field] = item[field];
      }
    }
    config.games.push(...found);
    // Jeux désinstallés : leur dossier (ou exécutable) n'existe plus alors que le disque est joignable
    const inFolders = path => config.folders.some(folder => key(path).startsWith(key(folder) + "\\"));
    const tracked = config.games.filter(game => !found.includes(game) && (game.root || idOf(game) || inFolders(game.exe)));
    const gone = await invoke("missing", { paths: tracked.map(game => game.root || game.exe) }).catch(() => []);
    const removed = tracked.filter((game, index) => gone[index]);
    config.games = config.games.filter(game => !removed.includes(game));
    const detail = Object.entries(counts).map(([source, count]) => `${LABELS[source] ?? source} ${count} (${names[source].join(", ")})`).join(" · ");
    const summary = Object.entries(counts).map(([source, count]) => `${LABELS[source] ?? source} ${count}`).join(" · ") || "aucune plateforme";
    await save();
    render();
    const missing = active().filter(game => !game.cover);
    for (const [index, game] of missing.entries()) {
      say(`Jaquettes : ${index + 1}/${missing.length} (${game.name})`);
      try {
        game.cover = await invoke("fetch_cover", { game, key: config.api_key ?? "" });
      } catch (error) { failure = ` · ${error}`; }
    }
    await save();
    render();
    const without = active().filter(game => !game.cover).length;
    const text = `${found.length} nouveau(x) jeu(x)${removed.length ? `, ${removed.length} désinstallé(s) retiré(s)` : ""}, ${without} sans jaquette${duplicates ? `, ${duplicates} doublon(s) retiré(s)` : ""}`;
    say(`${text} · détecté : ${summary}${failure}`, `${text}\nDétecté : ${detail || "rien"}${failure}`);
  } catch (error) {
    say(String(error));
  } finally {
    button.disabled = false;
    $("#statusbar").classList.remove("busy");
    settle();
  }
}

/* ───── Réglages et thèmes ───── */
function listFolders() {
  $("#folders").replaceChildren(...config.folders.map(folder => node("li", {}, folder,
    node("button", {
      type: "button", textContent: "✕", title: "Retirer ce dossier",
      onclick: () => { config.folders = config.folders.filter(f => f !== folder); save(); listFolders(); },
    }))));
}

let currentTab = "folders"; // onglet ouvert dans les Réglages

// Onglets d'une fenêtre (Réglages, À savoir)
function showTab(name) {
  const dialog = $(`[data-tab="${name}"]`).closest("dialog");
  if (dialog.id === "prefs") currentTab = name;
  $("#save-prefs").textContent = currentTab === "theme" ? "Terminé" : "Enregistrer et actualiser";
  dialog.querySelectorAll("[data-tab]").forEach(tab => { tab.ariaSelected = String(tab.dataset.tab === name); });
  dialog.querySelectorAll("[data-panel]").forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
  if (name === "eggs") revealEgg();
}

function applyTheme() {
  const theme = currentTheme(), animations = config.animations ?? true;
  config.theme = theme.id; // un thème inconnu ou plus débloqué redevient Xbox
  $("#theme").replaceChildren(...availableThemes().map(({ id, label }) => node("option", { value: id, textContent: label })));
  $("#theme").value = theme.id;
  // La case a priorité, même si Windows réduit les animations
  $("#anim-row").hidden = !theme.animated;
  $("#animations").checked = animations;
  document.documentElement.dataset.theme = theme.id;
  document.documentElement.dataset.animations = animations ? "on" : "off";
  document.querySelectorAll(".app-logo").forEach(img => { img.src = theme.logo; });
  invoke("set_app_icon", { theme: theme.id }).catch(() => {});
  rain.set(theme.id === "matrix", animations);
  storm.set(theme.id === "thunder", animations);
  volcano.set(theme.id === "fire", animations);
}

function openPrefs() {
  showTab("folders");
  listFolders();
  $("#key").value = config.api_key ?? "";
  $("#prefs").returnValue = "";
  $("#prefs").showModal();
}

$("#refresh").onclick = refresh;
document.querySelectorAll("[data-tab]").forEach(tab => { tab.onclick = () => showTab(tab.dataset.tab); });
$("#start-shortcut").onclick = async () => {
  const button = $("#start-shortcut"), note = $("#taskbar-note");
  button.disabled = true;
  try {
    await invoke("create_start_shortcut", { theme: currentTheme().id });
    note.textContent = "Raccourci créé dans le menu Démarrer. Fais un clic droit dessus pour l'épingler.";
  } catch (error) { note.textContent = String(error); }
  finally { button.disabled = false; }
};
// Icône des raccourcis (barre des tâches épinglée, Bureau, Démarrer) : uniquement sur demande
$("#taskbar-icon").onclick = async () => {
  const button = $("#taskbar-icon"), note = $("#taskbar-note");
  button.disabled = true; note.textContent = "…";
  try {
    const count = await invoke("apply_shortcut_icon", { theme: currentTheme().id });
    note.textContent = count
      ? `Icône appliquée à ${count} raccourci${count > 1 ? "s" : ""}. Si la barre des tâches garde l'ancienne, elle se met à jour dans quelques secondes ou au prochain lancement.`
      : "Aucun raccourci trouvé. Épingle d'abord MyLauncher (clic droit sur son icône dans la barre des tâches › Épingler), puis reclique ici.";
  } catch (error) { note.textContent = String(error); }
  finally { button.disabled = false; }
};
$("#theme").onchange = event => { config.theme = event.target.value; applyTheme(); save(); };
$("#animations").onchange = event => { config.animations = event.target.checked; applyTheme(); save(); };

/* ───── Mises à jour et nouveautés ───── */
// Patch notes regroupés par jour, du plus récent au plus ancien. Les dates arrivent sous la forme « 31/12/2026 ».
function notesByDay(releases) {
  const sortable = date => date.split("/").reverse().join("-");
  const readable = date => {
    const day = new Date(`${sortable(date)}T12:00`);
    return isNaN(day) ? date || "Date inconnue" : day.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  };
  const days = Map.groupBy(releases, release => release.date);
  return [...days.keys()].sort((a, b) => sortable(b).localeCompare(sortable(a))).map(date => node("section", {},
    node("h3", {}, readable(date)),
    ...days.get(date).map(({ version, notes }) => node("div", { className: "release" },
      node("span", {}, version), node("ul", {}, ...notes.map(line => node("li", {}, line)))))));
}

function showUpdate(info) {
  const modal = $("#update-modal"), text = $("#update-text"), bar = $("#update-bar"), notes = $("#patchnotes");
  const buttons = modal.querySelectorAll("#update-now, .close");
  text.textContent = `La version ${info.latest} est disponible (tu utilises la ${info.current}).`;
  notes.replaceChildren(...notesByDay(info.releases)); // toutes les versions manquées
  notes.hidden = !notes.children.length;
  bar.hidden = true;
  buttons.forEach(button => { button.disabled = false; });
  $("#update-now").onclick = async () => {
    buttons.forEach(button => { button.disabled = true; });
    text.textContent = "Téléchargement de la mise à jour…";
    bar.hidden = false; bar.removeAttribute("value");
    const stop = await window.__TAURI__.event.listen("update-progress", ({ payload }) => {
      if (payload.total) { bar.value = Math.round(payload.done / payload.total * 100); text.textContent = `Téléchargement… ${bar.value} %`; }
    });
    try {
      await invoke("install_update", { url: info.url, sha256: info.sha256 });
      text.textContent = "Mise à jour installée, redémarrage…";
    } catch (error) {
      text.textContent = String(error);
      bar.hidden = true;
      buttons.forEach(button => { button.disabled = false; });
    } finally { stop(); }
  };
  modal.showModal();
}

// Mises à jour : latest.json sur GitHub. `quiet` = vérification au démarrage (silencieuse si rien de neuf).
async function checkUpdate(quiet = false) {
  const out = $("#update"), button = $("#check-update");
  button.disabled = true;
  if (!quiet) out.textContent = "Vérification…";
  try {
    const info = await invoke("check_update");
    out.textContent = info.newer ? `Nouvelle version disponible : ${info.latest}` : `À jour (dernière version : ${info.latest})`;
    out.dataset.state = info.newer ? "new" : "ok";
    if (info.newer) {
      if (!quiet) $("#about").close();
      showUpdate(info);
    }
  } catch (error) {
    out.textContent = quiet ? "" : String(error);
    out.dataset.state = "error";
  } finally {
    button.disabled = false;
  }
}

$("#check-update").onclick = () => checkUpdate();
// Revoir les nouveautés de la version installée et de toutes les précédentes
$("#show-notes").onclick = async () => {
  const button = $("#show-notes");
  button.disabled = true;
  try {
    const { history } = await invoke("check_update");
    $("#notes-body").replaceChildren(...history.length ? notesByDay(history) : [node("p", {}, "Pas encore de nouveautés enregistrées.")]);
    $("#about").close();
    $("#notes-modal").showModal();
    $("#notes-body").scrollTop = 0;
  } catch (error) {
    $("#update").textContent = String(error);
    $("#update").dataset.state = "error";
  } finally { button.disabled = false; }
};

// À savoir : les infos, et une carte par easter egg. La première énigme est lisible d'emblée.
// Les suivantes se dévoilent une à une (config.revealed) : à la visite de l'onglet, quand les précédentes sont trouvées.
const EGGS = THEMES.filter(theme => theme.secret);
const currentEgg = () => EGGS.find(theme => !isUnlocked(theme.id));
const isRevealed = id => id === EGGS[0].id || (config.revealed ?? []).includes(id);
const isPlayable = id => currentEgg()?.id === id && isRevealed(id);

function eggCard({ id, label, logo, secret }) {
  if (isUnlocked(id)) return node("article", { className: "found" }, node("img", { src: logo, alt: "" }), node("div", {}, node("strong", {}, label), node("p", {}, secret)));
  const locked = !isPlayable(id);
  return node("article", { className: locked ? "locked" : "" }, node("span", { className: "mystery" }, locked ? "🔒" : "?"),
    node("div", {}, node("strong", {}, locked ? "Énigme verrouillée" : "À découvrir"), node("p", {}, locked ? "Trouve d’abord la précédente." : secret)));
}
function listEggs() {
  const found = EGGS.filter(theme => isUnlocked(theme.id)).length;
  $("#eggs-bar").max = EGGS.length;
  $("#eggs-bar").value = found;
  $("#eggs-count").textContent = `${found} / ${EGGS.length}`;
  $("#eggs").replaceChildren(...EGGS.map(eggCard));
}
// Le cadenas tremble, puis la carte se retourne sur l'énigme
async function revealEgg() {
  const egg = currentEgg(), animate = config.animations ?? true;
  if (!egg || isRevealed(egg.id)) return;
  const card = $("#eggs").children[EGGS.indexOf(egg)];
  card.scrollIntoView({ block: "nearest" });
  if (animate) {
    const shake = [0, -9, 9, -9, 9, 0].map(angle => ({ transform: `rotate(${angle}deg)` }));
    await card.querySelector(".mystery").animate(shake, { duration: 450, delay: 500 }).finished;
    await card.animate([{ transform: "none" }, { transform: "perspective(600px) rotateX(90deg)" }], { duration: 200, easing: "ease-in" }).finished;
  }
  if (!card.offsetParent) return; // onglet quitté entre-temps : ce sera pour la prochaine visite
  config.revealed = [...(config.revealed ?? []), egg.id];
  save();
  const riddle = eggCard(egg);
  card.replaceWith(riddle);
  if (animate) riddle.animate([
    { transform: "perspective(600px) rotateX(-90deg)", boxShadow: "0 0 0 var(--accent)" },
    { transform: "none", boxShadow: "0 0 26px var(--accent)", offset: .35 },
    { transform: "none", boxShadow: "0 0 0 transparent" },
  ], { duration: 1100, easing: "ease-out" });
}
$("#info").onclick = () => { listEggs(); showTab("tips"); $("#info-modal").showModal(); };
// Indice de l'énigme de la forge, une fois dévoilée : une lueur très brève sur le nom
$("#info-modal").onclose = () => { if (isPlayable("fire")) forge.glimmer($("aside .brand")); };

// Support : le formulaire lui-même est géré par support.js
document.querySelectorAll("[data-support]").forEach(button => {
  button.onclick = () => {
    $("#about").close();
    $("#support-form [role=status]").textContent = "";
    $("#support").showModal();
  };
});

/* ───── Easter eggs et À propos ───── */
// Easter egg : allumer les quatre langages révèle la signature, qui débloque le thème Matrix
const langs = [...document.querySelectorAll("#about .stack span")];
function lightLang(span) {
  span.classList.toggle("lit");
  $("#signature").disabled = !langs.every(item => item.classList.contains("lit"));
}
langs.forEach(span => {
  span.onclick = () => lightLang(span);
  span.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); lightLang(span); } };
});
// Débloque un thème caché et félicite (ou rappelle qu'il l'est déjà)
let unlocking = "matrix";
function unlock(id) {
  unlocking = id;
  const already = isUnlocked(id);
  if (!already) { config.unlocked = [...(config.unlocked ?? []), id]; applyTheme(); save(); }
  $("#secret-title").textContent = already ? "Déjà débloqué" : "Bravo !";
  $("#secret-text").textContent = already
    ? "Tu as déjà débloqué ce thème : tu le retrouves dans Réglages › Thèmes."
    : "Bravo, tu as débloqué un nouveau thème : tu le retrouves dans Réglages › Thèmes.";
  $("#secret-go").hidden = config.theme === id;
  $("#secret-modal").querySelector("img").src = THEMES.find(theme => theme.id === id).logo;
  $("#about").close();
  $("#secret-modal").showModal();
}
$("#signature").onclick = () => unlock("matrix");
$("#secret-go").onclick = () => {
  config.theme = unlocking; applyTheme(); save();
  $("#secret-modal").close();
};

// Easter egg : quatre clics sur le nom « MyLauncher », en bas du menu. Chacun vaut dix coups de marteau.
// Sans effet tant que son énigme n'est pas dévoilée.
let blows = 0;
$("aside .brand").onclick = event => {
  if (!isPlayable("fire") || blows === 40) return; // à 40, le thème est en train d'apparaître
  blows += 10;
  forge.strike(event.clientX, event.clientY, `${blows} coups`, blows === 40, config.animations ?? true);
  if (blows === 40) setTimeout(() => { blows = 0; unlock("fire"); }, 900); // le temps de voir le dernier coup
};

// Anneau du thème Anniversary : ouvre la fenêtre des 40 ans
const party = () => { if (config.animations ?? true) confetti.start(); };
$("#ring").onclick = () => { $("#birthday").showModal(); party(); };
$("#party").onclick = party;
$("#birthday").onclose = () => confetti.stop();

$("#logo").onclick = async () => {
  langs.forEach(span => span.classList.remove("lit"));
  $("#signature").disabled = true;
  $("#version").textContent = `Version ${await window.__TAURI__.app.getVersion()}`;
  $("#about").showModal();
};

$("#settings").onclick = openPrefs;
$("#getkey").onclick = () => invoke("open_key_page").catch(say);
$("#key").onchange = event => { config.api_key = event.target.value.trim(); save(); };
$("#prefs form").onsubmit = async () => {
  config.api_key = $("#key").value.trim();
  await save();
  // L'onglet Thèmes s'applique en direct : inutile de relancer la détection des jeux
  if (currentTab !== "theme") refresh();
};
$("#folder").onclick = async () => {
  const path = await open({ directory: true });
  if (!path || config.folders.includes(path)) return;
  config.folders.push(path);
  await save();
  listFolders();
};

/* ───── Taille des jaquettes, recherche et démarrage ───── */
function applyScale() {
  const scale = config.card_scale ?? 0.7;
  $("#zoom").value = scale;
  document.documentElement.style.setProperty("--card", `${Math.round(scale * 240)}px`);
}
$("#zoom").oninput = event => { config.card_scale = Number(event.target.value); applyScale(); };
$("#zoom").onchange = save;

let searchTimer;
$("#search").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(render, 90); }; // pas de rendu à chaque frappe
// Easter egg : le nom du créateur dans la recherche, puis Entrée. Sans effet tant que son énigme n'est pas dévoilée.
$("#search").onkeydown = event => {
  if (!isUnlocked("thunder") && !isPlayable("thunder")) return;
  if (event.key !== "Enter" || !["anubisroner", "@nubi$roner"].includes($("#search").value.trim().toLowerCase())) return;
  event.preventDefault(); // sinon l'Entrée « clique » aussitôt sur le bouton qui prend le focus dans la modale
  $("#search").value = ""; $("#search").blur(); render();
  unlock("thunder");
};
document.addEventListener("keydown", event => {
  if (event.ctrlKey && event.key.toLowerCase() === "f") { event.preventDefault(); $("#search").focus(); }
});

invoke("load_config").then(loaded => { config = loaded; applyTheme(); applyScale(); render(); checkUpdate(true); }, say);
