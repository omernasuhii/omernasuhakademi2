// FILE: src/pages/coach/profile/CoachDiscoveryProfileTab.tsx
import { type ChangeEvent, type FormEvent, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  FormField,
  Input,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import {
  coachProfileService,
  type CoachProfileBundle,
} from '@/lib/services/coach-profile.service';
import { callUpdateCoachCustomCode } from '@/lib/services/functions-client.service';
import { studentAccountService } from '@/lib/services/student-account.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { DELIVERY_MODES, type DeliveryMode } from '@/lib/types/constants';
import { generateCodeCandidate } from '@/lib/utils/access-gate-rules';

export interface CoachDiscoveryProfileTabProps {
  uid: string;
  bundle: CoachProfileBundle;
  onReload: () => Promise<void>;
}

export function CoachDiscoveryProfileTab({ uid, bundle, onReload }: CoachDiscoveryProfileTabProps) {
  const { t, formatCurrency } = useI18nStore();
  const u = bundle.user;
  const pp = bundle.providerProfile;

  const [firstName, setFirstName] = useState<string>(u?.firstName ?? '');
  const [lastName, setLastName] = useState<string>(u?.lastName ?? '');
  const [phone, setPhone] = useState<string>(u?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(u?.avatarUrl ?? null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [city, setCity] = useState<string>(pp.city || 'Aksaray');
  const [district, setDistrict] = useState<string>(pp.district ?? 'Merkez');
  const [deliveryModes, setDeliveryModes] = useState<DeliveryMode[]>(
    pp.deliveryModes.length > 0 ? pp.deliveryModes : [DELIVERY_MODES.ONLINE, DELIVERY_MODES.IN_PERSON]
  );
  const [levelIds, setLevelIds] = useState<string[]>(pp.levelIds);
  const [subjectIds, setSubjectIds] = useState<string[]>(pp.subjectIds);
  const [headline, setHeadline] = useState<string>(pp.headline ?? '');
  const [bio, setBio] = useState<string>(pp.bio ?? '');
  const [experienceYears, setExperienceYears] = useState<string>(String(pp.experienceYears ?? 1));
  const [monthlyFee, setMonthlyFee] = useState<string>(
    pp.displayMonthlyCoachingFee !== null && pp.displayMonthlyCoachingFee !== undefined
      ? String(pp.displayMonthlyCoachingFee)
      : ''
  );
  const [maxCapacity, setMaxCapacity] = useState<string>(String(pp.maxStudentCapacity ?? 20));
  const [isDiscoverable, setIsDiscoverable] = useState<boolean>(pp.isDiscoverable);
  const [acceptingNewStudents, setAcceptingNewStudents] = useState<boolean>(pp.acceptingNewStudents);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [coachCode, setCoachCode] = useState<string>(pp.coachCode ?? '');
  const [isSavingCode, setIsSavingCode] = useState<boolean>(false);

  const handleGenerateCode = () => {
    const prefix =
      pp.providerRoles.includes('private_tutor') &&
      !pp.providerRoles.includes('coach')
        ? 'DERS'
        : 'KOC';
    setCoachCode(generateCodeCandidate(prefix, 6));
  };

  const handleSaveCustomCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!coachCode.trim() || isSavingCode) return;
    setIsSavingCode(true);
    try {
      const res = await callUpdateCoachCustomCode({ coachCode: coachCode.trim() });
      if (res.coachCode) {
        setCoachCode(res.coachCode);
      }
      toast.success(t('coachProfile.codeSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSavingCode(false);
    }
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingAvatar(true);
    setUploadProgress(0);
    try {
      const res = await studentAccountService.uploadUserAvatar(uid, file, (pct) => setUploadProgress(pct));
      setAvatarUrl(res.publicUrl);
      toast.success(t('coachProfile.avatarUploadedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const toggleDeliveryMode = (mode: DeliveryMode) => {
    setDeliveryModes((prev) => (prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]));
  };
  const toggleLevelId = (id: string) => {
    setLevelIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };
  const toggleSubjectId = (id: string) => {
    setSubjectIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await Promise.all([
        coachProfileService.updateCoachPersonalInfo(uid, {
          firstName,
          lastName,
          phone: phone || null,
          city,
          district: district || null,
        }),
        coachProfileService.saveCoachDiscoveryProfile(uid, {
          city,
          district: district || null,
          deliveryModes,
          levelIds,
          subjectIds,
          headline: headline || null,
          bio: bio || null,
          experienceYears: Number(experienceYears) || 0,
          displayMonthlyCoachingFee: monthlyFee ? Number(monthlyFee) : null,
          maxStudentCapacity: Number(maxCapacity) || 0,
          isDiscoverable,
          acceptingNewStudents,
        }),
      ]);
      toast.success(t('coachProfile.discoveryProfileSavedToast'));
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSaving(false);
    }
  };

  const selectedLevelLabels = bundle.curriculumLevels
    .filter((lvl) => levelIds.includes(lvl.id))
    .map((lvl) => lvl.shortName);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="p-6 lg:col-span-8">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border-subtle)] pb-4">
            <div className="flex items-center gap-3">
              {avatarUrl ? (
                <img src={avatarUrl} alt={`${firstName} ${lastName}`.trim() || 'Koç'} referrerPolicy="no-referrer" className="h-12 w-12 rounded-full border border-[var(--border-subtle)] object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-sm font-semibold text-[var(--text-primary)]">
                  {(firstName[0] ?? 'K').toUpperCase()}
                  {(lastName[0] ?? '').toUpperCase()}
                </div>
              )}
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">{t('coachProfile.personalAndAvatarTitle')}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {isUploadingAvatar ? t('mediaUpload.uploadingProgress', { percent: uploadProgress }) : t('studentProfile.avatarRuleHint')}
                </div>
              </div>
            </div>
            <label className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] whitespace-nowrap shrink-0">
              {t('studentProfile.uploadAvatarCta')}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void handleAvatarUpload(e)} disabled={isUploadingAvatar} className="sr-only" />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label={t('studentProfile.fieldFirstName')} required>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </FormField>
            <FormField label={t('studentProfile.fieldLastName')} required>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
            </FormField>
            <FormField label={t('studentProfile.fieldPhone')}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05XX XXX XX XX" />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <CitySelect label={t('coachProfile.fieldWorkCity')} value={city} onChange={(e) => setCity(e.target.value)} required />
            <FormField label={t('coachProfile.fieldWorkDistrict')}>
              <Input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Örn: Merkez" />
            </FormField>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-[var(--text-primary)]">{t('coachProfile.fieldDeliveryModes')}</div>
            <div className="flex flex-wrap gap-2">
              {([DELIVERY_MODES.IN_PERSON, DELIVERY_MODES.ONLINE] as const).map((mode) => {
                const active = deliveryModes.includes(mode);
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => toggleDeliveryMode(mode)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                    }`}
                  >
                    {mode === DELIVERY_MODES.IN_PERSON ? t('adminUsers.deliveryInPerson') : t('adminUsers.deliveryOnline')}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-primary)]">{t('coachProfile.fieldTargetLevels')}</div>
            <div className="flex flex-wrap gap-2">
              {bundle.curriculumLevels.map((lvl) => {
                const active = levelIds.includes(lvl.id);
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => toggleLevelId(lvl.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                    }`}
                  >
                    {lvl.shortName}
                  </button>
                );
              })}
            </div>
          </div>

          {bundle.curriculumSubjects.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-primary)]">{t('coachProfile.fieldFocusSubjects')}</div>
              <div className="flex flex-wrap gap-2">
                {bundle.curriculumSubjects.slice(0, 12).map((subj) => {
                  const active = subjectIds.includes(subj.id);
                  return (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => toggleSubjectId(subj.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                      }`}
                    >
                      {subj.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <FormField label={t('coachProfile.fieldHeadline')}>
            <Input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={t('coachProfile.fieldHeadlinePlaceholder')} />
          </FormField>

          <FormField label={t('coachProfile.fieldBio')}>
            <Textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t('coachProfile.fieldBioPlaceholder')} />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label={t('coachProfile.fieldExperienceYears')}>
              <Input type="number" min={0} max={60} value={experienceYears} onChange={(e) => setExperienceYears(e.target.value)} />
            </FormField>
            <FormField label={t('coachProfile.fieldDisplayMonthlyFee')}>
              <Input type="number" min={0} value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder={t('coachProfile.previewFeeUponRequest')} />
            </FormField>
            <FormField label={t('coachProfile.fieldMaxStudentCapacity')}>
              <Input type="number" min={0} max={5000} value={maxCapacity} onChange={(e) => setMaxCapacity(e.target.value)} />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:grid-cols-2">
            <Switch checked={isDiscoverable} onChange={setIsDiscoverable} label={t('coachProfile.switchIsDiscoverable')} description={t('coachProfile.switchIsDiscoverableDesc')} />
            <Switch checked={acceptingNewStudents} onChange={setAcceptingNewStudents} label={t('coachProfile.switchAcceptingStudents')} description={t('coachProfile.switchAcceptingStudentsDesc')} />
          </div>

          <div className="flex justify-end border-t border-[var(--border-subtle)] pt-4">
            <Button type="submit" isSubmitting={isSaving}>{t('coachProfile.saveDiscoveryCta')}</Button>
          </div>
        </form>
      </Card>

      <div className="space-y-4 lg:col-span-4">
        <Card className="space-y-4 p-5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('coachProfile.customCodeTitle')}
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {t('coachProfile.customCodeDesc')}
            </p>
          </div>
          <form onSubmit={(e) => void handleSaveCustomCode(e)} className="space-y-3">
            <FormField label={t('coachProfile.customCodeLabel')}>
              <Input
                value={coachCode}
                onChange={(e) => setCoachCode(e.target.value.toUpperCase())}
                placeholder={t('coachProfile.customCodePlaceholder')}
                maxLength={24}
                className="font-mono uppercase tracking-wider"
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleGenerateCode}>
                {t('coachProfile.generateCodeCta')}
              </Button>
              <Button type="submit" size="sm" isSubmitting={isSavingCode} disabled={!coachCode.trim()}>
                {t('coachProfile.saveCodeCta')}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-muted)]">{t('coachProfile.previewCardTitle')}</span>
            <Badge tone={isDiscoverable ? 'success' : 'neutral'}>
              {isDiscoverable ? t('coachProfile.previewVisibleBadge') : t('coachProfile.previewHiddenBadge')}
            </Badge>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-bold text-[var(--text-primary)]">
                  {`${firstName} ${lastName}`.trim() || t('coachProfile.previewDefaultName')}
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {city}{district ? ` / ${district}` : ''} · {experienceYears || '0'} {t('coachProfile.previewYearsSuffix')}
                </div>
              </div>
              <Badge tone={pp.isVerified ? 'success' : 'warning'}>
                {pp.isVerified ? t('coachProfile.verifiedCoachBadge') : t('coachProfile.pendingVerifyBadge')}
              </Badge>
            </div>

            <div className="text-sm font-medium text-[var(--text-primary)]">{headline || t('coachProfile.previewDefaultHeadline')}</div>
            <p className="text-xs text-[var(--text-muted)] line-clamp-3">{bio || t('coachProfile.previewDefaultBio')}</p>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>{selectedLevelLabels.length > 0 ? selectedLevelLabels.join(' · ') : 'TYT · AYT'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {deliveryModes
                  .map((m) => (m === DELIVERY_MODES.IN_PERSON ? t('adminUsers.deliveryInPerson') : t('adminUsers.deliveryOnline')))
                  .join(' / ')}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
              <div className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
                {monthlyFee ? `${formatCurrency(Number(monthlyFee))} / 28G` : t('coachProfile.previewFeeUponRequest')}
              </div>
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                {pp.activeStudentCount} / {maxCapacity || 0} {t('hqOrganizations.quotaStudentsShort')}
              </span>
            </div>
          </div>

          <p className="text-xs text-[var(--text-muted)]">{t('coachProfile.readOnlyProtectionHint')}</p>
        </Card>
      </div>
    </div>
  );
}
