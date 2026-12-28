// FILE: src/pages/tutor/TutorScheduleTab.tsx
import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  WEEKDAY_KEYS,
  type WeekdayKey,
} from '@/lib/services/coach-profile.service';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  ProviderScheduleDoc,
  TimeRange,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type { MembershipDoc } from '@/lib/types/domains/identity';
import { buildProviderScheduleId } from '@/lib/utils/ids';

export interface TutorScheduleTabProps {
  uid: string;
  schedules: ProviderScheduleDoc[];
  affiliatedMemberships: MembershipDoc[];
  onReload: () => Promise<void>;
}

const DEFAULT_HOURS: WeeklyHoursMap = {
  monday: [{ start: '15:00', end: '20:00' }],
  tuesday: [{ start: '15:00', end: '20:00' }],
  wednesday: [{ start: '15:00', end: '20:00' }],
  thursday: [{ start: '15:00', end: '20:00' }],
  friday: [{ start: '15:00', end: '20:00' }],
  saturday: [{ start: '10:00', end: '16:00' }],
  sunday: [],
};

export function TutorScheduleTab({
  uid,
  schedules,
  affiliatedMemberships,
  onReload,
}: TutorScheduleTabProps) {
  const { t } = useI18nStore();

  const [selectedOrgId, setSelectedOrgId] = useState('independent');
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHoursMap>(DEFAULT_HOURS);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [newBlocked, setNewBlocked] = useState('');
  const [changeWindowHours, setChangeWindowHours] = useState<number>(24);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const targetOrg = selectedOrgId === 'independent' ? null : selectedOrgId;
    const expectedId = buildProviderScheduleId(targetOrg, uid);
    const match = schedules.find((s) => s.id === expectedId);
    if (match) {
      setWeeklyHours(match.weeklyHours);
      setBlockedDates(match.blockedDates);
      setChangeWindowHours(
        typeof match.changeWindowHours === 'number' ? match.changeWindowHours : 24
      );
    } else {
      setWeeklyHours(DEFAULT_HOURS);
      setBlockedDates([]);
      setChangeWindowHours(24);
    }
  }, [selectedOrgId, schedules, uid]);

  const dayLabel = (dayKey: WeekdayKey): string => {
    const map: Record<WeekdayKey, string> = {
      monday: t('coachProfile.dayMonday'),
      tuesday: t('coachProfile.dayTuesday'),
      wednesday: t('coachProfile.dayWednesday'),
      thursday: t('coachProfile.dayThursday'),
      friday: t('coachProfile.dayFriday'),
      saturday: t('coachProfile.daySaturday'),
      sunday: t('coachProfile.daySunday'),
    };
    return map[dayKey];
  };

  const updateRange = (
    dayKey: WeekdayKey,
    idx: number,
    field: keyof TimeRange,
    value: string
  ) => {
    setWeeklyHours((prev) => {
      const list = [...(prev[dayKey] ?? [])];
      const current = list[idx];
      if (!current) return prev;
      list[idx] = { ...current, [field]: value };
      return { ...prev, [dayKey]: list };
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await privateTutorService.saveTutorWeeklySchedule(
        uid,
        selectedOrgId === 'independent' ? null : selectedOrgId,
        { weeklyHours, blockedDates, changeWindowHours }
      );
      toast.success(t('privateTutor.scheduleSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="p-5 space-y-5">
      <div className="max-w-sm">
        <Select
          label={t('coachProfile.scheduleContextLabel')}
          value={selectedOrgId}
          onChange={(e) => setSelectedOrgId(e.target.value)}
          options={[
            {
              value: 'independent',
              label: t('privateTutor.contextIndependentBadge'),
            },
            ...affiliatedMemberships.map((m) => ({
              value: m.orgId,
              label: m.orgSnapshot?.name || m.orgId,
            })),
          ]}
        />
      </div>

      <div className="space-y-3">
        {WEEKDAY_KEYS.map((dayKey) => {
          const ranges = weeklyHours[dayKey] ?? [];
          const enabled = ranges.length > 0;
          return (
            <div
              key={dayKey}
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <Switch
                  checked={enabled}
                  onChange={(nextChecked) =>
                    setWeeklyHours((prev) => ({
                      ...prev,
                      [dayKey]: nextChecked
                        ? [{ start: '15:00', end: '20:00' }]
                        : [],
                    }))
                  }
                  label={dayLabel(dayKey)}
                />
                {enabled && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setWeeklyHours((prev) => ({
                        ...prev,
                        [dayKey]: [
                          ...(prev[dayKey] ?? []),
                          { start: '18:00', end: '21:00' },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    {t('coachProfile.addSlotCta')}
                  </Button>
                )}
              </div>

              {enabled && (
                <div className="flex flex-wrap gap-2">
                  {ranges.map((r, idx) => (
                    <div key={`${dayKey}_${idx}`} className="flex items-center gap-1.5">
                      <Input
                        type="time"
                        value={r.start}
                        onChange={(e) =>
                          updateRange(dayKey, idx, 'start', e.target.value)
                        }
                      />
                      <span className="text-xs text-[var(--text-muted)]">-</span>
                      <Input
                        type="time"
                        value={r.end}
                        onChange={(e) =>
                          updateRange(dayKey, idx, 'end', e.target.value)
                        }
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setWeeklyHours((prev) => ({
                            ...prev,
                            [dayKey]: (prev[dayKey] ?? []).filter(
                              (_, i) => i !== idx
                            ),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex flex-wrap items-end gap-2">
          <Input
            label={t('coachProfile.blockedDatesLabel')}
            type="date"
            value={newBlocked}
            onChange={(e) => setNewBlocked(e.target.value)}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!newBlocked || blockedDates.includes(newBlocked)) return;
              setBlockedDates((prev) => [...prev, newBlocked].sort());
              setNewBlocked('');
            }}
          >
            {t('common.add')}
          </Button>
        </div>

        {blockedDates.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {blockedDates.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() =>
                  setBlockedDates((prev) => prev.filter((x) => x !== d))
                }
                className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)] hover:border-[var(--status-danger)]"
              >
                {d} ×
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-xs space-y-1">
          <Input
            label={t('coachProfile.changeWindowHoursLabel')}
            type="number"
            min={0}
            max={168}
            step={1}
            value={String(changeWindowHours)}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              setChangeWindowHours(
                Number.isFinite(parsed)
                  ? Math.max(0, Math.min(168, Math.round(parsed)))
                  : 0
              );
            }}
          />
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('coachProfile.changeWindowHoursHint')}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          isSubmitting={isSaving}
          onClick={() => void handleSave()}
        >
          <Save className="h-4 w-4 mr-1.5" />
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}
