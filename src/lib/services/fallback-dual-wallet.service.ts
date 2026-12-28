// FILE: src/lib/services/fallback-dual-wallet.service.ts
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import { AppError } from '@/lib/services/error.service';
import { dualWalletBillingService } from '@/lib/services/dual-wallet-billing.service';
import {
  buildEntitlementSnapshotFromPackage,
  calculateFeaturePackageMinDeduction,
  calculateStudentPackagePricing,
  DEFAULT_SUBSCRIPTION_TEMPLATES,
  isSubscriptionActive,
  resolveEffectiveDeductionParams,
  type CoachPricingOverrides,
  type PackageFeatureFlags,
  type PackageFeatureQuotas,
  type SubscriptionPackageDefinition,
  type SubscriptionTemplateKey,
} from '@/lib/utils/dual-wallet-pricing';
import type {
  AdminDepositCoachSystemBalanceInput,
  AdminDepositCoachSystemBalanceResult,
  AdminUpdateCoachPricingOverridesInput,
  AutoRenewalOutcomeResult,
  CoachDepositStudentWalletInput,
  CoachDepositStudentWalletResult,
  CoachUpsertPackageOrDiscountInput,
  PurchaseOrUpgradeStudentSubscriptionInput,
  PurchaseOrUpgradeStudentSubscriptionResult,
  StartStudentFreeTrialResult,
  SubscriptionRemindersSummaryResult,
} from './functions-client.service';

const DAY_MS = 24 * 60 * 60 * 1000;

function requireAuthUid(): string {
  const uid = auth.currentUser?.uid?.trim();
  if (!uid) {
    throw new AppError('UNAUTHENTICATED', 'Bu işlem için oturum açmanız gerekir.', 'warning');
  }
  return uid;
}

function buildTtlTimestamp(days: number): Timestamp {
  return Timestamp.fromMillis(Date.now() + days * DAY_MS);
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function extractOverrides(userData: Record<string, unknown> | undefined): CoachPricingOverrides {
  return {
    specialDeductionRate:
      typeof userData?.specialDeductionRate === 'number'
        ? userData.specialDeductionRate
        : null,
    specialMinDeductionBronze:
      typeof userData?.specialMinDeductionBronze === 'number'
        ? userData.specialMinDeductionBronze
        : null,
    specialMinDeductionSilver:
      typeof userData?.specialMinDeductionSilver === 'number'
        ? userData.specialMinDeductionSilver
        : null,
    specialMinDeductionGold:
      typeof userData?.specialMinDeductionGold === 'number'
        ? userData.specialMinDeductionGold
        : null,
  };
}

function readCoachBalances(
  walletData: Record<string, unknown> | undefined,
  coachUserData: Record<string, unknown> | undefined
): { cashBalance: number; bonusBalance: number; totalSystemBalance: number } {
  const cash = Number(walletData?.cashBalance ?? 0) || 0;
  const bonus = Number(walletData?.bonusBalance ?? 0) || 0;
  if (walletData && (typeof walletData.cashBalance === 'number' || typeof walletData.bonusBalance === 'number')) {
    return {
      cashBalance: roundMoney(Math.max(0, cash)),
      bonusBalance: roundMoney(Math.max(0, bonus)),
      totalSystemBalance: roundMoney(Math.max(0, cash + bonus)),
    };
  }
  const sys = Math.max(0, Number(coachUserData?.systemBalance ?? 0) || 0);
  return {
    cashBalance: roundMoney(sys),
    bonusBalance: 0,
    totalSystemBalance: roundMoney(sys),
  };
}

function deductFromCoachBuckets(
  cashBalance: number,
  bonusBalance: number,
  amount: number
): { nextCash: number; nextBonus: number; nextTotal: number } {
  const cashUsed = Math.min(cashBalance, amount);
  const bonusUsed = Math.max(0, amount - cashUsed);
  const nextCash = roundMoney(Math.max(0, cashBalance - cashUsed));
  const nextBonus = roundMoney(Math.max(0, bonusBalance - bonusUsed));
  return {
    nextCash,
    nextBonus,
    nextTotal: roundMoney(nextCash + nextBonus),
  };
}

export async function fallbackAdminDepositCoachSystemBalance(
  input: AdminDepositCoachSystemBalanceInput
): Promise<AdminDepositCoachSystemBalanceResult> {
  const actorUid = requireAuthUid();
  const coachId = input.coachId.trim();
  const amount = roundMoney(Number(input.amount));
  const bucket = input.bucket === 'bonus' ? 'bonus' : 'cash';
  const note = (input.note ?? '').trim().slice(0, 240);

  if (!coachId || !Number.isFinite(amount) || amount <= 0 || amount > 500000) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Geçerli bir koç ve 0 ile 500.000 TL arası tutar giriniz.',
      'warning'
    );
  }

  const coachUserRef = doc(db, 'users', coachId);
  const coachWalletRef = doc(db, 'wallets', coachId);

  return runTransaction(db, async (tx) => {
    const [uSnap, wSnap] = await Promise.all([
      tx.get(coachUserRef),
      tx.get(coachWalletRef),
    ]);
    if (!uSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Koç kullanıcı kaydı bulunamadı.', 'warning');
    }
    const uData = uSnap.data() as Record<string, unknown>;
    const balances = readCoachBalances(
      wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : undefined,
      uData
    );

    const nextCash = bucket === 'cash' ? roundMoney(balances.cashBalance + amount) : balances.cashBalance;
    const nextBonus = bucket === 'bonus' ? roundMoney(balances.bonusBalance + amount) : balances.bonusBalance;
    const nextTotal = roundMoney(nextCash + nextBonus);
    const nowTs = Timestamp.now();

    if (wSnap.exists()) {
      tx.update(coachWalletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: nowTs,
      });
    } else {
      tx.set(coachWalletRef, {
        id: coachId,
        ownerType: 'user',
        ownerUserId: coachId,
        ownerOrgId: null,
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        currency: 'TRY',
        updatedAt: nowTs,
      });
    }

    tx.update(coachUserRef, {
      systemBalance: nextTotal,
      updatedAt: nowTs,
    });

    const txRef = doc(collection(db, 'wallet_transactions'));
    tx.set(txRef, {
      id: txRef.id,
      walletId: coachId,
      coachId,
      studentId: 'SYSTEM',
      type: 'DEPOSIT',
      transactionType: 'admin_system_deposit',
      balanceBucket: bucket,
      amount,
      balanceAfter: nextTotal,
      coachBalanceAfter: nextTotal,
      referenceType: 'admin_deposit',
      referenceId: coachId,
      description: note || 'Yönetici tarafından sistem bakiyesi yüklemesi',
      createdAt: nowTs,
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: actorUid,
      actionType: 'admin_coach_system_deposit',
      targetCollection: 'wallets',
      targetDocId: coachId,
      changesDiff: {
        systemBalance: { before: balances.totalSystemBalance, after: nextTotal },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(365),
    });

    return {
      coachId,
      newSystemBalance: nextTotal,
      cashBalance: nextCash,
      bonusBalance: nextBonus,
      transactionId: txRef.id,
    };
  });
}

