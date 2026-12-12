'use strict';

const LOCAL_KEY = 'cj_local_db_v1';
const bus = {
  listeners: [],
  bc: (() => { try { return 'BroadcastChannel' in window ? new BroadcastChannel('cloud-jumper') : null; } catch (e) { return null; } })(),
  emit() { if (this.bc) this.bc.postMessage('changed'); },
  on(fn) { this.listeners.push(fn); },
  fire() { this.listeners.forEach(f => f()); },
};
if (bus.bc) bus.bc.onmessage = () => bus.fire();
else window.addEventListener('storage', e => { if (e.key === LOCAL_KEY) bus.fire(); });

const LocalServer = (() => {
  const now = () => Date.now();
  const save = db => localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  function load() {
    try { const d = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (d && d.event && d.players && d.bans) return d; } catch (e) { }
    const d = { event: { pin: randPin(), status: 'waiting', round: 1 }, players: {}, bans: {} };
    save(d); return d;
  }
  const fail = (msg, code) => { throw new ApiError(msg, code); };
  const pub = p => ({ uuid: p.uuid, name: p.name, best: p.best, attempts: p.attempts, lives: RULES.MAX_LIVES - p.attempts });
  const needUuid = u => (UUID_RE.test(u || '') ? u : fail('Geçersiz oyuncu kimliği', 'bad_request'));
  const needHost = k => { if (k !== CONFIG.HOST_PASSWORD) fail('Host şifresi hatalı', 'forbidden'); };
  const notBanned = (db, u) => { if (db.bans[u]) fail('Bu cihaz etkinlikten çıkarıldı', 'banned'); };

  const H = {
    state(db, r) {
      const u = UUID_RE.test(r.uuid || '') ? r.uuid : null;
      const banned = !!(u && db.bans[u]);
      const p = u && !banned ? db.players[u] : null;
      return { event: { status: db.event.status, round: db.event.round }, me: p ? pub(p) : null, banned, count: Object.keys(db.players).length };
    },
    join(db, r) {
      const u = needUuid(r.uuid); notBanned(db, u);
      if (String(r.pin || '') !== db.event.pin) fail('PIN kodu hatalı', 'bad_pin');
      const c = cleanName(r.name); if (!c) fail('İsim 2-20 karakter olmalı', 'bad_name');
      if (!db.players[u]) db.players[u] = { uuid: u, name: c.name, best: 0, bestAt: 0, lastScore: 0, attempts: 0, runToken: null, runStarted: 0, createdAt: now() };
      const p = db.players[u];

      p.device = cleanDevice(r.device); p.ua = navigator.userAgent.slice(0, 400); p.ip = null;
      return { me: pub(p), renamed: c.replaced && p.name === c.name };
    },
    start_run(db, r) {
      const u = needUuid(r.uuid); notBanned(db, u);
      if (db.event.status !== 'running') fail('Oyun şu an aktif değil', 'not_running');
      const p = db.players[u]; if (!p) fail('Önce oyuna katılmalısın', 'not_joined');
      if (p.attempts >= RULES.MAX_LIVES) fail('Deneme hakkın kalmadı', 'no_lives');
      p.attempts++; p.runToken = randHex(32); p.runStarted = now();
      return { token: p.runToken, lives: RULES.MAX_LIVES - p.attempts };
    },
    submit(db, r) {
      const u = needUuid(r.uuid); notBanned(db, u);
      const p = db.players[u]; if (!p) fail('Oyuncu kaydı bulunamadı (etkinlik sıfırlanmış olabilir)', 'not_joined');
      if (!p.runToken || p.runToken !== r.token) fail('Geçersiz veya kullanılmış oyun oturumu', 'bad_run');
      p.runToken = null;
      const score = Number(r.score), dur = Number(r.duration);
      const why = validateRun(score, dur, (now() - p.runStarted) / 1000);
      if (why) fail(why, 'rejected');
      const s = Math.round(score * 1000) / 1000;
      p.lastScore = s;
      if (s > p.best) { p.best = s; p.bestAt = now(); }
      return { me: pub(p) };
    },
    host_state(db, r) {
      needHost(r.key);
      const players = Object.values(db.players)
        .map(p => ({ ...pub(p), bestAt: p.bestAt, lastScore: p.lastScore, joinedAt: p.createdAt, ip: p.ip || null, ua: p.ua || '', device: p.device || {} }))
        .sort((a, b) => b.best - a.best || a.bestAt - b.bestAt);
      const banned = Object.entries(db.bans).map(([uuid, b]) => ({ uuid, name: b.name, at: b.at })).sort((a, b) => b.at - a.at);
      return { event: { ...db.event }, players, banned };
    },
    host_action(db, r) {
      needHost(r.key);
      switch (r.op) {
        case 'start': db.event.status = 'running'; break;
        case 'stop': db.event.status = 'stopped'; break;
        case 'reset': db.players = {}; db.event = { pin: randPin(), status: 'waiting', round: db.event.round + 1 }; break;
        case 'rename': {
          const p = db.players[needUuid(r.uuid)]; if (!p) fail('Oyuncu bulunamadı', 'not_found');
          const c = cleanName(r.name); if (!c) fail('İsim 2-20 karakter olmalı', 'bad_name');
          p.name = c.name; break;
        }
        case 'ban': {
          const u = needUuid(r.uuid);
          db.bans[u] = { name: db.players[u] ? db.players[u].name : '?', at: now() };
          delete db.players[u]; break;
        }
        case 'unban': {
          const u = needUuid(r.uuid);
          if (!db.bans[u]) fail('Bu cihaz zaten banlı değil', 'not_found');
          delete db.bans[u]; break;
        }
        default: fail('Bilinmeyen işlem', 'bad_request');
      }
      return {};
    },
  };
  const MUTATING = new Set(['join', 'start_run', 'submit', 'host_action']);
  return {
    call(action, data) {
      const h = H[action];
      if (!h) return Promise.reject(new ApiError('Bilinmeyen işlem', 'bad_request'));
      const db = load();
      try { return Promise.resolve({ ok: true, ...h(db, data || {}) }); }
      catch (e) { return Promise.reject(e); }
      finally { if (MUTATING.has(action)) { save(db); bus.emit(); } }
    },
  };
})();

async function api(action, data = {}, { retries = 0 } = {}) {
  if (!CONFIG.USE_DATABASE) return LocalServer.call(action, data);
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(`${CONFIG.API_URL}?action=${encodeURIComponent(action)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), cache: 'no-store',
        signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
      });
      let j = null; try { j = await res.json(); } catch (e) { }
      if (!j) throw new ApiError(`Sunucu hatası (${res.status})`, 'server');
      if (!j.ok) throw new ApiError(j.error || 'Hata', j.code);
      return j;
    } catch (e) {
      const retryable = !(e instanceof ApiError) || e.code === 'server';
      if (!retryable || i >= retries) throw e instanceof ApiError ? e : new ApiError('Bağlantı hatası, internetini kontrol et', 'network');
      await new Promise(r => setTimeout(r, 700 * (i + 1) + Math.random() * 600));
    }
  }
}
