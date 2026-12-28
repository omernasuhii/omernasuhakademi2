// FILE: src/lib/services/error.service.ts
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import { TTL_DAYS } from '@/lib/types/constants';
import { computeExpiresAt, redactSensitiveData } from '@/lib/utils/service-guards';

export type ErrorSeverity = 'warning' | 'error' | 'critical';

export type ErrorCode =
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'FAILED_PRECONDITION'
  | 'RESOURCE_EXHAUSTED'
  | 'UNAVAILABLE'
  | 'UNAUTHENTICATED'
  | 'INVALID_ARGUMENT'
  | 'BASE64_MEDIA_FORBIDDEN'
  | 'SERVER_ONLY_COLLECTION'
  | 'SOFT_DELETE_NOT_SUPPORTED'
  | 'PAGINATION_LIMIT_INVALID'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR'
  | (string & {});

export interface ErrorCaptureContext {
  userId?: string | null;
  source?: 'client' | 'server' | 'worker';
  severity?: ErrorSeverity;
  errorCode?: string | null;
  routePath?: string | null;
  collection?: string;
  docId?: string;
  operation?: string;
  metadata?: Record<string, unknown>;
}

export interface AppErrorOptions {
  code: ErrorCode;
  userMessage: string;
  i18nKey?: string;
  severity?: ErrorSeverity;
  cause?: unknown;
  context?: Record<string, unknown>;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly userMessage: string;
  public readonly i18nKey: string;
  public readonly severity: ErrorSeverity;
  public readonly cause?: unknown;
  public readonly context: Record<string, unknown>;

  constructor(
    codeOrOptions: ErrorCode | AppErrorOptions,
    userMessageFallback?: string,
    severityFallback: ErrorSeverity = 'error',
    contextFallback?: Record<string, unknown>
  ) {
    if (typeof codeOrOptions === 'string') {
      const msg = userMessageFallback ?? DEFAULT_ERROR_MESSAGES[codeOrOptions]?.tr ?? codeOrOptions;
      super(msg);
      this.name = 'AppError';
      this.code = codeOrOptions;
      this.userMessage = msg;
      this.i18nKey =
        DEFAULT_ERROR_MESSAGES[codeOrOptions]?.i18nKey ??
        `errors.${codeOrOptions.toLowerCase()}`;
      this.severity = severityFallback;
      this.context = contextFallback ?? {};
    } else {
      super(codeOrOptions.userMessage);
      this.name = 'AppError';
      this.code = codeOrOptions.code;
      this.userMessage = codeOrOptions.userMessage;
      this.i18nKey =
        codeOrOptions.i18nKey ?? `errors.${String(codeOrOptions.code).toLowerCase()}`;
      this.severity = codeOrOptions.severity ?? 'error';
      this.cause = codeOrOptions.cause;
      this.context = codeOrOptions.context ?? {};
    }
  }
}

const DEFAULT_ERROR_MESSAGES: Record<
  string,
  { i18nKey: string; tr: string; severity: ErrorSeverity }
> = {
  PERMISSION_DENIED: {
    i18nKey: 'errors.permission_denied',
    tr: 'Bu işlem için yetkiniz bulunmuyor.',
    severity: 'warning',
  },
  NOT_FOUND: {
    i18nKey: 'errors.not_found',
    tr: 'İstenen kayıt bulunamadı.',
    severity: 'warning',
  },
  ALREADY_EXISTS: {
    i18nKey: 'errors.already_exists',
    tr: 'Bu kayıt zaten mevcut.',
    severity: 'warning',
  },
  FAILED_PRECONDITION: {
    i18nKey: 'errors.failed_precondition',
    tr: 'İşlem ön koşulları sağlanamadı veya eksik indeks mevcut.',
    severity: 'error',
  },
  RESOURCE_EXHAUSTED: {
    i18nKey: 'errors.resource_exhausted',
    tr: 'Günlük kullanım veya sorgu kotası aşıldı. Lütfen daha sonra tekrar deneyin.',
    severity: 'critical',
  },
  UNAVAILABLE: {
    i18nKey: 'errors.unavailable',
    tr: 'Sunucuya şu anda ulaşılamıyor. İnternet bağlantınızı kontrol edin.',
    severity: 'warning',
  },
  UNAUTHENTICATED: {
    i18nKey: 'errors.unauthenticated',
    tr: 'Oturum süreniz dolmuş veya giriş yapılmamış. Lütfen yeniden giriş yapın.',
    severity: 'warning',
  },
  INVALID_ARGUMENT: {
    i18nKey: 'errors.invalid_argument',
    tr: 'Geçersiz veri veya parametre gönderildi.',
    severity: 'warning',
  },
  BASE64_MEDIA_FORBIDDEN: {
    i18nKey: 'errors.base64_media_forbidden',
    tr: 'Veritabanına doğrudan Base64 görsel/dosya kaydedilemez. Lütfen Cloud Storage kullanın.',
    severity: 'error',
  },
  SERVER_ONLY_COLLECTION: {
    i18nKey: 'errors.server_only_collection',
    tr: 'Bu veri tablosu yalnızca sunucu tarafından güncellenebilir.',
    severity: 'critical',
  },
  SOFT_DELETE_NOT_SUPPORTED: {
    i18nKey: 'errors.soft_delete_not_supported',
    tr: 'Bu koleksiyon geri dönüşümlü silme (Soft Delete) desteklemiyor.',
    severity: 'error',
  },
  PAGINATION_LIMIT_INVALID: {
    i18nKey: 'errors.pagination_limit_invalid',
    tr: 'Liste sorgularında geçerli bir sayfa limiti (1–100) zorunludur.',
    severity: 'warning',
  },
  NETWORK_ERROR: {
    i18nKey: 'errors.network_error',
    tr: 'Ağ bağlantısı sırasında bir sorun oluştu.',
    severity: 'warning',
  },
  UNKNOWN_ERROR: {
    i18nKey: 'errors.unknown_error',
    tr: 'Beklenmeyen bir sistem hatası oluştu.',
    severity: 'error',
  },
};

function extractFirebaseCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const maybeCode = (error as { code?: unknown }).code;
  if (typeof maybeCode === 'string' && maybeCode.trim().length > 0) {
    return maybeCode.trim();
  }
  return null;
}

export function normalizeError(
  error: unknown,
  fallbackContext?: Record<string, unknown>
): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'userMessage' in error &&
    typeof (error as { code: unknown }).code === 'string' &&
    typeof (error as { userMessage: unknown }).userMessage === 'string'
  ) {
    const guardErr = error as {
      code: string;
      userMessage: string;
      severity?: ErrorSeverity;
      context?: Record<string, unknown>;
    };
    return new AppError({
      code: guardErr.code,
      userMessage: guardErr.userMessage,
      severity: guardErr.severity ?? 'error',
      cause: error,
      context: { ...(guardErr.context ?? {}), ...(fallbackContext ?? {}) },
    });
  }

  const rawCode = extractFirebaseCode(error);
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Bilinmeyen hata';

  const normalizedSwitchCode = rawCode
    ? rawCode.replace(/^(firestore|auth|storage|functions)\//, '').toLowerCase()
    : '';

  if (
    normalizedSwitchCode === 'permission-denied' ||
    rawMessage.includes('Missing or insufficient permissions')
  ) {
    return new AppError({
      code: 'PERMISSION_DENIED',
      userMessage: DEFAULT_ERROR_MESSAGES.PERMISSION_DENIED.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.PERMISSION_DENIED.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  if (normalizedSwitchCode === 'not-found') {
    return new AppError({
      code: 'NOT_FOUND',
      userMessage: DEFAULT_ERROR_MESSAGES.NOT_FOUND.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.NOT_FOUND.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  if (normalizedSwitchCode === 'already-exists') {
    return new AppError({
      code: 'ALREADY_EXISTS',
      userMessage: DEFAULT_ERROR_MESSAGES.ALREADY_EXISTS.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.ALREADY_EXISTS.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  if (
    normalizedSwitchCode === 'failed-precondition' ||
    rawMessage.toLowerCase().includes('requires an index') ||
    rawMessage.toLowerCase().includes('composite index')
  ) {
    return new AppError({
      code: 'FAILED_PRECONDITION',
      userMessage: DEFAULT_ERROR_MESSAGES.FAILED_PRECONDITION.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.FAILED_PRECONDITION.i18nKey,
      severity: 'error',
      cause: error,
      context: fallbackContext,
    });
  }

  if (
    normalizedSwitchCode === 'resource-exhausted' ||
    rawMessage.toLowerCase().includes('quota exceeded')
  ) {
    return new AppError({
      code: 'RESOURCE_EXHAUSTED',
      userMessage: DEFAULT_ERROR_MESSAGES.RESOURCE_EXHAUSTED.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.RESOURCE_EXHAUSTED.i18nKey,
      severity: 'critical',
      cause: error,
      context: fallbackContext,
    });
  }

  if (
    normalizedSwitchCode === 'unavailable' ||
    rawMessage.toLowerCase().includes('client is offline')
  ) {
    return new AppError({
      code: 'UNAVAILABLE',
      userMessage: DEFAULT_ERROR_MESSAGES.UNAVAILABLE.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.UNAVAILABLE.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  if (
    normalizedSwitchCode === 'unauthenticated' ||
    normalizedSwitchCode === 'user-token-expired' ||
    normalizedSwitchCode === 'invalid-user-token'
  ) {
    return new AppError({
      code: 'UNAUTHENTICATED',
      userMessage: DEFAULT_ERROR_MESSAGES.UNAUTHENTICATED.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.UNAUTHENTICATED.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  if (normalizedSwitchCode === 'invalid-argument') {
    const isCallableValidationMsg =
      Boolean(rawCode?.startsWith('functions/')) &&
      rawMessage.trim().length > 0 &&
      !/^internal$/i.test(rawMessage.trim());
    return new AppError({
      code: 'INVALID_ARGUMENT',
      userMessage: isCallableValidationMsg
        ? rawMessage
        : DEFAULT_ERROR_MESSAGES.INVALID_ARGUMENT.tr,
      i18nKey: DEFAULT_ERROR_MESSAGES.INVALID_ARGUMENT.i18nKey,
      severity: 'warning',
      cause: error,
      context: fallbackContext,
    });
  }

  return new AppError({
    code: rawCode ?? 'UNKNOWN_ERROR',
    userMessage: DEFAULT_ERROR_MESSAGES.UNKNOWN_ERROR.tr,
    i18nKey: DEFAULT_ERROR_MESSAGES.UNKNOWN_ERROR.i18nKey,
    severity: 'error',
    cause: error,
    context: fallbackContext,
  });
}

const DEDUP_WINDOW_MS = 10_000;
const recentErrorTimestamps = new Map<string, number>();
let isWritingErrorLog = false;

function getCurrentRoutePath(override?: string | null): string | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof window !== 'undefined' && window.location) {
    return window.location.pathname;
  }
  return null;
}

function shouldThrottleError(errorCode: string, routePath: string | null): boolean {
  const now = Date.now();
  const key = `${errorCode}::${routePath ?? '/'}`;
  const lastAt = recentErrorTimestamps.get(key);

  if (lastAt !== undefined && now - lastAt < DEDUP_WINDOW_MS) {
    return true;
  }

  recentErrorTimestamps.set(key, now);

  if (recentErrorTimestamps.size > 200) {
    for (const [k, timestamp] of recentErrorTimestamps.entries()) {
      if (now - timestamp >= DEDUP_WINDOW_MS) {
        recentErrorTimestamps.delete(k);
      }
    }
  }

  return false;
}

export const errorService = {
  normalize: normalizeError,

  async capture(
    error: unknown,
    context: ErrorCaptureContext = {}
  ): Promise<AppError> {
    const appError = normalizeError(error, context.metadata);
    const routePath = getCurrentRoutePath(context.routePath);
    const errorCode = context.errorCode ?? appError.code ?? 'UNKNOWN_ERROR';

    if (isWritingErrorLog || shouldThrottleError(errorCode, routePath)) {
      return appError;
    }

    const resolvedUserId =
      context.userId !== undefined
        ? context.userId
        : (auth.currentUser?.uid ?? null);

    const rawMetadata: Record<string, unknown> = {
      ...appError.context,
      ...(context.metadata ?? {}),
      ...(context.collection ? { collection: context.collection } : {}),
      ...(context.docId ? { docId: context.docId } : {}),
      ...(context.operation ? { operation: context.operation } : {}),
    };

    const safeMetadata = (redactSensitiveData(rawMetadata) ?? {}) as Record<
      string,
      unknown
    >;

    const rawErrorMessage =
      error instanceof Error ? error.message : appError.message;
    const rawErrorStack =
      error instanceof Error && typeof error.stack === 'string'
        ? error.stack.slice(0, 4000)
        : null;

    if (import.meta.env?.DEV) {
      console.warn('[errorService.capture]', {
        errorCode,
        rawErrorMessage,
        routePath,
        metadata: safeMetadata,
      });
    }

    if (!auth.currentUser) {
      console.error('[errorService:unauthenticated]', {
        errorCode,
        message: rawErrorMessage,
        routePath,
        metadata: safeMetadata,
      });
      return appError;
    }

    isWritingErrorLog = true;
    try {
      const errorDocRef = doc(collection(db, 'error_logs'));
      await setDoc(errorDocRef, {
        id: errorDocRef.id,
        userId: resolvedUserId,
        source: context.source ?? 'client',
        severity: context.severity ?? appError.severity,
        errorCode: String(errorCode).slice(0, 64),
        errorMessage: String(rawErrorMessage).slice(0, 2000),
        errorStack: rawErrorStack,
        routePath: routePath ? routePath.slice(0, 255) : null,
        metadata: safeMetadata,
        status: 'open',
        createdAt: serverTimestamp(),
        expiresAt: computeExpiresAt(TTL_DAYS.error_logs),
      });
    } catch (writeErr) {
      // Sonsuz Döngü Koruması (Circuit Breaker):
      // error_logs yazımı başarısız olursa tekrar capture ÇAĞIRMAZ.
      console.error('[errorService:circuit-breaker] error_logs kaydı yazılamadı:', {
        originalErrorCode: errorCode,
        originalMessage: rawErrorMessage,
        writeError:
          writeErr instanceof Error ? writeErr.message : String(writeErr),
      });
    } finally {
      isWritingErrorLog = false;
    }

    return appError;
  },
};
