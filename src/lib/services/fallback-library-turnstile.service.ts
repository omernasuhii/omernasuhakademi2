// FILE: src/lib/services/fallback-library-turnstile.service.ts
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
  hasOrgAdminRole,
  requireCurrentUid,
  resolveFullName,
} from './fallback-helpers';
import type {
  BindAccessCardToUserInput,
  BindAccessCardToUserResult,
  CancelLibraryDeskReservationInput,
  CancelLibraryDeskReservationResult,
  CreateLibraryDeskReservationInput,
  CreateLibraryDeskReservationResult,
  GetLibrarySeatAvailabilityInput,
  GetLibrarySeatAvailabilityResult,
  ManualBulkCheckoutInput,
  ManualBulkCheckoutResult,
  RecordTurnstilePassInput,
  RecordTurnstilePassResult,
  RevokeAccessCardInput,
  RevokeAccessCardResult,
  SeatOccupancyPublicSlot,
  UpdateLibraryReservationStatusInput,
  UpdateLibraryReservationStatusResult,
} from './functions-client.service';

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const s1 = timeToMinutes(aStart);
  const e1 = timeToMinutes(aEnd);
  const s2 = timeToMinutes(bStart);
  const e2 = timeToMinutes(bEnd);
  return s1 < e2 && s2 < e1;
}

export async function fallbackGetLibrarySeatAvailability(
  input: GetLibrarySeatAvailabilityInput
): Promise<GetLibrarySeatAvailabilityResult> {
  const uid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const reservationDate = input.reservationDate.trim();

  let isBlockedDate = false;
  try {
    const schedSnap = await getDoc(
      doc(db, 'provider_schedules', `${orgId}_library`)
    );
    if (schedSnap.exists()) {
      const sData = schedSnap.data() as Record<string, unknown>;
      const blocked = Array.isArray(sData.blockedDates)
        ? sData.blockedDates.map(String)
        : [];
      isBlockedDate = blocked.includes(reservationDate);
    }
  } catch {
    // Schedule doc optional
  }

  const slots: SeatOccupancyPublicSlot[] = [];
  try {
    const resSnap = await getDocs(
      query(
        collection(db, 'library_reservations'),
        where('orgId', '==', orgId),
        where('reservationDate', '==', reservationDate),
        limit(200)
      )
    );
    for (const d of resSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      const status = String(r.status ?? 'confirmed');
      if (status === 'cancelled' || status === 'completed' || status === 'no_show') {
        continue;
      }
      slots.push({
        seatId: String(r.seatId ?? ''),
        startTime: String(r.startTime ?? ''),
        endTime: String(r.endTime ?? ''),
        status,
        isMine: r.studentId === uid,
      });
    }
  } catch {
    // Non-staff may only be allowed to read own reservations; return available slots
  }

  return {
    orgId,
    reservationDate,
    isBlockedDate,
    slots,
  };
}

