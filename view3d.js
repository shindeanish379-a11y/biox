/* The 3D site block. Loaded only when someone opens 3D. It reads the data already held by app.js
   (D, site, plot, radius, surface, painter…). Units are metres: x east, y up, z south. */
import * as THREE from 'three';
import { OrbitControls } from './vendor/three/OrbitControls.js';

const box = $('#view3d'), stage = $('#v3-stage'), note = $('#v3-note');
// the satellite picture already shows real trees and roads, so the drawn ones start switched off there
const SETS = {map: {buildings: true, trees: true, water: true, roads: true, links: false, reserve: true}, sat: {buildings: true, trees: false, water: true, roads: false, links: false, reserve: true}};
let base = 'map', SHOW = SETS.map, photo = {key: '', tiles: []};
const NAMES = {buildings: 'Buildings', trees: 'Trees', water: 'Water and streams', roads: 'Roads', links: 'Green corridors', reserve: 'Forest reserve edge'};
const KNOWN = new THREE.Color('#e9b98a'), GUESS = new THREE.Color('#e4e1d8');
// quiet ground colours, so that trees, buildings and water stand out
const GROUND = {10: '#b7cda9', 20: '#d8d3a6', 30: '#dadfae', 40: '#dccfb4', 50: '#d9d4c7', 60: '#d6cfc0', 80: '#a9cbe2', 90: '#b4d3cb', 95: '#a5cdb9'};
let renderer, scene, camera, controls, sun, buildings, built = '', raf = 0, model = {}, open = false, G;

const seeded = s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const wanted = () => [site?.lat, site?.lon, radius, plot ? plot.pts.join() : ''].join('|');
const X = lon => (lon - site.lon) * kx(site.lat), Z = lat => (site.lat - lat) * KY;

