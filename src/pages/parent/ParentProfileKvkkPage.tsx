// FILE: src/pages/parent/ParentProfileKvkkPage.tsx
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Bell,
  Camera,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  KvkkConsentGate,
  LinkChildModal,
  ParentChildContextBar,
} from '@/components/parent';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  ConfirmModal,
  DataTable,
  FormField,
  Input,
  Modal,
  Select,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { callRevokeFamilyLink } from '@/lib/services/functions-client.service';
import {
  isFamilyLinkKvkkApproved,
  parentFamilyService,
} from '@/lib/services/parent-family.service';
import { studentAccountService } from '@/lib/services/student-account.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { i18nStore, useI18nStore } from '@/lib/stores/i18n.store';
import { useParentContextStore } from '@/lib/stores/parentContextStore';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type {
  FamilyLinkDoc,
  FamilyPermissions,
} from '@/lib/types/domains/identity';
import { ParentSettingsNotificationsView } from './settings/ParentSettingsNotificationsView';

type ProfileTabKey = 'personal' | 'children' | 'settings';

const PERM_KEYS: ReadonlyArray<keyof FamilyPermissions> = [
  'canViewPrograms',
  'canViewExams',
  'canViewTurnstileLogs',
  'canViewPsychologyReports',
  'canManagePayments',
];

