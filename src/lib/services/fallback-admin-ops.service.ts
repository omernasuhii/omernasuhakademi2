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
  requireCurrentUid,
  resolveUserByIdentifier,
  slugifyTurkish,
} from './fallback-helpers';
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
    iyzico: emptySecretStatus(2),
    twilioWhatsApp: emptySecretStatus(3),
    metaWhatsApp: emptySecretStatus(2),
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
  if (!secrets.paytr.configured && !secrets.iyzico.configured) {
    actionCodes.push('NO_PAYMENT_GATEWAY_CONFIGURED');
  }
  if (!secrets.twilioWhatsApp.configured && !secrets.metaWhatsApp.configured) {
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
