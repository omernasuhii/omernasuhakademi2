// FILE: src/pages/tutor/TutorProfileSettingsView.tsx
import { useCallback, useEffect, useState } from 'react';
import { UserCog } from 'lucide-react';
import { InstructorCoursesManagerView } from '@/components/courses/InstructorCoursesManagerView';
import { Badge, DataStateBoundary, Tabs } from '@/components/ui';
import {
  privateTutorService,
  type TutorProfileBundle,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import { TutorProfileShowcaseTab } from './TutorProfileShowcaseTab';
import { TutorScheduleTab } from './TutorScheduleTab';
import { TutorServicesTab } from './TutorServicesTab';

type TutorSettingsTabKey = 'showcase' | 'services' | 'schedule' | 'courses';

export function TutorProfileSettingsView() {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [bundle, setBundle] = useState<TutorProfileBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [activeTab, setActiveTab] = useState<TutorSettingsTabKey>('showcase');

  const loadBundle = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await privateTutorService.getTutorProfileBundle(tutorUid);
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadBundle();
  }, [loadBundle]);

  const pp = bundle?.providerProfile;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <UserCog className="h-5 w-5 text-[var(--accent-primary)]" />
            <span>{t('privateTutor.profileSettingsTitle')}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('privateTutor.profileSettingsSubtitle')}
          </p>
        </div>

        {pp && (
          <Badge tone={pp.isVerified ? 'success' : 'warning'}>
            {pp.isVerified
              ? t('coachProfile.verifiedCoachBadge')
              : t('coachProfile.pendingVerifyBadge')}
          </Badge>
        )}
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadBundle()}
      >
        {bundle && pp && (
          <div className="space-y-4">
            <Tabs
              activeKey={activeTab}
              onChange={(key) => setActiveTab(key as TutorSettingsTabKey)}
              items={[
                {
                  key: 'showcase',
                  label: t('privateTutor.tabShowcase'),
                },
                {
                  key: 'services',
                  label: t('privateTutor.tabServices'),
                },
                {
                  key: 'schedule',
                  label: t('privateTutor.tabSchedule'),
                },
                {
                  key: 'courses',
                  label: t('privateTutor.tabCourseStudio'),
                },
              ]}
            />

            {activeTab === 'showcase' && (
              <TutorProfileShowcaseTab
                uid={tutorUid}
                profile={pp}
                levels={bundle.curriculumLevels}
                subjects={bundle.curriculumSubjects}
                onReload={loadBundle}
              />
            )}

            {activeTab === 'services' && (
              <TutorServicesTab
                uid={tutorUid}
                services={bundle.tutorServices}
                subjects={bundle.curriculumSubjects}
                onReload={loadBundle}
              />
            )}

            {activeTab === 'schedule' && (
              <TutorScheduleTab
                uid={tutorUid}
                schedules={bundle.schedules}
                affiliatedMemberships={bundle.affiliatedMemberships}
                onReload={loadBundle}
              />
            )}

            {activeTab === 'courses' && (
              <InstructorCoursesManagerView
                instructorId={tutorUid}
                orgId={null}
                contextType={CONTEXT_TYPES.INDEPENDENT}
                levels={bundle.curriculumLevels}
                subjects={bundle.curriculumSubjects}
              />
            )}
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
