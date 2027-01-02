// FILE: src/components/program/WeeklyProgramPrintSheet.tsx
import React, { useMemo } from 'react';
import type { StudentStreakSnapshot } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatIstanbulDateIso } from '@/lib/utils/firestore-safe';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import {
  sortDayProgramBlocks,
  type WeeklyProgramBlock,
  type WeeklyProgramSummary,
} from '@/lib/utils/weekly-program-engine';
import type { ProgramCardBlock } from './ProgramBlockCard';
import { formatWeekRangeLabel } from './WeeklyProgramHeader';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export interface WeeklyProgramPrintSheetProps {
  weekDescriptor: IstanbulWeekDescriptor;
  studentDisplayName: string;
  studentSubtitle?: string | null;
  coachGoalNote: string | null;
  dayCoachNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
  dayStudentNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
  blocks: readonly ProgramCardBlock[];
  summary: WeeklyProgramSummary;
  weightedWeeklyPercent?: number;
  streak?: StudentStreakSnapshot | null;
  isParentView?: boolean;
}

const PRINT_CSS = `
.focuson-weekly-print-sheet { display: none; }
@media print {
  @page { size: A4 landscape; margin: 10mm; }
  .focuson-weekly-studio-screen, aside, header, nav, [data-tour-id="floating-chat-launcher"], button { display: none !important; }
  html, body, main { background: #ffffff !important; color: #0f172a !important; margin: 0 !important; padding: 0 !important; max-width: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .focuson-weekly-print-sheet { display: block !important; width: 100% !important; background: #ffffff !important; color: #0f172a !important; font-size: 10.5px; line-height: 1.35; }
  .focuson-print-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .focuson-print-day { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px; break-inside: avoid; page-break-inside: avoid; }
  .focuson-print-card { border: 1px solid #e2e8f0; border-radius: 4px; padding: 4px 5px; margin-bottom: 5px; break-inside: avoid; page-break-inside: avoid; }
  .focuson-print-eval { break-inside: avoid; page-break-inside: avoid; }
}
`;

function statusCheckboxGlyph(status: ProgramCardBlock['status']): string {
  if (status === 'completed') return '☑';
  if (status === 'awaiting_result') return '⏳';
  if (status === 'partial') return '◐';
  return '☐';
}