export async function fallbackCreateLibraryDeskReservation(
  input: CreateLibraryDeskReservationInput
): Promise<CreateLibraryDeskReservationResult> {
  const actorUid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const seatId = assertValidSegment(input.seatId, 'seatId');
  const studentId = input.studentId?.trim() || actorUid;

  const isStaff = await hasOrgAdminRole(actorUid, orgId, [
    'library_admin',
    'turnstile_desk',
  ]);
  if (studentId !== actorUid && !isStaff) {
    throw new AppError(
      'LIBRARY_STAFF_REQUIRED',
      'Başka bir öğrenci adına rezervasyon oluşturmak için kütüphane yetkilisi olmalısınız.',
      'warning'
    );
  }

  const availability = await fallbackGetLibrarySeatAvailability({
    orgId,
    reservationDate: input.reservationDate,
  });
  if (availability.isBlockedDate) {
    throw new AppError(
      'LIBRARY_DATE_BLOCKED',
      'Seçilen tarih kütüphane tarafından tatil veya kapalı gün olarak işaretlenmiştir.',
      'warning'
    );
  }

  for (const slot of availability.slots) {
    if (
      slot.seatId === seatId &&
      rangesOverlap(input.startTime, input.endTime, slot.startTime, slot.endTime)
    ) {
      throw new AppError(
        'DESK_ALREADY_RESERVED',
        'Seçtiğiniz masa bu tarih ve saat aralığında başka bir rezervasyon tarafından tutulmaktadır.',
        'warning'
      );
    }
  }

  const seatSnap = await getDoc(doc(db, 'library_seats', seatId));
  if (!seatSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Seçilen kütüphane masası bulunamadı.', 'warning');
  }
  const seat = seatSnap.data() as Record<string, unknown>;
  const seatCode = String(seat.seatCode ?? 'MASA');
  const zoneName = String(seat.zoneName ?? 'Genel Salon');
  const hourlyPrice = Number(seat.hourlyPrice ?? 0);
  const durationHours = Math.max(
    1,
    Math.ceil(
      (timeToMinutes(input.endTime) - timeToMinutes(input.startTime)) / 60
    )
  );
  const totalAmount = Math.max(0, Math.round(hourlyPrice * durationHours));
  const paymentStatus = totalAmount > 0 ? 'pay_at_venue' : 'free';

  const resRef = doc(collection(db, 'library_reservations'));
  const qrToken = generateRandomCode('RES-', 8);
  const now = Timestamp.now();

  await setDoc(resRef, {
    id: resRef.id,
    orgId,
    seatId,
    seatCode,
    zoneName,
    studentId,
    reservationDate: input.reservationDate.trim(),
    startTime: input.startTime.trim(),
    endTime: input.endTime.trim(),
    shiftServiceId: input.shiftServiceId ?? null,
    qrToken,
    status: 'confirmed',
    paymentStatus,
    totalAmount,
    checkedInAt: null,
    checkedOutAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    reservationId: resRef.id,
    orgId,
    seatId,
    seatCode,
    zoneName,
    studentId,
    reservationDate: input.reservationDate.trim(),
    startTime: input.startTime.trim(),
    endTime: input.endTime.trim(),
    qrToken,
    status: 'confirmed',
    paymentStatus,
    totalAmount,
  };
}

export async function fallbackCancelLibraryDeskReservation(
  input: CancelLibraryDeskReservationInput
): Promise<CancelLibraryDeskReservationResult> {
  const actorUid = requireCurrentUid();
  const reservationId = assertValidSegment(input.reservationId, 'reservationId');
  const resRef = doc(db, 'library_reservations', reservationId);
  const snap = await getDoc(resRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Masa rezervasyonu bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;
  const orgId = String(data.orgId ?? '');
  const isStaff = orgId
    ? await hasOrgAdminRole(actorUid, orgId, ['library_admin', 'turnstile_desk'])
    : false;

  if (data.studentId !== actorUid && !isStaff) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu rezervasyonu iptal etme yetkiniz bulunmuyor.',
      'warning'
    );
  }

  await updateDoc(resRef, {
    status: 'cancelled',
    updatedAt: Timestamp.now(),
  });

  return {
    reservationId,
    status: 'cancelled',
    cancelledByStaff: isStaff && data.studentId !== actorUid,
  };
}

