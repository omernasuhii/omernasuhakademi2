// FILE: src/pages/student/StudentProfilePage.tsx
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  DataStateBoundary,
  FormField,
  Input,
  Select,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  calculateProfileCompletionPercent,
  studentAccountService,
  type StudentProfileBundle,
} from '@/lib/services/student-account.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import { StudentConnectionCodeCard } from '@/components/student/StudentConnectionCodeCard';
import { StudentFamilyRequestsCard } from '@/components/student/StudentFamilyRequestsCard';
import { StudentDigitalPassModal } from '@/components/turnstile/StudentDigitalPassModal';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import { resolveStudentUiPolicy } from '@/lib/utils/access-gate-rules';
import { resolveStudentAcademicScope } from '@/lib/utils/taxonomy-resolver';

export default function StudentProfilePage({ page, onNavigate }: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile: authProfile, memberships } = useAuthStore();
  const {
    taxonomy,
    activeGradeLevels,
    activeTracks,
    activeCurriculumVersions,
  } = useTaxonomyStore();
  const activeUid = firebaseUser?.uid ?? authProfile?.uid ?? 'demo-student-01';

  const [bundle, setBundle] = useState<StudentProfileBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [digitalPassOpen, setDigitalPassOpen] = useState<boolean>(false);

  const [firstName, setFirstName] = useState<string>('');
  const [lastName, setLastName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [city, setCity] = useState<string>('Aksaray');
  const [district, setDistrict] = useState<string>('Merkez');
  const [gradeId, setGradeId] = useState<string>('');
  const [trackId, setTrackId] = useState<string>('');
  const [targetExamLevelIds, setTargetExamLevelIds] = useState<string[]>([]);
  const [ydtLanguage, setYdtLanguage] = useState<string>('');
  const [targetUniversity, setTargetUniversity] = useState<string>('');
  const [targetDepartment, setTargetDepartment] = useState<string>('');
  const [targetTyt, setTargetTyt] = useState<string>('');
  const [targetAyt, setTargetAyt] = useState<string>('');
  const [dailyStudyMinutes, setDailyStudyMinutes] = useState<string>('');
  const [dailyQuestionTarget, setDailyQuestionTarget] = useState<string>('');
  const [wakeUpTime, setWakeUpTime] = useState<string>('');
  const [sleepTime, setSleepTime] = useState<string>('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await studentAccountService.getStudentProfileBundle(activeUid);
      setBundle(data);
      const u = data.user;
      if (u) {
        setFirstName(u.firstName ?? '');
        setLastName(u.lastName ?? '');
        setPhone(u.phone ?? '');
        setCity(u.city || 'Aksaray');
        setDistrict(u.district ?? 'Merkez');
        const sp = u.studentProfile;
        const resolved = resolveStudentAcademicScope(
          taxonomy,
          data.curriculumLevels,
          [],
          [],
          {
            gradeId: sp?.gradeId ?? null,
            trackId: sp?.trackId ?? null,
            branchCode: sp?.branchCode ?? null,
            curriculumVersion: sp?.curriculumVersion ?? null,
            targetExamLevelIds: sp?.targetExamLevelIds,
          }
        );
        setGradeId(sp?.gradeId ?? resolved.gradeLevel?.id ?? '');
        setTrackId(sp?.trackId ?? resolved.selectedTrack?.id ?? '');
        setTargetExamLevelIds(
          sp?.targetExamLevelIds && sp.targetExamLevelIds.length > 0
            ? [...sp.targetExamLevelIds]
            : [...resolved.defaultExamLevelIds]
        );
        setYdtLanguage(sp?.ydtLanguage ?? '');
        setTargetUniversity(sp?.targetUniversity ?? '');
        setTargetDepartment(sp?.targetDepartment ?? '');
        setTargetTyt(sp?.targetTyt !== undefined ? String(sp.targetTyt) : '');
        setTargetAyt(sp?.targetAyt !== undefined ? String(sp.targetAyt) : '');
        setDailyStudyMinutes(
          sp?.routines?.dailyStudyTargetMinutes !== undefined
            ? String(sp.routines.dailyStudyTargetMinutes)
            : ''
        );
        setDailyQuestionTarget(
          sp?.routines?.dailyQuestionTarget !== undefined
            ? String(sp.routines.dailyQuestionTarget)
            : ''
        );
        setWakeUpTime(sp?.routines?.wakeUpTime ?? '');
        setSleepTime(sp?.routines?.sleepTime ?? '');
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid, taxonomy]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resolvedScope = useMemo(
    () =>
      resolveStudentAcademicScope(
        taxonomy,
        bundle?.curriculumLevels ?? [],
        [],
        [],
        {
          gradeId: gradeId || null,
          trackId: trackId || null,
          targetExamLevelIds,
        }
      ),
    [gradeId, trackId, targetExamLevelIds, taxonomy, bundle?.curriculumLevels]
  );

  const handleGradeChange = (nextGradeId: string) => {
    setGradeId(nextGradeId);
    const matched = activeGradeLevels.find((g) => g.id === nextGradeId);
    if (!matched) return;
    if (!matched.requiresTrackSelection) {
      setTrackId(matched.allowedTrackIds[0] ?? 'genel');
    } else if (!matched.allowedTrackIds.includes(trackId)) {
      setTrackId(matched.allowedTrackIds[0] ?? '');
    }
    setTargetExamLevelIds([...matched.defaultExamLevelIds]);
  };

  const handleToggleTargetExamLevel = (levelId: string) => {
    setTargetExamLevelIds((prev) =>
      prev.includes(levelId)
        ? prev.filter((id) => id !== levelId)
        : [...prev, levelId]
    );
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingAvatar(true);
    setUploadProgress(0);
    try {
      const result = await studentAccountService.uploadUserAvatar(activeUid, file, (pct) =>
        setUploadProgress(pct)
      );
      setBundle((prev) => {
        if (!prev || !prev.user) return prev;
        const updatedUser = { ...prev.user, avatarUrl: result.publicUrl };
        return {
          ...prev,
          user: updatedUser,
          profileCompletionPercent: calculateProfileCompletionPercent(updatedUser),
        };
      });
      toast.success(t('studentProfile.avatarUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleCopyReferralCode = async () => {
    const code = bundle?.user?.referralCode ?? '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t('studentProfile.referralCopiedToast'));
    } catch {
      toast.warning(code);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const selectedTrack =
        activeTracks.find((tr) => tr.id === trackId) ?? resolvedScope.selectedTrack;
      const updatedUser = await studentAccountService.updateStudentProfile(activeUid, {
        firstName,
        lastName,
        phone: phone || null,
        city,
        district: district || null,
        studentProfile: {
          gradeId: gradeId || undefined,
          trackId: selectedTrack?.id ?? (trackId || undefined),
          branchCode: selectedTrack?.code ?? undefined,
          curriculumVersion: resolvedScope.curriculumVersion || undefined,
          targetExamLevelIds,
          ydtLanguage: ydtLanguage || null,
          targetUniversity: targetUniversity || undefined,
          targetDepartment: targetDepartment || undefined,
          targetTyt: targetTyt ? Number(targetTyt) : undefined,
          targetAyt: targetAyt ? Number(targetAyt) : undefined,
          learningStyle: bundle?.user?.studentProfile?.learningStyle,
          routines: {
            wakeUpTime: wakeUpTime || undefined,
            sleepTime: sleepTime || undefined,
            dailyStudyTargetMinutes: dailyStudyMinutes ? Number(dailyStudyMinutes) : undefined,
            dailyQuestionTarget: dailyQuestionTarget ? Number(dailyQuestionTarget) : undefined,
          },
        },
      });
      setBundle((prev) =>
        prev
          ? {
              ...prev,
              user: updatedUser ?? prev.user,
              profileCompletionPercent: calculateProfileCompletionPercent(updatedUser ?? prev.user),
            }
          : prev
      );
      toast.success(t('studentProfile.profileSavedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSaving(false);
    }
  };

  const completionPercent = bundle?.profileCompletionPercent ?? 0;
  const userDoc = bundle?.user;
  const studentUiPolicy = useMemo(
    () =>
      resolveStudentUiPolicy(
        userDoc ?? authProfile,
        bundle?.activeMemberships ?? memberships
      ),
    [userDoc, authProfile, bundle?.activeMemberships, memberships]
  );
  const activeCoachLink = bundle?.activeCoachLink ?? null;
  const activeCourseMembership =
    bundle?.activeMemberships.find((m) => m.orgId === userDoc?.activeCourseOrgId) ??
    bundle?.activeMemberships[0] ??
    null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">{t(page.titleKey)}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t('studentProfile.pageSubtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => onNavigate('/ogrenci/ayarlar')}>
            {t('studentProfile.goToSettingsCta')}
          </Button>
          {!studentUiPolicy.hiddenRoutes.includes('/ogrenci/abonelikler') && (
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/ogrenci/abonelikler')}>
              {t('studentProfile.goToEntitlementsCta')}
            </Button>
          )}
        </div>
      </header>

      <DataStateBoundary loading={loading} error={error} isEmpty={!bundle} onRetry={() => void loadData()}>
        {bundle && (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">{t('studentProfile.completionTitle')}</span>
                  <span className="font-mono text-lg font-bold tabular-nums text-[var(--accent-primary)]">%{completionPercent}</span>
                </div>
                <progress value={completionPercent} max={100} className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]" />
                <p className="mt-2 text-xs text-[var(--text-muted)]">{t('studentProfile.completionHint')}</p>
              </Card>

              <Card className="flex items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-3">
                  {userDoc?.avatarUrl ? (
                    <img src={userDoc.avatarUrl} alt={`${firstName} ${lastName}`.trim() || 'Avatar'} referrerPolicy="no-referrer" className="h-12 w-12 rounded-full border border-[var(--border-subtle)] object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {(firstName[0] ?? 'Ö').toUpperCase()}
                      {(lastName[0] ?? '').toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{t('studentProfile.avatarCardTitle')}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {isUploadingAvatar ? t('mediaUpload.uploadingProgress', { percent: uploadProgress }) : t('studentProfile.avatarRuleHint')}
                    </div>
                  </div>
                </div>
                <label className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] whitespace-nowrap shrink-0">
                  {t('studentProfile.uploadAvatarCta')}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void handleAvatarChange(e)} disabled={isUploadingAvatar} className="sr-only" />
                </label>
              </Card>

              <Card className="flex flex-col justify-between p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[var(--text-muted)]">{t('studentProfile.referralCardTitle')}</div>
                    <div className="mt-1 font-mono text-base font-bold tracking-wider text-[var(--text-primary)]">{userDoc?.referralCode || '—'}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setDigitalPassOpen(true)}>
                      {t('turnstile.digitalPass.openTriggerCta')}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void handleCopyReferralCode()} disabled={!userDoc?.referralCode}>
                      {t('studentProfile.copyReferralCta')}
                    </Button>
                  </div>
                </div>
                <div className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                  {t('studentProfile.successfulReferralsLabel', { count: formatNumber(bundle.totalSuccessfulReferrals) })}
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="p-6 lg:col-span-8">
                <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-6">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('studentProfile.personalAndLocationSection')}</h2>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{t('studentProfile.cityDiscoveryHint')}</p>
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
                    <CitySelect
                      label={t('studentProfile.fieldCity')}
                      hint={t('studentProfile.fieldCityHint')}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      required
                    />
                    <FormField label={t('studentProfile.fieldDistrict')}>
                      <Input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Örn: Merkez" />
                    </FormField>
                  </div>

                  <hr className="border-[var(--border-subtle)]" />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('studentProfile.academicTargetSection')}</h2>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{t('studentProfile.academicTargetDesc')}</p>
                    </div>
                    {resolvedScope.curriculumVersion && (
                      <Badge tone="info" size="sm">
                        {activeCurriculumVersions.find(
                          (v) => v.code === resolvedScope.curriculumVersion
                        )?.label ?? resolvedScope.curriculumVersion}
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <FormField label={t('studentProfile.fieldGradeLevel')}>
                      <Select
                        value={gradeId}
                        onChange={(e) => handleGradeChange(e.target.value)}
                        options={[
                          { value: '', label: t('studentProfile.selectGradePlaceholder') },
                          ...activeGradeLevels.map((g) => ({
                            value: g.id,
                            label: g.label,
                          })),
                        ]}
                      />
                    </FormField>
                    <FormField label={t('studentProfile.fieldBranchCode')}>
                      <Select
                        value={trackId}
                        onChange={(e) => setTrackId(e.target.value)}
                        disabled={
                          resolvedScope.gradeLevel !== null &&
                          !resolvedScope.gradeLevel.requiresTrackSelection
                        }
                        options={(resolvedScope.allowedTracks.length > 0
                          ? resolvedScope.allowedTracks
                          : activeTracks
                        ).map((tr) => ({
                          value: tr.id,
                          label:
                            tr.shortLabel && tr.shortLabel !== tr.label
                              ? `${tr.label} (${tr.shortLabel})`
                              : tr.label,
                        }))}
                      />
                    </FormField>
                    <FormField label={t('studentProfile.fieldYdtLanguage')}>
                      <Input value={ydtLanguage} onChange={(e) => setYdtLanguage(e.target.value)} placeholder="Örn: İngilizce" />
                    </FormField>
                  </div>

                  {bundle.curriculumLevels.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {t('taxonomyAdmin.targetExamLevelsLabel')}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {bundle.curriculumLevels.map((lvl) => {
                          const isSelected = targetExamLevelIds.includes(lvl.id);
                          return (
                            <button
                              key={lvl.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => handleToggleTargetExamLevel(lvl.id)}
                              className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-xs font-medium transition-colors ${
                                isSelected
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {lvl.shortName || lvl.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField label={t('studentProfile.fieldTargetUniversity')}>
                      <Input value={targetUniversity} onChange={(e) => setTargetUniversity(e.target.value)} placeholder="Örn: Hacettepe Üniversitesi" />
                    </FormField>
                    <FormField label={t('studentProfile.fieldTargetDepartment')}>
                      <Input value={targetDepartment} onChange={(e) => setTargetDepartment(e.target.value)} placeholder="Örn: Bilgisayar Mühendisliği" />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <FormField label={t('studentProfile.fieldTargetTyt')}>
                      <Input type="number" min={0} max={120} step="0.25" value={targetTyt} onChange={(e) => setTargetTyt(e.target.value)} placeholder="95" />
                    </FormField>
                    <FormField label={t('studentProfile.fieldTargetAyt')}>
                      <Input type="number" min={0} max={80} step="0.25" value={targetAyt} onChange={(e) => setTargetAyt(e.target.value)} placeholder="65" />
                    </FormField>
                    <FormField label={t('studentProfile.fieldDailyStudyMinutes')}>
                      <Input type="number" min={0} max={960} value={dailyStudyMinutes} onChange={(e) => setDailyStudyMinutes(e.target.value)} placeholder="240" />
                    </FormField>
                    <FormField label={t('studentProfile.fieldDailyQuestions')}>
                      <Input type="number" min={0} max={2000} value={dailyQuestionTarget} onChange={(e) => setDailyQuestionTarget(e.target.value)} placeholder="150" />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField label={t('studentProfile.fieldWakeUpTime')}>
                      <Input value={wakeUpTime} onChange={(e) => setWakeUpTime(e.target.value)} placeholder="07:00" />
                    </FormField>
                    <FormField label={t('studentProfile.fieldSleepTime')}>
                      <Input value={sleepTime} onChange={(e) => setSleepTime(e.target.value)} placeholder="23:30" />
                    </FormField>
                  </div>

                  <div className="flex justify-end border-t border-[var(--border-subtle)] pt-4">
                    <Button type="submit" isSubmitting={isSaving}>{t('studentProfile.saveProfileCta')}</Button>
                  </div>
                </form>
              </Card>

              <div className="space-y-4 lg:col-span-4">
                <Card className="space-y-4 p-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('studentProfile.bindingsCardTitle')}</h2>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{t('studentProfile.bindingsCardSubtitle')}</p>
                  </div>

                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-muted)]">{t('studentProfile.activeCourseOrgLabel')}</span>
                      <Badge tone={activeCourseMembership ? 'success' : 'neutral'}>
                        {activeCourseMembership ? t('common.active') : t('studentProfile.notLinkedBadge')}
                      </Badge>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                      {activeCourseMembership?.orgSnapshot?.name || userDoc?.activeCourseOrgId || t('studentProfile.noActiveCourseOrg')}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-muted)]">{t('studentProfile.activeCoachLabel')}</span>
                      <Badge
                        tone={
                          activeCoachLink?.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
                            ? 'success'
                            : activeCoachLink?.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
                            ? 'warning'
                            : activeCoachLink?.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED
                            ? 'danger'
                            : 'neutral'
                        }
                      >
                        {activeCoachLink ? activeCoachLink.accessStatus : t('studentProfile.notLinkedBadge')}
                      </Badge>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                      {activeCoachLink?.providerSnapshot?.fullName || userDoc?.activeCoachId || t('studentProfile.noActiveCoach')}
                    </div>
                    {activeCoachLink?.providerSnapshot?.orgName && (
                      <div className="mt-1 text-xs text-[var(--text-muted)]">{activeCoachLink.providerSnapshot.orgName}</div>
                    )}
                  </div>

                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-muted)]">{t('studentProfile.activeTutorsLabel')}</span>
                      <span className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">{bundle.activeTutorsCount}</span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">{t('studentProfile.activeTutorsHint')}</div>
                  </div>

                  <StudentConnectionCodeCard
                    hasActiveIndependentCoach={Boolean(
                      userDoc?.activeCoachId && !userDoc?.activeCoachOrgId
                    )}
                    onUpdated={loadData}
                  />

                  <StudentFamilyRequestsCard
                    familyLinks={bundle.familyLinks}
                    onUpdated={loadData}
                  />

                  <div className="pt-2">
                    <Button variant="secondary" className="w-full" onClick={() => onNavigate('/ogrenci/kesif')}>
                      {t('studentProfile.exploreLocalDiscoveryCta')}
                    </Button>
                  </div>
                </Card>
              </div>
            </div>
          </>
        )}
      </DataStateBoundary>

      <StudentDigitalPassModal
        open={digitalPassOpen}
        onClose={() => setDigitalPassOpen(false)}
        userId={activeUid}
        fullName={`${firstName} ${lastName}`.trim()}
        referralCode={userDoc?.referralCode ?? ''}
      />
    </div>
  );
}
