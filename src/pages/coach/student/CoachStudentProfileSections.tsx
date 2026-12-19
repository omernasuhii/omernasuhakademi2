// FILE: src/pages/coach/student/CoachStudentProfileSections.tsx
import {
  Building2,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  Wallet,
} from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import type { CoachStudentProfileBundle } from '@/lib/services/coach-portfolio.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatDateTr } from '@/lib/utils/date';

export interface CoachStudentProfileSectionsProps {
  studentId: string;
  fullName: string;
  bundle: CoachStudentProfileBundle;
  onNavigate: (routePath: string) => void;
  onRequestEndLink: () => void;
}

export function CoachStudentProfileSections({
  studentId,
  fullName,
  bundle,
  onNavigate,
  onRequestEndLink,
}: CoachStudentProfileSectionsProps) {
  const { t } = useI18nStore();
  const student = bundle.student;
  const primaryLink = bundle.access.primaryLink;

  return (
    <div className="space-y-[var(--space-5)]">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--space-5)]">
        {/* Akademik & Profil Özeti (Salt Okunur) */}
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <UserCheck
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachStudentProfile.academicInfoTitle')}
            </h2>
          </header>
          <dl className="p-[var(--space-5)] grid grid-cols-1 sm:grid-cols-2 gap-4 text-[length:var(--text-sm)]">
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldFullName')}
              </dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {fullName}
              </dd>
            </div>
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldLocation')}
              </dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {[student?.city, student?.district]
                  .filter(Boolean)
                  .join(' / ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldEmail')}
              </dt>
              <dd className="font-medium text-[var(--text-primary)] truncate">
                {student?.email ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldPhone')}
              </dt>
              <dd className="font-medium font-mono tabular-nums text-[var(--text-primary)]">
                {student?.phone ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldTargetUniversity')}
              </dt>
              <dd className="font-medium text-[var(--text-primary)]">
                {[
                  student?.studentProfile?.targetUniversity,
                  student?.studentProfile?.targetDepartment,
                ]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldTargetNets')}
              </dt>
              <dd className="font-medium font-mono tabular-nums text-[var(--text-primary)]">
                TYT: {student?.studentProfile?.targetTyt ?? '—'} · AYT:{' '}
                {student?.studentProfile?.targetAyt ?? '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachStudentProfile.fieldRoutines')}
              </dt>
              <dd className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)]">
                {student?.studentProfile?.routines
                  ? [
                      student.studentProfile.routines.wakeUpTime &&
                        `Uyanış: ${student.studentProfile.routines.wakeUpTime}`,
                      student.studentProfile.routines.dailyStudyTargetMinutes &&
                        `Günlük Hedef: ${student.studentProfile.routines.dailyStudyTargetMinutes} dk`,
                      student.studentProfile.routines.dailyQuestionTarget &&
                        `Soru Hedefi: ${student.studentProfile.routines.dailyQuestionTarget}`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'
                  : '—'}
              </dd>
            </div>
          </dl>
        </section>

        {/* Koçluk Bağlantısı & Kurum İlişkisi */}
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden flex flex-col justify-between">
          <div>
            <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
              <Building2
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('coachStudentProfile.linkAndOrgTitle')}
              </h2>
            </header>
            <dl className="p-[var(--space-5)] grid grid-cols-1 sm:grid-cols-2 gap-4 text-[length:var(--text-sm)]">
              <div>
                <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('coachPortfolio.colContext')}
                </dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {primaryLink?.contextType === 'organization'
                    ? t('coachPortfolio.contextOrganization')
                    : t('coachPortfolio.contextIndependent')}
                </dd>
              </div>
              <div>
                <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('coachStudentProfile.fieldTierCode')}
                </dt>
                <dd className="font-medium font-mono text-[var(--text-primary)]">
                  {primaryLink?.prepaidTierCode ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('coachStudentProfile.fieldPeriodEnd')}
                </dt>
                <dd className="font-medium font-mono tabular-nums text-[var(--text-primary)]">
                  {primaryLink?.currentPeriodEnd
                    ? formatDateTr(primaryLink.currentPeriodEnd.toDate())
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('coachStudentProfile.fieldCourseOrg')}
                </dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {bundle.activeCourseOrg
                    ? `${bundle.activeCourseOrg.name} (${bundle.activeCourseOrg.city})`
                    : t('coachStudentProfile.noCourseOrg')}
                </dd>
              </div>
            </dl>
          </div>

          <footer className="px-[var(--space-5)] py-[var(--space-3)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-end gap-2.5 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              leftIcon={<Wallet className="h-4 w-4" />}
              onClick={() =>
                onNavigate(
                  resolveParametricRoute('/koc/ogrenciler/:studentId/cuzdan', {
                    studentId,
                  })
                )
              }
            >
              {t('coachStudentProfile.openWalletCta')}
            </Button>
            {primaryLink && (
              <Button
                variant="danger"
                size="sm"
                className="whitespace-nowrap shrink-0"
                leftIcon={<UserMinus className="h-4 w-4" />}
                onClick={onRequestEndLink}
              >
                {t('coachStudentProfile.endLinkCta')}
              </Button>
            )}
          </footer>
        </section>
      </div>

      {/* Veli & KVKK Açık Rıza Durumu */}
      <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
        <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
          <Users
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('coachStudentProfile.familyLinksTitle')}
          </h2>
        </header>
        <div className="p-[var(--space-4)]">
          {bundle.familyLinks.length === 0 ? (
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] py-3 text-center">
              {t('coachStudentProfile.noFamilyLinksDesc')}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {bundle.familyLinks.map((fl) => {
                const kvkkOk = Boolean(fl.kvkkConsent?.accepted);
                return (
                  <li
                    key={fl.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] font-mono">
                        {fl.parentUserId}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {fl.relationType} · {fl.status}
                      </p>
                    </div>
                    <Badge tone={kvkkOk ? 'success' : 'warning'} size="sm">
                      <ShieldCheck
                        className="h-3 w-3 mr-1 inline"
                        aria-hidden="true"
                      />
                      {kvkkOk
                        ? t('coachStudentProfile.kvkkApproved')
                        : t('coachStudentProfile.kvkkPending')}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
