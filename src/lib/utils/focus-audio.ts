// FILE: src/lib/utils/focus-audio.ts

export type MetronomeToneType = 'bip' | 'click';

export interface FocusAudioEngine {
  resumeIfSuspended: () => Promise<void>;
  playMetronomeTick: (tone: MetronomeToneType, volume: number) => void;
  playBlockChime: (volume: number) => void;
  playSessionCompleteChime: (volume: number) => void;
  dispose: () => void;
}

interface AudioContextVendorWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

function clampVolume(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

export function createFocusAudioEngine(): FocusAudioEngine {
  let ctx: AudioContext | null = null;
  let blockPriorityUntilMs = 0;

  const ensureContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (ctx && ctx.state !== 'closed') return ctx;
    const win = window as unknown as AudioContextVendorWindow;
    const Ctor = win.AudioContext ?? win.webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      return ctx;
    } catch {
      return null;
    }
  };

  const playOscillatorNote = (
    audioCtx: AudioContext,
    freqHz: number,
    startOffsetSec: number,
    durationSec: number,
    gainLevel: number,
    oscType: OscillatorType
  ): void => {
    const startAt = audioCtx.currentTime + startOffsetSec;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = oscType;
    osc.frequency.setValueAtTime(freqHz, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainLevel), startAt + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.02);
  };

  return {
    async resumeIfSuspended(): Promise<void> {
      const audioCtx = ensureContext();
      if (audioCtx && audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
    },

    playMetronomeTick(tone: MetronomeToneType, volume: number): void {
      if (Date.now() < blockPriorityUntilMs) return;
      const vol = clampVolume(volume);
      if (vol <= 0.01) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      if (tone === 'click') {
        playOscillatorNote(audioCtx, 1320, 0, 0.045, vol * 0.25, 'triangle');
      } else {
        playOscillatorNote(audioCtx, 880, 0, 0.08, vol * 0.22, 'sine');
      }
    },

    playBlockChime(volume: number): void {
      const vol = clampVolume(volume);
      if (vol <= 0.01) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      blockPriorityUntilMs = Date.now() + 700;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      playOscillatorNote(audioCtx, 587.33, 0, 0.16, vol * 0.28, 'sine');
      playOscillatorNote(audioCtx, 880, 0.17, 0.24, vol * 0.28, 'sine');
    },

    playSessionCompleteChime(volume: number): void {
      const vol = clampVolume(volume);
      if (vol <= 0.01) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      playOscillatorNote(audioCtx, 523.25, 0, 0.14, vol * 0.26, 'sine');
      playOscillatorNote(audioCtx, 659.25, 0.14, 0.14, vol * 0.26, 'sine');
      playOscillatorNote(audioCtx, 783.99, 0.28, 0.28, vol * 0.3, 'sine');
    },

    dispose(): void {
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}
