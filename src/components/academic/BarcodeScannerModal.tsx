// FILE: src/components/academic/BarcodeScannerModal.tsx
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { normalizeIsbn } from '@/lib/services/resources-catalog.service';
import { findCatalogResourceByIsbn } from '@/lib/services/student-books.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

interface DetectedBarcodeItem {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcodeItem[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
}

function getNativeBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof candidate === 'function' ? (candidate as BarcodeDetectorCtor) : null;
}

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onSelectCatalogBook: (resource: ResourceCatalogDoc) => Promise<void> | void;
  onFallbackCustomBook?: (isbn: string, customTitle: string) => Promise<void> | void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  isSubmitting = false,
  onClose,
  onSelectCatalogBook,
  onFallbackCustomBook,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const isbnInputId = useId();
  const customTitleId = useId();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const [isbnInput, setIsbnInput] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [matchedResource, setMatchedResource] = useState<ResourceCatalogDoc | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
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
    setCameraActive(false);
  }, []);

  const runIsbnLookup = useCallback(
    async (rawCode: string) => {
      const normalized = normalizeIsbn(rawCode);
      setIsbnInput(normalized);
      setLookupError(null);
      setMatchedResource(null);
      if (normalized.length !== 10 && normalized.length !== 13) {
        setHasSearched(false);
        setLookupError(t('barcodeScanner.invalidIsbn'));
        return;
      }
      setIsSearching(true);
      setHasSearched(false);
      try {
        const found = await findCatalogResourceByIsbn(normalized);
        setMatchedResource(found);
        setHasSearched(true);
        if (found) stopCamera();
      } catch {
        setLookupError(t('barcodeScanner.lookupFailed'));
      } finally {
        setIsSearching(false);
      }
    },
    [stopCamera, t]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    const DetectorCtor = getNativeBarcodeDetectorCtor();
    if (!DetectorCtor) {
      setCameraError(t('barcodeScanner.cameraUnsupported'));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t('barcodeScanner.cameraUnsupported'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      const detector = new DetectorCtor({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
      timerRef.current = window.setInterval(() => {
        const videoEl = videoRef.current;
        if (!videoEl || videoEl.readyState < 2) return;
        void detector
          .detect(videoEl)
          .then((codes) => {
            const firstValue = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim())?.rawValue;
            if (firstValue) {
              stopCamera();
              void runIsbnLookup(firstValue);
            }
          })
          .catch(() => {
            /* Tek kare algılama hatası bir sonraki karede tekrar denenir */
          });
      }, 450);
    } catch {
      stopCamera();
      setCameraError(t('barcodeScanner.cameraPermissionDenied'));
    }
  }, [runIsbnLookup, stopCamera, t]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    setIsbnInput('');
    setCustomTitle('');
    setCameraError(null);
    setLookupError(null);
    setMatchedResource(null);
    setHasSearched(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopCamera();
    };
  }, [isOpen, isSubmitting, onClose, stopCamera]);

  if (!isOpen) return null;

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSearching || isSubmitting) return;
    void runIsbnLookup(isbnInput);
  };

  const handleAssignMatched = async () => {
    if (!matchedResource || isSubmitting) return;
    await onSelectCatalogBook(matchedResource);
    stopCamera();
    onClose();
  };

  const handleAssignCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onFallbackCustomBook || isSubmitting || !customTitle.trim()) return;
    await onFallbackCustomBook(normalizeIsbn(isbnInput), customTitle.trim());
    stopCamera();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <ScanBarcode className="h-5 w-5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">
              {t('barcodeScanner.title')}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label={t('barcodeScanner.closeAria')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-w-0">
          <p className="text-xs text-[var(--text-muted)]">
            {t('barcodeScanner.subtitle')}
          </p>

          {/* Kamera Tarama Alanı */}
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {t('barcodeScanner.cameraSectionTitle')}
              </span>
              {cameraActive ? (
                <Button type="button" variant="secondary" size="sm" onClick={stopCamera}>
                  <CameraOff className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  {t('barcodeScanner.stopCameraBtn')}
                </Button>
              ) : (
                <Button type="button" variant="secondary" size="sm" onClick={() => void startCamera()}>
                  <Camera className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  {t('barcodeScanner.startCameraBtn')}
                </Button>
              )}
            </div>

            {cameraActive && (
              <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 bg-black aspect-video">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-[var(--accent-primary)]/80"
                />
              </div>
            )}

            {cameraError && (
              <p role="status" className="flex items-start gap-1.5 text-xs text-[var(--status-warning)]">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{cameraError}</span>
              </p>
            )}
          </div>

          {/* Manuel ISBN Girişi */}
          <form onSubmit={handleManualSearch} className="space-y-2">
            <label htmlFor={isbnInputId} className="block text-xs font-semibold text-[var(--text-primary)]">
              {t('barcodeScanner.manualLabel')}
            </label>
            <div className="flex items-center gap-2">
              <input
                id={isbnInputId}
                type="text"
                inputMode="numeric"
                value={isbnInput}
                onChange={(e) => setIsbnInput(e.target.value)}
                placeholder={t('barcodeScanner.manualPlaceholder')}
                className="flex-1 min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
              />
              <Button type="submit" variant="primary" size="sm" disabled={isSearching || isSubmitting}>
                {isSearching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                )}
                {t('barcodeScanner.searchBtn')}
              </Button>
            </div>
            {lookupError && (
              <p role="alert" className="text-xs text-[var(--status-danger)]">
                {lookupError}
              </p>
            )}
          </form>

          {/* Eşleşen Katalog Kitabı */}
          {matchedResource && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)]/30 p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {t('barcodeScanner.catalogMatchFound')}
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                    {matchedResource.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    ISBN: {matchedResource.isbn ?? normalizeIsbn(isbnInput)}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-full"
                disabled={isSubmitting}
                onClick={() => void handleAssignMatched()}
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                ) : (
                  <BookOpen className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                )}
                {t('barcodeScanner.assignMatchedBtn')}
              </Button>
            </div>
          )}

          {/* Katalogda Bulunamadı -> Özel Kitap Olarak Ekle */}
          {hasSearched && !matchedResource && onFallbackCustomBook && (
            <form
              onSubmit={handleAssignCustom}
              className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5"
            >
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                {t('barcodeScanner.notFoundHint')}
              </p>
              <label htmlFor={customTitleId} className="block text-xs font-semibold text-[var(--text-primary)]">
                {t('barcodeScanner.customTitleLabel')}
              </label>
              <input
                id={customTitleId}
                type="text"
                required
                maxLength={140}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={t('barcodeScanner.customTitlePlaceholder')}
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
              />
              <Button type="submit" variant="primary" size="sm" className="w-full" disabled={isSubmitting || !customTitle.trim()}>
                {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />}
                {t('barcodeScanner.assignCustomBtn')}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default BarcodeScannerModal;
