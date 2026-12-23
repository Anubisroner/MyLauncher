// Thème de Noël automatique : chaque année, du 10 décembre au 25 décembre inclus. Le 26, le site redevient normal.
// Chargé dans <head>, avant l'affichage, pour que la page n'apparaisse jamais dans le mauvais thème.
(() => {
  const today = new Date(); // date du visiteur
  const isChristmas = today.getMonth() === 11 && today.getDate() >= 10 && today.getDate() < 26;
  if (!isChristmas) return;

  document.documentElement.dataset.theme = "noel";
  document.querySelector('meta[name="theme-color"]').content = "#4a0a14";
  document.querySelector('link[rel="icon"]').href = "img/logo-noel.png";
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".app-logo").forEach(img => { img.src = "img/logo-noel.png"; });
  });
})();