export async function fallbackUpdateLibraryReservationStatus(
  input: UpdateLibraryReservationStatusInput
): Promise<UpdateLibraryReservationStatusResult> {
  const actorUid = requireCurrentUid();
  const reservationId = assertValidSegment(input.reservationId, 'reservationId');
  const resRef = doc(db, 'library_reservations', reservationId);
  const snap = await getDoc(resRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Masa rezervasyonu bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;
  const orgId = String(data.orgId ?? '');
  const isStaff = await hasOrgAdminRole(actorUid, orgId, [
    'library_admin',
    'turnstile_desk',
  ]);
  if (!isStaff) {
    throw new AppError(
      'LIBRARY_STAFF_REQUIRED',
      'Bu işlem için aktif Kütüphane Yöneticisi veya Danışma yetkisi gereklidir.',
      'warning'
    );
  }

  const previousStatus = String(data.status ?? 'confirmed');
  const seatId = String(data.seatId ?? '');
  const now = Timestamp.now();

  await updateDoc(resRef, {
    status: input.nextStatus,
    ...(input.nextStatus === 'checked_in' ? { checkedInAt: now } : {}),
    ...(input.nextStatus === 'completed' ? { checkedOutAt: now } : {}),
    updatedAt: now,
  });

  const seatCurrentStatus: 'available' | 'occupied' =
    input.nextStatus === 'checked_in' ? 'occupied' : 'available';

  if (seatId) {
    await updateDoc(doc(db, 'library_seats', seatId), {
      currentStatus: seatCurrentStatus,
      updatedAt: now,
    }).catch(() => undefined);
  }

  return {
    reservationId,
    previousStatus,
    status: input.nextStatus,
    seatId,
    seatCurrentStatus,
  };
}

export async function fallbackRecordTurnstilePass(
  input: RecordTurnstilePassInput
): Promise<RecordTurnstilePassResult> {
  const actorUid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const isOperator = await hasOrgAdminRole(actorUid, orgId, [
    'turnstile_desk',
    'institution_admin',
    'library_admin',
  ]);
  if (!isOperator) {
    throw new AppError(
      'TURNSTILE_OPERATOR_REQUIRED',
      'Turnike ve danışma işlemleri için aktif görevli veya yönetici yetkisi gereklidir.',
      'warning'
    );
  }

  const rawCode = (input.scanCode ?? '').trim();
  const now = Timestamp.now();
  const occurredAtMs = now.toMillis();
  const accessMethod: 'qr' | 'card' | 'manual' =
    input.accessMethod === 'rfid' ||
    input.accessMethod === 'nfc' ||
    input.accessMethod === 'card'
      ? 'card'
      : input.accessMethod === 'manual'
        ? 'manual'
        : 'qr';

  let resolvedUserId: string | null = null;
  let displayName = input.visitorName?.trim() || 'Ziyaretçi';
  let avatarUrl: string | null = null;
  let entryCategory: RecordTurnstilePassResult['entryCategory'] = 'visitor_pass';
  let referenceId: string | null = null;
  let detailLabel: string | null = null;

  if (rawCode) {
    // 1. Check RFID/NFC card bindings in user_devices
    try {
      const cardToken = `turnstile_card:${orgId}:${rawCode.toUpperCase()}`;
      const devSnap = await getDocs(
        query(
          collection(db, 'user_devices'),
          where('fcmToken', '>=', cardToken),
          where('fcmToken', '<=', `${cardToken}\uf8ff`),
          limit(5)
        )
      );
      const activeCard = devSnap.docs.find(
        (d) => (d.data() as Record<string, unknown>).isActive === true
      );
      if (activeCard) {
        resolvedUserId = String(
          (activeCard.data() as Record<string, unknown>).userId ?? ''
        );
        entryCategory = 'institution_attendance';
      }
    } catch {
      // Continue resolution
    }

    // 2. Check Library reservation QR token (RES-...)
    if (!resolvedUserId && rawCode.toUpperCase().startsWith('RES-')) {
      try {
        const resSnap = await getDocs(
          query(
            collection(db, 'library_reservations'),
            where('orgId', '==', orgId),
            where('qrToken', '==', rawCode.toUpperCase()),
            limit(1)
          )
        );
        if (!resSnap.empty) {
          const rDoc = resSnap.docs[0];
          const rData = rDoc.data() as Record<string, unknown>;
          resolvedUserId = String(rData.studentId ?? '');
          entryCategory = 'library_seat_checkin';
          referenceId = rDoc.id;
          detailLabel = `Masa ${String(rData.seatCode ?? '')}`;
        }
      } catch {
        // Continue
      }
    }

    // 3. Check direct membership by UID or FOC- prefix
    if (!resolvedUserId) {
      const candidateUid = rawCode.replace(/^FOC-/i, '').trim();
      if (/^[a-zA-Z0-9_\-:]{4,128}$/.test(candidateUid)) {
        const memSnap = await getDoc(
          doc(db, 'memberships', `${orgId}_${candidateUid}`)
        ).catch(() => null);
        if (memSnap && memSnap.exists()) {
          const mData = memSnap.data() as Record<string, unknown>;
          if (mData.status === 'active' && mData.isDeleted !== true) {
            resolvedUserId = candidateUid;
            entryCategory = 'institution_attendance';
            const snapInfo = (mData.userSnapshot ?? {}) as Record<
              string,
              unknown
            >;
            if (typeof snapInfo.fullName === 'string' && snapInfo.fullName) {
              displayName = snapInfo.fullName;
            }
          }
        }
      }
    }
  }

  if (resolvedUserId) {
    const userSnap = await getDoc(doc(db, 'users', resolvedUserId)).catch(
      () => null
    );
    if (userSnap && userSnap.exists()) {
      const u = userSnap.data() as Record<string, unknown>;
      displayName = resolveFullName(u, displayName);
      avatarUrl = typeof u.avatarUrl === 'string' ? u.avatarUrl : null;
    }
  } else if (!input.visitorName?.trim()) {
    return {
      result: 'denied',
      reasonCode: 'UNKNOWN_CARD_OR_CODE',
      message: 'Tanımsız kart UID veya erişim kodu.',
      logId: null,
      orgId,
      entryCategory: null,
      direction: null,
      accessMethod,
      userId: null,
      displayName: 'Bilinmeyen Geçiş',
      avatarUrl: null,
      isLate: false,
      parentNotified: false,
      referenceId: null,
      detailLabel: null,
      occurredAtMs,
    };
  }

  let direction: 'in' | 'out' =
    input.direction === 'in' || input.direction === 'out'
      ? input.direction
      : 'in';

  if (resolvedUserId && (!input.direction || input.direction === 'auto')) {
    try {
      const recentSnap = await getDocs(
        query(
          collection(db, 'turnstile_logs'),
          where('orgId', '==', orgId),
          where('userId', '==', resolvedUserId),
          limit(10)
        )
      );
      const sorted = recentSnap.docs
        .map((d) => d.data() as Record<string, unknown>)
        .sort((a, b) => {
          const at =
            a.timestamp instanceof Timestamp ? a.timestamp.toMillis() : 0;
          const bt =
            b.timestamp instanceof Timestamp ? b.timestamp.toMillis() : 0;
          return bt - at;
        });
      const lastLog = sorted[0];
      if (lastLog) {
        const lastMs =
          lastLog.timestamp instanceof Timestamp
            ? lastLog.timestamp.toMillis()
            : 0;
        if (occurredAtMs - lastMs < 20_000) {
          return {
            result: 'debounce',
            reasonCode: 'DUPLICATE_SCAN_DEBOUNCE',
            message: '20 saniye içinde mükerrer okutma engellendi.',
            logId: null,
            orgId,
            entryCategory,
            direction: lastLog.direction === 'out' ? 'out' : 'in',
            accessMethod,
            userId: resolvedUserId,
            displayName,
            avatarUrl,
            isLate: false,
            parentNotified: false,
            referenceId,
            detailLabel,
            occurredAtMs,
          };
        }
        direction = lastLog.direction === 'in' ? 'out' : 'in';
      }
    } catch {
      // Keep default 'in'
    }
  }

  let isLate = false;
  if (direction === 'in' && input.lateThresholdHHMM) {
    const dt = new Date(occurredAtMs);
    const nowMinutes = dt.getHours() * 60 + dt.getMinutes();
    if (nowMinutes > timeToMinutes(input.lateThresholdHHMM)) {
      isLate = true;
    }
  }

  const logRef = doc(collection(db, 'turnstile_logs'));
  await setDoc(logRef, {
    id: logRef.id,
    orgId,
    userId: resolvedUserId,
    userDisplayName: displayName,
    gateId: input.gateId?.trim() || 'main_gate',
    direction,
    accessMethod,
    entryCategory,
    referenceId,
    isLate,
    recordedByUserId: actorUid,
    timestamp: now,
    createdAt: now,
  });

  return {
    result: 'granted',
    reasonCode: 'OK',
    message:
      direction === 'in'
        ? `${displayName} giriş kaydı onaylandı.`
        : `${displayName} çıkış kaydı onaylandı.`,
    logId: logRef.id,
    orgId,
    entryCategory,
    direction,
    accessMethod,
    userId: resolvedUserId,
    displayName,
    avatarUrl,
    isLate,
    parentNotified: false,
    referenceId,
    detailLabel,
    occurredAtMs,
  };
}

export async function fallbackBindAccessCardToUser(
  input: BindAccessCardToUserInput
): Promise<BindAccessCardToUserResult> {
  const actorUid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const targetUserId = assertValidSegment(input.targetUserId, 'targetUserId');
  const isOperator = await hasOrgAdminRole(actorUid, orgId, [
    'turnstile_desk',
    'institution_admin',
    'library_admin',
  ]);
  if (!isOperator) {
    throw new AppError(
      'TURNSTILE_OPERATOR_REQUIRED',
      'Kart eşleştirme işlemi için turnike veya kurum yetkilisi olmalısınız.',
      'warning'
    );
  }

  const normalizedUid = input.cardUid.trim().toUpperCase();
  if (!normalizedUid || normalizedUid.length < 3) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Geçerli bir RFID / NFC kart UID giriniz.',
      'warning'
    );
  }

  const cardDocId = `card_${orgId}_${normalizedUid.replace(/[^A-Z0-9_-]/g, '')}`;
  const deviceName =
    input.cardLabel?.trim() || `${input.cardType.toUpperCase()} Kart (${normalizedUid})`;
  const now = Timestamp.now();

  await setDoc(doc(db, 'user_devices', cardDocId), {
    id: cardDocId,
    userId: targetUserId,
    orgId,
    platform: input.cardType,
    deviceName,
    fcmToken: `turnstile_card:${orgId}:${normalizedUid}:${input.cardType}`,
    isActive: true,
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
  });

  return {
    cardDocId,
    cardUid: normalizedUid,
    targetUserId,
    cardType: input.cardType,
    deviceName,
  };
}

