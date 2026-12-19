// FILE: src/lib/utils/hid-scanner.ts

export type ScannedCodeKind =
  | 'event_ticket'
  | 'library_reservation'
  | 'student_code'
  | 'email'
  | 'card_uid';

export interface ClassifiedScanCode {
  kind: ScannedCodeKind;
  normalizedCode: string;
  label: string;
}

export function classifyScannedCode(rawCode: string): ClassifiedScanCode {
  const trimmed = rawCode.trim();
  const upper = trimmed.toUpperCase();

  if (upper.startsWith('EVT-')) {
    return {
      kind: 'event_ticket',
      normalizedCode: upper,
      label: 'Etkinlik Bileti',
    };
  }
  if (upper.startsWith('RES-')) {
    return {
      kind: 'library_reservation',
      normalizedCode: upper,
      label: 'Kütüphane Masa Rezervasyonu',
    };
  }
  if (upper.startsWith('FOC-')) {
    return {
      kind: 'student_code',
      normalizedCode: upper,
      label: 'Üye Dijital Kimlik Kodu',
    };
  }
  if (trimmed.includes('@')) {
    return {
      kind: 'email',
      normalizedCode: trimmed.toLowerCase(),
      label: 'E-posta ile Üye',
    };
  }
  return {
    kind: 'card_uid',
    normalizedCode: upper,
    label: 'RFID / NFC Kart UID',
  };
}

export interface AttachHidScannerOptions {
  enabled: boolean;
  onScan: (code: string) => void;
  minLength?: number;
  maxKeystrokeIntervalMs?: number;
}

function isInteractiveInputElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.dataset.hidCapture === 'true') return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

/**
 * USB RFID / NFC & Barkod (Keyboard-Wedge HID) Dinleyicisi:
 * Hızlı seri tuş vuruşlarını (<= maxKeystrokeIntervalMs) normal insan yazımından ayırır
 * ve `Enter` geldiğinde yakalanan kart/QR kodunu `onScan` callback'ine iletir.
 */
export function attachHidScannerListener(
  options: AttachHidScannerOptions
): () => void {
  if (typeof window === 'undefined' || !options.enabled) {
    return () => undefined;
  }

  const minLength = options.minLength ?? 4;
  const maxIntervalMs = options.maxKeystrokeIntervalMs ?? 65;

  let buffer = '';
  let lastKeyAt = 0;
  let fastHits = 0;
  let resetTimer: number | null = null;

  const resetBuffer = () => {
    buffer = '';
    fastHits = 0;
    lastKeyAt = 0;
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (isInteractiveInputElement(event.target)) {
      return;
    }

    const now = performance.now();

    if (event.key === 'Enter') {
      const candidate = buffer.trim();
      const validSpeed = fastHits >= Math.max(2, minLength - 2);
      const isCaptureTarget =
        event.target instanceof HTMLElement &&
        event.target.dataset.hidCapture === 'true';

      if (candidate.length >= minLength && (validSpeed || isCaptureTarget)) {
        event.preventDefault();
        resetBuffer();
        options.onScan(candidate);
      } else {
        resetBuffer();
      }
      return;
    }

    if (event.key.length === 1) {
      if (lastKeyAt > 0 && now - lastKeyAt > Math.max(maxIntervalMs * 2.5, 160)) {
        buffer = '';
        fastHits = 0;
      } else if (lastKeyAt > 0 && now - lastKeyAt <= maxIntervalMs) {
        fastHits += 1;
      }
      buffer += event.key;
      lastKeyAt = now;

      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
      }
      resetTimer = window.setTimeout(resetBuffer, 320);
    }
  };

  window.addEventListener('keydown', handleKeyDown);
  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    resetBuffer();
  };
}
