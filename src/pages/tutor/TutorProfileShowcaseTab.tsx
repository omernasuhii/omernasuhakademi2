// FILE: src/pages/tutor/TutorProfileShowcaseTab.tsx
import { useState } from 'react';
import { Save } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  Input,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { DELIVERY_MODES, type DeliveryMode } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { ProviderProfileDoc } from '@/lib/types/domains/identity';

export interface TutorProfileShowcaseTabProps {
  uid: string;
  profile: ProviderProfileDoc;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  onReload: () => Promise<void>;
}

export function TutorProfileShowcaseTab({
  uid,
  profile,
  levels,
  subjects,
  onReload,
}: TutorProfileShowcaseTabProps) {
  const { t } = useI18nStore();

  const [city, setCity] = useState(profile.city);
  const [district, setDistrict] = useState(profile.district ?? '');
  const [headline, setHeadline] = useState(profile.headline ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [experienceYears, setExperienceYears] = useState(
    profile.experienceYears
  );
  const [displayHourlyRate, setDisplayHourlyRate] = useState(
    profile.displayHourlyRate ?? 750
  );
  const [maxStudentCapacity, setMaxStudentCapacity] = useState(
    profile.maxStudentCapacity || 15
  );
  const [deliveryModes, setDeliveryModes] = useState<DeliveryMode[]>(
    profile.deliveryModes.length > 0
      ? profile.deliveryModes
      : [DELIVERY_MODES.ONLINE]
  );
  const [subjectIds, setSubjectIds] = useState<string[]>(profile.subjectIds);
  const [levelIds, setLevelIds] = useState<string[]>(profile.levelIds);
  const [isDiscoverable, setIsDiscoverable] = useState(profile.isDiscoverable);
  const [acceptingNewStudents, setAcceptingNewStudents] = useState(
    profile.acceptingNewStudents
  );
  const [isSaving, setIsSaving] = useState(false);

  const toggleItem = <T extends string>(
    list: readonly T[],
    item: T,
    setter: (next: T[]) => void
  ) => {
    setter(
      list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await privateTutorService.saveTutorShowcaseProfile(uid, {
        city,
        district: district || null,
        deliveryModes,
        subjectIds,
        levelIds,
        headline: headline || null,
        bio: bio || null,
        experienceYears,
        displayHourlyRate,
        isDiscoverable,
        acceptingNewStudents,
        maxStudentCapacity,
      });
      toast.success(t('privateTutor.showcaseSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="p-5 space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <CitySelect
          label={t('coachProfile.cityLabel')}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
        <Input
          label={t('coachProfile.districtLabel')}
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
        />
        <Input
          label={t('privateTutor.hourlyRateTryLabel')}
          type="number"
          min={0}
          value={displayHourlyRate}
          onChange={(e) => setDisplayHourlyRate(Number(e.target.value))}
        />
        <Input
          label={t('coachProfile.experienceYearsLabel')}
          type="number"
          min={0}
          max={60}
          value={experienceYears}
          onChange={(e) => setExperienceYears(Number(e.target.value))}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <Input
            label={t('coachProfile.headlineLabel')}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
          />
        </div>
        <Input
          label={t('coachProfile.maxCapacityLabel')}
          type="number"
          min={1}
          value={maxStudentCapacity}
          onChange={(e) => setMaxStudentCapacity(Number(e.target.value))}
        />
      </div>

      <Textarea
        label={t('coachProfile.bioLabel')}
        rows={3}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
      />

      <div className="space-y-2">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">
          {t('coachProfile.deliveryModesLabel')}
        </div>
        <div className="flex flex-wrap gap-2">
          {[DELIVERY_MODES.ONLINE, DELIVERY_MODES.IN_PERSON].map((mode) => {
            const active = deliveryModes.includes(mode);
            return (
              <button
                key={mode}
                type="button"
                onClick={() => toggleItem(deliveryModes, mode, setDeliveryModes)}
                className={`rounded-[var(--radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {mode === DELIVERY_MODES.ONLINE
                  ? t('privateTutor.onlineLabel')
                  : t('privateTutor.inPersonLabel')}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">
          {t('privateTutor.branchesLabel')}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {subjects.map((sub) => {
            const active = subjectIds.includes(sub.id);
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => toggleItem(subjectIds, sub.id, setSubjectIds)}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {sub.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-[var(--text-secondary)]">
          {t('privateTutor.levelsLabel')}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {levels.map((lvl) => {
            const active = levelIds.includes(lvl.id);
            return (
              <button
                key={lvl.id}
                type="button"
                onClick={() => toggleItem(levelIds, lvl.id, setLevelIds)}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {lvl.shortName || lvl.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex flex-wrap gap-6">
          <Switch
            checked={isDiscoverable}
            onChange={(nextChecked) => setIsDiscoverable(nextChecked)}
            label={t('coachProfile.discoverableSwitchLabel')}
          />
          <Switch
            checked={acceptingNewStudents}
            onChange={(nextChecked) => setAcceptingNewStudents(nextChecked)}
            label={t('coachProfile.acceptingStudentsSwitchLabel')}
          />
        </div>

        <div className="flex items-center gap-3">
          {profile.affiliatedOrgIds.length > 0 && (
            <Badge tone="info">
              {t('privateTutor.affiliatedOrgsCount', {
                count: profile.affiliatedOrgIds.length,
              })}
            </Badge>
          )}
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
      </div>
    </Card>
  );
}
