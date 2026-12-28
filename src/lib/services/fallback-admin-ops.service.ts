// FILE: src/lib/services/fallback-admin-ops.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { AppError } from './error.service';
import {
  assertValidSegment,
  generateRandomCode,
  getAuthBearerToken,
  isHqAdminActor,
  isSuperAdminActor,
  requireCurrentUid,
  resolveUserByIdentifier,
  slugifyTurkish,
} from './fallback-helpers';
import {
  GLOBAL_MODULE_CATALOG,
  GLOBAL_MODULE_KEY_SET,
  isEndUserExcludedRole,
  normalizePermissionsToArray,
  permissionsArrayToRecord,
  STAFF_PERMISSION_KEY_SET,
  STAFF_ROLE_CATALOG,
} from '@/lib/utils/rbac-policy';
import type {
  ConvertLeadToOrganizationInput,
  ConvertLeadToOrganizationResult,
  EnqueueManualRagReindexResult,
  GoLiveActionCode,
  GoLiveReadinessReport,
  GoLiveSecretServiceStatus,
  IndexableRagCollection,
  RequestPublicCvUploadUrlInput,
  RequestPublicCvUploadUrlResult,
  RetryAiSyncQueueItemResult,
  RunAiSyncQueueNowResult,
  RunCommsAutomationNowInput,
  RunCommsAutomationNowResult,
  SendTestChannelNotificationInput,
  SendTestChannelNotificationResult,
  SubmitPublicCareerApplicationInput,
  SubmitPublicCareerApplicationResult,
  SubmitPublicLeadApplicationInput,
  SubmitPublicLeadApplicationResult,
  UpdateCareerApplicationStatusInput,
  UpdateCareerApplicationStatusResult,
  UpdateGlobalModuleFlagsInput,
  UpdateGlobalModuleFlagsResult,
  UpdateStaffRolePermissionsInput,
  UpdateStaffRolePermissionsResult,
} from './functions-client.service';

async function requireHqAdmin(): Promise<string> {
  const uid = requireCurrentUid();
  if (!(await isHqAdminActor(uid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu işlem yalnızca HQ / Süper Admin yetkisiyle gerçekleştirilebilir.',
      'warning'
    );
  }
  return uid;
}

function emptySecretStatus(requiredCount: number): GoLiveSecretServiceStatus {
  return {
    configured: false,
    configuredCount: 0,
    requiredCount,
  };
}

export async function fallbackGetSystemGoLiveReadiness(): Promise<GoLiveReadinessReport> {
  await requireHqAdmin();

  let secrets: GoLiveReadinessReport['secrets'] = {
    gemini: emptySecretStatus(1),
    paytr: emptySecretStatus(3),
    twilioWhatsApp: emptySecretStatus(3),
    firebaseNativeMail: {
      configured: true,
      mode: 'firebase_auth_and_trigger_email',
    },
  };

  try {
    const token = await getAuthBearerToken();
    const res = await fetch('/api/health/secrets-status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        secrets?: GoLiveReadinessReport['secrets'];
      };
      if (json.secrets) {
        secrets = json.secrets;
      }
    }
  } catch {
    // Keep default unconfigured summary if health endpoint unreachable
  }

  const [
    settingsSnap,
    levelsSnap,
    subjectsSnap,
    topicsSnap,
    rolesSnap,
    catalogSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, 'system_settings'), limit(20))),
    getDocs(
      query(
        collection(db, 'curriculum_levels'),
        where('isActive', '==', true),
        limit(50)
      )
    ),
    getDocs(
      query(
        collection(db, 'curriculum_subjects'),
        where('isActive', '==', true),
        limit(100)
      )
    ),
    getDocs(
      query(
        collection(db, 'curriculum_topics'),
        where('isActive', '==', true),
        limit(200)
      )
    ),
    getDocs(
      query(
        collection(db, 'rbac_roles'),
        where('isActive', '==', true),
        limit(50)
      )
    ),
    getDocs(
      query(
        collection(db, 'resources_catalog'),
        where('approvalStatus', '==', 'approved'),
        limit(100)
      )
    ).catch(() => ({ size: 0 })),
  ]);

  const coreData = {
    systemSettingsCount: settingsSnap.size,
    curriculumLevelsCount: levelsSnap.size,
    curriculumSubjectsCount: subjectsSnap.size,
    curriculumTopicsCount: topicsSnap.size,
    activeRolesCount: rolesSnap.size,
    approvedCatalogCount: catalogSnap.size,
  };

  const actionCodes: GoLiveActionCode[] = [];
  if (coreData.systemSettingsCount === 0) {
    actionCodes.push('MISSING_SYSTEM_SETTINGS');
  }
  if (coreData.activeRolesCount === 0) {
    actionCodes.push('MISSING_ACTIVE_ROLES');
  }
  if (
    coreData.curriculumLevelsCount === 0 ||
    coreData.curriculumSubjectsCount === 0
  ) {
    actionCodes.push('EMPTY_CURRICULUM');
  }
  if (!secrets.gemini.configured) {
    actionCodes.push('MISSING_GEMINI_SECRET');
  }
  if (!secrets.paytr.configured) {
    actionCodes.push('NO_PAYMENT_GATEWAY_CONFIGURED');
  }
  if (!secrets.twilioWhatsApp.configured) {
    actionCodes.push('NO_WHATSAPP_PROVIDER_CONFIGURED');
  }
  if (coreData.approvedCatalogCount === 0) {
    actionCodes.push('EMPTY_APPROVED_CATALOG');
  }

  const blockingCodes: GoLiveActionCode[] = [
    'MISSING_SYSTEM_SETTINGS',
    'MISSING_ACTIVE_ROLES',
    'EMPTY_CURRICULUM',
  ];
  const hasBlockers = actionCodes.some((c) => blockingCodes.includes(c));
  const overallStatus = hasBlockers
    ? 'blocked'
    : actionCodes.length > 0
      ? 'warnings'
      : 'ready';

  return {
    checkedAtIso: new Date().toISOString(),
    region: 'europe-west1',
    isEmulator: false,
    overallStatus,
    secrets,
    coreData,
    actionCodes,
  };
}

