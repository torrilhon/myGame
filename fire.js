'use strict';

// Feuerlöschen: Der Feuerwehrmann fährt von Haus zu Haus. Finger auf ein Feuer halten,
// dann spritzt der Wasserstrahl dorthin. Gemessen wird die reine Löschzeit über alle Häuser.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const HOUSES = 5;                // Häuser pro Einsatz
const COLS = 3, ROWS = 4;        // Fensterraster
const DROPS_PER_SEC = 70;
const DROP_DAMAGE = 0.02;        // Löschwirkung pro Tropfen
const REGROW = 0.07;             // so schnell erholt sich ein Feuer ohne Wasser (pro Sekunde)
const SPREAD_EVERY = 4.5;        // Sekunden, bis ein großes Feuer aufs Nachbarfenster überspringt
const DRIVE_TIME = 1.7;
const BODY_COLORS = ['#d6b98c', '#c9a27e', '#b7c4a1', '#a9bfd6', '#d9a7a0'];
const ROOF_COLORS = ['#7f1d1d', '#78350f', '#374151'];

let W = 0, H = 0, SW = 0, ox = 0, GY = 0;
let state = 'start';             // 'start' | 'spray' | 'drive' | 'done'
let houseNo = 0, house = null, oldHouse = null;
let elapsed = 0, driveT = 0, doneAt = 0, scroll = 0, time = 0;
let spraying = false, target = { x: 0, y: 0 }, dropDebt = 0;
let drops = [], puffs = [];
let best = Number(localStorage.getItem('mygame-fire-best') || 0);

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  SW = Math.min(W, H * 0.62);    // Breite der Szene
  ox = (W - SW) / 2;
  GY = H * 0.88;                 // Straßenkante
}

function makeHouse(fireCount) {
  const h = {
    body: BODY_COLORS[Math.floor(Math.random() * BODY_COLORS.length)],
    roof: ROOF_COLORS[Math.floor(Math.random() * ROOF_COLORS.length)],
    fires: new Array(COLS * ROWS).fill(0),     // Feuerstärke je Fenster, 0 = aus
    seeds: Array.from({ length: COLS * ROWS }, () => Math.random() * 10),
    spreadT: SPREAD_EVERY,
  };
  const cells = [...h.fires.keys()].sort(() => Math.random() - 0.5).slice(0, fireCount);
  for (const c of cells) h.fires[c] = 1;
  return h;
}

// Geometrie des Hauses; shift verschiebt es beim Fahren seitlich.
function houseRect(shift = 0) {
  const w = SW * 0.68, h = Math.min(H * 0.58, SW * 1.15);
  return { x: ox + SW * 0.29 + shift, y: GY - h, w, h };
}

function windowPos(i, r) {
  const c = i % COLS, row = Math.floor(i / COLS);
  return {
    x: r.x + r.w * (0.2 + 0.3 * c),
    y: r.y + r.h * (0.12 + 0.17 * row),
    s: r.w * 0.2,
  };
}

function nozzle() {
  return { x: ox + SW * 0.2, y: GY - SW * 0.335 };
}

function startRun() {
  houseNo = 1;
  elapsed = 0;
  house = makeHouse(2);
  oldHouse = null;
  drops = [];
  puffs = [];
  state = 'spray';
}

function tap() {
  if (state === 'start' || (state === 'done' && performance.now() - doneAt > 600)) startRun();
}

function updateFires(dt) {
  const f = house.fires;
  for (let i = 0; i < f.length; i++) {
    if (f[i] > 0) f[i] = Math.min(1, f[i] + REGROW * dt);
  }
  house.spreadT -= dt;
  if (house.spreadT <= 0) {
    house.spreadT = SPREAD_EVERY;
    const options = [];
    for (let i = 0; i < f.length; i++) {
      if (f[i] < 0.7) continue;
      const c = i % COLS;
      for (const n of [i - COLS, i + COLS, c > 0 ? i - 1 : -1, c < COLS - 1 ? i + 1 : -1]) {
        if (n >= 0 && n < f.length && f[n] === 0) options.push(n);
      }
    }
    if (options.length) f[options[Math.floor(Math.random() * options.length)]] = 0.3;
  }
}

