// FILE: src/components/parent/ParentChildContextBar.tsx
import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { Badge, Button, Card, Select } from '@/components/ui';
import { isFamilyLinkKvkkApproved } from '@/lib/services/parent-family.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useParentContextStore } from '@/lib/stores/parentContextStore';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import { LinkChildModal } from './LinkChildModal';

export interface ParentChildContextBarProps {
  coachStatusLabel?: string | null;
  orgName?: string | null;
  onChildLinked?: () => void | Promise<void>;
}

export function ParentChildContextBar({
  coachStatusLabel,
  orgName,
  onChildLinked,
}: ParentChildContextBarProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const {
    familyLinks,
    selectedStudentId,
    selectedFamilyLink,
    loadForParent,
    selectChild,
  } = useParentContextStore();

  const [linkModalOpen, setLinkModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (parentUid) {
      void loadForParent(parentUid);
    }
  }, [parentUid, loadForParent]);

  const kvkkApproved = isFamilyLinkKvkkApproved(selectedFamilyLink);
  const isPending =
    selectedFamilyLink?.status === FAMILY_LINK_STATUSES.PENDING;

  const selectedName = selectedFamilyLink
    ? selectedFamilyLink.studentSnapshot?.fullName ||
      `${selectedFamilyLink.studentSnapshot?.firstName ?? ''} ${selectedFamilyLink.studentSnapshot?.lastName ?? ''}`.trim() ||
      selectedFamilyLink.studentUserId
    : '';

  const relationLabel = selectedFamilyLink
    ? selectedFamilyLink.relationType === 'mother'
      ? t('parentCommon.relationMother')
      : selectedFamilyLink.relationType === 'father'
        ? t('parentCommon.relationFather')
        : t('parentCommon.relationGuardian')
    : '';

  return (
    <>
      <Card padding="sm" className="border border-[var(--border-subtle)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>

            {familyLinks.length === 0 ? (
              <div className="min-w-0">
                <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('parentCommon.noLinkedChildBarTitle')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentCommon.noLinkedChildBarSubtitle')}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                {familyLinks.length > 1 ? (
                  <div className="min-w-[210px]">
                    <Select
                      aria-label={t('parentCommon.childSelectorAria')}
                      value={selectedStudentId ?? ''}
                      onChange={(e) => selectChild(e.target.value)}
                      options={familyLinks.map((link) => {
                        const name =
                          link.studentSnapshot?.fullName ||
                          `${link.studentSnapshot?.firstName ?? ''} ${link.studentSnapshot?.lastName ?? ''}`.trim() ||
                          link.studentUserId;
                        return {
                          value: link.studentUserId,
                          label: `${name}${link.status === FAMILY_LINK_STATUSES.PENDING ? ` (${t('parentCommon.statusPendingShort')})` : ''}`,
                        };
                      })}
                    />
                  </div>
                ) : (
                  <div className="min-w-0">
                    <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                      {selectedName}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {[
                        relationLabel,
                        selectedFamilyLink?.studentSnapshot?.gradeId
                          ? t('parentCommon.gradeValue', {
                              grade: selectedFamilyLink.studentSnapshot.gradeId,
                            })
                          : null,
                        selectedFamilyLink?.studentSnapshot?.city || null,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {isPending ? (
                    <Badge tone="warning" dot>
                      {t('parentCommon.pendingStudentApprovalBadge')}
                    </Badge>
                  ) : kvkkApproved ? (
                    <Badge tone="success" dot>
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        {t('parentCommon.kvkkApprovedBadge')}
                      </span>
                    </Badge>
                  ) : (
                    <Badge tone="warning" dot>
                      <span className="inline-flex items-center gap-1">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        {t('parentCommon.kvkkPendingBadge')}
                      </span>
                    </Badge>
                  )}

                  {coachStatusLabel && (
                    <Badge tone="info">{coachStatusLabel}</Badge>
                  )}
                  {orgName && <Badge tone="neutral">{orgName}</Badge>}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => setLinkModalOpen(true)}
            >
              {t('parentCommon.linkChildCta')}
            </Button>
          </div>
        </div>
      </Card>

      <LinkChildModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        onSuccess={onChildLinked}
      />
    </>
  );
}
