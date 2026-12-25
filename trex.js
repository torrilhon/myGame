'use strict';

// T-Rex-Lauf von der Seite: über Pflanzen springen (Finger halten = Fallschirm bremst den Fall),
// vor Urvögeln ducken, Rampen schleudern den T-Rex hoch und verlängern den Flug.
//
// Alle Maße in Welt-Einheiten (1 Einheit = U Pixel), Höhe h nach oben positiv.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const GRAVITY = 38;
const JUMP_V = 15;             // normaler Sprung
const RAMP_V = 19;             // Abschuss am Rampenende
const CHUTE_FALL = 3.5;        // Sinkgeschwindigkeit mit offenem Fallschirm
const DIVE = 45;               // zusätzliche Fallbeschleunigung beim Ducken in der Luft
const SPEED_START = 7, SPEED_MAX = 11, SPEED_GAIN = 0.1;
const DINO_X = 2.2;            // linke Kante des T-Rex auf dem Bildschirm
const FOOT = 0.75;             // Fußpunkt relativ zur linken Kante
const RAMP_L = 3, RAMP_H = 1.2;

let W = 0, H = 0, U = 1, GY = 0, viewW = 0;
let state = 'start';           // 'start' | 'play' | 'over'
let h, vy, grounded, onRamp, jumpBuffer, chute;
let speed, distance, nextSpawn, things, time = 0, overAt = 0, runPhase = 0;
let best = Number(localStorage.getItem('mygame-trex-best') || 0);
const input = { jump: false, duck: false };

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  GY = H - Math.max(H * 0.25, 150);          // Bodenlinie; darunter liegen die Tasten
  U = Math.min(W / 12, GY / 10);
  viewW = W / U;
}

function reset() {
  h = 0; vy = 0; grounded = true; onRamp = false; jumpBuffer = 0; chute = false;
  speed = SPEED_START;
  distance = 0;
  nextSpawn = 6;
  things = [];
}

// ---------- Hindernisse ----------

const PLANTS = [
  { kind: 'cactus', w: 0.7, h: 1.3 },
  { kind: 'cactus', w: 0.9, h: 1.6 },
  { kind: 'fern', w: 1.3, h: 0.8 },
  { kind: 'cactus2', w: 1.7, h: 1.3 },
];

function spawn() {
  const x = viewW + 1;
  const r = Math.random();
  if (r < 0.17 && distance > 40) {
    // Rampe mit langem Pflanzenfeld dahinter: nur mit Rampe und Fallschirm zu schaffen
    things.push({ kind: 'ramp', x, y: 0, w: RAMP_L, h: RAMP_H });
    const field = speed * 1.6;
    for (let fx = 0.6; fx < field; fx += 1.1) {
      const tall = Math.random() < 0.35;
      things.push({ kind: tall ? 'cactus' : 'fern', x: x + RAMP_L + fx, y: 0,
                    w: tall ? 0.7 : 1.05, h: tall ? 1.2 : 0.75 });
    }
    return RAMP_L + field + speed * 1.5;
  }
  if (r < 0.4 && distance > 20) {
    things.push({ kind: 'bird', x, y: 1.35, w: 1.3, h: 0.6 });           // tief: ducken
    return 1.3;
  }
  if (r < 0.48 && distance > 80) {
    things.push({ kind: 'bird', x, y: 3.6 + Math.random() * 1.2, w: 1.3, h: 0.6 });   // hoch: nicht gleiten
    return 1.3;
  }
  const p = PLANTS[Math.floor(Math.random() * PLANTS.length)];
  things.push({ kind: p.kind, x, y: 0, w: p.w, h: p.h });
  return p.w;
}

function groundAt(x) {
  for (const t of things) {
    if (t.kind === 'ramp' && x >= t.x && x <= t.x + t.w) return (x - t.x) / t.w * t.h;
  }
  return 0;
}

// ---------- Ablauf ----------

function start() {
  reset();
  state = 'play';
}

function pressJump() {
  if (state !== 'play') {
    if (state === 'start' || performance.now() - overAt > 500) start();
    return;
  }
  jumpBuffer = 0.12;
}