export default function ParentProfileKvkkPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, locale: activeLocale } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const {
    familyLinks,
    loadForParent,
    refresh: refreshParentContext,
  } = useParentContextStore();

  const [activeTab, setActiveTab] = useState<ProfileTabKey>('personal');
  const [firstName, setFirstName] = useState<string>(profile?.firstName ?? '');
  const [lastName, setLastName] = useState<string>(profile?.lastName ?? '');
  const [phone, setPhone] = useState<string>(profile?.phone ?? '');
  const [city, setCity] = useState<string>(profile?.city ?? '');
  const [district, setDistrict] = useState<string>(profile?.district ?? '');
  const [locale, setLocale] = useState<string>(
    profile?.locale ?? activeLocale ?? 'tr'
  );
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [linkModalOpen, setLinkModalOpen] = useState<boolean>(false);
  const [kvkkTargetLink, setKvkkTargetLink] = useState<FamilyLinkDoc | null>(
    null
  );
  const [revokeTargetLink, setRevokeTargetLink] =
    useState<FamilyLinkDoc | null>(null);
  const [isRevoking, setIsRevoking] = useState<boolean>(false);

  useEffect(() => {
    if (parentUid) {
      void loadForParent(parentUid);
    }
  }, [parentUid, loadForParent]);

  useEffect(() => {
    if (!profile) return;
    setFirstName(profile.firstName ?? '');
    setLastName(profile.lastName ?? '');
    setPhone(profile.phone ?? '');
    setCity(profile.city ?? '');
    setDistrict(profile.district ?? '');
    setLocale(profile.locale ?? activeLocale ?? 'tr');
  }, [profile, activeLocale]);

  const handleSaveProfile = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!parentUid) return;
    setIsSavingProfile(true);
    try {
      await parentFamilyService.updateParentPersonalProfile(parentUid, {
        firstName,
        lastName,
        phone: phone.trim() || null,
        city,
        district: district.trim() || null,
        locale,
      });
      if (locale && locale !== activeLocale) {
        await i18nStore.setLocale(locale);
      }
      await authStore.refreshIdentity();
      toast.success(t('parentProfile.profileSavedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('parentProfile.profileSaveError')
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleAvatarChange = async (
    e: ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file || !parentUid) return;
    setIsUploadingAvatar(true);
    setUploadProgress(0);
    try {
      await studentAccountService.uploadUserAvatar(
        parentUid,
        file,
        setUploadProgress
      );
      toast.success(t('parentProfile.avatarUpdatedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('parentProfile.avatarUploadError')
      );
    } finally {
      setIsUploadingAvatar(false);
      setUploadProgress(0);
      e.target.value = '';
    }
  };

  const handleConfirmRevoke = async (): Promise<void> => {
    if (!revokeTargetLink) return;
    setIsRevoking(true);
    try {
      await callRevokeFamilyLink({ linkId: revokeTargetLink.id });
      await refreshParentContext();
      toast.success(t('parentProfile.revokeSuccessToast'));
      setRevokeTargetLink(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsRevoking(false);
    }
  };

  const columns = useMemo<ColumnDef<FamilyLinkDoc>[]>(() => {
    const getPermLabel = (key: keyof FamilyPermissions): string => {
      switch (key) {
        case 'canViewPrograms':
          return t('parentCommon.permPrograms');
        case 'canViewExams':
          return t('parentCommon.permExams');
        case 'canViewTurnstileLogs':
          return t('parentCommon.permTurnstile');
        case 'canViewPsychologyReports':
          return t('parentCommon.permPsychology');
        case 'canManagePayments':
          return t('parentCommon.permPayments');
      }
    };

    return [
      {
        key: 'student',
        label: t('parentProfile.colStudent'),
        render: (row) => {
          const snap = row.studentSnapshot ?? {};
          const name =
            snap.fullName ||
            `${snap.firstName ?? ''} ${snap.lastName ?? ''}`.trim() ||
            row.studentUserId;
          return (
            <div>
              <p className="font-semibold text-[var(--text-primary)]">{name}</p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {[
                  snap.gradeId
                    ? t('parentCommon.gradeValue', { grade: snap.gradeId })
                    : null,
                  snap.city || null,
                ]
                  .filter(Boolean)
                  .join(' • ') || '—'}
              </p>
            </div>
          );
        },
      },
      {
        key: 'relation',
        label: t('parentProfile.colRelation'),
        render: (row) =>
          row.relationType === 'mother'
            ? t('parentCommon.relationMother')
            : row.relationType === 'father'
              ? t('parentCommon.relationFather')
              : t('parentCommon.relationGuardian'),
      },
      {
        key: 'status',
        label: t('parentProfile.colStatus'),
        render: (row) => (
          <Badge
            tone={
              row.status === FAMILY_LINK_STATUSES.ACTIVE ? 'success' : 'warning'
            }
            dot
          >
            {row.status === FAMILY_LINK_STATUSES.ACTIVE
              ? t('common.active')
              : t('parentCommon.pendingStudentApprovalBadge')}
          </Badge>
        ),
      },
      {
        key: 'kvkk',
        label: t('parentProfile.colKvkk'),
        render: (row) => {
          const approved = isFamilyLinkKvkkApproved(row);
          if (row.status !== FAMILY_LINK_STATUSES.ACTIVE) {
            return (
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentProfile.awaitingStudentFirst')}
              </span>
            );
          }
          return approved ? (
            <div className="space-y-0.5">
              <Badge tone="success" dot>
                {t('parentCommon.kvkkApprovedBadge')}
              </Badge>
              <p className="text-[11px] text-[var(--text-muted)]">
                {row.kvkkConsent?.policyVersion ?? 'kvkk_parent_v1'}
              </p>
            </div>
          ) : (
            <Badge tone="warning" dot>
              {t('parentCommon.kvkkPendingBadge')}
            </Badge>
          );
        },
      },
      {
        key: 'permissions',
        label: t('parentProfile.colPermissions'),
        render: (row) => (
          <div className="flex flex-wrap gap-1 max-w-[240px]">
            {PERM_KEYS.filter((k) => row.permissions?.[k] === true).map((k) => (
              <Badge key={k} tone="neutral">
                {getPermLabel(k)}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        key: 'actions',
        label: t('common.actions'),
        align: 'right',
        render: (row) => {
          const needsKvkk =
            row.status === FAMILY_LINK_STATUSES.ACTIVE &&
            !isFamilyLinkKvkkApproved(row);
          return (
            <div className="flex items-center justify-end gap-2">
              {needsKvkk && (
                <Button
                  type="button"
                  size="sm"
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                  onClick={() => setKvkkTargetLink(row)}
                >
                  {t('parentProfile.approveKvkkCta')}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                onClick={() => setRevokeTargetLink(row)}
              >
                {t('parentProfile.revokeLinkCta')}
              </Button>
            </div>
          );
        },
      },
    ];
  }, [t]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentProfile.subtitle')}
        </p>
      </header>

      <ParentChildContextBar />

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('parentProfile.tabsAria')}
        items={[
          {
            key: 'personal',
            label: t('parentProfile.tabPersonal'),
            icon: <User className="h-4 w-4" />,
          },
          {
            key: 'children',
            label: t('parentProfile.tabChildrenKvkk'),
            icon: <Users className="h-4 w-4" />,
            badgeCount: familyLinks.length,
          },
          {
            key: 'settings',
            label: t('parentProfile.tabNotificationsSettings'),
            icon: <Bell className="h-4 w-4" />,
          },
        ]}
      />

      {activeTab === 'personal' ? (
        <Card className="p-6 max-w-3xl space-y-6">
          <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-[var(--border-subtle)]">
            <div className="h-16 w-16 rounded-full overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-center shrink-0">
              {profile?.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={`${firstName} ${lastName}`.trim() || 'Avatar'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <User className="h-7 w-7 text-[var(--text-muted)]" />
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {profile?.email ?? '—'}
              </p>
              <label className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent-primary)] transition-colors">
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isUploadingAvatar
                    ? `${t('common.uploading')} %${uploadProgress}`
                    : t('parentProfile.uploadAvatarCta')}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAvatarChange(e)}
                  disabled={isUploadingAvatar}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <FormField label={t('parentProfile.fieldFirstName')} required>
              <Input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('parentProfile.fieldLastName')} required>
              <Input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('parentProfile.fieldPhone')}>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
              />
            </FormField>
            <FormField label={t('parentProfile.fieldLocale')}>
              <Select
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                options={[
                  { value: 'tr', label: 'Türkçe (TR)' },
                  { value: 'en', label: 'English (EN)' },
                ]}
              />
            </FormField>
            <CitySelect
              label={t('parentProfile.fieldCity')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
            <FormField label={t('parentProfile.fieldDistrict')}>
              <Input
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              />
            </FormField>
            <div className="sm:col-span-2 flex justify-end pt-2">
              <Button type="submit" isSubmitting={isSavingProfile}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        </Card>
      ) : activeTab === 'children' ? (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('parentProfile.linkedChildrenTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentProfile.linkedChildrenSubtitle')}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => setLinkModalOpen(true)}
            >
              {t('parentCommon.linkChildCta')}
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={familyLinks}
            getRowKey={(row) => row.id}
            ariaLabel={t('parentProfile.childrenTableAria')}
            emptyTitle={t('parentOverview.noLinkedChildTitle')}
            emptyDescription={t('parentOverview.noLinkedChildDesc')}
            emptyActionLabel={t('parentCommon.linkChildCta')}
            onEmptyAction={() => setLinkModalOpen(true)}
          />
        </Card>
      ) : (
        <ParentSettingsNotificationsView
          parentUid={parentUid}
          onNavigate={onNavigate}
        />
      )}

      <LinkChildModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
      />

      <Modal
        open={kvkkTargetLink !== null}
        onClose={() => setKvkkTargetLink(null)}
        title={t('parentKvkk.gateTitle')}
        size="lg"
      >
        {kvkkTargetLink && (
          <KvkkConsentGate
            familyLink={kvkkTargetLink}
            onAccepted={() => setKvkkTargetLink(null)}
          />
        )}
      </Modal>

      <ConfirmModal
        open={revokeTargetLink !== null}
        onClose={() => setRevokeTargetLink(null)}
        onConfirm={handleConfirmRevoke}
        tone="danger"
        isSubmitting={isRevoking}
        title={t('parentProfile.revokeConfirmTitle')}
        description={t('parentProfile.revokeConfirmDesc')}
        confirmLabel={t('parentProfile.revokeLinkCta')}
      />
    </div>
  );
}
