'use strict';

document.querySelectorAll('#v-lobby .how').forEach((el, i) => {
  el.querySelector('b').textContent = TH.how[i][0]; el.querySelector('p').textContent = TH.how[i][1];
});

const REASONS = TH.reasons;

const Player = (() => {

  const idStore = CONFIG.USE_DATABASE ? localStorage : sessionStorage;
  const st = { uuid: null, me: null, status: 'waiting', inGame: false, wasJoined: false, view: null };

  function show(v) { document.querySelectorAll('#app .view').forEach(e => e.classList.toggle('active', e.id === 'v-' + v)); st.view = v; $('#hostBtn').classList.toggle('hidden', v !== 'join'); }

  function renderLobby() {
    const me = st.me; if (!me) return;
    $('#l-name').textContent = me.name;
    $('#l-code').textContent = deviceCode(me.uuid);
    $('#l-best').textContent = fmtScore(me.best);
    $('#l-lives').innerHTML = lifeClouds(me.lives); $('#l-lives').setAttribute('aria-label', `Kalan deneme hakkı: ${me.lives}`);
    const btn = $('#btn-play'), s = $('#l-status');
    const [cls, text] = me.lives <= 0 ? ['done', 'Tüm hakların bitti. Sıralamanı sahnedeki ekrandan takip et.']
      : st.status === 'running' ? ['running', 'Oyun açık. Hazırsan başla.']
      : st.status === 'stopped' ? ['stopped', 'Oyun host tarafından durduruldu.']
      : ['waiting', 'Host oyunu başlatmayı bekliyor…'];
    s.innerHTML = `<i class="dot ${cls}"></i><span>${text}</span>`;
    btn.disabled = cls !== 'running';
    btn.querySelector('span').textContent = me.lives > 0 ? 'Oyna' : 'Hakların bitti';
  }

  async function refresh() {
    if (st.inGame) return;
    try {
      const s = await api('state', { uuid: st.uuid });
      st.status = s.event.status;
      const cnt = $('#j-count');
      if (s.count > 0) { cnt.querySelector('span').textContent = `${s.count} kişi yarışta`; cnt.classList.remove('hidden'); }
      else cnt.classList.add('hidden');
      if (s.banned) { show('banned'); return; }
      if (!s.me) {
        if (st.wasJoined) toast('Etkinlik sıfırlandı. Yeni PIN ile tekrar katıl.', 'warn');
        st.wasJoined = false; st.me = null;
        if (st.view !== 'join') show('join');
        return;
      }
      st.me = s.me; st.wasJoined = true; renderLobby();
      if (st.view !== 'lobby') show('lobby');
    } catch (e) { toast(e.message, 'err'); if (!st.view) show('join'); }
  }

  const Buddy = (() => {
    const art = $('#j-mascot'), bubble = $('#j-bubble');
    let moodTimer = 0, last = bubble.textContent;
    function say(text, mood = 'normal', hold = 0) {
      if (text !== last) { last = text; bubble.textContent = text; bubble.classList.remove('say'); void bubble.offsetWidth; bubble.classList.add('say'); }
      clearTimeout(moodTimer); art.dataset.mood = mood;
      if (hold) moodTimer = setTimeout(() => { art.dataset.mood = 'normal'; }, hold);
    }
    return { say, look: dir => { art.dataset.look = dir; } };
  })();
  function guide(focus) {
    const raw = $('#j-name').value.trim(), c = cleanName(raw), pin = $('#j-pin').value;
    const ready = !!(c && !c.replaced && pin.length === 4);
    $('#j-btn').classList.toggle('ready', ready);
    if (!raw) return Buddy.say('Selam! Önce adını yazar mısın?');
    if (!c) return Buddy.say('Biraz daha uzun bir isim yaz, en az 2 harf.');
    if (c.replaced) return Buddy.say('Bu isim sahnede pek hoş durmaz. Başka bir şey dene.', 'scared');
    const first = c.name.split(' ')[0];
    if (ready) return Buddy.say(`Hazırız ${first}! Yarışmaya katıl'a bas.`, 'happy');
    if (focus === 'pin' || pin) return Buddy.say(`Süper ${first}! Şimdi sahnedeki 4 haneli PIN'i gir.`);
    Buddy.say(`Memnun oldum, ${first}!`, 'happy', 900);
  }
  function pinFail(text) {
    Buddy.say(text, 'scared', 2600);
    const box = $('#pin-box'); box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
  }

  async function join(ev) {
    ev.preventDefault();
    const name = $('#j-name').value, pin = $('#j-pin').value.trim(), c = cleanName(name);
    if (!c) { Buddy.say('Önce adını yaz. Sahnede seni bu isimle tanıyacağız.', 'scared', 2000); return $('#j-name').focus(); }
    if (!/^\d{4}$/.test(pin)) { pinFail('PIN 4 haneli olmalı. Sahnedeki büyük ekrana bak.'); return $('#j-pin').focus(); }
    const btn = $('#j-btn'); btn.disabled = true;
    try {
      const r = await api('join', { uuid: st.uuid, name, pin, device: await deviceInfo() }, { retries: 2 });
      if (r.renamed) toast(`Uygunsuz isim tespit edildi. Adın "${r.me.name}" olarak değiştirildi.`, 'warn', 5000);
      st.me = r.me; st.wasJoined = true;
      await refresh();
    } catch (e) {
      if (e.code === 'banned') show('banned');
      else if (e.code === 'bad_pin') pinFail('Bu PIN tutmadı. Sahnedeki ekrana bir daha bak.');
      else if (e.code === 'bad_name') Buddy.say(e.message, 'scared', 2400);
      else toast(e.message, 'err');
    } finally { btn.disabled = false; }
  }

  const TUT_KEY = 'cj_tutorial_done';
  function tutorial(thenPlay) {
    Sfx.unlock();
    st.inGame = true; $('#over').classList.add('hidden'); show('game');
    Game.tutorial(() => {
      localStorage.setItem(TUT_KEY, '1'); st.inGame = false;
      if (thenPlay) play();
      else { show(st.me ? 'lobby' : 'join'); refresh(); }
    });
  }

  async function play() {
    Sfx.unlock();
    if (!localStorage.getItem(TUT_KEY)) return tutorial(true);
    const btn = $('#btn-play'); btn.disabled = true;
    try {
      const req = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
      const r = await api('start_run', { uuid: st.uuid, req }, { retries: 2 });
      st.inGame = true; $('#over').classList.add('hidden'); show('game');
      Game.start(r.token, r.lives, st.me ? st.me.best : 0, onGameEnd);
    } catch (e) {
      toast(e.message, 'err');
      if (e.code === 'banned') show('banned');
      st.inGame = false; refresh();
    } finally { btn.disabled = false; }
  }

  async function onGameEnd(res) {
    const [title, reason, ic] = REASONS[res.reason] || REASONS.wall;
    $('#o-title').textContent = title; $('#o-reason').textContent = reason;
    $('#o-ic').className = 'tile ' + (res.reason === 'time' ? 'green' : 'red'); $('#o-ic').innerHTML = icon(ic);
    const msg = (kind, text, ic2) => { const m = $('#o-msg'); m.className = 'msg ' + kind; m.innerHTML = (ic2 ? icon(ic2) : '') + `<span>${esc(text)}</span>`; };
    countUp($('#o-score'), res.score);
    msg('', 'Skor gönderiliyor…');
    $('#o-again').classList.add('hidden'); $('#o-lobby').disabled = true;
    $('#over').classList.remove('hidden');
    try {
      const r = await api('submit', { uuid: st.uuid, token: res.token, score: res.score, duration: res.duration }, { retries: 3 });
      const prevBest = st.me ? st.me.best : 0;
      st.me = r.me;
      if (res.score > prevBest && res.score === r.me.best) msg('ok', 'Yeni kişisel rekor. Skor kaydedildi.', 'trophy');
      else msg('ok', 'Skor kaydedildi.', 'check');
    } catch (e) {
      msg('err', e.message, 'alert');
      if (e.code === 'banned') { st.inGame = false; show('banned'); return; }
    }
    const me = st.me;
    $('#o-best').textContent = me ? fmtScore(me.best) : '-';
    $('#o-lives').innerHTML = lifeClouds(me ? me.lives : 0);
    $('#o-code').textContent = deviceCode(st.uuid);
    $('#o-again').classList.toggle('hidden', !(me && me.lives > 0));
    $('#o-again').textContent = 'Tekrar dene';
    $('#o-lobby').disabled = false;
  }

  function boot() {
    document.body.className = 'player';
    st.uuid = idStore.getItem('cj_player_uuid');
    if (!UUID_RE.test(st.uuid || '')) { st.uuid = makeUuid(); idStore.setItem('cj_player_uuid', st.uuid); }
    $('#join-form').addEventListener('submit', join);
    const pinIn = $('#j-pin'), slots = [...document.querySelectorAll('#pin-box .slot')];
    const paintPin = () => {
      pinIn.value = pinIn.value.replace(/\D/g, '').slice(0, 4);
      const v = pinIn.value, focused = document.activeElement === pinIn;
      slots.forEach((s, i) => { s.textContent = v[i] || ''; s.classList.toggle('active', focused && i === Math.min(v.length, 3)); });
      $('#j-pin-led').classList.toggle('ok', v.length === 4);
    };
    ['input', 'focus', 'blur'].forEach(t => pinIn.addEventListener(t, paintPin));
    $('#j-name').addEventListener('input', e => { $('#j-name-led').classList.toggle('ok', !!cleanName(e.target.value)); guide('name'); });
    pinIn.addEventListener('input', () => guide('pin'));
    $('#j-name').addEventListener('focus', () => Buddy.look('down'));
    pinIn.addEventListener('focus', () => { Buddy.look('down'); if ($('#j-name').value.trim()) guide('pin'); });
    [$('#j-name'), pinIn].forEach(el => el.addEventListener('blur', () => Buddy.look('')));
    $('#btn-play').addEventListener('click', play);
    $('#btn-tut').addEventListener('click', () => tutorial(false));
    const qpin = new URLSearchParams(location.search).get('pin');
    if (/^\d{4}$/.test(qpin || '')) { pinIn.value = qpin; paintPin(); history.replaceState(null, '', location.pathname); }
    $('#o-again').addEventListener('click', () => { st.inGame = false; play(); });
    $('#o-lobby').addEventListener('click', () => { st.inGame = false; $('#over').classList.add('hidden'); show('lobby'); refresh(); });
    bus.on(refresh);
    setInterval(() => { if (!document.hidden) refresh(); }, CONFIG.LOBBY_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    show('join');
    refresh();
  }
  return { boot };
})();

const Host = (() => {
  let key = sessionStorage.getItem('cj_host_key') || '';
  let data = null, renameUuid = null, started = false;
  const STATUS = { running: 'Oyun açık', waiting: 'Başlatılmayı bekliyor', stopped: 'Durduruldu' };

  function openLogin(onOk) {
    const dlg = $('#dlg-login'), pw = $('#lg-pw'), err = $('#lg-err');
    err.textContent = ''; pw.value = '';
    dlg.onclose = null;
    $('#lg-ok').onclick = async e => {
      e.preventDefault();
      try {
        await api('host_state', { key: pw.value });
        key = pw.value; sessionStorage.setItem('cj_host_key', key);
        dlg.close('ok');
        if (onOk) onOk(); else location.href = location.pathname + '?mode=host';
      } catch (ex) { err.textContent = ex.code === 'forbidden' ? 'Şifre hatalı' : ex.message; }
    };
    dlg.onclose = () => { if (dlg.returnValue !== 'ok' && onOk && !key) location.href = location.pathname; };
    dlg.showModal(); pw.focus();
  }

  async function refresh() {
    if (!key) return;
    try { data = await api('host_state', { key }); render(); }
    catch (e) {
      if (e.code === 'forbidden') { key = ''; sessionStorage.removeItem('cj_host_key'); openLogin(start); }
      else { const p = $('#hp-status'); p.className = 'pill offline'; p.innerHTML = '<i class="dot stopped"></i><span>Bağlantı yok</span>'; }
    }
  }

  function render() {
    const { event, players, banned } = data;
    $('#hp-pin').innerHTML = [...event.pin].map(d => `<b>${d}</b>`).join('');
    const p = $('#hp-status'); p.className = 'pill ' + event.status; p.innerHTML = `<i class="dot ${event.status}"></i><span>${STATUS[event.status] || esc(event.status)}</span>`;
    const top = players.filter(x => x.best > 0).slice(0, 10);
    $('#hp-top').innerHTML = top.length ? top.map((x, i) => `
      <li class="r${i + 1}">
        <span class="rk">${i + 1}</span>
        <span class="nm"><span class="who-col"><span>${esc(x.name)}</span>${i < 3 ? `<span class="code-sm">Cihaz kodu ${deviceCode(x.uuid)}</span>` : ''}</span>${i === 0 ? `<em class="badge">${icon('gamepad')}GTA 6 kazananı</em>` : ''}</span>
        <span class="pips" title="Kalan hak: ${x.lives}">${pips(x.lives)}</span>
        <span class="sc">${fmtTR(x.best)}</span>
      </li>`).join('') : `<li class="empty">${icon('trophy')}İlk skor geldiğinde burada görünecek.</li>`;
    $('#hp-count').textContent = `${players.length} oyuncu katıldı`;
    $('#hp-total').textContent = banned.length ? `${banned.length} cihaz banlı` : '';
    renderList();
  }

  function renderList() {
    if (!data) return;
    const q = $('#hp-search').value.trim().toLocaleLowerCase('tr-TR');
    const match = x => !q || x.name.toLocaleLowerCase('tr-TR').includes(q);
    const list = data.players.filter(match), banned = data.banned.filter(match);
    const players = list.length ? list.map(x => `
      <div class="pl">
        <button type="button" class="info" data-act="info" data-uuid="${x.uuid}" aria-label="${esc(x.name)} ayrıntıları">
          <b>${esc(x.name)}</b><span class="dev">${esc(deviceLabel(x.device || {}))}</span>
          <span>${fmtTR(x.best)} puan <span class="pips">${pips(x.lives)}</span> ${deviceCode(x.uuid)}</span>
        </button>
        <button title="İsim değiştir" aria-label="${esc(x.name)} için isim değiştir" data-act="rename" data-uuid="${x.uuid}">${icon('pencil')}</button>
        <button class="ban" title="Banla / diskalifiye et" aria-label="${esc(x.name)} oyuncusunu banla" data-act="ban" data-uuid="${x.uuid}">${icon('ban')}</button>
      </div>`).join('') : `<p class="pl-empty">${q ? 'Bu isimde oyuncu yok.' : 'Henüz katılan oyuncu yok.'}</p>`;
    const bans = banned.length ? `<p class="pl-section">Banlı cihazlar</p>` + banned.map(x => `
      <div class="pl is-banned">
        <div class="info"><b>${esc(x.name)}</b><span>${deviceCode(x.uuid)}</span></div>
        <button class="unban" title="Banı kaldır" aria-label="${esc(x.name)} için banı kaldır" data-act="unban" data-uuid="${x.uuid}">${icon('reset')}</button>
      </div>`).join('') : '';
    $('#hp-list').innerHTML = players + bans;
  }

  async function act(op, extra = {}) {
    try { await api('host_action', { key, op, ...extra }); await refresh(); }
    catch (e) { toast(e.message, 'err'); }
  }

  const clock = ms => (ms ? new Date(ms).toLocaleTimeString('tr-TR') : '-');

  const signature = p => { const d = p.device || {}; return [p.ip || '-', d.brand, d.model, d.os, d.browser, d.screen].join('|'); };
  function askBan(pl) {
    if (confirm(`"${pl.name}" banlansın mı?\nLiderlik tablosundan silinir ve bu cihaz oyuna tekrar giremez.`)) act('ban', { uuid: pl.uuid });
  }
  function askRename(pl) { renameUuid = pl.uuid; $('#rn-input').value = pl.name; $('#dlg-rename').showModal(); }

  let infoUuid = null;
  function showInfo(pl) {
    infoUuid = pl.uuid;
    const d = pl.device || {}, rank = data.players.indexOf(pl) + 1;
    $('#in-name').textContent = pl.name;
    const facts = [
      ['Cihaz kodu', deviceCode(pl.uuid)],
      ['Sıra', pl.best > 0 ? `${rank}.` : 'Henüz skoru yok'],
      ['En iyi skor', pl.best > 0 ? `${fmtTR(pl.best)} (${clock(pl.bestAt)})` : '-'],
      ['Son skor', fmtTR(pl.lastScore || 0)],
      ['Deneme', `${pl.attempts} / ${RULES.MAX_LIVES}`],
      ['Katıldı', clock(pl.joinedAt)],
      ['IP adresi', pl.ip || (CONFIG.USE_DATABASE ? 'Bilinmiyor' : 'Test modunda kaydedilmez')],
      ['Cihaz', [d.brand, d.model].filter(Boolean).join(' ') || 'Bilinmiyor'],
      ['İşletim sistemi', d.os || '-'],
      ['Tarayıcı', d.browser || '-'],
      ['Ekran', d.screen || '-'],
      ['Dil', d.lang || '-'],
    ];
    $('#in-facts').innerHTML = facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')
      + (pl.ua ? `<dt>Tarayıcı kimliği</dt><dd class="mono">${esc(pl.ua)}</dd>` : '');
    const sig = signature(pl), same = data.players.filter(x => x !== pl && signature(x) === sig);
    const box = $('#in-similar');
    box.className = same.length ? 'warn' : '';
    box.innerHTML = same.length
      ? `Aynı ağdan ve aynı cihaz özellikleriyle ${same.length} oyuncu daha var: <b>${same.map(x => esc(x.name)).join(', ')}</b>. Aynı kişi olabilir, ya da aynı model telefonu kullanan başka biri.`
      : 'Aynı ağdan aynı cihaz özelliklerine sahip başka oyuncu yok.';
    $('#dlg-info').showModal();
  }

  function exportCsv() {
    if (!data) return;
    const safe = v => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
    const rows = [['Sıra', 'İsim', 'En iyi skor', 'En iyi skor saati', 'Deneme', 'Cihaz kodu', 'Marka', 'Model', 'İşletim sistemi', 'Tarayıcı', 'Ekran', 'IP adresi', 'Katılma saati']];
    data.players.forEach((p, i) => {
      const d = p.device || {};
      rows.push([p.best > 0 ? i + 1 : '', p.name, fmtTR(p.best), p.best > 0 ? clock(p.bestAt) : '', p.attempts, deviceCode(p.uuid),
        d.brand, d.model, d.os, d.browser, d.screen, p.ip || '', clock(p.joinedAt)]);
    });
    const csv = '﻿' + rows.map(r => r.map(v => `"${safe(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const n = new Date(), two = v => String(v).padStart(2, '0');
    a.download = `cloud-jumper-sonuclar-${n.getFullYear()}-${two(n.getMonth() + 1)}-${two(n.getDate())}-${two(n.getHours())}${two(n.getMinutes())}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function start() {
    if (started) return; started = true;
    refresh();
    setInterval(refresh, CONFIG.HOST_POLL_MS);
    bus.on(refresh);
  }

  function boot() {
    document.body.className = 'host';
    $('#app').classList.add('hidden'); $('#hostBtn').classList.add('hidden');
    $('#v-host').classList.add('active');
    $('#hp-url').textContent = location.origin.startsWith('http') ? location.host + location.pathname : 'bu sayfanın adresi';
    document.querySelectorAll('.h-ctrl button').forEach(b => b.addEventListener('click', () => {
      const op = b.dataset.op;
      if (op === 'reset' && !confirm('Tüm oyuncular ve skorlar silinecek, yeni PIN üretilecek. Emin misin?')) return;
      act(op);
    }));
    $('#hp-search').addEventListener('input', renderList);
    $('#hp-list').addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b || !data) return;
      if (b.dataset.act === 'unban') {
        const bn = data.banned.find(x => x.uuid === b.dataset.uuid); if (!bn) return;
        if (confirm(`"${bn.name}" için ban kaldırılsın mı?\nBu cihaz tekrar katılabilir. Eski skoru geri gelmez, yeni oyuncu olarak 3 hakla başlar.`)) act('unban', { uuid: bn.uuid });
        return;
      }
      const pl = data.players.find(x => x.uuid === b.dataset.uuid); if (!pl) return;
      if (b.dataset.act === 'ban') askBan(pl);
      else if (b.dataset.act === 'info') showInfo(pl);
      else askRename(pl);
    });
    const infoPl = () => data && data.players.find(x => x.uuid === infoUuid);
    $('#in-rename').addEventListener('click', () => { const pl = infoPl(); $('#dlg-info').close(); if (pl) askRename(pl); });
    $('#in-ban').addEventListener('click', () => { const pl = infoPl(); $('#dlg-info').close(); if (pl) askBan(pl); });
    $('#hp-csv').addEventListener('click', exportCsv);
    $('#rn-auto').addEventListener('click', () => { $('#rn-input').value = 'AWS_User_' + (100 + Math.floor(Math.random() * 900)); });
    $('#dlg-rename').addEventListener('close', () => {
      if ($('#dlg-rename').returnValue === 'ok' && renameUuid) act('rename', { uuid: renameUuid, name: $('#rn-input').value });
      renameUuid = null;
    });
    if (key) start(); else openLogin(start);
  }
  return { boot, openLogin, forget() { key = ''; sessionStorage.removeItem('cj_host_key'); } };
})();

const Screen = (() => {
  const STATUS = { running: 'Oyun açık', waiting: 'Başlamak üzere', stopped: 'Oyun durdu' };
  let started = false, qrFor = '';
  const joinUrl = pin => location.origin + location.pathname + '?pin=' + pin;

  async function refresh() {
    const key = sessionStorage.getItem('cj_host_key');
    if (!key) return;
    try { render(await api('host_state', { key })); }
    catch (e) {
      if (e.code === 'forbidden') { Host.forget(); Host.openLogin(start); return; }
      const p = $('#sc-status'); p.className = 'pill offline'; p.innerHTML = '<i class="dot stopped"></i><span>Bağlantı yok</span>';
    }
  }

  function render({ event, players }) {
    const url = joinUrl(event.pin);
    if (url !== qrFor) {
      qrFor = url;
      $('#sc-qr').innerHTML = QR.svg(url);
      $('#sc-url').textContent = location.host + location.pathname;
      $('#sc-warn').classList.toggle('hidden', !/^(localhost|127\.|\[::1\])/.test(location.hostname));
    }
    $('#sc-pin').innerHTML = [...event.pin].map(d => `<b>${d}</b>`).join('');
    const p = $('#sc-status'); p.className = 'pill ' + event.status;
    p.innerHTML = `<i class="dot ${event.status}"></i><span>${STATUS[event.status] || esc(event.status)}</span>`;
    $('#sc-count').textContent = players.length ? `${players.length} kişi yarışta` : 'İlk katılan sen ol';
    renderTop(players.filter(x => x.best > 0).slice(0, 5));
  }

  function renderTop(top) {
    const ol = $('#sc-top'), old = [...ol.children];
    const before = new Map(old.map(li => [li.dataset.uuid, li.getBoundingClientRect().top]));
    const rows = top.map((pl, i) => {
      let li = old.find(x => x.dataset.uuid === pl.uuid);
      if (!li) {
        li = document.createElement('li'); li.dataset.uuid = pl.uuid; li.className = 'enter';
        li.innerHTML = '<span class="rk"></span><span class="nm"></span><span class="sc"></span>';
        li.addEventListener('animationend', e => li.classList.remove(e.target === li ? 'enter' : 'bump'));
      } else if (li.dataset.score !== String(pl.best)) {
        li.classList.remove('bump'); void li.offsetWidth; li.classList.add('bump');
      }
      li.dataset.score = pl.best;
      ['p1', 'p2', 'p3'].forEach((c, k) => li.classList.toggle(c, i === k));
      li.querySelector('.rk').textContent = i + 1;
      li.querySelector('.nm').textContent = pl.name;
      li.querySelector('.sc').textContent = fmtTR(pl.best);
      return li;
    });
    if (rows.length) ol.replaceChildren(...rows);
    else ol.innerHTML = '<li class="empty">İlk skor geldiğinde burada görünecek.</li>';
    rows.forEach(li => {
      const from = before.get(li.dataset.uuid), dy = from === undefined ? 0 : from - li.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }

  function start() {
    if (started) return; started = true;
    refresh();
    setInterval(refresh, CONFIG.HOST_POLL_MS);
    bus.on(refresh);
  }
  function boot() {
    document.body.className = 'screen-mode';
    $('#app').classList.add('hidden'); $('#hostBtn').classList.add('hidden');
    $('#v-screen').classList.add('active');
    if (sessionStorage.getItem('cj_host_key')) start(); else Host.openLogin(start);
  }
  return { boot };
})();

$('#hostBtn').addEventListener('click', () => Host.openLogin(false));
const MODE = new URLSearchParams(location.search).get('mode');
if (MODE === 'host') Host.boot(); else if (MODE === 'screen') Screen.boot(); else Player.boot();
