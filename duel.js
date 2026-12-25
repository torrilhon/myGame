'use strict';

// Ball-Duell für zwei Handys. Die Geräte verbinden sich direkt (WebRTC über PeerJS).
// Das eröffnende Gerät ("host") rechnet das Spiel und schickt den Zustand, der Gast
// schickt nur die Position seines Strichs. Jeder sieht den eigenen Strich unten;
// beim Gast wird das Feld dafür um 180° gedreht gezeichnet.
//
// Spielfeld in logischen Einheiten: Breite 1, Höhe FIELD_H. Host-Strich unten, Gast oben.

const FIELD_H = 1.7;
const PADDLE_W = 0.24;
const PADDLE_H = 0.018;
const PADDLE_INSET = 0.13;                 // Abstand der Striche vom Feldrand
const BALL_R = 0.022;
const SPEED_START = 1.0;                   // Einheiten pro Sekunde
const SPEED_MAX = 2.4;
const SPEED_UP = 1.05;
const MAX_ANGLE = 1.05;
const WIN_SCORE = 5;
const ID_PREFIX = 'mygame-duel-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TIMEOUT_MS = 5000;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);

let W = 0, H = 0, scale = 1, offX = 0, offY = 0;
let role = null;                           // 'host' | 'guest'
let peer = null, conn = null, lastMsg = 0;

// Spielzustand (beim Gast eine Kopie dessen, was der Host schickt)
const g = {
  st: 'lobby',                             // 'lobby' | 'wait' | 'play' | 'end' | 'gone'
  bx: 0.5, by: FIELD_H / 2, vx: 0, vy: 0,
  pH: 0.5, pG: 0.5,                        // Strich-Mitten von Host und Gast
  sH: 0, sG: 0,
  timer: 0, serve: 1, speed: SPEED_START,
};
let myX = 0.5;                             // eigener Strich, logische Koordinate

// ---------- Verbindung ----------

function status(msg) { $('status').textContent = msg; }

function peerOptions() {
  return window.DUEL_PEER_OPTIONS || {};
}

function randomCode() {
  let c = '';
  for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return c;
}

function fail(msg) {
  g.st = 'gone';
  if (peer) { peer.destroy(); peer = null; }
  conn = null;
  $('lobby').hidden = false;
  $('choose').hidden = true;
  $('hostInfo').hidden = true;
  $('againBtn').hidden = false;
  status(msg);
}

function host() {
  role = 'host';
  $('choose').hidden = true;
  status('Verbinde …');
  const code = randomCode();
  peer = new Peer(ID_PREFIX + code, peerOptions());
  peer.on('open', () => {
    const url = new URL('duel.html?join=' + code, location.href).href;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('qr').innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2 });
    $('code').textContent = code;
    $('hostInfo').hidden = false;
    status('Warte auf Mitspieler …');
  });
  peer.on('connection', c => {
    if (conn) { c.close(); return; }       // nur ein Gast
    attach(c);
  });
  peer.on('error', err => {
    if (err.type === 'unavailable-id') { peer.destroy(); host(); return; }
    if (g.st === 'lobby') fail('Verbindung fehlgeschlagen. Bitte noch einmal versuchen.');
  });
}

function join(code) {
  code = code.trim().toUpperCase();
  if (code.length !== 4) { status('Der Code hat vier Zeichen.'); return; }
  role = 'guest';
  $('choose').hidden = true;
  status('Verbinde mit ' + code + ' …');
  peer = new Peer(peerOptions());
  peer.on('open', () => attach(peer.connect(ID_PREFIX + code, { serialization: 'json' })));
  peer.on('error', err => {
    if (g.st !== 'lobby') return;
    fail(err.type === 'peer-unavailable'
      ? 'Kein Spiel mit dem Code ' + code + ' gefunden.'
      : 'Verbindung fehlgeschlagen. Bitte noch einmal versuchen.');
  });
}

function attach(c) {
  conn = c;
  c.on('open', () => {
    lastMsg = performance.now();
    $('lobby').hidden = true;
    myX = 0.5;
    if (role === 'host') newMatch();
    else g.st = 'wait';
  });
  c.on('data', onData);
  c.on('close', () => { if (g.st !== 'gone') fail('Der Mitspieler hat das Spiel verlassen.'); });
  c.on('error', () => { if (g.st !== 'gone') fail('Verbindung getrennt.'); });
}