function update(dt) {
  time += dt;
  if (state !== 'play') return;

  speed = Math.min(SPEED_MAX, speed + SPEED_GAIN * dt);
  const dx = speed * dt;
  distance += dx;
  runPhase += dx * 1.6;

  for (const t of things) t.x -= dx + (t.kind === 'bird' ? 2 * dt : 0);
  things = things.filter(t => t.x + t.w > -2);

  nextSpawn -= dx;
  if (nextSpawn <= 0) nextSpawn = spawn() + speed * (1.1 + Math.random() * 0.9);

  // T-Rex
  const foot = DINO_X + FOOT;
  const ground = groundAt(foot);
  jumpBuffer -= dt;
  chute = false;

  if (grounded) {
    if (onRamp && ground === 0) {            // Rampenende: Abschuss
      grounded = false;
      vy = RAMP_V;
    } else {
      h = ground;
      // Auf der Rampe zählt auch ein Sprung als voller Abschuss
      if (jumpBuffer > 0) { grounded = false; vy = ground > 0 ? RAMP_V : JUMP_V; jumpBuffer = 0; }
    }
    onRamp = ground > 0;
  }
  if (!grounded) {
    vy -= GRAVITY * dt;
    if (input.duck) vy -= DIVE * dt;
    else if (input.jump && vy < 0) { vy = Math.max(vy, -CHUTE_FALL); chute = true; }
    h += vy * dt;
    if (vy <= 0 && h <= ground) {
      h = ground; vy = 0; grounded = true; chute = false; onRamp = ground > 0;
    }
  }

  // Zusammenstoß
  const ducked = grounded && input.duck;
  const a = { x0: DINO_X + 0.4, x1: DINO_X + 1.8, y0: h + 0.1, y1: h + (ducked ? 1.0 : 1.85) };
  for (const t of things) {
    if (t.kind === 'ramp') continue;
    const mx = t.w * 0.15, top = t.y + t.h * 0.9;
    if (a.x1 > t.x + mx && a.x0 < t.x + t.w - mx && a.y1 > t.y + 0.05 && a.y0 < top) {
      state = 'over';
      overAt = performance.now();
      best = Math.max(best, Math.floor(distance));
      localStorage.setItem('mygame-trex-best', String(best));
    }
  }
}

// ---------- Zeichnen ----------

// Zeichnet in Welt-Einheiten: Ursprung bei (x, Höhe y), y-Achse nach oben.
function inWorld(x, y, fn) {
  ctx.save();
  ctx.translate(x * U, GY - y * U);
  ctx.scale(U, -U);
  fn();
  ctx.restore();
}

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, GY);
  sky.addColorStop(0, '#7dd3fc');
  sky.addColorStop(1, '#fef3c7');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, GY);

  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(W * 0.8, GY * 0.22, U * 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Ferne Berge und ein Vulkan, ziehen langsam vorbei
  const span = U * 9;
  const off = (distance * U * 0.15) % (span * 2);
  for (let x = -off - span; x < W + span; x += span) {
    const volcano = Math.round((x + off) / span) % 2 === 0;
    ctx.fillStyle = volcano ? '#a8a29e' : '#c4b5a0';
    ctx.beginPath();
    ctx.moveTo(x, GY);
    if (volcano) {
      ctx.lineTo(x + span * 0.38, GY - U * 3.2);
      ctx.lineTo(x + span * 0.52, GY - U * 3.2);
    } else {
      ctx.lineTo(x + span * 0.5, GY - U * 2.2);
    }
    ctx.lineTo(x + span * 0.95, GY);
    ctx.fill();
  }

  ctx.fillStyle = '#e7c98f';
  ctx.fillRect(0, GY, W, H - GY);
  ctx.fillStyle = '#b08d57';
  ctx.fillRect(0, GY, W, 3);
  const gap = U * 2.3;
  for (let x = -((distance * U) % gap); x < W; x += gap) {
    ctx.fillRect(x, GY + U * 0.5, U * 0.5, 3);
    ctx.fillRect(x + gap * 0.5, GY + U * 1.1, U * 0.3, 3);
  }
}

function drawCactus(w, hgt) {
  ctx.fillStyle = '#15803d';
  ctx.beginPath();
  ctx.roundRect(w * 0.32, 0, w * 0.36, hgt, w * 0.18);
  ctx.roundRect(0, hgt * 0.4, w * 0.22, hgt * 0.35, w * 0.11);
  ctx.roundRect(0, hgt * 0.4, w * 0.4, hgt * 0.14, w * 0.07);
  ctx.roundRect(w * 0.78, hgt * 0.55, w * 0.22, hgt * 0.3, w * 0.11);
  ctx.roundRect(w * 0.6, hgt * 0.55, w * 0.4, hgt * 0.14, w * 0.07);
  ctx.fill();
}