function truncateNote(note: string, maxLen = 70): string {
  const clean = note.trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1)}…`;
}

function sortPrintBlocks(blocks: readonly ProgramCardBlock[]): ProgramCardBlock[] {
  const byKey = new Map<string, ProgramCardBlock>();
  const projections: WeeklyProgramBlock[] = blocks.map((b, idx) => {
    const k = `${b.id}__${idx}`;
    byKey.set(k, b);
    return { ...b, id: k, status: b.status === 'awaiting_result' ? 'in_progress' : b.status };
  });
  return sortDayProgramBlocks(projections).map((p) => byKey.get(p.id)!);
}

export const WeeklyProgramPrintSheet: React.FC<WeeklyProgramPrintSheetProps> = ({
  weekDescriptor, studentDisplayName, studentSubtitle, coachGoalNote,
  dayCoachNotesByDay, dayStudentNotesByDay, blocks, summary,
  weightedWeeklyPercent, streak, isParentView = false,
}) => {
  const { t } = useI18nStore();

  const groupedByDay = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, ProgramCardBlock[]>();
    for (const day of PROGRAM_DAYS_OF_WEEK) map.set(day, []);
    for (const block of blocks) map.get(block.dayOfWeek)?.push(block);
    for (const day of PROGRAM_DAYS_OF_WEEK) map.set(day, sortPrintBlocks(map.get(day) ?? []));
    return map;
  }, [blocks]);

  const weekRange = formatWeekRangeLabel(weekDescriptor.weekStartIso, weekDescriptor.weekEndIso);
  const printedAtIso = formatIstanbulDateIso(Date.now());
  const completionPct = typeof weightedWeeklyPercent === 'number' ? weightedWeeklyPercent : summary.blockCompletionPercent;
  const kpiCells = [
    { label: t('weeklyProgram.print.totalBlocks'), value: `${summary.completedBlocks}/${summary.totalBlocks}` },
    { label: t('weeklyProgram.print.plannedTime'), value: formatMinutesCompact(summary.plannedMinutes) },
    { label: t('weeklyProgram.print.questionGoal'), value: `${summary.completedQuestions}/${summary.targetQuestions}` },
    {
      label: typeof weightedWeeklyPercent === 'number' ? t('weeklyProgram.print.weightedCompletion') : t('weeklyProgram.print.completionRate'),
      value: `%${completionPct}`,
    },
  ];

  return (
    <>
      <style>{PRINT_CSS}</style>
      <section className="focuson-weekly-print-sheet" aria-hidden="true">
        <div className="mb-2.5 flex items-start justify-between gap-4 border-b border-slate-300 pb-2">
          <div>
            <div className="text-sm font-bold text-slate-900">
              {t('weeklyProgram.print.documentTitle')}
              {isParentView ? ` • ${t('weeklyProgram.print.guardianCoachSignLabel')}` : ''}
            </div>
            <div className="mt-0.5 text-xs text-slate-700">
              <strong>{t('weeklyProgram.print.studentLabel')}:</strong> {studentDisplayName}
              {studentSubtitle ? ` (${studentSubtitle})` : ''}
            </div>
            <div className="text-xs text-slate-600">
              <strong>{t('weeklyProgram.print.weekLabel')}:</strong> {weekRange} ({weekDescriptor.isoWeekKey})
              {streak ? ` • ${t('weeklyProgram.print.streakSummary', { streak: streak.currentStreak, freeze: streak.streakFreezeCount })}` : ''}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 text-right text-[10px]">
            {kpiCells.map((cell) => (
              <div key={cell.label} className="rounded border border-slate-300 px-2 py-1">
                <div className="text-slate-500">{cell.label}</div>
                <div className="font-bold text-slate-900">{cell.value}</div>
              </div>
            ))}
          </div>
        </div>

        {coachGoalNote && coachGoalNote.trim().length > 0 && (
          <div className="mb-2.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[10.5px]">
            <strong className="text-slate-900">{t('weeklyProgram.print.coachGoalTitle')}:</strong>{' '}
            <span className="text-slate-700">{coachGoalNote.trim()}</span>
          </div>
        )}

        <div className="focuson-print-grid">
          {PROGRAM_DAYS_OF_WEEK.map((day) => {
            const dayInfo = weekDescriptor.days.find((d) => d.dayOfWeek === day);
            const dayBlocks = groupedByDay.get(day) ?? [];
            const realDow = dayInfo?.dateIso ? getDayOfWeekFromIsoDate(dayInfo.dateIso) : day;
            const dayCoachNote = dayCoachNotesByDay?.[day]?.trim() ?? '';
            const dayStudentNote = dayStudentNotesByDay?.[day]?.trim() ?? '';
            return (
              <div key={`print-day-${day}`} className="focuson-print-day">
                <div className="mb-1.5 border-b border-slate-200 pb-1">
                  <div className="font-bold text-slate-900">{t(`weeklyProgram.days.${realDow}`)}</div>
                  <div className="text-[9.5px] text-slate-500">{dayInfo?.dateIso ?? ''}</div>
                </div>

                {dayBlocks.length === 0 ? (
                  <div className="py-2 text-center text-[9.5px] text-slate-400">
                    {t('weeklyProgram.print.emptyDay')}
                  </div>
                ) : (
                  dayBlocks.map((block) => {
                    const timeLabel = block.startTime && block.endTime
                      ? `${block.startTime}–${block.endTime}`
                      : (block.startTime ?? t('weeklyProgram.block.flexibleTime'));
                    const subjectTopic = [block.subjectTitle, block.topicTitle].filter(Boolean).join(' • ');
                    const swMins = typeof block.stopwatchSecondsTotal === 'number' && block.stopwatchSecondsTotal > 0
                      ? Math.max(1, Math.round(block.stopwatchSecondsTotal / 60))
                      : 0;
                    return (
                      <div key={block.id} className="focuson-print-card">
                        <div className="flex items-start gap-1 font-semibold text-slate-900">
                          <span>{statusCheckboxGlyph(block.status)}</span>
                          <span>
                            {block.title}
                            {block.status === 'awaiting_result' ? ` (${t('weeklyProgram.print.awaitingResultTag')})` : ''}
                            {typeof block.spacedRepetitionOffsetDays === 'number' && block.spacedRepetitionOffsetDays > 0
                              ? ` ${t('weeklyProgram.print.spacedRepTag', { days: block.spacedRepetitionOffsetDays })}`
                              : ''}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[9.5px] text-slate-600">
                          {timeLabel} · {formatMinutesCompact(block.plannedMinutes)}
                          {block.targetQuestions > 0 ? ` · ${block.targetQuestions} soru` : ''}
                          {swMins > 0 ? ` · ⏱ ${swMins} dk` : ''}
                        </div>
                        {subjectTopic && <div className="mt-0.5 text-[9.5px] text-slate-700">{subjectTopic}</div>}
                        {block.bookTitle && <div className="mt-0.5 text-[9px] font-medium text-slate-700">📖 {block.bookTitle}</div>}
                        {block.coachNote && block.coachNote.trim().length > 0 && (
                          <div className="mt-0.5 text-[9px] italic text-slate-500">{truncateNote(block.coachNote)}</div>
                        )}
                      </div>
                    );
                  })
                )}

                {(dayCoachNote || dayStudentNote) && (
                  <div className="mt-1.5 border-t border-slate-200 pt-1 text-[8.5px] text-slate-600">
                    {dayCoachNote && (
                      <div><strong className="text-slate-800">Koç:</strong> {truncateNote(dayCoachNote, 90)}</div>
                    )}
                    {dayStudentNote && (
                      <div><strong className="text-slate-800">Öğrenci:</strong> {truncateNote(dayStudentNote, 90)}</div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {summary.bySubject.length > 0 && (
          <div className="focuson-print-eval mt-2 rounded border border-slate-300 bg-slate-50/70 px-2.5 py-1.5">
            <div className="mb-1 text-[9.5px] font-bold text-slate-900">Haftalık Ders Dağılım Özeti</div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-slate-700">
              {summary.bySubject.map((subj) => (
                <span key={subj.subjectKey}>
                  <strong>{subj.subjectTitle}:</strong>{' '}
                  {subj.targetQuestions > 0 ? `${subj.targetQuestions} soru · ` : ''}
                  {formatMinutesCompact(subj.plannedMinutes)} ({subj.blockCount} görev)
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="focuson-print-eval mt-2.5 rounded border border-slate-300 p-2">
          <div className="mb-1.5 text-[10px] font-bold text-slate-900">{t('weeklyProgram.print.evaluationBoxTitle')}</div>
          <div className="grid grid-cols-3 gap-3 text-[9.5px] text-slate-700">
            <div className="min-h-[34px] border-t border-slate-200 pt-1">{t('weeklyProgram.print.studentSignLabel')}</div>
            <div className="min-h-[34px] border-t border-slate-200 pt-1">{t('weeklyProgram.print.guardianCoachSignLabel')}</div>
            <div className="min-h-[34px] border-t border-slate-200 pt-1 text-right">
              <div>{t('weeklyProgram.print.printedAtLabel')}: {printedAtIso}</div>
              <div className="text-[9px] text-slate-500">{t('weeklyProgram.print.footerNote')}</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