function onData(m) {
  if (!m || typeof m !== 'object') return;
  lastMsg = performance.now();
  if (role === 'host') {
    if (m.t === 'p' && typeof m.x === 'number') g.pG = clampX(m.x);
    else if (m.t === 'tap') tap();
  } else if (m.t === 's') {
    g.st = m.st; g.bx = m.b[0]; g.by = m.b[1]; g.pH = m.p;
    g.sH = m.sc[0]; g.sG = m.sc[1]; g.timer = m.tm;
  }
}

function send(m) {
  if (conn && conn.open) conn.send(m);
}

// ---------- Spiellogik (nur Host) ----------

function clampX(x) {
  return Math.max(PADDLE_W / 2, Math.min(1 - PADDLE_W / 2, x));
}

function newMatch() {
  g.sH = g.sG = 0;
  g.serve = Math.random() < 0.5 ? 1 : -1;
  newRound(2);
}

function newRound(delay) {
  g.st = 'wait';
  g.timer = delay;
  g.bx = 0.5; g.by = FIELD_H / 2; g.vx = g.vy = 0;
  g.speed = SPEED_START;
}

function launch() {
  const a = (Math.random() - 0.5) * 0.9;
  g.vx = Math.sin(a) * g.speed;
  g.vy = Math.cos(a) * g.speed * g.serve;   // serve 1 = nach unten zum Host
  g.st = 'play';
}

function bounce(paddleX, dir) {
  const rel = Math.max(-1, Math.min(1, (g.bx - paddleX) / (PADDLE_W / 2)));
  g.speed = Math.min(SPEED_MAX, g.speed * SPEED_UP);
  g.vx = Math.sin(rel * MAX_ANGLE) * g.speed;
  g.vy = Math.cos(rel * MAX_ANGLE) * g.speed * dir;
}

function point(hostScored) {
  if (hostScored) g.sH++; else g.sG++;
  g.serve = hostScored ? -1 : 1;           // Aufschlag zu dem, der den Punkt abgegeben hat
  if (g.sH >= WIN_SCORE || g.sG >= WIN_SCORE) {
    g.st = 'end';
    g.timer = 1;                           // kurze Sperre, bevor Tippen die Revanche startet
    g.bx = 0.5; g.by = FIELD_H / 2;
  } else {
    newRound(1.2);
  }
}

function step(dt) {
  const prev = g.by;
  g.bx += g.vx * dt;
  g.by += g.vy * dt;

  if (g.bx < BALL_R) { g.bx = BALL_R; g.vx = Math.abs(g.vx); }
  if (g.bx > 1 - BALL_R) { g.bx = 1 - BALL_R; g.vx = -Math.abs(g.vx); }

  const reach = PADDLE_W / 2 + BALL_R * 0.6;
  const yH = FIELD_H - PADDLE_INSET - BALL_R;      // Ballmitte beim Berühren des Host-Strichs
  const yG = PADDLE_INSET + BALL_R;
  if (g.vy > 0 && prev <= yH && g.by >= yH && Math.abs(g.bx - g.pH) <= reach) {
    g.by = yH;
    bounce(g.pH, -1);
  } else if (g.vy < 0 && prev >= yG && g.by <= yG && Math.abs(g.bx - g.pG) <= reach) {
    g.by = yG;
    bounce(g.pG, 1);
  }

  if (g.by - BALL_R > FIELD_H) point(false);
  else if (g.by + BALL_R < 0) point(true);
}

function tap() {
  if (role === 'guest') { send({ t: 'tap' }); return; }
  if (g.st === 'end' && g.timer <= 0) newMatch();
}

