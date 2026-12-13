/** Tiny synthesized sound effects — no audio files, nothing to download. */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine'): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function playCorrect(): void {
  tone(880, 0, 0.18, 0.09, 'triangle');
  tone(1318.5, 0.085, 0.32, 0.08, 'triangle');
}

export function playWrong(): void {
  tone(196, 0, 0.22, 0.09, 'sine');
  tone(155.6, 0.11, 0.3, 0.08, 'sine');
}

export function playDone(): void {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.07, 0.35, 0.06, 'triangle'));
}
