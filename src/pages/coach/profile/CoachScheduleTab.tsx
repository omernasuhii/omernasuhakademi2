// FILE: src/pages/coach/profile/CoachScheduleTab.tsx
import { useEffect, useState } from 'react';
import {
  Button,
  Card,
  FormField,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  coachProfileService,
  validateWeeklyHours,
  WEEKDAY_KEYS,
  type WeekdayKey,
} from '@/lib/services/coach-profile.service';
import { callUpdateCoachCustomCode } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CoachSchedulingMode } from '@/lib/types/constants';
import type {
  ProviderScheduleDoc,
  TimeRange,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type { MembershipDoc } from '@/lib/types/domains/identity';
import { buildProviderScheduleId } from '@/lib/utils/ids';

export interface CoachScheduleTabProps {
  uid: string;
  schedules: ProviderScheduleDoc[];
  affiliatedMemberships: MembershipDoc[];
  schedulingMode?: CoachSchedulingMode;
  onReload: () => Promise<void>;
}

const DEFAULT_WEEKLY_HOURS: WeeklyHoursMap = {
  monday: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
  tuesday: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
  wednesday: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
  thursday: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
  friday: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
  saturday: [{ start: '10:00', end: '15:00' }],
  sunday: [],
};

export function CoachScheduleTab({
  uid,
  schedules,
  affiliatedMemberships,
  schedulingMode = 'flexible',
  onReload,
}: CoachScheduleTabProps) {
  const { t } = useI18nStore();

  const [activeMode, setActiveMode] = useState<CoachSchedulingMode>(schedulingMode);
  const [isUpdatingMode, setIsUpdatingMode] = useState<boolean>(false);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('independent');
  const [weeklyHours, setWeeklyHours] =
    useState<WeeklyHoursMap>(DEFAULT_WEEKLY_HOURS);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [newBlockedDate, setNewBlockedDate] = useState<string>('');
  const [changeWindowHours, setChangeWindowHours] = useState<number>(24);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    setActiveMode(schedulingMode);
  }, [schedulingMode]);

  const handleChangeSchedulingMode = async (nextMode: CoachSchedulingMode) => {
    if (nextMode === activeMode || isUpdatingMode) return;
    setIsUpdatingMode(true);
    try {
      await callUpdateCoachCustomCode({ schedulingMode: nextMode });
      setActiveMode(nextMode);
      toast.success(t('coachProfile.schedulingModeSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsUpdatingMode(false);
    }
  };

  useEffect(() => {
    const targetOrg = selectedOrgId === 'independent' ? null : selectedOrgId;
    const expectedId = buildProviderScheduleId(targetOrg, uid);
    const existing = schedules.find((s) => s.id === expectedId);
    if (existing) {
      setWeeklyHours(existing.weeklyHours);
      setBlockedDates(existing.blockedDates);
      setChangeWindowHours(
        typeof existing.changeWindowHours === 'number'
          ? existing.changeWindowHours
          : 24
      );
    } else {
      setWeeklyHours(DEFAULT_WEEKLY_HOURS);
      setBlockedDates([]);
      setChangeWindowHours(24);
    }
  }, [selectedOrgId, schedules, uid]);

  const getWeekdayLabel = (dayKey: WeekdayKey): string => {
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

  const toggleDayEnabled = (dayKey: WeekdayKey, enabled: boolean) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: enabled ? [{ start: '09:00', end: '17:00' }] : [],
    }));
  };

  const addTimeRange = (dayKey: WeekdayKey) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: [...(prev[dayKey] ?? []), { start: '14:00', end: '18:00' }],
    }));
  };

  const updateTimeRange = (
    dayKey: WeekdayKey,
    idx: number,
    patch: Partial<TimeRange>
  ) => {
    setWeeklyHours((prev) => {
      const current = [...(prev[dayKey] ?? [])];
      const item = current[idx];
      if (!item) return prev;
      current[idx] = { ...item, ...patch };
      return { ...prev, [dayKey]: current };
    });
  };

  const removeTimeRange = (dayKey: WeekdayKey, idx: number) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: (prev[dayKey] ?? []).filter((_, i) => i !== idx),
    }));
  };

  const handleAddBlockedDate = () => {
    const clean = newBlockedDate.trim();
    if (!clean) return;
    if (!blockedDates.includes(clean)) {
      setBlockedDates((prev) => [...prev, clean].sort());
    }
    setNewBlockedDate('');
  };

  const handleRemoveBlockedDate = (dateStr: string) => {
    setBlockedDates((prev) => prev.filter((d) => d !== dateStr));
  };

  const validation = validateWeeklyHours(weeklyHours);

  const handleSaveSchedule = async () => {
    if (!validation.valid) {
      toast.error(validation.errorMessage ?? t('errors.defaultMessage'));
      return;
    }

    setIsSaving(true);
    try {
      const orgIdOrNull =
        selectedOrgId === 'independent' ? null : selectedOrgId;
      await coachProfileService.saveCoachWeeklySchedule(uid, orgIdOrNull, {
        weeklyHours,
        blockedDates,
        changeWindowHours,
      });
      toast.success(t('coachProfile.scheduleSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-5">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('coachProfile.schedulingModeTitle')}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t('coachProfile.schedulingModeDesc')}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {([
            {
              key: 'flexible' as const,
              title: t('coachProfile.schedulingModeFlexible'),
              desc: t('coachProfile.schedulingModeFlexibleDesc'),
            },
            {
              key: 'slots' as const,
              title: t('coachProfile.schedulingModeSlots'),
              desc: t('coachProfile.schedulingModeSlotsDesc'),
            },
          ]).map((opt) => {
            const selected = activeMode === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={isUpdatingMode}
                aria-pressed={selected}
                onClick={() => void handleChangeSchedulingMode(opt.key)}
                className={`rounded-[var(--radius-md)] border p-3.5 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {opt.title}
                </div>
                <div className="mt-1 text-xs text-[var(--text-muted)]">
                  {opt.desc}
                </div>
              </button>
            );
          })}
        </div>
        {activeMode === 'flexible' && (
          <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
            {t('coachProfile.flexibleModeActiveBanner')}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('coachProfile.scheduleSectionTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('coachProfile.singleCalendarConflictWarning')}
          </p>
        </div>

        <div className="w-full sm:w-72">
          <Select
            value={selectedOrgId}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            options={[
              {
                value: 'independent',
                label: t('coachProfile.contextIndependentSchedule'),
              },
              ...affiliatedMemberships.map((mem) => ({
                value: mem.orgId,
                label: `${mem.orgSnapshot?.name || mem.orgId} (${t(
                  'adminUsers.contextOrganization'
                )})`,
              })),
            ]}
          />
        </div>
      </Card>

      {!validation.valid && (
        <div className="rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 p-3.5 text-xs font-medium text-[var(--status-danger)]">
          {validation.errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sol: Pazartesi - Pazar Saat Aralıkları */}
        <Card className="space-y-4 p-5 lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {t('coachProfile.weeklyHoursHeader')}
            </span>
            <span className="font-mono text-xs text-[var(--text-muted)]">
              {buildProviderScheduleId(
                selectedOrgId === 'independent' ? null : selectedOrgId,
                uid
              )}
            </span>
          </div>

          <div className="space-y-3">
            {WEEKDAY_KEYS.map((dayKey) => {
              const ranges = weeklyHours[dayKey] ?? [];
              const isOpen = ranges.length > 0;
              return (
                <div
                  key={dayKey}
                  className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="w-40 shrink-0 pt-1">
                    <Switch
                      checked={isOpen}
                      onChange={(checked) => toggleDayEnabled(dayKey, checked)}
                      label={getWeekdayLabel(dayKey)}
                    />
                  </div>

                  {isOpen ? (
                    <div className="flex-1 space-y-2">
                      {ranges.map((range, idx) => (
                        <div
                          key={`${dayKey}_${idx}`}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <Input
                            type="time"
                            value={range.start}
                            onChange={(e) =>
                              updateTimeRange(dayKey, idx, {
                                start: e.target.value,
                              })
                            }
                            className="w-32 font-mono text-xs"
                          />
                          <span className="text-xs text-[var(--text-muted)]">
                            —
                          </span>
                          <Input
                            type="time"
                            value={range.end}
                            onChange={(e) =>
                              updateTimeRange(dayKey, idx, {
                                end: e.target.value,
                              })
                            }
                            className="w-32 font-mono text-xs"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeTimeRange(dayKey, idx)}
                          >
                            {t('mediaUpload.removeFileCta')}
                          </Button>
                        </div>
                      ))}
                      <div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => addTimeRange(dayKey)}
                        >
                          {t('coachProfile.addTimeSlotCta')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-1 text-xs text-[var(--text-muted)]">
                      {t('coachProfile.dayClosedLabel')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        {/* Sağ: Kapalı / İzinli Günler (blockedDates) */}
        <Card className="flex flex-col justify-between space-y-4 p-5 lg:col-span-4">
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t('coachProfile.blockedDatesTitle')}
              </h3>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('coachProfile.blockedDatesDesc')}
              </p>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <FormField label={t('coachProfile.fieldBlockedDateInput')}>
                  <Input
                    type="date"
                    value={newBlockedDate}
                    onChange={(e) => setNewBlockedDate(e.target.value)}
                  />
                </FormField>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={handleAddBlockedDate}
              >
                {t('adminCurriculum.addListItemCta')}
              </Button>
            </div>

            {blockedDates.length === 0 ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-center text-xs text-[var(--text-muted)]">
                {t('coachProfile.noBlockedDatesLabel')}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {blockedDates.map((d) => (
                  <div
                    key={d}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                  >
                    <span>{d}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveBlockedDate(d)}
                      className="text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                      aria-label={t('mediaUpload.removeFileCta')}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <FormField
              label={t('coachProfile.changeWindowHoursLabel')}
              hint={t('coachProfile.changeWindowHoursHint')}
            >
              <Input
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
            </FormField>
            <Button
              className="w-full"
              onClick={() => void handleSaveSchedule()}
              isSubmitting={isSaving}
              disabled={!validation.valid}
            >
              {t('coachProfile.saveScheduleCta')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
