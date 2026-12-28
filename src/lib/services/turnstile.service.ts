// FILE: src/lib/services/turnstile.service.ts
import type { DocumentData, QueryDocumentSnapshot, Unsubscribe } from 'firebase/firestore';
import type {
  MembershipDoc,
  OrganizationDoc,
  UserDeviceDoc,
} from '@/lib/types/domains/identity';
import type {
  OrganizationClassDoc,
  TurnstileLogDoc,
} from '@/lib/types/domains/institution-publisher';
import type {
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import type {
  LibraryReservationDoc,
  LibrarySeatDoc,
} from '@/lib/types/domains/library';
import type { AuditLogDoc } from '@/lib/types/domains/system';
import type { TurnstileEntryCategory } from '@/lib/types/constants';
import type { PaginatedResult } from '@/lib/types/primitives';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export interface MemberDirectoryMeta {
  userId: string;
  fullName: string;
  email: string;
  roleId: string;
  avatarUrl: string | null;
  classId: string | null;
  className: string | null;
}

export interface InsideMemberRecord {
  userId: string;
  fullName: string;
  roleId: string;
  className: string | null;
  gateId: string;
  entryCategory: TurnstileEntryCategory;
  enteredAtMs: number;
  isLate: boolean;
  parentNotified: boolean;
}

export interface TodayAttendanceBundle {
  todayIso: string;
  todayTotalEntries: number;
  todayLateCount: number;
  currentlyInsideCount: number;
  absentStudentsCount: number;
  insideMembers: InsideMemberRecord[];
  absentMembers: MemberDirectoryMeta[];
  memberDirectory: Record<string, MemberDirectoryMeta>;
  classes: OrganizationClassDoc[];
}

export interface BoundCardSummary {
  cardDocId: string;
  cardUid: string;
  cardType: 'rfid' | 'nfc';
  deviceName: string;
  isActive: boolean;
  updatedAtMs: number;
  orgId: string;
}

export interface MemberWithCardsRow {
  membership: MembershipDoc;
  fullName: string;
  email: string;
  roleId: string;
  className: string | null;
  cards: BoundCardSummary[];
}

export interface DeskReservationRow {
  reservation: LibraryReservationDoc;
  seatCode: string;
  zoneName: string;
  studentName: string;
}

export interface DeskEventTicketRow {
  registration: EventRegistrationDoc;
  eventTitle: string;
}

function getTodayIsoInIstanbul(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function toIsoDateInIstanbul(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

export function parseTurnstileCardDevice(
  device: UserDeviceDoc
): BoundCardSummary | null {
  const token = typeof device.fcmToken === 'string' ? device.fcmToken : '';
  if (!token.startsWith('turnstile_card:')) return null;
  const parts = token.split(':');
  if (parts.length < 4) return null;
  const orgId = parts[1] ?? '';
  const cardType = parts[2] === 'nfc' ? 'nfc' : 'rfid';
  const cardUid = parts.slice(3).join(':');
  return {
    cardDocId: device.id,
    cardUid,
    cardType,
    deviceName: device.deviceName ?? `${cardType.toUpperCase()} Kart`,
    isActive: device.isActive,
    updatedAtMs: extractTimestampMs(device.updatedAt) ?? 0,
    orgId,
  };
}

function resolveMemberName(mem: MembershipDoc): string {
  const snap = mem.userSnapshot;
  const full =
    snap?.fullName?.trim() ||
    `${snap?.firstName ?? ''} ${snap?.lastName ?? ''}`.trim() ||
    snap?.email?.trim();
  return full || 'Kurum Üyesi';
}

function isMissingIndexErr(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return err instanceof Error && err.message.toLowerCase().includes('index');
}

export const turnstileService = {
  /**
   * Giriş yapan kullanıcının turnike/danışma erişebildiği kurumları çözer.
   */
  async listAccessibleOrgsForOperator(
    uid: string,
    isAdminBypass: boolean
  ): Promise<OrganizationDoc[]> {
    if (isAdminBypass) {
      const page = await firestoreService.getPaginated('organizations', {
        limit: 50,
        enforceActiveOrg: false,
      });
      const nonDeleted = page.items.filter((o) => !o.isDeleted);
      return nonDeleted.sort((a, b) => {
        const aScore = a.status === 'active' || a.status === 'trial' ? 0 : 1;
        const bScore = b.status === 'active' || b.status === 'trial' ? 0 : 1;
        return aScore - bScore;
      });
    }

    const memPage = await firestoreService.getPaginated('memberships', {
      where: [
        { field: 'userId', op: '==', value: uid },
        { field: 'status', op: '==', value: 'active' },
      ],
      limit: 30,
      enforceActiveOrg: false,
    });

    const allowedRoles = new Set([
      'turnstile_desk',
      'institution_admin',
      'library_admin',
      'store_admin',
    ]);
    const validMems = memPage.items.filter((m) => {
      if (m.isDeleted) return false;
      const hasRole =
        allowedRoles.has(m.roleId) ||
        (m.secondaryRoleIds ?? []).some((r) => allowedRoles.has(r));
      const hasGrant =
        m.permissionOverrides?.grant?.includes('turnstile.scan') ||
        m.permissionOverrides?.grant?.includes('turnstile.*');
      return hasRole || Boolean(hasGrant);
    });

    const orgIds = Array.from(new Set(validMems.map((m) => m.orgId)));
    const orgDocs = await Promise.all(
      orgIds.map((id) =>
        firestoreService.getById('organizations', id).catch(() => null)
      )
    );
    return orgDocs.filter(
      (o): o is OrganizationDoc =>
        o !== null && !o.isDeleted && (o.status === 'active' || o.status === 'trial')
    );
  },

  /**
   * Kiosk Canlı Akışı (`onSnapshot` yalnızca 15–40 kayıt dinler).
   */
  subscribeRecentOrgTurnstileLogs(
    orgId: string,
    limitCount: number,
    onData: (logs: TurnstileLogDoc[]) => void,
    onError?: (err: AppError) => void
  ): Unsubscribe {
    return firestoreService.subscribePaginated(
      'turnstile_logs',
      {
        where: [{ field: 'orgId', op: '==', value: orgId }],
        orderBy: [{ field: 'occurredAt', direction: 'desc' }],
        limit: Math.min(100, Math.max(5, limitCount)),
        enforceActiveOrg: false,
      },
      (res) => onData(res.items),
      onError
    );
  },

  async getOrgMemberDirectory(orgId: string): Promise<{
    memberships: MembershipDoc[];
    classes: OrganizationClassDoc[];
    directory: Record<string, MemberDirectoryMeta>;
  }> {
    const [memPage, classPage] = await Promise.all([
      firestoreService.getPaginated('memberships', {
        where: [{ field: 'orgId', op: '==', value: orgId }],
        limit: 100,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('organization_classes', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as OrganizationClassDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
    ]);

    const classMap = new Map<string, string>();
    for (const cls of classPage.items) {
      if (!cls.isDeleted) {
        classMap.set(cls.id, cls.name);
      }
    }

    const memberships = memPage.items.filter(
      (m) => !m.isDeleted && m.status === 'active'
    );
    const directory: Record<string, MemberDirectoryMeta> = {};

    for (const mem of memberships) {
      directory[mem.userId] = {
        userId: mem.userId,
        fullName: resolveMemberName(mem),
        email: mem.userSnapshot?.email ?? '',
        roleId: mem.roleId,
        avatarUrl: mem.userSnapshot?.avatarUrl ?? null,
        classId: mem.classId ?? null,
        className: mem.classId ? (classMap.get(mem.classId) ?? null) : null,
      };
    }

    return {
      memberships,
      classes: classPage.items.filter((c) => !c.isDeleted),
      directory,
    };
  },

  /**
   * Bugünkü Yoklama, Geç Kalma ve Anlık İçerideki Kişiler Özeti (N+1 yok).
   */
  async getTodayAttendanceBundle(orgId: string): Promise<TodayAttendanceBundle> {
    const todayIso = getTodayIsoInIstanbul();
    const nowMs = Date.now();
    const insideCutoffMs = nowMs - 14 * 60 * 60 * 1000;

    const [{ memberships, classes, directory }, logsPage] = await Promise.all([
      this.getOrgMemberDirectory(orgId),
      firestoreService.getPaginated('turnstile_logs', {
        where: [{ field: 'orgId', op: '==', value: orgId }],
        orderBy: [{ field: 'occurredAt', direction: 'desc' }],
        limit: 100,
        enforceActiveOrg: false,
      }),
    ]);

    let todayTotalEntries = 0;
    let todayLateCount = 0;
    const checkedInTodaySet = new Set<string>();
    const latestByUser = new Map<string, TurnstileLogDoc>();

    for (const log of logsPage.items) {
      const atMs = extractTimestampMs(log.occurredAt);
      if (atMs !== null && toIsoDateInIstanbul(atMs) === todayIso) {
        if (log.direction === 'in') {
          todayTotalEntries += 1;
          if (log.isLate) todayLateCount += 1;
          if (log.userId) checkedInTodaySet.add(log.userId);
        }
      }
      if (log.userId && !latestByUser.has(log.userId)) {
        latestByUser.set(log.userId, log);
      }
    }

    const insideMembers: InsideMemberRecord[] = [];
    for (const [uid, latest] of latestByUser.entries()) {
      const atMs = extractTimestampMs(latest.occurredAt) ?? 0;
      if (latest.direction === 'in' && atMs >= insideCutoffMs) {
        const meta = directory[uid];
        insideMembers.push({
          userId: uid,
          fullName: meta?.fullName ?? 'Kurum Üyesi',
          roleId: meta?.roleId ?? 'student',
          className: meta?.className ?? null,
          gateId: latest.gateId,
          entryCategory: latest.entryCategory,
          enteredAtMs: atMs,
          isLate: Boolean(latest.isLate),
          parentNotified: Boolean(latest.parentNotified),
        });
      }
    }

    insideMembers.sort((a, b) => b.enteredAtMs - a.enteredAtMs);

    const absentMembers: MemberDirectoryMeta[] = [];
    for (const mem of memberships) {
      if (
        mem.roleId === 'student' &&
        mem.membershipScope !== 'coaching_only' &&
        !checkedInTodaySet.has(mem.userId)
      ) {
        const meta = directory[mem.userId];
        if (meta) absentMembers.push(meta);
      }
    }

    return {
      todayIso,
      todayTotalEntries,
      todayLateCount,
      currentlyInsideCount: insideMembers.length,
      absentStudentsCount: absentMembers.length,
      insideMembers,
      absentMembers,
      memberDirectory: directory,
      classes,
    };
  },

  async listTurnstileLogsPaginated(
    orgId: string,
    options: {
      entryCategory?: TurnstileEntryCategory | 'all';
      direction?: 'in' | 'out' | 'all';
      lateOnly?: boolean;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<
    PaginatedResult<TurnstileLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: orgId },
    ];
    if (options.entryCategory && options.entryCategory !== 'all') {
      whereClauses.push({
        field: 'entryCategory',
        op: '==',
        value: options.entryCategory,
      });
    } else if (options.direction && options.direction !== 'all') {
      whereClauses.push({
        field: 'direction',
        op: '==',
        value: options.direction,
      });
    } else if (options.lateOnly) {
      whereClauses.push({ field: 'isLate', op: '==', value: true });
    }

    try {
      const page = await firestoreService.getPaginated('turnstile_logs', {
        where: whereClauses,
        orderBy: [{ field: 'occurredAt', direction: 'desc' }],
        cursor: options.cursor ?? null,
        limit: options.limit ?? 30,
        enforceActiveOrg: false,
      });
      return {
        ...page,
        items: page.items.filter((item) => {
          if (
            options.direction &&
            options.direction !== 'all' &&
            item.direction !== options.direction
          ) {
            return false;
          }
          if (options.lateOnly && !item.isLate) {
            return false;
          }
          return true;
        }),
      };
    } catch (err) {
      if (isMissingIndexErr(err)) {
        const fallback = await firestoreService.getPaginated('turnstile_logs', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          orderBy: [{ field: 'occurredAt', direction: 'desc' }],
          cursor: options.cursor ?? null,
          limit: options.limit ?? 40,
          enforceActiveOrg: false,
        });
        return {
          ...fallback,
          items: fallback.items.filter((item) => {
            if (
              options.entryCategory &&
              options.entryCategory !== 'all' &&
              item.entryCategory !== options.entryCategory
            ) {
              return false;
            }
            if (
              options.direction &&
              options.direction !== 'all' &&
              item.direction !== options.direction
            ) {
              return false;
            }
            if (options.lateOnly && !item.isLate) {
              return false;
            }
            return true;
          }),
        };
      }
      throw err;
    }
  },

  async listTurnstileDeniedAuditLogs(orgId: string): Promise<AuditLogDoc[]> {
    try {
      const page = await firestoreService.getPaginated('audit_logs', {
        where: [
          { field: 'orgId', op: '==', value: orgId },
          { field: 'targetCollection', op: '==', value: 'turnstile_logs' },
        ],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 50,
        enforceActiveOrg: false,
      });
      return page.items.filter((a) => a.actionType === 'turnstile_denied');
    } catch (err) {
      if (isMissingIndexErr(err)) {
        const fallback = await firestoreService.getPaginated('audit_logs', {
          where: [
            { field: 'orgId', op: '==', value: orgId },
            { field: 'targetCollection', op: '==', value: 'turnstile_logs' },
          ],
          limit: 50,
          enforceActiveOrg: false,
        });
        return fallback.items
          .filter((a) => a.actionType === 'turnstile_denied')
          .sort(
            (a, b) =>
              (extractTimestampMs(b.createdAt) ?? 0) -
              (extractTimestampMs(a.createdAt) ?? 0)
          );
      }
      throw err;
    }
  },

  async listOrgMembersWithCards(orgId: string): Promise<MemberWithCardsRow[]> {
    const tokenPrefix = `turnstile_card:${orgId}:`;
    const [{ memberships, directory }, cardPage] = await Promise.all([
      this.getOrgMemberDirectory(orgId),
      firestoreService
        .getPaginated('user_devices', {
          where: [
            { field: 'fcmToken', op: '>=', value: tokenPrefix },
            { field: 'fcmToken', op: '<', value: `${tokenPrefix}\uf8ff` },
          ],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as UserDeviceDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
    ]);

    const cardsByUser = new Map<string, BoundCardSummary[]>();
    for (const dev of cardPage.items) {
      const parsed = parseTurnstileCardDevice(dev);
      if (!parsed) continue;
      const list = cardsByUser.get(dev.userId) ?? [];
      list.push(parsed);
      cardsByUser.set(dev.userId, list);
    }

    return memberships.map((membership) => {
      const meta = directory[membership.userId];
      return {
        membership,
        fullName: meta?.fullName ?? resolveMemberName(membership),
        email: meta?.email ?? membership.userSnapshot?.email ?? '',
        roleId: membership.roleId,
        className: meta?.className ?? null,
        cards: cardsByUser.get(membership.userId) ?? [],
      };
    });
  },

  async listMyTurnstileCards(userId: string): Promise<BoundCardSummary[]> {
    const cleanUid = userId.trim();
    if (!cleanUid) return [];
    const page = await firestoreService.getPaginated('user_devices', {
      where: [{ field: 'userId', op: '==', value: cleanUid }],
      limit: 20,
      enforceActiveOrg: false,
    });
    return page.items
      .map((dev) => parseTurnstileCardDevice(dev))
      .filter((c): c is BoundCardSummary => c !== null && c.isActive);
  },

  async listTodayLibraryReservationsForDesk(
    orgId: string,
    reservationDate = getTodayIsoInIstanbul()
  ): Promise<DeskReservationRow[]> {
    const [resPage, seatPage, { directory }] = await Promise.all([
      firestoreService.getPaginated('library_reservations', {
        where: [
          { field: 'orgId', op: '==', value: orgId },
          { field: 'reservationDate', op: '==', value: reservationDate },
        ],
        limit: 100,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('library_seats', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as LibrarySeatDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
      this.getOrgMemberDirectory(orgId),
    ]);

    const seatMap = new Map<string, LibrarySeatDoc>();
    for (const seat of seatPage.items) {
      seatMap.set(seat.id, seat);
    }

    return resPage.items
      .map((reservation) => {
        const seat = seatMap.get(reservation.seatId);
        const member = directory[reservation.studentId];
        return {
          reservation,
          seatCode: seat?.seatCode ?? reservation.seatId,
          zoneName: seat?.zoneName ?? 'Genel Salon',
          studentName: member?.fullName ?? 'Öğrenci',
        };
      })
      .sort((a, b) =>
        a.reservation.startTime.localeCompare(b.reservation.startTime)
      );
  },

  async listOrgEventsForDesk(orgId: string): Promise<AcademyEventDoc[]> {
    try {
      const page = await firestoreService.getPaginated('academy_events', {
        where: [{ field: 'orgId', op: '==', value: orgId }],
        orderBy: [{ field: 'startsAt', direction: 'desc' }],
        limit: 30,
        enforceActiveOrg: false,
      });
      return page.items;
    } catch (err) {
      if (isMissingIndexErr(err)) {
        const fallback = await firestoreService.getPaginated('academy_events', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          limit: 30,
          enforceActiveOrg: false,
        });
        return fallback.items;
      }
      throw err;
    }
  },

  async listEventRegistrationsForDesk(
    eventId: string,
    eventTitle: string
  ): Promise<DeskEventTicketRow[]> {
    const page = await firestoreService.getPaginated('event_registrations', {
      where: [{ field: 'eventId', op: '==', value: eventId }],
      limit: 100,
      enforceActiveOrg: false,
    });
    return page.items.map((registration) => ({
      registration,
      eventTitle,
    }));
  },

  buildAttendanceCsvExport(
    logs: ReadonlyArray<TurnstileLogDoc>,
    directory: Record<string, MemberDirectoryMeta>
  ): string {
    const headers = [
      'Tarih / Saat',
      'Kişi / Ziyaretçi',
      'E-posta',
      'Sınıf',
      'Kategori',
      'Yön',
      'Yöntem',
      'Kapı',
      'Geç Giriş',
      'Veli Bildirimi',
      'Kod / Bilet',
    ];
    const escapeCell = (val: string) =>
      `"${val.replace(/"/g, '""')}"`;

    const lines = [headers.map(escapeCell).join(',')];
    for (const log of logs) {
      const ms = extractTimestampMs(log.occurredAt);
      const timeText = ms
        ? new Intl.DateTimeFormat('tr-TR', {
            dateStyle: 'short',
            timeStyle: 'medium',
          }).format(new Date(ms))
        : '';
      const meta = log.userId ? directory[log.userId] : undefined;
      const personName = log.visitorName || meta?.fullName || 'Ziyaretçi / Üye';
      const row = [
        timeText,
        personName,
        meta?.email ?? '-',
        meta?.className ?? '-',
        log.entryCategory,
        log.direction === 'in' ? 'Giriş' : 'Çıkış',
        log.accessMethod,
        log.gateId,
        log.isLate ? 'Evet' : 'Hayır',
        log.parentNotified ? 'Gönderildi' : 'Hayır',
        log.qrTokenUsed ?? '-',
      ];
      lines.push(row.map(escapeCell).join(','));
    }
    return `\uFEFF${lines.join('\r\n')}`;
  },
};
