const $ = s => document.querySelector(s);
const SIZES = {
  '5x6':   { w: 5,  h: 6,  coins: 10, rounds: 3 },
  '8x8':   { w: 8,  h: 8,  coins: 25, rounds: 1 },
  '10x10': { w: 10, h: 10, coins: 50, rounds: 1 },
  '12x12': { w: 12, h: 12, coins: 75, rounds: 1 },
  '15x15': { w: 15, h: 15, coins: 100, rounds: 1 },
};
const TIERS = [
  { max: 0, name: 'Flawless!', mult: 1 },
  { max: 2, name: 'Tidy!', mult: 0.5 },
  { max: 5, name: 'Not bad~', mult: 0.25 },
  { max: Infinity, name: 'Solved!', mult: 0 },
];
const SAY = {
  start: ['Let’s puzzle! ♡', 'You got this~', 'Ooh, a fresh one!', 'Pick a row, any row ✿'],
  line:  ['Yay! ✧', 'Ooh, nice line!', 'Sparkly~!', 'Kyaa~ ♡', 'So smart!', 'Wheee!'],
  undo:  ['Oopsie~', 'No worries!', 'Rewind ⌛', 'Happens to everyone ♡'],
  clear: ['Fresh start! ✿', 'Squeaky clean~', 'Blank slate!'],
  win:   ['You did it!!', 'Puzzle master ♡', 'Amazing!!'],
  round: ['One down! ✿', 'Next one~!', 'Keep going ♡', 'On a roll!'],
  poke:  ['Hehe, that tickles!', 'Mochi mochi~', 'I believe in you!', '♡ ♡ ♡'],
};
const pick = a => a[Math.floor(Math.random() * a.length)];

function load(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

let coins = load('nonodle.coins', 0);
let shownCoins = coins;
let muted = load('nonodle.muted', false);
let sizePref = 'random';
let mode = 'fill';
let S = null;
let cells = [], rowEls = [], colEls = [];
let stroke = null;

/* ---------- puzzle generation ---------- */

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function clueOf(line) {
  const out = []; let run = 0;
  for (const v of line) { if (v === 1) run++; else if (run) { out.push(run); run = 0; } }
  if (run) out.push(run);
  return out;
}
const sameClue = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const rowOf = (g, w, y) => Array.from(g.slice(y * w, y * w + w));
const colOf = (g, w, h, x) => Array.from({ length: h }, (_, y) => g[y * w + x]);

// Returns the cells forced by every arrangement of the clue that fits the known cells.
function solveLine(clue, line) {
  const n = line.length, canFill = Array(n).fill(false), canEmpty = Array(n).fill(false);
  const pos = []; let any = false;
  const restLen = clue.map((_, k) => clue.slice(k + 1).reduce((s, v) => s + v + 1, 0));
  (function place(k, start) {
    if (k === clue.length) {
      for (let j = start; j < n; j++) if (line[j] === 1) return;
      any = true;
      const row = Array(n).fill(0);
      for (let b = 0; b < clue.length; b++) for (let j = pos[b]; j < pos[b] + clue[b]; j++) row[j] = 1;
      row.forEach((v, j) => v ? canFill[j] = true : canEmpty[j] = true);
      return;
    }
    const len = clue[k];
    for (let s = start; s + len + restLen[k] <= n; s++) {
      if (s > start && line[s - 1] === 1) break;
      let ok = true;
      for (let j = s; j < s + len; j++) if (line[j] === 0) { ok = false; break; }
      if (ok && s + len < n && line[s + len] === 1) ok = false;
      if (ok) { pos[k] = s; place(k + 1, s + len + 1); }
    }
  })(0, 0);
  if (!any) return null;
  return line.map((_, j) => canFill[j] && !canEmpty[j] ? 1 : !canFill[j] && canEmpty[j] ? 0 : -1);
}

function lineSolvable(g, w, h) {
  const rc = [...Array(h)].map((_, y) => clueOf(rowOf(g, w, y)));
  const cc = [...Array(w)].map((_, x) => clueOf(colOf(g, w, h, x)));
  const k = new Int8Array(w * h).fill(-1);
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < h; y++) {
      const r = solveLine(rc[y], rowOf(k, w, y)); if (!r) return false;
      r.forEach((v, x) => { if (v !== -1 && k[y * w + x] === -1) { k[y * w + x] = v; changed = true; } });
    }
    for (let x = 0; x < w; x++) {
      const r = solveLine(cc[x], colOf(k, w, h, x)); if (!r) return false;
      r.forEach((v, y) => { if (v !== -1 && k[y * w + x] === -1) { k[y * w + x] = v; changed = true; } });
    }
  }
  return k.every(v => v !== -1);
}

