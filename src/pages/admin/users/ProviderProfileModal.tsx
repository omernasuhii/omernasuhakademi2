// FILE: src/pages/admin/users/ProviderProfileModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { Button, CitySelect, Input, Modal, Switch, Textarea, UserSelectField, toast } from '@/components/ui';
import { AppError, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  DELIVERY_MODES,
  type DeliveryMode,
  PROVIDER_ROLES,
  type ProviderRole,
} from '@/lib/types/constants';
import type { ProviderProfileDoc } from '@/lib/types/domains/identity';
import {
  getDeliveryModeOptions,
  getProviderRoleOptions,
} from './users-ui-helpers';

export interface ProviderProfileModalProps {
  open: boolean;
  onClose: () => void;
  profile: ProviderProfileDoc | null;
  defaultUserId?: string;
  onSaved: () => Promise<void>;
}

export function ProviderProfileModal({
  open,
  onClose,
  profile,
  defaultUserId = '',
  onSaved,
}: ProviderProfileModalProps) {
  const { t } = useI18nStore();
  const [userId, setUserId] = useState(defaultUserId);
  const [providerRoles, setProviderRoles] = useState<ProviderRole[]>([
    PROVIDER_ROLES.COACH,
  ]);
  const [deliveryModes, setDeliveryModes] = useState<DeliveryMode[]>([
    DELIVERY_MODES.IN_PERSON,
    DELIVERY_MODES.ONLINE,
  ]);
  const [city, setCity] = useState('Aksaray');
  const [district, setDistrict] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [experienceYears, setExperienceYears] = useState('3');
  const [hourlyRate, setHourlyRate] = useState('');
  const [coachingFee, setCoachingFee] = useState('');
  const [maxCapacity, setMaxCapacity] = useState('25');
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [acceptingNew, setAcceptingNew] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (profile) {
      setUserId(profile.userId);
      setProviderRoles([...profile.providerRoles]);
      setDeliveryModes([...profile.deliveryModes]);
      setCity(profile.city);
      setDistrict(profile.district ?? '');
      setHeadline(profile.headline ?? '');
      setBio(profile.bio ?? '');
      setExperienceYears(String(profile.experienceYears));
      setHourlyRate(
        profile.displayHourlyRate !== null
          ? String(profile.displayHourlyRate)
          : ''
      );
      setCoachingFee(
        profile.displayMonthlyCoachingFee !== null
          ? String(profile.displayMonthlyCoachingFee)
          : ''
      );
      setMaxCapacity(String(profile.maxStudentCapacity));
      setIsDiscoverable(profile.isDiscoverable);
      setAcceptingNew(profile.acceptingNewStudents);
    } else {
      setUserId(defaultUserId);
      setProviderRoles([PROVIDER_ROLES.COACH]);
      setDeliveryModes([DELIVERY_MODES.IN_PERSON, DELIVERY_MODES.ONLINE]);
      setCity('Aksaray');
      setDistrict('');
      setHeadline('');
      setBio('');
      setExperienceYears('3');
      setHourlyRate('');
      setCoachingFee('');
      setMaxCapacity('25');
      setIsDiscoverable(true);
      setAcceptingNew(true);
    }
  }, [open, profile, defaultUserId]);

  const roleOptions = useMemo(() => getProviderRoleOptions(t), [t]);
  const deliveryOptions = useMemo(() => getDeliveryModeOptions(t), [t]);

  const toggleRole = (role: ProviderRole) => {
    setProviderRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const toggleMode = (mode: DeliveryMode) => {
    setDeliveryModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };

  const handleSave = async () => {
    if (!userId.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await usersAdminService.upsertProviderProfile(userId.trim(), {
        providerRoles:
          providerRoles.length > 0 ? providerRoles : [PROVIDER_ROLES.COACH],
        city,
        district: district || null,
        deliveryModes:
          deliveryModes.length > 0 ? deliveryModes : [DELIVERY_MODES.ONLINE],
        subjectIds: profile?.subjectIds ?? [],
        levelIds: profile?.levelIds ?? [],
        headline: headline || null,
        bio: bio || null,
        experienceYears: Number(experienceYears) || 0,
        displayHourlyRate: hourlyRate ? Number(hourlyRate) : null,
        displayMonthlyCoachingFee: coachingFee ? Number(coachingFee) : null,
        isDiscoverable,
        acceptingNewStudents: acceptingNew,
        maxStudentCapacity: Number(maxCapacity) || 0,
      });
      toast.success(t('adminUsers.providerProfileSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        profile
          ? t('adminUsers.editProviderModalTitle')
          : t('adminUsers.createProviderModalTitle')
      }
      size="lg"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <UserSelectField
          label={t('adminUsers.fieldProviderUidLabel')}
          disabled={Boolean(profile)}
          required
          value={userId}
          onChange={setUserId}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
              {t('adminUsers.fieldProviderRoleLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {roleOptions.map((opt) => {
                const val = opt.value as ProviderRole;
                const active = providerRoles.includes(val);
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => toggleRole(val)}
                    className={`px-3 py-1 rounded-[var(--radius-full)] border text-[length:var(--text-xs)] cursor-pointer ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
              {t('adminUsers.fieldDeliveryModesLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {deliveryOptions.map((opt) => {
                const active = deliveryModes.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleMode(opt.value)}
                    className={`px-3 py-1 rounded-[var(--radius-full)] border text-[length:var(--text-xs)] cursor-pointer ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <CitySelect
            label={t('adminUsers.fieldCityLabel')}
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <Input
            label={t('adminUsers.fieldDistrictLabel')}
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
          />
          <Input
            type="number"
            label={t('adminUsers.fieldExperienceYearsLabel')}
            value={experienceYears}
            onChange={(e) => setExperienceYears(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            type="number"
            label={t('adminUsers.fieldMaxCapacityLabel')}
            value={maxCapacity}
            onChange={(e) => setMaxCapacity(e.target.value)}
          />
          <Input
            type="number"
            label={t('adminUsers.fieldHourlyRateLabel')}
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
          />
          <Input
            type="number"
            label={t('adminUsers.fieldMonthlyCoachingFeeLabel')}
            value={coachingFee}
            onChange={(e) => setCoachingFee(e.target.value)}
          />
        </div>

        <Input
          label={t('adminUsers.fieldHeadlineLabel')}
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
        />
        <Textarea
          rows={2}
          label={t('adminUsers.fieldBioLabel')}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Switch
            label={t('adminUsers.fieldIsDiscoverableLabel')}
            checked={isDiscoverable}
            onChange={setIsDiscoverable}
          />
          <Switch
            label={t('adminUsers.fieldAcceptingStudentsLabel')}
            checked={acceptingNew}
            onChange={setAcceptingNew}
          />
        </div>
      </div>
    </Modal>
  );
}