// the height map includes rooftops. In built-up land, take the ground between the buildings instead
function ground(R) {
  const n = 241, half = R * 1.04, px = 2 * half / n, h = surface(D.dem, D.demMeta, half, n).map(v => v / 10), city = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) city[r * n + c] = coverAt(site.lat - ((r + .5) / n * 2 - 1) * half / KY, site.lon + ((c + .5) / n * 2 - 1) * half / kx(site.lat)) === 50 ? 1 : 0;
  const pass = (a, k, f) => { // one filter along rows, then along columns
    let s = a; for (const across of [true, false]) { const o = new Float32Array(n * n); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { let v = f.start, m = 0; for (let d = -k; d <= k; d++) { const q = across ? c + d : r + d; if (q < 0 || q >= n) continue; v = f.add(v, s[across ? r * n + q : q * n + c]); m++; } o[r * n + c] = f.end ? f.end(v, m) : v; } s = o; } return s; };
  const LOW = {start: Infinity, add: Math.min}, HIGH = {start: -Infinity, add: Math.max}, MEAN = {start: 0, add: (a, b) => a + b, end: (v, m) => v / m};
  const k = Math.max(1, Math.round(75 / px)), open = pass(pass(pass(h, k, LOW), k, HIGH), k, MEAN), share = pass(city, k, MEAN);
  for (let i = 0; i < h.length; i++) { const t = Math.min(1, share[i] * 1.6); h[i] = Math.max(0, h[i] * (1 - t) + Math.min(open[i], h[i] + 3) * t); }
  const at = (x, z) => { const u = Math.max(0, Math.min(n - 1.001, (x / half + 1) / 2 * n - .5)), v = Math.max(0, Math.min(n - 1.001, (z / half + 1) / 2 * n - .5)), c = u | 0, r = v | 0, a = u - c, b = v - r, i = r * n + c; return (h[i] * (1 - a) + h[i + 1] * a) * (1 - b) + (h[i + n] * (1 - a) + h[i + n + 1] * a) * b; };
  let lo = Infinity, hi = -Infinity; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (Math.hypot(r - n / 2, c - n / 2) * px <= R) { lo = Math.min(lo, h[r * n + c]); hi = Math.max(hi, h[r * n + c]); }
  return {n, half, px, h, at, lo, hi, R};
}
const spot = () => [site.lat, site.lon, radius].join();
const onPhoto = () => base === 'sat' && photo.key === spot();
async function getPhoto() { const key = spot(); if (photo.key === key) return true; const tiles = await tilesFor(radius * 1.04, innerWidth <= 860 ? 1500 : 2900); if (!tiles.length) return false; if (key === spot()) photo = {key, tiles}; return true; }
function paintGround() {
  const sat = onPhoto(), size = sat && innerWidth > 860 ? Math.min(4096, renderer.capabilities.maxTextureSize) : 2048, cv = model.canvas || (model.canvas = document.createElement('canvas'));
  if (cv.width !== size) { cv.width = cv.height = size; model.texture?.dispose(); }
  const x = cv.getContext('2d'), u = size / 1700;
  x.clearRect(0, 0, size, size); x.save(); x.beginPath(); x.arc(size / 2, size / 2, size / 2 * G.R / G.half, 0, 7); x.clip();
  const P = painter(x, 0, 0, size, G.half, u);
  if (sat) P.photo(photo.tiles); else P.grid(i => GROUND[D.lc10[i]] || '#d9d4c7', 1, D.fine);
  if (SHOW.water) { if (!sat) P.fill(D.water.features, f => ({mangrove: '#93c4aa', wetland: '#a8d2c4', water: '#8fbcdc'})[f.properties.kind], 1); P.each(D.streams.features, '#3f86cf', f => f.properties.km2 > 2 ? 6 : 3.5); P.each(D.rivers.features, '#3f86cf', 7); }
  if (SHOW.roads) { if (D.net) for (const c of [4, 3]) D.net[c].forEach(l => P.line(l, '#f6f3ea', (c === 3 ? 5.5 : 3) * Math.min(1.6, 1000 / G.R))); P.each(D.roads.features, '#fbfaf6', f => f.properties.class === 'Highway' ? 13 : 7); P.each(D.roads.features, '#8d897c', f => f.properties.class === 'Highway' ? 5 : 2); }
  if (SHOW.reserve) { const edge = D.reserves.features.filter(f => !isEsz(f)); if (sat) P.each(edge, '#12351c', 12); P.each(edge, sat ? '#a6ec6f' : '#1b7837', 6); }
  if (SHOW.links) { P.each(D.links.features, '#fff', 13); P.each(D.links.features, f => f.properties.main ? LINKS.main : LINKS.other, 8); }
  if (plot) { x.beginPath(); plot.pts.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](P.X(q[1]), P.Y(q[0]))); x.closePath(); x.fillStyle = 'rgba(165,50,28,.18)'; x.fill(); x.strokeStyle = '#A5321C'; x.lineWidth = Math.max(4, 5 * u); x.stroke(); }
  if (SUN.map && model.hours) { const h = model.hours, w = 2 * h.half * P.k; x.imageSmoothingEnabled = true; x.globalAlpha = .88; x.drawImage(h.pic, size / 2 - h.half * P.k, size / 2 - h.half * P.k, w, w); x.globalAlpha = 1; if (plot) P.line(plot.ring, '#A5321C', 5); }
  x.restore(); model.land?.material.color.setScalar(sat ? 1.7 : 1); // the photo is dark, so lift it
  if (model.texture) model.texture.needsUpdate = true;
}
function makeGround() {
  const g = new THREE.BufferGeometry(), n = G.n, p = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), ix = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const i = r * n + c; p.set([((c + .5) / n * 2 - 1) * G.half, G.h[i], ((r + .5) / n * 2 - 1) * G.half], i * 3); uv.set([(c + .5) / n, 1 - (r + .5) / n], i * 2); if (r < n - 1 && c < n - 1) ix.push(i, i + n, i + 1, i + 1, i + n, i + n + 1); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  paintGround(); const sat = onPhoto(), t = model.texture = new THREE.CanvasTexture(model.canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({map: t, alphaTest: .5})); m.receiveShadow = m.castShadow = true; model.land = m; m.material.color.setScalar(sat ? 1.7 : 1);
  // the cut edge of the block, like a site model
  const N = 360, w = [], q = [], base = G.lo - Math.max(18, G.R * .035);
  for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, x = Math.cos(a) * G.R, z = Math.sin(a) * G.R; w.push(x, G.at(x, z) + .3, z, x, base, z); if (i < N) q.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
  const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(w, 3)); e.setIndex(q); e.computeVertexNormals();
  return [m, new THREE.Mesh(e, new THREE.MeshLambertMaterial({color: '#b9ad97', side: THREE.DoubleSide}))];
}
// heights not on the map are guessed from the size of the building, and drawn in grey
const guess = area => area < 60 ? 3.5 : area < 180 ? 7 : area < 500 ? 13 : 16;
function makeBuildings() {
  model.foot = [];
  const pos = [], nor = [], col = [], ix = [], b = buildings, k = kx(site.lat), ox = (72.76 - site.lon) * k, oz = (site.lat - 19.1) * KY, R2 = G.R * G.R; let n = 0, known = 0;
  for (let i = 0; i < b.length;) {
    const h0 = b[i] / 10, m = b[i + 1], s = i + 2; i = s + m * 2;
    const x0 = ox + b[s] * 5e-6 * k, z0 = oz - b[s + 1] * 5e-6 * KY; if (x0 * x0 + z0 * z0 > R2 * 1.02) continue;
    let pts = [], far = false, base = Infinity; for (let j = 0; j < m; j++) { const x = ox + b[s + j * 2] * 5e-6 * k, z = oz - b[s + j * 2 + 1] * 5e-6 * KY; if (x * x + z * z > R2) { far = true; break; } pts.push(new THREE.Vector2(x, z)); base = Math.min(base, G.at(x, z)); }
    if (far) continue;
    let area = THREE.ShapeUtils.area(pts); if (area < 0) { pts.reverse(); area = -area; } if (area < 8) continue;
    const top = base + (h0 || guess(area)), c = h0 ? KNOWN : GUESS; n++; known += h0 > 0; model.foot.push([pts, top]);
    for (let j = 0; j < pts.length; j++) { const p = pts[j], q = pts[(j + 1) % pts.length], l = Math.hypot(q.x - p.x, q.y - p.y) || 1, nx = (q.y - p.y) / l, nz = -(q.x - p.x) / l, v = pos.length / 3; pos.push(p.x, base - 2, p.y, q.x, base - 2, q.y, q.x, top, q.y, p.x, top, p.y); for (let t = 0; t < 4; t++) { nor.push(nx, 0, nz); col.push(c.r, c.g, c.b); } ix.push(v, v + 2, v + 1, v, v + 3, v + 2); }
    const v = pos.length / 3; for (const p of pts) { pos.push(p.x, top, p.y); nor.push(0, 1, 0); col.push(c.r, c.g, c.b); }
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) ix.push(v + f[0], v + f[2], v + f[1]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide})); m.castShadow = m.receiveShadow = true; model.count = {n, known}; return m;
}
// one tree stands for a patch of tree cover, not for a real tree
function makeTrees() {
  const m = D.fine, dx = (m.x1 - m.x0) / m.w, dy = (m.y1 - m.y0) / m.h, k = kx(site.lat), rnd = seeded(11), spots = [];
  const c0 = Math.floor((site.lon - G.R / k - m.x0) / dx), c1 = Math.ceil((site.lon + G.R / k - m.x0) / dx), r0 = Math.floor((m.y1 - site.lat - G.R / KY) / dy), r1 = Math.ceil((m.y1 - site.lat + G.R / KY) / dy);
  for (let r = Math.max(0, r0); r <= Math.min(m.h - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(m.w - 1, c1); c++) { const v = D.lc10[r * m.w + c]; if (v !== 10 && v !== 95) continue; const x = (m.x0 + (c + .15 + rnd() * .7) * dx - site.lon) * k, z = (site.lat - m.y1 + (r + .15 + rnd() * .7) * dy) * KY; if (x * x + z * z < (G.R - 4) ** 2) spots.push([x, z, v]); }
  const cap = 14000, step = Math.max(1, spots.length / cap), big = Math.min(2.6, Math.sqrt(step)), n = Math.floor(spots.length / step);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial(), n), trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.12, .18, 1, 5), new THREE.MeshLambertMaterial({color: '#6b5640'}), n), o = new THREE.Object3D(), tone = ['#3f7f4c', '#5b9450', '#2f6b45', '#7aa24f'].map(c => new THREE.Color(c)), sea = ['#2f8a6b', '#3f9a78'].map(c => new THREE.Color(c));
  for (let i = 0; i < n; i++) { const [x, z, v] = spots[Math.floor(i * step)], y = G.at(x, z), w = v === 95, h = (w ? 3.5 + rnd() * 2.5 : 7 + rnd() * 6) * (1 + (big - 1) * .45), r = (w ? 2.4 : 3.1 + rnd() * 1.8) * big;
    o.rotation.set(0, rnd() * 6, 0); o.position.set(x, y + h * .66, z); o.scale.set(r, h * .4, r); o.updateMatrix(); crown.setMatrixAt(i, o.matrix); crown.setColorAt(i, w ? sea[i % 2] : tone[rnd() * 4 | 0]);
    o.position.y = y + h * .25; o.scale.set(big * 1.6, h * .5, big * 1.6); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix); }
  crown.castShadow = true; crown.receiveShadow = true; const g = new THREE.Group(); g.add(crown, trunk); model.trees = n; return g;
}
function makeMark() {
  const g = new THREE.Group(), red = new THREE.MeshBasicMaterial({color: '#A5321C'});
  if (plot) { const v = [], q = [], h = Math.max(5, G.R * .012), pts = []; // follow the ground between corners
    plot.pts.forEach((a, i) => { const b = plot.pts[(i + 1) % plot.pts.length], L = metres(a[0], a[1], b[0], b[1]), s = Math.max(1, Math.ceil(L / 8)); for (let j = 0; j < s; j++) pts.push([X(a[1] + (b[1] - a[1]) * j / s), Z(a[0] + (b[0] - a[0]) * j / s)]); }); pts.push(pts[0]);
    pts.forEach(([x, z], i) => { const y = G.at(x, z); v.push(x, y, z, x, y + h, z); if (i) q.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); });
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); e.setIndex(q); g.add(new THREE.Mesh(e, new THREE.MeshBasicMaterial({color: '#A5321C', side: THREE.DoubleSide, transparent: true, opacity: .55})));
    // a line that stays visible through trees and buildings
    const top = pts.map(([x, z]) => new THREE.Vector3(x, G.at(x, z) + h, z)), tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(top, false, 'catmullrom', 0), top.length * 2, G.R * .0028, 6), new THREE.MeshBasicMaterial({color: '#A5321C', depthTest: false, transparent: true})); tube.renderOrder = 5; g.add(tube);
  } else { const h = G.R * .11, y = G.at(0, 0), pole = new THREE.Mesh(new THREE.CylinderGeometry(G.R * .0022, G.R * .0022, h, 6), red), ball = new THREE.Mesh(new THREE.SphereGeometry(G.R * .013, 20, 14), red); pole.position.y = y + h / 2; ball.position.y = y + h; g.add(pole, ball); }
  return g;
}
/* ---------- sun and shade ---------- */
const SUN = {on: false, map: false, m: new Date().getMonth(), h: 10}, HOURS = [[2, '#3b3f5c', 'Under 2 hours'], [4, '#7d6f7c', '2 to 4'], [6, '#c08a5a', '4 to 6'], [8, '#edb33f', '6 to 8'], [99, '#fbe88f', '8 or more']];
// where the sun is on the 21st of a month, at an Indian clock time (NOAA's short method)
function sunAt(m, h) {
  const r = Math.PI / 180, day = Math.round((Date.UTC(2026, m, 21) - Date.UTC(2026, 0, 1)) / 864e5) + 1, g = 2 * Math.PI / 365 * (day - 1 + (h - 5.5 - 12) / 24), c = Math.cos, s = Math.sin;
  const eq = 229.18 * (.000075 + .001868 * c(g) - .032077 * s(g) - .014615 * c(2 * g) - .040849 * s(2 * g)), d = .006918 - .399912 * c(g) + .070257 * s(g) - .006758 * c(2 * g) + .000907 * s(2 * g) - .002697 * c(3 * g) + .00148 * s(3 * g);
  const a = ((h - 5.5) * 60 + eq + 4 * site.lon) / 4 - 180, t = a * r, f = site.lat * r, y = s(f) * s(d) + c(f) * c(d) * c(t), x = -c(d) * s(t), z = -(c(f) * s(d) - s(f) * c(d) * c(t));
  return {x, y, z, alt: Math.asin(y) / r, az: (Math.atan2(x, -z) / r + 360) % 360, eq, half: Math.acos(Math.max(-1, Math.min(1, c(90.833 * r) / (c(f) * c(d)) - Math.tan(f) * Math.tan(d)))) / r / 15};
}
const sunDay = m => { const p = sunAt(m, 12.5), noon = 12 - p.eq / 60 - site.lon / 15 + 5.5; return {rise: noon - p.half, set: noon + p.half, noon}; };
const clock = h => { const t = Math.round(h * 60), a = Math.floor(t / 60); return `${(a + 11) % 12 + 1}:${String(t % 60).padStart(2, '0')} ${a < 12 ? 'am' : 'pm'}`; };
function light() { // the light of the chosen hour, or the plain light of a model
  const R = G.R, p = SUN.on ? sunAt(SUN.m, SUN.h) : null, v = p ? [p.x, Math.max(.02, p.y), p.z] : [-.44, .74, .54];
  sun.target.position.set(0, G.lo, 0); sun.position.set(v[0] * R * 2, G.lo + v[1] * R * 2, v[2] * R * 2); sun.castShadow = !SUN.map;
  sun.intensity = p ? 2.6 * Math.max(0, Math.min(1, p.alt / 12)) : 2.3; sun.color.set(p && p.alt < 18 ? '#ffd2a0' : '#fff3dc'); renderer.shadowMap.needsUpdate = true;
}
// heights of ground and rooftops on a 3 m grid around the site, to follow the sun's rays through
function rooftops() {
  if (model.roof) return model.roof;
  const half = Math.min(G.R * .96, 350), reach = Math.min(G.R, half + 250), s = 3, n = Math.ceil(2 * reach / s), h = new Float32Array(n * n), built = new Uint8Array(n * n); let top = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = G.at((c + .5) * s - reach, (r + .5) * s - reach);
  for (const [pts, y] of model.foot) {
    const zs = pts.map(p => p.y), r0 = Math.max(0, Math.ceil((Math.min(...zs) + reach) / s - .5)), r1 = Math.min(n - 1, Math.floor((Math.max(...zs) + reach) / s - .5));
    for (let r = r0; r <= r1; r++) { const z = (r + .5) * s - reach, xs = []; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].y > z) !== (pts[j].y > z)) xs.push(pts[i].x + (z - pts[i].y) / (pts[j].y - pts[i].y) * (pts[j].x - pts[i].x)); xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let c = Math.max(0, Math.ceil((xs[i] + reach) / s - .5)); c <= Math.min(n - 1, Math.floor((xs[i + 1] + reach) / s - .5)); c++) { h[r * n + c] = Math.max(h[r * n + c], y); built[r * n + c] = 1; } }
  }
  for (const v of h) top = Math.max(top, v);
  return model.roof = {half, reach, s, n, h, built, top};
}
// hours of direct sun on a clear day, for each of the squares asked for
function sunHours(m, cells) {
  const {s, n, h, top} = rooftops(), d = sunDay(m), N = 24, step = (d.set - d.rise) / N, out = new Float32Array(cells.length);
  for (let t = 0; t < N; t++) {
    const p = sunAt(m, d.rise + (t + .5) * step), flat = Math.hypot(p.x, p.z), dx = p.x / flat, dz = p.z / flat, up = p.y / flat * s;
    for (let i = 0; i < cells.length; i++) { const at = cells[i]; let y = h[at] + .3 + up, c = at % n + .5 + dx, r = (at / n | 0) + .5 + dz, lit = true; while (y < top && c >= 0 && r >= 0 && c < n && r < n) { if (h[(r | 0) * n + (c | 0)] > y) { lit = false; break; } y += up; c += dx; r += dz; } if (lit) out[i] += step; }
  }
  return out;
}
function siteCells() { // open ground in the plot, or within 15 m of the site point
  const q = rooftops(), l = []; let all = 0;
  for (let r = 0; r < q.n; r++) for (let c = 0; c < q.n; c++) { const x = (c + .5) * q.s - q.reach, z = (r + .5) * q.s - q.reach; if (plot ? !inRing(site.lat - z / KY, site.lon + x / kx(site.lat), plot.ring) : Math.hypot(x, z) > 15) continue; all++; if (!q.built[r * q.n + c]) l.push(r * q.n + c); }
  const k = Math.ceil(l.length / 900); return {l: l.filter((_, i) => i % k === 0), all};
}
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sunWord = h => h >= 6 ? 'Full sun' : h >= 3 ? 'Sun or part shade' : h >= 1.5 ? 'Part shade' : 'Deep shade';
function hoursMap() {
  const q = rooftops(), k = Math.floor(q.half / q.s), mid = q.n / 2 | 0, w = 2 * k, cells = []; for (let r = 0; r < w; r++) for (let c = 0; c < w; c++) cells.push((mid - k + r) * q.n + mid - k + c);
  const v = sunHours(SUN.m, cells), pic = document.createElement('canvas'); pic.width = pic.height = w; const g = pic.getContext('2d'), im = g.createImageData(w, w);
  v.forEach((h, i) => { const c = num(HOURS.find(b => h < b[0])[1]), far = Math.hypot(i % w - k, (i / w | 0) - k) > k; im.data.set([c >> 16, c >> 8 & 255, c & 255, far ? 0 : 255], i * 4); });
  g.putImageData(im, 0, 0); model.hours = {half: k * q.s, pic, m: SUN.m};
}
function sunText() {
  const d = sunDay(SUN.m), p = sunAt(SUN.m, SUN.h), way = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(p.az / 45) % 8], e = $('#v3-hour');
  e.min = Math.ceil(d.rise * 6 + .5) / 6; e.max = Math.floor(d.set * 6 - .5) / 6; e.value = SUN.h; e.setAttribute('aria-valuetext', clock(SUN.h));
  $('#v3-time').textContent = `${clock(SUN.h)}, sun in the ${way}, ${Math.round(p.alt)}° high`; $('#v3-rise').textContent = `21 ${MON[SUN.m]}: sunrise ${clock(d.rise)}, sunset ${clock(d.set)}`;
}
function sunSite() { // the answer for the plot, for every month
  if (!model.year) { const {l} = siteCells(); model.year = l.length ? MON.map((_, m) => mean(sunHours(m, l))) : []; const q = rooftops(); model.shaded = l.filter(i => [10, 95].includes(coverAt(site.lat - ((i / q.n | 0) * q.s + q.s / 2 - q.reach) / KY, site.lon + (i % q.n * q.s + q.s / 2 - q.reach) / kx(site.lat)))).length / (l.length || 1); }
  const y = model.year, name = plot ? 'open ground in the plot' : 'open ground at the site'; if (!y.length) { $('#v3-sunsite').innerHTML = '<p>A building covers this spot, so there is no open ground to measure.</p>'; return; }
  const h = y[SUN.m], lo = y.indexOf(Math.min(...y)), top = Math.max(...y), f = v => String(Math.round(v * 2) / 2), woods = model.shaded > .3;
  $('#v3-sunsite').innerHTML = `<p><b>About ${f(h)} hours of direct sun</b> on ${name}, on a clear day.${woods ? ` That is above the trees. <b>Trees cover about ${Math.round(model.shaded * 100)}% of it, so the ground gets much less.</b> Keep them, and choose shade plants under them.</p><p>In the gaps, look for` : '<br>Look for'} plants marked <b>${sunWord(h) === 'Deep shade' ? 'Part shade' : sunWord(h)}</b>.${sunWord(h) === 'Deep shade' ? ' Few will grow well in this little light.' : ''}</p>
    <div class="v3-bars" role="img" aria-label="Hours of direct sun by month: ${y.map((v, i) => MON[i] + ' ' + f(v)).join(', ')}">${y.map((v, i) => `<span title="${MON[i]}: ${f(v)} hours"><i class="${i === SUN.m ? 'now' : ''}" style="height:${Math.max(2, v / top * 34)}px"></i>${MON[i][0]}</span>`).join('')}</div>
    <p class="soft">Least in ${MON[lo]}, ${f(y[lo])} hours. Trees and clouds are not counted, so June to September will be lower. Building heights are mostly estimates.</p>`;
}
function sunKey() { $('#v3-sunkey').innerHTML = SUN.map ? HOURS.map(b => `<span><i style="background:${b[1]}"></i>${b[2]}</span>`).join('') + `<p class="soft">Hours of direct sun on 21 ${MON[SUN.m]}, within about ${Math.round(model.hours.half / 10) * 10} m. Drawn trees are hidden, because they are not counted.</p>` : ''; }
let sunTimer = 0, playing = 0;
function sunChanged(monthToo) {
  if (!model.group) return; const d = sunDay(SUN.m); SUN.h = Math.max(Math.ceil(d.rise * 6 + .5) / 6, Math.min(Math.floor(d.set * 6 - .5) / 6, SUN.h));
  $('#v3-sunon').checked = SUN.on; $('#v3-sunmap').checked = SUN.map; $('#v3-month').value = SUN.m; $('#v3-sunbody').classList.toggle('off', !SUN.on);
  if (SUN.on) { sunText(); if (monthToo) { sunSite(); if (SUN.map && model.hours?.m !== SUN.m) hoursMap(); } sunKey(); }
  model.treesMesh.visible = SHOW.trees && !SUN.map; // the hours leave trees out, so hide them there
  if (monthToo) paintGround(); light(); draw();
}
function stopPlay() { clearInterval(playing); playing = 0; $('#v3-play').textContent = 'Play the day'; }
function sunControls() {
  $('#v3-month').innerHTML = MON.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  $('#v3-sun').ontoggle = e => { if (e.target.open && innerWidth <= 860) $('#v3-panel').open = false; if (e.target.open && !SUN.on && !SUN.seen) { SUN.on = SUN.seen = true; sunChanged(true); } };
  $('#v3-panel').ontoggle = e => { if (e.target.open && innerWidth <= 860) $('#v3-sun').open = false; };
  $('#v3-sunon').onchange = e => { SUN.on = e.target.checked; if (!SUN.on) { SUN.map = false; stopPlay(); } sunChanged(true); };
  $('#v3-sunmap').onchange = e => { SUN.map = e.target.checked; if (SUN.map) stopPlay(); sunChanged(true); };
  $('#v3-month').onchange = e => { SUN.m = +e.target.value; sunChanged(true); };
  $('#v3-hour').oninput = e => { stopPlay(); SUN.h = +e.target.value; sunChanged(); };
  $('#v3-play').onclick = () => { if (playing) return stopPlay(); if (SUN.map) { SUN.map = false; sunChanged(true); } const d = sunDay(SUN.m); if (SUN.h > d.set - .5) SUN.h = d.rise; $('#v3-play').textContent = 'Stop'; playing = setInterval(() => { SUN.h += 1 / 12; if (!open || SUN.h >= d.set - .1) stopPlay(); sunChanged(); }, 90); };
}
function wipe() { if (!model.group) return; model.group.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } o.isInstancedMesh && o.dispose(); }); scene.remove(model.group); model = {}; }

