// Manette (ROG Ally…) : croix ou stick = déplacer, A = lancer, X = modifier, Y = jeu au hasard, B = fermer, LB/RB = changer d'onglet
const held = {};
let polling = false;

function press(key) {
  const dialog = document.querySelector("dialog[open]");
  if (key === "b") { dialog?.close("cancel"); return; }
  if (key === "y" && (!dialog || dialog.id === "random-modal")) { document.querySelector(dialog ? "#random-next" : "#random").click(); return; }
  if (dialog) { if (key === "a") document.activeElement?.click(); return; }
  if (key === "lb" || key === "rb") {
    const buttons = [...document.querySelectorAll("#filters button")];
    const index = buttons.findIndex(button => button.ariaPressed === "true");
    buttons[(index + (key === "rb" ? 1 : buttons.length - 1)) % buttons.length]?.click();
    return;
  }
  const cards = [...document.querySelectorAll(".game")];
  if (!cards.length) { if (key === "a") document.querySelector(".welcome .cta")?.click(); return; }
  const index = cards.findIndex(card => card.classList.contains("pad"));
  if (index < 0) { cards[0].classList.add("pad"); cards[0].focus(); return; }
  if (key === "a") { cards[index].click(); return; }
  if (key === "x") { cards[index].dispatchEvent(new MouseEvent("contextmenu", { cancelable: true })); return; }
  const columns = getComputedStyle(document.querySelector("#grid")).gridTemplateColumns.split(" ").length;
  const step = { left: -1, right: 1, up: -columns, down: columns }[key];
  const next = cards[Math.max(0, Math.min(cards.length - 1, index + step))];
  cards[index].classList.remove("pad");
  next.classList.add("pad");
  next.focus();
  next.scrollIntoView({ block: "nearest" });
}

function poll() {
  const pad = [...navigator.getGamepads()].find(Boolean);
  if (pad && document.hasFocus()) {
    const [x = 0, y = 0] = pad.axes;
    const on = i => pad.buttons[i]?.pressed;
    const now = performance.now();
    const state = {
      left: on(14) || x < -0.6, right: on(15) || x > 0.6, up: on(12) || y < -0.6, down: on(13) || y > 0.6,
      a: on(0), b: on(1), x: on(2), y: on(3), lb: on(4), rb: on(5),
    };
    for (const [key, pressed] of Object.entries(state)) {
      if (!pressed) { delete held[key]; continue; }
      if (!held[key]) { held[key] = { next: now + 380 }; press(key); }
      else if (["left", "right", "up", "down"].includes(key) && now > held[key].next) { held[key].next = now + 110; press(key); }
    }
  }
  requestAnimationFrame(poll);
}

function startPad() { if (!polling) { polling = true; poll(); } }
addEventListener("gamepadconnected", startPad);
if ([...navigator.getGamepads()].some(Boolean)) startPad();
document.addEventListener("mousemove", () => document.querySelector(".game.pad")?.classList.remove("pad"));
