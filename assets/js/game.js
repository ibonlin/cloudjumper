'use strict';

const G = { W: 400, H: 720, T: 32, CX: 120, SW: 28, CH: 36, CEIL: 78, ROWS_MIN: 2, ROWS_MAX: 10, G0: 1400 };
const LABELS = TH.labels;
const PIT_W = 2 * G.T;
const PIT_DROP = 0.5 * G.G0 * ((PIT_W - G.SW) / RULES.S0) ** 2 + 4;
// Yalnızca yerel test: ?noclip ile oyun kendi kendine oynar, skor sunucuya gitmez
const AUTO = !CONFIG.USE_DATABASE && new URLSearchParams(location.search).has('noclip');
const needBlocks = (fromTop, toTop, pit) => Math.ceil((fromTop - toTop + (pit ? PIT_DROP : 0) - 0.5) / G.T);
const TUTORIAL = [
  [4, 5, 'Ekrana dokun', 'Her dokunuş altına bir blok koyar. Sıradaki çatı 1 kat yüksek.'],
  [6, 5, 'İki kat yüksek', 'Binaya varmadan iki kez dokun. Kaç blok gerektiğini çatıdaki ok gösterir.'],
  [4, 5, 'Alçak çatı', 'Aşağı inerken bir şey yapmana gerek yok.'],
  ['pit', 0, 'Boşluk', 'Boşluğa biraz düşersin. Düşmeden önce 2 blok koy.'],
  [4, 10, CITY ? 'Kara bulut' : 'DDoS bloğu', 'Fazla yükselirsen çarparsın. Altından alçaktan geç.', 'hang'],
  [5, 5, 'Tam blokla geç', 'Tam gereken blok +20, bir fazlası +10. Son anda koyarsan ekstra bonus.'],
  [5, 14, 'Hazırsın!', 'Şimdi asıl yarış başlıyor.', 'end'],
];

