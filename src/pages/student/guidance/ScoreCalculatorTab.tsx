// FILE: src/pages/student/guidance/ScoreCalculatorTab.tsx
import React, { useMemo, useState } from 'react';
import { ArrowRight, Calculator, Sparkles } from 'lucide-react';
import { Badge, Button, Card, Input, toast } from '@/components/ui';
import { examsService } from '@/lib/services/exams.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  calculateLgsScore,
  calculateYksScores,
  computeSubjectNet,
  type CorrectWrongPair,
  type LgsCalculatorInput,
  type YksCalculatorInput,
  type YksTrackMode,
} from '@/lib/utils/guidance-engines';
import type { TercihTransferFilter } from './TercihRobotTab';

export interface ScoreCalculatorTabProps {
  studentUid: string;
  onTransferToTercih: (filter: TercihTransferFilter) => void;
}

type ExamMode = 'YKS' | 'LGS';

const EMPTY_PAIR: CorrectWrongPair = { correct: 0, wrong: 0 };

const INITIAL_YKS: YksCalculatorInput = {
  diplomaScore: 85,
  isBrokenObp: false,
  tyt: {
    turkce: { correct: 30, wrong: 4 },
    sosyal: { correct: 15, wrong: 2 },
    matematik: { correct: 25, wrong: 3 },
    fen: { correct: 14, wrong: 2 },
  },
  ayt: {
    matematik: { correct: 25, wrong: 3 },
    fizik: { correct: 9, wrong: 2 },
    kimya: { correct: 10, wrong: 1 },
    biyoloji: { correct: 10, wrong: 1 },
    edebiyat: { ...EMPTY_PAIR },
    tarih1: { ...EMPTY_PAIR },
    cografya1: { ...EMPTY_PAIR },
    tarih2: { ...EMPTY_PAIR },
    cografya2: { ...EMPTY_PAIR },
    felsefe: { ...EMPTY_PAIR },
    din: { ...EMPTY_PAIR },
    ydt: { ...EMPTY_PAIR },
  },
};

const INITIAL_LGS: LgsCalculatorInput = {
  turkce: { correct: 17, wrong: 2 },
  matematik: { correct: 15, wrong: 2 },
  fen: { correct: 17, wrong: 1 },
  inkilap: { correct: 9, wrong: 1 },
  din: { correct: 9, wrong: 0 },
  ingilizce: { correct: 9, wrong: 1 },
};

