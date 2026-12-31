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

// Volcan du thème Anniversary : l'image fire.jpg (#fire, derrière), animée par des vagues de lave, de la fumée
// et des éruptions, plus des braises devant l'interface (#embers). ~30 images/s, en pause si la fenêtre est cachée.
const volcano = (() => {
  let shown = false, animated = false;
  const back = document.querySelector("#fire"), scene = back.getContext("2d");
  const front = document.querySelector("#embers"), air = front.getContext("2d");
  // Repères relevés sur l'image, en pixels : le cratère, puis le tracé des coulées. À refaire si l'image change.
  const picture = new Image();
  const CRATER = [886, 228];
  const FLOWS = [
    [[880, 250], [862, 275], [850, 310], [845, 340], [825, 375], [790, 405], [765, 435], [735, 465], [690, 485], [650, 500]],
    [[895, 250], [915, 285], [930, 320], [945, 350], [975, 380], [1000, 405], [1008, 430], [1000, 465], [1030, 488], [1070, 505]],
    [[845, 365], [870, 395], [905, 425], [940, 452], [985, 475], [1030, 492]],
    [[935, 250], [965, 285], [1005, 320], [1040, 355], [1080, 385], [1120, 430], [1160, 470], [1215, 490]],
    [[850, 255], [820, 290], [790, 325], [745, 370], [700, 410], [650, 445]],
  ];
  let timer = 0, last = 0, nextEruption = 0, resizeTimer = 0, flare = 0;
  let width = 0, height = 0, zoom = 1, crater = null, landscape = null;
  let flows = [], embers = [], sparks = [], smoke = [];
  const rand = (a, b) => a + Math.random() * (b - a);

  function glow(ctx, x, y, radius, color, alpha) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, `rgba(${color},${alpha})`);
    light.addColorStop(.45, `rgba(${color},${alpha * .35})`);
    light.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = light;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  // Dessins flous préparés une seule fois, puis recopiés : bien plus rapide qu'un flou à chaque image
  function sprite(size, paint) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    paint(canvas.getContext("2d"));
    return canvas;
  }
  const spark = sprite(32, ctx => { glow(ctx, 16, 16, 16, "255,110,20", .9); glow(ctx, 16, 16, 6, "255,225,150", 1); });
  const puffs = ["40,30,28", "72,46,38", "165,62,22"].map(color => sprite(128, ctx => {
    for (let i = 0; i < 14; i++) glow(ctx, 64 + rand(-26, 26), 64 + rand(-26, 26), rand(18, 37), color, .2);
  }));
  function put(ctx, { x, y, size }, alpha) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(spark, x - size, y - size, size * 2, size * 2);
  }

  // L'image remplit la fenêtre sans être déformée ; les repères suivent sa taille
  function build() {
    width = back.width = front.width = innerWidth; height = back.height = front.height = innerHeight;
    zoom = Math.max(width / picture.naturalWidth, height / picture.naturalHeight);
    const left = (width - picture.naturalWidth * zoom) / 2, top = (height - picture.naturalHeight * zoom) / 2;
    const place = ([x, y]) => [left + x * zoom, top + y * zoom];
    crater = { x: place(CRATER)[0], y: place(CRATER)[1], half: 20 * zoom };
    flows = FLOWS.map(points => points.map(place));
    landscape = document.createElement("canvas");
    landscape.width = width; landscape.height = height;
    const ctx = landscape.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, left, top, picture.naturalWidth * zoom, picture.naturalHeight * zoom);
    ctx.fillStyle = "rgba(5,2,1,.2)"; ctx.fillRect(0, 0, width, height); // les textes restent lisibles
  }

  const ember = (y = height + 10) => ({ x: rand(0, width), y, size: rand(2, 7), speed: rand(.5, 2.1), sway: rand(0, 6.28), life: rand(.55, 1) });
  const puff = (force = 0) => ({ x: crater.x + rand(-.7, .7) * crater.half, y: crater.y + 6, vx: rand(-.35, .5), vy: -rand(.7, 1.5) - force, size: rand(16, 28) * zoom, spin: rand(0, 6.28), life: 1, image: force || Math.random() < .3 ? 2 : Math.random() < .5 ? 1 : 0 });
  function erupt() {
    flare = 1;
    for (let i = 0; i < 12; i++) smoke.push(puff(rand(.6, 2.6)));
    for (let i = 0; i < 130; i++) {
      const angle = rand(-.42, .42), force = rand(3, 13), start = rand(0, 5); // éventail, déjà un peu dispersé
      const vx = Math.sin(angle) * force, vy = -Math.cos(angle) * force;
      sparks.push({ x: crater.x + vx * start, y: crater.y + vy * start, vx, vy, size: rand(2, 8), life: rand(.7, 1.2) });
    }
  }

  // Vagues brillantes qui descendent les coulées de l'image
  function drawFlows(now) {
    for (const points of flows) {
      const waves = points.length - 2;
      for (let i = 0; i < waves; i++) {
        const place = ((now / 1300 / points.length + i / waves) % 1) * (points.length - 1), k = Math.floor(place), rest = place - k;
        const [ax, ay] = points[k], [bx, by] = points[k + 1];
        const fade = Math.min(1, place * 2, (points.length - 1 - place) * 1.5);
        put(scene, { x: ax + (bx - ax) * rest, y: ay + (by - ay) * rest, size: 11 * zoom }, (.6 + flare * .4) * fade);
      }
    }
  }
  function drawSmoke() {
    for (const { x, y, size, spin, life, image } of smoke) {
      scene.globalAlpha = Math.min(1, (1 - life) * 6) * life * .8;
      scene.save(); scene.translate(x, y); scene.rotate(spin);
      scene.drawImage(puffs[image], -size, -size, size * 2, size * 2); scene.restore();
    }
  }
  function draw(now) {
    const pulse = .78 + .16 * Math.sin(now / 900) + .06 * Math.sin(now / 230);
    scene.globalAlpha = 1; scene.globalCompositeOperation = "source-over";
    scene.drawImage(landscape, 0, 0);
    scene.globalCompositeOperation = "lighter";
    drawFlows(now);
    scene.globalCompositeOperation = "source-over";
    drawSmoke();
    scene.globalAlpha = 1; scene.globalCompositeOperation = "lighter";
    if (flare > .02) glow(scene, crater.x, crater.y, height * .95, "255,70,10", flare * .3); // le ciel s'embrase
    glow(scene, crater.x, crater.y, height * (.14 + flare * .25), "255,120,30", .4 * pulse + flare * .4);
    sparks.forEach(item => put(scene, item, item.life));
    air.globalAlpha = 1; air.clearRect(0, 0, width, height);
    embers.forEach(item => put(air, item, item.life * Math.min(1, item.y / (height * .55)) * (.7 + .3 * Math.sin(now / 130 + item.sway * 9))));
  }
  function drift() {
    if (Math.random() < .3) smoke.push(puff());
    for (const item of smoke) { item.x += item.vx; item.y += item.vy; item.vx += .006; item.vy *= .995; item.size += .75; item.spin += .004; item.life -= .0052; }
    smoke = smoke.filter(item => item.life > 0);
  }
  function move(now) {
    if (now >= nextEruption) { erupt(); nextEruption = now + rand(6000, 13000); }
    flare *= .95;
    for (const item of sparks) { item.x += item.vx; item.y += item.vy; item.vy += .24; item.life -= .013; }
    sparks = sparks.filter(item => item.life > 0);
    drift();
    embers = embers.map(item => {
      item.y -= item.speed; item.x += Math.sin(now / 1100 + item.sway) * .7;
      return item.y < -10 ? ember() : item;
    });
  }
  function frame(now) {
    timer = requestAnimationFrame(frame);
    if (now - last < 32) return;
    last = now; move(now); draw(now);
  }
  function stop() { cancelAnimationFrame(timer); timer = 0; }
  function sync() {
    stop();
    flare = 0; embers = []; sparks = []; smoke = [];
    if (!shown) { landscape = null; return; } // libère la mémoire
    if (!picture.src) { picture.onload = sync; picture.src = "fire.jpg"; } // chargée seulement si le thème sert
    if (!picture.naturalWidth) return;
    build();
    for (let i = 0; i < 220; i++) drift(); // la fumée est déjà installée à l'ouverture
    embers = Array.from({ length: Math.round(Math.min(70, width * height / 26000)) }, () => ember(rand(0, height)));
    draw(0);
    if (animated) { nextEruption = performance.now() + 1500; timer = requestAnimationFrame(frame); }
  }
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (shown) sync(); }, 150); });
  document.addEventListener("visibilitychange", () => {
    if (!landscape || !animated) return;
    if (document.hidden) stop(); else timer ||= requestAnimationFrame(frame);
  });
  return { set(show, animate) { if (!show && !shown) return; shown = show; animated = animate; sync(); } };
})();