function generate(w, h, rng) {
  let last;
  for (let t = 0; t < 500; t++) {
    const d = 0.52 + rng() * 0.14, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = rng() < d ? 1 : 0;
    last = g;
    let empty = false;
    for (let y = 0; y < h && !empty; y++) if (!rowOf(g, w, y).includes(1)) empty = true;
    for (let x = 0; x < w && !empty; x++) if (!colOf(g, w, h, x).includes(1)) empty = true;
    if (!empty && lineSolvable(g, w, h)) return g;
  }
  return last;
}

/* ---------- audio ---------- */

let ac = null;
function ensureAudio() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
}
function tone(f, dur = .08, type = 'sine', vol = .12, when = 0, f2 = null) {
  if (muted || !ac) return;
  const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + .02);
}
const sfx = {
  fill: n => tone(520 * Math.pow(1.06, Math.min(n, 14)), .09, 'triangle', .13),
  erase: () => tone(380, .07, 'sine', .08, 0, 260),
  cross: () => tone(300, .05, 'square', .035),
  line: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, .16, 'triangle', .09, i * .055)),
  undo: () => tone(700, .14, 'sine', .1, 0, 350),
  clear: () => { tone(500, .3, 'sawtooth', .04, 0, 120); tone(900, .2, 'sine', .05, .05, 300); },
  win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, .22, 'triangle', .11, i * .1)),
  coin: () => { tone(1320, .06, 'square', .04); tone(1760, .12, 'square', .04, .05); },
  poke: () => tone(660, .15, 'sine', .1, 0, 990),
  click: () => tone(880, .04, 'triangle', .06),
};

/* ---------- juice ---------- */

const fx = $('#fx');
const PAL = ['#ff8fbf', '#b8a6ff', '#7fdcc4', '#ffd36e', '#ffb1d3', '#9fd3ff'];

const MAX_PARTICLES = 140;
function burst(x, y, { n = 6, chars = null, colors = PAL, spread = 40, size = 8, dur = 600, up = 0 } = {}) {
  n = Math.min(n, MAX_PARTICLES - fx.childElementCount);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('div');
    p.className = 'p';
    const c = colors[Math.floor(Math.random() * colors.length)];
    if (chars) { p.textContent = pick(chars); p.style.color = c; p.style.fontSize = size + 'px'; }
    else Object.assign(p.style, { width: size + 'px', height: size + 'px', borderRadius: '50%', background: c });
    fx.appendChild(p);
    const a = Math.random() * Math.PI * 2, d = spread * (.5 + Math.random() * .7);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d - up;
    p.animate([
      { transform: `translate(${x}px,${y}px) translate(-50%,-50%) scale(1)`, opacity: 1 },
      { transform: `translate(${x + dx}px,${y + dy}px) translate(-50%,-50%) scale(.2) rotate(${(Math.random() - .5) * 200}deg)`, opacity: 0 },
    ], { duration: dur * (.7 + Math.random() * .6), easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => p.remove();
  }
}

function confetti(n = 70) {
  const W = innerWidth, H = innerHeight;
  n = Math.min(n, MAX_PARTICLES - fx.childElementCount);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('div');
    p.className = 'p';
    p.textContent = pick(['♥', '★', '✿', '●', '✦', '♡']);
    p.style.color = pick(PAL);
    p.style.fontSize = (12 + Math.random() * 16) + 'px';
    fx.appendChild(p);
    const x = Math.random() * W, drift = (Math.random() - .5) * 220;
    p.animate([
      { transform: `translate(${x}px,-40px) rotate(0)`, opacity: 1 },
      { transform: `translate(${x + drift}px,${H + 40}px) rotate(${(Math.random() - .5) * 900}deg)`, opacity: .9 },
    ], { duration: 1800 + Math.random() * 1600, delay: Math.random() * 600, easing: 'cubic-bezier(.25,.4,.45,1)', fill: 'backwards' }).onfinish = () => p.remove();
  }
}

function centerOf(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }

function pop(el, s = 1.18, dur = 260) {
  el.animate([{ transform: 'scale(.7)' }, { transform: `scale(${s})` }, { transform: 'scale(1)' }],
    { duration: dur, easing: 'cubic-bezier(.3,1.5,.5,1)' });
}

function shake(el, amt = 6) {
  el.animate([0, -amt, amt, -amt * .6, amt * .6, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380 });
}

function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

/* ---------- mascot ---------- */

const mochi = $('#mochi'), bubble = $('#bubble');
let mochiT = 0, lastSay = 0;
function react(kind, text, force = false) {
  const now = Date.now();
  if (!force && now - lastSay < 900) return;
  lastSay = now;
  if (text) { bubble.textContent = text; pop(bubble, 1.08, 300); }
  mochi.classList.remove('hop', 'open', 'joy', 'party');
  void mochi.getBoundingClientRect();
  if (kind === 'party') mochi.classList.add('party', 'open', 'joy');
  else mochi.classList.add('hop', ...(kind === 'happy' ? ['open', 'joy'] : kind === 'wow' ? ['open'] : []));
  clearTimeout(mochiT);
  if (kind !== 'party') mochiT = setTimeout(() => mochi.classList.remove('hop', 'open', 'joy'), 900);
}
(function idle() {
  const eyes = mochi.querySelector('.eyes'), heart = document.querySelector('.logo .heart');
  setInterval(() => {
    if (document.hidden) return;
    eyes.classList.remove('blink'); void eyes.getBoundingClientRect(); eyes.classList.add('blink');
    if (Math.random() < .4) { heart.classList.remove('go'); void heart.offsetWidth; heart.classList.add('go'); }
  }, 3800);
})();
mochi.addEventListener('click', () => { ensureAudio(); sfx.poke(); react('happy', pick(SAY.poke), true); const [x, y] = centerOf(mochi); burst(x, y - 20, { n: 5, chars: ['♥', '♡'], size: 14, spread: 46, up: 30 }); });

/* ---------- board ---------- */

const board = $('#board');
let hlRow, hlCol;

function groupSizes(n) {
  let count = Math.ceil(n / 5);
  if (count % 2 !== n % 2) count++;
  const groups = Array(count).fill(Math.floor(n / count));
  let extra = n % count;
  if (extra % 2) { groups[(count - 1) / 2]++; extra--; }
  for (let i = 0; i < extra / 2; i++) {
    groups[i]++;
    groups[count - 1 - i]++;
  }
  return groups;
}

function track(i, n) {
  let before = 0, offset = 0;
  for (const size of groupSizes(n)) {
    if (i < before + size) break;
    before += size;
    offset++;
  }
  return 2 + i + offset;
}

function tracks(n) {
  const t = ['auto'];
  const groups = groupSizes(n);
  for (let i = 0; i < groups.length; i++) {
    for (let j = 0; j < groups[i]; j++) t.push('var(--cell)');
    if (i < groups.length - 1) t.push('5px');
  }
  return t.join(' ');
}

function newDaily() {
  const key = sizePref === 'random' ? pick(Object.keys(SIZES)) : sizePref;
  startRound(key, 0, null);
}