export async function fallbackRevokeAccessCard(
  input: RevokeAccessCardInput
): Promise<RevokeAccessCardResult> {
  const actorUid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const cardDocId = assertValidSegment(input.cardDocId, 'cardDocId');
  const isOperator = await hasOrgAdminRole(actorUid, orgId, [
    'turnstile_desk',
    'institution_admin',
    'library_admin',
  ]);
  if (!isOperator) {
    throw new AppError(
      'TURNSTILE_OPERATOR_REQUIRED',
      'Kart iptal işlemi için turnike veya kurum yetkilisi olmalısınız.',
      'warning'
    );
  }

  await updateDoc(doc(db, 'user_devices', cardDocId), {
    isActive: false,
    updatedAt: Timestamp.now(),
  });

  return {
    cardDocId,
    isActive: false,
  };
}

export async function fallbackManualBulkCheckoutOpenEntries(
  input: ManualBulkCheckoutInput
): Promise<ManualBulkCheckoutResult> {
  const actorUid = requireCurrentUid();
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const isOperator = await hasOrgAdminRole(actorUid, orgId, [
    'turnstile_desk',
    'institution_admin',
    'library_admin',
  ]);
  if (!isOperator) {
    throw new AppError(
      'TURNSTILE_OPERATOR_REQUIRED',
      'Toplu çıkış işlemi için turnike veya kurum yetkilisi olmalısınız.',
      'warning'
    );
  }

  const now = Timestamp.now();
  let closedReservationsCount = 0;

  try {
    const activeResSnap = await getDocs(
      query(
        collection(db, 'library_reservations'),
        where('orgId', '==', orgId),
        where('status', '==', 'checked_in'),
        limit(100)
      )
    );
    for (const d of activeResSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      if (
        input.userIds &&
        input.userIds.length > 0 &&
        !input.userIds.includes(String(r.studentId ?? ''))
      ) {
        continue;
      }
      await updateDoc(d.ref, {
        status: 'completed',
        checkedOutAt: now,
        updatedAt: now,
      }).catch(() => undefined);
      const seatId = typeof r.seatId === 'string' ? r.seatId : '';
      if (seatId) {
        await updateDoc(doc(db, 'library_seats', seatId), {
          currentStatus: 'available',
          updatedAt: now,
        }).catch(() => undefined);
      }
      closedReservationsCount += 1;
    }
  } catch {
    // Ignore reservation query failure
  }

  let checkedOutCount = 0;
  const targetUserIds = input.userIds ?? [];
  for (const uid of targetUserIds) {
    const logRef = doc(collection(db, 'turnstile_logs'));
    await setDoc(logRef, {
      id: logRef.id,
      orgId,
      userId: uid,
      userDisplayName: 'Toplu Çıkış',
      gateId: input.gateId?.trim() || 'manual_bulk_out',
      direction: 'out',
      accessMethod: 'manual',
      entryCategory: 'institution_attendance',
      referenceId: null,
      isLate: false,
      recordedByUserId: actorUid,
      timestamp: now,
      createdAt: now,
    }).catch(() => undefined);
    checkedOutCount += 1;
  }

  return {
    checkedOutCount: Math.max(checkedOutCount, closedReservationsCount),
    closedReservationsCount,
    parentNotifiedCount: 0,
  };
}