export async function fallbackAdminUpdateCoachPricingOverrides(
  input: AdminUpdateCoachPricingOverridesInput
): Promise<AdminUpdateCoachPricingOverridesInput> {
  const actorUid = requireAuthUid();
  const coachId = input.coachId.trim();
  if (!coachId) {
    throw new AppError('INVALID_ARGUMENT', 'Koç seçilmelidir.', 'warning');
  }

  const nowTs = Timestamp.now();
  await updateDoc(doc(db, 'users', coachId), {
    specialDeductionRate: input.specialDeductionRate,
    specialMinDeductionBronze: input.specialMinDeductionBronze,
    specialMinDeductionSilver: input.specialMinDeductionSilver,
    specialMinDeductionGold: input.specialMinDeductionGold,
    updatedAt: nowTs,
  });

  const auditRef = doc(collection(db, 'audit_logs'));
  await runTransaction(db, async (tx) => {
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: actorUid,
      actionType: 'admin_coach_pricing_overrides',
      targetCollection: 'users',
      targetDocId: coachId,
      changesDiff: {
        specialDeductionRate: { after: input.specialDeductionRate },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(365),
    });
  }).catch(() => undefined);

  return input;
}

export async function fallbackCoachDepositStudentWallet(
  input: CoachDepositStudentWalletInput
): Promise<CoachDepositStudentWalletResult> {
  const coachUid = requireAuthUid();
  const studentId = input.studentId.trim();
  const amount = roundMoney(Number(input.amount));
  const note = (input.note ?? '').trim().slice(0, 240);

  if (!studentId || !Number.isFinite(amount) || amount <= 0 || amount > 250000) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Lütfen geçerli bir öğrenci ve 0 ile 250.000 TL arası tutar girin.',
      'warning'
    );
  }

  const studentRef = doc(db, 'users', studentId);

  const txRes = await runTransaction(db, async (tx) => {
    const sSnap = await tx.get(studentRef);
    if (!sSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Öğrenci hesabı bulunamadı.', 'warning');
    }
    const sData = sSnap.data() as Record<string, unknown>;
    if (sData.activeCoachId !== coachUid) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Yalnızca size bağlı öğrencilerin cüzdanına TL bakiye yükleyebilirsiniz.',
        'warning'
      );
    }

    const prevBalance = Math.max(0, Number(sData.walletBalance ?? 0) || 0);
    const nextBalance = roundMoney(prevBalance + amount);
    const nowTs = Timestamp.now();
    const studentName =
      `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
      'Öğrenci';

    tx.update(studentRef, {
      walletBalance: nextBalance,
      updatedAt: nowTs,
    });

    const txRef = doc(collection(db, 'wallet_transactions'));
    tx.set(txRef, {
      id: txRef.id,
      walletId: coachUid,
      coachId: coachUid,
      studentId,
      type: 'DEPOSIT',
      transactionType: 'coach_student_wallet_deposit',
      balanceBucket: 'cash',
      amount,
      balanceAfter: nextBalance,
      referenceType: 'student_wallet_deposit',
      referenceId: studentId,
      description: note || `${studentName} — Koç tarafından öğrenci cüzdanına TL yüklemesi`,
      createdAt: nowTs,
    });

    const notifRef = doc(collection(db, 'notifications'));
    tx.set(notifRef, {
      id: notifRef.id,
      userId: studentId,
      orgId: null,
      notifType: 'coaching',
      title: 'Cüzdanınıza Bakiye Yüklendi',
      message: `Koçunuz öğrenci cüzdanınıza ${amount} TL yükledi. Güncel bakiyeniz: ${nextBalance} TL. Abonelikler sayfasından paketinizi başlatabilirsiniz.`,
      actionLink: '/ogrenci/abonelikler',
      isRead: false,
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(90),
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: coachUid,
      actionType: 'coach_student_wallet_deposit',
      targetCollection: 'users',
      targetDocId: studentId,
      changesDiff: {
        walletBalance: { before: prevBalance, after: nextBalance },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(365),
    });

    return {
      transactionId: txRef.id,
      newStudentBalance: nextBalance,
    };
  });

  const autoRenewalResult: AutoRenewalOutcomeResult = {
    status: 'still_active',
  };

  return {
    studentId,
    transactionId: txRes.transactionId,
    newStudentBalance: txRes.newStudentBalance,
    autoRenewalResult,
  };
}

export async function fallbackCoachUpsertPackageOrDiscount(
  input: CoachUpsertPackageOrDiscountInput
): Promise<Record<string, unknown>> {
  const coachUid = requireAuthUid();
  const [globalPolicy, featureCatalog] = await Promise.all([
    dualWalletBillingService.getGlobalFinancialPolicy(),
    dualWalletBillingService.getFeatureCatalog(),
  ]);

  if (input.action === 'set_student_discount') {
    const studentId = (input.studentId ?? '').trim();
    const packageId = (input.packageId ?? '').trim();
    const discountPercent = Math.min(90, Math.max(0, Math.round(Number(input.discountPercent ?? 0))));
    if (!studentId || !packageId) {
      throw new AppError('INVALID_ARGUMENT', 'Öğrenci ve paket seçilmelidir.', 'warning');
    }

    const studentRef = doc(db, 'users', studentId);
    return runTransaction(db, async (tx) => {
      const sSnap = await tx.get(studentRef);
      if (!sSnap.exists()) {
        throw new AppError('NOT_FOUND', 'Öğrenci bulunamadı.', 'warning');
      }
      const sData = sSnap.data() as Record<string, unknown>;
      if (sData.activeCoachId !== coachUid) {
        throw new AppError(
          'PERMISSION_DENIED',
          'Yalnızca kendi öğrencinize özel indirim tanımlayabilirsiniz.',
          'warning'
        );
      }
      const prevDiscounts = {
        ...((sData.specialDiscounts ?? {}) as Record<string, number>),
      };
      if (discountPercent <= 0) {
        delete prevDiscounts[packageId];
      } else {
        prevDiscounts[packageId] = discountPercent;
      }
      tx.update(studentRef, {
        specialDiscounts: prevDiscounts,
        updatedAt: Timestamp.now(),
      });
      return { studentId, specialDiscounts: prevDiscounts };
    });
  }

  const providerRef = doc(db, 'provider_profiles', coachUid);
  const coachUserSnap = await getDoc(doc(db, 'users', coachUid)).catch(() => null);
  const coachOverrides = extractOverrides(
    coachUserSnap?.exists() ? (coachUserSnap.data() as Record<string, unknown>) : undefined
  );

  return runTransaction(db, async (tx) => {
    const pSnap = await tx.get(providerRef);
    if (!pSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Eğitimci profili bulunamadı.', 'warning');
    }
    const pData = pSnap.data() as Record<string, unknown>;
    const rawSub = (pData.subscriptionPackages ?? {}) as {
      templatePrices?: Record<string, number>;
      customPackages?: SubscriptionPackageDefinition[];
    };
    const templatePrices: Record<string, number> = {
      ...(rawSub.templatePrices ?? {}),
    };
    let customPackages: SubscriptionPackageDefinition[] = Array.isArray(rawSub.customPackages)
      ? [...rawSub.customPackages]
      : [];

    if (input.action === 'update_template_price') {
      const tplKey = input.templateKey as SubscriptionTemplateKey;
      const listPrice = roundMoney(Number(input.listPrice ?? 0));
      const { minSystemDeduction } = resolveEffectiveDeductionParams({
        templateKey: tplKey,
        globalPolicy,
        coachOverrides,
      });
      if (!Number.isFinite(listPrice) || listPrice < minSystemDeduction) {
        throw new AppError(
          'INVALID_ARGUMENT',
          `Paket liste fiyatı minimum sistem kesintisi olan ${minSystemDeduction} TL altında olamaz.`,
          'warning'
        );
      }
      templatePrices[tplKey] = listPrice;
    } else if (input.action === 'upsert_custom_package') {
      const rawPkg = (input.packageData ?? {}) as Partial<SubscriptionPackageDefinition>;
      const name = String(rawPkg.name ?? '').trim();
      const listPrice = roundMoney(Number(rawPkg.listPrice ?? 0));
      if (!name) {
        throw new AppError('INVALID_ARGUMENT', 'Özel paket adı zorunludur.', 'warning');
      }
      const features: PackageFeatureFlags = {
        ...DEFAULT_SUBSCRIPTION_TEMPLATES.bronze.features,
        ...(rawPkg.features ?? {}),
      };
      const quotas: PackageFeatureQuotas = {
        ...DEFAULT_SUBSCRIPTION_TEMPLATES.bronze.quotas,
        ...(rawPkg.quotas ?? {}),
      };
      const minSystemDeduction = calculateFeaturePackageMinDeduction(
        { features, quotas },
        featureCatalog
      );
      if (!Number.isFinite(listPrice) || listPrice < minSystemDeduction) {
        throw new AppError(
          'INVALID_ARGUMENT',
          `Özel paket fiyatı seçili özelliklerin taban maliyeti olan ${minSystemDeduction} TL altında olamaz.`,
          'warning'
        );
      }
      const id =
        typeof rawPkg.id === 'string' && rawPkg.id.trim()
          ? rawPkg.id.trim()
          : `custom_${Date.now()}`;
      const normalizedPkg: SubscriptionPackageDefinition = {
        id,
        templateKey: 'custom',
        name,
        badgeText: String(rawPkg.badgeText ?? 'Özel Paket').trim(),
        description: String(rawPkg.description ?? '').trim(),
        listPrice,
        minSystemDeduction,
        durationDays: globalPolicy.subscriptionDurationDays,
        features,
        quotas,
        isActive: rawPkg.isActive !== false,
        isCustom: true,
      };
      const idx = customPackages.findIndex((p) => p.id === id);
      if (idx >= 0) {
        customPackages[idx] = normalizedPkg;
      } else {
        customPackages.push(normalizedPkg);
      }
    } else if (input.action === 'delete_custom_package') {
      const targetId = (input.packageId ?? '').trim();
      customPackages = customPackages.filter((p) => p.id !== targetId);
    }

    const nextSubscriptionPackages = {
      templatePrices,
      customPackages,
    };

    tx.update(providerRef, {
      subscriptionPackages: nextSubscriptionPackages,
      updatedAt: Timestamp.now(),
    });

    return { subscriptionPackages: nextSubscriptionPackages };
  });
}

export async function fallbackStartStudentFreeTrial(
  input: { packageId?: string } = {}
): Promise<StartStudentFreeTrialResult> {
  const studentUid = requireAuthUid();
  const requestedPackageId = input.packageId?.trim() || 'gold';

  const [globalPolicy, featureCatalog] = await Promise.all([
    dualWalletBillingService.getGlobalFinancialPolicy(),
    dualWalletBillingService.getFeatureCatalog(),
  ]);

  const studentRef = doc(db, 'users', studentUid);
  const preSnap = await getDoc(studentRef);
  if (!preSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Öğrenci profili bulunamadı.', 'warning');
  }
  const preData = preSnap.data() as Record<string, unknown>;
  const coachId =
    typeof preData.activeCoachId === 'string' && preData.activeCoachId.trim()
      ? preData.activeCoachId.trim()
      : null;
  if (!coachId) {
    throw new AppError(
      'NO_COACH_ASSIGNED',
      'Ücretsiz deneme başlatmak için önce bir eğitim koçuna bağlı olmalısınız.',
      'warning'
    );
  }

  const coachLinkId =
    typeof preData.activeCoachLinkId === 'string' && preData.activeCoachLinkId.trim()
      ? preData.activeCoachLinkId.trim()
      : `${studentUid}_${coachId}_coach_independent`;

  const providerRef = doc(db, 'provider_profiles', coachId);
  const coachLinkRef = doc(db, 'student_provider_links', coachLinkId);

  return runTransaction(db, async (tx) => {
    const [sSnap, pSnap, linkSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(providerRef),
      tx.get(coachLinkRef),
    ]);

    if (!sSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Öğrenci hesabı bulunamadı.', 'warning');
    }
    const sData = sSnap.data() as Record<string, unknown>;
    if (typeof sData.activeCoachOrgId === 'string' && sData.activeCoachOrgId.trim()) {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Kurumsal koçluk öğrencileri bireysel abonelik/deneme akışından muaftır.',
        'warning'
      );
    }
    if (sData.hasUsedTrial === true) {
      throw new AppError(
        'TRIAL_ALREADY_USED',
        '7 günlük ücretsiz deneme hakkınızı daha önce kullandınız.',
        'warning'
      );
    }
    if (
      isSubscriptionActive({
        subscriptionStatus: String(sData.subscriptionStatus ?? 'none'),
        subscriptionEndDate: sData.subscriptionEndDate as { toMillis?: () => number } | null,
      })
    ) {
      throw new AppError(
        'SUBSCRIPTION_ALREADY_ACTIVE',
        'Zaten aktif bir aboneliğiniz bulunuyor.',
        'warning'
      );
    }

    const coachPackages = dualWalletBillingService.resolveCoachPackages({
      providerData: pSnap.exists() ? (pSnap.data() as Record<string, unknown>) : undefined,
      globalPolicy,
      featureCatalog,
    });
    const pkg =
      coachPackages.find((p) => p.id === requestedPackageId) ??
      coachPackages.find((p) => p.templateKey === requestedPackageId) ??
      DEFAULT_SUBSCRIPTION_TEMPLATES.gold;

    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const endMs = nowMs + globalPolicy.trialDurationDays * DAY_MS;
    const endTs = Timestamp.fromMillis(endMs);
    const snapshot = buildEntitlementSnapshotFromPackage(pkg, true);

    const history = Array.isArray(sData.subscriptionHistory)
      ? [...(sData.subscriptionHistory as Array<Record<string, unknown>>)].slice(-24)
      : [];
    history.push({
      action: 'trial_started',
      packageId: pkg.id,
      packageName: pkg.name,
      dateIso: new Date(nowMs).toISOString(),
      amountPaid: 0,
      coachDeductionAmount: 0,
    });

    tx.update(studentRef, {
      subscriptionStatus: 'trial',
      subscriptionPlan: pkg.templateKey,
      subscriptionPackageId: pkg.id,
      subscriptionStartDate: nowTs,
      subscriptionEndDate: endTs,
      isTrial: true,
      hasUsedTrial: true,
      askedAiQuestionsCount: 0,
      entitlementSnapshot: snapshot,
      subscriptionHistory: history,
      updatedAt: nowTs,
    });

    if (
      linkSnap.exists() &&
      linkSnap.data()?.isDeleted !== true &&
      linkSnap.data()?.contextType !== 'organization' &&
      ['active', 'grace_period', 'frozen_locked'].includes(
        String(linkSnap.data()?.accessStatus ?? '')
      )
    ) {
      tx.update(coachLinkRef, {
        accessStatus: 'active',
        currentPeriodStart: nowTs,
        currentPeriodEnd: endTs,
        gracePeriodEnd: endTs,
        lockedAt: null,
        lockedFeatures: [],
        updatedAt: nowTs,
      });
    }

    const studentFullName =
      `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
      'Öğrenci';
    const coachNotifRef = doc(collection(db, 'notifications'));
    tx.set(coachNotifRef, {
      id: coachNotifRef.id,
      userId: coachId,
      orgId: null,
      notifType: 'coaching',
      title: 'Öğrenci 7 Günlük Deneme Başlattı',
      message: `${studentFullName} adlı öğrenciniz 7 günlük ücretsiz denemesini başlattı. Tüm koçluk işlemleri artık açıktır.`,
      actionLink: '/koc/ogrencilerim',
      isRead: false,
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(90),
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: studentUid,
      actionType: 'student_trial_started',
      targetCollection: 'users',
      targetDocId: studentUid,
      changesDiff: {
        packageId: { before: null, after: pkg.id },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(365),
    });

    return {
      packageId: pkg.id,
      packageName: pkg.name,
      subscriptionEndDateIso: new Date(endMs).toISOString(),
      entitlementSnapshot: snapshot as unknown as Record<string, unknown>,
    };
  });
}

