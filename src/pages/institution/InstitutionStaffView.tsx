// FILE: src/pages/institution/InstitutionStaffView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
} from 'lucide-react';
import {
  InstitutionContextGuard,
  useInstitutionContext,
} from '@/components/institution/InstitutionContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  Modal,
  SkeletonLoader,
  Tabs,
  type ColumnDef,
} from '@/components/ui';
import {
  callAssignOrgCoachToStudent,
  callManageOrgStaffMembership,
  callRemoveOrgMemberSafe,
  type InstitutionStaffRoleOption,
} from '@/lib/services/functions-client.service';
import { institutionService } from '@/lib/services/institution.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type {
  MembershipDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type { OrganizationBranchDoc } from '@/lib/types/domains/institution-publisher';
import {
  formatBillingTypeLabel,
  formatRoleLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';

const STAFF_ROLE_LABELS: Record<InstitutionStaffRoleOption, string> = {
  coach: 'Eğitim Koçu',
  private_tutor: 'Özel Ders / Etüt Öğretmeni',
  counselor: 'Rehberlik / PDR Uzmanı',
  receptionist: 'Danışma / Turnike Görevlisi',
  institution_admin: 'Kurum Yöneticisi',
};

const InstitutionStaffInner: React.FC = () => {
  const { t } = useI18nStore();
  const { orgId, organization } = useInstitutionContext();

  const [activeTab, setActiveTab] = useState<string>('staff');
  const [staffMembers, setStaffMembers] = useState<MembershipDoc[]>([]);
  const [studentMembers, setStudentMembers] = useState<MembershipDoc[]>([]);
  const [coachLinks, setCoachLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [branches, setBranches] = useState<OrganizationBranchDoc[]>([]);
  const [providerProfilesMap, setProviderProfilesMap] = useState<
    Record<string, ProviderProfileDoc>
  >({});

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Personel Ekle/Düzenle Modalı
  const [isStaffModalOpen, setIsStaffModalOpen] = useState<boolean>(false);
  const [staffIdentifier, setStaffIdentifier] = useState<string>('');
  const [staffRoleId, setStaffRoleId] =
    useState<InstitutionStaffRoleOption>('coach');
  const [staffSecondaryRoles, setStaffSecondaryRoles] = useState<
    InstitutionStaffRoleOption[]
  >([]);
  const [staffBranchId, setStaffBranchId] = useState<string>('');
  const [staffStatus, setStaffStatus] = useState<'active' | 'suspended'>(
    'active'
  );
  const [isSavingStaff, setIsSavingStaff] = useState<boolean>(false);

  // Hızlı Koç Eşleştirme Modalı
  const [isAssignModalOpen, setIsAssignModalOpen] = useState<boolean>(false);
  const [assignStudentId, setAssignStudentId] = useState<string>('');
  const [assignCoachId, setAssignCoachId] = useState<string>('');
  const [isAssigning, setIsAssigning] = useState<boolean>(false);

  // Kadrodan Çıkarma Onay Modalı
  const [removeTargetStaff, setRemoveTargetStaff] =
    useState<MembershipDoc | null>(null);
  const [removeReason, setRemoveReason] = useState<string>('');
  const [isRemoving, setIsRemoving] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [staffPage, studentsPage, linksPage, branchList] =
        await Promise.all([
          institutionService.listOrgMembersPaginated(orgId, {
            roleFilter: 'staff',
            limit: 100,
          }),
          institutionService.listOrgMembersPaginated(orgId, {
            roleFilter: 'students',
            limit: 100,
          }),
          institutionService.listOrgCoachLinksPaginated(orgId, {
            limit: 100,
          }),
          institutionService.listOrgBranches(orgId),
        ]);

      setStaffMembers(staffPage.items);
      setStudentMembers(studentsPage.items);
      setCoachLinks(linksPage.items);
      setBranches(branchList);

      const staffUids = staffPage.items.map((m) => m.userId);
      const profiles =
        await institutionService.getProviderProfilesMap(staffUids);
      setProviderProfilesMap(profiles);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Kurum kadro ve eşleşme verileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentCountByCoachMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const link of coachLinks) {
      if (link.accessStatus === 'active') {
        counts.set(link.providerId, (counts.get(link.providerId) ?? 0) + 1);
      }
    }
    return counts;
  }, [coachLinks]);

  const branchNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, b.name);
    }
    return map;
  }, [branches]);

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffMembers) {
      map.set(s.userId, s.userSnapshot?.fullName || 'Kurum Personeli');
    }
    return map;
  }, [staffMembers]);

  const toggleSecondaryRole = (role: InstitutionStaffRoleOption) => {
    if (role === staffRoleId) return;
    setStaffSecondaryRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffIdentifier.trim() || isSavingStaff) return;

    setIsSavingStaff(true);
    try {
      const res = await callManageOrgStaffMembership({
        orgId,
        targetEmailOrUid: staffIdentifier.trim(),
        roleId: staffRoleId,
        secondaryRoleIds: staffSecondaryRoles.filter((r) => r !== staffRoleId),
        branchId: staffBranchId || null,
        status: staffStatus,
      });
      toast.success(
        `${res.staffName} kurumsal kadro kaydı güncellendi (${
          res.affiliatedSynced
            ? 'Kurum içi koruma bağı senkronize edildi'
            : 'Kadro rolü güncellendi'
        }).`
      );
      setIsStaffModalOpen(false);
      setStaffIdentifier('');
      setStaffSecondaryRoles([]);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Personel kadro işlemi gerçekleştirilemedi.'
      );
    } finally {
      setIsSavingStaff(false);
    }
  };

  const handleQuickAssignCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignStudentId || !assignCoachId || isAssigning) return;

    setIsAssigning(true);
    try {
      const res = await callAssignOrgCoachToStudent({
        orgId,
        studentId: assignStudentId,
        coachId: assignCoachId,
      });
      toast.success(
        `${res.studentName} → ${res.coachName} kurumsal koç eşleşmesi tamamlandı.`
      );
      setIsAssignModalOpen(false);
      setAssignStudentId('');
      setAssignCoachId('');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Kurumsal koç eşleşmesi kaydedilemedi.'
      );
    } finally {
      setIsAssigning(false);
    }
  };

  const handleRemoveStaff = async () => {
    if (!removeTargetStaff || isRemoving) return;
    setIsRemoving(true);
    try {
      const res = await callRemoveOrgMemberSafe({
        orgId,
        targetUserId: removeTargetStaff.userId,
        reason:
          removeReason.trim() ||
          'Eğitimci/personel kurum kadrosundan çıkarıldı.',
      });
      toast.success(
        `Personel kadrodan çıkarıldı, kurum bağı temizlendi ve ${res.closedLinksCount} öğrenci eşleşmesi kapatıldı.`
      );
      setRemoveTargetStaff(null);
      setRemoveReason('');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Personel kadrodan çıkarılamadı.'
      );
    } finally {
      setIsRemoving(false);
    }
  };

  const staffColumns: ColumnDef<MembershipDoc>[] = [
    {
      key: 'staff',
      label: 'Eğitimci / Personel',
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.userSnapshot?.fullName || 'Kurum Personeli'}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.userSnapshot?.email || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'roles',
      label: 'Ana Rol & İkincil Roller',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="info">{formatRoleLabel(row.roleId)}</Badge>
          {row.secondaryRoleIds?.map((sec) => (
            <Badge key={sec} tone="neutral">
              +{formatRoleLabel(sec)}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'branch',
      label: 'Şube & Atanmış Öğrenci',
      render: (row) => {
        const assignedCount = studentCountByCoachMap.get(row.userId) ?? 0;
        return (
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">
              {row.branchId
                ? branchNameMap.get(row.branchId) || row.branchId
                : 'Merkez / Tüm Şubeler'}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Aktif kurumsal öğrenci: <strong>{assignedCount}</strong>
            </div>
          </div>
        );
      },
    },
    {
      key: 'antiPoaching',
      label: 'Kurum İçi Koruma',
      render: (row) => {
        const profile = providerProfilesMap[row.userId];
        const isAffiliated = Boolean(
          profile?.affiliatedOrgIds?.includes(orgId)
        );
        if (isAffiliated && organization.antiPoachingEnabled) {
          return (
            <Badge tone="success">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" />
                Kuruma Bağlı (Korumalı)
              </span>
            </Badge>
          );
        }
        return (
          <Badge tone="neutral">
            <span className="inline-flex items-center gap-1">
              <ShieldOff className="h-3.5 w-3.5" />
              {isAffiliated ? 'Bağlı (Kilit Kapalı)' : 'Bireysel Profil Yok'}
            </span>
          </Badge>
        );
      },
    },
    {
      key: 'status',
      label: 'Durum',
      render: (row) => (
        <Badge tone={row.status === 'active' ? 'success' : 'warning'}>
          {row.status === 'active' ? 'Aktif Kadro' : 'Askıda'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: 'İşlemler',
      render: (row) => (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setStaffIdentifier(row.userSnapshot?.email || row.userId);
              setStaffRoleId(
                (row.roleId as InstitutionStaffRoleOption) || 'coach'
              );
              setStaffSecondaryRoles(
                (row.secondaryRoleIds ?? []) as InstitutionStaffRoleOption[]
              );
              setStaffBranchId(row.branchId ?? '');
              setStaffStatus(
                row.status === 'suspended' ? 'suspended' : 'active'
              );
              setIsStaffModalOpen(true);
            }}
            leftIcon={<UserCog className="h-3.5 w-3.5" />}
          >
            Düzenle
          </Button>
          {organization.ownerUserId !== row.userId && (
            <Button
              variant="danger"
              size="sm"
              onClick={() => setRemoveTargetStaff(row)}
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
            >
              Çıkar
            </Button>
          )}
        </div>
      ),
    },
  ];

  const linkColumns: ColumnDef<StudentProviderLinkDoc>[] = [
    {
      key: 'student',
      label: 'Kurum Öğrencisi',
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.studentSnapshot?.fullName || 'Kurum Öğrencisi'}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            Kademe: {row.studentSnapshot?.gradeId || 'Belirtilmedi'}
          </div>
        </div>
      ),
    },
    {
      key: 'coach',
      label: 'Atanan Kurumsal Eğitimci',
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {staffNameMap.get(row.providerId) || 'Kurumsal Eğitimci'}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            Rol: {formatRoleLabel(row.providerRole)} •{' '}
            {formatBillingTypeLabel(row.contextType)}
          </div>
        </div>
      ),
    },
    {
      key: 'billing',
      label: 'Faturalama Modeli',
      render: (row) => (
        <Badge tone="info">
          {(row.billingModel as string) === 'org_quota' ||
          row.billingModel === 'org_seat_license'
            ? 'Kurum Kotası (0 TL Cüzdan Kesintisi)'
            : formatBillingTypeLabel(row.billingModel)}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: 'Eşleşme Durumu',
      render: (row) => (
        <Badge tone={row.accessStatus === 'active' ? 'success' : 'neutral'}>
          {row.accessStatus === 'active'
            ? 'Aktif Eşleşme'
            : formatStatusLabel(row.accessStatus)}
        </Badge>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonLoader variant="card" count={2} />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <ErrorState
        error={errorMsg}
        title="Kadro & Koç Eşleşme Verileri Yüklenemedi"
        onRetry={() => void loadData()}
      />
    );
  }

  const activeCoaches = staffMembers.filter((s) => {
    const r = String(s.roleId);
    return (
      s.status === 'active' &&
      (r === 'coach' ||
        r === 'counselor' ||
        s.secondaryRoleIds?.some((sec) => String(sec) === 'coach'))
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t('institution.staff.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Kurum içi koç, özel ders öğretmeni, rehberlik uzmanı ve danışma
            kadrosu yönetimi; otomatik kurum içi koruma (Anti-Poaching)
            senkronizasyonu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsAssignModalOpen(true)}
            leftIcon={<UserCheck className="h-4 w-4" />}
          >
            Öğrenciye Koç Ata
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setStaffIdentifier('');
              setStaffRoleId('coach');
              setStaffSecondaryRoles([]);
              setStaffBranchId('');
              setStaffStatus('active');
              setIsStaffModalOpen(true);
            }}
            leftIcon={<UserPlus className="h-4 w-4" />}
          >
            {t('institution.staff.addBtn')}
          </Button>
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'staff',
            label: `Eğitimci & Personel Kadrosu (${staffMembers.length})`,
          },
          {
            key: 'assignments',
            label: `Kurumsal Koç Eşleşmeleri (${coachLinks.length})`,
          },
        ]}
      />

      {activeTab === 'staff' ? (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          {staffMembers.length === 0 ? (
            <EmptyState
              title="Kurum Kadrosunda Personel Bulunamadı"
              description="Koç, özel ders öğretmeni, rehberlik uzmanı veya danışma görevlisini e-posta adresiyle kurum kadrosuna ekleyebilirsiniz."
              actionLabel="İlk Eğitimciyi Ekle"
              onAction={() => setIsStaffModalOpen(true)}
            />
          ) : (
            <DataTable
              columns={staffColumns}
              data={staffMembers}
              getRowKey={(row) => row.id}
            />
          )}
        </Card>
      ) : (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          {coachLinks.length === 0 ? (
            <EmptyState
              title="Kurumsal Koç Eşleşmesi Bulunmuyor"
              description="Kurum öğrencilerini kurum kadrosundaki eğitim koçlarına atayarak ortak haftalık program ve deneme takibini başlatabilirsiniz."
              actionLabel="Öğrenciye Koç Ata"
              onAction={() => setIsAssignModalOpen(true)}
            />
          ) : (
            <DataTable
              columns={linkColumns}
              data={coachLinks}
              getRowKey={(row) => row.id}
            />
          )}
        </Card>
      )}

      {/* 1. Kadroya Personel Ekle / Düzenle Modalı */}
      <Modal
        open={isStaffModalOpen}
        onClose={() => setIsStaffModalOpen(false)}
        title="Kadroya Eğitimci / Personel Ekle veya Güncelle"
      >
        <form onSubmit={handleSaveStaff} className="space-y-4">
          <FormField
            label="Personel E-Posta Adresi"
            required
            hint="Eğitimciye Koç veya Özel Ders Öğretmeni rolü verildiğinde kurumsal eğitimci bağı otomatik güncellenir."
          >
            <input
              type="text"
              required
              placeholder="egitimci@ornek.com"
              value={staffIdentifier}
              onChange={(e) => setStaffIdentifier(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <FormField label="Ana Kurumsal Rol" required>
            <select
              value={staffRoleId}
              onChange={(e) =>
                setStaffRoleId(e.target.value as InstitutionStaffRoleOption)
              }
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              {(
                Object.keys(
                  STAFF_ROLE_LABELS
                ) as InstitutionStaffRoleOption[]
              ).map((rKey) => (
                <option key={rKey} value={rKey}>
                  {STAFF_ROLE_LABELS[rKey]}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="İkincil Roller (Hibrit Kadro Yetkisi)">
            <div className="flex flex-wrap gap-2 pt-1">
              {(
                Object.keys(
                  STAFF_ROLE_LABELS
                ) as InstitutionStaffRoleOption[]
              )
                .filter((rKey) => rKey !== staffRoleId)
                .map((rKey) => {
                  const checked = staffSecondaryRoles.includes(rKey);
                  return (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => toggleSecondaryRole(rKey)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        checked
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                      }`}
                    >
                      {checked ? '✓ ' : '+ '}
                      {STAFF_ROLE_LABELS[rKey]}
                    </button>
                  );
                })}
            </div>
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Bağlı Şube">
              <select
                value={staffBranchId}
                onChange={(e) => setStaffBranchId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              >
                <option value="">Tüm Şubeler / Merkez</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Üyelik Durumu">
              <select
                value={staffStatus}
                onChange={(e) =>
                  setStaffStatus(
                    e.target.value === 'suspended' ? 'suspended' : 'active'
                  )
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              >
                <option value="active">Aktif (Kurum Bağı Ekle)</option>
                <option value="suspended">
                  Askıya Al (Kurum Bağını Kaldır)
                </option>
              </select>
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsStaffModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSavingStaff}
              disabled={!staffIdentifier.trim() || isSavingStaff}
            >
              Kadro Kaydını Uygula
            </Button>
          </div>
        </form>
      </Modal>

      {/* 2. Hızlı Kurumsal Koç Eşleştirme Modalı */}
      <Modal
        open={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        title="Kurum Öğrencisine Eğitim Koçu Ata"
      >
        <form onSubmit={handleQuickAssignCoach} className="space-y-4">
          <FormField label="Kurum Öğrencisi" required>
            <select
              required
              value={assignStudentId}
              onChange={(e) => setAssignStudentId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Öğrenci Seçin...</option>
              {studentMembers.map((st) => (
                <option key={st.userId} value={st.userId}>
                  {st.userSnapshot?.fullName || st.userSnapshot?.email || 'Kurum Öğrencisi'}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Kurumsal Eğitim Koçu" required>
            <select
              required
              value={assignCoachId}
              onChange={(e) => setAssignCoachId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Koç Seçin...</option>
              {activeCoaches.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.userSnapshot?.fullName || c.userSnapshot?.email || 'Kurumsal Eğitim Koçu'} (
                  {studentCountByCoachMap.get(c.userId) ?? 0} öğrenci)
                </option>
              ))}
            </select>
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsAssignModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isAssigning}
              disabled={!assignStudentId || !assignCoachId || isAssigning}
            >
              Eşleşmeyi Kaydet
            </Button>
          </div>
        </form>
      </Modal>

      {/* 3. Personeli Kadrodan Çıkarma Onay Modalı */}
      <Modal
        open={Boolean(removeTargetStaff)}
        onClose={() => setRemoveTargetStaff(null)}
        title="Personeli Kurum Kadrosundan Çıkar"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            <strong className="text-[var(--text-primary)]">
              {removeTargetStaff?.userSnapshot?.fullName ||
                removeTargetStaff?.userSnapshot?.email ||
                'Kurum Personeli'}
            </strong>{' '}
            personelinin kurum üyeliği sonlandırılacak, kurum içi koruma bağı
            çıkarılacak ve bu kurum altındaki aktif öğrenci eşleşmeleri
            kapatılacaktır.
          </p>

          <FormField label="Ayrılış Açıklaması">
            <input
              type="text"
              placeholder="Örn: Sözleşme sonu / Kadro değişikliği"
              value={removeReason}
              onChange={(e) => setRemoveReason(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setRemoveTargetStaff(null)}
            >
              Vazgeç
            </Button>
            <Button
              variant="danger"
              loading={isRemoving}
              onClick={() => void handleRemoveStaff()}
            >
              Kadrodan Çıkar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const InstitutionStaffView: React.FC = () => {
  return (
    <InstitutionContextGuard>
      <InstitutionStaffInner />
    </InstitutionContextGuard>
  );
};

export default InstitutionStaffView;
