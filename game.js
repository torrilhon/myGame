'use strict';

// Jetpack-Flug über drei Spuren: Häusern ausweichen.
// Tiefe d: 0 = Position der Figur, SPAWN_D = Horizontnähe. Maßstab s = 1 / (1 + d).

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const SPAWN_D = 14;        // Entfernung, in der Häuser erscheinen
const ROW_GAP = 6;         // Abstand zwischen Häuserreihen
const SPEED_START = 5;     // Tiefeneinheiten pro Sekunde
const SPEED_MAX = 12;
const LANE_SPEED = 9;      // Spurwechsel in Spuren pro Sekunde
const JUMP_TIME = 0.8;     // Dauer eines Sprungs in Sekunden
const JUMP_PEAK = 1.9;     // Sprunghöhe in Spurbreiten
const JUMP_CLEAR = 1.0;    // ab dieser Höhe ist ein niedriges Haus überflogen
const HOUSE_COLORS = ['#e76f51', '#f4a261', '#e9c46a', '#8ab17d', '#6d9dc5', '#c08497'];
const ROOF_COLORS = ['#7f1d1d', '#78350f', '#374151', '#1e3a8a'];

let W = 0, H = 0, horizonY = 0, groundY = 0, laneW = 0;
let state = 'start';       // 'start' | 'play' | 'over'
let lane, laneX, jumpT, jumpY, houses, speed, distance, nextRow, time, overAt;
let best = Number(localStorage.getItem('mygame-best') || 0);

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  horizonY = H * 0.36;
  groundY = H * 0.9;
  laneW = Math.min(W * 0.31, 190);
}

function reset() {
  lane = 0;
  laneX = 0;
  jumpT = -1;
  jumpY = 0;
  houses = [];
  speed = SPEED_START;
  distance = 0;
  nextRow = 0;
  time = 0;
}

function project(x, d) {
  const s = 1 / (1 + d);
  return { x: W / 2 + x * laneW * s, y: horizonY + (groundY - horizonY) * s, s };
}

function spawnRow() {
  const count = Math.random() < 0.45 ? 2 : 1;
  const lanes = [-1, 0, 1].sort(() => Math.random() - 0.5).slice(0, count);
  for (const l of lanes) {
    houses.push({
      lane: l,
      d: SPAWN_D,
      color: HOUSE_COLORS[Math.floor(Math.random() * HOUSE_COLORS.length)],
      roof: ROOF_COLORS[Math.floor(Math.random() * ROOF_COLORS.length)],
      // Niedrige Häuser kann man überspringen, Hochhäuser nicht.
      high: Math.random() < 0.4,
    });
  }
  for (const h of houses) if (h.tall === undefined) h.tall = h.high ? 2.3 + Math.random() * 0.4 : 0.9 + Math.random() * 0.15;
}

function move(dir) {
  if (state !== 'play') return;
  lane = Math.max(-1, Math.min(1, lane + dir));
}

function jump() {
  if (state === 'play' && jumpT < 0) jumpT = 0;
}

function tap() {
  if (state === 'start' || (state === 'over' && performance.now() - overAt > 500)) {
    reset();
    state = 'play';
  }
}

function update(dt) {
  time += dt;
  if (state !== 'play') return;

  speed = Math.min(SPEED_MAX, speed + dt * 0.12);
  distance += speed * dt;

  const diff = lane - laneX;
  const step = LANE_SPEED * dt;
  laneX = Math.abs(diff) <= step ? lane : laneX + Math.sign(diff) * step;

  if (jumpT >= 0) {
    jumpT += dt / JUMP_TIME;
    if (jumpT >= 1) jumpT = -1;
  }
  jumpY = jumpT < 0 ? 0 : JUMP_PEAK * 4 * jumpT * (1 - jumpT);

  nextRow -= speed * dt;
  if (nextRow <= 0) {
    spawnRow();
    nextRow += ROW_GAP;
  }

  for (const h of houses) h.d -= speed * dt;
  houses = houses.filter(h => h.d > -0.75);

  for (const h of houses) {
    if (h.d < 0.15 && h.d > -0.15 && Math.abs(h.lane - laneX) < 0.55 &&
        (h.high || jumpY < JUMP_CLEAR)) {
      state = 'over';
      overAt = performance.now();
      best = Math.max(best, Math.floor(distance));
      localStorage.setItem('mygame-best', String(best));
    }
  }
}