function drawFern(w, hgt) {
  ctx.fillStyle = '#4d7c0f';
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.translate(w / 2, 0);
    ctx.rotate((i - 2) * 0.5);
    ctx.beginPath();
    ctx.ellipse(0, hgt * 0.5, w * 0.13, hgt * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawBird(t) {
  const flap = Math.sin(time * 13 + t.y * 5) * 0.55;
  // Schwanz mit Federn (zeigt nach rechts, der Vogel fliegt nach links)
  ctx.fillStyle = '#b45309';
  ctx.beginPath();
  ctx.moveTo(0.85, 0.3); ctx.lineTo(1.45, 0.5); ctx.lineTo(1.35, 0.3); ctx.lineTo(1.45, 0.1);
  ctx.fill();
  ctx.fillStyle = '#92400e';
  ctx.beginPath(); ctx.ellipse(0.6, 0.3, 0.4, 0.18, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(0.2, 0.42, 0.15, 0, Math.PI * 2); ctx.fill();
  // Schnabel mit Zähnchen
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath(); ctx.moveTo(0.1, 0.5); ctx.lineTo(-0.2, 0.38); ctx.lineTo(0.1, 0.34); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0.17, 0.46, 0.045, 0, Math.PI * 2); ctx.fill();
  // Flügel
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.moveTo(0.35, 0.35); ctx.lineTo(0.9, 0.35); ctx.lineTo(0.8, 0.35 + flap);
  ctx.fill();
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(0.5, 0.35); ctx.lineTo(0.8, 0.35); ctx.lineTo(0.75, 0.35 + flap * 0.6);
  ctx.fill();
}

function drawRamp(t) {
  ctx.fillStyle = '#a16207';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(t.w, 0); ctx.lineTo(t.w, t.h);
  ctx.fill();
  ctx.strokeStyle = '#713f12';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  for (const k of [0.33, 0.66, 1]) { ctx.moveTo(t.w * k, 0); ctx.lineTo(t.w * k, t.h * k); }
  ctx.stroke();
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 0.12;
  ctx.beginPath(); ctx.moveTo(0, 0.02); ctx.lineTo(t.w, t.h); ctx.stroke();
}

function drawThing(t) {
  inWorld(t.x, t.y || 0, () => {
    if (t.kind === 'cactus') drawCactus(t.w, t.h);
    else if (t.kind === 'cactus2') {
      drawCactus(t.w * 0.45, t.h);
      ctx.translate(t.w * 0.5, 0);
      drawCactus(t.w * 0.5, t.h * 0.8);
    }
    else if (t.kind === 'fern') drawFern(t.w, t.h);
    else if (t.kind === 'bird') drawBird(t);
    else if (t.kind === 'ramp') drawRamp(t);
  });
}

function drawDino() {
  const ducked = grounded && input.duck && state === 'play';
  inWorld(DINO_X, h, () => {
    if (chute) {
      ctx.strokeStyle = '#57534e';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      for (const sx of [-0.35, 0.2, 0.75, 1.3, 1.85]) { ctx.moveTo(0.75, 1.5); ctx.lineTo(sx, 3.4); }
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.ellipse(0.75, 3.4, 1.1, 0.9, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = '#fef2f2';
      ctx.beginPath(); ctx.ellipse(0.75, 3.4, 0.4, 0.9, 0, 0, Math.PI); ctx.fill();
    }
    if (ducked) ctx.scale(1.15, 0.55);

    const green = '#16a34a', dark = '#15803d';
    // Beine
    const swing = grounded && state === 'play' ? Math.sin(runPhase) * 0.45 : 0.25;
    ctx.lineCap = 'round';
    for (const [s, col] of [[-swing, dark], [swing, green]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.28;
      ctx.beginPath();
      ctx.moveTo(0.75, 0.85);
      ctx.lineTo(0.75 + s, 0.14);
      ctx.lineTo(0.75 + s + 0.28, 0.14);
      ctx.stroke();
    }
    // Schwanz, Rumpf, Hals
    ctx.fillStyle = green;
    ctx.beginPath(); ctx.moveTo(0.4, 1.4); ctx.lineTo(0.4, 0.8); ctx.lineTo(-0.8, 1.2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.75, 1.1, 0.62, 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = green;
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(1.05, 1.3); ctx.lineTo(1.35, 1.72); ctx.stroke();
    ctx.lineCap = 'butt';
    // Bauch
    ctx.fillStyle = '#bbf7d0';
    ctx.beginPath(); ctx.ellipse(0.85, 0.92, 0.4, 0.22, 0, 0, Math.PI * 2); ctx.fill();
    // Kopf mit Unterkiefer, Zähnen und Auge
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.roundRect(1.3, 1.42, 0.65, 0.2, 0.08); ctx.fill();
    ctx.fillStyle = green;
    ctx.beginPath(); ctx.roundRect(1.15, 1.58, 0.9, 0.47, 0.14); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let tx = 1.5; tx < 1.95; tx += 0.14) {
      ctx.moveTo(tx, 1.6); ctx.lineTo(tx + 0.05, 1.5); ctx.lineTo(tx + 0.1, 1.6);
    }
    ctx.fill();
    ctx.beginPath(); ctx.arc(1.55, 1.88, 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(1.58, 1.88, 0.045, 0, Math.PI * 2); ctx.fill();
    // Ärmchen
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.moveTo(1.2, 1.15); ctx.lineTo(1.45, 1.0); ctx.lineTo(1.52, 1.08); ctx.stroke();
  });
}

function text(str, y, size, color = '#fff') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size / 5;
  ctx.strokeStyle = 'rgba(17,24,39,0.85)';
  ctx.strokeText(str, W / 2, y);
  ctx.fillStyle = color;
  ctx.fillText(str, W / 2, y);
}

function drawButtons() {
  const top = GY + (H - GY) * 0.3, bh = (H - GY) * 0.55, pad = W * 0.04;
  const bw = (W - pad * 3) / 2;
  const buttons = [['Ducken', pad, input.duck], ['Springen', pad * 2 + bw, input.jump]];
  for (const [label, x, on] of buttons) {
    ctx.fillStyle = on ? 'rgba(17,24,39,0.55)' : 'rgba(17,24,39,0.28)';
    ctx.beginPath();
    ctx.roundRect(x, top, bw, bh, 16);
    ctx.fill();
    ctx.font = `bold ${Math.min(bh * 0.3, 24)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + bw / 2, top + bh / 2);
  }
}

function drawHud() {
  const big = Math.min(W * 0.11, 60), small = Math.min(W * 0.045, 24);
  if (state === 'play') {
    text(Math.floor(distance) + ' m', small * 2.4, small * 1.3);
  } else if (state === 'start') {
    text('T-Rex', GY * 0.16, big, '#fde047');
    text('Springen: über Pflanzen hüpfen', GY * 0.16 + big * 0.9, small);
    text('Gedrückt halten: Fallschirm', GY * 0.16 + big * 0.9 + small * 1.5, small);
    text('Ducken: unter Urvögeln durch', GY * 0.16 + big * 0.9 + small * 3, small);
    text('Tippen zum Starten', GY * 0.16 + big * 0.9 + small * 5, small);
  } else {
    text('Autsch!', GY * 0.16, big, '#fca5a5');
    text(Math.floor(distance) + ' m  ·  Rekord ' + best + ' m', GY * 0.16 + big * 0.9, small);
    text('Tippen für neuen Versuch', GY * 0.16 + big * 0.9 + small * 1.6, small);
  }
}

function draw() {
  drawBackground();
  for (const t of things) if (t.kind === 'ramp') drawThing(t);
  for (const t of things) if (t.kind !== 'ramp') drawThing(t);
  drawDino();
  drawButtons();
  drawHud();
}

// ---------- Eingabe ----------

const pointers = new Map();      // pointerId -> 'jump' | 'duck'

function refresh() {
  const held = [...pointers.values()];
  input.jump = held.includes('jump') || keys.jump;
  input.duck = held.includes('duck') || keys.duck;
}

const keys = { jump: false, duck: false };

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  const zone = state === 'play' && e.clientX < W / 2 ? 'duck' : 'jump';
  pointers.set(e.pointerId, zone);
  refresh();
  if (zone === 'jump') pressJump();
});
function release(e) {
  pointers.delete(e.pointerId);
  refresh();
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

window.addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'Enter') {
    keys.jump = true; refresh(); pressJump();
  } else if (e.key === 'ArrowDown' || e.key === 's') {
    keys.duck = true; refresh();
  }
});
window.addEventListener('keyup', e => {
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'Enter') keys.jump = false;
  else if (e.key === 'ArrowDown' || e.key === 's') keys.duck = false;
  refresh();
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
