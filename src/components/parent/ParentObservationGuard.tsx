// FILE: src/components/parent/ParentObservationGuard.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { Clock, RefreshCw, UserPlus } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LockedState,
  SkeletonLoader,
} from '@/components/ui';
import type { FamilyPermissionKey } from '@/lib/services/parent-family.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useParentContextStore } from '@/lib/stores/parentContextStore';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { KvkkConsentGate } from './KvkkConsentGate';
import { LinkChildModal } from './LinkChildModal';
import { ParentChildContextBar } from './ParentChildContextBar';

export interface VerifiedParentObservationContext {
  familyLink: FamilyLinkDoc;
  studentId: string;
  studentName: string;
}

export interface ParentObservationGuardProps {
  requiredPermission?: FamilyPermissionKey;
  onNavigate?: (routePath: string) => void;
  coachStatusLabel?: string | null;
  orgName?: string | null;
  children: (ctx: VerifiedParentObservationContext) => ReactNode;
}

export function ParentObservationGuard({
  requiredPermission,
  onNavigate,
  coachStatusLabel,
  orgName,
  children,
}: ParentObservationGuardProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile, claims } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const isSuperAdmin = Boolean(claims.isSuperAdmin);

  const {
    familyLinks,
    selectedFamilyLink,
    isSelectedChildKvkkApproved,
    loading,
    initialized,
    error,
    loadForParent,
    refresh,
    canParentView,
  } = useParentContextStore();

  const [linkModalOpen, setLinkModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (parentUid) {
      void loadForParent(parentUid);
    }
  }, [parentUid, loadForParent]);

  const studentName = selectedFamilyLink
    ? selectedFamilyLink.studentSnapshot?.fullName ||
      `${selectedFamilyLink.studentSnapshot?.firstName ?? ''} ${selectedFamilyLink.studentSnapshot?.lastName ?? ''}`.trim() ||
      selectedFamilyLink.studentUserId
    : '';

  const renderGateBody = (): ReactNode => {
    if (!initialized || loading) {
      return <SkeletonLoader variant="card" count={3} />;
    }

    if (error) {
      return (
        <Card className="p-6 text-center space-y-3">
          <p className="text-[length:var(--text-sm)] text-[var(--status-danger)]">
            {t('parentGuard.contextLoadError')}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
          >
            {t('common.retry')}
          </Button>
        </Card>
      );
    }

    if (familyLinks.length === 0 || !selectedFamilyLink) {
      return (
        <Card className="p-8">
          <EmptyState
            icon={<UserPlus className="h-8 w-8" />}
            title={t('parentOverview.noLinkedChildTitle')}
            description={t('parentOverview.noLinkedChildDesc')}
            actionLabel={t('parentCommon.linkChildCta')}
            onAction={() => setLinkModalOpen(true)}
          />
        </Card>
      );
    }

    if (!isSuperAdmin && selectedFamilyLink.status === FAMILY_LINK_STATUSES.PENDING) {
      return (
        <Card className="mx-auto max-w-2xl p-6 space-y-4 border border-[var(--border-subtle)]">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                {t('parentOverview.pendingStudentApprovalTitle')}
              </h2>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {t('parentOverview.pendingStudentApprovalDesc', {
                  studentName,
                })}
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void refresh()}
            >
              {t('parentOverview.checkApprovalStatusCta')}
            </Button>
          </div>
        </Card>
      );
    }

    if (!isSuperAdmin && !isSelectedChildKvkkApproved) {
      return <KvkkConsentGate familyLink={selectedFamilyLink} />;
    }

    if (!isSuperAdmin && requiredPermission && !canParentView(requiredPermission)) {
      return (
        <LockedState
          decision={{
            allowed: false,
            reason: 'module_disabled',
            lockedFeatureKey: requiredPermission,
          }}
          title={t('parentGuard.permissionLockedTitle')}
          actionLabel={
            onNavigate ? t('parentGuard.managePermissionsCta') : undefined
          }
          onAction={
            onNavigate ? () => onNavigate('/veli/profil-ayarlar') : undefined
          }
        />
      );
    }

    return children({
      familyLink: selectedFamilyLink,
      studentId: selectedFamilyLink.studentUserId,
      studentName,
    });
  };

  return (
    <div className="space-y-6">
      <ParentChildContextBar
        coachStatusLabel={coachStatusLabel}
        orgName={orgName}
      />

      {renderGateBody()}

      <LinkChildModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
      />
    </div>
  );
}
