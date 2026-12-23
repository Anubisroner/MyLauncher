// Formulaire de support : envoie le message et les captures par mail, grâce au script support/Code.gs.
// Ce fichier est identique dans ui/ (application) et site/ : toute modification doit être faite dans les deux.
(() => {
  const ENDPOINT = "https://script.google.com/macros/s/AKfycby4MDqwyD-gXFrVL-C9pWuEaOHFHTdODQnDNrX9dZk7gq3YBEhsby5OKGOc7jtn3p5Ygw/exec"; // adresse du script Google, finit par /exec (voir support/LISEZMOI.md)
  const MAX_IMAGES = 4;
  const MAX_SIDE = 1920;          // une capture plus grande est réduite
  const MAX_BYTES = 1_900_000;    // un peu sous la limite du script

  const form = document.querySelector("#support-form");
  const status = form.querySelector("[role=status]"), shots = form.querySelector(".shots");
  const picker = form.querySelector("input[type=file]"), submit = form.querySelector(".primary");
  let images = []; // { base64, canvas }

  function tell(text, state = "") {
    status.textContent = text;
    status.dataset.state = state;
  }

  /* ───── Captures ───── */
  // Chaque image est redessinée puis réenregistrée en JPEG : elle est plus légère, et ses données cachées (lieu, appareil…) disparaissent
  async function prepare(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff"; // le JPEG ne connaît pas la transparence
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [.88, .7, .5]) {
      const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (base64.length * .75 < MAX_BYTES) return { base64, canvas };
    }
    throw new Error("image trop lourde");
  }

  async function addImages(files) {
    tell("");
    for (const file of files) {
      if (images.length >= MAX_IMAGES) { tell(`${MAX_IMAGES} captures maximum.`, "error"); break; }
      try {
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("format refusé");
        images.push(await prepare(file));
      } catch {
        tell(`« ${file.name} » n'est pas une image PNG, JPG ou WebP lisible.`, "error");
      }
    }
    showImages();
  }

  function showImages() {
    shots.replaceChildren(...images.map((image, index) => {
      const item = document.createElement("li"), remove = document.createElement("button");
      Object.assign(remove, { type: "button", textContent: "✕", title: "Retirer cette capture", ariaLabel: `Retirer la capture ${index + 1}` });
      remove.onclick = () => { images.splice(index, 1); showImages(); };
      item.append(image.canvas, remove);
      return item;
    }));
  }

  form.querySelector(".pick").onclick = () => picker.click();
  picker.onchange = async () => { const files = [...picker.files]; picker.value = ""; await addImages(files); };
  // Ctrl+V dans le formulaire : colle directement une capture d'écran
  form.addEventListener("paste", event => {
    const files = [...event.clipboardData.files];
    if (files.length) { event.preventDefault(); addImages(files); }
  });

  /* ───── Envoi ───── */
  form.addEventListener("input", () => tell(""));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!ENDPOINT) { tell("Le support n'est pas encore activé.", "error"); return; }
    const app = window.__TAURI__?.app; // présent seulement dans l'application
    const { kind, title, message, contact, version, website } = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    tell("Envoi en cours…");
    try {
      const report = { kind, title, message, contact, website, images: images.map(image => image.base64),
        origin: app ? "app" : "site", version: app ? await app.getVersion() : version };
      // Envoyé en texte simple : le script Google ne répond pas à la vérification préalable qu'un navigateur fait pour du JSON
      const response = await fetch(ENDPOINT, { method: "POST", body: JSON.stringify(report), signal: AbortSignal.timeout(60_000) });
      const result = await response.json();
      if (!result.ok) { tell(result.error, "error"); return; }
      form.reset();
      images = []; showImages();
      tell("Merci ! Ton message est bien envoyé.", "ok");
    } catch {
      tell("L'envoi n'a pas abouti. Vérifie ta connexion et réessaie : ton message est toujours là.", "error");
    } finally {
      submit.disabled = false;
    }
  });
})();
