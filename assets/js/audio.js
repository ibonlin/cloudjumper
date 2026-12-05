'use strict';

const Sfx = (() => {
  let ac = null, master = null;
  let muted = false;
  try { muted = localStorage.getItem('cj_muted') === '1'; } catch (e) { }
  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freq, dur, { type = 'square', vol = 0.2, slide = 0, delay = 0 } = {}) {
    if (muted || !ensure()) return;
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  let noiseBuf = null;
  function noise(dur, { vol = 0.3, freq = 1000, delay = 0 } = {}) {
    if (muted || !ensure()) return;
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ac.currentTime + delay, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master); src.start(t, Math.random() * 0.5); src.stop(t + dur);
  }

  let bpm = 116, lvl = 0, beatN = 0, nextT = 0, timer = 0;
  const BASS = [55, 55, 65.41, 49], LEAD = [440, 523.25, 659.25, 587.33, 523.25, 440, 392, 493.88];
  function beat(n, d) {
    const s = n % 16, bar = Math.floor(n / 8) % 4;
    if (s % 4 === 0) tone(150, 0.14, { type: 'sine', vol: 0.22, slide: 0.33, delay: d });
    if (lvl >= 2 && s % 8 === 6) tone(150, 0.1, { type: 'sine', vol: 0.14, slide: 0.33, delay: d });
    if (s % 2 === 1) noise(0.04, { vol: 0.05, freq: 7000, delay: d });
    if (s % 8 === 4) noise(0.12, { vol: 0.09, freq: 1800, delay: d });
    if (s % 2 === 0) tone(BASS[bar] * (s % 4 === 2 ? 2 : 1), 0.16, { type: 'triangle', vol: 0.13, delay: d });
    if (lvl >= 1 && s % 2 === 0) tone(LEAD[(n / 2) % 8 | 0] * (lvl >= 3 ? 2 : 1), 0.1, { type: 'square', vol: 0.035, delay: d });
  }
  return {
    unlock: ensure,
    get muted() { return muted; },
    toggle() { muted = !muted; try { localStorage.setItem('cj_muted', muted ? '1' : '0'); } catch (e) { } return muted; },
    stack(n) { tone(260 * Math.pow(2, Math.min(n, 14) / 12), 0.09, { type: 'square', vol: 0.14, slide: 1.6 }); },
    knock() { noise(0.13, { vol: 0.32, freq: 900 }); tone(150, 0.12, { type: 'triangle', vol: 0.18, slide: 0.6 }); },
    land() { tone(170, 0.07, { type: 'triangle', vol: 0.14, slide: 0.7 }); },
    perfect(combo) { const b = 523 * Math.pow(2, combo * 2 / 12); tone(b, 0.08, { vol: 0.14 }); tone(b * 1.5, 0.13, { vol: 0.14, delay: 0.07 }); },
    optimal() { [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.09, { type: 'triangle', vol: 0.17, delay: 0.12 + i * 0.06 })); },
    crash() { noise(0.4, { vol: 0.4, freq: 380 }); tone(420, 0.5, { type: 'sawtooth', vol: 0.16, slide: 0.15 }); },
    beep(go) { tone(go ? 880 : 440, go ? 0.28 : 0.12, { vol: 0.16 }); },
    speedUp() { tone(280, 0.4, { type: 'sawtooth', vol: 0.08, slide: 3 }); },
    finish() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.18, { vol: 0.15, delay: i * 0.11 })); },
    tick(n) { tone(n <= 3 ? 1320 : 990, 0.05, { type: 'square', vol: n <= 3 ? 0.14 : 0.09 }); },
    whoosh() { noise(0.25, { vol: 0.18, freq: 2400 }); tone(900, 0.22, { type: 'sine', vol: 0.06, slide: 0.4 }); },
    fever() { [523, 659, 784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.1, { type: 'sawtooth', vol: 0.08, delay: i * 0.05 })); },
    tempo(level) { bpm = 116 + level * 10; lvl = level; },
    music(on) {
      clearInterval(timer); timer = 0;
      if (!on || !ensure()) return;
      beatN = 0; nextT = ac.currentTime + 0.05;
      timer = setInterval(() => {
        const eighth = 60 / bpm / 2;
        if (nextT < ac.currentTime - 0.5) nextT = ac.currentTime;
        while (nextT < ac.currentTime + 0.15) { if (!muted) beat(beatN, nextT - ac.currentTime); nextT += eighth; beatN = (beatN + 1) % 32; }
      }, 40);
    },
  };
})();
