"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Timestamp = exports.FieldValue = exports.db = exports.adminApp = exports.FIRESTORE_DATABASE_ID = void 0;
// FILE: functions/src/infra/firebase-admin.ts
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
Object.defineProperty(exports, "FieldValue", { enumerable: true, get: function () { return firestore_1.FieldValue; } });
Object.defineProperty(exports, "Timestamp", { enumerable: true, get: function () { return firestore_1.Timestamp; } });
exports.FIRESTORE_DATABASE_ID = process.env.FIRESTORE_DATABASE_ID?.trim() || 'omernasuhakademi2';
exports.adminApp = (0, app_1.getApps)().length ? (0, app_1.getApp)() : (0, app_1.initializeApp)();
exports.db = (0, firestore_1.getFirestore)(exports.adminApp, exports.FIRESTORE_DATABASE_ID);
//# sourceMappingURL=firebase-admin.js.map