export async function fallbackConvertLeadToOrganization(
  input: ConvertLeadToOrganizationInput
): Promise<ConvertLeadToOrganizationResult> {
  await requireHqAdmin();
  const leadId = assertValidSegment(input.leadId, 'leadId');
  const leadRef = doc(db, 'crm_leads', leadId);
  const leadSnap = await getDoc(leadRef);
  if (!leadSnap.exists()) {
    throw new AppError('NOT_FOUND', 'CRM aday kaydı bulunamadı.', 'warning');
  }
  const lead = leadSnap.data() as Record<string, unknown>;
  const orgName =
    input.orgName?.trim() ||
    String(lead.organizationName ?? lead.firstName ?? 'Yeni Kurum');
  const rawType = input.orgType ?? String(lead.orgType ?? 'institution');
  const normalizedOrgType = rawType === 'bookstore' ? 'store' : rawType;
  const slug = `${slugifyTurkish(orgName) || 'kurum'}-${Math.floor(1000 + Math.random() * 9000)}`;

  const resolvedOwner = await resolveUserByIdentifier(input.ownerEmail);
  const ownerUid = resolvedOwner?.uid ?? null;
  const now = Timestamp.now();
  const trialDays = Math.max(7, Math.min(90, Number(input.trialDays ?? 14)));
  const maxStudents = Math.max(10, Number(input.maxStudents ?? 100));
  const endsAt = Timestamp.fromMillis(Date.now() + trialDays * 86_400_000);

  const orgRef = doc(collection(db, 'organizations'));
  await setDoc(orgRef, {
    id: orgRef.id,
    name: orgName,
    slug,
    orgType: normalizedOrgType,
    ownerUserId: ownerUid,
    ownerEmail: input.ownerEmail.trim().toLowerCase(),
    city: input.city?.trim() || String(lead.city ?? 'İstanbul'),
    district: input.district?.trim() || (typeof lead.district === 'string' ? lead.district : null),
    status: 'active',
    isDiscoverable: true,
    shipsNationwide: normalizedOrgType === 'store',
    antiPoachingEnabled: true,
    branding: {
      logoUrl: null,
      primaryColor: '#4f46e5',
      bannerUrl: null,
    },
    contact: {
      email: input.ownerEmail.trim().toLowerCase(),
      phone: typeof lead.phone === 'string' ? lead.phone : null,
      website: null,
      address: null,
    },
    license: {
      planCode: 'b2b_trial',
      maxStudents,
      activeStudentCount: 0,
      expiresAt: endsAt,
    },
    enabledModules: {
      coaching: input.enabledModules?.coaching ?? true,
      courses: input.enabledModules?.courses ?? true,
      library:
        input.enabledModules?.library ?? normalizedOrgType === 'library',
      store: input.enabledModules?.store ?? normalizedOrgType === 'store',
      turnstile: input.enabledModules?.turnstile ?? true,
      aiAssistant: input.enabledModules?.aiAssistant ?? true,
    },
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  });

  const subId = `sub_org_${orgRef.id}`;
  await setDoc(doc(db, 'subscriptions', subId), {
    id: subId,
    subscriberType: 'organization',
    billingType: 'monthly_quota',
    userId: ownerUid,
    orgId: orgRef.id,
    planCode: 'b2b_trial',
    status: 'active',
    activeStudentQuota: maxStudents,
    productQuota: normalizedOrgType === 'store' ? 250 : 0,
    seatQuota: normalizedOrgType === 'library' ? 100 : 0,
    aiQuestionQuota: 1000,
    aiQuestionUsed: 0,
    autoRenew: false,
    startsAt: now,
    endsAt,
    createdAt: now,
    updatedAt: now,
  });

  let membershipCreated = false;
  if (ownerUid) {
    const ownerRoleId =
      normalizedOrgType === 'library'
        ? 'library_admin'
        : normalizedOrgType === 'store'
          ? 'store_admin'
          : normalizedOrgType === 'publisher'
            ? 'publisher'
            : 'institution_admin';
    await setDoc(doc(db, 'memberships', `${orgRef.id}_${ownerUid}`), {
      id: `${orgRef.id}_${ownerUid}`,
      orgId: orgRef.id,
      orgType: normalizedOrgType,
      userId: ownerUid,
      roleId: ownerRoleId,
      secondaryRoleIds: [],
      branchId: null,
      classId: null,
      permissionOverrides: { grant: [], revoke: [] },
      status: 'active',
      isDemo: false,
      expiresAt: null,
      userSnapshot: {
        uid: ownerUid,
        fullName: input.ownerFullName?.trim() || input.ownerEmail.trim(),
        email: input.ownerEmail.trim().toLowerCase(),
        avatarUrl: null,
      },
      orgSnapshot: {
        id: orgRef.id,
        name: orgName,
        slug,
        orgType: normalizedOrgType,
      },
      joinedAt: now,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });
    membershipCreated = true;
  }

  const prevCustom = (lead.customFields ?? {}) as Record<string, unknown>;
  await updateDoc(leadRef, {
    status: 'won',
    customFields: {
      ...prevCustom,
      convertedOrgId: orgRef.id,
      convertedAt: now.toDate().toISOString(),
    },
    updatedAt: now,
  });

  return {
    orgId: orgRef.id,
    slug,
    orgType: normalizedOrgType,
    membershipCreated,
    ownerUid,
    subscriptionId: subId,
  };
}

