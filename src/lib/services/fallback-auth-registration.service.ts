// FILE: src/lib/services/fallback-auth-registration.service.ts
import { deleteApp, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithCredential,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, firebaseConfig } from '@/lib/infra/firebase';
import { authStore } from '@/lib/stores/auth.store';
import {
  classifyConnectionCode,
  generateCodeCandidate,
} from '@/lib/utils/access-gate-rules';
import { AppError } from './error.service';
import type {
  CheckRegistrationAvailabilityInput,
  CheckRegistrationAvailabilityResult,
  CompleteStudentStep2ParentInput,
  CompleteStudentStep2ParentResult,
  CompleteStudentStep3OnboardingInput,
  CompleteStudentStep3OnboardingResult,
  DeferPhoneVerificationInput,
  DisconnectIndependentCoachResult,
  LinkGoogleStudentPasswordInput,
  RegisterEducatorApplicationInput,
  RegisterEducatorApplicationResult,
  RegisterStudentAccountInput,
  RegisterStudentAccountResult,
  ResolveAndConnectByCodeInput,
  ResolveAndConnectByCodeResult,
  ReviewCoachApprovalAdminInput,
  ReviewCoachApprovalAdminResult,
  SendWhatsAppOtpInput,
  SendWhatsAppOtpResult,
  UpdateCoachCustomCodeInput,
  UpdateCoachCustomCodeResult,
  VerifyWhatsAppOtpInput,
  VerifyWhatsAppOtpResult,
} from './functions-client.service';

const WIZARD_DRAFT_PREFIX = 'focuson_student_wizard_';
const OTP_VERIFIED_PREFIX = 'focuson_otp_verified_';
const PHONE_DEFERRED_PREFIX = 'focuson_phone_deferred_';

export interface StudentWizardDraft {
  firstName: string;
  lastName: string;
  phone: string | null;
  referredByCode: string | null;
  phoneVerified: boolean;
  phoneVerificationDeferred: boolean;
  step: 1 | 2 | 3;
}

export function readStudentWizardDraft(uid: string): StudentWizardDraft | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.sessionStorage.getItem(`${WIZARD_DRAFT_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as StudentWizardDraft;
  } catch {
    return null;
  }
}

export function writeStudentWizardDraft(
  uid: string,
  draft: StudentWizardDraft
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.sessionStorage.setItem(
      `${WIZARD_DRAFT_PREFIX}${uid}`,
      JSON.stringify(draft)
    );
  } catch {
    // sessionStorage erişimi engelliyse sessizce geç
  }
}

export function clearStudentWizardDraft(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.sessionStorage.removeItem(`${WIZARD_DRAFT_PREFIX}${uid}`);
  } catch {
    // sessionStorage erişimi engelliyse sessizce geç
  }
}

export function isLocalPhoneVerifiedOrDeferred(uid: string): {
  verified: boolean;
  deferred: boolean;
} {
  if (typeof window === 'undefined' || !uid) {
    return { verified: false, deferred: false };
  }
  try {
    const verified = Boolean(
      window.localStorage.getItem(`${OTP_VERIFIED_PREFIX}${uid}`)
    );
    const deferred = Boolean(
      window.localStorage.getItem(`${PHONE_DEFERRED_PREFIX}${uid}`)
    );
    return { verified, deferred };
  } catch {
    return { verified: false, deferred: false };
  }
}

async function postAuthApi<TResponse>(
  url: string,
  payload: unknown
): Promise<TResponse> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    const code =
      typeof data.errorCode === 'string' ? data.errorCode : 'AUTH_API_ERROR';
    const message =
      typeof data.message === 'string' ? data.message : 'İşlem başarısız oldu.';
    throw new AppError(code, message, 'warning');
  }
  return data as TResponse;
}

export async function fallbackCheckRegistrationAvailability(
  input: CheckRegistrationAvailabilityInput
): Promise<CheckRegistrationAvailabilityResult> {
  return postAuthApi<CheckRegistrationAvailabilityResult>(
    '/api/auth/otp/check-availability',
    input
  );
}

export async function fallbackSendWhatsAppOtp(
  input: SendWhatsAppOtpInput
): Promise<SendWhatsAppOtpResult> {
  return postAuthApi<SendWhatsAppOtpResult>('/api/auth/otp/send', input);
}

export async function fallbackVerifyWhatsAppOtp(
  input: VerifyWhatsAppOtpInput
): Promise<VerifyWhatsAppOtpResult> {
  const res = await postAuthApi<VerifyWhatsAppOtpResult>(
    '/api/auth/otp/verify',
    input
  );
  const currentUser = auth.currentUser;
  if (res.verified && currentUser) {
    try {
      window.localStorage.setItem(
        `${OTP_VERIFIED_PREFIX}${currentUser.uid}`,
        res.normalizedPhone
      );
      window.localStorage.removeItem(
        `${PHONE_DEFERRED_PREFIX}${currentUser.uid}`
      );
    } catch {
      // ignore storage errors
    }
    const existing = await getDoc(doc(db, 'users', currentUser.uid)).catch(
      () => null
    );
    if (existing?.exists()) {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        phone: res.normalizedPhone,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }
  return res;
}

export async function fallbackDeferPhoneVerification(
  _input: DeferPhoneVerificationInput
): Promise<{ deferred: boolean }> {
  const currentUser = auth.currentUser;
  if (currentUser && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${PHONE_DEFERRED_PREFIX}${currentUser.uid}`,
        '1'
      );
    } catch {
      // ignore
    }
  }
  return { deferred: true };
}

