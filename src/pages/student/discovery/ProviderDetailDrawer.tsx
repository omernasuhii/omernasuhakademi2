// FILE: src/pages/student/discovery/ProviderDetailDrawer.tsx
import { useEffect, useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Drawer,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import {
  discoveryService,
  type DiscoverableProviderItem,
  type ProviderDetailBundle,
} from '@/lib/services/discovery.service';
import {
  callRequestProviderLink,
  callSendDiscoveryMessage,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  type ProviderRole,
} from '@/lib/types/constants';
import type { ConversationMessageDoc } from '@/lib/types/domains/engagement';
import { DiscoveryPreChatBox } from './DiscoveryPreChatBox';

export interface ProviderDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  item: DiscoverableProviderItem | null;
  studentUid: string;
  hasOtherActiveCoach: boolean;
  subjectNameMap: Map<string, string>;
  onLinkCreated: () => Promise<void>;
}

export function ProviderDetailDrawer({
  open,
  onClose,
  item,
  studentUid,
  hasOtherActiveCoach,
  subjectNameMap,
  onLinkCreated,
}: ProviderDetailDrawerProps) {
  const { t, formatCurrency } = useI18nStore();

  const [detail, setDetail] = useState<ProviderDetailBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedRole, setSelectedRole] = useState<ProviderRole>('coach');
  const [requestMessage, setRequestMessage] = useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);

  const [messages, setMessages] = useState<ConversationMessageDoc[]>([]);
  const [chatText, setChatText] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [maskingNoticeVisible, setMaskingNoticeVisible] = useState(false);

  useEffect(() => {
    if (!open || !item) {
      setDetail(null);
      setMessages([]);
      setMaskingNoticeVisible(false);
      return;
    }

    const defaultRole = item.profile.providerRoles.includes(PROVIDER_ROLES.COACH)
      ? PROVIDER_ROLES.COACH
      : (item.profile.providerRoles[0] ?? PROVIDER_ROLES.PRIVATE_TUTOR);
    setSelectedRole(defaultRole);
    setRequestMessage('');
    setChatText('');

    let active = true;
    setLoading(true);
    setError(null);

    void discoveryService
      .getProviderDetailBundle(item, studentUid)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, item, studentUid]);

  const activeConversationId = detail?.conversation?.id ?? null;

  useEffect(() => {
    if (!open || !activeConversationId) {
      setMessages([]);
      return;
    }
    const unsub = discoveryService.subscribeConversationMessages(
      activeConversationId,
      (items) => setMessages(items),
      () => {}
    );
    return () => unsub();
  }, [open, activeConversationId]);

  const handleSubmitRequest = async () => {
    if (!item) return;
    setIsSubmittingRequest(true);
    try {
      const res = await callRequestProviderLink({
        providerId: item.profile.userId,
        providerRole: selectedRole,
        contextType: CONTEXT_TYPES.INDEPENDENT,
        orgId: null,
        subjectIds: item.profile.subjectIds.slice(0, 6),
        requestMessage: requestMessage.trim(),
      });
      if (res.wasMasked) {
        setMaskingNoticeVisible(true);
        toast.warning(t('studentDiscovery.contactMaskedToast'));
      } else {
        toast.success(t('studentDiscovery.requestSentToast'));
      }
      await onLinkCreated();
      const refreshed = await discoveryService.getProviderDetailBundle(item, studentUid);
      setDetail(refreshed);
      setRequestMessage('');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('studentDiscovery.requestErrorToast')
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleSendChat = async () => {
    if (!activeConversationId || !chatText.trim()) return;
    setIsSendingChat(true);
    try {
      const res = await callSendDiscoveryMessage({
        conversationId: activeConversationId,
        messageText: chatText.trim(),
      });
      if (res.wasMasked) {
        setMaskingNoticeVisible(true);
        toast.warning(t('studentDiscovery.contactMaskedToast'));
      }
      setChatText('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSendingChat(false);
    }
  };

  const linkStatus = detail?.existingLink?.accessStatus ?? null;
  const hasExistingOpenLink =
    linkStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL ||
    linkStatus === LINK_ACCESS_STATUSES.ACTIVE ||
    linkStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD;

  const isCoachBlocked =
    selectedRole === PROVIDER_ROLES.COACH &&
    hasOtherActiveCoach &&
    linkStatus !== LINK_ACCESS_STATUSES.ACTIVE;

  const canSendRequest =
    Boolean(detail) &&
    !detail?.isAntiPoachingBlocked &&
    !hasExistingOpenLink &&
    !isCoachBlocked;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={detail?.displayName ?? item?.displayName ?? t('studentDiscovery.drawerTitle')}
      description={detail?.profile.headline ?? item?.profile.headline ?? undefined}
      widthClassName="max-w-xl"
    >
      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!detail}
        onRetry={() => {
          if (item) {
            void discoveryService
              .getProviderDetailBundle(item, studentUid)
              .then(setDetail)
              .catch(setError);
          }
        }}
      >
        {detail && (
          <div className="space-y-6">
            {detail.isAntiPoachingBlocked && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3.5 text-xs text-[var(--text-primary)] flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-[var(--status-danger)] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    {t('studentDiscovery.antiPoachingTitle')}
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">
                    {t('studentDiscovery.antiPoachingDetail', {
                      orgName: detail.blockingOrgName ?? '',
                    })}
                  </p>
                </div>
              </div>
            )}

            {isCoachBlocked && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-3.5 text-xs text-[var(--text-primary)] flex items-start gap-2.5">
                <Lock className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
                <span>{t('studentDiscovery.singleActiveCoachNotice')}</span>
              </div>
            )}

            <section className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {detail.profile.isVerified && (
                  <Badge tone="success">{t('studentDiscovery.verifiedBadge')}</Badge>
                )}
                {linkStatus && <Badge tone="accent">{linkStatus}</Badge>}
              </div>
              {detail.profile.bio && (
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {detail.profile.bio}
                </p>
              )}
              {detail.profile.subjectIds.length > 0 && (
                <p className="text-xs text-[var(--text-muted)]">
                  {t('studentDiscovery.focusSubjectsLabel')}:{' '}
                  {detail.profile.subjectIds
                    .map((id) => subjectNameMap.get(id) ?? id)
                    .join(', ')}
                </p>
              )}
            </section>

            {detail.services.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  {t('studentDiscovery.servicesSectionTitle')}
                </h3>
                <div className="space-y-2">
                  {detail.services.map((svc) => (
                    <div
                      key={svc.id}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {svc.title}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {svc.durationMinutes} dk ·{' '}
                          {svc.isOnlineAvailable
                            ? t('studentDiscovery.modeOnline')
                            : t('studentDiscovery.modeInPerson')}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)] shrink-0">
                        {formatCurrency(svc.basePrice)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {hasExistingOpenLink
                    ? t('studentDiscovery.preChatSectionTitle')
                    : t('studentDiscovery.sendRequestTitle')}
                </h3>
                <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  {t('studentDiscovery.contactMaskingHint')}
                </span>
              </div>

              {maskingNoticeVisible && (
                <div className="rounded-[var(--radius-sm)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  {t('studentDiscovery.contactMaskedToast')}
                </div>
              )}

              {!hasExistingOpenLink ? (
                <div className="space-y-3">
                  {detail.profile.providerRoles.length > 1 && (
                    <Select
                      label={t('studentDiscovery.selectRoleLabel')}
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value as ProviderRole)}
                      options={detail.profile.providerRoles.map((r) => ({
                        value: r,
                        label:
                          r === 'coach'
                            ? t('studentDiscovery.roleCoach')
                            : r === 'private_tutor'
                              ? t('studentDiscovery.rolePrivateTutor')
                              : r,
                      }))}
                    />
                  )}

                  <Textarea
                    label={t('studentDiscovery.requestMessageLabel')}
                    placeholder={t('studentDiscovery.requestMessagePlaceholder')}
                    rows={3}
                    value={requestMessage}
                    onChange={(e) => setRequestMessage(e.target.value)}
                    disabled={!canSendRequest}
                  />

                  <Button
                    variant="primary"
                    fullWidth
                    disabled={!canSendRequest}
                    isSubmitting={isSubmittingRequest}
                    onClick={() => void handleSubmitRequest()}
                  >
                    {selectedRole === PROVIDER_ROLES.COACH
                      ? t('studentDiscovery.selectThisCoachCta')
                      : t('studentDiscovery.sendTutorRequestCta')}
                  </Button>
                </div>
              ) : (
                <DiscoveryPreChatBox
                  messages={messages}
                  studentUid={studentUid}
                  activeConversationId={activeConversationId}
                  chatText={chatText}
                  onChatTextChange={setChatText}
                  isSendingChat={isSendingChat}
                  onSendChat={() => void handleSendChat()}
                />
              )}
            </section>
          </div>
        )}
      </DataStateBoundary>
    </Drawer>
  );
}
