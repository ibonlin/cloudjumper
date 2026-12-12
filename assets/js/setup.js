'use strict';

const CONFIG = {
  USE_DATABASE: false, // true: api.php + MySQL, false: tarayıcıda yerel test
  API_URL: 'api.php',
  HOST_PASSWORD: 'aws2026', // yalnızca yerel test; sunucuda api.php kontrol eder
  HOST_POLL_MS: 2000,
  LOBBY_POLL_MS: 8000,
  THEME: 'city', // 'city' | 'aws'
};

const THEMES = {
  city: {
    labels: ['OTEL', 'KAFE', 'SİNEMA', 'FIRIN', 'ECZANE', 'KİTAPÇI', 'LOKANTA', 'BERBER'],
    t: { lowLat: 'Tam zamanında', near: ['Kusursuz', 'Çok iyi', 'İyi'], speedUp: 'Rüzgâr hızlandı, hız %15 arttı', storm: 'Fırtına' },
    reasons: {
      wall: ['Binaya çarptın', 'Yeterince yükselmedin, bir blok daha lazımdı.', 'alert'],
      fall: ['Sokağa düştün', 'Karşı çatıya ulaşamadın.', 'alert'],
      ddos: ['Fırtınaya yakalandın', 'Çok yükseldin, şimşek çarptı.', 'zap'],
      time: ['Süre doldu, harika uçuş!', '180 saniye boyunca hiç düşmedin.', 'trophy'],
    },
    how: [
      ['Dokun, yüksel', 'Her dokunuşta altına bir bulut bloğu koyar, bir kat yükselirsin. Binaya çarpan alt bloklar kopar.'],
      ['Tam blokla geç', 'Binaya tam gereken kadar blokla gir: +20. Bir fazlası +10, iki fazlası +5. Üst üste iyi geçişler komboyu büyütür.'],
      ['Fırtınaya değme', 'Fazla yükselirsen fırtına ve sarkan kara bulutlar seni çarpar. 3 hakkın var.'],
    ],
  },
  aws: {
    labels: ['S3', 'EC2', 'Lambda'],
    t: { lowLat: 'Low Latency', near: ['Optimal Scaling', 'Neredeyse optimal', 'İdare eder'], speedUp: 'Trafik arttı, hız %15 yükseldi', storm: 'DDoS fırtınası' },
    reasons: {
      wall: ['Sunucu duvarına çarptın', 'Yeterince blok koymadın, Auto-Scaling yetersiz kaldı.', 'alert'],
      fall: ['Downtime uçurumuna düştün', 'Servis kesintisi: karşı sunucuya ulaşamadın.', 'alert'],
      ddos: ['DDoS fırtınasına yakalandın', 'Çok yükseldin (over-provisioning).', 'zap'],
      time: ['Süre doldu: sıfır kesinti', '180 saniye boyunca ayakta kaldın.', 'trophy'],
    },
    how: [
      ['Dokun, yüksel', 'Her dokunuşta altına bir bulut bloğu koyar, bir kat yükselirsin. Duvara çarpan alt bloklar kopar.'],
      ['Tam blokla geç', 'Duvara tam gereken kadar blokla gir: +20 Optimal Scaling. Bir fazlası +10, iki fazlası +5. Son anda koyduğun blok Low Latency bonusu da verir.'],
      ['Fırtınaya değme', 'Fazla yükselirsen DDoS fırtınası ve sarkan DDoS blokları seni yakar. 3 hakkın var.'],
    ],
  },
};
const TH = THEMES[CONFIG.THEME] || THEMES.city;
const CITY = TH === THEMES.city;
document.documentElement.dataset.theme = CITY ? 'city' : 'aws';

// api.php ile aynı olmalı
const RULES = {
  MAX_SEC: 180, MAX_LIVES: 3, PER_SEC: 12.375,
  S0: 140, SPEED_STEP: 1.15, STEP_SEC: 30,
  MIN_PITCH: 96,
  LOW_LAT_MAX: 50, LOW_LAT_K: 1.37,
  EXTRA_PTS: [20, 10, 5], // tam blok, 1 fazla, 2 fazla
};
const COMBO = [1.00, 1.15, 1.35, 1.60, 2.00];
const MAX_LANDING_PTS = (RULES.LOW_LAT_MAX + RULES.EXTRA_PTS[0]) * COMBO[COMBO.length - 1];

function maxDistance(d) {
  let dist = 0;
  for (let k = 0; k * RULES.STEP_SEC < d; k++) {
    dist += RULES.S0 * Math.pow(RULES.SPEED_STEP, k) * Math.min(RULES.STEP_SEC, d - k * RULES.STEP_SEC);
  }
  return dist;
}

function maxScore(d) {
  return d * RULES.PER_SEC + (maxDistance(d) / RULES.MIN_PITCH + 2) * MAX_LANDING_PTS + 1;
}
function validateRun(score, duration, elapsed) {
  if (!Number.isFinite(score) || !Number.isFinite(duration)) return 'Geçersiz skor verisi';
  if (duration < 0 || duration > RULES.MAX_SEC + 0.05) return 'Oyun süresi 180 saniyeyi aşamaz';
  if (elapsed + 3 < duration) return 'Oyun süresi gerçek süreyle tutarsız';
  if (score < 0 || score > maxScore(duration)) return 'İmkansız skor tespit edildi';
  return null;
}
