// Ajouté à la page Google Images ouverte par picker.rs : une barre en bas propose d'utiliser l'image agrandie.
(() => {
  const MIN_WIDTH = 250, MIN_HEIGHT = 340; // plus petit : c'est une vignette de la liste, trop floue pour une jaquette
  const HELP = "Clique sur une image pour l’agrandir.";
  let picked = "";

  function element(tag, css, text = "") {
    const item = document.createElement(tag);
    item.style.cssText = css;
    item.textContent = text;
    return item;
  }

  const bar = element("div", "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:14px;padding:10px 14px;border:1px solid #ffffff2e;border-radius:16px;background:#15171a;color:#fff;font:600 15px 'Segoe UI',sans-serif;box-shadow:0 10px 40px #000c");
  const thumb = element("img", "display:none;width:44px;height:66px;object-fit:cover;border-radius:6px");
  const text = element("span", "", HELP);
  const use = element("button", "display:none;padding:10px 18px;border:0;border-radius:20px;background:#7ed321;color:#08090b;font:inherit;cursor:pointer", "Utiliser cette image");
  thumb.alt = "";
  use.type = "button";
  use.onclick = () => { location.href = "https://mylauncher.invalid/?url=" + encodeURIComponent(picked); };
  bar.append(thumb, text, use);

  // La plus grande image visible à l'écran, si elle est assez nette
  function enlarged() {
    let best = null, bestArea = 0;
    for (const img of document.images) {
      if (img === thumb || !img.src.startsWith("https://") || img.naturalWidth < MIN_WIDTH || img.naturalHeight < MIN_HEIGHT) continue;
      const box = img.getBoundingClientRect();
      const area = box.width * box.height;
      const visible = box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
      if (visible && area > bestArea) { best = img; bestArea = area; }
    }
    return best?.src ?? "";
  }

  setInterval(() => {
    if (!document.body || location.pathname !== "/search") return; // pas sur la page des cookies
    if (!bar.isConnected) document.body.append(bar);
    const src = enlarged();
    if (src === picked) return;
    picked = src;
    if (src) thumb.src = src;
    thumb.style.display = use.style.display = src ? "block" : "none";
    text.textContent = src ? "" : HELP;
  }, 300);
})();