const Game = (() => {
  const cv = $('#cv'), ctx = cv.getContext('2d');
  const hud = { time: $('#h-time'), lives: $('#h-lives'), combo: $('#h-combo'), score: $('#h-score'), speed: $('#h-speed'), count: $('#count'), mute: $('#h-mute') };
  const tutUi = { box: $('#tut'), card: $('#tut-card'), title: $('#tut-title'), text: $('#tut-text'), tap: $('#tut-tap'), view: $('#v-game') };
  let S = null, raf = 0, last = 0, onEnd = null, tapShown = '';

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    cv.width = Math.round(cv.clientWidth * dpr); cv.height = Math.round(cv.clientHeight * dpr);
  }
  window.addEventListener('resize', () => { if (S) resize(); });

  const rowsTop = r => G.H - r * G.T;
  const maxUp = () => (S.t < 30 ? 2 : S.t < 90 ? 3 : 4);
  function genNext(prev) {
    const x = prev.x + prev.w, id = S.nextId++;
    if (prev.kind !== 'pit' && id > 2 && !S.stairs && Math.random() < 0.22) {
      return { id, kind: 'pit', x, w: PIT_W, top: G.H + 400, rows: prev.rows, label: '', hang: null };
    }
    let rows;
    if (prev.kind === 'pit') rows = prev.rows + (Math.random() < 0.4 ? 1 : 0);
    else if (S.stairs > 0) { S.stairs--; rows = prev.rows + 1; }
    else {
      let d = Math.floor(Math.random() * (maxUp() + 4)) - 3;
      if (d === 0) d = Math.random() < 0.6 ? 1 : -1;
      if (d === 1 && Math.random() < 0.3) S.stairs = 1 + Math.floor(Math.random() * 2);
      rows = prev.rows + d;
    }
    rows = Math.max(G.ROWS_MIN, Math.min(G.ROWS_MAX, rows));
    if (rows === prev.rows && prev.kind !== 'pit') { rows += rows >= G.ROWS_MAX ? -1 : 1; S.stairs = 0; }
    const top = rowsTop(rows);

    const hangOk = S.t > 12 && prev.kind === 'ground' && prev.top >= top - G.T && Math.random() < 0.35;
    const w = (hangOk ? 6 + Math.floor(Math.random() * 2) : 3 + Math.floor(Math.random() * 3)) * G.T;
    let hang = null;
    if (hangOk) {
      const bottom = top - (4 + Math.floor(Math.random() * 2)) * G.T;
      if (bottom > G.CEIL + G.T) hang = { x: x + 2 * G.T, w: G.T, bottom };
    }
    return { id, kind: 'ground', x, w, top, rows, label: LABELS[Math.floor(Math.random() * LABELS.length)], hang };
  }
  const lastSeg = () => S.segs[S.segs.length - 1];

  function newRun(token, livesLeft, best) {
    const top = rowsTop(3);
    S = {
      token, livesLeft, best, recordShown: false, mood: 'normal', moodT: 0, t: 0, anim: 0, dist: 0, speed: RULES.S0, level: 0,
      base: top, vy: 0, s: 0, renderFeet: top, sinceTap: 9999, hop: 0,
      combo: 0, bonus: 0, events: 0, segs: [], nextId: 0, lastEventId: -1,
      debris: [], texts: [], bolt: null, shake: 0, over: false, reason: null, endTimer: 0, deathT: 0,
      countdown: 2.4, lastCount: 0, viewTop: 0, stairs: 0, fever: false, lastTick: -1, tut: null, finale: null,
    };
    S.segs.push({ id: S.nextId++, kind: 'ground', x: -40, w: 460, top, rows: 3, label: LABELS[0], hang: null });
    while (lastSeg().x < S.dist + G.W * 2) S.segs.push(genNext(lastSeg()));
  }
  function newTutorial() {
    newRun(null, 0, 0);
    const top3 = rowsTop(3), steps = [];
    S.segs = [{ id: 0, kind: 'ground', x: -40, w: 440, top: top3, rows: 3, label: LABELS[0], hang: null }];
    S.nextId = 1; S.countdown = 0;
    let x = 400;
    for (const [rows, w, title, text, flag] of TUTORIAL) {
      const id = S.nextId++;
      if (rows === 'pit') {
        S.segs.push({ id, kind: 'pit', x, w: PIT_W, top: G.H + 400, rows: 0, label: '', hang: null });
        steps.push({ at: x - 120, title, text }); x += PIT_W; continue;
      }
      const top = rowsTop(rows), seg = { id, kind: 'ground', x, w: w * G.T, top, rows, label: LABELS[id % LABELS.length], hang: null };
      if (flag === 'hang') seg.hang = { x: x + 5 * G.T, w: G.T, bottom: top - 4 * G.T };
      if (flag === 'end') S.tutEnd = x + 3 * G.T;
      steps.push({ at: (seg.hang ? seg.hang.x : x) - 120, title, text });
      S.segs.push(seg); x += seg.w;
    }
    S.tut = { steps, i: 0, need: 0, dead: 0, done: false, cp: { dist: 0, base: top3 } };
  }
  function showTip() {
    const st = S.tut.steps[S.tut.i];
    tutUi.title.textContent = st.title; tutUi.text.textContent = st.text;
    tutUi.card.classList.remove('pop'); void tutUi.card.offsetWidth; tutUi.card.classList.add('pop');
  }
  function tutGate() {
    const R = S.dist + G.CX + G.SW / 2, L = R - G.SW;
    let need = 0;
    for (let i = 0; i < S.segs.length; i++) {
      const p = S.segs[i];
      if (p.kind === 'pit' && p.x > L - 1 && p.x - L < 8 && S.vy === 0 && S.segs[i + 1]) { need = needBlocks(S.base, S.segs[i + 1].top, true); break; }
      if (p.kind !== 'pit' && p.x >= R - 1 && p.x - R < 22 && p.top < S.base - 0.5) { need = needBlocks(S.base, p.top, false); break; }
    }
    S.tut.need = Math.max(0, need - S.s);
    return S.tut.need > 0;
  }
  function tutProgress(grounded) {
    const T = S.tut, wx = S.dist + G.CX, next = T.steps[T.i + 1];
    if (next && wx > next.at) {
      T.i++; showTip();
      if (grounded) T.cp = { dist: S.dist, base: S.base };
    }
    if (wx > S.tutEnd) T.done = true;
  }
  function respawn() {
    const cp = S.tut.cp; S.tut.dead = 0;
    Object.assign(S, { dist: cp.dist, base: cp.base, renderFeet: cp.base, vy: 0, s: 0, lastEventId: -1, deathT: 0, combo: 0, fever: false });
    S.segs.forEach(p => { if (p.hang) p.hang.near = false; });
    addText('Tekrar dene', '#FFD166', 20);
  }
  const feet = () => S.base - S.s * G.T;
  const total = () => Math.round((S.t * RULES.PER_SEC + S.bonus) * 1000) / 1000;
  function addText(text, color, size = 16, life = 1.3) {
    const stackN = S.texts.filter(t => t.max - t.life < 0.5).length;
    S.texts.push({ text, color, size, x: S.dist + G.CX, y: feet() - G.CH - 14 - stackN * 22, life, max: life });
  }

  function tap() {
    if (!S || S.over || S.countdown > 0 || (S.tut && (S.tut.dead > 0 || S.tut.done))) return;
    S.s++; S.sinceTap = 0; S.hop = 1; Sfx.stack(S.s);
    for (let i = 0; i < 5; i++) S.debris.push({ x: S.dist + G.CX + rnd(-14, 14), y: S.base, vx: rnd(-60, 60), vy: rnd(-90, -20), r: 0, vr: 0, life: 0.4, block: false });
  }
  function dropBlocks(k) {
    for (let i = 0; i < k; i++) {
      S.debris.push({ x: S.dist + G.CX, y: S.base - i * G.T - G.T / 2, vx: rnd(-140, -40), vy: rnd(-160, -40), r: 0, vr: rnd(-6, 6), life: 1, block: true });
    }
  }

  function step(dt) {
    if (S.tut) {
      S.speed = RULES.S0 * 0.9;
      if (tutGate()) { if (!AUTO) return; while (S.tut.need-- > 0) tap(); }
    } else {
      S.t = Math.min(RULES.MAX_SEC, S.t + dt);
      const lvl = Math.min(5, Math.floor(S.t / RULES.STEP_SEC));
      if (lvl !== S.level) { S.level = lvl; addText(TH.t.speedUp, '#00A1C9', 18); Sfx.speedUp(); Sfx.tempo(lvl); S.flash = 0.35; }
      const left = Math.ceil(RULES.MAX_SEC - S.t);
      if (left <= 10 && left !== S.lastTick) { S.lastTick = left; Sfx.tick(left); if (left === 10) addText('Son 10 saniye!', '#FF8A78', 22); }
      S.speed = RULES.S0 * Math.pow(RULES.SPEED_STEP, S.level);
    }

    if (AUTO && !S.tut) autopilot();
    const dx = S.speed * dt; S.dist += dx; S.sinceTap += dx;
    const wx = S.dist + G.CX, L = wx - G.SW / 2, R = wx + G.SW / 2;
    const over = (x, w) => x < R && x + w > L;

    for (const p of S.segs) {
      if (p.kind === 'pit' || !over(p.x, p.w) || p.top >= S.base - 0.5) continue;
      const k = Math.ceil((S.base - p.top - 0.5) / G.T);
      if (k > S.s) { if (!AUTO) return crash('wall'); S.s = k; }
      wallEvent(p, k);
    }

    let sup = Infinity;
    for (const p of S.segs) if (p.kind !== 'pit' && over(p.x, p.w)) sup = Math.min(sup, p.top);
    if (S.base < sup - 0.5) {
      S.vy += G.G0 * Math.pow(S.speed / RULES.S0, 2) * dt;
      S.base += S.vy * dt;
      if (S.base >= sup) { if (S.vy > 250) Sfx.land(); S.base = sup; S.vy = 0; }
    } else { S.base = sup; S.vy = 0; }

    const head = feet() - G.CH;
    for (const p of S.segs) {
      if (!p.hang || !over(p.hang.x, p.hang.w)) continue;
      if (head < p.hang.bottom) { if (!AUTO) return crash('ddos'); S.s = Math.max(0, S.s - 1); }
      if (!p.hang.near && head - p.hang.bottom < 14) {
        p.hang.near = true; addText('Kıl payı!', '#FF8A78', 20); Sfx.whoosh(); setMood('scared', 0.5);
      }
    }
    if (head < G.CEIL) { if (!AUTO) return crash('ddos'); S.s = Math.max(0, S.s - 1); }
    if (S.base > G.H + 60) {
      if (!AUTO) return crash('fall');
      const next = S.segs.find(p => p.kind !== 'pit' && p.x + p.w > S.dist + G.CX);
      S.base = next ? next.top : rowsTop(3); S.vy = 0;
    }
    if (S.tut) return tutProgress(S.vy === 0 && S.base === sup);

    while (S.segs.length > 2 && S.segs[0].x + S.segs[0].w < S.dist - 80) S.segs.shift();
    while (lastSeg().x < S.dist + G.W * 2) S.segs.push(genNext(lastSeg()));
    if (!S.recordShown && S.best > 0 && total() > S.best) {
      S.recordShown = true; addText('Yeni rekor!', '#FFD166', 24); setMood('happy', 1.4); Sfx.optimal();
    }
    if (S.t >= RULES.MAX_SEC) { Sfx.finish(); finishRun('time'); }
  }

  const EXTRA_COLORS = ['#62CF78', '#7FD6EC', '#EAF2FB'];
  function wallEvent(p, k) {
    S.s -= k; S.base = p.top; S.vy = 0;
    dropBlocks(k); Sfx.knock(); S.shake = Math.max(S.shake, 0.1);
    if (p.id === S.lastEventId) return;
    S.lastEventId = p.id; S.events++;
    const extra = S.s, pts = RULES.EXTRA_PTS[extra] || 0, was = S.combo;
    const lat = Math.max(0, RULES.LOW_LAT_MAX - S.sinceTap * RULES.LOW_LAT_K);
    if (extra <= 1) S.combo = Math.min(S.combo + 1, COMBO.length - 1);
    else if (extra >= 3) S.combo = Math.max(0, S.combo - 1);
    const mult = COMBO[S.combo];
    if (pts) addText(`${TH.t.near[extra]} +${pts}`, EXTRA_COLORS[extra], extra ? 16 : 19);
    if (lat >= 1) addText(`${lat >= 35 ? TH.t.lowLat + ' ' : ''}+${lat.toFixed(3)}`, lat >= 35 ? '#FF9900' : '#EAF2FB', lat >= 35 ? 17 : 14);
    if (S.combo > was) addText(`Kombo x${mult.toFixed(2)}`, '#7FD6EC', 14);
    else if (S.combo < was) addText('Fazla blok, kombo düştü', '#FF8A78', 14);
    if (extra === 0) Sfx.optimal(); else if (lat >= 35) Sfx.perfect(S.combo);
    if (extra === 0 || lat >= 35) setMood('happy', 0.85);
    S.bonus += (lat + pts) * mult;
    const fever = S.combo === COMBO.length - 1;
    if (fever && !S.fever) { addText('Ateş modu!', '#FF7A3D', 24); Sfx.fever(); }
    S.fever = fever;
  }
  function autopilot() {
    const R = S.dist + G.CX + G.SW / 2, L = R - G.SW;
    for (let i = 0; i < S.segs.length; i++) {
      const p = S.segs[i];
      let need = null;
      if (p.kind === 'pit' && p.x > L - 1 && p.x - L < 40 && S.vy === 0 && S.segs[i + 1]) need = needBlocks(S.base, S.segs[i + 1].top, true);
      else if (p.kind !== 'pit' && p.x >= R - 1 && p.x - R < 40 && p.top < S.base - 0.5) need = needBlocks(S.base, p.top, false);
      if (need !== null) { for (let k = S.s; k < need; k++) tap(); return; }
    }
  }
  function crash(reason) {
    for (let i = 0; i < 18; i++) S.debris.push({ x: S.dist + G.CX, y: feet() - G.CH / 2, vx: rnd(-160, 160), vy: rnd(-220, 40), r: 0, vr: 0, life: 0.9, block: false, red: true });
    if (S.s > 0) { dropBlocks(S.s); S.s = 0; }
    S.shake = 0.45; Sfx.crash();
    if (S.tut) { S.tut.dead = 1.2; S.deathT = 0; S.fever = false; return; }
    finishRun(reason);
  }
  function finishRun(reason) {
    S.over = true; S.fever = false; S.reason = reason; S.endTimer = 1.5; Sfx.music(false);
    if (reason === 'time') {
      S.finale = 0; S.endTimer = 3.4; S.texts = []; S.drift = S.speed;
      addText(CITY ? 'Fırtına dindi!' : 'Fırtına dindi, sıfır kesinti!', '#FFD166', 26, 3.2);
    }
  }
  const CONFETTI = ['#FFD166', '#FF6B9A', '#7FD6EC', '#8BE38F', '#C3A6FF', '#FF9900'];
  function finale(dt) {
    S.finale += dt;
    S.drift *= Math.exp(-dt * 1.4);
    const R = S.dist + G.CX + G.SW / 2, L = R - G.SW;
    let room = Infinity, sup = Infinity;
    for (const p of S.segs) {
      if (p.kind === 'pit') continue;
      if (p.x < R && p.x + p.w > L) sup = Math.min(sup, p.top);
      else if (room === Infinity && p.x >= R - 1 && p.top < S.base - 0.5) room = p.x - R - 2;
    }
    S.dist += Math.max(0, Math.min(S.drift * dt, room));
    if (sup < Infinity && S.base < sup) { S.vy += G.G0 * dt; S.base = Math.min(sup, S.base + S.vy * dt); if (S.base === sup) S.vy = 0; }
    if (S.finale < 1.8 && Math.random() < dt * 34) {
      S.debris.push({ x: S.dist + rnd(0, G.W), y: S.viewTop - 10, vx: rnd(-30, 30), vy: rnd(40, 120), r: rnd(0, 6), vr: rnd(-8, 8), life: 2.6, conf: CONFETTI[Math.floor(Math.random() * CONFETTI.length)], g: 70 });
    }
  }

  function tick(dt) {
    S.anim += dt;
    if (S.tut) {
      if (S.tut.done) return;
      if (S.tut.dead > 0) { S.tut.dead -= dt; S.deathT += dt; if (S.tut.dead <= 0) respawn(); }
      else step(dt);
      return;
    }
    if (S.countdown > 0) {
      S.countdown -= dt;
      const n = Math.ceil(S.countdown / 0.8);
      if (n > 0 && n !== S.lastCount) { S.lastCount = n; Sfx.beep(false); hud.count.textContent = n; }
      if (S.countdown <= 0) { hud.count.classList.add('hidden'); addText(AUTO ? 'Otomatik pilot açık' : 'Başla! Dokun ve blok koy', '#FF9900', 24); Sfx.beep(true); Sfx.tempo(0); Sfx.music(true); }
    } else if (!S.over) step(dt);
    else { S.endTimer -= dt; S.deathT += dt; if (S.finale !== null) finale(dt); }
  }
  function loop(now) {
    const el = Math.min(0.25, Math.max(0, (now - last) / 1000)); last = now;
    const n = Math.max(1, Math.ceil(el * 60)), dt = el / n;
    for (let i = 0; i < n; i++) tick(dt);
    fx(el); render(); updateHud(); paintTut();
    if (S.tut && S.tut.done) {
      const cb = onEnd; onEnd = null; Sfx.music(false);
      tutUi.box.classList.add('hidden'); tutUi.view.classList.remove('tutorial');
      if (cb) cb({ tutorial: true });
      return;
    }
    if (S.over && S.endTimer <= 0) {
      if (onEnd) onEnd({ score: total(), duration: Math.round(S.t * 1000) / 1000, reason: S.reason, token: S.token });
      return;
    }
    raf = requestAnimationFrame(loop);
  }
  function paintTut() {
    const need = S.tut && !S.tut.dead && !S.tut.done ? S.tut.need : 0;
    const label = need > 1 ? `Dokun ×${need}` : need ? 'Dokun' : '';
    if (label === tapShown) return;
    tapShown = label; tutUi.tap.textContent = label; tutUi.tap.classList.toggle('hidden', !label);
  }
  function fx(dt) {
    S.renderFeet += (feet() - S.renderFeet) * Math.min(1, dt * 26);
    S.hop = Math.max(0, S.hop - dt * 6);
    S.moodT = Math.max(0, S.moodT - dt);
    S.shake = Math.max(0, S.shake - dt);
    for (const d of S.debris) { d.x += d.vx * dt; d.vy += (d.g || 900) * dt; d.y += d.vy * dt; d.r += d.vr * dt; d.life -= dt; }
    S.debris = S.debris.filter(d => d.life > 0);
    for (const t of S.texts) { t.y -= (t.max > 2 ? 12 : 38) * dt; t.life -= dt; }
    S.texts = S.texts.filter(t => t.life > 0);
    S.flash = Math.max(0, (S.flash || 0) - dt);
    if (S.fever && !S.over && Math.random() < dt * 40) {
      S.debris.push({ x: S.dist + G.CX - 24, y: S.renderFeet - G.CH / 2 + rnd(-6, 10), vx: rnd(-120, -60), vy: rnd(-60, 20), r: 0, vr: 0, life: 0.45, block: false, fire: true });
    }
    if (S.bolt) { S.bolt.life -= dt; if (S.bolt.life <= 0) S.bolt = null; }
    else if (S.finale === null && !S.tut && Math.random() < dt * (1.3 + S.level * 0.5)) {
      const x0 = rnd(20, G.W - 20), pts = [[x0, -20]];
      for (let y = 0; y < G.CEIL + 8; y += 14) pts.push([pts[pts.length - 1][0] + rnd(-12, 12), y]);
      S.bolt = { pts, life: 0.16 };
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (S && !S.over && S.countdown <= 0 && !(S.tut && S.tut.done)) Sfx.music(!document.hidden);
  });
  function updateHud() {
    hud.time.textContent = fmtTime(RULES.MAX_SEC - S.t);
    hud.time.parentElement.classList.toggle('hurry', !S.over && !S.tut && S.countdown <= 0 && RULES.MAX_SEC - S.t <= 10);
    hud.score.textContent = fmtScore(total());
    hud.combo.textContent = 'Kombo x' + COMBO[S.combo].toFixed(2);
    hud.speed.textContent = 'Hız x' + (S.speed / RULES.S0).toFixed(2);
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

  function render() {
    const cw = cv.width, ch = cv.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0d1520'; ctx.fillRect(0, 0, cw, ch);
    let sc = cw / G.W; if (G.H * sc > ch) sc = ch / G.H;
    const ox = (cw - G.W * sc) / 2, oy = ch - G.H * sc;
    S.viewTop = -oy / sc;
    const sh = S.shake > 0 ? S.shake * 18 : 0;
    ctx.setTransform(sc, 0, 0, sc, ox + rnd(-sh, sh) * sc, oy + rnd(-sh, sh) * sc);
    ctx.save(); ctx.beginPath(); ctx.rect(0, S.viewTop - 20, G.W, G.H - S.viewTop + 40); ctx.clip();
    const calm = S.finale === null ? 0 : Math.min(1, S.finale / 1.5);
    drawBg(); if (calm) drawDawn(calm);
    drawSegs(); drawSpeedLines(); drawStack(); drawDebris(); drawChar(); drawHangs(); drawRain(calm); drawStorm(calm); drawTexts();
    const head = feet() - G.CH;
    if (!S.over && head < G.CEIL + 50) { ctx.fillStyle = `rgba(209,50,18,${0.28 * (1 - (head - G.CEIL) / 50)})`; ctx.fillRect(0, S.viewTop, G.W, G.H - S.viewTop); }
    if (S.fever) {
      const a = 0.22 + 0.12 * Math.sin(S.anim * 8), cy = (G.H + S.viewTop) / 2;
      const vg = ctx.createRadialGradient(G.W / 2, cy, G.W * 0.45, G.W / 2, cy, G.H * 0.75);
      vg.addColorStop(0, 'rgba(255,122,61,0)'); vg.addColorStop(1, `rgba(255,122,61,${a})`);
      ctx.fillStyle = vg; ctx.fillRect(0, S.viewTop, G.W, G.H - S.viewTop);
    }
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.45})`; ctx.fillRect(0, S.viewTop, G.W, G.H - S.viewTop); }
    ctx.restore();
  }

  function drawDawn(k) {
    const top = S.viewTop, g = ctx.createLinearGradient(0, top, 0, G.H);
    g.addColorStop(0, `rgba(255,160,120,${0.12 * k})`); g.addColorStop(0.55, `rgba(255,190,140,${0.34 * k})`); g.addColorStop(1, `rgba(255,220,170,${0.2 * k})`);
    ctx.fillStyle = g; ctx.fillRect(0, top, G.W, G.H - top);
    const sx = 96, sy = 430 - 170 * k, sg = ctx.createRadialGradient(sx, sy, 8, sx, sy, 120);
    sg.addColorStop(0, `rgba(255,214,120,${0.6 * k})`); sg.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = sg; circle(sx, sy, 120);
    ctx.fillStyle = `rgba(255,224,140,${k})`; circle(sx, sy, 26);
  }
  function drawRain(calm) {
    if (S.level < 1 || calm >= 1) return;
    ctx.globalAlpha = 1 - calm;
    const n = S.level * 16, span = G.H - G.CEIL, path = new Path2D();
    for (let i = 0; i < n; i++) {
      const h = hash(i, 11, 5), sp = 520 + (h % 200);
      const y = G.CEIL + ((((h >>> 8) % 1000) / 1000 * span + S.anim * sp) % span);
      const x = ((((h % 1000) / 1000) * (G.W + 60) - S.anim * 180 - y * 0.25) % (G.W + 60) + G.W + 60) % (G.W + 60) - 30;
      path.moveTo(x, y); path.lineTo(x - 4, y + 12);
    }
    ctx.strokeStyle = CITY ? 'rgba(180,200,255,0.32)' : 'rgba(255,190,180,0.28)'; ctx.lineWidth = 1.2; ctx.stroke(path);
    ctx.globalAlpha = 1;
  }
  function drawSpeedLines() {
    if (S.over || S.countdown > 0) return;
    const n = 2 + S.level, path = new Path2D(), cy = S.renderFeet - G.CH / 2;
    for (let i = 0; i < n; i++) {
      const h = hash(i, Math.floor(S.anim * 12), 9), len = 18 + (h % 26) + S.level * 6;
      const x = G.CX - 30 - (h >>> 5) % 50, y = cy - 20 + ((h >>> 11) % 44);
      path.moveTo(x, y); path.lineTo(x - len, y);
    }
    ctx.strokeStyle = S.fever ? 'rgba(255,170,90,0.55)' : 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.stroke(path);
  }
  function drawMidClouds() {
    const w = 170, shift = S.dist * 0.4, first = Math.floor(shift / w);
    ctx.fillStyle = 'rgba(140,150,210,0.11)';
    for (let i = -1; i < G.W / w + 2; i++) {
      const h = hash(first + i, 3, 3);
      if (h % 3 === 0) continue;
      const x = i * w - (shift % w) + (h % 60), y = 190 + (h >>> 4) % 190, s = 0.8 + (h % 5) * 0.12;
      circle(x, y, 16 * s); circle(x + 18 * s, y - 8 * s, 20 * s); circle(x + 38 * s, y, 15 * s); ctx.fillRect(x, y, 38 * s, 15 * s);
    }
  }

  const hash = (a, b, c) => (((a * 73856093) ^ (b * 19349663) ^ (c * 83492791)) >>> 0);
  const BLDG = ['#34426C', '#3E3562', '#2D4B68', '#473A61', '#36526D', '#4A3F52'];
  const NEON = ['#FF6B9A', '#7FD6EC', '#FFD166', '#8BE38F', '#C3A6FF'];
  function drawBgCity() {
    const top = S.viewTop;
    const g = ctx.createLinearGradient(0, top, 0, G.H);
    g.addColorStop(0, '#11132E'); g.addColorStop(0.45, '#1D2A55'); g.addColorStop(1, '#33447A');
    ctx.fillStyle = g; ctx.fillRect(0, top, G.W, G.H - top);
    const span = G.W + 40;
    for (let i = 0; i < 46; i++) {
      const h = hash(i, 7, 3), s = h % 3 ? 1.2 : 2;
      const x = (((h % 1000) / 1000 * span - S.dist * 0.02) % span + span) % span - 20;
      const y = top + ((h >>> 10) % 1000) / 1000 * (G.H * 0.55 - top);
      ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(S.anim * 1.3 + i));
      ctx.fillStyle = '#fff'; ctx.fillRect(x, y, s, s);
    }
    ctx.globalAlpha = 1;
    const mx = 318, my = 150;
    const mg = ctx.createRadialGradient(mx, my, 10, mx, my, 70);
    mg.addColorStop(0, 'rgba(255,244,214,.22)'); mg.addColorStop(1, 'rgba(255,244,214,0)');
    ctx.globalAlpha = S.finale === null ? 1 : Math.max(0, 1 - S.finale / 1.2);
    ctx.fillStyle = mg; circle(mx, my, 70);
    ctx.fillStyle = '#F6EFD6'; circle(mx, my, 20);
    ctx.fillStyle = 'rgba(190,180,150,.35)'; circle(mx - 6, my - 4, 4); circle(mx + 7, my + 6, 3);
    ctx.globalAlpha = 1;

    for (const [k, par, col, win, baseH] of [[1, 0.12, '#1A2148', 'rgba(255,210,122,.32)', 150], [2, 0.25, '#222C58', 'rgba(255,210,122,.5)', 100]]) {
      const w = 56, shift = S.dist * par, first = Math.floor(shift / w), wins = new Path2D();
      ctx.fillStyle = col;
      for (let i = -1; i < G.W / w + 2; i++) {
        const idx = first + i, h = hash(idx, k, 1), bh = baseH + (h % 5) * 34, bw = w - 6 - (h % 3) * 6;
        const bx = i * w - (shift % w), by = G.H - bh;
        ctx.fillRect(bx, by, bw, bh);
        for (let r = 0; by + 10 + r * 16 < G.H - 6; r++) for (let c = 0; 6 + c * 12 < bw - 6; c++) {
          if (hash(idx, c, r + k * 50) % 5 === 0) wins.rect(bx + 6 + c * 12, by + 10 + r * 16, 4, 6);
        }
      }
      ctx.fillStyle = win; ctx.fill(wins);
    }
    drawMidClouds();
    const lg = ctx.createLinearGradient(0, G.H - 90, 0, G.H);
    lg.addColorStop(0, 'rgba(12,16,36,0)'); lg.addColorStop(1, 'rgba(12,16,36,.65)');
    ctx.fillStyle = lg; ctx.fillRect(0, G.H - 90, G.W, 90);
  }
  function needMarker(x, top, need) {
    ctx.fillStyle = 'rgba(0,161,201,0.9)';
    ctx.beginPath(); ctx.moveTo(x - 1, top + 6); ctx.lineTo(x - 9, top + 1); ctx.lineTo(x - 9, top + 11); ctx.closePath(); ctx.fill();
    ctx.font = `700 12px ${FONT}`; ctx.fillText('+' + need, x - 18, top + 10);
  }
  function drawSegsCity() {
    ctx.textAlign = 'center';
    let prevTop = null, pitFrom = null;
    for (const p of S.segs) {
      const x = p.x - S.dist;
      if (x > G.W + 10 || x + p.w < -10) { [prevTop, pitFrom] = p.kind === 'pit' ? [null, prevTop] : [p.top, null]; continue; }
      if (p.kind === 'pit') {
        const lx = x + p.w / 2, lg = ctx.createRadialGradient(lx, G.H, 2, lx, G.H, 44);
        lg.addColorStop(0, 'rgba(255,200,110,.45)'); lg.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.fillStyle = lg; ctx.fillRect(x, G.H - 44, p.w, 44);
        pitFrom = prevTop; prevTop = null; continue;
      }
      ctx.fillStyle = BLDG[p.id % BLDG.length]; ctx.fillRect(x, p.top, p.w, G.H - p.top);
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x + p.w * 0.62, p.top, p.w * 0.38, G.H - p.top);
      const lit = new Path2D(), glow = new Path2D(), cool = new Path2D(), dark = new Path2D();
      for (let r = 0, wy = p.top + 36; wy < G.H; r++, wy += 22) {
        for (let c = 0, wx = x + 8; wx < x + p.w - 10; c++, wx += 16) {
          const h = hash(p.id, c, r) % 10;
          if (h < 5) { lit.rect(wx, wy, 8, 11); glow.rect(wx - 3, wy - 3, 14, 17); } else (h < 6 ? cool : dark).rect(wx, wy, 8, 11);
        }
      }
      ctx.fillStyle = 'rgba(255,200,110,0.13)'; ctx.fill(glow);
      ctx.fillStyle = '#FFD27A'; ctx.fill(lit);
      ctx.fillStyle = '#9FD8FF'; ctx.fill(cool);
      ctx.fillStyle = 'rgba(10,14,32,.55)'; ctx.fill(dark);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x, p.top + 6, p.w, 5);
      ctx.fillStyle = '#1B2140'; ctx.fillRect(x - 2, p.top, p.w + 4, 6);
      ctx.fillStyle = '#F4B860'; ctx.fillRect(x - 2, p.top, p.w + 4, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x - 2, p.top, p.w + 4, 1);
      const neon = NEON[p.id % NEON.length];
      ctx.font = `700 12px ${FONT}`;
      const tw = ctx.measureText(p.label).width + 14;
      ctx.fillStyle = 'rgba(12,16,32,.88)'; rr(x + p.w / 2 - tw / 2, p.top + 11, tw, 18, 4); ctx.fill();
      ctx.strokeStyle = neon; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.shadowColor = neon; ctx.shadowBlur = 8; ctx.fillStyle = neon;
      ctx.fillText(p.label, x + p.w / 2, p.top + 24.5); ctx.shadowBlur = 0;
      if (prevTop !== null && p.top < prevTop) needMarker(x, p.top, needBlocks(prevTop, p.top, false));
      else if (pitFrom !== null) needMarker(x, p.top, needBlocks(pitFrom, p.top, true));
      prevTop = p.top; pitFrom = null;
    }
  }
  function drawHangsCity() {
    for (const p of S.segs) {
      if (!p.hang) continue;
      const x = p.hang.x - S.dist, top = S.viewTop - 20, b = p.hang.bottom, cx = x + p.hang.w / 2;
      if (x > G.W + 20 || x + p.hang.w < -20) continue;
      const g = ctx.createLinearGradient(0, top, 0, b);
      g.addColorStop(0, '#26223F'); g.addColorStop(1, '#4A4470');
      ctx.fillStyle = g; ctx.fillRect(x + 3, top, p.hang.w - 6, b - top - 10);
      ctx.fillStyle = '#4F4977'; circle(cx - 9, b - 11, 10); circle(cx + 9, b - 11, 10); circle(cx, b - 15, 12);
      ctx.fillStyle = '#5C5688'; circle(cx - 4, b - 20, 6);
      if ((Math.floor(S.anim * 4) + p.id) % 5 < 2) {
        ctx.strokeStyle = '#FFE36E'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath();
        ctx.moveTo(cx + 3, b - 48); ctx.lineTo(cx - 3, b - 38); ctx.lineTo(cx + 3, b - 38); ctx.lineTo(cx - 2, b - 28); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; oval(cx - 6, b - 12, 3.2, 2.6); ctx.fill(); oval(cx + 6, b - 12, 3.2, 2.6); ctx.fill();
      ctx.fillStyle = '#16202E'; circle(cx - 5.5, b - 11.5, 1.5); circle(cx + 5.5, b - 11.5, 1.5);
      ctx.strokeStyle = '#16202E'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath();
      ctx.moveTo(cx - 10, b - 18); ctx.lineTo(cx - 3, b - 15.5); ctx.moveTo(cx + 10, b - 18); ctx.lineTo(cx + 3, b - 15.5); ctx.stroke();
    }
  }

  function drawBg() {
    if (CITY) return drawBgCity();
    const top = S.viewTop;
    const g = ctx.createLinearGradient(0, top, 0, G.H);
    g.addColorStop(0, '#1b1426'); g.addColorStop(0.3, '#18233a'); g.addColorStop(1, '#232F3E');
    ctx.fillStyle = g; ctx.fillRect(0, top, G.W, G.H - top);
    const span = 90, shift = S.dist * 0.15, base = Math.floor(shift / span);
    ctx.fillStyle = 'rgba(0,161,201,0.07)';
    for (let i = -1; i < G.W / span + 2; i++) {
      const idx = base + i, h = 120 + ((idx * 9301 + 49297) % 233280) % 4 * 45;
      ctx.fillRect(i * span - (shift % span) + 10, G.H - h - 40, span - 26, h + 40);
    }
    ctx.strokeStyle = 'rgba(0,161,201,0.06)'; ctx.lineWidth = 1; ctx.beginPath();
    const off = -(S.dist % G.T);
    for (let x = off; x < G.W; x += G.T) { ctx.moveTo(x, G.CEIL); ctx.lineTo(x, G.H); }
    for (let y = G.H; y > G.CEIL; y -= G.T) { ctx.moveTo(0, y); ctx.lineTo(G.W, y); }
    ctx.stroke();
    const lg = ctx.createLinearGradient(0, G.H - 80, 0, G.H);
    lg.addColorStop(0, 'rgba(209,50,18,0)'); lg.addColorStop(1, 'rgba(209,50,18,0.6)');
    ctx.fillStyle = lg; ctx.fillRect(0, G.H - 80, G.W, 80);
  }
  function drawSegs() {
    if (CITY) return drawSegsCity();
    ctx.textAlign = 'center';
    let prevTop = null, pitFrom = null;
    for (const p of S.segs) {
      const x = p.x - S.dist;
      if (x > G.W + 10 || x + p.w < -10) { [prevTop, pitFrom] = p.kind === 'pit' ? [null, prevTop] : [p.top, null]; continue; }
      if (p.kind === 'pit') {
        ctx.fillStyle = 'rgba(255,130,110,0.7)'; ctx.font = `600 10px ${FONT}`; ctx.fillText('DOWNTIME', x + p.w / 2, G.H - 12);
        pitFrom = prevTop; prevTop = null; continue;
      }
      const g = ctx.createLinearGradient(x, 0, x + p.w, 0);
      g.addColorStop(0, '#2d3d55'); g.addColorStop(1, '#1b2637');
      ctx.fillStyle = g; ctx.fillRect(x, p.top, p.w, G.H - p.top);
      ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.beginPath();
      for (let cx = x + G.T; cx < x + p.w; cx += G.T) { ctx.moveTo(cx, p.top + 4); ctx.lineTo(cx, G.H); }
      for (let cy = p.top + G.T; cy < G.H; cy += G.T) { ctx.moveTo(x, cy); ctx.lineTo(x + p.w, cy); }
      ctx.stroke();
      for (let cy = p.top + G.T, n = 0; cy < G.H; cy += G.T, n++) {
        ctx.fillStyle = (Math.floor(S.anim * 3) + n + p.id) % 3 ? '#36e06a' : '#0f4d1c'; ctx.fillRect(x + 6, cy + 12, 3, 3);
        ctx.fillStyle = '#FF9900'; ctx.fillRect(x + 12, cy + 12, 3, 3);
      }
      ctx.strokeStyle = '#41556f'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, p.top + 0.5, p.w - 1, G.H - p.top);
      ctx.fillStyle = '#FF9900'; ctx.fillRect(x, p.top, p.w, 4);
      ctx.font = `700 13px ${FONT}`;
      const tw = ctx.measureText(p.label).width + 16;
      ctx.fillStyle = 'rgba(255,153,0,0.16)'; rr(x + p.w / 2 - tw / 2, p.top + 9, tw, 18, 6); ctx.fill();
      ctx.fillStyle = '#FF9900'; ctx.fillText(p.label, x + p.w / 2, p.top + 22);
      if (prevTop !== null && p.top < prevTop) needMarker(x, p.top, needBlocks(prevTop, p.top, false));
      else if (pitFrom !== null) needMarker(x, p.top, needBlocks(pitFrom, p.top, true));
      prevTop = p.top; pitFrom = null;
    }
  }
  function drawHangs() {
    if (CITY) return drawHangsCity();
    for (const p of S.segs) {
      if (!p.hang) continue;
      const x = p.hang.x - S.dist, top = S.viewTop - 20;
      if (x > G.W || x + p.hang.w < 0) continue;
      const g = ctx.createLinearGradient(0, top, 0, p.hang.bottom);
      g.addColorStop(0, '#3a0a10'); g.addColorStop(1, '#8a1a22');
      ctx.fillStyle = g; ctx.fillRect(x, top, p.hang.w, p.hang.bottom - top);
      ctx.strokeStyle = '#ff6a50'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, top, p.hang.w - 1, p.hang.bottom - top - 0.5);
      ctx.strokeStyle = '#FFE9B0'; ctx.lineWidth = 2; ctx.beginPath();
      const b = p.hang.bottom;
      ctx.moveTo(x + 18, b - 34); ctx.lineTo(x + 11, b - 20); ctx.lineTo(x + 19, b - 20); ctx.lineTo(x + 12, b - 6); ctx.stroke();
      ctx.fillStyle = '#ff6a50'; ctx.fillRect(x, b - 4, p.hang.w, 4);
    }
  }
  function cloudBlock(x, y, w, h) {
    ctx.fillStyle = '#00A1C9'; rr(x, y, w, h, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; rr(x + 2, y + 2, w - 4, 6, 3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    circle(x + w / 2 - 5, y + h / 2 + 2, 4); circle(x + w / 2 + 1, y + h / 2 - 1, 5); circle(x + w / 2 + 7, y + h / 2 + 2, 4);
  }
  function drawStack() {
    for (let i = 0; i < S.s; i++) cloudBlock(G.CX - 16, S.renderFeet + i * G.T + 1, 32, G.T - 2);
  }
  function drawDebris() {
    for (const d of S.debris) {
      ctx.globalAlpha = Math.max(0, Math.min(1, d.life));
      const x = d.x - S.dist;
      if (d.block) { ctx.save(); ctx.translate(x, d.y); ctx.rotate(d.r); cloudBlock(-16, -15, 32, 30); ctx.restore(); }
      else if (d.conf) { ctx.save(); ctx.translate(x, d.y); ctx.rotate(d.r); ctx.fillStyle = d.conf; ctx.fillRect(-3.5, -2, 7, 4); ctx.restore(); }
      else if (d.fire) { ctx.fillStyle = d.life > 0.25 ? '#FFD166' : '#FF6A2E'; circle(x, d.y, 1.5 + d.life * 5); }
      else { ctx.fillStyle = d.red ? '#ff5a3c' : '#bfefff'; circle(x, d.y, 2.5); }
    }
    ctx.globalAlpha = 1;
  }

  const BODY = [[0, -5, 14.5], [-10, 4, 11.5], [10, 4, 11.5], [0, 9, 11.5], [-16, 9, 6.5], [16, 9, 6.5]];
  const INK = '#16202E';
  function star(x, y, r, rot = 0) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = rot - Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath();
  }
  function oval(x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
  function danger() {
    const head = feet() - G.CH;
    if (head - G.CEIL < 64) return true;
    const L = S.dist + G.CX - G.SW / 2;
    return S.segs.some(p => p.hang && p.hang.x + p.hang.w > L && p.hang.x - (L + G.SW) < 96 && head - p.hang.bottom < 44);
  }
  function mood() {
    if (S.over) return S.reason === 'time' ? 'happy' : 'dizzy';
    if (S.tut && S.tut.dead > 0) return 'dizzy';
    if (S.moodT > 0) return S.mood;
    return S.countdown > 0 ? 'normal' : danger() ? 'scared' : 'normal';
  }
  const setMood = (m, t) => { S.mood = m; S.moodT = t; };

  function drawChar() {
    const m = mood(), dizzy = m === 'dizzy';
    let alpha = 1, drop = 0, rot = 0;
    if (dizzy) {
      rot = Math.sin(S.deathT * 9) * 0.22;
      if (S.deathT > 0.55) { const k = S.deathT - 0.55; drop = k * k * 420; rot += k * 5; alpha = Math.max(0, 1 - k * 1.6); }
    }
    if (alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(G.CX, S.renderFeet - G.CH / 2 - 2 - S.hop * 7 + drop); ctx.rotate(rot);
    if (!dizzy) ctx.scale(1 - S.hop * 0.08, 1 + S.hop * 0.1);

    const w = S.anim * (8 + S.speed / 40), a1 = Math.sin(w) * 4, a2 = Math.sin(w + 1.3) * 3;
    const cg = ctx.createLinearGradient(0, -10, -36, 14);
    if (S.fever) { const f = Math.sin(S.anim * 20) * 0.5 + 0.5; cg.addColorStop(0, '#FFE066'); cg.addColorStop(0.5 + f * 0.2, '#FF8A2E'); cg.addColorStop(1, '#E8361C'); }
    else { cg.addColorStop(0, '#FFB23D'); cg.addColorStop(1, '#E37F00'); }
    ctx.fillStyle = cg; ctx.beginPath(); ctx.moveTo(-2, -10);
    ctx.bezierCurveTo(-16, -12 + a2, -28, -4 + a1, -38, 8 + a1);
    ctx.lineTo(-30, 10 + a1 * 0.8); ctx.lineTo(-33, 15 + a2);
    ctx.bezierCurveTo(-22, 14 + a2 * 0.5, -10, 10, -1, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(150,70,0,0.35)'; ctx.beginPath(); ctx.moveTo(-6, -6);
    ctx.bezierCurveTo(-16, -4 + a2, -24, 2 + a1, -30, 10 + a1 * 0.8); ctx.bezierCurveTo(-20, 8, -12, 6, -5, 3); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#0089AE'; BODY.forEach(([x, y, r]) => circle(x, y, r + 2.4));
    const bg = ctx.createRadialGradient(-6, -12, 2, 0, 2, 30);
    bg.addColorStop(0, '#FFFFFF'); bg.addColorStop(0.55, '#F2FAFF'); bg.addColorStop(1, '#C9E6F5');
    ctx.fillStyle = bg; BODY.forEach(([x, y, r]) => circle(x, y, r));
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; oval(-7, -13, 4.5, 2.6, -0.5); ctx.fill();

    const EX = [-5.5, 6.5], EY = -2;
    ctx.lineCap = 'round';
    if (m === 'happy') {
      ctx.fillStyle = '#FFB020'; ctx.strokeStyle = '#B85F00'; ctx.lineWidth = 0.9;
      EX.forEach(x => { star(x, EY, 4.8, S.anim * 2); ctx.fill(); ctx.stroke(); });
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(-4, 4); ctx.quadraticCurveTo(0.5, 12.5, 5, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#FF7A90'; oval(0.5, 7.4, 2.2, 1.3); ctx.fill();
    } else if (m === 'scared') {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
      EX.forEach(x => { oval(x, EY, 3.8, 4.8); ctx.fill(); ctx.stroke(); });
      ctx.fillStyle = INK; EX.forEach(x => circle(x + 0.6, EY - 0.4, 1.6));
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-9.5, -9); ctx.lineTo(-3, -11); ctx.moveTo(4, -11); ctx.lineTo(10.5, -9); ctx.stroke();
      oval(0.5, 6.2, 2, 2.6); ctx.fill();
      const sy = -12 + (S.anim * 18) % 8;
      ctx.fillStyle = '#7FD6EC'; ctx.beginPath(); ctx.moveTo(16, sy - 4.5);
      ctx.quadraticCurveTo(19, sy + 1, 16, sy + 2.6); ctx.quadraticCurveTo(13, sy + 1, 16, sy - 4.5); ctx.fill();
    } else if (dizzy) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      EX.forEach(x => { ctx.beginPath(); ctx.moveTo(x - 2.6, EY - 2.6); ctx.lineTo(x + 2.6, EY + 2.6); ctx.moveTo(x + 2.6, EY - 2.6); ctx.lineTo(x - 2.6, EY + 2.6); ctx.stroke(); });
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-4, 6); ctx.quadraticCurveTo(-2, 4, 0, 6); ctx.quadraticCurveTo(2, 8, 4, 6); ctx.stroke();
      ctx.fillStyle = '#FFD166';
      for (let k = 0; k < 3; k++) { const a = S.deathT * 7 + k * 2.094; star(Math.cos(a) * 15, -23 + Math.sin(a) * 4, 3.4, a); ctx.fill(); }
    } else {
      ctx.fillStyle = INK; EX.forEach(x => { oval(x, EY, 3.2, 4); ctx.fill(); });
      ctx.fillStyle = '#fff'; EX.forEach(x => { circle(x - 1, EY - 1.6, 1.3); circle(x + 1.2, EY + 1.4, 0.6); });
      ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0.5, 3, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }
    if (!dizzy) {
      ctx.fillStyle = m === 'happy' ? 'rgba(255,110,140,0.75)' : 'rgba(255,120,150,0.5)';
      oval(-11.5, 4, 3, 2); ctx.fill(); oval(12.5, 4, 3, 2); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }

  const STORM = CITY
    ? { a: '#0E0F22', b: '#3A3560', p1: '#46416C', p2: '#524C7C', flash: '200,200,255', glow: '#9C8CFF', label: 'rgba(225,220,255,0.85)' }
    : { a: '#12050a', b: '#5c0e14', p1: '#6e1118', p2: '#84161e', flash: '255,80,80', glow: '#ff4d4d', label: 'rgba(255,210,200,0.8)' };
  function drawStorm(calm) {
    if (calm >= 1) return;
    ctx.save(); ctx.globalAlpha = 1 - calm * 0.7; ctx.translate(0, -calm * (G.CEIL - S.viewTop + 70));
    const top = S.viewTop - 20, b = G.CEIL;
    const g = ctx.createLinearGradient(0, top, 0, b);
    g.addColorStop(0, STORM.a); g.addColorStop(1, STORM.b);
    ctx.fillStyle = g; ctx.fillRect(0, top, G.W, b - top);
    for (let i = 0; i < 13; i++) {
      const x = ((i * 37 - S.anim * 28) % (G.W + 60) + G.W + 60) % (G.W + 60) - 30;
      ctx.fillStyle = i % 2 ? STORM.p1 : STORM.p2;
      circle(x, b - 4 + Math.sin(S.anim * 2 + i) * 3, 16 + (i % 3) * 6);
    }
    if (S.bolt) {
      ctx.fillStyle = `rgba(${STORM.flash},${S.bolt.life * 0.9})`; ctx.fillRect(0, top, G.W, b - top + 12);
      ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 2.5; ctx.shadowColor = STORM.glow; ctx.shadowBlur = 14;
      ctx.beginPath(); S.bolt.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = STORM.label; ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(TH.t.storm, G.W / 2, b - 8);
    ctx.restore();
  }
  function drawTexts() {
    ctx.textAlign = 'center';
    for (const t of S.texts) {
      ctx.globalAlpha = Math.min(1, t.life * 1.5);
      ctx.font = `800 ${t.size + 2}px ${FONT}`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(13,21,32,0.85)';
      const half = ctx.measureText(t.text).width / 2 + 8;
      const x = Math.min(G.W - half, Math.max(half, t.x - S.dist));
      const age = t.max - t.life, k = age < 0.12 ? 0.5 + age / 0.12 * 0.65 : age < 0.22 ? 1.15 - (age - 0.12) : 1;
      ctx.save(); ctx.translate(x, t.y); ctx.scale(k, k);
      ctx.strokeText(t.text, 0, 0); ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  const down = e => { e.preventDefault(); Sfx.unlock(); tap(); };
  $('#tut-skip').addEventListener('click', () => { if (S && S.tut) S.tut.done = true; });
  cv.addEventListener('touchstart', down, { passive: false });
  cv.addEventListener('mousedown', down);
  window.addEventListener('keydown', e => { if ((e.code === 'Space' || e.code === 'ArrowUp') && !e.repeat && S && !S.over) { e.preventDefault(); tap(); } });
  cv.addEventListener('contextmenu', e => e.preventDefault());

  function paintMute() {
    hud.mute.querySelector('use').setAttribute('href', Sfx.muted ? '#i-vol-x' : '#i-vol');
    hud.mute.setAttribute('aria-label', Sfx.muted ? 'Sesi aç' : 'Sesi kapat');
  }
  hud.mute.addEventListener('click', () => { Sfx.toggle(); paintMute(); });
  paintMute();

  function run() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop); }
  return {
    start(token, livesLeft, best, cb) {
      onEnd = cb; resize(); newRun(token, livesLeft, best || 0);
      hud.lives.textContent = `Deneme ${RULES.MAX_LIVES - livesLeft}/${RULES.MAX_LIVES}`;
      hud.count.textContent = '3'; hud.count.classList.remove('hidden');
      run();
    },
    tutorial(cb) {
      onEnd = cb; resize(); newTutorial();
      hud.count.classList.add('hidden'); tutUi.view.classList.add('tutorial'); tutUi.box.classList.remove('hidden');
      showTip(); Sfx.tempo(0); Sfx.music(true);
      run();
    },
  };
})();