// ---------- Zeichnen ----------

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, '#38bdf8');
  sky.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizonY);

  ctx.fillStyle = '#4d9a4a';
  ctx.fillRect(0, horizonY, W, H - horizonY);

  // Straße (drei Spuren) als Trapez bis zum Fluchtpunkt
  const far = project(1.5, SPAWN_D * 4);
  const near = 1.5 * laneW * ((H - horizonY) / (groundY - horizonY));
  ctx.fillStyle = '#4b5563';
  ctx.beginPath();
  ctx.moveTo(W / 2 - (far.x - W / 2), far.y);
  ctx.lineTo(far.x, far.y);
  ctx.lineTo(W / 2 + near, H);
  ctx.lineTo(W / 2 - near, H);
  ctx.fill();

  // Mitlaufende Spurmarkierungen
  ctx.fillStyle = '#e5e7eb';
  const offset = distance % 2;
  for (let d = SPAWN_D * 2; d > -0.9; d -= 2) {
    const d0 = d - offset + 2, d1 = d0 - 0.8;
    if (d1 <= -0.95) continue;
    for (const x of [-0.5, 0.5]) {
      const a = project(x, d0), b = project(x, Math.max(d1, -0.95));
      const wa = 0.03 * laneW * a.s, wb = 0.03 * laneW * b.s;
      ctx.beginPath();
      ctx.moveTo(a.x - wa, a.y);
      ctx.lineTo(a.x + wa, a.y);
      ctx.lineTo(b.x + wb, b.y);
      ctx.lineTo(b.x - wb, b.y);
      ctx.fill();
    }
  }
}

function drawHouse(h) {
  const p = project(h.lane, h.d);
  const w = laneW * 0.82 * p.s;
  const bodyH = laneW * h.tall * p.s;
  const roofH = w * 0.45;
  const x = p.x - w / 2, y = p.y - bodyH;

  ctx.globalAlpha = Math.min(1, (SPAWN_D - h.d) / 2);
  ctx.fillStyle = h.color;
  ctx.fillRect(x, y, w, bodyH);

  ctx.fillStyle = h.roof;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.08, y);
  ctx.lineTo(p.x, y - roofH);
  ctx.lineTo(x + w * 1.08, y);
  ctx.fill();

  // Fenster und Tür
  ctx.fillStyle = '#fef9c3';
  const win = w * 0.2;
  const rows = Math.max(1, Math.floor(h.tall * 2 - 1));
  for (let r = 0; r < rows; r++) {
    const wy = y + bodyH * 0.1 + r * win * 1.7;
    ctx.fillRect(x + w * 0.16, wy, win, win);
    ctx.fillRect(x + w * 0.64, wy, win, win);
  }
  ctx.fillStyle = '#5b3a1e';
  ctx.fillRect(p.x - w * 0.11, p.y - w * 0.36, w * 0.22, w * 0.36);
  ctx.globalAlpha = 1;
}

