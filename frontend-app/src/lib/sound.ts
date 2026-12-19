import { getSoundOn } from "./store";

type Wave = OscillatorType;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 1.15;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: Wave = "square", vol = 0.06, glideTo?: number) {
  const c = ac();
  if (!c || !master) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}

function noise(start: number, dur: number, vol = 0.05) {
  const c = ac();
  if (!c || !master) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  const g = c.createGain();
  g.gain.value = vol;
  src.buffer = buf;
  src.connect(g);
  g.connect(master);
  src.start(start);
}

const N: Record<string, number> = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0, C6: 1046.5,
};

function play(fn: (t: number) => void) {
  if (!getSoundOn()) return;
  const c = ac();
  if (!c) return;
  fn(c.currentTime + 0.01);
}

export const sfx = {
  click: () => play((t) => tone(660, t, 0.06, "triangle", 0.05)),
  join: () =>
    play((t) => {
      tone(N.C5, t, 0.08, "triangle", 0.07);
      tone(N.G5, t + 0.07, 0.12, "triangle", 0.07);
    }),
  select: () => play((t) => tone(520, t, 0.1, "sine", 0.08, 880)),
  tick: () => play((t) => tone(1200, t, 0.04, "square", 0.03)),
  countdown: () => play((t) => tone(N.A4, t, 0.18, "triangle", 0.08)),
  go: () =>
    play((t) => {
      tone(N.C5, t, 0.12, "square", 0.05);
      tone(N.E5, t + 0.1, 0.12, "square", 0.05);
      tone(N.G5, t + 0.2, 0.3, "square", 0.05);
    }),
  correct: () =>
    play((t) => {
      [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => tone(f, t + i * 0.08, 0.22, "triangle", 0.09));
    }),
  wrong: () =>
    play((t) => {
      tone(N.E4, t, 0.22, "sawtooth", 0.045, N.C4);
      tone(N.C4, t + 0.2, 0.4, "sawtooth", 0.045, 98);
    }),
  gong: () =>
    play((t) => {
      tone(110, t, 1.4, "sine", 0.16);
      tone(220, t, 1.0, "triangle", 0.05);
      noise(t, 0.25, 0.04);
    }),
  whoosh: () => play((t) => tone(300, t, 0.25, "sine", 0.06, 1200)),
  drumroll: () =>
    play((t) => {
      for (let i = 0; i < 28; i++) noise(t + i * 0.055, 0.05, 0.03 + i * 0.002);
    }),
  fanfare: () =>
    play((t) => {
      const seq: [number, number, number][] = [
        [N.G4, 0, 0.14], [N.C5, 0.15, 0.14], [N.E5, 0.3, 0.14], [N.G5, 0.45, 0.35],
        [N.E5, 0.82, 0.14], [N.G5, 0.97, 0.7],
      ];
      seq.forEach(([f, d, l]) => {
        tone(f, t + d, l, "square", 0.05);
        tone(f / 2, t + d, l, "triangle", 0.05);
      });
    }),
};

/* ---------------- lobby music loop ---------------- */

const MELODY: (string | null)[] = [
  "E5", null, "G5", "E5", "D5", null, "C5", null, "D5", "E5", null, "G4", "A4", null, "C5", null,
  "E5", null, "G5", "A5", "G5", null, "E5", null, "D5", "C5", null, "D5", "E5", null, null, null,
];
const BASS = ["C3", "C3", "A3", "A3", "F3", "F3", "G3", "G3"];

let timer: number | null = null;
let step = 0;

export const music = {
  start() {
    if (timer !== null || !getSoundOn()) return;
    const c = ac();
    if (!c) return;
    step = 0;
    const stepDur = 0.15;
    let next = c.currentTime + 0.05;
    timer = window.setInterval(() => {
      if (!getSoundOn()) {
        music.stop();
        return;
      }
      const cx = ac();
      if (!cx) return;
      while (next < cx.currentTime + 0.3) {
        const m = MELODY[step % MELODY.length];
        if (m) tone(N[m], next, 0.14, "square", 0.022);
        if (step % 4 === 0) {
          const b = BASS[Math.floor(step / 4) % BASS.length];
          tone(N[b], next, 0.28, "triangle", 0.06);
        }
        if (step % 2 === 1) noise(next, 0.03, 0.012);
        step += 1;
        next += stepDur;
      }
    }, 80);
  },
  stop() {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  },
  get playing() {
    return timer !== null;
  },
};