function home(top) {
  const R = G.R, y = G.at(0, 0), wide = Math.max(1, 1.45 / camera.aspect); controls.target.set(0, y, R * .04);
  camera.position.set(top ? 0 : R * .9 * wide, y + R * (top ? 3.5 : 1.35) * wide, top ? R * .05 : R * 2.05 * wide); controls.update(); draw();
}
function draw() { if (raf || !open) return; raf = requestAnimationFrame(() => { raf = 0; if (!open) return; const moving = controls.update(); $('#v3-north').style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`; renderer.render(scene, camera); if (moving) draw(); }); }
function fit() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(); }
function start() {
  renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true}); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const c = renderer.domElement; c.tabIndex = 0; c.setAttribute('role', 'img'); stage.append(c);
  scene = new THREE.Scene(); scene.background = new THREE.Color('#EDEAE0'); camera = new THREE.PerspectiveCamera(32, 1, 1, 1e5);
  scene.add(new THREE.HemisphereLight('#ffffff', '#b8b09c', 1.7)); sun = new THREE.DirectionalLight('#fff3dc', 2.3); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); scene.add(sun, sun.target);
  controls = new OrbitControls(camera, c); controls.enableDamping = true; controls.dampingFactor = .12; controls.maxPolarAngle = Math.PI * .485; controls.addEventListener('change', draw);
  c.addEventListener('keydown', e => { const s = {ArrowLeft: [.12, 0, 1], ArrowRight: [-.12, 0, 1], ArrowUp: [0, -.08, 1], ArrowDown: [0, .08, 1], '+': [0, 0, .88], '=': [0, 0, .88], '-': [0, 0, 1.14]}[e.key]; if (!s) return; e.preventDefault(); const q = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); q.theta -= s[0]; q.phi = Math.max(.05, Math.min(controls.maxPolarAngle, q.phi + s[1])); q.radius = Math.max(controls.minDistance, Math.min(controls.maxDistance, q.radius * s[2])); camera.position.setFromSpherical(q).add(controls.target); draw(); });
  new ResizeObserver(fit).observe(stage);
  sunControls(); $('#v3-base').hidden = !HAS_SAT; $('#v3-base').onclick = e => { const b = e.target.closest('[data-base]')?.dataset.base; if (b) setBase(b); };
  $('#v3-tools').onclick = e => { const a = e.target.closest('[data-v3]')?.dataset.v3; if (a === 'home') home(); if (a === 'top') home(true); if (a === 'save') save(); };
  $('#v3-layers').onchange = e => { const k = e.target.value; SHOW[k] = e.target.checked; if (model[k + 'Mesh']) { model[k + 'Mesh'].visible = SHOW[k]; renderer.shadowMap.needsUpdate = true; } else paintGround(); draw(); };
}
const credit = () => 'Buildings and roads © OpenStreetMap' + (onPhoto() ? ` · Picture: ${SAT.by}` : ' · Land cover ESA WorldCover 2021');
function picture3d() { // the view with its credits written underneath
  renderer.render(scene, camera); const c = renderer.domElement, o = document.createElement('canvas'), f = Math.max(13, Math.min(26, c.width / 85)), g = o.getContext('2d');
  o.width = c.width; o.height = c.height + Math.round(f * 2); g.fillStyle = '#FBFAF6'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); g.fillStyle = '#46453E'; g.font = `${f}px sans-serif`; g.fillText(`BIO·X draft · ${SUN.on ? (SUN.map ? 'Hours of sun, ' : 'Sun at ' + clock(SUN.h) + ', ') + '21 ' + MON[SUN.m] + ' · ' : ''}${credit()}`, f, c.height + f * 1.35, o.width - f * 2); return o;
}
function save() { const a = document.createElement('a'); a.download = `BIO-X 3D ${site.lat.toFixed(4)} ${site.lon.toFixed(4)}${onPhoto() ? ' satellite' : ''}.png`; a.href = picture3d().toDataURL('image/png'); a.click(); }
function markBase() { document.querySelectorAll('#v3-base button').forEach(b => { const on = b.dataset.base === base; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }); }
function dress() { // the list, the note and what is visible, for the ground chosen
  SHOW = SETS[base]; markBase(); model.buildingsMesh.visible = SHOW.buildings; model.treesMesh.visible = SHOW.trees; renderer.shadowMap.needsUpdate = true;
  $('#v3-layers').innerHTML = Object.entries(NAMES).map(([k, v]) => `<label><input type="checkbox" value="${k}"${SHOW[k] ? ' checked' : ''}> ${v}</label>`).join('');
  note.textContent = `${rlabel()} around the site · ground ${Math.round(G.lo)} to ${Math.round(G.hi)} m · ${onPhoto() ? 'picture may be some years old' : 'trees show tree cover, not each real tree'} · ${credit()}`;
}
const wait = (on, text = 'Building the 3D model…') => { $('.v3-wait').textContent = text; box.classList.toggle('busy', on); };
async function setBase(to) {
  if (to === base || (to === 'sat' && !HAS_SAT)) return; base = to; markBase(); const key = built;
  if (to === 'sat' && photo.key !== spot()) { wait(true, 'Loading the satellite picture…'); const ok = await getPhoto(); if (key !== built || key !== wanted()) return; wait(false); if (base !== 'sat') return; if (!ok) { base = 'map'; dress(); note.textContent = 'The satellite picture could not be loaded. Check the internet connection and try again.'; return; } }
  if (key !== built || !model.group) return; dress(); paintGround(); draw();
}

async function build() {
  const key = wanted(); if (key === built || !site) return; built = key;
  wait(true); await new Promise(f => setTimeout(f, 40));
  if (!renderer) start();
  [buildings] = await Promise.all([buildings || zbin('buildings', Uint16Array), loadRoads().catch(() => {})]); if (key !== built) return;
  let lost = false; if (base === 'sat') { wait(true, 'Loading the satellite picture…'); lost = !await getPhoto(); if (key !== built) return; if (lost) base = 'map'; }
  wipe(); G = ground(radius);
  const g = model.group = new THREE.Group(); g.add(...makeGround()); g.add(model.buildingsMesh = makeBuildings()); g.add(model.treesMesh = makeTrees()); g.add(makeMark()); scene.add(g);
  const R = G.R, s = sun.shadow.camera; s.left = s.bottom = -R * 1.05; s.right = s.top = R * 1.05; s.near = R * .3; s.far = R * 4; s.updateProjectionMatrix(); sun.shadow.normalBias = R * .0012; sun.shadow.bias = -.0004; sunChanged(true);
  camera.near = R / 150; camera.far = R * 14; controls.minDistance = R * .12; controls.maxDistance = R * 5.5; fit(); home();
  const {n, known} = model.count;
  $('#v3-key').innerHTML = n ? `<i style="background:#e9b98a"></i>Known height: ${known.toLocaleString('en-IN')}<br><i style="background:#e4e1d8"></i>Estimated height: ${(n - known).toLocaleString('en-IN')}` : 'No buildings mapped here.';
  renderer.domElement.setAttribute('aria-label', `3D model of ${rlabel()} around the site. Ground from ${Math.round(G.lo)} to ${Math.round(G.hi)} m above sea level, ${n} buildings. Use arrow keys to turn it, plus and minus to zoom.`);
  dress(); if (lost) note.textContent = 'The satellite picture could not be loaded, so the map is shown.';
  box.classList.remove('busy');
}
if (innerWidth <= 860) $('#v3-panel').open = false; // on a phone, start with the list folded
export const inside = () => ({THREE, model, G, sunAt, sunDay, sunHours, rooftops, siteCells}); // for checks
let watch = 0;
export async function show() {
  box.hidden = false; open = true; clearInterval(watch); watch = setInterval(() => { if (open && wanted() !== built) build().catch(fail); }, 400);
  try { await build(); fit(); } catch (e) { fail(e); }
}
function fail(e) { console.error(e); built = wanted(); box.classList.remove('busy'); note.textContent = 'The 3D view could not open here. It needs a browser with 3D graphics (WebGL) switched on.'; }
export function hide() { open = false; if (playing) stopPlay(); clearInterval(watch); box.hidden = true; }