function drawPlayer() {
  const u = laneW * 0.2;                       // Grundeinheit der Figur
  const bob = Math.sin(time * 6) * u * 0.12;
  const x = W / 2 + laneX * laneW;
  const y = groundY - u * 3.6 + bob - jumpY * laneW;   // Mitte des Rumpfs
  const tilt = (lane - laneX) * 0.35;

  // Schatten auf der Straße
  const sh = 1 - 0.3 * jumpY / JUMP_PEAK;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, groundY, u * 1.3 * sh, u * 0.35 * sh, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  // Beine
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(-u * 0.75, u * 0.9, u * 0.6, u * 1.5);
  ctx.fillRect(u * 0.15, u * 0.9, u * 0.6, u * 1.5);
  ctx.fillStyle = '#111827';
  ctx.fillRect(-u * 0.8, u * 2.3, u * 0.7, u * 0.35);
  ctx.fillRect(u * 0.1, u * 2.3, u * 0.7, u * 0.35);

  // Arme und Rumpf
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(-u * 1.55, -u * 0.9, u * 0.5, u * 1.6);
  ctx.fillRect(u * 1.05, -u * 0.9, u * 0.5, u * 1.6);
  ctx.fillRect(-u * 1.05, -u * 1.1, u * 2.1, u * 2.1);

  // Flammen
  const flame = u * (1.1 + Math.random() * 0.7) * (jumpT >= 0 && jumpT < 0.5 ? 1.8 : 1);
  for (const fx of [-u * 0.5, u * 0.5]) {
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(fx - u * 0.3, u * 0.75);
    ctx.lineTo(fx + u * 0.3, u * 0.75);
    ctx.lineTo(fx, u * 0.75 + flame);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(fx - u * 0.15, u * 0.75);
    ctx.lineTo(fx + u * 0.15, u * 0.75);
    ctx.lineTo(fx, u * 0.75 + flame * 0.55);
    ctx.fill();
  }

  // Jetpack: zwei Tanks auf dem Rücken
  for (const fx of [-u * 0.5, u * 0.5]) {
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath();
    ctx.roundRect(fx - u * 0.4, -u * 0.95, u * 0.8, u * 1.7, u * 0.3);
    ctx.fill();
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(fx - u * 0.28, u * 0.6, u * 0.56, u * 0.2);
  }

  // Kopf mit Helm
  ctx.fillStyle = '#f5d0a9';
  ctx.fillRect(-u * 0.3, -u * 1.35, u * 0.6, u * 0.35);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(0, -u * 1.85, u * 0.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function text(str, y, size, color = '#fff') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size / 6;
  ctx.strokeStyle = 'rgba(17,24,39,0.85)';
  ctx.strokeText(str, W / 2, y);
  ctx.fillStyle = color;
  ctx.fillText(str, W / 2, y);
}

function drawHud() {
  const big = Math.min(W * 0.11, 64);
  const small = Math.min(W * 0.05, 26);
  if (state === 'play') {
    text(`${Math.floor(distance)} m`, small * 2, small * 1.3);
  } else if (state === 'start') {
    text('Hallo Bruno', H * 0.2, big, '#fde047');
    text('Wische links / rechts', H * 0.2 + big, small);
    text('Wische hoch: Sprung über kleine Häuser', H * 0.2 + big + small * 1.6, small * 0.8);
    text('Tippen zum Starten', H * 0.2 + big + small * 3.2, small);
  } else {
    text('Autsch!', H * 0.2, big, '#fca5a5');
    text(`${Math.floor(distance)} m  ·  Rekord ${best} m`, H * 0.2 + big, small);
    text('Tippen für neuen Versuch', H * 0.2 + big + small * 1.6, small);
  }
}

function draw() {
  drawBackground();
  const sorted = [...houses].sort((a, b) => b.d - a.d);
  for (const h of sorted) if (h.d >= 0) drawHouse(h);
  drawPlayer();
  for (const h of sorted) if (h.d < 0) drawHouse(h);
  drawHud();
}

// ---------- Eingabe ----------

let touchX = null, touchY = 0, swiped = false;

canvas.addEventListener('pointerdown', e => {
  touchX = e.clientX;
  touchY = e.clientY;
  swiped = false;
});
canvas.addEventListener('pointermove', e => {
  if (touchX === null || swiped) return;
  const dx = e.clientX - touchX;
  const dy = e.clientY - touchY;
  if (Math.abs(dx) > 28 && Math.abs(dx) >= Math.abs(dy)) {
    move(Math.sign(dx));
    swiped = true;
  } else if (dy < -28) {
    jump();
    swiped = true;
  }
});
function pointerEnd() {
  if (touchX !== null && !swiped) tap();
  touchX = null;
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', () => { touchX = null; });

window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') move(-1);
  else if (e.key === 'ArrowRight' || e.key === 'd') move(1);
  else if (e.key === 'ArrowUp' || e.key === 'w') jump();
  else if (e.key === ' ' || e.key === 'Enter') { if (state === 'play') jump(); else tap(); }
});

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
reset();
requestAnimationFrame(frame);