function updateWater(dt) {
  if (spraying && state === 'spray') {
    const n = nozzle();
    dropDebt += DROPS_PER_SEC * dt;
    while (dropDebt >= 1) {
      dropDebt -= 1;
      const tx = target.x + (Math.random() - 0.5) * SW * 0.05;
      const ty = target.y + (Math.random() - 0.5) * SW * 0.05;
      const dist = Math.hypot(tx - n.x, ty - n.y);
      drops.push({ x0: n.x, y0: n.y, tx, ty, t: 0, T: 0.22 + dist / (SW * 2.6) });
    }
  }

  const r = houseRect();
  for (const d of drops) {
    d.t += dt;
    if (d.t < d.T) continue;
    // Tropfen ist angekommen: Feuer in der Nähe schwächen
    let hit = false;
    if (state === 'spray') {
      for (let i = 0; i < house.fires.length; i++) {
        if (house.fires[i] <= 0) continue;
        const p = windowPos(i, r);
        if (Math.hypot(d.tx - p.x, d.ty - (p.y - p.s * 0.2)) < p.s * 0.85) {
          house.fires[i] = Math.max(0, house.fires[i] - DROP_DAMAGE);
          hit = true;
        }
      }
    }
    if (Math.random() < (hit ? 0.5 : 0.15)) {
      puffs.push({ x: d.tx, y: d.ty, t: 0, steam: hit });
    }
  }
  drops = drops.filter(d => d.t < d.T);

  for (const p of puffs) p.t += dt;
  puffs = puffs.filter(p => p.t < 0.6);
}

function update(dt) {
  time += dt;
  updateWater(dt);

  if (state === 'spray') {
    elapsed += dt;
    updateFires(dt);
    if (house.fires.every(v => v === 0)) {
      if (houseNo >= HOUSES) {
        state = 'done';
        doneAt = performance.now();
        if (!best || elapsed < best) {
          best = elapsed;
          localStorage.setItem('mygame-fire-best', String(best));
        }
      } else {
        state = 'drive';
        driveT = 0;
        oldHouse = house;
        houseNo++;
        house = makeHouse(houseNo + 1);
      }
    }
  } else if (state === 'drive') {
    driveT += dt;
    scroll += dt * SW * 1.2;
    if (driveT >= DRIVE_TIME) {
      state = 'spray';
      oldHouse = null;
    }
  }
}

// ---------- Zeichnen ----------

function drawFlame(x, y, size, seed) {
  const layers = [['#dc2626', 1], ['#f97316', 0.72], ['#fde047', 0.42]];
  layers.forEach(([color, k], i) => {
    const w = size * k;
    const h = size * 1.5 * k * (1 + 0.16 * Math.sin(time * 13 + seed + i * 2));
    const sway = Math.sin(time * 8 + seed * 3 + i) * size * 0.16 * k;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.quadraticCurveTo(x - w / 2, y - h * 0.5, x + sway, y - h);
    ctx.quadraticCurveTo(x + w / 2, y - h * 0.5, x + w / 2, y);
    ctx.quadraticCurveTo(x, y + w * 0.4, x - w / 2, y);
    ctx.fill();
  });
}

function drawHouse(h, shift) {
  const r = houseRect(shift);
  ctx.fillStyle = h.body;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = h.roof;
  ctx.beginPath();
  ctx.moveTo(r.x - r.w * 0.05, r.y);
  ctx.lineTo(r.x + r.w / 2, r.y - r.w * 0.28);
  ctx.lineTo(r.x + r.w * 1.05, r.y);
  ctx.fill();

  // Tür
  ctx.fillStyle = '#5b3a1e';
  ctx.fillRect(r.x + r.w * 0.42, GY - r.h * 0.16, r.w * 0.16, r.h * 0.16);

  for (let i = 0; i < h.fires.length; i++) {
    const p = windowPos(i, r);
    const f = h.fires[i];
    ctx.fillStyle = f > 0 ? '#7c2d12' : '#1f2937';
    ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    ctx.strokeStyle = '#f3f4f6';
    ctx.lineWidth = Math.max(2, p.s * 0.08);
    ctx.strokeRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  for (let i = 0; i < h.fires.length; i++) {
    const f = h.fires[i];
    if (f <= 0) continue;
    const p = windowPos(i, r);
    drawFlame(p.x, p.y + p.s * 0.45, p.s * (0.55 + 0.75 * f), h.seeds[i]);
  }
}

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, GY);
  sky.addColorStop(0, '#1e1b4b');
  sky.addColorStop(0.7, '#9a3412');
  sky.addColorStop(1, '#fdba74');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, GY);

  // Ferne Häuserzeile, zieht beim Fahren langsam vorbei
  ctx.fillStyle = 'rgba(15,23,42,0.55)';
  const bw = SW * 0.22;
  const far = (scroll * 0.25) % (bw * 5);
  for (let x = -far - bw; x < W + bw; x += bw) {
    const k = Math.abs(Math.round((x + far) / bw)) % 5;
    const bh = SW * (0.25 + 0.09 * ((k * 7) % 5));
    ctx.fillRect(x, GY - bh, bw * 0.9, bh);
  }

  ctx.fillStyle = '#374151';
  ctx.fillRect(0, GY, W, H - GY);
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(0, GY, W, 4);
  ctx.fillStyle = '#e5e7eb';
  const dash = SW * 0.16;
  for (let x = -(scroll % (dash * 2)); x < W; x += dash * 2) {
    ctx.fillRect(x, GY + (H - GY) * 0.55, dash, 4);
  }
}

