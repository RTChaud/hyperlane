/** Tiny synthesised UI sounds (no audio files, no network). */
let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

type Cue = 'tap' | 'order' | 'endTurn' | 'win' | 'loss' | 'error';

const CUES: Record<Cue, [number, number, number][]> = {
  tap: [[660, 0, 0.04]],
  order: [[520, 0, 0.06], [780, 0.06, 0.08]],
  endTurn: [[440, 0, 0.07], [660, 0.07, 0.07], [880, 0.14, 0.1]],
  win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.2]],
  loss: [[392, 0, 0.14], [311, 0.14, 0.22]],
  error: [[220, 0, 0.12]],
};

export function play(cue: Cue) {
  if (!enabled) return;
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    for (const [freq, start, dur] of CUES[cue]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.06, now + start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    }
  } catch {
    /* audio unavailable */
  }
}
