// FILE: src/components/ai/SvgDiagramAndTtsPlayer.tsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Shapes,
  Square,
  Volume2,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface SvgDiagramAndTtsPlayerProps {
  diagramSvg?: string | null;
  ttsScript?: string | null;
  fallbackText?: string;
}

const MAX_SVG_LENGTH = 24_000;

/**
 * İstemci tarafında ekstra XSS savunma katmanı:
 * Yalnızca `<svg ...>...</svg>` kökünü kabul eder; `<script>`, `<foreignObject>`,
 * `<iframe>`, `on*` event attribute'ları ve `javascript:` şemalarını temizler.
 */
export function sanitizeClientDiagramSvg(rawSvg: string | null | undefined): string | null {
  if (!rawSvg || typeof rawSvg !== 'string') return null;
  const trimmed = rawSvg.trim();
  if (!trimmed || trimmed.length > MAX_SVG_LENGTH) return null;

  const startIdx = trimmed.toLowerCase().indexOf('<svg');
  const endIdx = trimmed.toLowerCase().lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;

  let svg = trimmed.slice(startIdx, endIdx + 6);
  svg = svg
    .replace(/<\s*(script|foreignObject|iframe|object|embed|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');

  if (!svg.toLowerCase().startsWith('<svg') || !svg.toLowerCase().endsWith('</svg>')) {
    return null;
  }
  return svg;
}

const SPEED_OPTIONS = [0.85, 1, 1.25] as const;

export const SvgDiagramAndTtsPlayer: React.FC<SvgDiagramAndTtsPlayerProps> = ({
  diagramSvg,
  ttsScript,
  fallbackText,
}) => {
  const { t } = useI18nStore();
  const safeSvg = useMemo(() => sanitizeClientDiagramSvg(diagramSvg), [diagramSvg]);
  const spokenText = useMemo(() => {
    const primary = ttsScript?.trim();
    if (primary) return primary;
    return fallbackText?.trim() ?? '';
  }, [ttsScript, fallbackText]);

  const [isExpanded, setIsExpanded] = useState(false);
  const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const isTtsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      utteranceRef.current = null;
    };
  }, [spokenText]);

  const handlePlay = () => {
    if (!isTtsSupported || !spokenText) return;
    const synth = window.speechSynthesis;

    if (speechState === 'paused') {
      synth.resume();
      setSpeechState('playing');
      return;
    }

    synth.cancel();
    const utterance = new window.SpeechSynthesisUtterance(spokenText);
    utterance.lang = 'tr-TR';
    utterance.rate = rate;

    const voices = synth.getVoices();
    const turkishVoice = voices.find((v) => v.lang.toLowerCase().startsWith('tr'));
    if (turkishVoice) {
      utterance.voice = turkishVoice;
    }

    utterance.onend = () => setSpeechState('idle');
    utterance.onerror = () => setSpeechState('idle');
    utteranceRef.current = utterance;
    setSpeechState('playing');
    synth.speak(utterance);
  };

  const handlePause = () => {
    if (!isTtsSupported || speechState !== 'playing') return;
    window.speechSynthesis.pause();
    setSpeechState('paused');
  };

  const handleStop = () => {
    if (!isTtsSupported) return;
    window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setSpeechState('idle');
  };

  if (!safeSvg && !spokenText) return null;

  return (
    <div className="space-y-3">
      {/* TTS Sesli Anlatım Çubuğu */}
      {spokenText && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Volume2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {t('photoSolver.ttsTitle')}
            </span>
          </div>

          {!isTtsSupported ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('photoSolver.ttsUnsupported')}
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {speechState === 'playing' ? (
                <Button type="button" variant="secondary" size="sm" leftIcon={<Pause className="h-3.5 w-3.5" />} onClick={handlePause}>
                  {t('photoSolver.ttsPauseBtn')}
                </Button>
              ) : (
                <Button type="button" variant="primary" size="sm" leftIcon={<Play className="h-3.5 w-3.5" />} onClick={handlePlay}>
                  {speechState === 'paused' ? t('photoSolver.ttsResumeBtn') : t('photoSolver.ttsPlayBtn')}
                </Button>
              )}
              {speechState !== 'idle' && (
                <Button type="button" variant="ghost" size="sm" leftIcon={<Square className="h-3.5 w-3.5" />} onClick={handleStop}>
                  {t('photoSolver.ttsStopBtn')}
                </Button>
              )}
              <div className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                {SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setRate(opt);
                      if (speechState !== 'idle') {
                        handleStop();
                      }
                    }}
                    className={`rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors ${
                      rate === opt
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt}x
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Güvenli Ölçeklenebilir SVG Diyagram Kartı */}
      {safeSvg && (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shapes className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {t('photoSolver.svgDiagramTitle')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              aria-label={isExpanded ? t('photoSolver.svgCollapseAria') : t('photoSolver.svgExpandAria')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            >
              {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div
            className={`w-full overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-white p-3 flex items-center justify-center ${
              isExpanded ? 'min-h-[340px]' : 'max-h-[260px]'
            }`}
            dangerouslySetInnerHTML={{ __html: safeSvg }}
          />
        </div>
      )}
    </div>
  );
};

export default SvgDiagramAndTtsPlayer;