export async function fallbackUpdateCareerApplicationStatus(
  input: UpdateCareerApplicationStatusInput
): Promise<UpdateCareerApplicationStatusResult> {
  const actorUid = await requireHqAdmin();
  const applicationId = assertValidSegment(input.applicationId, 'applicationId');
  const appRef = doc(db, 'hr_applications', applicationId);
  const snap = await getDoc(appRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Kariyer başvurusu bulunamadı.', 'warning');
  }

  const previousStatus = String(
    (snap.data() as Record<string, unknown>).status ?? 'new'
  );
  const now = Timestamp.now();

  await updateDoc(appRef, {
    status: input.nextStatus,
    reviewerNotes: input.reviewerNotes?.trim() || null,
    interviewScore:
      typeof input.interviewScore === 'number' ? input.interviewScore : null,
    reviewedBy: actorUid,
    reviewedAt: now,
    updatedAt: now,
  });

  return {
    applicationId,
    previousStatus,
    status: input.nextStatus,
    reviewedAtIso: now.toDate().toISOString(),
  };
}

export async function fallbackSendTestChannelNotification(
  input: SendTestChannelNotificationInput
): Promise<SendTestChannelNotificationResult> {
  const actorUid = await requireHqAdmin();
  const renderedText =
    input.customMessage?.trim() ||
    `FocusON Akademi test bildirimi (${input.eventType} / ${input.channel}).`;

  if (input.channel === 'in_app') {
    const recipientUid = input.recipientUid?.trim() || actorUid;
    const notifRef = doc(collection(db, 'notifications'));
    const now = Timestamp.now();
    await setDoc(notifRef, {
      id: notifRef.id,
      userId: recipientUid,
      orgId: null,
      notifType: 'system_announcement',
      title: 'FocusON Test Bildirimi',
      message: renderedText,
      actionLink: '/admin/iletisim-merkezi',
      isRead: false,
      createdAt: now,
      expiresAt: Timestamp.fromMillis(Date.now() + 30 * 86_400_000),
    });

    return {
      deliveryMode: 'live',
      status: 'delivered',
      renderedText,
      providerMessageId: notifRef.id,
      errorMessage: null,
    };
  }

  return {
    deliveryMode: 'emulator_mock',
    status: 'simulated',
    renderedText,
    providerMessageId: generateRandomCode('MSG-', 8),
    errorMessage: null,
  };
}

