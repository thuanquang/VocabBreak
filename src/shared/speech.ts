import type { Accent } from '@/core/settings';

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve([]);
  voicesReady ??= new Promise((resolve) => {
    const now = speechSynthesis.getVoices();
    if (now.length) return resolve(now);
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
  return voicesReady;
}

function score(v: SpeechSynthesisVoice, accent: Accent): number {
  let s = 0;
  if (v.lang === accent) s += 10;
  else if (v.lang.startsWith('en')) s += 4;
  else return -1;
  const name = v.name.toLowerCase();
  if (name.includes('natural') || name.includes('neural')) s += 4;
  if (name.includes('google')) s += 3;
  if (name.includes('samantha') || name.includes('daniel') || name.includes('aria') || name.includes('jenny')) s += 2;
  if (v.localService) s += 1;
  return s;
}

export function speechAvailable(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** Speak an English word or phrase. Resolves when speech ends (or fails). */
export async function speak(text: string, accent: Accent, rate = 0.92): Promise<void> {
  if (!speechAvailable() || !text) return;
  const voices = await loadVoices();
  const best = voices
    .map((v) => ({ v, s: score(v, accent) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)[0]?.v;
  speechSynthesis.cancel();
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = best?.lang ?? accent;
    if (best) u.voice = best;
    u.rate = rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    setTimeout(resolve, 6000);
  });
}
