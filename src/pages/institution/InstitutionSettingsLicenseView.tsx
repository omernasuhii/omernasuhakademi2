// FILE: src/pages/institution/InstitutionSettingsLicenseView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Save,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  InstitutionContextGuard,
  useInstitutionContext,
} from '@/components/institution/InstitutionContextGuard';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  FormField,
  Switch,
} from '@/components/ui';
import { institutionService } from '@/lib/services/institution.service';
import {
  BRANDING_LOGO_ALLOWED_MIMES,
  BRANDING_LOGO_MAX_BYTES,
  uploadMediaAsset,
} from '@/lib/services/media-upload.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import {
  formatOrgModuleLabel,
  formatPlanCodeLabel,
} from '@/lib/utils/display-labels';
import { OrgExternalCoachingCodeCard } from './components/OrgExternalCoachingCodeCard';

export interface InstitutionSettingsLicenseViewProps {
  defaultFocus?: 'profile' | 'license';
}

const InstitutionSettingsLicenseInner: React.FC<
  InstitutionSettingsLicenseViewProps
> = ({ defaultFocus = 'profile' }) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const {
    orgId,
    organization,
    activeStudentSeatsUsed,
    refreshOrganization,
  } = useInstitutionContext();

  const [city, setCity] = useState<string>(organization.city || '');
  const [district, setDistrict] = useState<string>(
    organization.district || ''
  );
  const [phone, setPhone] = useState<string>(
    organization.contact?.phone || ''
  );
  const [email, setEmail] = useState<string>(
    organization.contact?.email || ''
  );
  const [address, setAddress] = useState<string>(
    organization.contact?.address || ''
  );
  const [logoUrl, setLogoUrl] = useState<string>(
    organization.branding?.logoUrl || ''
  );
  const [primaryColor, setPrimaryColor] = useState<string>(
    organization.branding?.primaryColor || '#2563EB'
  );
  const [accentColor, setAccentColor] = useState<string>(
    organization.branding?.accentColor || '#10B981'
  );
  const [isDiscoverable, setIsDiscoverable] = useState<boolean>(
    Boolean(organization.isDiscoverable)
  );
  const [antiPoachingEnabled, setAntiPoachingEnabled] = useState<boolean>(
    Boolean(organization.antiPoachingEnabled)
  );

  const [subscriptions, setSubscriptions] = useState<SubscriptionDoc[]>([]);
  const [isUploadingLogo, setIsUploadingLogo] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const loadSubscriptions = useCallback(async () => {
    const bundle =
      await institutionService.getOrgLicenseAndAiPredictionsBundle(orgId);
    setSubscriptions(bundle.subscriptions);
  }, [orgId]);

  useEffect(() => {
    void loadSubscriptions();
  }, [loadSubscriptions]);

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingLogo(true);
    try {
      const uploaded = await uploadMediaAsset({
        file,
        folder: 'general',
        storagePrefix: `organizations/${orgId}/branding`,
        allowedMimeTypes: BRANDING_LOGO_ALLOWED_MIMES,
        maxSizeBytes: BRANDING_LOGO_MAX_BYTES,
        orgId,
      });
      setLogoUrl(uploaded.publicUrl);
      toast.success('Kurum logosu Storage alanına yüklendi.');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Logo yüklenirken bir hata oluştu.'
      );
    } finally {
      setIsUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.uid || isSaving) return;

    setIsSaving(true);
    try {
      await institutionService.updateInstitutionSafeProfile(
        orgId,
        {
          city: city.trim(),
          district: district.trim() || null,
          contact: {
            phone: phone.trim() || undefined,
            email: email.trim() || undefined,
            address: address.trim() || undefined,
          },
          branding: {
            logoUrl: logoUrl.trim() || null,
            primaryColor: primaryColor.trim() || undefined,
            accentColor: accentColor.trim() || undefined,
          },
          isDiscoverable,
          antiPoachingEnabled,
        },
        firebaseUser.uid
      );
      toast.success(
        'Kurum profil, marka ve Anti-Poaching ayarları başarıyla kaydedildi.'
      );
      await refreshOrganization();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Kurum profili güncellenirken hata oluştu.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const maxStudents = organization.license?.maxStudents || 100;
  const remainingSeats = Math.max(0, maxStudents - activeStudentSeatsUsed);
  const activeOrgSub = subscriptions.find((s) => s.status === 'active') ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">
          {defaultFocus === 'license'
            ? t('institution.license.title')
            : t('institution.settings.title')}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Kurumsal kimlik ve Anti-Poaching (öğrenci/eğitmen koruma) kilidi kurumsal yönetici tarafından yönetilir; lisans koltuk kotası ve modül yetkileri Genel Merkez (Süper Admin) tarafından salt okunur olarak kilitlenmiştir.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Sol Sütun: Salt Okunur Lisans, Koltuk & Açık Modüller */}
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[var(--accent-primary)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Kurumsal Lisans & Koltuk Paketi (Salt Okunur)
              </h2>
            </div>
            <Badge tone="neutral">
              <Lock className="mr-1 inline h-3 w-3" />
              Genel Merkez Kilitli
            </Badge>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div>
                <div className="text-xs text-[var(--text-muted)]">
                  Lisans Paketi (Plan)
                </div>
                <div className="mt-1 text-base font-bold text-[var(--text-primary)]">
                  {formatPlanCodeLabel(organization.license?.planId || 'enterprise')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-muted)]">
                  Öğrenci Koltuk Kotası
                </div>
                <div className="mt-1 text-base font-bold text-[var(--text-primary)]">
                  {activeStudentSeatsUsed} / {maxStudents} ({remainingSeats} boş)
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
                  Kurum Sponsorlu AI Soru & Analiz Havuzu (1. Öncelik)
                </span>
                <Badge tone="info">
                  {activeOrgSub
                    ? formatPlanCodeLabel(activeOrgSub.planCode)
                    : 'Kurumsal AI Havuzu'}
                </Badge>
              </div>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Kurum öğrencilerinin ON Asistan ve fotoğraflı soru çözücü
                kullanımları, öğrencinin bireysel ücretsiz kotasından önce kurum
                sponsorlu AI havuzundan karşılanır.
              </p>
              {activeOrgSub && (
                <div className="mt-2 flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                  <span>Kullanılan: {activeOrgSub.aiQuestionUsed}</span>
                  <span>Toplam Havuz: {activeOrgSub.aiQuestionQuota}</span>
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                Aktif Kurum Modülleri
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(organization.enabledModules ?? {}).map(
                  ([modKey, isEnabled]) => (
                    <div
                      key={modKey}
                      className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatOrgModuleLabel(modKey)}
                      </span>
                      <Badge tone={isEnabled ? 'success' : 'neutral'}>
                        {isEnabled ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Açık
                          </span>
                        ) : (
                          'Kapalı'
                        )}
                      </Badge>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Sağ Sütun: Düzenlenebilir Kurum Profil & Anti-Poaching Formu */}
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 flex items-center gap-2">
            <Shield className="h-5 w-5 text-[var(--accent-primary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Kurumsal Kimlik, Keşif & Anti-Poaching Ayarları
            </h2>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <Switch
                checked={antiPoachingEnabled}
                onChange={setAntiPoachingEnabled}
                label="Anti-Poaching (Öğrenci & Eğitmen Koruma Kilidi)"
                description="Aktif olduğunda kurum öğrencileriniz, kurum kadrosundaki koç ve öğretmenlerinize bağımsız/bireysel kanaldan koçluk talebi gönderemez."
              />
              <div className="border-t border-[var(--border-subtle)] pt-2.5">
                <Switch
                  checked={isDiscoverable}
                  onChange={setIsDiscoverable}
                  label="Yerel Keşif & Kurum Rehberinde Görünürlük"
                  description="Kurumunuzun il/ilçe keşif listesinde öğrenci ve velilere gösterilmesini sağlar."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Kurum Logo URL / Storage Yükleme">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="https://..."
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
                    <Upload className="h-3.5 w-3.5" />
                    {isUploadingLogo ? '...' : 'Yükle'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleLogoFileChange(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </FormField>

              <div className="grid grid-cols-2 gap-2">
                <FormField label="Ana Renk">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-9 w-full cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
                  />
                </FormField>
                <FormField label="Vurgu Rengi">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="h-9 w-full cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
                  />
                </FormField>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <CitySelect
                label="İl"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <FormField label="İlçe">
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
                />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Kurumsal Telefon">
                <input
                  type="text"
                  placeholder="+90 216 ..."
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
                />
              </FormField>
              <FormField label="Kurumsal E-Posta">
                <input
                  type="email"
                  placeholder="iletisim@kurum.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
                />
              </FormField>
            </div>

            <FormField label="Açık Adres">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </FormField>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="primary"
                loading={isSaving}
                disabled={isSaving || isUploadingLogo}
                leftIcon={<Save className="h-4 w-4" />}
              >
                {t('institution.settings.saveBtn')}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Dış Kurumsal Koçluk Kodu (KKOC-...) & Kapalı Bahçe Ayarları */}
      <OrgExternalCoachingCodeCard
        orgId={orgId}
        organization={organization}
        onUpdated={refreshOrganization}
      />
    </div>
  );
};

export const InstitutionSettingsLicenseView: React.FC<
  InstitutionSettingsLicenseViewProps
> = (props) => {
  return (
    <InstitutionContextGuard>
      <InstitutionSettingsLicenseInner {...props} />
    </InstitutionContextGuard>
  );
};

export default InstitutionSettingsLicenseView;
