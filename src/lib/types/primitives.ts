// FILE: src/lib/types/primitives.ts
import type { FieldValue, Timestamp } from 'firebase/firestore';

export type FirestoreTimestamp = Timestamp;
export type TimestampInput = Timestamp | FieldValue;

/** YYYY-MM-DD */
export type ISODateString = `${number}-${number}-${number}` | string;

/** YYYY-MM */
export type MonthKey = `${number}-${number}` | string;

/** HH:mm or HH:mm:ss */
export type TimeHHMM = `${number}:${number}` | string;

/** YYYY-MM-DD | YYYY-Www | YYYY-MM */
export type PeriodKey = ISODateString | `${number}-W${number}` | MonthKey;

export interface SoftDeletable {
  isDeleted: boolean;
  deletedAt: FirestoreTimestamp | null;
  deletedBy: string | null;
}

export interface SoftDeletableFlagOnly {
  isDeleted: boolean;
}

export interface AuditableTimestamps {
  createdAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface TTLExpirable {
  expiresAt: FirestoreTimestamp | null;
}

type ReplaceTimestampsForWrite<T> = {
  [K in keyof T]: T[K] extends FirestoreTimestamp
    ? TimestampInput
    : T[K] extends FirestoreTimestamp | null
      ? TimestampInput | null
      : T[K];
};

type OptionalLifecycleKeys =
  | 'createdAt'
  | 'updatedAt'
  | 'isDeleted'
  | 'deletedAt'
  | 'deletedBy'
  | 'expiresAt';

export type CreateDocInput<T> = Omit<
  ReplaceTimestampsForWrite<T>,
  Extract<keyof T, OptionalLifecycleKeys>
> &
  Partial<Pick<ReplaceTimestampsForWrite<T>, Extract<keyof T, OptionalLifecycleKeys>>>;

export type UpdateDocInput<T> = Partial<
  Omit<ReplaceTimestampsForWrite<T>, 'id' | 'uid' | 'createdAt'>
>;

export interface PaginatedResult<T, C = unknown> {
  items: T[];
  nextCursor: string | null;
  lastCursor: C | null;
  hasMore: boolean;
}
