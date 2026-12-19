// FILE: functions/src/infra/firebase-admin.ts
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type Firestore,
} from 'firebase-admin/firestore';

export const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID?.trim() || 'omernasuhakademi2';

export const adminApp: App = getApps().length ? getApp() : initializeApp();

export const db: Firestore = getFirestore(adminApp, FIRESTORE_DATABASE_ID);

export { FieldValue, Timestamp };
