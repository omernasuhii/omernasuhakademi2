// FILE: src/components/turnstile/QrCameraScannerModal.tsx
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Camera, QrCode, TriangleAlert } from 'lucide-react';
import { Badge, Button, FormField, Input, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface DetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
}

export interface QrCameraScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

function getBarcodeDetectorCtor(): NativeBarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    BarcodeDetector?: NativeBarcodeDetectorCtor;
  };
  return typeof win.BarcodeDetector === 'function' ? win.BarcodeDetector : null;
}

export function QrCameraScannerModal({
  open,
  onClose,
  onDetected,
}: QrCameraScannerModalProps) {
  const { t } = useI18nStore();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'active' | 'unsupported' | 'error'
  >('starting');
  const [cameraMessage, setCameraMessage] = useState<string>('');
  const [manualCode, setManualCode] = useState<string>('');

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    let scanTimer: number | null = null;
    let isHandlingDetection = false;

    const stopMediaStream = () => {
      if (scanTimer !== null) {
        window.clearInterval(scanTimer);
        scanTimer = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const startCamera = async () => {
      const DetectorCtor = getBarcodeDetectorCtor();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('unsupported');
        setCameraMessage(t('turnstile.camera.mediaUnsupported'));
        return;
      }

      setCameraStatus('starting');
      setCameraMessage('');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });

        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        if (!DetectorCtor) {
          setCameraStatus('unsupported');
          setCameraMessage(t('turnstile.camera.detectorUnsupported'));
          return;
        }

        const detector = new DetectorCtor({ formats: ['qr_code'] });
        setCameraStatus('active');

        scanTimer = window.setInterval(() => {
          if (
            cancelled ||
            isHandlingDetection ||
            !videoRef.current ||
            videoRef.current.readyState < 2
          ) {
            return;
          }
          void detector
            .detect(videoRef.current)
            .then((barcodes) => {
              const found = barcodes.find(
                (b) => typeof b.rawValue === 'string' && b.rawValue.trim().length > 0
              );
              if (found?.rawValue && !cancelled && !isHandlingDetection) {
                isHandlingDetection = true;
                const cleanValue = found.rawValue.trim();
                stopMediaStream();
                onDetectedRef.current(cleanValue);
              }
            })
            .catch(() => undefined);
        }, 280);
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('error');
        setCameraMessage(
          err instanceof Error
            ? err.message
            : t('turnstile.camera.permissionError')
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopMediaStream();
    };
  }, [open, t]);

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    setManualCode('');
    onDetected(clean);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('turnstile.camera.modalTitle')}
      description={t('turnstile.camera.modalSubtitle')}
      size="md"
    >
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <video
            ref={videoRef}
            playsInline
            muted
            className="aspect-video w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-40 w-40 rounded-2xl border-2 border-[var(--accent-primary)] bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]" />
          </div>
          <div className="absolute left-3 top-3">
            <Badge
              tone={
                cameraStatus === 'active'
                  ? 'success'
                  : cameraStatus === 'starting'
                    ? 'info'
                    : 'warning'
              }
            >
              <span className="inline-flex items-center gap-1">
                <Camera className="h-3 w-3" />
                {cameraStatus === 'active'
                  ? t('turnstile.camera.scanningBadge')
                  : cameraStatus === 'starting'
                    ? t('common.loading')
                    : t('turnstile.camera.fallbackBadge')}
              </span>
            </Badge>
          </div>
        </div>

        {(cameraStatus === 'unsupported' || cameraStatus === 'error') && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-primary)]">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
            <span>{cameraMessage}</span>
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
          <FormField
            label={t('turnstile.camera.manualFallbackLabel')}
            hint={t('turnstile.camera.manualFallbackHint')}
          >
            <div className="flex gap-2">
              <Input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="RES-XXXX-XXXX / EVT-... / FOC-..."
              />
              <Button
                type="submit"
                variant="primary"
                disabled={!manualCode.trim()}
                leftIcon={<QrCode className="h-4 w-4" />}
              >
                {t('turnstile.camera.submitCodeCta')}
              </Button>
            </div>
          </FormField>
        </form>
      </div>
    </Modal>
  );
}