function drawTruck() {
  const u = SW * 0.01;
  const x = ox + SW * 0.03, base = GY + u * 3;
  const bounce = state === 'drive' ? Math.sin(time * 30) * u * 0.3 : 0;

  ctx.save();
  ctx.translate(x, base + bounce);

  // Aufbau und Fahrerhaus (Fahrtrichtung rechts)
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.roundRect(0, -u * 19, u * 27, u * 15, u * 1.5);
  ctx.roundRect(u * 27, -u * 16, u * 12, u * 12, [u * 4, u * 2, u, u]);
  ctx.fill();
  ctx.fillStyle = '#bfdbfe';
  ctx.beginPath();
  ctx.roundRect(u * 30, -u * 14, u * 7, u * 5, [u * 2.5, u, 0, 0]);
  ctx.fill();
  ctx.fillStyle = '#f9fafb';
  ctx.fillRect(0, -u * 10, u * 39, u * 1.5);
  // Blaulicht
  ctx.fillStyle = Math.sin(time * 14) > 0 ? '#60a5fa' : '#1d4ed8';
  ctx.fillRect(u * 30, -u * 18.5, u * 4, u * 2.5);
  // Leiter auf dem Dach
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = u * 0.7;
  ctx.beginPath();
  ctx.moveTo(u * 9, -u * 20.5); ctx.lineTo(u * 26, -u * 20.5);
  ctx.moveTo(u * 9, -u * 22.5); ctx.lineTo(u * 26, -u * 22.5);
  for (let i = 0; i < 6; i++) { ctx.moveTo(u * (10 + i * 3), -u * 20.5); ctx.lineTo(u * (10 + i * 3), -u * 22.5); }
  ctx.stroke();

  // Räder
  for (const wx of [u * 8, u * 31]) {
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(wx, -u * 4, u * 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath(); ctx.arc(wx, -u * 4, u * 1.8, 0, Math.PI * 2); ctx.fill();
    const a = scroll / (u * 4.2);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = u * 0.6;
    ctx.beginPath();
    ctx.moveTo(wx - Math.cos(a) * u * 1.8, -u * 4 - Math.sin(a) * u * 1.8);
    ctx.lineTo(wx + Math.cos(a) * u * 1.8, -u * 4 + Math.sin(a) * u * 1.8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFirefighter() {
  const u = SW * 0.01;
  const n = nozzle();
  const fx = ox + SW * 0.1, feet = GY - u * 16;      // steht hinten auf dem Wagen
  const aim = spraying && state === 'spray'
    ? Math.atan2(target.y - n.y, target.x - n.x) : -0.5;

  // Beine, Jacke mit Leuchtstreifen
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(fx - u * 2.6, feet - u * 7, u * 2.2, u * 7);
  ctx.fillRect(fx + u * 0.4, feet - u * 7, u * 2.2, u * 7);
  ctx.fillStyle = '#1e3a5f';
  ctx.beginPath();
  ctx.roundRect(fx - u * 3.2, feet - u * 15.5, u * 6.4, u * 9.5, u);
  ctx.fill();
  ctx.fillStyle = '#fde047';
  ctx.fillRect(fx - u * 3.2, feet - u * 9.5, u * 6.4, u * 1.2);
  // Kopf und Helm
  ctx.fillStyle = '#f5d0a9';
  ctx.beginPath(); ctx.arc(fx + u * 0.3, feet - u * 18, u * 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(fx + u * 0.3, feet - u * 18.8, u * 2.9, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(fx - u * 3.4, feet - u * 19.2, u * 7.6, u * 0.9);

  // Schlauch vom Wagen zum Strahlrohr, Arm und Strahlrohr
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = u * 1.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fx + u * 12, GY - u * 16);
  ctx.quadraticCurveTo(fx + u * 6, GY - u * 8, n.x - Math.cos(aim) * u * 4, n.y - Math.sin(aim) * u * 4);
  ctx.stroke();
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = u * 2;
  ctx.beginPath();
  ctx.moveTo(fx + u * 1.5, feet - u * 13.5);
  ctx.lineTo(n.x - Math.cos(aim) * u * 3, n.y - Math.sin(aim) * u * 3);
  ctx.stroke();
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = u * 1.6;
  ctx.beginPath();
  ctx.moveTo(n.x - Math.cos(aim) * u * 4, n.y - Math.sin(aim) * u * 4);
  ctx.lineTo(n.x, n.y);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function drawWater() {
  ctx.fillStyle = '#7dd3fc';
  for (const d of drops) {
    const s = d.t / d.T;
    const arc = SW * 0.9 * d.T * d.T;                 // Durchhang des Strahls
    const x = d.x0 + (d.tx - d.x0) * s;
    const y = d.y0 + (d.ty - d.y0) * s - arc * 4 * s * (1 - s);
    ctx.beginPath();
    ctx.arc(x, y, SW * 0.009, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of puffs) {
    const k = p.t / 0.6;
    ctx.fillStyle = p.steam ? `rgba(255,255,255,${0.5 * (1 - k)})` : `rgba(125,211,252,${0.6 * (1 - k)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y - (p.steam ? k * SW * 0.08 : 0), SW * (0.012 + 0.03 * k), 0, Math.PI * 2);
    ctx.fill();
  }
}

function text(str, y, size, color = '#fff') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size / 5;
  ctx.strokeStyle = 'rgba(17,24,39,0.85)';
  ctx.strokeText(str, W / 2, y);
  ctx.fillStyle = color;
  ctx.fillText(str, W / 2, y);
}

function seconds(t) {
  return t.toFixed(1).replace('.', ',') + ' s';
}

function drawHud() {
  const big = SW * 0.12, small = SW * 0.052;
  if (state === 'start') {
    text('Feuerwehr', H * 0.14, big, '#fde047');
    text('Halte den Finger auf ein Feuer,', H * 0.14 + big * 0.8, small);
    text('um es zu löschen', H * 0.14 + big * 0.8 + small * 1.4, small);
    text('Tippen zum Starten', H * 0.14 + big * 0.8 + small * 3.2, small);
  } else if (state === 'done') {
    text('Alles gelöscht!', H * 0.14, big * 0.85, '#86efac');
    text('Zeit ' + seconds(elapsed) + '  ·  Bestzeit ' + seconds(best), H * 0.14 + big * 0.8, small);
    text('Tippen für neuen Einsatz', H * 0.14 + big * 0.8 + small * 1.6, small);
  } else {
    text(seconds(elapsed), small * 2.2, small * 1.3);
    text('Haus ' + houseNo + ' von ' + HOUSES, small * 3.8, small * 0.85);
  }
}

function draw() {
  drawBackground();
  if (state === 'drive') {
    const p = driveT / DRIVE_TIME;
    const e = p * p * (3 - 2 * p);
    drawHouse(oldHouse, -e * (SW + W) * 0.9);
    drawHouse(house, (1 - e) * (SW + W) * 0.9);
  } else if (house) {
    drawHouse(house, 0);
  }
  drawTruck();
  drawFirefighter();
  drawWater();
  drawHud();
}

// ---------- Eingabe ----------

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  if (state === 'start' || state === 'done') { tap(); return; }
  spraying = true;
  target = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', e => {
  if (spraying) target = { x: e.clientX, y: e.clientY };
});
const stop = () => { spraying = false; };
canvas.addEventListener('pointerup', stop);
canvas.addEventListener('pointercancel', stop);

// ---------- Schleife ----------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resize);
resize();
house = makeHouse(2);
requestAnimationFrame(frame);