export const ScoreCalculatorTab: React.FC<ScoreCalculatorTabProps> = ({
  studentUid,
  onTransferToTercih,
}) => {
  const { t, formatNumber } = useI18nStore();
  const [mode, setMode] = useState<ExamMode>('YKS');
  const [yks, setYks] = useState<YksCalculatorInput>(INITIAL_YKS);
  const [lgs, setLgs] = useState<LgsCalculatorInput>(INITIAL_LGS);
  const [isLoadingExam, setIsLoadingExam] = useState(false);

  const yksResult = useMemo(() => calculateYksScores(yks), [yks]);
  const lgsResult = useMemo(() => calculateLgsScore(lgs), [lgs]);

  const handleFillFromLatestExam = async () => {
    if (!studentUid || isLoadingExam) return;
    setIsLoadingExam(true);
    try {
      const page = await examsService.listStudentExamsPaginated(studentUid, { limit: 5 });
      const latest = page.items[0];
      if (!latest) {
        toast.info(t('studentGuidance.calc.noExamFound'));
        return;
      }
      const scores = latest.scores ?? {};
      const pick = (keys: readonly string[]): CorrectWrongPair => {
        for (const [k, v] of Object.entries(scores)) {
          const low = k.toLowerCase();
          if (keys.some((needle) => low.includes(needle))) {
            return { correct: v.correct ?? 0, wrong: v.wrong ?? 0 };
          }
        }
        return { correct: 0, wrong: 0 };
      };

      if (latest.examType.toUpperCase().includes('LGS')) {
        setMode('LGS');
        setLgs({
          turkce: pick(['turkce', 'türkçe']),
          matematik: pick(['mat']),
          fen: pick(['fen']),
          inkilap: pick(['inkilap', 'sosyal']),
          din: pick(['din']),
          ingilizce: pick(['ing', 'dil']),
        });
      } else {
        setMode('YKS');
        setYks((prev) => ({
          ...prev,
          tyt: {
            turkce: pick(['turkce', 'türkçe']),
            sosyal: pick(['sosyal']),
            matematik: pick(['tyt_mat', 'matematik']),
            fen: pick(['fen']),
          },
        }));
      }
      toast.success(t('studentGuidance.calc.filledFromExam', { name: latest.examName }));
    } catch {
      toast.error(t('studentGuidance.calc.fillFailed'));
    } finally {
      setIsLoadingExam(false);
    }
  };

  const renderPairRow = (
    label: string,
    maxQ: number,
    pair: CorrectWrongPair,
    divisor: 3 | 4,
    onChange: (next: CorrectWrongPair) => void
  ) => {
    const net = computeSubjectNet(pair, maxQ, divisor);
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_70px_70px_64px] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2">
        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
          {label} <span className="text-[11px] font-normal text-[var(--text-muted)]">({maxQ})</span>
        </span>
        <input
          type="number"
          min={0}
          max={maxQ}
          aria-label={`${label} Doğru`}
          value={pair.correct}
          onChange={(e) => onChange({ ...pair, correct: Math.max(0, Math.min(maxQ, Number(e.target.value) || 0)) })}
          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-center text-xs text-[var(--status-success)] tabular-nums"
        />
        <input
          type="number"
          min={0}
          max={maxQ}
          aria-label={`${label} Yanlış`}
          value={pair.wrong}
          onChange={(e) => onChange({ ...pair, wrong: Math.max(0, Math.min(maxQ, Number(e.target.value) || 0)) })}
          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-center text-xs text-[var(--status-danger)] tabular-nums"
        />
        <span className="text-right text-xs font-bold text-[var(--accent-primary)] tabular-nums">
          {net.toFixed(2)}
        </span>
      </div>
    );
  };

  return (
    <section className="space-y-4">
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={mode === 'YKS' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMode('YKS')}
            >
              YKS (TYT + AYT)
            </Button>
            <Button
              type="button"
              variant={mode === 'LGS' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMode('LGS')}
            >
              LGS (8. Sınıf)
            </Button>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isLoadingExam}
            leftIcon={<Sparkles className="h-3.5 w-3.5" />}
            onClick={() => void handleFillFromLatestExam()}
          >
            {t('studentGuidance.calc.fillFromExamBtn')}
          </Button>
        </div>
      </Card>

      {mode === 'YKS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Sol: Girişler */}
          <div className="lg:col-span-7 space-y-4">
            <Card padding="md" className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <Input
                  label={t('studentGuidance.obpLabel')}
                  type="number"
                  min={50}
                  max={100}
                  step="0.5"
                  value={String(yks.diplomaScore)}
                  onChange={(e) => setYks((prev) => ({ ...prev, diplomaScore: Number(e.target.value) || 50 }))}
                />
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer pt-5">
                  <input
                    type="checkbox"
                    checked={yks.isBrokenObp}
                    onChange={(e) => setYks((prev) => ({ ...prev, isBrokenObp: e.target.checked }))}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{t('studentGuidance.calc.brokenObpLabel')}</span>
                </label>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('studentGuidance.calc.obpContributionHint', { score: yksResult.obpContribution.toFixed(2) })}
              </p>
            </Card>

            <Card padding="md" className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">TYT (4 Yanlış 1 Doğru)</h3>
                <Badge tone="accent" size="sm">{yksResult.tytNet.toFixed(2)} Net</Badge>
              </div>
              {renderPairRow('Türkçe', 40, yks.tyt.turkce, 4, (p) => setYks((v) => ({ ...v, tyt: { ...v.tyt, turkce: p } })))}
              {renderPairRow('Sosyal Bilimler', 20, yks.tyt.sosyal, 4, (p) => setYks((v) => ({ ...v, tyt: { ...v.tyt, sosyal: p } })))}
              {renderPairRow('Temel Matematik', 40, yks.tyt.matematik, 4, (p) => setYks((v) => ({ ...v, tyt: { ...v.tyt, matematik: p } })))}
              {renderPairRow('Fen Bilimleri', 20, yks.tyt.fen, 4, (p) => setYks((v) => ({ ...v, tyt: { ...v.tyt, fen: p } })))}
            </Card>

            <Card padding="md" className="space-y-2.5">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">AYT & YDT</h3>
              {renderPairRow('AYT Matematik', 40, yks.ayt.matematik, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, matematik: p } })))}
              {renderPairRow('Fizik', 14, yks.ayt.fizik, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, fizik: p } })))}
              {renderPairRow('Kimya', 13, yks.ayt.kimya, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, kimya: p } })))}
              {renderPairRow('Biyoloji', 13, yks.ayt.biyoloji, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, biyoloji: p } })))}
              {renderPairRow('Edebiyat', 24, yks.ayt.edebiyat, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, edebiyat: p } })))}
              {renderPairRow('Tarih-1', 10, yks.ayt.tarih1, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, tarih1: p } })))}
              {renderPairRow('Coğrafya-1', 6, yks.ayt.cografya1, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, cografya1: p } })))}
              {renderPairRow('YDT (Yabancı Dil)', 80, yks.ayt.ydt, 4, (p) => setYks((v) => ({ ...v, ayt: { ...v.ayt, ydt: p } })))}
            </Card>
          </div>

          {/* Sağ: Sonuçlar & Tercih Robotu Köprüsü */}
          <div className="lg:col-span-5 space-y-3">
            <Card padding="md" className="space-y-3">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">{t('studentGuidance.calc.resultsTitle')}</h3>
              </div>
              {(['TYT', 'SAY', 'EA', 'SOZ', 'DIL'] as readonly YksTrackMode[]).map((track) => {
                const row = yksResult.rows[track];
                return (
                  <div
                    key={track}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="accent" size="sm">{track}</Badge>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        {t('studentGuidance.calc.estRankLabel')}:{' '}
                        <strong className="text-[var(--text-primary)]">~{formatNumber(row.estimatedRank)}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[var(--text-muted)]">{t('studentGuidance.rawScoreLabel')}: </span>
                        <strong className="text-[var(--text-primary)] tabular-nums">{row.rawScore.toFixed(2)}</strong>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)]">{t('studentGuidance.placementScoreLabel')}: </span>
                        <strong className="text-[var(--accent-primary)] tabular-nums">{row.placementScore.toFixed(2)}</strong>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                      onClick={() =>
                        onTransferToTercih({
                          scoreType: track,
                          studentRank: row.estimatedRank,
                          studentScore: row.placementScore,
                          minRank: Math.max(1, Math.floor(row.estimatedRank * 0.65)),
                          maxRank: Math.ceil(row.estimatedRank * 1.45),
                        })
                      }
                    >
                      {t('studentGuidance.calc.transferToTercihBtn')}
                    </Button>
                  </div>
                );
              })}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card padding="md" className="lg:col-span-7 space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">LGS (3 Yanlış 1 Doğru)</h3>
            {renderPairRow('Türkçe (4x)', 20, lgs.turkce, 3, (p) => setLgs((v) => ({ ...v, turkce: p })))}
            {renderPairRow('Matematik (4x)', 20, lgs.matematik, 3, (p) => setLgs((v) => ({ ...v, matematik: p })))}
            {renderPairRow('Fen Bilimleri (4x)', 20, lgs.fen, 3, (p) => setLgs((v) => ({ ...v, fen: p })))}
            {renderPairRow('T.C. İnkılap Tarihi (1x)', 10, lgs.inkilap, 3, (p) => setLgs((v) => ({ ...v, inkilap: p })))}
            {renderPairRow('Din Kültürü (1x)', 10, lgs.din, 3, (p) => setLgs((v) => ({ ...v, din: p })))}
            {renderPairRow('Yabancı Dil (1x)', 10, lgs.ingilizce, 3, (p) => setLgs((v) => ({ ...v, ingilizce: p })))}
          </Card>

          <Card padding="md" className="lg:col-span-5 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">{t('studentGuidance.calc.lgsResultsTitle')}</h3>
            <div className="grid grid-cols-1 gap-3">
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-3">
                <p className="text-xs text-[var(--text-muted)]">{t('studentGuidance.totalNetLabel')}</p>
                <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums mt-0.5">{lgsResult.totalNet.toFixed(2)} / 90</p>
              </div>
              <div className="rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] p-3">
                <p className="text-xs text-[var(--text-muted)]">{t('studentGuidance.calc.lgsScoreLabel')}</p>
                <p className="text-2xl font-bold text-[var(--accent-primary)] tabular-nums mt-0.5">{lgsResult.score.toFixed(2)} / 500</p>
              </div>
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-3">
                <p className="text-xs text-[var(--text-muted)]">{t('studentGuidance.calc.lgsPercentileLabel')}</p>
                <p className="text-xl font-bold text-[var(--status-success)] tabular-nums mt-0.5">~%{lgsResult.estimatedPercentile.toFixed(2)}</p>
              </div>
            </div>
          </Card>
        </div>
      )}
    </section>
  );
};

export default ScoreCalculatorTab;
