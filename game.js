'use strict';

// Ein Ball prallt vom Strich unten ab und wird an den Seiten und oben reflektiert.
// Der Strich wird mit dem Finger nach links und rechts geschoben.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const SPEED_UP = 1.04;     // Beschleunigung pro Treffer mit dem Strich
const MAX_ANGLE = 1.05;    // größter Abprallwinkel zur Senkrechten (Bogenmaß)

let W = 0, H = 0;
let paddle = { x: 0, y: 0, w: 0, h: 0 };
let ball = { x: 0, y: 0, vx: 0, vy: 0, r: 0 };
let state = 'start';       // 'start' | 'play' | 'over'
let hits = 0, speed = 0, overAt = 0;
let best = Number(localStorage.getItem('mygame-best-hits') || 0);
const keys = { left: false, right: false };

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const rel = W ? paddle.x / W : 0.5;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paddle.w = Math.max(70, Math.min(W * 0.24, 160));
  paddle.h = 10;
  paddle.y = H - Math.max(70, H * 0.12);
  paddle.x = rel * W;
  ball.r = Math.max(7, Math.min(W, H) * 0.022);
  clampPaddle();
  if (state !== 'play') restBall();
}

function clampPaddle() {
  paddle.x = Math.max(paddle.w / 2, Math.min(W - paddle.w / 2, paddle.x));
}

function restBall() {
  ball.x = paddle.x;
  ball.y = paddle.y - ball.r;
  ball.vx = ball.vy = 0;
}

function launch() {
  hits = 0;
  speed = H * 0.75;
  restBall();
  const angle = (Math.random() - 0.5) * 0.9;
  ball.vx = Math.sin(angle) * speed;
  ball.vy = -Math.cos(angle) * speed;
  state = 'play';
}

function tap() {
  if (state === 'start' || (state === 'over' && performance.now() - overAt > 400)) launch();
}

function step(dt) {
  const prevY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Seitenwände und Decke
  if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
  if (ball.x > W - ball.r) { ball.x = W - ball.r; ball.vx = -Math.abs(ball.vx); }
  if (ball.y < ball.r) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); }

  // Strich: nur von oben kommend, Abprallwinkel je nach Trefferstelle
  const top = paddle.y;
  if (ball.vy > 0 && prevY + ball.r <= top && ball.y + ball.r >= top &&
      Math.abs(ball.x - paddle.x) <= paddle.w / 2 + ball.r * 0.6) {
    const rel = Math.max(-1, Math.min(1, (ball.x - paddle.x) / (paddle.w / 2)));
    speed = Math.min(H * 1.5, speed * SPEED_UP);
    ball.vx = Math.sin(rel * MAX_ANGLE) * speed;
    ball.vy = -Math.cos(rel * MAX_ANGLE) * speed;
    ball.y = top - ball.r;
    hits++;
  }

  if (ball.y - ball.r > H) {
    state = 'over';
    overAt = performance.now();
    best = Math.max(best, hits);
    localStorage.setItem('mygame-best-hits', String(best));
  }
}

function update(dt) {
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (dir) { paddle.x += dir * W * 1.1 * dt; clampPaddle(); }

  if (state === 'play') {
    const n = 4;                       // Teilschritte, damit der Ball nichts durchtunnelt
    for (let i = 0; i < n && state === 'play'; i++) step(dt / n);
  } else {
    restBall();
  }
}

// ---------- Zeichnen ----------

function text(str, y, size, color = '#fff') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(str, W / 2, y);
}

function draw() {
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, W, H);

  // Wände links, rechts und oben
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(2, H);
  ctx.lineTo(2, 2);
  ctx.lineTo(W - 2, 2);
  ctx.lineTo(W - 2, H);
  ctx.stroke();

  const big = Math.min(W * 0.11, 64);
  const small = Math.min(W * 0.05, 26);

  if (state === 'play') {
    text(String(hits), H * 0.3, big * 2.2, 'rgba(255,255,255,0.1)');
  } else if (state === 'start') {
    text('Hallo Bruno', H * 0.3, big, '#fde047');
    text('Strich mit dem Finger schieben', H * 0.3 + big, small);
    text('Tippen zum Starten', H * 0.3 + big + small * 1.6, small);
  } else {
    text('Daneben!', H * 0.3, big, '#fca5a5');
    text(`${hits} Treffer  ·  Rekord ${best}`, H * 0.3 + big, small);
    text('Tippen für neuen Versuch', H * 0.3 + big + small * 1.6, small);
  }

  ctx.fillStyle = '#f9fafb';
  ctx.beginPath();
  ctx.roundRect(paddle.x - paddle.w / 2, paddle.y, paddle.w, paddle.h, paddle.h / 2);
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fill();
}

// ---------- Eingabe ----------

let lastX = null, moved = 0;

canvas.addEventListener('pointerdown', e => {
  lastX = e.clientX;
  moved = 0;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (lastX === null) return;
  const dx = e.clientX - lastX;
  lastX = e.clientX;
  moved += Math.abs(dx);
  paddle.x += dx;
  clampPaddle();
});
canvas.addEventListener('pointerup', () => {
  if (lastX !== null && moved < 10) tap();
  lastX = null;
});
canvas.addEventListener('pointercancel', () => { lastX = null; });

function key(e, down) {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = down;
  else if (e.key === 'ArrowRight' || e.key === 'd') keys.right = down;
  else if (down && (e.key === ' ' || e.key === 'Enter')) tap();
}
window.addEventListener('keydown', e => key(e, true));
window.addEventListener('keyup', e => key(e, false));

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
requestAnimationFrame(frame);
