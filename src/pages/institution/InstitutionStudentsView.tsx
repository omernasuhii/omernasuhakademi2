// FILE: src/pages/institution/InstitutionStudentsView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building,
  Plus,
  School,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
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
  callEnrollOrgStudent,
  callRemoveOrgMemberSafe,
} from '@/lib/services/functions-client.service';
import { institutionService } from '@/lib/services/institution.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type {
  MembershipDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type {
  OrganizationBranchDoc,
  OrganizationClassDoc,
} from '@/lib/types/domains/institution-publisher';
import { WeeklyProgramStudioView } from '@/components/program/WeeklyProgramStudioView';
import { formatRoleLabel } from '@/lib/utils/display-labels';

export interface InstitutionStudentsViewProps {
  defaultTab?: 'students' | 'branches_classes' | 'weekly_program';
}

const InstitutionStudentsInner: React.FC<InstitutionStudentsViewProps> = ({
  defaultTab = 'students',
}) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const { orgId, organization, refreshOrganization } = useInstitutionContext();

  const [activeTab, setActiveTab] = useState<string>(defaultTab);
  const [students, setStudents] = useState<MembershipDoc[]>([]);
  const [staffCoaches, setStaffCoaches] = useState<MembershipDoc[]>([]);
  const [coachLinks, setCoachLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [branches, setBranches] = useState<OrganizationBranchDoc[]>([]);
  const [classes, setClasses] = useState<OrganizationClassDoc[]>([]);

  const [selectedBranchFilter, setSelectedBranchFilter] =
    useState<string>('all');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [selectedScopeFilter, setSelectedScopeFilter] = useState<
    'all' | 'full_course' | 'coaching_only'
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modallar
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState<boolean>(false);
  const [enrollEmailOrCode, setEnrollEmailOrCode] = useState<string>('');
  const [enrollBranchId, setEnrollBranchId] = useState<string>('');
  const [enrollClassId, setEnrollClassId] = useState<string>('');
  const [isSubmittingEnroll, setIsSubmittingEnroll] = useState<boolean>(false);

  const [assignTargetStudent, setAssignTargetStudent] =
    useState<MembershipDoc | null>(null);
  const [selectedCoachId, setSelectedCoachId] = useState<string>('');
  const [isSubmittingAssign, setIsSubmittingAssign] = useState<boolean>(false);

  const [removeTargetStudent, setRemoveTargetStudent] =
    useState<MembershipDoc | null>(null);
  const [removeReason, setRemoveReason] = useState<string>('');
  const [isSubmittingRemove, setIsSubmittingRemove] = useState<boolean>(false);

  // Şube & Sınıf Ekleme Modalları
  const [isBranchModalOpen, setIsBranchModalOpen] = useState<boolean>(false);
  const [newBranchName, setNewBranchName] = useState<string>('');
  const [newBranchCity, setNewBranchCity] = useState<string>(
    organization.city || 'İstanbul'
  );
  const [newBranchDistrict, setNewBranchDistrict] = useState<string>('');
  const [isSavingBranch, setIsSavingBranch] = useState<boolean>(false);

  const [isClassModalOpen, setIsClassModalOpen] = useState<boolean>(false);
  const [newClassBranchId, setNewClassBranchId] = useState<string>('');
  const [newClassName, setNewClassName] = useState<string>('');
  const [newClassGradeId, setNewClassGradeId] = useState<string>('12');
  const [newClassBranchCode, setNewClassBranchCode] = useState<string>('SAY');
  const [newClassAdvisorId, setNewClassAdvisorId] = useState<string>('');
  const [isSavingClass, setIsSavingClass] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [
        studentsPage,
        staffPage,
        linksPage,
        branchList,
        classList,
      ] = await Promise.all([
        institutionService.listOrgMembersPaginated(orgId, {
          roleFilter: 'students',
          limit: 100,
        }),
        institutionService.listOrgMembersPaginated(orgId, {
          roleFilter: 'staff',
          limit: 100,
        }),
        institutionService.listOrgCoachLinksPaginated(orgId, {
          accessStatus: 'active',
          limit: 100,
        }),
        institutionService.listOrgBranches(orgId),
        institutionService.listOrgClasses(orgId),
      ]);

      setStudents(studentsPage.items);
      setStaffCoaches(
        staffPage.items.filter((m) => {
          const r = String(m.roleId);
          return (
            m.status === 'active' &&
            (r === 'coach' ||
              r === 'counselor' ||
              m.secondaryRoleIds?.some((sec) => String(sec) === 'coach'))
          );
        })
      );
      setCoachLinks(linksPage.items);
      setBranches(branchList);
      setClasses(classList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Öğrenci ve sınıf verileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeCoachByStudentMap = useMemo(() => {
    const map = new Map<string, StudentProviderLinkDoc>();
    for (const link of coachLinks) {
      if (link.accessStatus === 'active' && link.providerRole === 'coach') {
        map.set(link.studentId, link);
      }
    }
    return map;
  }, [coachLinks]);

  const coachNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const coach of staffCoaches) {
      map.set(coach.userId, coach.userSnapshot?.fullName || 'Kurumsal Koç');
    }
    return map;
  }, [staffCoaches]);

  const branchNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, b.name);
    }
    return map;
  }, [branches]);

  const classNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of classes) {
      map.set(c.id, c.name);
    }
    return map;
  }, [classes]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((st) => {
      const scope =
        st.membershipScope === 'coaching_only' ? 'coaching_only' : 'full_course';
      if (selectedScopeFilter !== 'all' && scope !== selectedScopeFilter) {
        return false;
      }
      if (
        selectedBranchFilter !== 'all' &&
        st.branchId !== selectedBranchFilter
      ) {
        return false;
      }
      if (selectedClassFilter !== 'all' && st.classId !== selectedClassFilter) {
        return false;
      }
      if (q) {
        const name = (st.userSnapshot?.fullName || '').toLowerCase();
        const email = (st.userSnapshot?.email || '').toLowerCase();
        if (!name.includes(q) && !email.includes(q) && !st.userId.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [
    searchQuery,
    selectedBranchFilter,
    selectedClassFilter,
    selectedScopeFilter,
    students,
  ]);

  const handleEnrollStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollEmailOrCode.trim() || isSubmittingEnroll) return;

    setIsSubmittingEnroll(true);
    try {
      const res = await callEnrollOrgStudent({
        orgId,
        studentEmailOrCode: enrollEmailOrCode.trim(),
        branchId: enrollBranchId || null,
        classId: enrollClassId || null,
      });
      toast.success(
        `${res.studentName} kuruma öğrenci olarak kaydedildi (${res.activeStudentCount}/${res.maxStudents} koltuk).`
      );
      setIsEnrollModalOpen(false);
      setEnrollEmailOrCode('');
      await Promise.all([loadData(), refreshOrganization()]);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Öğrenci kaydı sırasında hata oluştu.'
      );
    } finally {
      setIsSubmittingEnroll(false);
    }
  };

  const handleAssignCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetStudent || !selectedCoachId || isSubmittingAssign) return;

    setIsSubmittingAssign(true);
    try {
      const res = await callAssignOrgCoachToStudent({
        orgId,
        studentId: assignTargetStudent.userId,
        coachId: selectedCoachId,
      });
      toast.success(
        `${res.studentName} öğrencisine kurumsal koç olarak ${res.coachName} atandı (Bireysel cüzdan kesintisi: 0 TL).`
      );
      setAssignTargetStudent(null);
      setSelectedCoachId('');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Kurumsal koç ataması gerçekleştirilemedi.'
      );
    } finally {
      setIsSubmittingAssign(false);
    }
  };

  const handleUpdateStudentBranchClass = async (
    studentUserId: string,
    branchId: string | null,
    classId: string | null
  ) => {
    if (!firebaseUser?.uid) return;
    try {
      await institutionService.updateOrgMemberClassBranch(
        orgId,
        studentUserId,
        { branchId, classId },
        firebaseUser.uid
      );
      toast.success('Öğrenci şube ve sınıf bilgisi güncellendi.');
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Şube/sınıf güncellenirken hata oluştu.'
      );
    }
  };

  const handleRemoveStudent = async () => {
    if (!removeTargetStudent || isSubmittingRemove) return;
    setIsSubmittingRemove(true);
    try {
      const res = await callRemoveOrgMemberSafe({
        orgId,
        targetUserId: removeTargetStudent.userId,
        reason:
          removeReason.trim() || 'Kurum öğrenci havuzundan çıkarıldı.',
      });
      toast.success(
        `Öğrenci kurumdan çıkarıldı ve ${res.closedLinksCount} aktif kurumsal koç bağı güvenli şekilde kapatıldı.`
      );
      setRemoveTargetStudent(null);
      setRemoveReason('');
      await Promise.all([loadData(), refreshOrganization()]);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Öğrenci çıkarılırken hata oluştu.'
      );
    } finally {
      setIsSubmittingRemove(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.uid || !newBranchName.trim() || isSavingBranch) return;
    setIsSavingBranch(true);
    try {
      await institutionService.upsertOrgBranch(
        orgId,
        {
          name: newBranchName.trim(),
          city: newBranchCity.trim() || organization.city,
          district: newBranchDistrict.trim() || null,
          rooms: [
            { id: 'room_101', name: 'Derslik 101', capacity: 24 },
            { id: 'room_102', name: 'Etüt Salonu A', capacity: 40 },
          ],
        },
        firebaseUser.uid
      );
      toast.success('Yeni şube başarıyla oluşturuldu.');
      setIsBranchModalOpen(false);
      setNewBranchName('');
      setNewBranchDistrict('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Şube kaydedilemedi.');
    } finally {
      setIsSavingBranch(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !firebaseUser?.uid ||
      !newClassName.trim() ||
      !newClassBranchId ||
      isSavingClass
    ) {
      return;
    }
    setIsSavingClass(true);
    try {
      await institutionService.upsertOrgClass(
        orgId,
        {
          branchId: newClassBranchId,
          name: newClassName.trim(),
          gradeId: newClassGradeId || null,
          branchCode: newClassBranchCode || null,
          advisorCoachId: newClassAdvisorId || null,
        },
        firebaseUser.uid
      );
      toast.success('Yeni sınıf başarıyla tanımlandı.');
      setIsClassModalOpen(false);
      setNewClassName('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sınıf oluşturulamadı.');
    } finally {
      setIsSavingClass(false);
    }
  };

  const studentColumns: ColumnDef<MembershipDoc>[] = [
    {
      key: 'student',
      label: 'Öğrenci Adı & E-Posta',
      render: (row) => {
        const isExternalCoaching = row.membershipScope === 'coaching_only';
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[var(--text-primary)]">
                {row.userSnapshot?.fullName || 'Kurum Öğrencisi'}
              </span>
              <Badge
                tone={isExternalCoaching ? 'info' : 'neutral'}
                size="sm"
              >
                {isExternalCoaching
                  ? t('relationModel.orgStudentBadgeExternalCoaching')
                  : t('relationModel.orgStudentBadgeFullCourse')}
              </Badge>
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {row.userSnapshot?.email || '—'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'branchClass',
      label: 'Şube & Sınıf',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Öğrenci Şubesi"
            value={row.branchId ?? ''}
            onChange={(e) =>
              void handleUpdateStudentBranchClass(
                row.userId,
                e.target.value || null,
                row.classId
              )
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)]"
          >
            <option value="">Şube Seç...</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Öğrenci Sınıfı"
            value={row.classId ?? ''}
            onChange={(e) =>
              void handleUpdateStudentBranchClass(
                row.userId,
                row.branchId,
                e.target.value || null
              )
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)]"
          >
            <option value="">Sınıf Seç...</option>
            {classes
              .filter(
                (c) => !row.branchId || c.branchId === row.branchId
              )
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
      ),
    },
    {
      key: 'coach',
      label: 'Atanmış Kurumsal Koç',
      render: (row) => {
        const activeLink = activeCoachByStudentMap.get(row.userId);
        if (!activeLink) {
          return <Badge tone="warning">Koç Atanmadı</Badge>;
        }
        const coachName =
          coachNameMap.get(activeLink.providerId) || 'Kurumsal Koç';
        return (
          <div>
            <Badge tone="success">{coachName}</Badge>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Kurum Kotası
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      label: 'Üyelik Durumu',
      render: (row) => (
        <Badge tone={row.status === 'active' ? 'success' : 'warning'}>
          {row.status === 'active' ? 'Aktif Öğrenci' : 'Askıda'}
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
              const currentCoach = activeCoachByStudentMap.get(row.userId);
              setAssignTargetStudent(row);
              setSelectedCoachId(currentCoach?.providerId ?? '');
            }}
            leftIcon={<UserCheck className="h-3.5 w-3.5" />}
          >
            Koç Ata
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setRemoveTargetStudent(row)}
            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          >
            Çıkar
          </Button>
        </div>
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
        title="Öğrenci ve Şube Verileri Yüklenemedi"
        onRetry={() => void loadData()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t('institution.students.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Tek aktif dershane kuralı ve lisans koltuk kotası korumalı öğrenci kaydı, şube/sınıf ataması ve sıfır cüzdan kesintili kurumsal koç eşleştirmesi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsBranchModalOpen(true)}
            leftIcon={<Building className="h-4 w-4" />}
          >
            Yeni Şube
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (branches[0]) setNewClassBranchId(branches[0].id);
              setIsClassModalOpen(true);
            }}
            leftIcon={<School className="h-4 w-4" />}
          >
            Yeni Sınıf
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsEnrollModalOpen(true)}
            leftIcon={<UserPlus className="h-4 w-4" />}
          >
            {t('institution.students.enrollBtn')}
          </Button>
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'students',
            label: `Kurum Öğrenci Havuzu (${students.length})`,
          },
          {
            key: 'branches_classes',
            label: `Şubeler (${branches.length}) & Sınıflar (${classes.length})`,
          },
          {
            key: 'weekly_program',
            label: t('weeklyProgram.studio.tabWeeklyProgram'),
          },
        ]}
      />

      {activeTab === 'weekly_program' ? (
        <WeeklyProgramStudioView />
      ) : activeTab === 'students' ? (
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
            <input
              type="text"
              placeholder="Öğrenci adı veya e-posta ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
            <select
              aria-label={t('relationModel.orgScopeFilterAria')}
              value={selectedScopeFilter}
              onChange={(e) =>
                setSelectedScopeFilter(
                  e.target.value as 'all' | 'full_course' | 'coaching_only'
                )
              }
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="all">{t('relationModel.orgScopeFilterAll')}</option>
              <option value="full_course">
                {t('relationModel.orgScopeFilterFullCourse')}
              </option>
              <option value="coaching_only">
                {t('relationModel.orgScopeFilterCoachingOnly')}
              </option>
            </select>
            <select
              aria-label="Şube Filtresi"
              value={selectedBranchFilter}
              onChange={(e) => setSelectedBranchFilter(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="all">Tüm Şubeler</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Sınıf Filtresi"
              value={selectedClassFilter}
              onChange={(e) => setSelectedClassFilter(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="all">Tüm Sınıflar</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({branchNameMap.get(c.branchId) || c.branchId})
                </option>
              ))}
            </select>
          </div>

          {filteredStudents.length === 0 ? (
            <EmptyState
              title="Kayıtlı Kurum Öğrencisi Bulunamadı"
              description="Kurumunuza öğrenci e-posta adresi veya davet kodu ile yeni öğrenci ekleyerek sınıf ve kurumsal koç atamasını başlatabilirsiniz."
              actionLabel="Kuruma Öğrenci Kaydet"
              onAction={() => setIsEnrollModalOpen(true)}
            />
          ) : (
            <DataTable
              columns={studentColumns}
              data={filteredStudents}
              getRowKey={(row) => row.id}
            />
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Kurum Şubeleri ({branches.length})
              </h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBranchModalOpen(true)}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
              >
                Şube Ekle
              </Button>
            </div>
            {branches.length === 0 ? (
              <EmptyState
                title="Şube Tanımlanmadı"
                description="Kurumunuza ait kampüs ve şubeleri buradan oluşturabilirsiniz."
                actionLabel="İlk Şubeyi Ekle"
                onAction={() => setIsBranchModalOpen(true)}
              />
            ) : (
              <div className="space-y-3">
                {branches.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {b.name}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {b.city}
                        {b.district ? ` / ${b.district}` : ''} •{' '}
                        {b.rooms?.length ?? 0} derslik
                      </div>
                    </div>
                    <Badge tone={b.isActive ? 'success' : 'neutral'}>
                      {b.isActive ? 'Aktif' : 'Pasif'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Kademe & Sınıflar ({classes.length})
              </h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (branches[0]) setNewClassBranchId(branches[0].id);
                  setIsClassModalOpen(true);
                }}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
              >
                Sınıf Ekle
              </Button>
            </div>
            {classes.length === 0 ? (
              <EmptyState
                title="Sınıf Tanımlanmadı"
                description="12-SAY-A, Mezun-EA-1 gibi şube sınıflarını ve sınıf danışman koçlarını tanımlayabilirsiniz."
                actionLabel="İlk Sınıfı Ekle"
                onAction={() => setIsClassModalOpen(true)}
              />
            ) : (
              <div className="space-y-3">
                {classes.map((cls) => (
                  <div
                    key={cls.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {cls.name}
                        </span>
                        {cls.branchCode && (
                          <Badge tone="info">{cls.branchCode}</Badge>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Şube: {branchNameMap.get(cls.branchId) || cls.branchId}{' '}
                        • Danışman:{' '}
                        {cls.advisorCoachId
                          ? coachNameMap.get(cls.advisorCoachId) ||
                            'Kurumsal Koç'
                          : 'Atanmadı'}
                      </div>
                    </div>
                    <Badge tone="neutral">
                      <Users className="mr-1 inline h-3.5 w-3.5" />
                      {cls.studentCount} Öğrenci
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 1. Kuruma Öğrenci Kaydet Modalı */}
      <Modal
        open={isEnrollModalOpen}
        onClose={() => setIsEnrollModalOpen(false)}
        title="Kuruma Öğrenci Kaydet (Zero-Trust & Kota Korumalı)"
      >
        <form onSubmit={handleEnrollStudent} className="space-y-4">
          <FormField
            label="Öğrenci E-Posta Adresi veya Kullanıcı Kodu"
            required
            hint="Öğrenci başka bir aktif dershaneye kayıtlıysa sistem tek aktif kurum kuralı gereği kaydı engelleyecektir."
          >
            <input
              type="text"
              required
              placeholder="ornek.ogrenci@eposta.com veya davet kodu"
              value={enrollEmailOrCode}
              onChange={(e) => setEnrollEmailOrCode(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <FormField label="Şube (Opsiyonel)">
            <select
              value={enrollBranchId}
              onChange={(e) => setEnrollBranchId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Şube Seçin...</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Sınıf (Opsiyonel)">
            <select
              value={enrollClassId}
              onChange={(e) => setEnrollClassId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Sınıf Seçin...</option>
              {classes
                .filter(
                  (c) => !enrollBranchId || c.branchId === enrollBranchId
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({classNameMap.get(c.id)})
                  </option>
                ))}
            </select>
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsEnrollModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSubmittingEnroll}
              disabled={!enrollEmailOrCode.trim() || isSubmittingEnroll}
            >
              Öğrenciyi Kaydet
            </Button>
          </div>
        </form>
      </Modal>

      {/* 2. Kurumsal Koç Ata Modalı */}
      <Modal
        open={Boolean(assignTargetStudent)}
        onClose={() => setAssignTargetStudent(null)}
        title="Kurumsal Eğitim Koçu Ata (Sıfır Cüzdan Kesintisi)"
      >
        <form onSubmit={handleAssignCoach} className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
            <strong className="text-[var(--text-primary)]">
              Öğrenci:{' '}
              {assignTargetStudent?.userSnapshot?.fullName ||
                assignTargetStudent?.userSnapshot?.email ||
                'Kurum Öğrencisi'}
            </strong>
            <p className="mt-1">
              Bu atama kurumsal kota kapsamında yapılır. Eğitim koçunun
              bireysel ön ödemeli sistem cüzdanından kesinlikle bakiye düşülmez.
            </p>
          </div>

          <FormField label="Kurum Kadrosundaki Aktif Koçlar" required>
            <select
              required
              value={selectedCoachId}
              onChange={(e) => setSelectedCoachId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Koç Seçin...</option>
              {staffCoaches.map((coach) => (
                <option key={coach.userId} value={coach.userId}>
                  {coach.userSnapshot?.fullName || coach.userSnapshot?.email || 'Kurumsal Koç'} (
                  {formatRoleLabel(coach.roleId)})
                </option>
              ))}
            </select>
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAssignTargetStudent(null)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSubmittingAssign}
              disabled={!selectedCoachId || isSubmittingAssign}
            >
              Kurumsal Koç Ata
            </Button>
          </div>
        </form>
      </Modal>

      {/* 3. Öğrenciyi Kurumdan Çıkar Onay Modalı */}
      <Modal
        open={Boolean(removeTargetStudent)}
        onClose={() => setRemoveTargetStudent(null)}
        title="Öğrenciyi Kurumdan Çıkar"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            <strong className="text-[var(--text-primary)]">
              {removeTargetStudent?.userSnapshot?.fullName ||
                removeTargetStudent?.userSnapshot?.email ||
                'Kurum Öğrencisi'}
            </strong>{' '}
            öğrencisinin kurum üyeliği sonlandırılacak, aktif dershane bağı (
            <code>activeCourseOrgId</code>) sıfırlanacak ve bu kurum
            kapsamındaki aktif koç eşleşmeleri güvenli biçimde kapatılacaktır.
          </p>

          <FormField label="Ayrılış / Çıkarma Nedeni">
            <input
              type="text"
              placeholder="Örn: Dönem sonu mezuniyet / Kayıt dondurma"
              value={removeReason}
              onChange={(e) => setRemoveReason(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setRemoveTargetStudent(null)}
            >
              Vazgeç
            </Button>
            <Button
              variant="danger"
              loading={isSubmittingRemove}
              onClick={() => void handleRemoveStudent()}
            >
              Kurumdan Çıkar
            </Button>
          </div>
        </div>
      </Modal>

      {/* 4. Yeni Şube Modalı */}
      <Modal
        open={isBranchModalOpen}
        onClose={() => setIsBranchModalOpen(false)}
        title="Yeni Kurum Şubesi Tanımla"
      >
        <form onSubmit={handleCreateBranch} className="space-y-4">
          <FormField label="Şube Adı" required>
            <input
              type="text"
              required
              placeholder="Örn: Kadıköy Merkez Kampüs"
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <CitySelect
              label="İl"
              required
              value={newBranchCity}
              onChange={(e) => setNewBranchCity(e.target.value)}
            />
            <FormField label="İlçe">
              <input
                type="text"
                placeholder="Örn: Kadıköy"
                value={newBranchDistrict}
                onChange={(e) => setNewBranchDistrict(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsBranchModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSavingBranch}
              disabled={!newBranchName.trim() || isSavingBranch}
            >
              Şubeyi Kaydet
            </Button>
          </div>
        </form>
      </Modal>

      {/* 5. Yeni Sınıf Modalı */}
      <Modal
        open={isClassModalOpen}
        onClose={() => setIsClassModalOpen(false)}
        title="Yeni Sınıf & Danışman Koç Tanımla"
      >
        <form onSubmit={handleCreateClass} className="space-y-4">
          <FormField label="Bağlı Şube" required>
            <select
              required
              value={newClassBranchId}
              onChange={(e) => setNewClassBranchId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="">Şube Seçin...</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Sınıf Adı" required>
            <input
              type="text"
              required
              placeholder="Örn: 12-SAY-A veya Mezun-EA-1"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Kademe (Grade)">
              <select
                value={newClassGradeId}
                onChange={(e) => setNewClassGradeId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="8">8. Sınıf (LGS)</option>
                <option value="11">11. Sınıf</option>
                <option value="12">12. Sınıf (YKS)</option>
                <option value="mezun">Mezun (YKS)</option>
              </select>
            </FormField>
            <FormField label="Alan Kodu">
              <select
                value={newClassBranchCode}
                onChange={(e) => setNewClassBranchCode(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="SAY">Sayısal (SAY)</option>
                <option value="EA">Eşit Ağırlık (EA)</option>
                <option value="SOZ">Sözel (SÖZ)</option>
                <option value="DIL">Dil (YDT)</option>
                <option value="LGS">LGS</option>
              </select>
            </FormField>
          </div>
          <FormField label="Sınıf Danışman Koçu (Opsiyonel)">
            <select
              value={newClassAdvisorId}
              onChange={(e) => setNewClassAdvisorId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="">Danışman Koç Seçin...</option>
              {staffCoaches.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.userSnapshot?.fullName || c.userSnapshot?.email || 'Kurumsal Koç'}
                </option>
              ))}
            </select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsClassModalOpen(false)}
            >
              İptal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSavingClass}
              disabled={
                !newClassName.trim() || !newClassBranchId || isSavingClass
              }
            >
              Sınıfı Oluştur
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const InstitutionStudentsView: React.FC<
  InstitutionStudentsViewProps
> = (props) => {
  return (
    <InstitutionContextGuard>
      <InstitutionStudentsInner {...props} />
    </InstitutionContextGuard>
  );
};

export default InstitutionStudentsView;