// Confettis de la fenêtre des 40 ans (#confetti) : deux gerbes depuis les coins du bas, puis plus rien ne tourne
const confetti = (() => {
  const COLORS = ["#ffd98a", "#ffb347", "#ff6a1a", "#e03a1e", "#fff3cf", "#c8923e"];
  const canvas = document.querySelector("#confetti"), ctx = canvas.getContext("2d");
  let timer = 0, last = 0, pieces = [];
  const rand = (a, b) => a + Math.random() * (b - a);

  function launch(x, direction) {
    const power = canvas.height / 820; // même hauteur relative sur tous les écrans
    for (let i = 0; i < 90; i++) {
      pieces.push({ x, y: canvas.height + 10, vx: direction * rand(2, 15) * power, vy: -rand(13, 27) * power, gravity: .42 * power,
        size: rand(6, 12), turn: rand(0, 6.28), spin: rand(-.2, .2), color: COLORS[i % COLORS.length] });
    }
  }
  function frame(now) {
    timer = requestAnimationFrame(frame);
    const step = Math.max(0, Math.min(3, (now - last) / 16.7)); // même vitesse à 60 et 144 Hz
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const piece of pieces) {
      piece.vx *= .985 ** step; piece.vy = Math.min(piece.vy + piece.gravity * step, 4.5);
      piece.x += piece.vx * step; piece.y += piece.vy * step; piece.turn += piece.spin * step;
      ctx.save();
      ctx.translate(piece.x, piece.y); ctx.rotate(piece.turn); ctx.scale(1, Math.cos(piece.turn * 2)); // tournoie en tombant
      ctx.fillStyle = piece.color;
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      ctx.restore();
    }
    pieces = pieces.filter(piece => piece.vy < 0 || piece.y < canvas.height + 20);
    if (!pieces.length) stop();
  }
  function stop() { cancelAnimationFrame(timer); timer = 0; pieces = []; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  return {
    stop,
    start() {
      if (pieces.length > 400) return; // clics répétés
      if (!timer) { canvas.width = innerWidth; canvas.height = innerHeight; last = performance.now(); timer = requestAnimationFrame(frame); }
      launch(0, 1); launch(canvas.width, -1);
    },
  };
})();

