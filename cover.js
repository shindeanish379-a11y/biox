'use strict';
/* BIO·X cover: a Clifford attractor whose four greens are weighted by the real
   species counts of the pilot area (plants, birds, insects and other animals),
   drifted by the current wind over Borivali (Open-Meteo), and reshaped by the cursor. */
(function () {
  const cover = document.getElementById('cover'), canvas = document.getElementById('cover-canvas');
  const ctx = canvas.getContext('2d'), clock = document.getElementById('cover-clock'), liveLine = document.getElementById('cover-live');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, raf, walkers = [], exited = false;
  let counts = {plants: 638, birds: 360, insects: 943, animals: 104};
  let wind = {speed: 9, dir: 250, temp: 27, live: false};

  const tickClock = () => { clock.textContent = new Date().toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit'}) + ' IST'; };
  tickClock(); setInterval(tickClock, 30000);

  // Ken Perlin's improved noise, used so the attractor parameters drift irregularly.
  const perm = new Uint8Array(512);
  const p = Array.from({length: 256}, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (t, a, b) => a + t * (b - a);
  const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14) ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  function noise3(x, y, z) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z, B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
    return lerp(w, lerp(v, lerp(u, grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z)), lerp(u, grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z))),
      lerp(v, lerp(u, grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1)), lerp(u, grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1))));
  }

  const COL = {plants: [27, 94, 56], birds: [122, 160, 62], insects: [58, 140, 88], animals: [16, 116, 104]}; // four greens
  function build() {
    walkers = [];
    const keys = Object.keys(COL), total = keys.reduce((a, k) => a + counts[k], 0) || 1, n = W < 700 ? 1700 : 3200;
    for (let i = 0; i < n; i++) {
      let r = Math.random() * total, k = keys[0];
      for (const key of keys) { if (r < counts[key]) { k = key; break; } r -= counts[key]; }
      walkers.push({x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, rgb: COL[k].join(','), off: (Math.random() - .5) * .22});
    }
  }
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#EDEAE0'; ctx.fillRect(0, 0, W, H);
    build();
  }
  let mx = -1, my = -1;
  addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; }, {passive: true});

  function step(t) {
    ctx.fillStyle = 'rgba(237,234,224,0.10)'; ctx.fillRect(0, 0, W, H);
    const nx = mx >= 0 ? mx / W * 2 - 1 : Math.sin(t * .1) * .5, ny = my >= 0 ? my / H * 2 - 1 : Math.cos(t * .13) * .5;
    const push = Math.min(wind.speed, 40) / 40, turn = (wind.dir / 360 - .5) * .4;
    const a = 1.6 + Math.sin(t * .045) * .85 + push * .5 + noise3(t * .22, 4.1, 0) * .6 + turn;
    const b = 1.6 + Math.cos(t * .033) * .85 - push * .3 + noise3(t * .19, 9.7, 0) * .6;
    const c = .85 + nx * 1.15, d = .85 + ny * 1.15, sc = Math.min(W, H) * .235, cx = W / 2, cy = H * .52;
    for (let s = 0; s < 3; s++) for (const w of walkers) {
      const aa = a + w.off, bb = b + w.off, X = Math.sin(aa * w.y) + (c - w.off) * Math.cos(aa * w.x), Y = Math.sin(bb * w.x) + (d - w.off) * Math.cos(bb * w.y);
      w.x = X; w.y = Y;
    }
    for (const w of walkers) { ctx.fillStyle = `rgba(${w.rgb},0.55)`; ctx.fillRect(cx + w.x * sc, cy + w.y * sc, 1.8, 1.8); }
  }
  function frame() { step(performance.now() / 1000); raf = requestAnimationFrame(frame); }
  function stillFrame() { ctx.fillStyle = '#EDEAE0'; ctx.fillRect(0, 0, W, H); for (let i = 0; i < 40; i++) step(12 + i * .001); }

  function showLive() {
    liveLine.textContent = `${counts.plants} plants · ${counts.birds} birds · ${counts.insects} insects · ${counts.animals} other animals recorded`
      + (wind.live ? ` · wind ${Math.round(wind.speed)} km/h · ${Math.round(wind.temp)}°C now` : '');
  }
  window.BIOX?.ready?.then(c => { if (c) { counts = c; build(); showLive(); if (still) stillFrame(); } });
  fetch('https://api.open-meteo.com/v1/forecast?latitude=19.23&longitude=72.86&current=temperature_2m,wind_speed_10m,wind_direction_10m&timezone=Asia%2FKolkata')
    .then(r => r.json()).then(j => { if (j.current) { wind = {speed: j.current.wind_speed_10m, dir: j.current.wind_direction_10m, temp: j.current.temperature_2m, live: true}; showLive(); } })
    .catch(() => {});

  function exit() {
    if (exited) return;
    exited = true;
    cover.classList.add('exiting');
    const m = window.BIOX?.map; m?.scrollWheelZoom.disable();
    setTimeout(() => { cover.style.display = 'none'; cancelAnimationFrame(raf); window.BIOX?.map?.invalidateSize(); setTimeout(() => window.BIOX?.map?.scrollWheelZoom.enable(), 700); document.getElementById('coord').focus({preventScroll: true}); }, still ? 0 : 900);
  }
  document.getElementById('cover-enter').addEventListener('click', exit);
  if (/[#&]report=1/.test(location.hash)) { exit(); cover.style.display = 'none'; } // only a direct report link skips the cover
  canvas.addEventListener('click', exit);
  addEventListener('wheel', e => { if (e.deltaY > 0) exit(); }, {passive: true});
  addEventListener('keydown', e => { if (!exited && ['Enter', ' ', 'ArrowDown', 'Escape'].includes(e.key)) { e.preventDefault(); exit(); } });
  addEventListener('resize', () => { if (!exited) { resize(); if (still) stillFrame(); } }, {passive: true});

  resize(); showLive();
  if (still) stillFrame(); else raf = requestAnimationFrame(frame);
  document.getElementById('cover-enter').focus({preventScroll: true});
})();