function startRound(key, round, prev) {
  const { w, h, rounds } = SIZES[key];
  const seed = Math.floor(Math.random() * 2 ** 31);
  const sol = generate(w, h, mulberry32(seed));
  S = {
    key, w, h, sol, seed, round, rounds,
    seeds: (prev ? prev.seeds : []).concat(seed),
    grid: new Uint8Array(w * h),
    rowClues: [...Array(h)].map((_, y) => clueOf(rowOf(sol, w, y))),
    colClues: [...Array(w)].map((_, x) => clueOf(colOf(sol, w, h, x))),
    history: [], undos: prev ? prev.undos : 0, clears: prev ? prev.clears : 0,
    start: prev ? prev.start : 0, end: 0, done: false,
    rowDone: Array(h).fill(false), colDone: Array(w).fill(false),
  };
  buildBoard();
  checkLines(false);
  updateHud();
  setMode('fill');
  if (!prev) { react('wow', pick(SAY.start), true); pop($('.wrap'), 1.03, 420); }
  else $('#wrap').animate([{ transform: 'translateX(60px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 420, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

function buildBoard() {
  const { w, h } = S;
  board.innerHTML = '';
  hlRow = document.createElement('div'); hlCol = document.createElement('div');
  hlRow.className = hlCol.className = 'hlbar';
  board.append(hlRow, hlCol);
  board.style.gridTemplateColumns = tracks(w);
  board.style.gridTemplateRows = tracks(h);
  cells = []; rowEls = []; colEls = [];

  const corner = document.createElement('div');
  corner.className = 'corner'; corner.style.gridArea = '1/1';
  corner.textContent = '#' + String(S.seed % 10000).padStart(4, '0');
  board.appendChild(corner);

  S.colClues.forEach((c, x) => {
    const el = document.createElement('div');
    el.className = 'cclue'; el.style.gridRow = 1; el.style.gridColumn = track(x, w);
    el.innerHTML = (c.length ? c : [0]).map(v => `<span>${v}</span>`).join('');
    board.appendChild(el); colEls.push(el);
  });
  S.rowClues.forEach((c, y) => {
    const el = document.createElement('div');
    el.className = 'rclue'; el.style.gridColumn = 1; el.style.gridRow = track(y, h);
    el.innerHTML = (c.length ? c : [0]).map(v => `<span>${v}</span>`).join('');
    board.appendChild(el); rowEls.push(el);
  });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const el = document.createElement('div');
    el.className = 'cell'; el.dataset.i = y * w + x;
    el.style.gridRow = track(y, h); el.style.gridColumn = track(x, w);
    board.appendChild(el); cells.push(el);
  }
  fitSize();
}

function fitSize() {
  if (!S) return;
  const { w, h } = S;
  const maxR = Math.max(...S.rowClues.map(c => c.length || 1));
  const maxC = Math.max(...S.colClues.map(c => c.length || 1));
  const availW = Math.min(innerWidth - 24, 616) - 28;
  const availH = Math.max(innerHeight - 330, 260);
  const gx = (w - 1) * 3 + (groupSizes(w).length - 1) * 8;
  const gy = (h - 1) * 3 + (groupSizes(h).length - 1) * 8;
  const cw = (availW - gx - 14) / (w + maxR * .62);
  const ch = (availH - gy - 12) / (h + maxC * .5);
  const size = Math.max(22, Math.min(54, cw, ch));
  document.documentElement.style.setProperty('--cell', size.toFixed(1) + 'px');
  hlR = hlC = -1; hlRow.classList.remove('show'); hlCol.classList.remove('show');
  const p = 3;
  hlRow.style.width = board.offsetWidth + 2 * p + 'px'; hlRow.style.height = size + 2 * p + 'px';
  hlCol.style.height = board.offsetHeight + 2 * p + 'px'; hlCol.style.width = size + 2 * p + 'px';
  S.rowY = rowEls.map(el => el.offsetTop - p);
  S.colX = colEls.map(el => el.offsetLeft + (el.offsetWidth - size) / 2 - p);
}
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(fitSize, 120); });

function paintCell(i, anim) {
  const v = S.grid[i], el = cells[i];
  el.className = 'cell' + (v === 1 ? ' on' : v === 2 ? ' x' : '');
  if (el.style.background) el.style.background = '';
  if (anim) pop(el, v === 0 ? 1.0 : 1.16, 240);
}

let hlR = -1, hlC = -1;
function setHL(r, c) {
  if (r === hlR && c === hlC) return;
  if ((r >= 0) !== (hlR >= 0)) hlRow.classList.toggle('show', r >= 0);
  if ((c >= 0) !== (hlC >= 0)) hlCol.classList.toggle('show', c >= 0);
  if (r >= 0) hlRow.style.transform = `translate(-3px,${S.rowY[r]}px)`;
  if (c >= 0) hlCol.style.transform = `translate(${S.colX[c]}px,-3px)`;
  hlR = r; hlC = c;
}

function cellAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const c = el && el.closest && el.closest('.cell');
  return c && board.contains(c) ? +c.dataset.i : -1;
}

/* ---------- input ---------- */

board.addEventListener('contextmenu', e => e.preventDefault());

board.addEventListener('pointerdown', e => {
  if (!S || S.done) return;
  const c = e.target.closest('.cell'); if (!c) return;
  e.preventDefault(); ensureAudio();
  const i = +c.dataset.i, cur = S.grid[i];
  const cross = (mode === 'cross') !== (e.button === 2);
  const to = cross ? (cur === 2 ? 0 : 2) : (cur === 1 ? 0 : 1);
  stroke = { start: i, from: cur, to, axis: null, changes: [] };
  apply(i);
});