// Coup de marteau sur une enclume : le son (fabriqué ici, sans fichier), les étincelles et le nombre de coups
const forge = (() => {
  // Notes d'une enclume : [fréquence en Hz, volume, durée en secondes]
  const NOTES = [[523, .16, .5], [1187, .3, 1.1], [1913, .24, 1.4], [2843, .2, .9], [4127, .14, .6], [5639, .08, .35]];
  let audio = null;
  const rand = (a, b) => a + Math.random() * (b - a);

  function clang(last) {
    audio ??= new AudioContext();
    audio.resume();
    const now = audio.currentTime + .01, output = audio.createGain();
    output.gain.value = last ? .75 : .5;
    output.connect(audio.destination);
    const fade = (volume, seconds) => {
      const gain = audio.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(.0001, now + seconds);
      gain.connect(output);
      return gain;
    };
    for (const [frequency, volume, seconds] of NOTES) {
      const length = seconds * (last ? 1.8 : 1), note = audio.createOscillator();
      note.frequency.value = frequency * rand(.995, 1.005); // deux coups ne sonnent jamais pareil
      note.connect(fade(volume, length));
      note.start(now); note.stop(now + length);
    }
    // Le choc du marteau : un claquement très bref
    const samples = audio.createBuffer(1, audio.sampleRate * .04, audio.sampleRate), data = samples.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1);
    const knock = audio.createBufferSource();
    knock.buffer = samples;
    knock.connect(fade(.5, .04));
    knock.start(now);
  }
  // Élément posé à l'écran le temps de son animation, puis retiré
  function flash(className, text, x, y, frames, options) {
    const element = Object.assign(document.createElement("div"), { className, textContent: text });
    element.style.left = `${x}px`; element.style.top = `${y}px`;
    document.body.append(element);
    element.animate(frames, options).onfinish = () => element.remove();
  }
  function sparkle(x, y, count) {
    for (let i = 0; i < count; i++) {
      const angle = rand(-Math.PI, 0), force = rand(30, 130), dx = Math.cos(angle) * force, dy = Math.sin(angle) * force;
      flash("spark", "", x, y, [
        { transform: "translate(0,0) scale(1.4)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) scale(1)`, opacity: 1, offset: .45 },
        { transform: `translate(${dx * 1.4}px,${dy + 70}px) scale(0)`, opacity: 0 },
      ], { duration: rand(450, 950), easing: "ease-out" });
    }
  }
  return {
    glimmer(element) {
      const off = "brightness(1) drop-shadow(0 0 0 #ff8a2a00)";
      element.animate([{ filter: off }, { filter: "brightness(1.25) drop-shadow(0 0 7px #ff8a2acc)", offset: .35 }, { filter: off }], { duration: 750, delay: 350, easing: "ease-in-out" });
    },
    strike(x, y, text, last, animate) {
      try { clang(last); } catch { /* pas de sortie audio */ }
      if (animate) sparkle(x, y, last ? 70 : 28);
      const still = "translate(-50%,-190%)";
      document.querySelector(".blows")?.remove(); // un seul nombre à la fois
      flash("blows", text, x, y, animate
        ? [{ transform: "translate(-50%,-90%) scale(.5)", opacity: 0 }, { transform: `${still} scale(1.2)`, opacity: 1, offset: .15 }, { transform: `${still} scale(1)`, opacity: 1, offset: .7 }, { transform: "translate(-50%,-240%)", opacity: 0 }]
        : [{ transform: still }, { transform: still }], { duration: 1300, easing: "ease-out" });
    },
  };
})();
