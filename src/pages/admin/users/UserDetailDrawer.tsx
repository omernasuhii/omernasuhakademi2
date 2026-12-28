// FILE: src/pages/admin/users/UserDetailDrawer.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConfirmModal,
  DataStateBoundary,
  Drawer,
  Tabs,
  toast,
} from '@/components/ui';
import { AppError, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { UserStatus } from '@/lib/types/constants';
import type {
  FamilyLinkDoc,
  MembershipDoc,
  OrganizationDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import { FamilyLinkFormModal } from './FamilyLinkFormModal';
import { MembershipFormModal } from './MembershipFormModal';
import { ProviderLinkFormModal } from './ProviderLinkFormModal';
import {
  UserFamilySection,
  UserLinksSection,
  UserMembershipsSection,
} from './UserDetailRelationsTabs';
import { UserProfileTab } from './UserProfileTab';

type DrawerTabKey = 'profile' | 'memberships' | 'links' | 'family';

export interface UserDetailDrawerProps {
  user: UserDoc | null;
  organizations: readonly OrganizationDoc[];
  onClose: () => void;
  onUserUpdated: () => Promise<void>;
}

export function UserDetailDrawer({
  user,
  organizations,
  onClose,
  onUserUpdated,
}: UserDetailDrawerProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<DrawerTabKey>('profile');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [status, setStatus] = useState<UserStatus>('active');
  const [isDemo, setIsDemo] = useState(false);
  const [demoExpiresDate, setDemoExpiresDate] = useState('');
  const [defaultOrgId, setDefaultOrgId] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [loadingRelations, setLoadingRelations] = useState(false);
  const [relationsError, setRelationsError] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<MembershipDoc[]>([]);
  const [studentLinks, setStudentLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [providerLinks, setProviderLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [familyLinks, setFamilyLinks] = useState<FamilyLinkDoc[]>([]);

  const [membershipModalOpen, setMembershipModalOpen] = useState(false);
  const [editingMembership, setEditingMembership] =
    useState<MembershipDoc | null>(null);
  const [deletingMembership, setDeletingMembership] =
    useState<MembershipDoc | null>(null);
  const [providerLinkModalOpen, setProviderLinkModalOpen] = useState(false);
  const [familyLinkModalOpen, setFamilyLinkModalOpen] = useState(false);
  const [deletingFamilyLink, setDeletingFamilyLink] =
    useState<FamilyLinkDoc | null>(null);
  const [isActionRunning, setIsActionRunning] = useState(false);

  const orgMap = useMemo(
    () => new Map(organizations.map((org) => [org.id, org])),
    [organizations]
  );

  const loadRelations = useCallback(
    async (uid: string) => {
      setLoadingRelations(true);
      setRelationsError(null);
      try {
        const [mems, asStudent, asProvider, families] = await Promise.all([
          usersAdminService.listMembershipsByUser(uid),
          usersAdminService.listLinksByUser(uid, 'student'),
          usersAdminService.listLinksByUser(uid, 'provider'),
          usersAdminService.listFamilyLinksByUser(uid),
        ]);
        setMemberships(mems);
        setStudentLinks(asStudent);
        setProviderLinks(asProvider);
        setFamilyLinks(families);
      } catch (err) {
        setRelationsError(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoadingRelations(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (!user) return;
    setActiveTab('profile');
    setFirstName(user.firstName);
    setLastName(user.lastName);
    setPhone(user.phone ?? '');
    setCity(user.city);
    setDistrict(user.district ?? '');
    setStatus(user.status);
    setIsDemo(user.isDemo);
    setDefaultOrgId(user.defaultOrgId ?? '');
    if (user.demoExpiresAt?.toDate) {
      setDemoExpiresDate(user.demoExpiresAt.toDate().toISOString().slice(0, 10));
    } else {
      setDemoExpiresDate('');
    }
    void loadRelations(user.uid);
  }, [user, loadRelations]);

  const handleSaveProfile = async () => {
    if (!user || isSavingProfile) return;
    setIsSavingProfile(true);
    try {
      await usersAdminService.updateUserProfileAdmin(user.uid, {
        firstName,
        lastName,
        phone: phone || null,
        city,
        district: district || null,
        status,
        isDemo,
        demoExpiresAt:
          isDemo && demoExpiresDate ? new Date(demoExpiresDate) : null,
        defaultOrgId: defaultOrgId || null,
      });
      toast.success(t('adminUsers.userUpdatedToast'));
      await onUserUpdated();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleConfirmDeleteMembership = async () => {
    if (!deletingMembership || !user || isActionRunning) return;
    setIsActionRunning(true);
    try {
      await usersAdminService.softDeleteMembership(deletingMembership.id);
      toast.success(t('adminUsers.membershipDeletedToast'));
      setDeletingMembership(null);
      await loadRelations(user.uid);
      await onUserUpdated();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsActionRunning(false);
    }
  };

  const handleConfirmDeleteFamilyLink = async () => {
    if (!deletingFamilyLink || !user || isActionRunning) return;
    setIsActionRunning(true);
    try {
      await usersAdminService.softDeleteFamilyLink(deletingFamilyLink.id);
      toast.success(t('adminUsers.familyLinkDeletedToast'));
      setDeletingFamilyLink(null);
      await loadRelations(user.uid);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsActionRunning(false);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(user)}
        onClose={onClose}
        widthClassName="max-w-2xl"
        title={user ? `${user.firstName} ${user.lastName}`.trim() : ''}
        description={
          user
            ? user.username
              ? `${user.email} • @${user.username}`
              : user.email
            : ''
        }
      >
        {user && (
          <div className="space-y-4">
            <Tabs<DrawerTabKey>
              activeKey={activeTab}
              onChange={setActiveTab}
              items={[
                { key: 'profile', label: t('adminUsers.drawerTabProfile') },
                {
                  key: 'memberships',
                  label: t('adminUsers.drawerTabMemberships'),
                  badgeCount: memberships.length,
                },
                {
                  key: 'links',
                  label: t('adminUsers.drawerTabLinks'),
                  badgeCount: studentLinks.length + providerLinks.length,
                },
                {
                  key: 'family',
                  label: t('adminUsers.drawerTabFamily'),
                  badgeCount: familyLinks.length,
                },
              ]}
            />

            {activeTab === 'profile' && (
              <UserProfileTab
                user={user}
                organizations={organizations}
                orgMap={orgMap}
                firstName={firstName}
                onFirstNameChange={setFirstName}
                lastName={lastName}
                onLastNameChange={setLastName}
                phone={phone}
                onPhoneChange={setPhone}
                city={city}
                onCityChange={setCity}
                district={district}
                onDistrictChange={setDistrict}
                status={status}
                onStatusChange={setStatus}
                isDemo={isDemo}
                onIsDemoChange={setIsDemo}
                demoExpiresDate={demoExpiresDate}
                onDemoExpiresDateChange={setDemoExpiresDate}
                defaultOrgId={defaultOrgId}
                onDefaultOrgIdChange={setDefaultOrgId}
                isSaving={isSavingProfile}
                onSave={() => void handleSaveProfile()}
              />
            )}

            {activeTab !== 'profile' && (
              <DataStateBoundary
                loading={loadingRelations}
                error={relationsError}
                isEmpty={false}
                onRetry={() => void loadRelations(user.uid)}
              >
                {activeTab === 'memberships' && (
                  <UserMembershipsSection
                    memberships={memberships}
                    orgMap={orgMap}
                    onAdd={() => {
                      setEditingMembership(null);
                      setMembershipModalOpen(true);
                    }}
                    onEdit={(m) => {
                      setEditingMembership(m);
                      setMembershipModalOpen(true);
                    }}
                    onDelete={(m) => setDeletingMembership(m)}
                  />
                )}

                {activeTab === 'links' && (
                  <UserLinksSection
                    studentLinks={studentLinks}
                    providerLinks={providerLinks}
                    onAddLink={() => setProviderLinkModalOpen(true)}
                  />
                )}

                {activeTab === 'family' && (
                  <UserFamilySection
                    familyLinks={familyLinks}
                    onAddFamilyLink={() => setFamilyLinkModalOpen(true)}
                    onDeleteFamilyLink={(fl) => setDeletingFamilyLink(fl)}
                  />
                )}
              </DataStateBoundary>
            )}
          </div>
        )}
      </Drawer>

      {user && (
        <>
          <MembershipFormModal
            open={membershipModalOpen}
            onClose={() => setMembershipModalOpen(false)}
            userId={user.uid}
            membership={editingMembership}
            organizations={organizations}
            onSaved={async () => {
              await loadRelations(user.uid);
              await onUserUpdated();
            }}
          />

          <ProviderLinkFormModal
            open={providerLinkModalOpen}
            onClose={() => setProviderLinkModalOpen(false)}
            defaultStudentId={user.uid}
            organizations={organizations}
            onSaved={async () => {
              await loadRelations(user.uid);
              await onUserUpdated();
            }}
          />

          <FamilyLinkFormModal
            open={familyLinkModalOpen}
            onClose={() => setFamilyLinkModalOpen(false)}
            defaultStudentUid={user.uid}
            onSaved={async () => {
              await loadRelations(user.uid);
            }}
          />
        </>
      )}

      <ConfirmModal
        open={Boolean(deletingMembership)}
        onClose={() => setDeletingMembership(null)}
        onConfirm={() => void handleConfirmDeleteMembership()}
        title={t('adminUsers.deleteMembershipTitle')}
        description={t('adminUsers.deleteMembershipDesc')}
        tone="danger"
        isSubmitting={isActionRunning}
      />

      <ConfirmModal
        open={Boolean(deletingFamilyLink)}
        onClose={() => setDeletingFamilyLink(null)}
        onConfirm={() => void handleConfirmDeleteFamilyLink()}
        title={t('adminUsers.deleteFamilyLinkTitle')}
        description={t('adminUsers.deleteFamilyLinkDesc')}
        tone="danger"
        isSubmitting={isActionRunning}
      />
    </>
  );
}