function update(dt, now) {
  if (g.st === 'lobby' || g.st === 'gone') return;

  if (now - lastMsg > TIMEOUT_MS) { fail('Verbindung getrennt.'); return; }

  if (role === 'guest') {
    send({ t: 'p', x: myX });
    return;
  }

  g.pH = myX;
  if (g.st === 'wait') {
    g.timer -= dt;
    if (g.timer <= 0) launch();
  } else if (g.st === 'play') {
    for (let i = 0; i < 4 && g.st === 'play'; i++) step(dt / 4);
  } else if (g.st === 'end') {
    g.timer -= dt;
  }
  send({ t: 's', st: g.st, b: [g.bx, g.by], p: g.pH, sc: [g.sH, g.sG], tm: g.timer });
}

// ---------- Zeichnen ----------

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  scale = Math.min(W, H / FIELD_H);
  offX = (W - scale) / 2;
  offY = (H - scale * FIELD_H) / 2;
}

// Logische Koordinaten -> Bildschirm; der Gast sieht das Feld um 180° gedreht.
function sx(x) { return offX + (role === 'guest' ? 1 - x : x) * scale; }
function sy(y) { return offY + (role === 'guest' ? FIELD_H - y : y) * scale; }

function text(str, y, size, color) {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, W / 2, y);
}

function drawPaddle(x, y, color) {
  const w = PADDLE_W * scale, h = PADDLE_H * scale;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(sx(x) - w / 2, sy(y) - h / 2, w, h, h / 2);
  ctx.fill();
}

function draw() {
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, W, H);
  if (g.st === 'lobby' || g.st === 'gone') return;

  const fw = scale, fh = scale * FIELD_H;
  ctx.fillStyle = '#111827';
  ctx.fillRect(offX, offY, fw, fh);

  // Seitenwände und Mittellinie
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(offX + 2, offY); ctx.lineTo(offX + 2, offY + fh);
  ctx.moveTo(offX + fw - 2, offY); ctx.lineTo(offX + fw - 2, offY + fh);
  ctx.stroke();
  ctx.setLineDash([10, 10]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(offX, offY + fh / 2); ctx.lineTo(offX + fw, offY + fh / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Punktestand: Gegner oben, ich unten
  const mine = role === 'host' ? g.sH : g.sG;
  const theirs = role === 'host' ? g.sG : g.sH;
  const big = scale * 0.22;
  text(String(theirs), offY + fh * 0.28, big, 'rgba(255,255,255,0.12)');
  text(String(mine), offY + fh * 0.72, big, 'rgba(255,255,255,0.12)');

  // Striche: eigener weiß (sofort aus der eigenen Eingabe), gegnerischer rot
  const halfInset = PADDLE_INSET - PADDLE_H / 2;
  const oppX = role === 'host' ? g.pG : g.pH;
  const myY = role === 'host' ? FIELD_H - halfInset : halfInset;
  drawPaddle(myX, myY, '#f9fafb');
  drawPaddle(oppX, FIELD_H - myY, '#f87171');

  if (g.st !== 'end') {
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(sx(g.bx), sy(g.by), BALL_R * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  const small = scale * 0.055;
  if (g.st === 'wait' && mine + theirs === 0) {
    text('Los geht\'s!', offY + fh * 0.44, small * 1.6, '#fde047');
    text('Wer zuerst ' + WIN_SCORE + ' Punkte hat, gewinnt', offY + fh * 0.56, small, '#f9fafb');
  } else if (g.st === 'end') {
    const won = mine > theirs;
    text(won ? 'Gewonnen!' : 'Verloren!', offY + fh * 0.44, small * 2, won ? '#86efac' : '#fca5a5');
    text('Tippen für Revanche', offY + fh * 0.56, small, '#f9fafb');
  }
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
  myX = clampX(myX + (role === 'guest' ? -dx : dx) / scale);
});
canvas.addEventListener('pointerup', () => {
  if (lastX !== null && moved < 10) tap();
  lastX = null;
});
canvas.addEventListener('pointercancel', () => { lastX = null; });

$('hostBtn').addEventListener('click', host);
$('joinForm').addEventListener('submit', e => {
  e.preventDefault();
  join($('codeInput').value);
});
$('againBtn').addEventListener('click', () => { location.href = 'duel.html'; });

// ---------- Schleife ----------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt, now);
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);

const joinCode = new URLSearchParams(location.search).get('join');
if (joinCode) join(joinCode);