let moveEv = null;
addEventListener('pointermove', e => {
  if (!moveEv) requestAnimationFrame(onMove);
  moveEv = e;
}, { passive: true });

function onMove() {
  const e = moveEv; moveEv = null;
  if (!e || !S || S.done) return;
  let i;
  if (stroke) i = cellAt(e.clientX, e.clientY);
  else { const c = e.target.closest && e.target.closest('.cell'); i = c && board.contains(c) ? +c.dataset.i : -1; }
  if (i >= 0) setHL(Math.floor(i / S.w), i % S.w); else if (!stroke) setHL(-1, -1);
  if (!stroke || i < 0 || i === stroke.start && !stroke.axis) return;
  const { w } = S, sx = stroke.start % w, sy = Math.floor(stroke.start / w), tx = i % w, ty = Math.floor(i / w);
  if (!stroke.axis) stroke.axis = Math.abs(tx - sx) >= Math.abs(ty - sy) ? 'r' : 'c';
  if (stroke.axis === 'r') for (let x = Math.min(sx, tx); x <= Math.max(sx, tx); x++) apply(sy * w + x);
  else for (let y = Math.min(sy, ty); y <= Math.max(sy, ty); y++) apply(y * w + sx);
}

addEventListener('pointerup', () => { if (moveEv) onMove(); endStroke(); });
addEventListener('pointercancel', endStroke);

function apply(i) {
  const v = S.grid[i];
  if (v !== stroke.from || v === stroke.to) return;
  stroke.changes.push([i, v, stroke.to]);
  S.grid[i] = stroke.to;
  paintCell(i, true);
  const n = stroke.changes.length;
  if (stroke.to === 1) {
    sfx.fill(n); buzz(6);
    const [x, y] = centerOf(cells[i]);
    burst(x, y, { n: 4, size: 6, spread: 28, colors: ['#ff8fbf', '#ffb1d3', '#ffd36e'] });
  } else if (stroke.to === 2) sfx.cross();
  else sfx.erase();
}

function endStroke() {
  if (!stroke) return;
  if (stroke.changes.length) {
    S.history.push(stroke.changes);
    if (!S.start) S.start = Date.now();
    checkLines(true);
  }
  stroke = null;
  updateHud();
}

function checkLines(celebrate) {
  const { w, h } = S;
  const filled = S.grid.map(v => v === 1 ? 1 : 0);
  let fresh = 0;
  for (let y = 0; y < h; y++) {
    const d = sameClue(clueOf(rowOf(filled, w, y)), S.rowClues[y]);
    if (d !== S.rowDone[y]) {
      S.rowDone[y] = d; rowEls[y].classList.toggle('done', d);
      if (d && celebrate) { fresh++; finishLine([...Array(w)].map((_, x) => y * w + x), rowEls[y]); }
    }
  }
  for (let x = 0; x < w; x++) {
    const d = sameClue(clueOf(colOf(filled, w, h, x)), S.colClues[x]);
    if (d !== S.colDone[x]) {
      S.colDone[x] = d; colEls[x].classList.toggle('done', d);
      if (d && celebrate) { fresh++; finishLine([...Array(h)].map((_, y) => y * w + x), colEls[x]); }
    }
  }
  if (celebrate && S.rowDone.every(Boolean) && S.colDone.every(Boolean)) return win();
  if (fresh) { sfx.line(); buzz(15); react('happy', pick(SAY.line)); }
}

// Cross out the leftovers; they join the last move so one undo reverts both.
function finishLine(idx, clueEl) {
  const last = S.history[S.history.length - 1];
  let k = 0;
  idx.forEach(i => {
    if (S.grid[i] !== 0) return;
    S.grid[i] = 2;
    if (last) last.push([i, 0, 2]);
    setTimeout(() => { if (!S.done && S.grid[i] === 2) paintCell(i, true); }, 120 + k++ * 40);
  });
  sparkle(idx, clueEl);
}

