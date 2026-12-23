// Site de MyLauncher : tout vient de latest.json (version, taille et patchnotes), écrit par le Dev Tool à chaque version.
// L'exe est dans les Releases GitHub : l'adresse du bouton (index.html) mène toujours à la dernière.
const VISIBLE = 6; // versions affichées avant le bouton « Voir les versions précédentes »

const $ = selector => document.querySelector(selector);
const node = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};

const clean = version => String(version ?? "").trim().replace(/^v/i, "");
const parts = version => version.split(".").map(part => parseInt(part, 10) || 0);
function compare(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const gap = (y[i] ?? 0) - (x[i] ?? 0);
    if (gap) return gap;
  }
  return 0;
}

let version = "", size = "";
function showMeta() {
  $("#meta").textContent = [version && `Version ${version}`, size, "Windows 10 et 11"].filter(Boolean).join(" · ");
}

/* ───── Version et patchnotes ───── */
function showReleases(history) {
  const releases = history
    .map(item => ({
      version: clean(item?.version),
      date: String(item?.date ?? "").trim(),
      notes: (Array.isArray(item?.notes) ? item.notes : []).map(note => String(note).trim()).filter(Boolean),
    }))
    .filter(release => release.version && release.notes.length)
    .sort((a, b) => compare(a.version, b.version));

  if (!releases.length) {
    $("#releases").replaceChildren(node("p", { textContent: "Pas encore de nouveautés publiées." }));
    return;
  }
  const rows = releases.map((release, index) => node("article", { className: "release", hidden: index >= VISIBLE },
    node("div", {}, node("h3", { textContent: release.version }), node("time", { textContent: release.date })),
    node("ul", {}, ...release.notes.map(note => node("li", { textContent: note })))));
  $("#releases").replaceChildren(...rows);
  const more = $("#more");
  more.hidden = rows.length <= VISIBLE;
  more.onclick = () => { rows.forEach(row => { row.hidden = false; }); more.hidden = true; };
}

async function loadManifest() {
  try {
    const response = await fetch("latest.json", { cache: "no-store" });
    if (!response.ok) throw new Error(response.status);
    const manifest = JSON.parse((await response.text()).replace(/^\uFEFF/, ""));
    version = clean(manifest.version);
    if (version) {
      $("#pill").textContent = `v${version}`;
      $("#pill").hidden = false;
      $("#support-form [name=version]").placeholder = `ex. ${version}`;
    }
    const bytes = Number(manifest.size);
    if (bytes > 100_000) size = `${(bytes / 1_048_576).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
    showMeta();
    showReleases(Array.isArray(manifest.history) ? manifest.history : []);
  } catch {
    $("#releases").replaceChildren(node("p", { textContent: "Impossible de charger les nouveautés pour le moment. Le téléchargement reste disponible." }));
  }
}

/* ───── Téléchargement : le lien fait le travail, on montre que le clic a fonctionné ───── */
let timer;
function setState(state, label, message = "") {
  $("#download").dataset.state = state;
  $("#download-label").textContent = label;
  $("#download-status").dataset.state = state;
  $("#download-status").textContent = message;
}

function toast() {
  const box = node("div", { className: "toast" },
    node("img", { src: "img/icon.png", alt: "" }),
    node("div", {}, node("strong", { textContent: "MyLauncher.exe" }), node("small", { textContent: "Téléchargement lancé" })));
  $("#toasts").replaceChildren(box);
  setTimeout(() => box.remove(), 6000);
}

$("#download").addEventListener("click", () => {
  const button = $("#download");
  clearTimeout(timer);
  setState("ok", "Téléchargement lancé", "Suis-le dans les téléchargements de ton navigateur, puis passe au premier lancement ci-dessous.");
  $("#lancer").classList.add("next");
  toast();
  timer = setTimeout(() => {
    button.dataset.state = "";
    $("#download-label").textContent = "Télécharger à nouveau";
  }, 6000);
});

/* ───── Section en cours dans le menu ───── */
const links = [...document.querySelectorAll("nav a")];
function markSection() {
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const current = atEnd && scrollY > 0 ? links.at(-1)
    : links.filter(link => $(link.hash).getBoundingClientRect().top < innerHeight * .4).at(-1) ?? links[0];
  links.forEach(link => link.setAttribute("aria-current", link === current));
}
addEventListener("scroll", markSection, { passive: true });
addEventListener("resize", markSection);

markSection();
loadManifest();
