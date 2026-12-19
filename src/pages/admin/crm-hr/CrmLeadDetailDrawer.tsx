// FILE: src/pages/admin/crm-hr/CrmLeadDetailDrawer.tsx
import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Save,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  Drawer,
  Input,
  Select,
  Textarea,
  toast,
  type BadgeTone,
} from '@/components/ui';
import { crmHrService } from '@/lib/services/crm-hr.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CrmLeadDoc } from '@/lib/types/domains/ai-crm-media';
import {
  CRM_STAGE_ORDER,
  normalizeCrmStage,
  type CrmStageKey,
} from '@/lib/utils/crm-pipeline';

export interface CrmLeadDetailDrawerProps {
  lead: CrmLeadDoc | null;
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onOpenConvertModal: (lead: CrmLeadDoc) => void;
  onNavigate?: (path: string) => void;
}

function stageTone(stage: CrmStageKey): BadgeTone {
  switch (stage) {
    case 'won':
      return 'success';
    case 'lost':
      return 'danger';
    case 'proposal_sent':
      return 'warning';
    case 'demo_scheduled':
    case 'contacted':
      return 'info';
    case 'new':
    default:
      return 'neutral';
  }
}

export function CrmLeadDetailDrawer({
  lead,
  open,
  onClose,
  onUpdated,
  onOpenConvertModal,
  onNavigate,
}: CrmLeadDetailDrawerProps) {
  const { t, formatDateTime } = useI18nStore();

  const [stageId, setStageId] = useState<CrmStageKey>('new');
  const [leadScore, setLeadScore] = useState('50');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!lead) return;
    setStageId(normalizeCrmStage(lead.stageId, lead.status));
    setLeadScore(String(lead.leadScore ?? 50));
    setLostReason(lead.lostReason ?? '');
    const custom = lead.customFields ?? {};
    setInternalNotes(
      typeof custom.internalNotes === 'string' ? custom.internalNotes : ''
    );
    if (lead.nextFollowUpAt && typeof lead.nextFollowUpAt.toDate === 'function') {
      setNextFollowUpDate(
        lead.nextFollowUpAt.toDate().toISOString().slice(0, 10)
      );
    } else {
      setNextFollowUpDate('');
    }
  }, [lead]);

  if (!lead) {
    return null;
  }

  const custom = lead.customFields ?? {};
  const convertedOrgId =
    lead.orgId ||
    (typeof custom.convertedOrgId === 'string' ? custom.convertedOrgId : null);
  const isAlreadyConverted = Boolean(convertedOrgId);
  const orgName =
    typeof custom.organizationName === 'string'
      ? custom.organizationName
      : lead.gradeOrOrgInfo ?? `${lead.firstName} ${lead.lastName ?? ''}`.trim();
  const orgType =
    typeof custom.orgType === 'string' ? custom.orgType : lead.leadType;
  const applicantNotes =
    typeof custom.notes === 'string' ? custom.notes : null;
  const referenceCode =
    typeof custom.referenceCode === 'string' ? custom.referenceCode : null;

  const stageOptions = CRM_STAGE_ORDER.map((s) => ({
    value: s,
    label: t(`adminCrm.stage.${s}`),
  }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await crmHrService.updateCrmLeadDetails(lead.id, {
        stageId,
        leadScore: Number(leadScore) || 0,
        nextFollowUpIso: nextFollowUpDate || null,
        internalNotes,
        lostReason: stageId === 'lost' ? lostReason : null,
      });
      toast.success(t('adminCrm.leadUpdatedToast'));
      onUpdated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await crmHrService.softDeleteCrmLead(lead.id);
      toast.success(t('adminCrm.leadDeletedToast'));
      setDeleteConfirmOpen(false);
      onUpdated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={orgName}
        description={
          referenceCode
            ? `${t('adminCrm.refCodePrefix')}: ${referenceCode}`
            : lead.id
        }
        widthClassName="max-w-xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Trash2 className="h-4 w-4" />}
              onClick={() => setDeleteConfirmOpen(true)}
              disabled={saving || deleting}
            >
              {t('common.delete')}
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {!isAlreadyConverted && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Building2 className="h-4 w-4" />}
                  onClick={() => onOpenConvertModal(lead)}
                  disabled={saving}
                >
                  {t('adminCrm.convertOrgCta')}
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Save className="h-4 w-4" />}
                loading={saving}
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {t('common.save')}
              </Button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={stageTone(normalizeCrmStage(lead.stageId, lead.status))}>
              {t(`adminCrm.stage.${normalizeCrmStage(lead.stageId, lead.status)}`)}
            </Badge>
            <Badge tone="neutral">{orgType}</Badge>
            <Badge tone="info">{lead.sourceChannel}</Badge>
          </div>

          {isAlreadyConverted && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--status-success)] font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {t('adminCrm.alreadyConvertedNote', {
                    orgId: convertedOrgId ?? '-',
                  })}
                </span>
              </div>
              {onNavigate && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                  onClick={() => onNavigate('/genel-merkez/kurumlar')}
                >
                  {t('adminCrm.goToOrgsCta')}
                </Button>
              )}
            </div>
          )}

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[length:var(--text-sm)]">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <Mail className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <span className="truncate">{lead.email ?? '-'}</span>
            </div>
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <Phone className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <span className="tabular-nums">{lead.phone ?? '-'}</span>
            </div>
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <MapPin className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <span>
                {lead.city ?? '-'}
                {typeof custom.district === 'string' && custom.district
                  ? ` / ${custom.district}`
                  : ''}
              </span>
            </div>
            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminCrm.createdLabel')}: {formatDateTime(lead.createdAt)}
            </div>
          </div>

          {applicantNotes && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3.5">
              <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] mb-1">
                {t('adminCrm.applicantNotesLabel')}
              </p>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap">
                {applicantNotes}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              id="crm-drawer-stage"
              label={t('adminCrm.stageLabel')}
              options={stageOptions}
              value={stageId}
              onChange={(e) => setStageId(e.target.value as CrmStageKey)}
              disabled={saving}
            />

            <Input
              id="crm-drawer-score"
              type="number"
              min={0}
              max={100}
              label={t('adminCrm.leadScoreLabel')}
              value={leadScore}
              onChange={(e) => setLeadScore(e.target.value)}
              disabled={saving}
            />

            <Input
              id="crm-drawer-followup"
              type="date"
              label={t('adminCrm.nextFollowUpLabel')}
              value={nextFollowUpDate}
              onChange={(e) => setNextFollowUpDate(e.target.value)}
              disabled={saving}
            />
          </div>

          {stageId === 'lost' && (
            <Input
              id="crm-drawer-lost-reason"
              label={t('adminCrm.lostReasonLabel')}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              disabled={saving}
            />
          )}

          <Textarea
            id="crm-drawer-internal-notes"
            label={t('adminCrm.internalNotesLabel')}
            rows={4}
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            disabled={saving}
          />
        </div>
      </Drawer>

      <ConfirmModal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void handleDelete()}
        title={t('adminCrm.deleteConfirmTitle')}
        description={t('adminCrm.deleteConfirmDesc')}
        confirmLabel={t('common.delete')}
        tone="danger"
        isSubmitting={deleting}
      />
    </>
  );
}