function sparkle(idx, clueEl) {
  idx.forEach((i, k) => {
    if (S.grid[i] !== 1) return;
    cells[i].animate([
      { transform: 'scale(1)' },
      { transform: 'scale(1.18) rotate(-4deg)' },
      { transform: 'scale(1)' },
    ], { duration: 360, delay: k * 35, easing: 'ease-out' });
  });
  pop(clueEl, 1.25, 400);
  const [x, y] = centerOf(clueEl);
  burst(x, y, { n: 7, chars: ['✦', '★', '♡'], size: 13, spread: 38 });
}

/* ---------- undo / clear ---------- */

$('#undoBtn').addEventListener('click', () => {
  if (!S || S.done || !S.history.length) return;
  ensureAudio();
  const ch = S.history.pop();
  for (let k = ch.length - 1; k >= 0; k--) { const [i, from] = ch[k]; S.grid[i] = from; paintCell(i, true); }
  S.undos++;
  sfx.undo(); react('wow', pick(SAY.undo), true);
  checkLines(false); updateHud(); pop($('#undoCt'), 1.5, 360);
});

let clearArm = 0;
$('#clearBtn').addEventListener('click', () => {
  if (!S || S.done || !S.grid.some(v => v)) return;
  ensureAudio();
  const b = $('#clearBtn');
  if (!clearArm) {
    sfx.click(); b.textContent = '🧽 Sure?'; pop(b, 1.1);
    clearArm = setTimeout(() => { clearArm = 0; b.textContent = '🧽 Clear'; }, 2200);
    return;
  }
  clearTimeout(clearArm); clearArm = 0; b.textContent = '🧽 Clear';
  const ch = [];
  S.grid.forEach((v, i) => { if (v) ch.push([i, v, 0]); });
  S.history.push(ch);
  S.grid.fill(0);
  cells.forEach((el, i) => setTimeout(() => paintCell(i, true), (i % S.w + Math.floor(i / S.w)) * 18));
  S.clears++;
  sfx.clear(); shake($('#wrap'), 8); buzz(30);
  const [x, y] = centerOf($('#wrap'));
  burst(x, y, { n: 18, chars: ['○', '◦', '°'], colors: ['#9fd3ff', '#cfe9ff', '#b8a6ff'], size: 18, spread: 140, dur: 900, up: 40 });
  react('wow', pick(SAY.clear), true);
  checkLines(false); updateHud(); pop($('#clearCt'), 1.5, 360);
});

/* ---------- hud ---------- */

const fmt = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const mess = () => S.undos + S.clears * 3;
const tierFor = m => TIERS.find(t => m <= t.max);

function updateHud() {
  const pips = S.rounds > 1
    ? ` <span class="pips">${[...Array(S.rounds)].map((_, k) => `<i class="${k < S.round ? 'on' : k === S.round ? 'now' : ''}"></i>`).join('')}</span>`
    : '';
  const chipHtml = `🌸 <b>${S.key.replace('x', '×')}</b>${S.rounds > 1 ? ` <b>${Math.min(S.round + 1, S.rounds)}/${S.rounds}</b>` : ''}${pips}`;
  if ($('#sizeChip').innerHTML !== chipHtml) $('#sizeChip').innerHTML = chipHtml;
  $('#undoCt').textContent = S.undos;
  $('#clearCt').textContent = S.clears;
  $('#undoBtn').disabled = !S.history.length || S.done;
  const t = tierFor(mess()), bonus = Math.round(SIZES[S.key].coins * S.rounds * t.mult);
  const chip = $('#bonusChip'), txt = bonus ? `${t.name.replace(/[!~]/g, '')} bonus +${bonus}` : 'No bonus left';
  if ($('#bonusTxt').textContent !== txt) { $('#bonusTxt').textContent = txt; if (S.history.length || S.undos) pop(chip, 1.1, 300); }
  chip.classList.toggle('t0', !bonus);
}

const timerEl = $('#timer');
setInterval(() => {
  if (!S || document.hidden) return;
  const t = fmt(S.done ? S.end - S.start : S.start ? Date.now() - S.start : 0);
  if (timerEl.textContent !== t) timerEl.textContent = t;
}, 500);

function setCoinsShown(n) { shownCoins = n; $('#coinCount').textContent = n.toLocaleString(); }
setCoinsShown(coins);

/* ---------- win ---------- */