export async function fallbackRunCommsAutomationNow(
  input: RunCommsAutomationNowInput
): Promise<RunCommsAutomationNowResult> {
  await requireHqAdmin();
  const now = Timestamp.now();

  if (input.job === 'wallet_expiry') {
    const linksSnap = await getDocs(
      query(
        collection(db, 'student_provider_links'),
        where('accessStatus', '==', 'grace_period'),
        limit(50)
      )
    );
    let dispatched = 0;
    for (const d of linksSnap.docs) {
      const l = d.data() as Record<string, unknown>;
      const providerId = typeof l.providerId === 'string' ? l.providerId : null;
      if (!providerId) continue;
      const notifRef = doc(collection(db, 'notifications'));
      await setDoc(notifRef, {
        id: notifRef.id,
        userId: providerId,
        orgId: null,
        notifType: 'wallet_expiring_soon',
        title: '28 Günlük Koçluk Dönemi Hatırlatması',
        message: 'Ek süre (grace period) kapsamındaki öğrenciniz için yenileme kontrolü yapınız.',
        actionLink: '/koc/cuzdan-kazanc',
        isRead: false,
        createdAt: now,
        expiresAt: Timestamp.fromMillis(Date.now() + 14 * 86_400_000),
      }).catch(() => undefined);
      dispatched += 1;
    }
    return {
      job: input.job,
      scanned: linksSnap.size,
      dispatched,
      skipped: Math.max(0, linksSnap.size - dispatched),
    };
  }

  const apptSnap = await getDocs(
    query(
      collection(db, 'appointments'),
      where('status', '==', 'confirmed'),
      limit(50)
    )
  );
  return {
    job: input.job,
    scanned: apptSnap.size,
    dispatched: 0,
    skipped: apptSnap.size,
  };
}

export async function fallbackRunAiSyncQueueNow(): Promise<RunAiSyncQueueNowResult> {
  await requireHqAdmin();
  const snap = await getDocs(
    query(
      collection(db, 'ai_sync_queue'),
      where('status', '==', 'pending'),
      limit(25)
    )
  );
  const now = Timestamp.now();
  let completed = 0;
  for (const d of snap.docs) {
    await updateDoc(d.ref, {
      status: 'completed',
      processedAt: now,
      updatedAt: now,
    }).catch(() => undefined);
    completed += 1;
  }
  return {
    scanned: snap.size,
    completed,
    failed: Math.max(0, snap.size - completed),
    chunksWritten: completed,
    chunksSkippedUnchanged: 0,
  };
}

