// FILE: src/pages/admin/crm-hr/ConvertLeadOrgModal.tsx
import { useEffect, useState } from 'react';
import { Building2, ExternalLink } from 'lucide-react';
import {
  Button,
  CitySelect,
  Input,
  Modal,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  callConvertLeadToOrganization,
  type ConvertLeadToOrganizationResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CrmLeadDoc } from '@/lib/types/domains/ai-crm-media';

type ConvertOrgType = 'institution' | 'library' | 'bookstore' | 'publisher';

export interface ConvertLeadOrgModalProps {
  lead: CrmLeadDoc | null;
  open: boolean;
  onClose: () => void;
  onConverted: (result: ConvertLeadToOrganizationResult) => void;
  onNavigate?: (path: string) => void;
}

function resolveInitialOrgType(raw: unknown): ConvertOrgType {
  if (raw === 'library') return 'library';
  if (raw === 'store' || raw === 'bookstore') return 'bookstore';
  if (raw === 'publisher') return 'publisher';
  return 'institution';
}

export function ConvertLeadOrgModal({
  lead,
  open,
  onClose,
  onConverted,
  onNavigate,
}: ConvertLeadOrgModalProps) {
  const { t } = useI18nStore();

  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<ConvertOrgType>('institution');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [trialDays, setTrialDays] = useState('14');
  const [maxStudents, setMaxStudents] = useState('100');

  const [modCoaching, setModCoaching] = useState(true);
  const [modCourses, setModCourses] = useState(true);
  const [modLibrary, setModLibrary] = useState(false);
  const [modStore, setModStore] = useState(false);
  const [modTurnstile, setModTurnstile] = useState(true);
  const [modAi, setModAi] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] =
    useState<ConvertLeadToOrganizationResult | null>(null);

  useEffect(() => {
    if (!lead || !open) return;
    const custom = lead.customFields ?? {};
    const initialType = resolveInitialOrgType(custom.orgType);
    setOrgName(
      typeof custom.organizationName === 'string'
        ? custom.organizationName
        : lead.gradeOrOrgInfo ?? ''
    );
    setOrgType(initialType);
    setCity(lead.city ?? '');
    setDistrict(typeof custom.district === 'string' ? custom.district : '');
    setOwnerEmail(lead.email ?? '');
    const cap =
      typeof custom.estimatedStudentOrCapacity === 'number' &&
      custom.estimatedStudentOrCapacity > 0
        ? String(custom.estimatedStudentOrCapacity)
        : '100';
    setMaxStudents(cap);
    setTrialDays('14');
    setModCoaching(initialType === 'institution');
    setModCourses(initialType === 'institution');
    setModLibrary(initialType === 'library');
    setModStore(initialType === 'bookstore' || initialType === 'publisher');
    setModTurnstile(initialType === 'institution' || initialType === 'library');
    setModAi(initialType === 'institution');
    setResult(null);
  }, [lead, open]);

  if (!lead) return null;

  const orgTypeOptions = [
    { value: 'institution', label: t('publicIntake.orgTypeInstitution') },
    { value: 'library', label: t('publicIntake.orgTypeLibrary') },
    { value: 'bookstore', label: t('publicIntake.orgTypeStore') },
    { value: 'publisher', label: t('publicIntake.orgTypePublisher') },
  ];

  const handleConfirm = async () => {
    if (!ownerEmail.trim().includes('@')) {
      toast.error(t('publicIntake.errorEmailInvalid'));
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await callConvertLeadToOrganization({
        leadId: lead.id,
        orgName: orgName.trim() || null,
        orgType,
        city: city.trim() || null,
        district: district.trim() || null,
        ownerEmail: ownerEmail.trim().toLowerCase(),
        ownerFullName: `${lead.firstName} ${lead.lastName ?? ''}`.trim(),
        trialDays: Math.max(3, Math.min(90, Number(trialDays) || 14)),
        maxStudents: Math.max(5, Math.min(10000, Number(maxStudents) || 100)),
        enabledModules: {
          coaching: modCoaching,
          courses: modCourses,
          library: modLibrary,
          store: modStore,
          turnstile: modTurnstile,
          aiAssistant: modAi,
        },
      });
      setResult(res);
      toast.success(t('adminCrm.convertSuccessToast'));
      onConverted(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('adminCrm.convertModalTitle')}
      description={t('adminCrm.convertModalDesc')}
      footer={
        result ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onNavigate && (
              <Button
                type="button"
                variant="primary"
                rightIcon={<ExternalLink className="h-4 w-4" />}
                onClick={() => {
                  onClose();
                  onNavigate('/genel-merkez/kurumlar');
                }}
              >
                {t('adminCrm.goToOrgsCta')}
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={isSubmitting}
              disabled={isSubmitting}
              leftIcon={<Building2 className="h-4 w-4" />}
              onClick={() => void handleConfirm()}
            >
              {t('adminCrm.confirmConvertCta')}
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] p-4 flex flex-col gap-2 text-[length:var(--text-sm)]">
          <p className="font-semibold text-[var(--text-primary)]">
            {t('adminCrm.convertSuccessBanner', { slug: result.slug })}
          </p>
          <p className="text-[var(--text-secondary)]">
            {t('adminCrm.convertResultMeta', {
              orgId: result.orgId,
              membership: result.membershipCreated
                ? t('adminCrm.membershipCreatedYes')
                : t('adminCrm.membershipCreatedPending'),
            })}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="conv-org-name"
              label={t('publicIntake.orgNameLabel')}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              disabled={isSubmitting}
            />
            <Select
              id="conv-org-type"
              label={t('publicIntake.orgTypeLabel')}
              options={orgTypeOptions}
              value={orgType}
              onChange={(e) => setOrgType(e.target.value as ConvertOrgType)}
              disabled={isSubmitting}
            />
            <Input
              id="conv-owner-email"
              type="email"
              label={t('adminCrm.ownerEmailLabel')}
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
              disabled={isSubmitting}
              required
            />
            <CitySelect
              id="conv-city"
              label={t('publicIntake.cityLabel')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={isSubmitting}
            />
            <Input
              id="conv-trial-days"
              type="number"
              min={3}
              max={90}
              label={t('adminCrm.trialDaysLabel')}
              value={trialDays}
              onChange={(e) => setTrialDays(e.target.value)}
              disabled={isSubmitting}
            />
            <Input
              id="conv-max-students"
              type="number"
              min={5}
              max={10000}
              label={t('adminCrm.maxStudentsLabel')}
              value={maxStudents}
              onChange={(e) => setMaxStudents(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-4 flex flex-col gap-3">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('adminCrm.modulesTitle')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Switch
                checked={modCoaching}
                onChange={setModCoaching}
                label={t('adminCrm.modCoaching')}
                disabled={isSubmitting}
              />
              <Switch
                checked={modCourses}
                onChange={setModCourses}
                label={t('adminCrm.modCourses')}
                disabled={isSubmitting}
              />
              <Switch
                checked={modLibrary}
                onChange={setModLibrary}
                label={t('adminCrm.modLibrary')}
                disabled={isSubmitting}
              />
              <Switch
                checked={modStore}
                onChange={setModStore}
                label={t('adminCrm.modStore')}
                disabled={isSubmitting}
              />
              <Switch
                checked={modTurnstile}
                onChange={setModTurnstile}
                label={t('adminCrm.modTurnstile')}
                disabled={isSubmitting}
              />
              <Switch
                checked={modAi}
                onChange={setModAi}
                label={t('adminCrm.modAi')}
                disabled={isSubmitting}
              />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
