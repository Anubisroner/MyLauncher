// Décors animés des thèmes secrets, dessinés sur un <canvas> derrière ou devant l'interface.
// Chaque effet s'utilise avec `set(afficher, animer)` ; sans animation, une image fixe est dessinée.

// Orage du thème Thunder : éclairs bleutés qui tombent de temps en temps (canvas, ~30 images/s, en pause si caché)
const storm = (() => {
  let shown = false, animated = false;
  const canvas = document.querySelector("#thunder"), ctx = canvas.getContext("2d");
  let bolts = [], timer = 0, nextBolt = 0, resizeTimer = 0, flash = 0;
  const rand = (a, b) => a + Math.random() * (b - a);
  // Trait brisé : on déplace le milieu de chaque segment au hasard, de plus en plus finement
  function jag(x1, y1, x2, y2, spread, depth = 0, out = []) {
    if (depth > 6 || spread < 1.2) { out.push([x2, y2]); return out; }
    const mx = (x1 + x2) / 2 + rand(-spread, spread), my = (y1 + y2) / 2 + rand(-spread * .3, spread * .3);
    jag(x1, y1, mx, my, spread / 2, depth + 1, out); jag(mx, my, x2, y2, spread / 2, depth + 1, out);
    return out;
  }
  function makeBolt() {
    const x = rand(canvas.width * .05, canvas.width * .95), reach = rand(.35, .95) * canvas.height;
    const pts = [[x, -10], ...jag(x, -10, x + rand(-120, 120), reach, 90)];
    const branches = [];
    for (let i = 0; i < 3; i++) {
      const from = pts[Math.floor(rand(pts.length * .2, pts.length * .85))];
      branches.push([from, ...jag(from[0], from[1], from[0] + rand(-160, 160), from[1] + rand(60, 200), 50)]);
    }
    return { paths: [pts, ...branches], life: 1 };
  }
  function trace(path, width, alpha, blur) {
    ctx.beginPath(); path.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.lineWidth = width; ctx.strokeStyle = `rgba(190,225,255,${alpha})`;
    ctx.shadowColor = "#3fa9ff"; ctx.shadowBlur = blur; ctx.stroke();
  }
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (const bolt of bolts) {
      const a = Math.max(0, bolt.life);
      bolt.paths.forEach((path, i) => { trace(path, i ? 1 : 2.4, a * (i ? .6 : 1), 18); if (!i) trace(path, 1, a, 4); });
    }
    if (flash > 0.01) { ctx.shadowBlur = 0; ctx.fillStyle = `rgba(120,180,255,${flash * .12})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  }
  function frame(now) {
    timer = requestAnimationFrame(frame);
    if (now >= nextBolt) { bolts.push(makeBolt()); flash = 1; nextBolt = now + rand(1800, 4800); if (Math.random() < .3) setTimeout(() => { bolts.push(makeBolt()); flash = .7; }, 140); }
    bolts.forEach(bolt => { bolt.life -= .045; });
    bolts = bolts.filter(bolt => bolt.life > 0);
    flash *= .85;
    draw();
  }
  function stop() { cancelAnimationFrame(timer); timer = 0; bolts = []; flash = 0; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  function fit() { canvas.width = innerWidth; canvas.height = innerHeight; }
  function sync() {
    stop();
    if (!shown) return;
    fit();
    if (!animated) { bolts = [makeBolt()]; bolts[0].life = .35; draw(); bolts = []; return; }
    nextBolt = performance.now() + 700; timer = requestAnimationFrame(frame);
  }
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(sync, 150); });
  document.addEventListener("visibilitychange", () => {
    if (!shown || !animated) return;
    if (document.hidden) stop(); else sync();
  });
  return { set(show, animate) { shown = show; animated = animate; sync(); } };
})();

// Pluie de caractères du thème Matrix : ~24 images/s, en pause si la fenêtre est cachée
const rain = (() => {
  let shown = false, animated = false;
  const canvas = document.querySelector("#matrix"), ctx = canvas.getContext("2d");
  const glyphs = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789";
  const size = 16;
  let drops = [], timer = 0, last = 0, resizeTimer = 0;
  const pick = () => glyphs[Math.floor(Math.random() * glyphs.length)];
  function resize() {
    canvas.width = innerWidth; canvas.height = innerHeight;
    drops = Array.from({ length: Math.ceil(innerWidth / size) }, () => -Math.random() * innerHeight / size);
    ctx.fillStyle = "#020a05"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${size}px "Cascadia Mono", Consolas, monospace`;
  }
  function step() {
    ctx.fillStyle = "rgba(2,10,5,.12)"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    drops.forEach((row, i) => {
      if (row > 0) {
        ctx.fillStyle = "#d8ffe3"; ctx.fillText(pick(), i * size, row * size);
        ctx.fillStyle = "#00ff41"; ctx.fillText(pick(), i * size, (row - 1) * size);
      }
      drops[i] = row * size > canvas.height && Math.random() > .975 ? 0 : row + 1;
    });
  }
  function frame(now) {
    timer = requestAnimationFrame(frame);
    if (now - last < 42) return;
    last = now; step();
  }
  function stop() { cancelAnimationFrame(timer); timer = 0; }
  function still() { resize(); for (let i = 0; i < 70; i++) step(); }
  function sync() {
    stop();
    if (!shown) return;
    if (!animated) return still();
    resize(); timer = requestAnimationFrame(frame);
  }
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(sync, 150); });
  document.addEventListener("visibilitychange", () => {
    if (!shown || !animated) return;
    document.hidden ? stop() : (timer ||= requestAnimationFrame(frame));
  });
  return { set(show, animate) { shown = show; animated = animate; sync(); } };
})();