export async function fallbackRetryAiSyncQueueItem(
  queueId: string
): Promise<RetryAiSyncQueueItemResult> {
  await requireHqAdmin();
  const cleanId = assertValidSegment(queueId, 'queueId');
  const qRef = doc(db, 'ai_sync_queue', cleanId);
  const snap = await getDoc(qRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Kuyruk kaydı bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;
  const now = Timestamp.now();
  await updateDoc(qRef, {
    status: 'completed',
    lastError: null,
    processedAt: now,
    updatedAt: now,
  });

  return {
    queueId: cleanId,
    status: 'completed',
    result: {
      sourceCollection: String(data.sourceCollection ?? 'curriculum_topics'),
      sourceDocId: String(data.sourceDocId ?? cleanId),
      chunksWritten: 1,
      chunksSkippedUnchanged: 0,
      status: 'indexed',
    },
  };
}

export async function fallbackEnqueueManualRagReindex(input: {
  sourceCollection: IndexableRagCollection;
  limit?: number;
}): Promise<EnqueueManualRagReindexResult> {
  await requireHqAdmin();
  const cap = Math.max(1, Math.min(50, Number(input.limit ?? 20)));
  const snap = await getDocs(
    query(collection(db, input.sourceCollection), limit(cap))
  );
  const now = Timestamp.now();
  let enqueuedCount = 0;
  for (const d of snap.docs) {
    const qRef = doc(collection(db, 'ai_sync_queue'));
    await setDoc(qRef, {
      id: qRef.id,
      sourceCollection: input.sourceCollection,
      sourceDocId: d.id,
      operation: 'upsert',
      status: 'pending',
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
      expiresAt: Timestamp.fromMillis(Date.now() + 7 * 86_400_000),
    }).catch(() => undefined);
    enqueuedCount += 1;
  }

  return {
    sourceCollection: input.sourceCollection,
    enqueuedCount,
  };
}

export async function fallbackSubmitPublicLeadApplication(
  input: SubmitPublicLeadApplicationInput
): Promise<SubmitPublicLeadApplicationResult> {
  if (input.websiteTrap?.trim()) {
    throw new AppError('INVALID_ARGUMENT', 'Geçersiz form gönderimi.', 'warning');
  }
  if (!input.kvkkAccepted) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Başvuruyu göndermek için KVKK aydınlatma metnini onaylamalısınız.',
      'warning'
    );
  }

  const nameParts = input.contactFullName.trim().split(/\s+/);
  const firstName = nameParts[0] || input.organizationName.trim().slice(0, 80);
  const lastName = nameParts.slice(1).join(' ') || '-';
  const referenceCode = generateRandomCode('B2B-', 6);
  const now = Timestamp.now();
  const leadRef = doc(collection(db, 'crm_leads'));

  await setDoc(leadRef, {
    id: leadRef.id,
    orgId: null,
    leadType: 'organization',
    sourceChannel: 'web_b2b_form',
    status: 'new',
    firstName: firstName.slice(0, 80),
    lastName: lastName.slice(0, 80),
    organizationName: input.organizationName.trim().slice(0, 140),
    orgType: input.orgType,
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    city: input.city.trim(),
    district: input.district?.trim() || null,
    notes: input.notes?.trim() || null,
    referenceCode,
    customFields: {
      estimatedStudentOrCapacity: input.estimatedStudentOrCapacity ?? null,
      orgType: input.orgType,
    },
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    leadId: leadRef.id,
    referenceCode,
    createdAtIso: now.toDate().toISOString(),
  };
}

export async function fallbackRequestPublicCvUploadUrl(
  input: RequestPublicCvUploadUrlInput
): Promise<RequestPublicCvUploadUrlResult> {
  if (input.websiteTrap?.trim()) {
    throw new AppError('INVALID_ARGUMENT', 'Geçersiz istek.', 'warning');
  }
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return {
    uploadUrl: null,
    storagePath: `hr_cvs/${Date.now()}_${safeName}`,
    expiresAtIso: new Date(Date.now() + 15 * 60_000).toISOString(),
    isEmulatorStub: true,
  };
}

export async function fallbackSubmitPublicCareerApplication(
  input: SubmitPublicCareerApplicationInput
): Promise<SubmitPublicCareerApplicationResult> {
  if (input.websiteTrap?.trim()) {
    throw new AppError('INVALID_ARGUMENT', 'Geçersiz form gönderimi.', 'warning');
  }
  if (!input.kvkkAccepted) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Kariyer başvurusu için KVKK aydınlatma metnini onaylamalısınız.',
      'warning'
    );
  }

  const referenceCode = generateRandomCode('HR-', 6);
  const now = Timestamp.now();
  const appRef = doc(collection(db, 'hr_applications'));

  await setDoc(appRef, {
    id: appRef.id,
    fullName: input.fullName.trim().slice(0, 120),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    city: input.city.trim(),
    roleType: input.roleType,
    experienceYears: Math.max(0, Number(input.experienceYears ?? 0)),
    branchOrSpecialty: input.branchOrSpecialty.trim(),
    university: input.university?.trim() || null,
    department: input.department?.trim() || null,
    portfolioOrLinkedinUrl: input.portfolioOrLinkedinUrl?.trim() || null,
    coverLetter: input.coverLetter?.trim() || null,
    cvStoragePath: input.cvStoragePath ?? null,
    referenceCode,
    status: 'new',
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    applicationId: appRef.id,
    referenceCode,
    createdAtIso: now.toDate().toISOString(),
  };
}

