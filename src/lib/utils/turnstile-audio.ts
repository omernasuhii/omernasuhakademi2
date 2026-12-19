// FILE: src/lib/utils/turnstile-audio.ts

export interface TurnstileAudioEngine {
  playGrantedBeep: () => void;
  playDeniedBuzz: () => void;
  playDebounceTick: () => void;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  dispose: () => void;
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    webkitAudioContext?: AudioContextCtor;
  };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Sıfır Harici Dosyalı Web Audio API Turnike Ses Motoru:
 * Onay (ikili parlak ton), Red (çift düşük ikaz), Anti-Passback (kısa tıklama).
 */
export function createTurnstileAudioEngine(
  initialMuted = false
): TurnstileAudioEngine {
  let ctx: AudioContext | null = null;
  let muted = initialMuted;

  const ensureContext = (): AudioContext | null => {
    if (muted) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!ctx) {
      try {
        ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  };

  const playTone = (
    audioCtx: AudioContext,
    freq: number,
    startOffsetSec: number,
    durationSec: number,
    type: OscillatorType,
    peakGain: number
  ) => {
    const startAt = audioCtx.currentTime + startOffsetSec;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);

    gain.gain.setValueAtTime(0.001, startAt);
    gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + durationSec);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.01);
  };

  return {
    playGrantedBeep() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, 880, 0, 0.09, 'sine', 0.16);
      playTone(audioCtx, 1318.51, 0.095, 0.16, 'triangle', 0.18);
    },
    playDeniedBuzz() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, 220, 0, 0.13, 'sawtooth', 0.12);
      playTone(audioCtx, 165, 0.15, 0.2, 'sawtooth', 0.13);
    },
    playDebounceTick() {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      playTone(audioCtx, 540, 0, 0.075, 'sine', 0.1);
    },
    setMuted(nextMuted: boolean) {
      muted = Boolean(nextMuted);
    },
    isMuted() {
      return muted;
    },
    dispose() {
      if (ctx) {
        const toClose = ctx;
        ctx = null;
        void toClose.close().catch(() => undefined);
      }
    },
  };
}