export async function fallbackRegisterStudentAccount(
  input: RegisterStudentAccountInput
): Promise<RegisterStudentAccountResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }

  const uid = currentUser.uid;
  const existingUserSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  if (existingUserSnap?.exists() && existingUserSnap.data()?.isDeleted !== true) {
    const data = existingUserSnap.data() ?? {};
    return {
      uid,
      onboardingCompleted: data.onboardingCompleted !== false,
      onboardingStep: Number(data.onboardingStep ?? 2),
      referralCode: String(data.referralCode ?? ''),
    };
  }

  const step: 1 | 2 = input.isGoogleFlow ? 1 : 2;
  const phoneVerified = Boolean(input.otpProofToken);
  if (phoneVerified && input.phone && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${OTP_VERIFIED_PREFIX}${uid}`, input.phone);
    } catch {
      // ignore
    }
  }
  if (input.phoneVerificationDeferred && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${PHONE_DEFERRED_PREFIX}${uid}`, '1');
    } catch {
      // ignore
    }
  }

  writeStudentWizardDraft(uid, {
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    phone: input.phone ?? null,
    referredByCode: input.referredByCode?.trim().toUpperCase() || null,
    phoneVerified,
    phoneVerificationDeferred: Boolean(input.phoneVerificationDeferred),
    step,
  });

  return {
    uid,
    onboardingCompleted: false,
    onboardingStep: step,
    referralCode: generateCodeCandidate('FOC', 6),
  };
}

export async function fallbackLinkGoogleStudentPassword(
  input: LinkGoogleStudentPasswordInput
): Promise<{ linked: boolean }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  if (input.password.length < 6) {
    throw new AppError('INVALID_ARGUMENT', 'Şifre en az 6 karakter olmalıdır.');
  }
  try {
    const cred = EmailAuthProvider.credential(currentUser.email, input.password);
    await linkWithCredential(currentUser, cred);
    return { linked: true };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code === 'auth/provider-already-linked') {
      return { linked: true };
    }
    throw new AppError(
      code || 'LINK_PASSWORD_FAILED',
      'E-posta şifresi bağlanamadı. Lütfen daha güçlü bir şifre deneyin.'
    );
  }
}