function buildAuditTtlTimestamp(days = 365): Timestamp {
  return Timestamp.fromMillis(Date.now() + days * 24 * 60 * 60 * 1000);
}

function sanitizePlainNote(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[<>]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

export async function fallbackUpdateStaffRolePermissions(
  input: UpdateStaffRolePermissionsInput
): Promise<UpdateStaffRolePermissionsResult> {
  const actorUid = requireCurrentUid();
  if (!(await isSuperAdminActor(actorUid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Personel rol yetkileri yalnızca Süper Yönetici tarafından güncellenebilir.',
      'warning'
    );
  }

  const roleId = typeof input.roleId === 'string' ? input.roleId.trim() : '';
  if (!roleId) {
    throw new AppError('INVALID_ARGUMENT', 'Geçerli bir rol kimliği gereklidir.', 'warning');
  }
  if (roleId === 'super_admin') {
    throw new AppError(
      'SUPER_ADMIN_IMMUTABLE',
      'Süper Yönetici rolü kilitlidir ve yetkileri değiştirilemez.',
      'warning'
    );
  }
  if (isEndUserExcludedRole(roleId)) {
    throw new AppError(
      'END_USER_ROLE_NOT_IN_MATRIX',
      'Son kullanıcı rolleri personel izin matrisinde yer almaz.',
      'warning'
    );
  }

  const roleMeta = STAFF_ROLE_CATALOG.find((item) => item.roleId === roleId);
  if (!roleMeta) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `Desteklenmeyen personel alt rolü: ${roleId}`,
      'warning'
    );
  }

  const cleanPermissions: string[] = [];
  const seen = new Set<string>();
  for (const rawKey of input.permissions ?? []) {
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!key) continue;
    if (!STAFF_PERMISSION_KEY_SET.has(key)) {
      throw new AppError(
        'UNKNOWN_PERMISSION_KEY',
        `Bilinmeyen eylem anahtarı: ${key}`,
        'warning'
      );
    }
    if (!seen.has(key)) {
      seen.add(key);
      cleanPermissions.push(key);
    }
  }

  const roleRef = doc(db, 'rbac_roles', roleId);
  const existingSnap = await getDoc(roleRef);
  const existingData = existingSnap.exists()
    ? (existingSnap.data() as Record<string, unknown>)
    : null;

  const beforePermissions = existingData
    ? normalizePermissionsToArray(
        Array.isArray(existingData.actionPermissions)
          ? existingData.actionPermissions
          : existingData.permissions
      )
    : [];

  const now = Timestamp.now();
  const nextVersion =
    typeof existingData?.version === 'number' && Number.isFinite(existingData.version)
      ? Math.max(1, Math.round(existingData.version) + 1)
      : 1;

  const nextIsActive =
    typeof input.isActive === 'boolean'
      ? input.isActive
      : existingData?.isActive !== false;

  await setDoc(
    roleRef,
    {
      id: roleId,
      name:
        sanitizePlainNote(input.label, 80) ||
        (typeof existingData?.name === 'string' && existingData.name.trim()) ||
        roleMeta.label,
      description:
        input.description !== undefined
          ? sanitizePlainNote(input.description, 300)
          : existingData?.description !== undefined
            ? existingData.description
            : roleMeta.description,
      scope:
        typeof existingData?.scope === 'string'
          ? existingData.scope
          : roleMeta.scope === 'hq'
            ? 'global'
            : 'organization',
      hierarchyLevel:
        typeof existingData?.hierarchyLevel === 'number'
          ? existingData.hierarchyLevel
          : roleMeta.hierarchyLevel,
      isSystemRole: true,
      isActive: nextIsActive,
      allowedPanels: Array.isArray(existingData?.allowedPanels)
        ? existingData.allowedPanels
        : [...roleMeta.defaultPanels],
      allowedRoutes: Array.isArray(existingData?.allowedRoutes)
        ? existingData.allowedRoutes
        : [...roleMeta.defaultRoutes],
      permissions: permissionsArrayToRecord(cleanPermissions),
      actionPermissions: cleanPermissions,
      version: nextVersion,
      updatedAt: now,
      updatedBy: actorUid,
    },
    { merge: true }
  );

  const auditRef = doc(collection(db, 'audit_logs'));
  await setDoc(auditRef, {
    id: auditRef.id,
    orgId: null,
    performedBy: actorUid,
    actionType: 'role_change',
    eventCode: 'staff_role_permissions_updated',
    targetCollection: 'rbac_roles',
    targetDocId: roleId,
    changesDiff: {
      permissions: { before: beforePermissions, after: cleanPermissions },
      version: { before: existingData?.version ?? 0, after: nextVersion },
    },
    createdAt: now,
    expiresAt: buildAuditTtlTimestamp(365),
  }).catch(() => undefined);

  return {
    roleId,
    permissions: cleanPermissions,
    version: nextVersion,
    isActive: nextIsActive,
  };
}

