/**
 * Support de MyLauncher : reçoit les messages du site et de l'application, et les envoie par mail au propriétaire du script.
 * À installer sur https://script.google.com (voir support/LISEZMOI.md). Aucune adresse ni clé n'est écrite ici.
 *
 * L'adresse du script est publique : rien de ce qui arrive n'est supposé fiable, tout est revérifié ici.
 */
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 2000000;
const MAX_REQUEST_CHARS = 12000000;
const MAX_PER_HOUR = 15; // au-delà, les messages sont refusés : ta boîte mail ne peut pas être inondée
const MAX_PER_DAY = 40;
const KINDS = { bug: "Bug", idee: "Idée" };

/** À lancer une fois depuis l'éditeur : demande les autorisations et t'envoie un mail d'essai. */
function testerEnvoi() {
  // Retenue dans les propriétés privées du script : un visiteur anonyme ne permet pas toujours de la retrouver
  PropertiesService.getScriptProperties().setProperty("proprietaire", Session.getEffectiveUser().getEmail());
  send({ kind: "bug", title: "Essai", message: "Si tu lis ce mail, le support de MyLauncher fonctionne.", contact: "", version: "", origin: "Éditeur", images: [] });
}

/** À lancer depuis l'éditeur si un envoi échoue : affiche la dernière erreur dans le journal d'exécution. */
function derniereErreur() {
  console.log(PropertiesService.getScriptProperties().getProperty("erreur") || "Aucune erreur enregistrée.");
}

/** Ouvrir l'adresse du script dans un navigateur affiche ce texte : pratique pour vérifier qu'il est en ligne. */
function doGet() {
  return ContentService.createTextOutput("Support MyLauncher : en service.");
}

function doPost(event) {
  let step = "lecture";
  try {
    const raw = event.postData.contents;
    if (raw.length > MAX_REQUEST_CHARS) throw refusal("Tes captures sont trop lourdes.");
    const data = JSON.parse(raw);
    if (data.website) return reply({ ok: true }); // champ invisible, rempli seulement par les robots
    step = "vérification";
    const report = check(data);
    step = "comptage";
    count();
    step = "envoi du mail";
    send(report);
    return reply({ ok: true });
  } catch (error) {
    if (!error.forUser) remember(step, error);
    return reply({ ok: false, error: error.forUser ? error.message : "L'envoi a échoué. Réessaie plus tard." });
  }
}

/** Garde la dernière erreur technique, visible seulement par toi avec derniereErreur(). */
function remember(step, error) {
  console.error(step, error);
  try {
    const text = new Date().toISOString() + " | " + step + " | " + (error.stack || error);
    PropertiesService.getScriptProperties().setProperty("erreur", text.slice(0, 2000));
  } catch (ignored) { /* le visiteur doit recevoir une réponse dans tous les cas */ }
}

/** Erreur dont le message peut être montré à l'utilisateur. */
function refusal(message) {
  return Object.assign(new Error(message), { forUser: true });
}

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/** Texte d'une seule ligne, sans caractère de contrôle. */
function line(value, max) {
  return String(value || "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, max);
}

/** Ne garde que les champs attendus, vérifiés et limités en longueur. */
function check(data) {
  const report = {
    kind: Object.prototype.hasOwnProperty.call(KINDS, data.kind) ? data.kind : "",
    title: line(data.title, 100),
    message: String(data.message || "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, 4000),
    contact: line(data.contact, 100),
    version: line(data.version, 20),
    origin: data.origin === "app" ? "Application" : "Site",
    images: Array.isArray(data.images) ? data.images : [],
  };
  if (!report.kind || !report.title || !report.message) throw refusal("Remplis le titre et le message.");
  if (report.images.length > MAX_IMAGES) throw refusal("Pas plus de " + MAX_IMAGES + " captures.");
  report.images = report.images.map(toJpeg);
  return report;
}

/** Seul un vrai JPEG passe, sous un nom choisi ici : un programme renommé en image est refusé. */
function toJpeg(base64, index) {
  let bytes;
  try { bytes = Utilities.base64Decode(String(base64)); } catch (error) { throw refusal("Une capture est illisible."); }
  // Octets signés dans Apps Script : -1 -40 -1 = FF D8 FF, le début d'un JPEG
  const isJpeg = bytes.length > 100 && bytes[0] === -1 && bytes[1] === -40 && bytes[2] === -1;
  if (!isJpeg) throw refusal("Une capture n'est pas une image valide.");
  if (bytes.length > MAX_IMAGE_BYTES) throw refusal("Une capture est trop lourde.");
  return Utilities.newBlob(bytes, "image/jpeg", "capture-" + (index + 1) + ".jpg");
}

/** Compte les messages de l'heure et du jour, et refuse au-delà des limites. */
function count() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties();
    const now = new Date().toISOString();
    const day = now.slice(0, 10), hour = now.slice(0, 13);
    const saved = JSON.parse(store.getProperty("compteur") || "{}");
    const perDay = (saved.day === day ? saved.perDay : 0) + 1;
    const perHour = (saved.hour === hour ? saved.perHour : 0) + 1;
    if (perDay > MAX_PER_DAY || perHour > MAX_PER_HOUR) throw refusal("Trop de messages reçus pour le moment. Réessaie plus tard.");
    store.setProperty("compteur", JSON.stringify({ day, hour, perDay, perHour }));
  } finally {
    lock.releaseLock();
  }
}

/** Mail en texte brut : aucun code reçu ne peut s'y exécuter. */
function send(report) {
  const details = [
    "Type : " + KINDS[report.kind],
    "Envoyé depuis : " + report.origin,
    "Version : " + (report.version || "non indiquée"),
    "Contact (non vérifié) : " + (report.contact || "non indiqué"),
    "Captures : " + report.images.length,
  ];
  const mail = {
    to: owner(),
    subject: "[MyLauncher] " + KINDS[report.kind] + " : " + report.title,
    body: report.message + "\n\n────────────\n" + details.join("\n"),
    name: "Support MyLauncher",
    attachments: report.images,
  };
  if (/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(report.contact)) mail.replyTo = report.contact;
  MailApp.sendEmail(mail);
}

/** Ton adresse : celle retenue par testerEnvoi, sinon celle du compte qui exécute le script. */
function owner() {
  const email = PropertiesService.getScriptProperties().getProperty("proprietaire") || Session.getEffectiveUser().getEmail();
  if (!email) throw new Error("Adresse du propriétaire inconnue : lance testerEnvoi depuis l'éditeur.");
  return email;
}
