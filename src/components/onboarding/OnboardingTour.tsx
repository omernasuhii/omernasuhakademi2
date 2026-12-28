// FILE: src/components/onboarding/OnboardingTour.tsx
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import type { OnboardingTourDefinition, TourPreferredPlacement } from '@/lib/config/onboarding-tours.config';
import type { OnboardingTourOutcome } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface OnboardingTourProps {
  isOpen: boolean;
  definition: OnboardingTourDefinition;
  onFinish: (outcome: OnboardingTourOutcome) => void;
}

interface RectBox { top: number; left: number; width: number; height: number; }
interface PopoverCoords { centered: boolean; top: number; left: number; }

const SPOTLIGHT_PADDING = 8;
const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 14;
const DEFAULT_CARD_HEIGHT = 230;

function escapeTourSelector(tourId: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(tourId);
  return tourId.replace(/["\\]/g, '\\$&');
}

function findVisibleTourTarget(targetTourId?: string | null): HTMLElement | null {
  if (!targetTourId || typeof document === 'undefined' || typeof window === 'undefined') return null;
  const candidates = document.querySelectorAll<HTMLElement>(`[data-tour-id="${escapeTourSelector(targetTourId)}"]`);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const el of candidates) {
    if (el.getClientRects().length === 0) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.right <= 0 || rect.left >= vw || rect.bottom <= 0 || rect.top >= vh) continue;
    return el;
  }
  return null;
}

function clampValue(val: number, min: number, max: number): number {
  return max < min ? min : Math.min(Math.max(val, min), max);
}

const PLACEMENT_ORDER: Record<Exclude<TourPreferredPlacement, 'center'>, readonly ('bottom' | 'top' | 'right' | 'left')[]> = {
  auto: ['bottom', 'top', 'right', 'left'],
  bottom: ['bottom', 'top', 'right', 'left'],
  top: ['top', 'bottom', 'right', 'left'],
  right: ['right', 'left', 'bottom', 'top'],
  left: ['left', 'right', 'bottom', 'top'],
};

function computePopoverCoords(
  targetRect: RectBox | null,
  cardWidth: number,
  cardHeight: number,
  preferred: TourPreferredPlacement | undefined,
  vw: number,
  vh: number
): PopoverCoords {
  if (!targetRect || preferred === 'center') return { centered: true, top: 0, left: 0 };

  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - cardWidth - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - cardHeight - VIEWPORT_MARGIN);
  const centerX = targetRect.left + targetRect.width / 2 - cardWidth / 2;
  const centerY = targetRect.top + targetRect.height / 2 - cardHeight / 2;

  const sTop = targetRect.top - SPOTLIGHT_PADDING;
  const sBottom = targetRect.top + targetRect.height + SPOTLIGHT_PADDING;
  const sLeft = targetRect.left - SPOTLIGHT_PADDING;
  const sRight = targetRect.left + targetRect.width + SPOTLIGHT_PADDING;

  for (const side of PLACEMENT_ORDER[preferred ?? 'auto']) {
    if (side === 'bottom' && sBottom + POPOVER_GAP + cardHeight <= vh - VIEWPORT_MARGIN) {
      return { centered: false, top: sBottom + POPOVER_GAP, left: clampValue(centerX, VIEWPORT_MARGIN, maxLeft) };
    }
    if (side === 'top' && sTop - POPOVER_GAP - cardHeight >= VIEWPORT_MARGIN) {
      return { centered: false, top: sTop - POPOVER_GAP - cardHeight, left: clampValue(centerX, VIEWPORT_MARGIN, maxLeft) };
    }
    if (side === 'right' && sRight + POPOVER_GAP + cardWidth <= vw - VIEWPORT_MARGIN) {
      return { centered: false, top: clampValue(centerY, VIEWPORT_MARGIN, maxTop), left: sRight + POPOVER_GAP };
    }
    if (side === 'left' && sLeft - POPOVER_GAP - cardWidth >= VIEWPORT_MARGIN) {
      return { centered: false, top: clampValue(centerY, VIEWPORT_MARGIN, maxTop), left: sLeft - POPOVER_GAP - cardWidth };
    }
  }

  const fallbackTop =
    vh - sBottom >= sTop
      ? clampValue(sBottom + POPOVER_GAP, VIEWPORT_MARGIN, maxTop)
      : clampValue(sTop - POPOVER_GAP - cardHeight, VIEWPORT_MARGIN, maxTop);
  return { centered: false, top: fallbackTop, left: clampValue(centerX, VIEWPORT_MARGIN, maxLeft) };
}

