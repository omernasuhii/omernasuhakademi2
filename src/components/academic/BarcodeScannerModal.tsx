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
import {
  lookupBookByBarcode,
  submitCommunityBarcodeBook,
} from '@/lib/services/book-barcode-consensus.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceType } from '@/lib/types/constants';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  BOOK_RESOURCE_TYPE_LABELS,
  isValidBookBarcode,
  normalizeBookBarcode,
  SELECTABLE_BOOK_RESOURCE_TYPES,
} from '@/lib/utils/book-question-consensus';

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

export interface BarcodeScannerOptionItem {
  id: string;
  title: string;
}

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  isSubmitting?: boolean;
  actorUid?: string | null;
  defaultLevelId?: string | null;
  defaultSubjectId?: string | null;
  defaultSubjectTitle?: string | null;
  defaultResourceType?: ResourceType;
  levels?: readonly BarcodeScannerOptionItem[];
  subjects?: readonly BarcodeScannerOptionItem[];
  onClose: () => void;
  onSelectCatalogBook: (resource: ResourceCatalogDoc) => Promise<void> | void;
  onCreatedCommunityBook?: (resource: ResourceCatalogDoc) => Promise<void> | void;
  onFallbackCustomBook?: (isbn: string, customTitle: string) => Promise<void> | void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  isSubmitting = false,
  actorUid,
  defaultLevelId = null,
  defaultSubjectId = null,
  defaultSubjectTitle = null,
  defaultResourceType = 'question_bank',
  levels = [],
  subjects = [],
  onClose,
  onSelectCatalogBook,
  onCreatedCommunityBook,
  onFallbackCustomBook,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const authUid = firebaseUser?.uid ?? null;
  const resolvedActorUid = actorUid ?? authUid;

  const headingId = useId();
  const isbnInputId = useId();
  const bookTitleId = useId();
  const publisherId = useId();
  const resourceTypeId = useId();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const [isbnInput, setIsbnInput] = useState('');
  const [bookTitle, setBookTitle] = useState('');
  const [publisher, setPublisher] = useState('');
  const [resourceType, setResourceType] = useState<ResourceType>(defaultResourceType);
  const [levelId, setLevelId] = useState<string>(defaultLevelId ?? '');
  const [subjectId, setSubjectId] = useState<string>(defaultSubjectId ?? '');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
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
      const normalized = normalizeBookBarcode(rawCode);
      setIsbnInput(normalized);
      setLookupError(null);
      setMatchedResource(null);
      if (!isValidBookBarcode(normalized)) {
        setHasSearched(false);
        setLookupError('Geçerli bir 10 veya 13 haneli barkod (ISBN) numarası girin.');
        return;
      }
      setIsSearching(true);
      setHasSearched(false);
      try {
        const res = await lookupBookByBarcode(normalized);
        setMatchedResource(res.resource);
        setHasSearched(true);
        if (res.resource) stopCamera();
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
    if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Tarayıcı kamera barkod taramayı desteklemiyor; barkod numarasını aşağıya manuel girebilirsiniz.'
      );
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
            const firstValue = codes.find(
              (c) => typeof c.rawValue === 'string' && c.rawValue.trim()
            )?.rawValue;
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
      setCameraError(
        'Kamera izni alınamadı. Tarayıcı iznini kontrol edin veya barkodu manuel girin.'
      );
    }
  }, [runIsbnLookup, stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    setIsbnInput('');
    setBookTitle('');
    setPublisher('');
    setResourceType(defaultResourceType);
    setLevelId(defaultLevelId ?? '');
    setSubjectId(defaultSubjectId ?? '');
    setCameraError(null);
    setLookupError(null);
    setMatchedResource(null);
    setHasSearched(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !isCreating) {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopCamera();
    };
  }, [
    isOpen,
    isSubmitting,
    isCreating,
    onClose,
    stopCamera,
    defaultLevelId,
    defaultSubjectId,
    defaultResourceType,
  ]);

  if (!isOpen) return null;

  const busy = isSubmitting || isCreating;

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSearching || busy) return;
    void runIsbnLookup(isbnInput);
  };

  const handleAssignMatched = async () => {
    if (!matchedResource || busy) return;
    await onSelectCatalogBook(matchedResource);
    stopCamera();
    onClose();
  };

  const handleCreateBarcodeBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !bookTitle.trim()) return;
    const normalized = normalizeBookBarcode(isbnInput);
    if (!isValidBookBarcode(normalized)) {
      setLookupError('Geçerli bir 10 veya 13 haneli barkod numarası gereklidir.');
      return;
    }

    setLookupError(null);
    setIsCreating(true);
    try {
      if (resolvedActorUid) {
        const chosenSubjectTitle =
          subjects.find((s) => s.id === subjectId)?.title ?? defaultSubjectTitle ?? null;
        const result = await submitCommunityBarcodeBook({
          actorUid: resolvedActorUid,
          isbn: normalized,
          title: bookTitle.trim(),
          publisher: publisher.trim() || null,
          resourceType,
          levelId: levelId || null,
          subjectId: subjectId || null,
          subjectTitle: chosenSubjectTitle,
        });
        if (onCreatedCommunityBook) {
          await onCreatedCommunityBook(result.resource);
        } else {
          await onSelectCatalogBook(result.resource);
        }
        stopCamera();
        onClose();
      } else if (onFallbackCustomBook) {
        await onFallbackCustomBook(normalized, bookTitle.trim());
        stopCamera();
        onClose();
      } else {
        setLookupError('Kitap eklemek için oturum bilgisi gereklidir.');
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Barkodlu kitap kaydedilemedi.');
    } finally {
      setIsCreating(false);
    }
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
            <ScanBarcode
              className="h-5 w-5 shrink-0 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <h2
              id={headingId}
              className="truncate text-base font-semibold text-[var(--text-primary)]"
            >
              Barkodlu Kitap Ekle
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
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
            Kitabın arkasındaki 10 veya 13 haneli barkodu kamerayla okutun ya da manuel girin.
            Aynı barkodlu kitaplar tüm öğrenciler için ortak katalogda eşleşir.
          </p>

          {/* Kamera Tarama Alanı */}
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Kamera ile Barkod Tara
              </span>
              {cameraActive ? (
                <Button type="button" variant="secondary" size="sm" onClick={stopCamera}>
                  <CameraOff className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Kamerayı Kapat
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void startCamera()}
                >
                  <Camera className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Kamerayı Aç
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
              <p
                role="status"
                className="flex items-start gap-1.5 text-xs text-[var(--status-warning)]"
              >
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{cameraError}</span>
              </p>
            )}
          </div>

          {/* Manuel ISBN Girişi */}
          <form onSubmit={handleManualSearch} className="space-y-2">
            <label
              htmlFor={isbnInputId}
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Barkod / ISBN Numarası (Zorunlu)
            </label>
            <div className="flex items-center gap-2">
              <input
                id={isbnInputId}
                type="text"
                inputMode="numeric"
                value={isbnInput}
                onChange={(e) => {
                  setIsbnInput(e.target.value);
                  setHasSearched(false);
                  setMatchedResource(null);
                  setLookupError(null);
                }}
                placeholder="Örn: 9786051234567"
                className="flex-1 min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={isSearching || busy}
              >
                {isSearching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                )}
                Sorgula
              </Button>
            </div>
            {lookupError && (
              <p role="alert" className="text-xs text-[var(--status-danger)]">
                {lookupError}
              </p>
            )}
          </form>

          {/* Eşleşen Ortak Katalog Kitabı */}
          {matchedResource && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)]/25 p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="h-4 w-4 mt-0.5 shrink-0 text-[var(--status-success)]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--status-success)]">
                    Ortak Katalogda Eşleşti
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                    {matchedResource.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                    ISBN {matchedResource.isbn ?? normalizeBookBarcode(isbnInput)} ·{' '}
                    {BOOK_RESOURCE_TYPE_LABELS[matchedResource.resourceType] ?? 'Kitap'} ·{' '}
                    {matchedResource.verificationStatus === 'verified'
                      ? 'Yönetici Onaylı'
                      : 'Topluluk Önerisi (Onay Bekliyor)'}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-full"
                disabled={busy}
                onClick={() => void handleAssignMatched()}
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                ) : (
                  <BookOpen className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                )}
                Kitaplığa Ekle
              </Button>
            </div>
          )}

          {/* Barkod Katalogda Yok -> Yeni Ortak Barkodlu Kitap Kaydı (Anında Kullan, Yönetici Onayına Düşer) */}
          {hasSearched && !matchedResource && (
            <form
              onSubmit={(e) => void handleCreateBarcodeBook(e)}
              className="rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-3"
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Yeni Barkodlu Kitap Öner
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Bu barkod katalogda henüz kayıtlı değil. Kaydettiğinizde hemen kullanabilir,
                  yönetici onayıyla tüm öğrencilerle paylaşabilirsiniz.
                </p>
              </div>

              <div className="space-y-2">
                <div>
                  <label
                    htmlFor={bookTitleId}
                    className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
                  >
                    Kitap Adı *
                  </label>
                  <input
                    id={bookTitleId}
                    type="text"
                    required
                    maxLength={180}
                    value={bookTitle}
                    onChange={(e) => setBookTitle(e.target.value)}
                    placeholder="Örn: 345 TYT Matematik Soru Bankası"
                    className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={resourceTypeId}
                      className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      Kaynak Türü
                    </label>
                    <select
                      id={resourceTypeId}
                      value={resourceType}
                      onChange={(e) => setResourceType(e.target.value as ResourceType)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                    >
                      {SELECTABLE_BOOK_RESOURCE_TYPES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={publisherId}
                      className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      Yayınevi (Opsiyonel)
                    </label>
                    <input
                      id={publisherId}
                      type="text"
                      maxLength={100}
                      value={publisher}
                      onChange={(e) => setPublisher(e.target.value)}
                      placeholder="Örn: ÜçDörtBeş"
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                    />
                  </div>
                </div>

                {(levels.length > 0 || subjects.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {levels.length > 0 && (
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]">
                          Sınav / Sınıf Düzeyi
                        </label>
                        <select
                          value={levelId}
                          onChange={(e) => setLevelId(e.target.value)}
                          className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                        >
                          <option value="">Seçiniz</option>
                          {levels.map((lvl) => (
                            <option key={lvl.id} value={lvl.id}>
                              {lvl.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {subjects.length > 0 && (
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[var(--text-primary)]">
                          Ders
                        </label>
                        <select
                          value={subjectId}
                          onChange={(e) => setSubjectId(e.target.value)}
                          className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                        >
                          <option value="">Seçiniz</option>
                          {subjects.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="w-full"
                disabled={busy || !bookTitle.trim()}
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />}
                Kaydet, Kitaplığa Ekle ve Onaya Gönder
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default BarcodeScannerModal;