export async function fallbackCompleteStudentStep2Parent(
  input: CompleteStudentStep2ParentInput
): Promise<CompleteStudentStep2ParentResult> {
  const studentUser = auth.currentUser;
  if (!studentUser) {
    throw new AppError('UNAUTHENTICATED', 'Öğrenci oturumu bulunamadı.');
  }
  const studentUid = studentUser.uid;
  const parentEmail = input.email.trim().toLowerCase();
  if (!parentEmail || !parentEmail.includes('@')) {
    throw new AppError('INVALID_ARGUMENT', 'Geçerli bir veli e-posta adresi giriniz.');
  }
  if (parentEmail === (studentUser.email ?? '').toLowerCase()) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Veli e-postası öğrenci e-postası ile aynı olamaz.'
    );
  }
  if (input.password.length < 6) {
    throw new AppError('INVALID_ARGUMENT', 'Veli şifresi en az 6 karakter olmalıdır.');
  }

  const secondaryName = `parent-linker-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  const secondaryDb = initializeFirestore(
    secondaryApp,
    {},
    firebaseConfig.firestoreDatabaseId
  );

  let parentUid = '';
  let isExistingParent = false;

  try {
    try {
      const created = await createUserWithEmailAndPassword(
        secondaryAuth,
        parentEmail,
        input.password
      );
      parentUid = created.user.uid;
    } catch (err) {
      const errCode =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (errCode !== 'auth/email-already-in-use') {
        throw err;
      }
      isExistingParent = true;
      try {
        const signedIn = await signInWithEmailAndPassword(
          secondaryAuth,
          parentEmail,
          input.password
        );
        parentUid = signedIn.user.uid;
      } catch {
        throw new AppError(
          'INVALID_PARENT_PASSWORD',
          'Bu e-posta ile kayıtlı veli hesabı bulundu ancak girilen şifre hatalı.'
        );
      }
    }

    const parentRef = doc(secondaryDb, 'users', parentUid);
    const parentSnap = await getDoc(parentRef).catch(() => null);
    const draft = readStudentWizardDraft(studentUid);
    const now = Timestamp.now();

    if (!parentSnap?.exists()) {
      await setDoc(parentRef, {
        uid: parentUid,
        email: parentEmail,
        emailVerified: false,
        phone: input.phone?.trim() || null,
        phoneVerified: false,
        onboardingCompleted: true,
        onboardingStep: 3,
        approvalStatus: 'approved',
        username: null,
        firstName: input.firstName.trim().slice(0, 60),
        lastName: input.lastName.trim().slice(0, 60),
        avatarUrl: null,
        city: 'Aksaray',
        district: null,
        locale: 'tr',
        status: 'active',
        isDemo: false,
        demoExpiresAt: null,
        defaultOrgId: null,
        activeRoleContext: {
          roleId: 'parent',
          orgId: null,
          contextType: 'independent',
        },
        activeCourseOrgId: null,
        activeCoachId: null,
        activeCoachOrgId: null,
        activeCoachLinkId: null,
        studentProfile: null,
        xp: 0,
        streakInfo: { currentStreak: 0, longestStreak: 0, lastActiveDate: null },
        completedTours: {},
        referralCode: generateCodeCandidate('FOC', 6),
        referredByCode: null,
        isOnline: false,
        lastSeenAt: null,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      });
    }

    const linkId = `${parentUid}_${studentUid}`;
    const existingLinkSnap = await getDoc(
      doc(secondaryDb, 'family_links', linkId)
    ).catch(() => null);

    if (!existingLinkSnap?.exists()) {
      await setDoc(doc(secondaryDb, 'family_links', linkId), {
        id: linkId,
        parentUserId: parentUid,
        studentUserId: studentUid,
        orgId: null,
        relationType: input.relationType,
        status: 'pending',
        kvkkConsent: {
          accepted: true,
          acceptedAt: new Date().toISOString().slice(0, 10),
          policyVersion: 'v1',
        },
        permissions: {
          canViewExams: true,
          canViewPrograms: true,
          canViewPsychologyReports: false,
          canViewTurnstileLogs: true,
          canManagePayments: true,
        },
        studentSnapshot: {
          uid: studentUid,
          firstName: draft?.firstName ?? '',
          lastName: draft?.lastName ?? '',
          fullName: `${draft?.firstName ?? ''} ${draft?.lastName ?? ''}`.trim(),
          email: studentUser.email ?? '',
          phone: draft?.phone ?? null,
          avatarUrl: studentUser.photoURL ?? null,
          city: 'Aksaray',
          gradeId: null,
        },
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      });
    }

    await firebaseSignOut(secondaryAuth).catch(() => {});

    // Öğrenci kendi oturumuyla family_link'i anında 'active' yapar (firestore.rules line 810 uyumlu)
    await updateDoc(doc(db, 'family_links', linkId), {
      status: 'active',
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    if (draft) {
      writeStudentWizardDraft(studentUid, { ...draft, step: 3 });
    }

    return {
      parentUid,
      linkId,
      isExistingParent,
    };
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function fallbackResolveAndConnectByCode(
  input: ResolveAndConnectByCodeInput
): Promise<ResolveAndConnectByCodeResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const parsed = classifyConnectionCode(input.code);
  if (!parsed.isValidFormat) {
    throw new AppError('INVALID_ARGUMENT', 'Geçerli bir bağlantı kodu giriniz.');
  }
  if (parsed.kind === 'focus') {
    return {
      connected: true,
      targetType: 'focus',
      targetId: null,
      targetName: 'FocusON Akademi Bağımsız',
    };
  }

  const uid = currentUser.uid;
  const studentSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  const studentData = studentSnap?.exists()
    ? (studentSnap.data() as Record<string, unknown>)
    : {};
  const activeCourseOrgId =
    typeof studentData.activeCourseOrgId === 'string' &&
    studentData.activeCourseOrgId.trim()
      ? studentData.activeCourseOrgId.trim()
      : null;
  const activeCoachOrgId =
    typeof studentData.activeCoachOrgId === 'string' &&
    studentData.activeCoachOrgId.trim()
      ? studentData.activeCoachOrgId.trim()
      : null;

  // 1) Kurumsal Dış Koçluk Kodu (KKOC-... / EXTCOACH-...)
  if (parsed.kind === 'external_org_coaching') {
    const extOrgSnap = await getDocs(
      query(
        collection(db, 'organizations'),
        where('externalCoachingCode', '==', parsed.normalized),
        where('isDeleted', '==', false),
        limit(1)
      )
    ).catch(() => null);
    if (!extOrgSnap || extOrgSnap.empty) {
      throw new AppError(
        'CONNECTION_CODE_NOT_FOUND',
        'Girilen kurumsal dış koçluk kodu ile eşleşen aktif bir kurum bulunamadı.'
      );
    }
    const orgDoc = extOrgSnap.docs[0];
    const orgId = orgDoc.id;
    const org = orgDoc.data() as Record<string, unknown>;
    if (org.allowExternalCoachingSales === false) {
      throw new AppError(
        'ORG_EXTERNAL_COACHING_DISABLED',
        'Bu kurum şu anda dış koçluk kaydı kabul etmiyor.'
      );
    }
    if (activeCourseOrgId && activeCourseOrgId !== orgId) {
      const courseOrgSnap = await getDoc(doc(db, 'organizations', activeCourseOrgId)).catch(
        () => null
      );
      const uiPolicy = (courseOrgSnap?.data()?.uiPolicy ?? {}) as Record<string, unknown>;
      if (uiPolicy.blockExternalCoachingCodes === true) {
        throw new AppError(
          'EXTERNAL_COACHING_BLOCKED_BY_ORG',
          'Kayıtlı olduğunuz eğitim kurumu dış koçluk kodu kullanımını kapatmıştır.'
        );
      }
    }
    const now = Timestamp.now();
    const defaultCoachId =
      typeof org.externalCoachingDefaultCoachId === 'string' &&
      org.externalCoachingDefaultCoachId.trim()
        ? org.externalCoachingDefaultCoachId.trim()
        : null;
    const nextLinkId = defaultCoachId
      ? `${uid}_${defaultCoachId}_coach_${orgId}`
      : null;
    const batch = writeBatch(db);
    const memId = `${orgId}_${uid}`;
    batch.set(
      doc(db, 'memberships', memId),
      {
        id: memId,
        orgId,
        orgType: String(org.orgType ?? 'institution'),
        userId: uid,
        roleId: 'student',
        membershipScope: activeCourseOrgId === orgId ? 'full_course' : 'coaching_only',
        secondaryRoleIds: [],
        branchId: null,
        classId: null,
        permissionOverrides: { grant: [], revoke: [] },
        status: 'active',
        isDemo: false,
        expiresAt: null,
        joinedAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      },
      { merge: true }
    );
    batch.update(doc(db, 'users', uid), {
      activeCoachId: defaultCoachId,
      activeCoachOrgId: orgId,
      activeCoachLinkId: nextLinkId,
      updatedAt: now,
    });
    await batch.commit();
    return {
      connected: true,
      targetType: 'external_org_coaching',
      targetId: orgId,
      targetName: String(org.name ?? orgId),
      awaitingCoachAssignment: !defaultCoachId,
    };
  }

  // 2) Koç / Özel Ders Hocası Kodu
  const providerSnap = await getDocs(
    query(
      collection(db, 'provider_profiles'),
      where('coachCode', '==', parsed.normalized),
      where('isDeleted', '==', false),
      limit(1)
    )
  ).catch(() => null);

  if (providerSnap && !providerSnap.empty) {
    const ppDoc = providerSnap.docs[0];
    const pp = ppDoc.data() as Record<string, unknown>;
    const providerId = ppDoc.id;
    if (providerId === uid) {
      throw new AppError('INVALID_ARGUMENT', 'Kendi kodunuzla bağlanamazsınız.');
    }

    const isTutor =
      parsed.kind === 'tutor' ||
      (Array.isArray(pp.providerRoles) &&
        pp.providerRoles.includes('private_tutor') &&
        !pp.providerRoles.includes('coach'));
    const providerRole = isTutor ? 'private_tutor' : 'coach';

    if (providerRole === 'coach') {
      if (activeCourseOrgId) {
        const courseOrgSnap = await getDoc(doc(db, 'organizations', activeCourseOrgId)).catch(
          () => null
        );
        const uiPolicy = (courseOrgSnap?.data()?.uiPolicy ?? {}) as Record<string, unknown>;
        if (uiPolicy.blockExternalCoachingCodes === true) {
          throw new AppError(
            'EXTERNAL_COACHING_BLOCKED_BY_ORG',
            'Kayıtlı olduğunuz eğitim kurumu dış koçluk kodu kullanımını kapatmıştır.'
          );
        }
      }
      const affiliatedOrgIds = Array.isArray(pp.affiliatedOrgIds)
        ? pp.affiliatedOrgIds.filter((x): x is string => typeof x === 'string')
        : [];
      for (const orgIdToCheck of [activeCourseOrgId, activeCoachOrgId]) {
        if (!orgIdToCheck || !affiliatedOrgIds.includes(orgIdToCheck)) continue;
        const orgSnap = await getDoc(doc(db, 'organizations', orgIdToCheck)).catch(() => null);
        if (orgSnap?.exists() && orgSnap.data()?.antiPoachingEnabled === true) {
          throw new AppError(
            'ANTI_POACHING_BLOCKED',
            'Kayıtlı olduğunuz kurumun eğitimcisine bağımsız kanaldan bağlanamazsınız.'
          );
        }
      }
    }

    const linkId = `${uid}_${providerId}_${providerRole}_independent`;
    const studentProfile = authStore.getState().profile;
    const now = Timestamp.now();
    const resolvedProviderName =
      (typeof pp.displayName === 'string' && pp.displayName.trim()) ||
      (typeof pp.headline === 'string' && pp.headline.trim()) ||
      null;

    await setDoc(
      doc(db, 'student_provider_links', linkId),
      {
        id: linkId,
        studentId: uid,
        providerId,
        providerRole,
        contextType: 'independent',
        orgId: null,
        subjectIds: [],
        requestSource: 'provider_invite',
        requestMessage: `Kod ile eşleşme (${parsed.normalized})`,
        billingModel:
          providerRole === 'coach' ? 'prepaid_28d_per_student' : 'provider_quota_slot',
        prepaidTierCode: null,
        accessStatus: 'pending_approval',
        currentPeriodStart: null,
        currentPeriodEnd: null,
        gracePeriodEnd: null,
        lockedAt: null,
        lockedFeatures: [],
        lastPrepaidDeductionTxId: null,
        permissions: {
          canViewAllExams: true,
          canViewPsychometrics: true,
          canAssignTasks: true,
          canViewOtherTutorsTasks: true,
        },
        studentSnapshot: {
          uid,
          firstName: studentProfile?.firstName ?? '',
          lastName: studentProfile?.lastName ?? '',
          fullName: `${studentProfile?.firstName ?? ''} ${studentProfile?.lastName ?? ''}`.trim(),
          email: studentProfile?.email ?? currentUser.email ?? '',
          phone: studentProfile?.phone ?? null,
          avatarUrl: studentProfile?.avatarUrl ?? null,
          city: studentProfile?.city ?? 'Aksaray',
          gradeId: studentProfile?.studentProfile?.gradeId ?? null,
        },
        providerSnapshot: {
          uid: providerId,
          ...(resolvedProviderName ? { fullName: resolvedProviderName } : {}),
          avatarUrl: typeof pp.avatarUrl === 'string' ? pp.avatarUrl : null,
          headline: typeof pp.headline === 'string' ? pp.headline : null,
          city: typeof pp.city === 'string' ? pp.city : 'Aksaray',
          providerRole,
          orgId: null,
          orgName: null,
        },
        startedAt: null,
        endedAt: null,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      },
      { merge: true }
    );

    return {
      connected: true,
      targetType: providerRole === 'coach' ? 'coach' : 'tutor',
      targetId: providerId,
      targetName: resolvedProviderName || parsed.normalized,
    };
  }

  throw new AppError(
    'CONNECTION_CODE_NOT_FOUND',
    'Girilen bağlantı kodu ile eşleşen aktif bir koç, kurum veya eğitimci bulunamadı.'
  );
}

export async function fallbackCompleteStudentStep3Onboarding(
  input: CompleteStudentStep3OnboardingInput
): Promise<CompleteStudentStep3OnboardingResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const uid = currentUser.uid;
  const draft = readStudentWizardDraft(uid);
  const existingSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  const now = Timestamp.now();

  if (!existingSnap?.exists()) {
    const batch = writeBatch(db);
    const referralCode = generateCodeCandidate('FOC', 6);
    batch.set(doc(db, 'users', uid), {
      uid,
      email: (currentUser.email || `${uid}@focuson.local`).toLowerCase(),
      emailVerified: Boolean(currentUser.emailVerified),
      phone: draft?.phone ?? null,
      phoneVerified: false,
      phoneVerificationDeferred: Boolean(draft?.phoneVerificationDeferred),
      onboardingCompleted: true,
      onboardingStep: 3,
      approvalStatus: 'approved',
      username: null,
      firstName: (draft?.firstName || 'Öğrenci').slice(0, 60),
      lastName: (draft?.lastName || 'Üye').slice(0, 60),
      avatarUrl: currentUser.photoURL ?? null,
      city: input.city?.trim() || 'Aksaray',
      district: input.district?.trim() || null,
      locale: 'tr',
      status: 'active',
      isDemo: false,
      demoExpiresAt: null,
      defaultOrgId: null,
      activeRoleContext: {
        roleId: 'student',
        orgId: null,
        contextType: 'independent',
      },
      activeCourseOrgId: null,
      activeCoachId: null,
      activeCoachOrgId: null,
      activeCoachLinkId: null,
      studentProfile: {
        gradeId: input.gradeId,
        trackId: input.trackId ?? null,
        branchCode: input.branchCode ?? null,
        curriculumVersion: input.curriculumVersion ?? null,
        targetExamLevelIds: input.targetExamLevelIds ?? [],
        targetUniversity: input.targetUniversity?.trim() || null,
        targetDepartment: null,
        targetScore: null,
        schoolName: null,
        examType: null,
        birthYear: null,
      },
      xp: 0,
      streakInfo: { currentStreak: 0, longestStreak: 0, lastActiveDate: null },
      completedTours: {},
      referralCode,
      referredByCode: draft?.referredByCode ?? null,
      isOnline: true,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });

    const subId = `sub_student_${uid}`;
    batch.set(doc(db, 'subscriptions', subId), {
      id: subId,
      subscriberType: 'student_entitlement',
      billingType: 'sponsored_free',
      userId: uid,
      orgId: null,
      planCode: 'student_free',
      status: 'active',
      activeStudentQuota: 0,
      productQuota: 0,
      seatQuota: 0,
      aiQuestionQuota: 20,
      aiQuestionUsed: 0,
      autoRenew: true,
      startsAt: now,
      endsAt: Timestamp.fromMillis(now.toMillis() + 3650 * 86_400_000),
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'wallets', uid), {
      id: uid,
      ownerType: 'user',
      ownerUserId: uid,
      ownerOrgId: null,
      cashBalance: 0,
      bonusBalance: 0,
      currency: 'TRY',
      updatedAt: now,
    });

    await batch.commit();
  }

  let connection: ResolveAndConnectByCodeResult = {
    connected: false,
    targetType: 'none',
    targetId: null,
    targetName: null,
  };
  if (input.connectionCode?.trim()) {
    try {
      connection = await fallbackResolveAndConnectByCode({
        code: input.connectionCode.trim(),
      });
    } catch {
      // Geçersiz kod girildiyse kurulumu kilitleme; kullanıcı profilden tekrar girebilir
    }
  }

  clearStudentWizardDraft(uid);
  return {
    completed: true,
    defaultRoute: '/ogrenci/ozet',
    connection,
  };
}

export async function fallbackDisconnectStudentCoachingOrOrg(input: {
  target: 'coaching' | 'course_org';
  reason?: string | null;
}): Promise<{ disconnected: boolean; target: 'coaching' | 'course_org' }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const uid = currentUser.uid;
  const profile = authStore.getState().profile;
  const activeCourseOrgId = profile?.activeCourseOrgId?.trim() || null;
  const activeCoachOrgId = profile?.activeCoachOrgId?.trim() || null;
  const activeLinkId = profile?.activeCoachLinkId?.trim() || null;

  if (input.target === 'coaching') {
    if (activeCoachOrgId && activeCoachOrgId === activeCourseOrgId) {
      throw new AppError(
        'ORG_MANAGED_COACH_CANNOT_SELF_DISCONNECT',
        'Kurum içi koçluk atamanızı yalnızca kurum yöneticiniz değiştirebilir.'
      );
    }
    const batch = writeBatch(db);
    if (activeLinkId) {
      batch.update(doc(db, 'student_provider_links', activeLinkId), {
        accessStatus: 'ended_by_student',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (activeCoachOrgId && activeCoachOrgId !== activeCourseOrgId) {
      batch.set(
        doc(db, 'memberships', `${activeCoachOrgId}_${uid}`),
        { status: 'inactive', updatedAt: serverTimestamp() },
        { merge: true }
      );
    }
    batch.update(doc(db, 'users', uid), {
      activeCoachId: null,
      activeCoachOrgId: null,
      activeCoachLinkId: null,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { disconnected: true, target: 'coaching' };
  }

  if (!activeCourseOrgId) {
    return { disconnected: false, target: 'course_org' };
  }
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'memberships', `${activeCourseOrgId}_${uid}`),
    { status: 'inactive', updatedAt: serverTimestamp() },
    { merge: true }
  );
  const userPatch: Record<string, unknown> = {
    activeCourseOrgId: null,
    updatedAt: serverTimestamp(),
  };
  if (activeCoachOrgId === activeCourseOrgId) {
    if (activeLinkId) {
      batch.update(doc(db, 'student_provider_links', activeLinkId), {
        accessStatus: 'ended_by_student',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    userPatch.activeCoachId = null;
    userPatch.activeCoachOrgId = null;
    userPatch.activeCoachLinkId = null;
  }
  batch.update(doc(db, 'users', uid), userPatch);
  await batch.commit();
  return { disconnected: true, target: 'course_org' };
}

export async function fallbackGenerateOrUpdateOrgExternalCoachingCode(input: {
  orgId: string;
  regenerateCode?: boolean;
  allowExternalCoachingSales?: boolean;
  externalCoachingDefaultCoachId?: string | null;
  blockExternalCoachingCodes?: boolean;
}): Promise<{
  orgId: string;
  externalCoachingCode: string | null;
  allowExternalCoachingSales: boolean;
  externalCoachingDefaultCoachId: string | null;
  blockExternalCoachingCodes: boolean;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const orgRef = doc(db, 'organizations', input.orgId);
  const orgSnap = await getDoc(orgRef);
  if (!orgSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Kurum kaydı bulunamadı.');
  }
  const orgData = orgSnap.data() as Record<string, unknown>;
  const existingCode =
    typeof orgData.externalCoachingCode === 'string' &&
    orgData.externalCoachingCode.trim()
      ? orgData.externalCoachingCode.trim()
      : null;
  const allowExternalCoachingSales =
    typeof input.allowExternalCoachingSales === 'boolean'
      ? input.allowExternalCoachingSales
      : orgData.allowExternalCoachingSales !== false;
  const nextCode =
    input.regenerateCode || (!existingCode && allowExternalCoachingSales)
      ? generateCodeCandidate('KKOC', 6)
      : existingCode;
  const defaultCoachId =
    input.externalCoachingDefaultCoachId === undefined
      ? (typeof orgData.externalCoachingDefaultCoachId === 'string'
          ? orgData.externalCoachingDefaultCoachId
          : null)
      : input.externalCoachingDefaultCoachId;
  const currentUiPolicy = (orgData.uiPolicy ?? {}) as Record<string, unknown>;
  const blockExternalCoachingCodes =
    typeof input.blockExternalCoachingCodes === 'boolean'
      ? input.blockExternalCoachingCodes
      : currentUiPolicy.blockExternalCoachingCodes === true;

  await setDoc(
    orgRef,
    {
      externalCoachingCode: nextCode,
      allowExternalCoachingSales,
      externalCoachingDefaultCoachId: defaultCoachId,
      uiPolicy: {
        ...currentUiPolicy,
        blockExternalCoachingCodes,
      },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return {
    orgId: input.orgId,
    externalCoachingCode: nextCode,
    allowExternalCoachingSales,
    externalCoachingDefaultCoachId: defaultCoachId,
    blockExternalCoachingCodes,
  };
}

export async function fallbackDisconnectIndependentCoach(): Promise<DisconnectIndependentCoachResult> {
  const res = await fallbackDisconnectStudentCoachingOrOrg({
    target: 'coaching',
  });
  return { disconnected: res.disconnected };
}

export async function fallbackRegisterEducatorApplication(
  input: RegisterEducatorApplicationInput
): Promise<RegisterEducatorApplicationResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const uid = currentUser.uid;
  const existing = await getDoc(doc(db, 'users', uid)).catch(() => null);
  if (existing?.exists() && existing.data()?.isDeleted !== true) {
    const data = existing.data() ?? {};
    const ppSnap = await getDoc(doc(db, 'provider_profiles', uid)).catch(() => null);
    return {
      uid,
      approvalStatus: String(data.approvalStatus ?? 'pending'),
      coachCode: String(ppSnap?.data()?.coachCode ?? ''),
      referralCode: String(data.referralCode ?? ''),
      welcomeBonusGranted: true,
    };
  }

  const selectedRole =
    input.selectedRole === 'private_tutor' ? 'private_tutor' : 'coach';
  const coachCode = generateCodeCandidate(
    selectedRole === 'private_tutor' ? 'DERS' : 'KOC',
    6
  );
  const referralCode = generateCodeCandidate('FOC', 6);
  const cleanFirst = (input.firstName?.trim() || 'Eğitimci').slice(0, 60);
  const cleanLast = (input.lastName?.trim() || 'Üye').slice(0, 60);
  const rawCity = input.city?.trim() || 'Aksaray';
  const cleanCity = (rawCity.length >= 2 ? rawCity : 'Aksaray').slice(0, 64);
  const cleanDistrict = input.district?.trim()
    ? input.district.trim().slice(0, 64)
    : null;
  const cleanPhone = input.phone?.trim()
    ? input.phone.trim().slice(0, 32)
    : null;
  const cleanHeadline = input.headline?.trim()
    ? input.headline.trim().slice(0, 180)
    : null;
  const cleanAvatarUrl =
    currentUser.photoURL && currentUser.photoURL.length <= 512
      ? currentUser.photoURL
      : null;
  const now = Timestamp.now();

  const [existingProviderSnap, existingWalletSnap] = await Promise.all([
    getDoc(doc(db, 'provider_profiles', uid)).catch(() => null),
    getDoc(doc(db, 'wallets', uid)).catch(() => null),
  ]);

  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid), {
    uid,
    email: (currentUser.email || `${uid}@focuson.local`)
      .toLowerCase()
      .slice(0, 254),
    emailVerified: Boolean(currentUser.emailVerified),
    phone: cleanPhone,
    phoneVerified: false,
    phoneVerificationDeferred: Boolean(input.phoneVerificationDeferred),
    onboardingCompleted: true,
    onboardingStep: 3,
    approvalStatus: 'pending',
    username: null,
    firstName: cleanFirst,
    lastName: cleanLast,
    avatarUrl: cleanAvatarUrl,
    city: cleanCity,
    district: cleanDistrict,
    locale: 'tr',
    status: 'pending_approval',
    isDemo: false,
    demoExpiresAt: null,
    defaultOrgId: null,
    activeRoleContext: {
      roleId: selectedRole,
      orgId: null,
      contextType: 'independent',
    },
    activeCourseOrgId: null,
    activeCoachId: null,
    activeCoachOrgId: null,
    activeCoachLinkId: null,
    studentProfile: null,
    xp: 0,
    streakInfo: { currentStreak: 0, longestStreak: 0, lastActiveDate: null },
    completedTours: {},
    referralCode,
    referredByCode: input.referredByCoachCode?.trim().toUpperCase() || null,
    isOnline: true,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  if (!existingProviderSnap?.exists()) {
    const providerDisplayName = `${cleanFirst} ${cleanLast}`.trim().slice(0, 120);
    batch.set(doc(db, 'provider_profiles', uid), {
      id: uid,
      userId: uid,
      displayName: providerDisplayName || null,
      avatarUrl: cleanAvatarUrl,
      coachCode,
      schedulingMode: 'flexible',
      welcomeGiftGranted: true,
      providerRoles: [selectedRole],
      city: cleanCity,
      district: cleanDistrict,
      deliveryModes:
        input.deliveryModes && input.deliveryModes.length > 0
          ? input.deliveryModes.slice(0, 5)
          : ['online'],
      subjectIds: [],
      levelIds: [],
      headline: cleanHeadline,
      bio: null,
      experienceYears: 0,
      displayHourlyRate: null,
      displayMonthlyCoachingFee: null,
      affiliatedOrgIds: [],
      isVerified: false,
      isDiscoverable: false,
      acceptingNewStudents: true,
      maxStudentCapacity: 20,
      activeStudentCount: 0,
      avgRating: 0,
      reviewCount: 0,
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
    });
  }

  if (!existingWalletSnap?.exists()) {
    batch.set(doc(db, 'wallets', uid), {
      id: uid,
      ownerType: 'user',
      ownerUserId: uid,
      ownerOrgId: null,
      cashBalance: 0,
      bonusBalance: 1500,
      currency: 'TRY',
      updatedAt: now,
    });

    const txId = `welcome_bonus_1500_${uid}`;
    batch.set(doc(db, 'wallet_transactions', txId), {
      id: txId,
      walletId: uid,
      coachId: uid,
      studentId: 'SYSTEM',
      type: 'DEPOSIT',
      transactionType: 'welcome_bonus_1500',
      balanceBucket: 'bonus',
      amount: 1500,
      balanceAfter: 1500,
      referenceType: 'referral',
      referenceId: uid,
      description: 'Eğitimci / Koç Hoş Geldin Hediyesi (+1.500 TL Bonus)',
      createdAt: now,
    });
  }

  await batch.commit();
  return {
    uid,
    approvalStatus: 'pending',
    coachCode:
      typeof existingProviderSnap?.data()?.coachCode === 'string' &&
      existingProviderSnap.data()?.coachCode
        ? String(existingProviderSnap.data()?.coachCode)
        : coachCode,
    referralCode,
    welcomeBonusGranted: true,
  };
}

export async function fallbackReviewCoachApprovalAdmin(
  input: ReviewCoachApprovalAdminInput
): Promise<ReviewCoachApprovalAdminResult> {
  const isApproved = input.decision === 'approved';
  const targetUserSnap = await getDoc(doc(db, 'users', input.targetUid)).catch(
    () => null
  );
  const targetUserData = (targetUserSnap?.data() ?? {}) as Record<string, unknown>;
  const fullName = [targetUserData.firstName, targetUserData.lastName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim();
  const avatarUrl =
    typeof targetUserData.avatarUrl === 'string' && targetUserData.avatarUrl.trim()
      ? targetUserData.avatarUrl.trim()
      : null;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', input.targetUid), {
    approvalStatus: input.decision,
    status: isApproved ? 'active' : 'suspended',
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'provider_profiles', input.targetUid),
    {
      ...(fullName ? { displayName: fullName.slice(0, 120) } : {}),
      ...(avatarUrl ? { avatarUrl: avatarUrl.slice(0, 512) } : {}),
      isVerified: isApproved,
      isDiscoverable: isApproved,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await batch.commit();
  return { targetUid: input.targetUid, decision: input.decision };
}

export async function fallbackUpdateCoachCustomCode(
  input: UpdateCoachCustomCodeInput
): Promise<UpdateCoachCustomCodeResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('UNAUTHENTICATED', 'Oturum doğrulaması gereklidir.');
  }
  const uid = currentUser.uid;
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  let finalCode: string | null = null;

  if (input.coachCode?.trim()) {
    const normalized = input.coachCode.trim().toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{4,24}$/.test(normalized)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kod 4-24 karakter uzunluğunda yalnızca büyük harf, rakam, "-" veya "_" içerebilir.'
      );
    }
    const existing = await getDocs(
      query(
        collection(db, 'provider_profiles'),
        where('coachCode', '==', normalized),
        where('isDeleted', '==', false),
        limit(1)
      )
    ).catch(() => null);
    if (existing && !existing.empty && existing.docs[0].id !== uid) {
      throw new AppError(
        'COACH_CODE_TAKEN',
        'Bu koç/davet kodu başka bir eğitimci tarafından kullanılıyor.'
      );
    }
    patch.coachCode = normalized;
    finalCode = normalized;
  }

  if (input.schedulingMode) {
    patch.schedulingMode = input.schedulingMode;
  }

  await setDoc(doc(db, 'provider_profiles', uid), patch, { merge: true });
  return {
    coachCode: finalCode,
    schedulingMode: input.schedulingMode ?? null,
  };
}