export function OnboardingTour({ isOpen, definition, onFinish }: OnboardingTourProps) {
  const { t } = useI18nStore();
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords>({ centered: true, top: 0, left: 0 });
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const steps = definition.steps;
  const totalSteps = steps.length;
  const safeIndex = Math.min(Math.max(stepIndex, 0), Math.max(0, totalSteps - 1));
  const activeStep = steps[safeIndex];

  useEffect(() => {
    if (isOpen) setStepIndex(0);
  }, [isOpen, definition.tourKey]);

  const measureAndPosition = useCallback(() => {
    if (!isOpen || !activeStep || typeof window === 'undefined') {
      setTargetRect(null);
      return;
    }
    const targetEl = findVisibleTourTarget(activeStep.targetTourId);
    const domRect = targetEl ? targetEl.getBoundingClientRect() : null;
    const nextRect: RectBox | null = domRect
      ? { top: domRect.top, left: domRect.left, width: domRect.width, height: domRect.height }
      : null;
    setTargetRect(nextRect);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const measured = popoverRef.current?.getBoundingClientRect();
    const cardWidth = measured?.width && measured.width > 0 ? measured.width : Math.min(360, vw - 24);
    const cardHeight = measured?.height && measured.height > 0 ? measured.height : DEFAULT_CARD_HEIGHT;
    setPopoverCoords(computePopoverCoords(nextRect, cardWidth, cardHeight, activeStep.preferredPlacement, vw, vh));
  }, [isOpen, activeStep]);

  useEffect(() => {
    if (!isOpen || !activeStep || typeof window === 'undefined') return;
    const targetEl = findVisibleTourTarget(activeStep.targetTourId);
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    if (rect.top < VIEWPORT_MARGIN || rect.bottom > window.innerHeight - VIEWPORT_MARGIN) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [isOpen, activeStep]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    measureAndPosition();
    const rafId = window.requestAnimationFrame(measureAndPosition);
    window.addEventListener('resize', measureAndPosition);
    window.addEventListener('scroll', measureAndPosition, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measureAndPosition);
      window.removeEventListener('scroll', measureAndPosition, true);
    };
  }, [isOpen, measureAndPosition, safeIndex]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onFinish('skipped');
      } else if (event.key === 'ArrowRight' && safeIndex < totalSteps - 1) {
        event.preventDefault();
        setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
      } else if (event.key === 'ArrowLeft' && safeIndex > 0) {
        event.preventDefault();
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, safeIndex, totalSteps, onFinish]);

  if (!isOpen || !activeStep || totalSteps === 0) return null;

  const isFirstStep = safeIndex === 0;
  const isLastStep = safeIndex === totalSteps - 1;

  return (
    <div className="fixed inset-0 z-[calc(var(--z-drawer,60)+16)] pointer-events-none">
      {/* Dış tıklamada kazara kapanmayı engelleyen arka plan kalkanı */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 pointer-events-auto ${
          targetRect ? 'bg-transparent' : 'bg-[rgba(2,6,23,0.68)] backdrop-blur-[2px]'
        }`}
      />

      {targetRect && (
        <div
          aria-hidden="true"
          style={{
            top: targetRect.top - SPOTLIGHT_PADDING,
            left: targetRect.left - SPOTLIGHT_PADDING,
            width: targetRect.width + SPOTLIGHT_PADDING * 2,
            height: targetRect.height + SPOTLIGHT_PADDING * 2,
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.68)',
          }}
          className="fixed rounded-[12px] border-2 border-[var(--accent-primary)] pointer-events-none z-[calc(var(--z-drawer,60)+18)] transition-all duration-200 ease-out"
        />
      )}

      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('onboardingTour.dialogAria')}
        style={
          popoverCoords.centered
            ? { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
            : { top: popoverCoords.top, left: popoverCoords.left }
        }
        className="fixed w-[min(360px,calc(100vw-24px))] pointer-events-auto z-[calc(var(--z-drawer,60)+20)] rounded-[var(--shell-radius-lg,16px)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[var(--shadow-glass)] p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="h-7 w-7 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0"
            >
              <Compass size={15} aria-hidden={true} />
            </span>
            <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums whitespace-nowrap">
              {t('onboardingTour.stepCounter', { current: safeIndex + 1, total: totalSteps })}
            </span>
            <div className="flex items-center gap-1 ml-1" aria-hidden="true">
              {steps.map((step, idx) => (
                <span
                  key={step.id}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIndex
                      ? 'w-4 bg-[var(--accent-primary)]'
                      : idx < safeIndex
                        ? 'w-1.5 bg-[color-mix(in_srgb,var(--accent-primary)_50%,transparent)]'
                        : 'w-1.5 bg-[var(--border-strong)]'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onFinish('skipped')}
            aria-label={t('onboardingTour.closeAria')}
            title={t('onboardingTour.closeAria')}
            className="h-7 w-7 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={14} aria-hidden={true} />
          </button>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-[length:var(--text-base)] font-bold text-[var(--text-primary)] leading-snug">
            {t(activeStep.titleKey)}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
            {t(activeStep.descriptionKey)}
          </p>
        </div>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onFinish('skipped')}
            className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2 py-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-surface-hover)] transition-colors whitespace-nowrap cursor-pointer"
          >
            {t('onboardingTour.skip')}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {!isFirstStep && (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                className="h-9 px-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[length:var(--text-xs)] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ChevronLeft size={14} aria-hidden={true} />
                <span>{t('onboardingTour.back')}</span>
              </button>
            )}

            {!isLastStep ? (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1))}
                className="h-9 px-3.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{t('onboardingTour.next')}</span>
                <ChevronRight size={14} aria-hidden={true} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFinish('completed')}
                className="h-9 px-4 rounded-[var(--radius-md)] bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer"
              >
                {t('onboardingTour.finish')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