function win() {
  S.done = true; S.end = Date.now();
  setHL(-1, -1);
  updateHud();
  rainbow();
  if (S.round < S.rounds - 1) return roundBreak();
  sfx.win(); buzz([30, 40, 60]);
  react('party', pick(SAY.win), true);
  setTimeout(() => confetti(), 250);

  const base = SIZES[S.key].coins * S.rounds, t = tierFor(mess()), bonus = Math.round(base * t.mult), total = base + bonus;
  coins += total; save('nonodle.coins', coins);
  save('nonodle.solved', load('nonodle.solved', 0) + 1);
  S.reward = { base, bonus, total, tier: t.name };
  setTimeout(showWin, 1400);
}

function roundBreak() {
  const done = S.round + 1, left = S.rounds - done;
  S.round = done; updateHud();
  sfx.line(); setTimeout(() => sfx.coin(), 260); buzz([20, 30, 20]);
  react('happy', pick(SAY.round), true);
  const [x, y] = centerOf($('#wrap'));
  burst(x, y, { n: 26, chars: ['✿', '♡', '✦'], size: 18, spread: 170, dur: 1000, up: 30 });
  const b = $('#banner');
  b.innerHTML = `${done} / ${S.rounds} cleared! ✿<small>${left} more to go~</small>`;
  b.animate([
    { opacity: 0, transform: 'translate(-50%,-50%) scale(.5)' },
    { opacity: 1, transform: 'translate(-50%,-50%) scale(1.08)', offset: .2 },
    { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: .3 },
    { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: .85 },
    { opacity: 0, transform: 'translate(-50%,-50%) scale(.8)' },
  ], { duration: 1700, easing: 'ease-out' });
  const prev = S;
  setTimeout(() => {
    $('#wrap').animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(-60px) scale(.96)', opacity: 0 }],
      { duration: 260, easing: 'ease-in' }).onfinish = () => { if (S === prev) startRound(prev.key, prev.round, prev); };
  }, 1600);
}

function rainbow() {
  const { w } = S;
  cells.forEach((el, i) => {
    const x = i % w, y = Math.floor(i / w);
    if (S.grid[i] !== 1) { el.className = 'cell'; el.animate([{ opacity: 1 }, { opacity: .35 }], { duration: 400, fill: 'forwards', delay: 200 }); return; }
    const hue = (330 + (x + y) * 14) % 360;
    setTimeout(() => {
      el.classList.add('win');
      el.style.background = `linear-gradient(160deg,hsl(${hue} 100% 86%),hsl(${hue} 90% 74%))`;
      el.animate([
        { transform: 'translateY(0) scale(1)' },
        { transform: 'translateY(-10px) scale(1.15)' },
        { transform: 'translateY(0) scale(1)' },
      ], { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    }, (x + y) * 45);
  });
}

function showWin() {
  const r = S.reward, time = fmt(S.end - S.start);
  $('#mTier').textContent = r.tier;
  const sz = S.key.replace('x', '×') + (S.rounds > 1 ? ` ×${S.rounds}` : '');
  $('#mSize').textContent = sz;
  $('#mBaseLbl').textContent = S.rounds > 1 ? `Board coins (${SIZES[S.key].coins}×${S.rounds})` : 'Board coins';
  $('#mTime').textContent = time;
  $('#mUses').textContent = `${S.undos} · ${S.clears}`;
  $('#mBase').textContent = '+' + r.base;
  $('#mBonus').textContent = '+' + r.bonus;
  $('#mTotal').textContent = '+' + r.total;
  $('#shareTxt').style.display = 'none';
  $('#copyBtn').textContent = 'Copy result';
  S.share = `Nonodle ♡ ${sz} #${String(S.seeds[0] % 10000).padStart(4, '0')}\n⏱ ${time} · ↺ ${S.undos} · 🧽 ${S.clears}\n🪙 +${r.total} ${r.tier}`;
  $('#modal').classList.add('open');
  setTimeout(() => flyCoins($('#mCoin'), r.total), 550);
}

function flyCoins(fromEl, amount) {
  const [fx0, fy0] = centerOf(fromEl), [tx, ty] = centerOf($('#coinIcon'));
  const n = Math.min(amount, 16), start = shownCoins, target = coins;
  let landed = 0;
  for (let k = 0; k < n; k++) {
    const c = document.createElement('div');
    c.className = 'p coin';
    fx.appendChild(c);
    const mx = (fx0 + tx) / 2 + (Math.random() - .5) * 160, my = Math.min(fy0, ty) - 60 - Math.random() * 80;
    c.animate([
      { transform: `translate(${fx0 - 13}px,${fy0 - 13}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${mx - 13}px,${my - 13}px) scale(1.2)`, opacity: 1, offset: .45 },
      { transform: `translate(${tx - 13}px,${ty - 13}px) scale(.8)`, opacity: 1 },
    ], { duration: 750, delay: k * 70, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'backwards' }).onfinish = () => {
      c.remove(); landed++;
      sfx.coin();
      setCoinsShown(Math.round(start + (target - start) * landed / n));
      pop($('#coinPill'), 1.12, 220);
      if (landed === n) { const [x, y] = centerOf($('#coinIcon')); burst(x, y, { n: 10, chars: ['✦', '★'], colors: ['#ffd36e', '#ffb84d', '#fff1a8'], size: 14, spread: 40 }); }
    };
  }
}

$('#copyBtn').addEventListener('click', () => {
  const b = $('#copyBtn'), ta = $('#shareTxt');
  const fallback = () => { ta.value = S.share; ta.style.display = 'block'; ta.select(); b.textContent = 'Copy it below ♡'; };
  try {
    navigator.clipboard.writeText(S.share).then(() => { b.textContent = 'Copied! ♡'; pop(b); sfx.click(); }).catch(fallback);
  } catch (e) { fallback(); }
});

$('#nextBtn').addEventListener('click', () => {
  ensureAudio(); sfx.click();
  $('#modal').classList.remove('open');
  if (shownCoins !== coins) setCoinsShown(coins);
  mochi.classList.remove('party', 'open', 'joy');
  setTimeout(newDaily, 250);
});

/* ---------- controls ---------- */

const seg = $('#seg'), thumb = $('#thumb');
function setMode(m) {
  mode = m;
  seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  const b = seg.querySelector(`[data-mode="${m}"]`);
  thumb.style.width = b.offsetWidth + 'px';
  thumb.style.transform = `translateX(${b.offsetLeft - 4}px)`;
  seg.classList.toggle('cross', m === 'cross');
}
seg.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.mode === mode) return;
  ensureAudio(); sfx.click(); setMode(b.dataset.mode); pop(b, 1.1);
});

addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $('#undoBtn').click(); }
  else if (e.key.toLowerCase() === 'x' || e.key === ' ') { e.preventDefault(); setMode(mode === 'fill' ? 'cross' : 'fill'); }
});

$('#muteBtn').textContent = muted ? '🔇' : '🔊';
$('#muteBtn').addEventListener('click', () => {
  muted = !muted; save('nonodle.muted', muted);
  $('#muteBtn').textContent = muted ? '🔇' : '🔊';
  ensureAudio(); sfx.click(); pop($('#muteBtn'));
});

document.querySelectorAll('.test [data-size]').forEach(b => b.addEventListener('click', () => {
  sizePref = b.dataset.size;
  document.querySelectorAll('.test [data-size]').forEach(x => x.classList.toggle('sel', x === b));
  ensureAudio(); sfx.click(); newDaily();
}));
$('#newBtn').addEventListener('click', () => { ensureAudio(); sfx.click(); newDaily(); });
$('#resetCoins').addEventListener('click', () => { coins = 0; save('nonodle.coins', 0); setCoinsShown(0); pop($('#coinPill')); });

/* ---------- background ---------- */

(function petals() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const sky = $('#sky');
  for (let i = 0; i < 12; i++) {
    const p = document.createElement('div');
    p.className = 'petal';
    const s = .7 + Math.random() * .7, x = Math.random() * 100, dx = 8 + Math.random() * 18;
    const r = (Math.random() < .5 ? -1 : 1) * (360 + Math.random() * 540), dur = 14000 + Math.random() * 12000;
    sky.appendChild(p);
    p.animate([
      { transform: `translate(${x}vw,-4vh) rotate(0) scale(${s})` },
      { transform: `translate(${x + dx * .6}vw,50vh) rotate(${r / 2}deg) scale(${s})`, offset: .5 },
      { transform: `translate(${x + dx}vw,104vh) rotate(${r}deg) scale(${s})` },
    ], { duration: dur, iterations: Infinity, delay: -Math.random() * dur, easing: 'linear' });
  }
})();

newDaily();
requestAnimationFrame(() => setMode('fill'));
document.fonts && document.fonts.ready.then(() => { setMode(mode); fitSize(); });
