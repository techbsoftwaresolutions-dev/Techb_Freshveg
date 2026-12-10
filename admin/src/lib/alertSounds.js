// The sounds the admin can pick for new-order alerts (Settings → General →
// Notifications → Order alert sound). All made in the browser with Web Audio,
// so there are no audio files to load. Each one rings once per "round"; the
// alert plays as many rounds as the setting asks.

export const ALERT_SOUNDS = [
  { id: "bell", label: "Ding-dong", note: "Bright two-tone bell" },
  { id: "chime", label: "Chime", note: "Three rising notes" },
  { id: "cash", label: "Cash register", note: "Ka-ching!" },
  { id: "alarm", label: "Alarm", note: "Loud, urgent — hard to miss" },
  { id: "beep", label: "Triple beep", note: "Short sharp beeps" },
  { id: "doorbell", label: "Doorbell", note: "Classic low two-tone" },
  { id: "marimba", label: "Marimba", note: "Soft and pleasant" },
];

// continuous: keep ringing until the order is opened (the default); otherwise
// the sound plays `repeat` times.
export const DEFAULT_ALERT = { sound: "bell", volume: 100, repeat: 3, continuous: true };

export function alertConfig(raw) {
  const sound = ALERT_SOUNDS.some((s) => s.id === raw?.sound) ? raw.sound : DEFAULT_ALERT.sound;
  const volume = Math.min(100, Math.max(10, Number(raw?.volume) || DEFAULT_ALERT.volume));
  const repeat = Math.min(5, Math.max(1, Math.round(Number(raw?.repeat) || DEFAULT_ALERT.repeat)));
  return { sound, volume, repeat, continuous: raw?.continuous !== false };
}

// One tone: `voices` are [wave, level] mixed together.
function tone(ctx, out, freq, start, length, voices = [["sine", 0.9], ["square", 0.2]], { glideTo } = {}) {
  for (const [type, level] of voices) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) osc.frequency.linearRampToValueAtTime(glideTo, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.01);
    gain.gain.setValueAtTime(level, start + length * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(out);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }
}

// A plucked note that dies away (marimba, cash-register ping).
function pluck(ctx, out, freq, start, length, level = 0.9, type = "sine") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

// A short burst of noise (the drawer of the cash register).
function noise(ctx, out, start, length, level = 0.5) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = level;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 3000;
  src.connect(band).connect(gain).connect(out);
  src.start(start);
}

// Each returns how long one round lasts, in seconds.
const RINGS = {
  bell(ctx, out, t) {
    tone(ctx, out, 1046.5, t, 0.28);
    tone(ctx, out, 1318.5, t + 0.3, 0.34);
    return 0.7;
  },
  chime(ctx, out, t) {
    [1046.5, 1318.5, 1568].forEach((f, i) => pluck(ctx, out, f, t + i * 0.16, 0.6, 0.9, "triangle"));
    return 0.85;
  },
  cash(ctx, out, t) {
    noise(ctx, out, t, 0.12, 0.6);
    pluck(ctx, out, 2093, t + 0.1, 0.7, 0.8, "triangle");
    pluck(ctx, out, 2637, t + 0.18, 0.8, 0.8, "triangle");
    return 0.95;
  },
  alarm(ctx, out, t) {
    for (let i = 0; i < 4; i += 1) {
      tone(ctx, out, i % 2 ? 1400 : 1000, t + i * 0.16, 0.15, [["square", 0.5], ["sine", 0.6]]);
    }
    return 0.75;
  },
  beep(ctx, out, t) {
    for (let i = 0; i < 3; i += 1) tone(ctx, out, 1760, t + i * 0.14, 0.09, [["square", 0.45], ["sine", 0.7]]);
    return 0.65;
  },
  doorbell(ctx, out, t) {
    pluck(ctx, out, 659.3, t, 0.9, 0.95);
    pluck(ctx, out, 523.3, t + 0.45, 1.1, 0.95);
    return 1.3;
  },
  marimba(ctx, out, t) {
    [784, 988, 1175, 988].forEach((f, i) => {
      pluck(ctx, out, f, t + i * 0.12, 0.35, 0.8);
      pluck(ctx, out, f * 4, t + i * 0.12, 0.08, 0.15);
    });
    return 0.75;
  },
};

// Ring the chosen alert: `config` is { sound, volume (10–100), repeat (1–5) }.
export function playAlert(ctx, config) {
  const { sound, volume, repeat } = alertConfig(config);
  const master = ctx.createGain();
  master.gain.value = volume / 100;
  // Lifts quiet parts and keeps loud ones from crackling.
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -18;
  squash.knee.value = 6;
  squash.ratio.value = 6;
  squash.attack.value = 0.002;
  squash.release.value = 0.15;
  master.connect(squash).connect(ctx.destination);
  const ring = RINGS[sound] || RINGS.bell;
  let t = ctx.currentTime + 0.02;
  for (let round = 0; round < repeat; round += 1) t += ring(ctx, master, t) + 0.05;
  return t - ctx.currentTime; // how long it plays, in seconds
}

let shared = null;
// For the settings page's ▶ buttons: plays straight away (a click allows sound).
export function previewAlert(config) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    shared = shared || new Ctx();
    if (shared.state === "suspended") shared.resume().catch(() => {});
    playAlert(shared, config);
  } catch {
    /* no sound on this browser */
  }
}