export async function fallbackPurchaseOrUpgradeStudentSubscription(
  input: PurchaseOrUpgradeStudentSubscriptionInput
): Promise<PurchaseOrUpgradeStudentSubscriptionResult> {
  const studentUid = requireAuthUid();
  const packageId = input.packageId.trim();
  const couponCodeRaw = input.couponCode?.trim().toUpperCase() || null;

  if (!packageId) {
    throw new AppError('INVALID_ARGUMENT', 'Satın alınacak paket seçilmelidir.', 'warning');
  }

  const [globalPolicy, featureCatalog] = await Promise.all([
    dualWalletBillingService.getGlobalFinancialPolicy(),
    dualWalletBillingService.getFeatureCatalog(),
  ]);

  const studentRef = doc(db, 'users', studentUid);
  const preSnap = await getDoc(studentRef);
  if (!preSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Öğrenci hesabı bulunamadı.', 'warning');
  }
  const preData = preSnap.data() as Record<string, unknown>;
  if (typeof preData.activeCoachOrgId === 'string' && preData.activeCoachOrgId.trim()) {
    throw new AppError(
      'FAILED_PRECONDITION',
      'Kurumsal koçluk öğrencileri bireysel abonelik satın alma akışından muaftır.',
      'warning'
    );
  }
  const coachId =
    typeof preData.activeCoachId === 'string' && preData.activeCoachId.trim()
      ? preData.activeCoachId.trim()
      : null;
  if (!coachId) {
    throw new AppError(
      'NO_COACH_ASSIGNED',
      'Paket satın almak için önce bir eğitim koçuna bağlı olmalısınız.',
      'warning'
    );
  }

  let matchedCouponDocId: string | null = null;
  if (couponCodeRaw) {
    const cSnap = await getDocs(
      query(
        collection(db, 'coupons'),
        where('code', '==', couponCodeRaw),
        where('isActive', '==', true),
        limit(1)
      )
    );
    if (cSnap.empty) {
      throw new AppError(
        'INVALID_COUPON',
        'Girilen kupon kodu geçersiz veya aktif değil.',
        'warning'
      );
    }
    matchedCouponDocId = cSnap.docs[0].id;
  }

  const coachUserRef = doc(db, 'users', coachId);
  const coachWalletRef = doc(db, 'wallets', coachId);
  const providerRef = doc(db, 'provider_profiles', coachId);
  const coachLinkId =
    typeof preData.activeCoachLinkId === 'string' && preData.activeCoachLinkId.trim()
      ? preData.activeCoachLinkId.trim()
      : `${studentUid}_${coachId}_coach_independent`;
  const coachLinkRef = doc(db, 'student_provider_links', coachLinkId);
  const couponRef = matchedCouponDocId ? doc(db, 'coupons', matchedCouponDocId) : null;

  return runTransaction(db, async (tx) => {
    const [sSnap, cUserSnap, cWalletSnap, pSnap, linkSnap, couponSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(coachUserRef),
      tx.get(coachWalletRef),
      tx.get(providerRef),
      tx.get(coachLinkRef),
      couponRef ? tx.get(couponRef) : Promise.resolve(null),
    ]);

    if (!sSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Öğrenci hesabı bulunamadı.', 'warning');
    }
    const sData = sSnap.data() as Record<string, unknown>;
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);

    const coachPackages = dualWalletBillingService.resolveCoachPackages({
      providerData: pSnap.exists() ? (pSnap.data() as Record<string, unknown>) : undefined,
      globalPolicy,
      featureCatalog,
    });
    const pkg =
      coachPackages.find((p) => p.id === packageId) ??
      coachPackages.find((p) => p.templateKey === packageId);
    if (!pkg || !pkg.isActive) {
      throw new AppError('NOT_FOUND', 'Seçilen abonelik paketi bulunamadı veya aktif değil.', 'warning');
    }

    const overrides = extractOverrides(
      cUserSnap.exists() ? (cUserSnap.data() as Record<string, unknown>) : undefined
    );
    const { rate, minSystemDeduction } = resolveEffectiveDeductionParams({
      templateKey: pkg.templateKey,
      customMinDeduction: pkg.minSystemDeduction,
      globalPolicy,
      coachOverrides: overrides,
    });

    const specialDiscounts = (sData.specialDiscounts ?? {}) as Record<string, unknown>;
    const studentSpecialDiscountPercent =
      typeof specialDiscounts[pkg.id] === 'number'
        ? (specialDiscounts[pkg.id] as number)
        : typeof specialDiscounts[pkg.templateKey] === 'number'
          ? (specialDiscounts[pkg.templateKey] as number)
          : 0;

    let couponDiscountType: 'fixed' | 'percent' | null = null;
    let couponDiscountValue = 0;
    let appliedCoupon = false;
    if (couponSnap && couponSnap.exists()) {
      const cData = couponSnap.data() as Record<string, unknown>;
      const maxUsage = Number(cData.maxUsage ?? 0) || 0;
      const currentUsage = Number(cData.currentUsage ?? 0) || 0;
      if (maxUsage > 0 && currentUsage >= maxUsage) {
        throw new AppError('INVALID_COUPON', 'Kupon kullanım limiti dolmuş.', 'warning');
      }
      const rawType = String(cData.discountType ?? 'fixed');
      couponDiscountType = rawType === 'percent' || rawType === 'percentage' ? 'percent' : 'fixed';
      couponDiscountValue = Math.max(0, Number(cData.discountValue ?? 0) || 0);
      appliedCoupon = true;
    }

    const pricing = calculateStudentPackagePricing({
      coachOriginalPrice: pkg.listPrice,
      studentSpecialDiscountPercent,
      systemDeductionRate: rate,
      minSystemDeduction,
      couponDiscountType,
      couponDiscountValue,
      discountPayer: globalPolicy.discountPayer,
    });

    const studentBalance = Math.max(0, Number(sData.walletBalance ?? 0) || 0);
    if (studentBalance < pricing.finalStudentPrice) {
      throw new AppError(
        'INSUFFICIENT_STUDENT_WALLET',
        `Öğrenci cüzdan bakiyeniz yetersiz (${studentBalance} TL). Bu paket için ${pricing.finalStudentPrice} TL gerekiyor.`,
        'warning'
      );
    }

    const coachBalances = readCoachBalances(
      cWalletSnap.exists() ? (cWalletSnap.data() as Record<string, unknown>) : undefined,
      cUserSnap.exists() ? (cUserSnap.data() as Record<string, unknown>) : undefined
    );
    if (coachBalances.totalSystemBalance < pricing.totalCoachDeduction) {
      throw new AppError(
        'COACH_SYSTEM_BALANCE_INSUFFICIENT',
        'Koçunuzun sistem bakiyesi bu aktivasyon için şu anda yetersiz görünüyor. Lütfen koçunuzla iletişime geçiniz.',
        'warning'
      );
    }

    const nextStudentBalance = roundMoney(studentBalance - pricing.finalStudentPrice);
    const { nextCash, nextBonus, nextTotal } = deductFromCoachBuckets(
      coachBalances.cashBalance,
      coachBalances.bonusBalance,
      pricing.totalCoachDeduction
    );

    const wasAlreadyActive = isSubscriptionActive({
      subscriptionStatus: String(sData.subscriptionStatus ?? 'none'),
      subscriptionEndDate: sData.subscriptionEndDate as { toMillis?: () => number } | null,
    });
    const action: 'started' | 'upgraded' =
      wasAlreadyActive && sData.isTrial !== true ? 'upgraded' : 'started';

    const endMs = nowMs + globalPolicy.subscriptionDurationDays * DAY_MS;
    const endTs = Timestamp.fromMillis(endMs);
    const snapshot = buildEntitlementSnapshotFromPackage(pkg, false);

    const history = Array.isArray(sData.subscriptionHistory)
      ? [...(sData.subscriptionHistory as Array<Record<string, unknown>>)].slice(-24)
      : [];
    history.push({
      action,
      packageId: pkg.id,
      packageName: pkg.name,
      dateIso: new Date(nowMs).toISOString(),
      amountPaid: pricing.finalStudentPrice,
      coachDeductionAmount: pricing.totalCoachDeduction,
      couponCode: couponCodeRaw,
    });

    tx.update(studentRef, {
      walletBalance: nextStudentBalance,
      subscriptionStatus: 'active',
      subscriptionPlan: pkg.templateKey,
      subscriptionPackageId: pkg.id,
      subscriptionStartDate: nowTs,
      subscriptionEndDate: endTs,
      isTrial: false,
      autoRenew: sData.autoRenew !== false,
      askedAiQuestionsCount: 0,
      entitlementSnapshot: snapshot,
      subscriptionHistory: history,
      updatedAt: nowTs,
    });

    if (
      linkSnap.exists() &&
      linkSnap.data()?.isDeleted !== true &&
      linkSnap.data()?.contextType !== 'organization' &&
      ['active', 'grace_period', 'frozen_locked'].includes(
        String(linkSnap.data()?.accessStatus ?? '')
      )
    ) {
      tx.update(coachLinkRef, {
        accessStatus: 'active',
        currentPeriodStart: nowTs,
        currentPeriodEnd: endTs,
        gracePeriodEnd: endTs,
        lockedAt: null,
        lockedFeatures: [],
        updatedAt: nowTs,
      });
    }

    if (cWalletSnap.exists()) {
      tx.update(coachWalletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: nowTs,
      });
    }

    if (cUserSnap.exists()) {
      tx.update(coachUserRef, {
        systemBalance: nextTotal,
        updatedAt: nowTs,
      });
    }

    if (appliedCoupon && couponRef && couponSnap?.exists()) {
      const currentUsage = Number(couponSnap.data()?.currentUsage ?? 0) || 0;
      tx.update(couponRef, {
        currentUsage: currentUsage + 1,
      });
    }

    const studentFullName =
      `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
      'Öğrenci';

    const txRef = doc(collection(db, 'wallet_transactions'));
    tx.set(txRef, {
      id: txRef.id,
      walletId: coachId,
      studentId: studentUid,
      coachId,
      type: 'WITHDRAWAL',
      transactionType: 'coach_28d_activation',
      balanceBucket: 'cash',
      amount: pricing.finalStudentPrice,
      coachDeductionAmount: pricing.totalCoachDeduction,
      balanceAfter: nextStudentBalance,
      coachBalanceAfter: nextTotal,
      packageId: pkg.id,
      packageName: pkg.name,
      couponCode: couponCodeRaw,
      referenceType: 'subscription_purchase',
      referenceId: studentUid,
      description: `${studentFullName} — ${pkg.name} (${action === 'upgraded' ? 'Paket Geçişi' : '28 Günlük Aktivasyon'})`,
      createdAt: nowTs,
    });

    const coachNotifRef = doc(collection(db, 'notifications'));
    tx.set(coachNotifRef, {
      id: coachNotifRef.id,
      userId: coachId,
      orgId: null,
      notifType: 'coaching',
      title: action === 'upgraded' ? 'Öğrenci Paket Değişikliği Yaptı' : 'Öğrenci 28 Günlük Paket Başlattı',
      message: `${studentFullName} adlı öğrenciniz ${pkg.name} paketini başlattı. Tüm koçluk işlemleri açıktır (Sistem kesintisi: ${pricing.totalCoachDeduction} TL).`,
      actionLink: '/koc/cuzdan-kazanc',
      isRead: false,
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(90),
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: studentUid,
      actionType: action === 'upgraded' ? 'subscription_upgraded' : 'subscription_started',
      targetCollection: 'users',
      targetDocId: studentUid,
      changesDiff: {
        packageId: { before: sData.subscriptionPackageId ?? null, after: pkg.id },
        studentWalletBalance: { before: studentBalance, after: nextStudentBalance },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(365),
    });

    return {
      packageId: pkg.id,
      packageName: pkg.name,
      newStudentBalance: nextStudentBalance,
      subscriptionEndDateIso: new Date(endMs).toISOString(),
      transactionId: txRef.id,
      action,
      pricing: {
        coachOriginalPrice: pricing.coachOriginalPrice,
        studentSpecialDiscountPercent: pricing.studentSpecialDiscountPercent,
        studentSpecialDiscountAmount: pricing.studentSpecialDiscountAmount,
        studentPriceBeforeCoupon: pricing.studentPriceBeforeCoupon,
        couponDiscountAmount: pricing.couponDiscountAmount,
        finalStudentPrice: pricing.finalStudentPrice,
        totalCoachDeduction: pricing.totalCoachDeduction,
      },
    };
  });
}

export async function fallbackCheckAndRenewStudentSubscription(
  input: { studentId?: string } = {}
): Promise<AutoRenewalOutcomeResult> {
  const callerUid = requireAuthUid();
  const targetStudentId = input.studentId?.trim() || callerUid;
  const studentSnap = await getDoc(doc(db, 'users', targetStudentId)).catch(() => null);
  if (!studentSnap || !studentSnap.exists()) {
    return { status: 'exempt', reason: 'student_not_found' };
  }
  const sData = studentSnap.data() as Record<string, unknown>;
  if (typeof sData.activeCoachOrgId === 'string' && sData.activeCoachOrgId.trim()) {
    return { status: 'exempt', reason: 'organization_student' };
  }
  if (!sData.activeCoachId) {
    return { status: 'exempt', reason: 'no_active_coach' };
  }
  if (
    isSubscriptionActive({
      subscriptionStatus: String(sData.subscriptionStatus ?? 'none'),
      subscriptionEndDate: sData.subscriptionEndDate as { toMillis?: () => number } | null,
    })
  ) {
    return { status: 'still_active' };
  }

  return { status: 'expired', reason: 'subscription_expired' };
}

export async function fallbackToggleStudentAutoRenew(input: {
  autoRenew: boolean;
}): Promise<{ autoRenew: boolean }> {
  const studentUid = requireAuthUid();
  const nextVal = Boolean(input.autoRenew);
  await updateDoc(doc(db, 'users', studentUid), {
    autoRenew: nextVal,
    updatedAt: Timestamp.now(),
  });
  return { autoRenew: nextVal };
}

export async function fallbackRunSubscriptionRemindersNow(): Promise<SubscriptionRemindersSummaryResult> {
  requireAuthUid();
  const todayIso = new Date().toISOString().slice(0, 10);
  return {
    dateKey: todayIso,
    scannedStudents: 0,
    coachAlertsSent: 0,
    parentWhatsAppSent: 0,
    studentInAppSent: 0,
    skippedDisabled: false,
  };
}