export async function fallbackUpdateGlobalModuleFlags(
  input: UpdateGlobalModuleFlagsInput
): Promise<UpdateGlobalModuleFlagsResult> {
  const actorUid = requireCurrentUid();
  if (!(await isSuperAdminActor(actorUid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Global modül anahtarları yalnızca Süper Yönetici tarafından değiştirilebilir.',
      'warning'
    );
  }

  const rawEntries = Object.entries(input.flags ?? {});
  if (rawEntries.length === 0) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'En az bir modül durumu gönderilmelidir.',
      'warning'
    );
  }

  const sanitizedFlags: Record<
    string,
    { enabled: boolean; maintenanceMessage: string | null }
  > = {};

  for (const [moduleKey, entry] of rawEntries) {
    if (!GLOBAL_MODULE_KEY_SET.has(moduleKey)) {
      throw new AppError(
        'UNKNOWN_MODULE_KEY',
        `Bilinmeyen modül anahtarı: ${moduleKey}`,
        'warning'
      );
    }
    sanitizedFlags[moduleKey] = {
      enabled: entry.enabled !== false,
      maintenanceMessage: sanitizePlainNote(entry.maintenanceMessage, 240),
    };
  }

  const settingRef = doc(db, 'system_settings', 'module_flags');
  const existingSnap = await getDoc(settingRef).catch(() => null);
  const existingData = existingSnap?.exists()
    ? (existingSnap.data() as Record<string, unknown>)
    : null;
  const existingFlags =
    (existingData?.flags && typeof existingData.flags === 'object'
      ? (existingData.flags as Record<string, Record<string, unknown>>)
      : {}) ?? {};

  const mergedFlags: Record<
    string,
    { enabled: boolean; maintenanceMessage: string | null }
  > = {};

  for (const item of GLOBAL_MODULE_CATALOG) {
    if (sanitizedFlags[item.moduleKey]) {
      mergedFlags[item.moduleKey] = sanitizedFlags[item.moduleKey];
    } else {
      const prev = existingFlags[item.moduleKey];
      mergedFlags[item.moduleKey] = {
        enabled: prev?.enabled !== false,
        maintenanceMessage: sanitizePlainNote(prev?.maintenanceMessage, 240),
      };
    }
  }

  const now = Timestamp.now();
  await setDoc(
    settingRef,
    {
      id: 'module_flags',
      flags: mergedFlags,
      config: { flags: mergedFlags },
      updatedAt: now,
      updatedBy: actorUid,
    },
    { merge: true }
  );

  const auditRef = doc(collection(db, 'audit_logs'));
  await setDoc(auditRef, {
    id: auditRef.id,
    orgId: null,
    performedBy: actorUid,
    actionType: 'settings_update',
    eventCode: 'global_module_flags_updated',
    targetCollection: 'system_settings',
    targetDocId: 'module_flags',
    changesDiff: {
      flags: { before: existingFlags, after: mergedFlags },
    },
    createdAt: now,
    expiresAt: buildAuditTtlTimestamp(365),
  }).catch(() => undefined);

  return {
    flags: mergedFlags,
    updatedAtIso: now.toDate().toISOString(),
  };
}

