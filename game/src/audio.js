// Lantern Labyrinth — all sound is synthesized with WebAudio: soft step ticks, pickup chimes,
// a guardian warning sting, trap snaps, door creaks and a little win arpeggio. No audio files.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensureCtx() {
  if (muted) return null;
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.08, when = 0, slideTo = null) {
  const ac = ensureCtx();
  if (!ac) return;
  const t0 = ac.currentTime + when;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  step()    { tone(180 + Math.random() * 40, 0.05, 'triangle', 0.018); },
  bump()    { tone(90, 0.08, 'square', 0.03); },
  pickup()  { tone(880, 0.12, 'sine', 0.07); tone(1318, 0.16, 'sine', 0.06, 0.07); },
  relic()   { [659, 880, 1108, 1318].forEach((f, i) => tone(f, 0.18, 'sine', 0.07, i * 0.08)); },
  key()     { tone(1174, 0.1, 'triangle', 0.08); tone(1568, 0.2, 'triangle', 0.07, 0.09); },
  door()    { tone(140, 0.35, 'sawtooth', 0.045, 0, 70); tone(523, 0.2, 'sine', 0.05, 0.3); },
  trap()    { tone(220, 0.16, 'square', 0.06, 0, 110); },
  hurt()    { tone(330, 0.25, 'sawtooth', 0.08, 0, 165); },
  warn()    { tone(98, 0.22, 'sawtooth', 0.05); tone(98, 0.22, 'sawtooth', 0.05, 0.26); },
  use()     { tone(740, 0.12, 'sine', 0.06, 0, 988); },
  win()     { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.09, i * 0.13)); },
  lose()    { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'triangle', 0.08, i * 0.18)); },
};
