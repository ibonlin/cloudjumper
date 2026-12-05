'use strict';

const $ = s => document.querySelector(s);
class ApiError extends Error { constructor(msg, code) { super(msg); this.code = code || 'error'; } }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const rnd = (a, b) => a + Math.random() * (b - a);
const randPin = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
const randHex = n => [...crypto.getRandomValues(new Uint8Array(n / 2))].map(b => b.toString(16).padStart(2, '0')).join('');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const pips = n => Array.from({ length: RULES.MAX_LIVES }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
const lifeClouds = n => Array.from({ length: RULES.MAX_LIVES }, (_, i) => `<svg class="life${i < n ? ' on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-cloud"/></svg>`).join('');
function countUp(el, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmtScore(to); return; }
  const t0 = performance.now(), dur = 900;
  const tick = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmtScore(to * e); if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
const FONT = '"Barlow Condensed","Arial Narrow",system-ui,sans-serif';
function fmtScore(v) { const [i, f] = (Math.max(0, v)).toFixed(3).split('.'); return i.padStart(4, '0') + '.' + f; }
const fmtTR = v => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmtTime = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
function makeUuid() {
  if (crypto.randomUUID) { try { return crypto.randomUUID(); } catch (e) { } }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
let toastTimer = 0;
const TOAST_IC = { info: 'info', ok: 'check', warn: 'alert', err: 'alert' };
function toast(msg, kind = 'info', ms = 3200) {
  const t = $('#toast');
  t.className = kind; t.querySelector('use').setAttribute('href', '#i-' + TOAST_IC[kind]);
  t.querySelector('span').textContent = msg;
  void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const PROFANITY = {

  substr: ['siktir','sikerim','sikeyim','sikis','sikik','orospu','orosbu','yarrak','amcik','aminako','aminakoy','aminag',
           'ananisik','pezevenk','kahpe','gavat','surtuk','kaltak','yavsak','dalyarak','dalyarrak','tasak','gerizekali',
           'fuck','bitch','pussy','asshole','nigger','nigga','faggot','whore','slut','bastard','dickhead','motherf','porn'],

  word: ['amk','amq','aq','sik','siktim','yarak','pust','ibne','gotveren','sex','rape','nazi','hitler','shit','cunt','dick','cock','fag','penis','vajina'],

  rawWord: ['göt','piç','oç'],
};
const BAD_SUBSTR_RE = new RegExp(PROFANITY.substr.join('|'));
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const FOLD = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ü': 'u', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };
function isProfane(name) {
  const raw = name.toLocaleLowerCase('tr-TR').replace(/[013457@$!]/g, c => LEET[c]);
  const folded = raw.replace(/[ışğüöçâîû]/g, c => FOLD[c]);
  const split = s => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return BAD_SUBSTR_RE.test(folded.replace(/[^\p{L}]+/gu, ''))
    || split(folded).some(t => PROFANITY.word.includes(t))
    || split(raw).some(t => PROFANITY.rawWord.includes(t));
}

function cleanName(input) {
  const s = String(input ?? '').replace(/[\u0000-\u001F\u007F<>"'`\\]/g, '').replace(/\s+/g, ' ').trim();
  const len = [...s].length;
  if (len < 2 || len > 20) return null;
  if (isProfane(s)) return { name: 'AWS_Builder_' + String(Math.floor(Math.random() * 10000)).padStart(4, '0'), replaced: true };
  return { name: s, replaced: false };
}

const DEVICE_KEYS = ['brand', 'model', 'os', 'browser', 'screen', 'lang'];
function cleanDevice(d) {
  const out = {};
  if (d && typeof d === 'object') for (const k of DEVICE_KEYS) {
    if (typeof d[k] === 'string') out[k] = [...d[k].replace(/[\u0000-\u001F\u007F<>"'`\\]/g, '').trim()].slice(0, 40).join('');
  }
  return out;
}
const deviceCode = uuid => uuid.replace(/-/g, '').slice(0, 8).toUpperCase().replace(/^(.{4})/, '$1-');
const deviceLabel = d => [[d.brand, d.model].filter(Boolean).join(' ') || 'Bilinmeyen cihaz', d.os].filter(Boolean).join(', ');
const IPHONES = {
  '320x568@2': 'iPhone SE (1. nesil) / 5s', '375x667@2': 'iPhone SE (2./3. nesil) / 6-8', '414x736@3': 'iPhone 6-8 Plus',
  '375x812@3': 'iPhone X / XS / 11 Pro / 12-13 mini', '414x896@2': 'iPhone XR / 11', '414x896@3': 'iPhone XS Max / 11 Pro Max',
  '390x844@3': 'iPhone 12 / 13 / 14', '428x926@3': 'iPhone 12-13 Pro Max / 14 Plus', '393x852@3': 'iPhone 14 Pro / 15 / 15 Pro / 16',
  '430x932@3': 'iPhone 14-15 Pro Max / 15-16 Plus', '402x874@3': 'iPhone 16 Pro / 17 / 17 Pro', '420x912@3': 'iPhone Air',
  '440x956@3': 'iPhone 16-17 Pro Max',
};
const BRANDS = [
  [/^SM-|^Galaxy/i, 'Samsung'], [/^Pixel/i, 'Google'], [/^(Redmi|POCO|Mi\b|\d{4,7}[A-Z][A-Z0-9]{1,5}$)/i, 'Xiaomi'],
  [/^CPH/i, 'OPPO'], [/^RMX/i, 'realme'], [/^V2\d{3}/i, 'vivo'], [/^(moto|XT\d)/i, 'Motorola'],
  [/^(LE|NE|KB|IN|GM|HD|PJ)\d{4}/i, 'OnePlus'], [/^(TECNO|CK\d|KI\d)/i, 'Tecno'], [/^(Infinix|X6\d{2})/i, 'Infinix'],
  [/^Nokia/i, 'Nokia'], [/^(HUAWEI|[A-Z]{3}-L[X\d]{2})/, 'Huawei'], [/^(Honor|[A-Z]{3}-N[X\d]{2})/i, 'Honor'],
  [/^General Mobile|^GM \d/i, 'General Mobile'], [/^Reeder/i, 'Reeder'],
];
async function deviceInfo() {
  const ua = navigator.userAgent, dpr = Math.round((window.devicePixelRatio || 1) * 10) / 10;
  const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height);
  const d = { brand: '', model: '', os: '', browser: '', screen: `${w}x${h} @${dpr}`, lang: navigator.language || '' };
  let m;
  if ((m = ua.match(/iPhone OS (\d+)[_\d]*/))) { d.os = 'iOS ' + m[1]; d.brand = 'Apple'; d.model = (IPHONES[`${w}x${h}@${Math.round(dpr)}`] || 'iPhone') + ' (tahmini)'; }
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) { d.os = 'iPadOS'; d.brand = 'Apple'; d.model = 'iPad'; }
  else if ((m = ua.match(/Android (\d+)/))) {
    d.os = 'Android ' + m[1];
    const mm = ua.match(/Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build|\))/i);
    if (mm && mm[1] !== 'K') d.model = mm[1].trim();
  }
  else if (/Windows/.test(ua)) d.os = 'Windows';
  else if (/Mac OS X/.test(ua)) d.os = 'macOS';
  else if (/Linux/.test(ua)) d.os = 'Linux';
  d.browser = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\/|EdgiOS/.test(ua) ? 'Edge' : /OPR\/|OPT\//.test(ua) ? 'Opera'
    : /YaBrowser/.test(ua) ? 'Yandex' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Diğer';
  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      const hv = await navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion']);
      if (hv.model) d.model = hv.model;
      if (hv.platform === 'Android' && hv.platformVersion) d.os = 'Android ' + parseInt(hv.platformVersion, 10);
    }
  } catch (e) { }
  if (!d.brand && d.model) { const b = BRANDS.find(([re]) => re.test(d.model)); if (b) d.brand = b[1]; }
  return cleanDevice(d);
}
