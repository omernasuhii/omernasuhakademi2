// FILE: src/lib/services/functions-client.service.ts
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
  type Functions,
} from 'firebase/functions';
import { app } from '@/lib/infra/firebase';
import type {
  ContextType,
  FamilyLinkStatus,
  FamilyRelationType,
  LinkAccessStatus,
  PrepaidTierCode,
  ProviderRole,
} from '@/lib/types/constants';
import type { FamilyPermissions } from '@/lib/types/domains/identity';
import { AppError, errorService } from './error.service';

const FUNCTIONS_REGION = 'europe-west1';

let functionsInstance: Functions | null = null;
let emulatorConnected = false;

function getFunctionsClient(): Functions {
  if (!functionsInstance) {
    functionsInstance = getFunctions(app, FUNCTIONS_REGION);
    const metaEnv = (import.meta.env ?? {}) as Record<string, string | undefined>;
    if (!emulatorConnected && metaEnv.VITE_USE_FIREBASE_EMULATOR === 'true') {
      const port = Number(metaEnv.VITE_FUNCTIONS_EMULATOR_PORT || '5001');
      connectFunctionsEmulator(
        functionsInstance,
        '127.0.0.1',
        Number.isFinite(port) && port > 0 ? port : 5001
      );
      emulatorConnected = true;
    }
  }
  return functionsInstance;
}

function mapFunctionsError(err: unknown, operation: string): AppError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  if (rawMessage.includes('ANTI_POACHING_VIOLATION')) {
    return new AppError(
      'ANTI_POACHING_VIOLATION',
      'Kurum İçi Engelleme (Anti-Poaching): Bağlı olduğunuz kurumun eğitimcisine bağımsız kanaldan koçluk talebi gönderemezsiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('MAX_ACTIVE_COACH_EXCEEDED')) {
    return new AppError(
      'MAX_ACTIVE_COACH_EXCEEDED',
      'Aynı anda yalnızca 1 aktif koç ile çalışabilirsiniz. Yeni koç seçmek için mevcut koçluk bağınızı sonlandırmalısınız.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_ALREADY_HAS_ACTIVE_COACH')) {
    return new AppError(
      'STUDENT_ALREADY_HAS_ACTIVE_COACH',
      'Bu öğrenci şu anda başka bir aktif koç ile çalışmaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INSUFFICIENT_WALLET_BALANCE')) {
    return new AppError(
      'INSUFFICIENT_WALLET_BALANCE',
      rawMessage.replace(/^.*INSUFFICIENT_WALLET_BALANCE:\s*/, '') ||
        '28 günlük aktivasyon için sistem cüzdan bakiyeniz yetersiz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('SANDBOX_TOPUP_DISABLED_IN_PRODUCTION')) {
    return new AppError(
      'SANDBOX_TOPUP_DISABLED',
      'Test bakiye yükleme canlı üretim ortamında yalnızca Süper Admin veya Emulator/Staging ortamında kullanılabilir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('ROLE_NOT_ALLOWED')) {
    return new AppError(
      'ROLE_NOT_ALLOWED',
      'Seçilen rol bireysel kurulum ile atanamaz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_ONBOARDING_INPUT')) {
    return new AppError(
      'INVALID_ONBOARDING_INPUT',
      rawMessage.replace(/^.*INVALID_ONBOARDING_INPUT:\s*/, '') ||
        'Kurulum bilgileri geçerli formatta değil.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_NOT_FOUND')) {
    return new AppError(
      'STUDENT_NOT_FOUND',
      'Girilen e-posta adresi veya davet kodu ile eşleşen aktif bir öğrenci hesabı bulunamadı.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('SELF_LINK_NOT_ALLOWED')) {
    return new AppError(
      'SELF_LINK_NOT_ALLOWED',
      'Kendi hesabınızı çocuk olarak bağlayamazsınız.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('FAMILY_LINK_ALREADY_EXISTS')) {
    return new AppError(
      'FAMILY_LINK_ALREADY_EXISTS',
      'Bu öğrenci ile zaten aktif veya onay bekleyen bir veli bağlantınız bulunuyor.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('KVKK_CONSENT_REQUIRED')) {
    return new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Bu işlem için aktif veli bağlantısı ve KVKK açık rıza onayı zorunludur.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('NO_ACTIVE_COACH')) {
    return new AppError(
      'NO_ACTIVE_COACH',
      'Öğrencinin şu anda iletişim kurulabilecek aktif bir eğitim koçu bulunmuyor.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('AI_QUOTA_EXCEEDED')) {
    return new AppError(
      'AI_QUOTA_EXCEEDED',
      rawMessage.replace(/^.*AI_QUOTA_EXCEEDED:\s*/, '') ||
        'Yapay zeka soru/analiz kotanız dolmuştur.',
      'warning',
      { operation }
    );
  }
  if (/GEMINI_.*MISSING/i.test(rawMessage)) {
    return new AppError(
      'AI_SERVICE_KEY_MISSING',
      'Sunucu ortamında Gemini AI gizli anahtarı tanımlı değil. Secret Manager üzerinden tanımlama yapılmalıdır.',
      'error',
      { operation }
    );
  }
  if (rawMessage.includes('PROMPT_INJECTION_BLOCKED')) {
    return new AppError(
      'PROMPT_INJECTION_BLOCKED',
      rawMessage.replace(/^.*PROMPT_INJECTION_BLOCKED:\s*/, '') ||
        'Güvenlik politikası gereği bu istem işlenemiyor. Lütfen yalnızca ders ve sınav çalışması soruları sorun.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STORAGE_PATH_FORBIDDEN')) {
    return new AppError(
      'STORAGE_PATH_FORBIDDEN',
      'Yalnızca kendi soru görsellerinizi çözümleyebilirsiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('AI_COOLDOWN_ACTIVE')) {
    const rawDetails =
      err && typeof err === 'object' && 'details' in err
        ? (err as { details?: unknown }).details
        : null;
    const remainingFromDetails =
      rawDetails &&
      typeof rawDetails === 'object' &&
      'remainingSeconds' in rawDetails &&
      typeof (rawDetails as { remainingSeconds?: unknown }).remainingSeconds ===
        'number'
        ? (rawDetails as { remainingSeconds: number }).remainingSeconds
        : null;
    const matchSeconds = rawMessage.match(/(\d+)\s*saniye/);
    const remainingSeconds =
      remainingFromDetails ??
      (matchSeconds ? Number(matchSeconds[1]) : 300);
    return new AppError(
      'AI_COOLDOWN_ACTIVE',
      rawMessage.replace(/^.*AI_COOLDOWN_ACTIVE:\s*/, '') ||
        'Aynı kayıt için yeniden yapay zeka yorumu üretmeden önce kısa bir süre beklemelisiniz.',
      'warning',
      { operation, remainingSeconds }
    );
  }
  if (rawMessage.includes('EXAM_ANALYSIS_ITEMS_REQUIRED')) {
    return new AppError(
      'EXAM_ANALYSIS_ITEMS_REQUIRED',
      rawMessage.replace(/^.*EXAM_ANALYSIS_ITEMS_REQUIRED:\s*/, '') ||
        'Önce en az 1 konu hatası ekleyip analizi kaydetmelisiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INSIGHT_GENERATION_FORBIDDEN')) {
    return new AppError(
      'INSIGHT_GENERATION_FORBIDDEN',
      'Bu kayıt için yapay zeka yorumu üretme yetkiniz bulunmamaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_CONTEXT_REQUIRED')) {
    return new AppError(
      'STUDENT_CONTEXT_REQUIRED',
      'Taslak program, rapor yorumu veya risk müdahale modları için portföyünüzden bir öğrenci seçmelisiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INSTITUTION_ADMIN_REQUIRED')) {
    return new AppError(
      'INSTITUTION_ADMIN_REQUIRED',
      rawMessage.replace(/^.*INSTITUTION_ADMIN_REQUIRED:\s*/, '') ||
        'Bu işlem için aktif Kurum Yöneticisi (institution_admin) yetkisi gereklidir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('ORG_SUSPENDED')) {
    return new AppError(
      'ORG_SUSPENDED',
      rawMessage.replace(/^.*ORG_SUSPENDED:\s*/, '') ||
        'Kurum hesabı askıda olduğu için işlem gerçekleştirilemez.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_ALREADY_IN_ANOTHER_ORG')) {
    return new AppError(
      'STUDENT_ALREADY_IN_ANOTHER_ORG',
      rawMessage.replace(/^.*STUDENT_ALREADY_IN_ANOTHER_ORG:\s*/, '') ||
        'Bu öğrenci şu anda başka bir aktif eğitim kurumuna (dershane/kolej) kayıtlıdır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('ORG_STUDENT_QUOTA_EXCEEDED')) {
    return new AppError(
      'ORG_STUDENT_QUOTA_EXCEEDED',
      rawMessage.replace(/^.*ORG_STUDENT_QUOTA_EXCEEDED:\s*/, '') ||
        'Kurum lisans öğrenci koltuk kotası dolmuştur.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('OWNER_SELF_LOCKOUT_PREVENTED')) {
    return new AppError(
      'OWNER_SELF_LOCKOUT_PREVENTED',
      rawMessage.replace(/^.*OWNER_SELF_LOCKOUT_PREVENTED:\s*/, '') ||
        'Kurum sahibi kendi kurumsal yönetici üyeliğini silemez veya askıya alamaz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STAFF_USER_NOT_FOUND')) {
    return new AppError(
      'STAFF_USER_NOT_FOUND',
      rawMessage.replace(/^.*STAFF_USER_NOT_FOUND:\s*/, '') ||
        'Belirtilen e-posta veya kullanıcı ID ile eşleşen aktif bir hesap bulunamadı.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('PAYMENT_REQUIRED_USE_CHECKOUT')) {
    return new AppError(
      'PAYMENT_REQUIRED_USE_CHECKOUT',
      rawMessage.replace(/^.*PAYMENT_REQUIRED_USE_CHECKOUT:\s*/, '') ||
        'Ücretli işlem için ödeme adımının tamamlanması gerekmektedir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('DESK_ALREADY_RESERVED')) {
    return new AppError(
      'DESK_ALREADY_RESERVED',
      rawMessage.replace(/^.*DESK_ALREADY_RESERVED:\s*/, '') ||
        'Seçtiğiniz masa bu tarih ve saat aralığında başka bir rezervasyon tarafından tutulmaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_RESERVATION_CONFLICT')) {
    return new AppError(
      'STUDENT_RESERVATION_CONFLICT',
      rawMessage.replace(/^.*STUDENT_RESERVATION_CONFLICT:\s*/, '') ||
        'Aynı tarih ve saat aralığında çakışan başka bir masa rezervasyonunuz bulunmaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('TURNSTILE_OPERATOR_REQUIRED')) {
    return new AppError(
      'TURNSTILE_OPERATOR_REQUIRED',
      rawMessage.replace(/^.*TURNSTILE_OPERATOR_REQUIRED:\s*/, '') ||
        'Turnike ve danışma işlemleri için aktif görevli veya yönetici yetkisi gereklidir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('DUPLICATE_SCAN_DEBOUNCE')) {
    return new AppError(
      'DUPLICATE_SCAN_DEBOUNCE',
      rawMessage.replace(/^.*DUPLICATE_SCAN_DEBOUNCE:\s*/, '') ||
        '20 saniye içinde mükerrer okutma engellendi.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('CARD_UID_ALREADY_ASSIGNED')) {
    return new AppError(
      'CARD_UID_ALREADY_ASSIGNED',
      rawMessage.replace(/^.*CARD_UID_ALREADY_ASSIGNED:\s*/, '') ||
        'Bu RFID / NFC kart UID başka bir kullanıcıya aktif olarak tanımlıdır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_OR_CANCELLED_TICKET')) {
    return new AppError(
      'INVALID_OR_CANCELLED_TICKET',
      rawMessage.replace(/^.*INVALID_OR_CANCELLED_TICKET:\s*/, '') ||
        'Etkinlik bileti geçersiz veya iptal edilmiştir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_OR_EXPIRED_RESERVATION')) {
    return new AppError(
      'INVALID_OR_EXPIRED_RESERVATION',
      rawMessage.replace(/^.*INVALID_OR_EXPIRED_RESERVATION:\s*/, '') ||
        'Masa rezervasyonu geçersiz veya süresi dolmuştur.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('UNKNOWN_CARD_OR_CODE')) {
    return new AppError(
      'UNKNOWN_CARD_OR_CODE',
      rawMessage.replace(/^.*UNKNOWN_CARD_OR_CODE:\s*/, '') ||
        'Tanımsız kart UID veya erişim kodu.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('NO_ACTIVE_ORG_ACCESS')) {
    return new AppError(
      'NO_ACTIVE_ORG_ACCESS',
      rawMessage.replace(/^.*NO_ACTIVE_ORG_ACCESS:\s*/, '') ||
        'Kullanıcının bu kurum veya kütüphanede aktif erişim yetkisi bulunmuyor.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('LIBRARY_DATE_BLOCKED')) {
    return new AppError(
      'LIBRARY_DATE_BLOCKED',
      rawMessage.replace(/^.*LIBRARY_DATE_BLOCKED:\s*/, '') ||
        'Seçilen tarih kütüphane tarafından tatil/kapalı gün olarak işaretlenmiştir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('RESERVATION_CANCEL_WINDOW_PASSED')) {
    return new AppError(
      'RESERVATION_CANCEL_WINDOW_PASSED',
      rawMessage.replace(/^.*RESERVATION_CANCEL_WINDOW_PASSED:\s*/, '') ||
        'İptal süresi geçtiği için bu rezervasyon iptal edilemez.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('LIBRARY_STAFF_REQUIRED')) {
    return new AppError(
      'LIBRARY_STAFF_REQUIRED',
      rawMessage.replace(/^.*LIBRARY_STAFF_REQUIRED:\s*/, '') ||
        'Bu işlem için aktif Kütüphane Yöneticisi veya Danışma yetkisi gereklidir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INSUFFICIENT_STOCK')) {
    return new AppError(
      'INSUFFICIENT_STOCK',
      rawMessage.replace(/^.*INSUFFICIENT_STOCK:\s*/, '') ||
        'Seçili ürün için yeterli stok bulunmamaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STORE_DOES_NOT_SHIP_TO_CITY')) {
    return new AppError(
      'STORE_DOES_NOT_SHIP_TO_CITY',
      rawMessage.replace(/^.*STORE_DOES_NOT_SHIP_TO_CITY:\s*/, '') ||
        'Seçili mağaza veya ürün bu şehre kargo gönderimi yapmamaktadır.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_COUPON')) {
    return new AppError(
      'INVALID_COUPON',
      rawMessage.replace(/^.*INVALID_COUPON:\s*/, '') ||
        'Girilen kupon kodu geçersiz veya süresi dolmuş.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('ORDER_STATUS_CONFLICT')) {
    return new AppError(
      'ORDER_STATUS_CONFLICT',
      rawMessage.replace(/^.*ORDER_STATUS_CONFLICT:\s*/, '') ||
        'Sipariş durumu bu geçiş işlemi için uygun değil.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STORE_ADMIN_REQUIRED')) {
    return new AppError(
      'STORE_ADMIN_REQUIRED',
      rawMessage.replace(/^.*STORE_ADMIN_REQUIRED:\s*/, '') ||
        'Bu işlem için aktif Mağaza Yöneticisi yetkisi gereklidir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('PUBLISHER_ROLE_REQUIRED')) {
    return new AppError(
      'PUBLISHER_ROLE_REQUIRED',
      rawMessage.replace(/^.*PUBLISHER_ROLE_REQUIRED:\s*/, '') ||
        'Bu işlem için aktif Yayıncı (Publisher) yetkisi gereklidir.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_PHONE')) {
    return new AppError(
      'INVALID_PHONE',
      rawMessage.replace(/^.*INVALID_PHONE:\s*/, '') ||
        'Geçerli bir Türkiye cep telefonu numarası (+90 5XX...) giriniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('OTP_COOLDOWN')) {
    return new AppError(
      'OTP_COOLDOWN',
      rawMessage.replace(/^.*OTP_COOLDOWN:\s*/, '') ||
        'Yeni doğrulama kodu istemek için kısa bir süre bekleyiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('OTP_MISMATCH')) {
    return new AppError(
      'OTP_MISMATCH',
      rawMessage.replace(/^.*OTP_MISMATCH:\s*/, '') ||
        'Girilen 6 haneli doğrulama kodu hatalı.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('OTP_EXPIRED')) {
    return new AppError(
      'OTP_EXPIRED',
      rawMessage.replace(/^.*OTP_EXPIRED:\s*/, '') ||
        'Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('OTP_MAX_ATTEMPTS')) {
    return new AppError(
      'OTP_MAX_ATTEMPTS',
      rawMessage.replace(/^.*OTP_MAX_ATTEMPTS:\s*/, '') ||
        'Çok fazla hatalı deneme yapıldı. Lütfen yeni kod isteyin.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INVALID_PARENT_PASSWORD')) {
    return new AppError(
      'INVALID_PARENT_PASSWORD',
      rawMessage.replace(/^.*INVALID_PARENT_PASSWORD:\s*/, '') ||
        'Bu e-postaya sahip veli hesabı zaten kayıtlı; bağlamak için mevcut veli şifresini doğru giriniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('CONNECTION_CODE_NOT_FOUND')) {
    return new AppError(
      'CONNECTION_CODE_NOT_FOUND',
      rawMessage.replace(/^.*CONNECTION_CODE_NOT_FOUND:\s*/, '') ||
        'Girilen bağlantı kodu ile eşleşen aktif koç, özel ders hocası veya kurum bulunamadı.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('COACH_CODE_TAKEN')) {
    return new AppError(
      'COACH_CODE_TAKEN',
      rawMessage.replace(/^.*COACH_CODE_TAKEN:\s*/, '') ||
        'Bu koç/davet kodu başka bir eğitimci tarafından kullanılıyor.',
      'warning',
      { operation }
    );
  }
  if (
    rawCode.includes('not-found') ||
    rawCode.includes('unavailable') ||
    rawCode.includes('internal') ||
    rawMessage.trim().toLowerCase() === 'internal' ||
    rawMessage.toLowerCase().includes('failed to fetch') ||
    rawMessage.toLowerCase().includes('cors')
  ) {
    return new AppError(
      'FUNCTIONS_UNAVAILABLE',
      'Sunucu servisine şu anda ulaşılamıyor. Lütfen internet bağlantınızı kontrol edip tekrar deneyin.',
      'error',
      { operation, rawCode }
    );
  }

  return new AppError(
    rawCode || 'FUNCTION_CALL_FAILED',
    rawMessage || 'Sunucu işlemi gerçekleştirilemedi.',
    'error',
    { operation, rawCode }
  );
}

async function invokeCallable<TReq, TRes>(
  name: string,
  payload: TReq,
  options?: { silentOnUnavailable?: boolean }
): Promise<TRes> {
  try {
    const fn = httpsCallable<TReq, TRes>(getFunctionsClient(), name);
    const result = await fn(payload);
    return result.data;
  } catch (err) {
    const mapped = mapFunctionsError(err, name);
    if (!(options?.silentOnUnavailable && mapped.code === 'FUNCTIONS_UNAVAILABLE')) {
      void errorService.capture(mapped, {
        source: 'client',
        severity: mapped.severity,
        operation: name,
        metadata: { callable: name },
      });
    }
    throw mapped;
  }
}

async function invokeWithFallback<TReq, TRes>(
  name: string,
  payload: TReq,
  fallback: (req: TReq) => Promise<TRes>
): Promise<TRes> {
  try {
    return await invokeCallable<TReq, TRes>(name, payload, {
      silentOnUnavailable: true,
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'FUNCTIONS_UNAVAILABLE') {
      try {
        return await fallback(payload);
      } catch (fallbackErr) {
        const mapped =
          fallbackErr instanceof AppError
            ? fallbackErr
            : new AppError(
                'FALLBACK_EXECUTION_FAILED',
                fallbackErr instanceof Error
                  ? fallbackErr.message
                  : 'İşlem gerçekleştirilemedi.',
                'error',
                { operation: name }
              );
        void errorService.capture(mapped, {
          source: 'client',
          severity: mapped.severity,
          operation: `${name}:fallback`,
          metadata: { callable: name },
        });
        throw mapped;
      }
    }
    throw err;
  }
}

export interface RequestProviderLinkInput {
  providerId: string;
  providerRole: ProviderRole;
  contextType: ContextType;
  orgId: string | null;
  subjectIds?: string[];
  requestMessage?: string;
}

export interface RequestProviderLinkResult {
  linkId: string;
  conversationId: string;
  accessStatus: LinkAccessStatus;
  wasMasked: boolean;
}

export interface SendDiscoveryMessageInput {
  conversationId: string;
  messageText: string;
}

export interface SendDiscoveryMessageResult {
  messageId: string;
  sanitizedText: string;
  wasMasked: boolean;
}

export interface RespondToProviderLinkInput {
  linkId: string;
  decision: 'approve' | 'reject';
  tierCode?: PrepaidTierCode;
  rejectionReason?: string;
}

export interface RespondToProviderLinkResult {
  linkId: string;
  accessStatus: LinkAccessStatus;
  deductionAmount: number;
  transactionId: string | null;
}

export interface RenewCoachingPeriodInput {
  linkId: string;
  tierCode?: PrepaidTierCode;
}

export interface RenewCoachingPeriodResult {
  linkId: string;
  accessStatus: LinkAccessStatus;
  deductionAmount: number;
  transactionId: string | null;
  currentPeriodEndMillis: number;
}

export interface EndProviderLinkInput {
  linkId: string;
}

export interface EndProviderLinkResult {
  linkId: string;
  accessStatus: LinkAccessStatus;
}

export interface TopUpWalletSandboxInput {
  amount: number;
  bucket?: 'cash' | 'bonus';
}

export interface TopUpWalletSandboxResult {
  walletId: string;
  cashBalance: number;
  bonusBalance: number;
  transactionId: string;
}

export interface PublicProviderDisplaySummary {
  fullName: string;
  avatarUrl: string | null;
}

export async function callRequestProviderLink(
  input: RequestProviderLinkInput
): Promise<RequestProviderLinkResult> {
  const { fallbackRequestProviderLink } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'requestProviderLink',
    input,
    fallbackRequestProviderLink
  );
}

export async function callSendDiscoveryMessage(
  input: SendDiscoveryMessageInput
): Promise<SendDiscoveryMessageResult> {
  const { fallbackSendDiscoveryMessage } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'sendDiscoveryMessage',
    input,
    fallbackSendDiscoveryMessage
  );
}

export async function callRespondToProviderLink(
  input: RespondToProviderLinkInput
): Promise<RespondToProviderLinkResult> {
  const { fallbackRespondToProviderLink } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'respondToProviderLink',
    input,
    fallbackRespondToProviderLink
  );
}

export async function callRenewCoachingPeriod(
  input: RenewCoachingPeriodInput
): Promise<RenewCoachingPeriodResult> {
  const { fallbackRenewCoachingPeriod } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'renewCoachingPeriod',
    input,
    fallbackRenewCoachingPeriod
  );
}

export async function callEndProviderLink(
  input: EndProviderLinkInput
): Promise<EndProviderLinkResult> {
  const { fallbackEndProviderLink } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'endProviderLink',
    input,
    fallbackEndProviderLink
  );
}

export async function callTopUpWalletSandbox(
  input: TopUpWalletSandboxInput
): Promise<TopUpWalletSandboxResult> {
  const { fallbackTopUpWalletSandbox } = await import(
    './coaching-lifecycle-fallback.service'
  );
  return invokeWithFallback(
    'topUpWalletSandbox',
    input,
    fallbackTopUpWalletSandbox
  );
}

export interface GeneratePeriodicReportPdfResult {
  pdfStoragePath: string;
  pdfDownloadUrl: string;
}

export async function callGeneratePeriodicReportPdf(
  reportId: string
): Promise<GeneratePeriodicReportPdfResult> {
  return invokeWithFallback<
    { reportId: string },
    GeneratePeriodicReportPdfResult
  >('generatePeriodicReportPdf', { reportId }, async ({ reportId: id }) => {
    const { fallbackGeneratePeriodicReportPdf } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackGeneratePeriodicReportPdf(id);
  });
}

export async function callGetPublicProviderDisplayBatch(
  providerIds: string[]
): Promise<Record<string, PublicProviderDisplaySummary>> {
  if (providerIds.length === 0) {
    return {};
  }
  try {
    const fn = httpsCallable<
      { providerIds: string[] },
      { providers: Record<string, PublicProviderDisplaySummary> }
    >(getFunctionsClient(), 'getPublicProviderDisplayBatch');
    const result = await fn({ providerIds });
    return result.data.providers ?? {};
  } catch {
    // Cloud Function henüz deploy edilmemişse vitrin listesi sessizce yedek başlıkla açılır
    return {};
  }
}

export type SelfOnboardingRoleId =
  | 'student'
  | 'coach'
  | 'private_tutor'
  | 'parent'
  | 'demo_user'
  | 'super_admin';

export interface CompleteUserOnboardingInput {
  selectedRole: SelfOnboardingRoleId;
  firstName: string;
  lastName: string;
  city: string;
  district?: string | null;
  phone?: string | null;
  referredByCode?: string | null;
  gradeId?: string | null;
  trackId?: string | null;
  branchCode?: string | null;
  curriculumVersion?: string | null;
  targetExamLevelIds?: string[];
  targetUniversity?: string | null;
  headline?: string | null;
  deliveryModes?: Array<'online' | 'in_person'>;
  isDiscoverable?: boolean;
}

export interface CompleteUserOnboardingResult {
  alreadyOnboarded: boolean;
  defaultRoute: string;
  roleId: string;
  referralCode: string | null;
}

export async function callCompleteUserOnboarding(
  input: CompleteUserOnboardingInput
): Promise<CompleteUserOnboardingResult> {
  return invokeWithFallback<
    CompleteUserOnboardingInput,
    CompleteUserOnboardingResult
  >('completeUserOnboarding', input, async (req) => {
    const { completeOnboardingViaRulesEnforcedBatch } = await import(
      './auth-onboarding.service'
    );
    return completeOnboardingViaRulesEnforcedBatch(req);
  });
}

export interface RequestFamilyLinkInput {
  studentIdentifier: string;
  relationType: FamilyRelationType;
}

export interface RequestFamilyLinkResult {
  linkId: string;
  studentUserId: string;
  status: FamilyLinkStatus;
  studentFullName: string;
}

export interface RespondToFamilyLinkInput {
  linkId: string;
  decision: 'approve' | 'reject';
  permissions?: FamilyPermissions;
}

export interface RespondToFamilyLinkResult {
  linkId: string;
  status: FamilyLinkStatus;
  permissions: Required<FamilyPermissions>;
}

export interface AcceptFamilyKvkkConsentInput {
  linkId: string;
  consentVersion: string;
}

export interface AcceptFamilyKvkkConsentResult {
  linkId: string;
  accepted: boolean;
  acceptedAt: string;
  policyVersion: string;
}

export interface RevokeFamilyLinkInput {
  linkId: string;
}

export interface RevokeFamilyLinkResult {
  linkId: string;
  status: FamilyLinkStatus;
}

export async function callRequestFamilyLink(
  input: RequestFamilyLinkInput
): Promise<RequestFamilyLinkResult> {
  return invokeWithFallback<RequestFamilyLinkInput, RequestFamilyLinkResult>(
    'requestFamilyLink',
    input,
    async (req) => {
      const { fallbackRequestFamilyLink } = await import(
        './fallback-family-comms.service'
      );
      return fallbackRequestFamilyLink(req);
    }
  );
}

export async function callRespondToFamilyLink(
  input: RespondToFamilyLinkInput
): Promise<RespondToFamilyLinkResult> {
  return invokeWithFallback<
    RespondToFamilyLinkInput,
    RespondToFamilyLinkResult
  >('respondToFamilyLink', input, async (req) => {
    const { fallbackRespondToFamilyLink } = await import(
      './fallback-family-comms.service'
    );
    return fallbackRespondToFamilyLink(req);
  });
}

export async function callAcceptFamilyKvkkConsent(
  input: AcceptFamilyKvkkConsentInput
): Promise<AcceptFamilyKvkkConsentResult> {
  return invokeWithFallback<
    AcceptFamilyKvkkConsentInput,
    AcceptFamilyKvkkConsentResult
  >('acceptFamilyKvkkConsent', input, async (req) => {
    const { fallbackAcceptFamilyKvkkConsent } = await import(
      './fallback-family-comms.service'
    );
    return fallbackAcceptFamilyKvkkConsent(req);
  });
}

export async function callRevokeFamilyLink(
  input: RevokeFamilyLinkInput
): Promise<RevokeFamilyLinkResult> {
  return invokeWithFallback<RevokeFamilyLinkInput, RevokeFamilyLinkResult>(
    'revokeFamilyLink',
    input,
    async (req) => {
      const { fallbackRevokeFamilyLink } = await import(
        './fallback-family-comms.service'
      );
      return fallbackRevokeFamilyLink(req);
    }
  );
}

export interface OpenParentCoachConversationResult {
  conversationId: string;
  coachId: string;
  orgId: string | null;
  created: boolean;
}

export async function callOpenParentCoachConversation(
  studentId: string
): Promise<OpenParentCoachConversationResult> {
  return invokeWithFallback<
    { studentId: string },
    OpenParentCoachConversationResult
  >('openParentCoachConversation', { studentId }, async ({ studentId: id }) => {
    const { fallbackOpenParentCoachConversation } = await import(
      './fallback-family-comms.service'
    );
    return fallbackOpenParentCoachConversation(id);
  });
}

export type AiTaskKind =
  | 'fast_chat'
  | 'rag_summary'
  | 'vision_solve'
  | 'deep_analysis';

export type GeminiModelOption = 'gemini-2.5-flash' | 'gemini-2.5-pro';
export type GeminiProviderMode = 'live' | 'emulator_stub';

export type IndexableRagCollection =
  | 'curriculum_topics'
  | 'resources_catalog'
  | 'assessment_templates'
  | 'announcements'
  | 'academy_events'
  | 'provider_profiles'
  | 'organizations'
  | 'periodic_reports'
  | 'exam_analyses';

export interface RunAiSyncQueueNowResult {
  scanned: number;
  completed: number;
  failed: number;
  chunksWritten: number;
  chunksSkippedUnchanged: number;
}

export interface RetryAiSyncQueueItemResult {
  queueId: string;
  status: 'completed';
  result: {
    sourceCollection: string;
    sourceDocId: string;
    chunksWritten: number;
    chunksSkippedUnchanged: number;
    status: 'indexed' | 'unchanged' | 'deleted_or_missing';
  };
}

export interface EnqueueManualRagReindexResult {
  sourceCollection: IndexableRagCollection;
  enqueuedCount: number;
}

export interface TestGeminiPromptAdminInput {
  taskKind: AiTaskKind;
  modelOverride?: GeminiModelOption | null;
  userPrompt: string;
  systemInstruction?: string;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface TestGeminiPromptAdminResult {
  text: string;
  modelUsed: GeminiModelOption;
  providerMode: GeminiProviderMode;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    model: GeminiModelOption;
  };
  latencyMs: number;
  injectionCheck: {
    isHighRisk: boolean;
    riskScore: number;
    matchedPatterns: string[];
  };
}

export async function callRunAiSyncQueueNow(
  input: { maxBatch?: number } = {}
): Promise<RunAiSyncQueueNowResult> {
  return invokeWithFallback<{ maxBatch?: number }, RunAiSyncQueueNowResult>(
    'runAiSyncQueueNow',
    input,
    async () => {
      const { fallbackRunAiSyncQueueNow } = await import(
        './fallback-admin-ops.service'
      );
      return fallbackRunAiSyncQueueNow();
    }
  );
}

export async function callRetryAiSyncQueueItem(
  queueId: string
): Promise<RetryAiSyncQueueItemResult> {
  return invokeWithFallback<{ queueId: string }, RetryAiSyncQueueItemResult>(
    'retryAiSyncQueueItem',
    { queueId },
    async ({ queueId: id }) => {
      const { fallbackRetryAiSyncQueueItem } = await import(
        './fallback-admin-ops.service'
      );
      return fallbackRetryAiSyncQueueItem(id);
    }
  );
}

export async function callEnqueueManualRagReindex(input: {
  sourceCollection: IndexableRagCollection;
  limit?: number;
}): Promise<EnqueueManualRagReindexResult> {
  return invokeWithFallback<
    { sourceCollection: IndexableRagCollection; limit?: number },
    EnqueueManualRagReindexResult
  >('enqueueManualRagReindex', input, async (req) => {
    const { fallbackEnqueueManualRagReindex } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackEnqueueManualRagReindex(req);
  });
}

export async function callTestGeminiPromptAdmin(
  input: TestGeminiPromptAdminInput
): Promise<TestGeminiPromptAdminResult> {
  return invokeWithFallback<
    TestGeminiPromptAdminInput,
    TestGeminiPromptAdminResult
  >('testGeminiPromptAdmin', input, async (req) => {
    const { fallbackTestGeminiPromptAdmin } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackTestGeminiPromptAdmin(req);
  });
}

export type StudentAssistantMode =
  | 'socratic_tutor'
  | 'concept_explainer'
  | 'study_coach';

export type QuestionSolutionStyle = 'hint_first' | 'step_by_step';

export interface RagSourceReference {
  chunkId: string;
  sourceCollection: string;
  entityType: string;
  snippet: string;
}

export interface SendStudentAiMessageInput {
  sessionId?: string | null;
  message: string;
  assistantMode: StudentAssistantMode;
  subjectId?: string | null;
  topicId?: string | null;
}

export interface SendStudentAiMessageResult {
  sessionId: string;
  assistantMessage: {
    id: string;
    content: string;
    retrievedChunkIds: string[];
    tokenUsage: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      model: GeminiModelOption;
    };
  };
  ragSources: RagSourceReference[];
  remainingQuota: number | null;
  providerMode: GeminiProviderMode;
  modelUsed: GeminiModelOption;
}

export interface StructuredPhotoSolution {
  summary: string;
  detectedSubjectTopic: string;
  hint: string;
  stepByStepSolution: string;
  keyConcept: string;
  commonMistakeWarning: string;
  finalAnswer: string;
}

export interface SolveQuestionPhotoAiInput {
  storagePath: string;
  publicUrl: string;
  subjectId?: string | null;
  topicId?: string | null;
  studentNote?: string | null;
  solutionStyle: QuestionSolutionStyle;
  saveToVault: boolean;
}

export interface SolveQuestionPhotoAiResult {
  solution: StructuredPhotoSolution;
  vaultItemId: string | null;
  remainingQuota: number | null;
  providerMode: GeminiProviderMode;
  modelUsed: GeminiModelOption;
}

export async function callSendStudentAiMessage(
  input: SendStudentAiMessageInput
): Promise<SendStudentAiMessageResult> {
  return invokeWithFallback<
    SendStudentAiMessageInput,
    SendStudentAiMessageResult
  >('sendStudentAiMessage', input, async (req) => {
    const { fallbackSendStudentAiMessage } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackSendStudentAiMessage(req);
  });
}

export async function callSolveQuestionPhotoAi(
  input: SolveQuestionPhotoAiInput
): Promise<SolveQuestionPhotoAiResult> {
  return invokeWithFallback<
    SolveQuestionPhotoAiInput,
    SolveQuestionPhotoAiResult
  >('solveQuestionPhotoAi', input, async (req) => {
    const { fallbackSolveQuestionPhotoAi } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackSolveQuestionPhotoAi(req);
  });
}

export type InsightProviderMode = 'live_gemini' | 'emulator_stub' | 'cached';

export interface GenerateExamAnalysisAiSummaryInput {
  examResultId: string;
  forceRegenerate?: boolean;
}

export interface GenerateExamAnalysisAiSummaryResult {
  aiSummary: string;
  cached: boolean;
  remainingQuota: number | null;
  providerMode: InsightProviderMode;
  modelUsed: GeminiModelOption | null;
}

export interface GenerateAssessmentAiInsightInput {
  responseId: string;
  forceRegenerate?: boolean;
}

export interface GenerateAssessmentAiInsightResult {
  aiInsight: string;
  cached: boolean;
  remainingQuota: number | null;
  providerMode: InsightProviderMode;
  modelUsed: GeminiModelOption | null;
}

export async function callGenerateExamAnalysisAiSummary(
  input: GenerateExamAnalysisAiSummaryInput
): Promise<GenerateExamAnalysisAiSummaryResult> {
  return invokeWithFallback<
    GenerateExamAnalysisAiSummaryInput,
    GenerateExamAnalysisAiSummaryResult
  >('generateExamAnalysisAiSummary', input, async (req) => {
    const { fallbackGenerateExamAnalysisAiSummary } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackGenerateExamAnalysisAiSummary(req);
  });
}

export async function callGenerateAssessmentAiInsight(
  input: GenerateAssessmentAiInsightInput
): Promise<GenerateAssessmentAiInsightResult> {
  return invokeWithFallback<
    GenerateAssessmentAiInsightInput,
    GenerateAssessmentAiInsightResult
  >('generateAssessmentAiInsight', input, async (req) => {
    const { fallbackGenerateAssessmentAiInsight } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackGenerateAssessmentAiInsight(req);
  });
}

export type CoachCopilotMode =
  | 'weekly_plan_draft'
  | 'report_comment_draft'
  | 'risk_intervention'
  | 'general_coaching';

export type CopilotMetricType =
  | 'question'
  | 'minute'
  | 'page'
  | 'video'
  | 'exam'
  | (string & {});

export interface ProposedDraftTaskItem {
  dayOffset: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  subjectId: string | null;
  topicId: string | null;
  metricType: CopilotMetricType;
  targetValue: number;
  note: string;
}

export interface WeeklyPlanDraftProposal {
  kind: 'weekly_plan_draft';
  proposedDraftTasks: ProposedDraftTaskItem[];
}

export interface ReportCommentDraftProposal {
  kind: 'report_comment_draft';
  proposedGeneralComment: string;
  proposedNextPeriodTargets: string[];
}

export interface RiskInterventionProposal {
  kind: 'risk_intervention';
  riskSummary: string;
  actionSteps: string[];
  parentCommunicationDraft: string;
}

export type CoachCopilotStructuredProposal =
  | WeeklyPlanDraftProposal
  | ReportCommentDraftProposal
  | RiskInterventionProposal
  | null;

export interface GenerateCoachCopilotInput {
  mode: CoachCopilotMode;
  prompt: string;
  studentId?: string | null;
  sessionId?: string | null;
  weekStartIso?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
}

export interface GenerateCoachCopilotResult {
  sessionId: string;
  assistantMessage: {
    id: string;
    content: string;
    retrievedChunkIds: string[];
    tokenUsage: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      model: GeminiModelOption;
    };
  };
  structuredProposal: CoachCopilotStructuredProposal;
  ragSources: RagSourceReference[];
  remainingQuota: number | null;
  providerMode: GeminiProviderMode;
  modelUsed: GeminiModelOption;
}

export async function callGenerateCoachCopilotResponse(
  input: GenerateCoachCopilotInput
): Promise<GenerateCoachCopilotResult> {
  return invokeWithFallback<
    GenerateCoachCopilotInput,
    GenerateCoachCopilotResult
  >('generateCoachCopilotResponse', input, async (req) => {
    const { fallbackGenerateCoachCopilotResponse } = await import(
      './fallback-ai-reports.service'
    );
    return fallbackGenerateCoachCopilotResponse(req);
  });
}

// ============================================================================
// Faz 4.5 — Çok Katmanlı Sponsorlu AI Kota Havuzu Özeti (getMyAiQuotaPools)
// ============================================================================

export type AiQuotaPoolType =
  | 'organization_sponsored'
  | 'coach_sponsored'
  | 'student_free_core'
  | 'coach_own';

export interface AiQuotaPoolSummaryItem {
  subscriptionDocId: string;
  poolType: AiQuotaPoolType;
  priorityOrder: number;
  orgId: string | null;
  planCode: string;
  quota: number;
  used: number;
  remaining: number;
  isActivePriority: boolean;
}

export interface GetMyAiQuotaPoolsResponse {
  pools: AiQuotaPoolSummaryItem[];
  activePoolType: AiQuotaPoolType | null;
  totalQuota: number;
  totalUsed: number;
  totalRemaining: number;
}

export async function callGetMyAiQuotaPools(
  orgId?: string | null
): Promise<GetMyAiQuotaPoolsResponse> {
  return invokeWithFallback<{ orgId?: string | null }, GetMyAiQuotaPoolsResponse>(
    'getMyAiQuotaPools',
    { orgId: orgId ?? null },
    async ({ orgId: id }) => {
      const { fallbackGetMyAiQuotaPools } = await import(
        './fallback-ai-reports.service'
      );
      return fallbackGetMyAiQuotaPools(id);
    }
  );
}

// ============================================================================
// Faz 5.1 — Kurum (Dershane / Kolej) Çok Kiracılı Operasyonları
// ============================================================================

export interface EnrollOrgStudentInput {
  orgId: string;
  studentEmailOrCode: string;
  branchId?: string | null;
  classId?: string | null;
}

export interface EnrollOrgStudentResult {
  membershipId: string;
  studentId: string;
  studentName: string;
  activeStudentCount: number;
  maxStudents: number;
}

export async function callEnrollOrgStudent(
  input: EnrollOrgStudentInput
): Promise<EnrollOrgStudentResult> {
  return invokeWithFallback<EnrollOrgStudentInput, EnrollOrgStudentResult>(
    'enrollOrgStudent',
    input,
    async (req) => {
      const { fallbackEnrollOrgStudent } = await import(
        './fallback-org-courses.service'
      );
      return fallbackEnrollOrgStudent(req);
    }
  );
}

export type InstitutionStaffRoleOption =
  | 'coach'
  | 'private_tutor'
  | 'counselor'
  | 'receptionist'
  | 'institution_admin';

export interface ManageOrgStaffMembershipInput {
  orgId: string;
  targetEmailOrUid: string;
  roleId: InstitutionStaffRoleOption;
  secondaryRoleIds?: InstitutionStaffRoleOption[];
  branchId?: string | null;
  status?: 'active' | 'suspended';
}

export interface ManageOrgStaffMembershipResult {
  membershipId: string;
  targetUid: string;
  staffName: string;
  roleId: InstitutionStaffRoleOption;
  secondaryRoleIds: string[];
  status: 'active' | 'suspended';
  affiliatedSynced: boolean;
}

export async function callManageOrgStaffMembership(
  input: ManageOrgStaffMembershipInput
): Promise<ManageOrgStaffMembershipResult> {
  return invokeWithFallback<
    ManageOrgStaffMembershipInput,
    ManageOrgStaffMembershipResult
  >('manageOrgStaffMembership', input, async (req) => {
    const { fallbackManageOrgStaffMembership } = await import(
      './fallback-org-courses.service'
    );
    return fallbackManageOrgStaffMembership(req);
  });
}

export interface AssignOrgCoachToStudentInput {
  orgId: string;
  studentId: string;
  coachId: string;
  subjectIds?: string[];
}

export interface AssignOrgCoachToStudentResult {
  linkId: string;
  studentId: string;
  coachId: string;
  studentName: string;
  coachName: string;
  billingModel: 'org_quota';
}

export async function callAssignOrgCoachToStudent(
  input: AssignOrgCoachToStudentInput
): Promise<AssignOrgCoachToStudentResult> {
  return invokeWithFallback<
    AssignOrgCoachToStudentInput,
    AssignOrgCoachToStudentResult
  >('assignOrgCoachToStudent', input, async (req) => {
    const { fallbackAssignOrgCoachToStudent } = await import(
      './fallback-org-courses.service'
    );
    return fallbackAssignOrgCoachToStudent(req);
  });
}

export interface RemoveOrgMemberSafeInput {
  orgId: string;
  targetUserId: string;
  reason?: string;
}

export interface RemoveOrgMemberSafeResult {
  membershipId: string;
  targetUserId: string;
  closedLinksCount: number;
}

export async function callRemoveOrgMemberSafe(
  input: RemoveOrgMemberSafeInput
): Promise<RemoveOrgMemberSafeResult> {
  return invokeWithFallback<
    RemoveOrgMemberSafeInput,
    RemoveOrgMemberSafeResult
  >('removeOrgMemberSafe', input, async (req) => {
    const { fallbackRemoveOrgMemberSafe } = await import(
      './fallback-org-courses.service'
    );
    return fallbackRemoveOrgMemberSafe(req);
  });
}

// ============================================================================
// Faz 5.2 — Online Eğitimler & Özel Ders Hocası İşlemleri
// ============================================================================

export type CourseEnrollmentStatusValue =
  | 'active'
  | 'pending_instructor_approval'
  | 'rejected';

export type CourseEnrollmentPaymentStatusValue =
  | 'free'
  | 'paid'
  | 'direct_to_instructor';

export interface EnrollInOnlineCourseInput {
  courseId: string;
}

export interface EnrollInOnlineCourseResult {
  enrollmentId: string;
  courseId: string;
  studentId: string;
  orgId: string | null;
  alreadyEnrolled: boolean;
  progressPercent: number;
  pricePaid: number;
  status: CourseEnrollmentStatusValue;
  paymentStatus: CourseEnrollmentPaymentStatusValue;
}

export async function callEnrollInOnlineCourse(
  input: EnrollInOnlineCourseInput
): Promise<EnrollInOnlineCourseResult> {
  return invokeWithFallback<
    EnrollInOnlineCourseInput,
    EnrollInOnlineCourseResult
  >('enrollInOnlineCourse', input, async (req) => {
    const { fallbackEnrollInOnlineCourse } = await import(
      './fallback-org-courses.service'
    );
    return fallbackEnrollInOnlineCourse(req);
  });
}

export interface ApproveThirdPartyCourseEnrollmentInput {
  courseId: string;
  studentId: string;
  decision: 'approve' | 'reject';
  note?: string | null;
}

export interface ApproveThirdPartyCourseEnrollmentResult {
  enrollmentId: string;
  courseId: string;
  studentId: string;
  status: 'active' | 'rejected';
  decision: 'approve' | 'reject';
}

export async function callApproveThirdPartyCourseEnrollment(
  input: ApproveThirdPartyCourseEnrollmentInput
): Promise<ApproveThirdPartyCourseEnrollmentResult> {
  return invokeWithFallback<
    ApproveThirdPartyCourseEnrollmentInput,
    ApproveThirdPartyCourseEnrollmentResult
  >('approveThirdPartyCourseEnrollment', input, async (req) => {
    const { fallbackApproveThirdPartyCourseEnrollment } = await import(
      './fallback-org-courses.service'
    );
    return fallbackApproveThirdPartyCourseEnrollment(req);
  });
}

export interface UpdateCourseLessonProgressInput {
  courseId: string;
  lessonId: string;
  completed: boolean;
}

export interface UpdateCourseLessonProgressResult {
  enrollmentId: string;
  courseId: string;
  lessonId: string;
  completedLessonIds: string[];
  progressPercent: number;
  isCompleted: boolean;
}

export async function callUpdateCourseLessonProgress(
  input: UpdateCourseLessonProgressInput
): Promise<UpdateCourseLessonProgressResult> {
  return invokeWithFallback<
    UpdateCourseLessonProgressInput,
    UpdateCourseLessonProgressResult
  >('updateCourseLessonProgress', input, async (req) => {
    const { fallbackUpdateCourseLessonProgress } = await import(
      './fallback-org-courses.service'
    );
    return fallbackUpdateCourseLessonProgress(req);
  });
}

export interface OpenTutorParentConversationInput {
  studentId: string;
  parentUserId: string;
  initialMessage?: string;
}

export interface OpenTutorParentConversationResult {
  conversationId: string;
  created: boolean;
  tutorId: string;
  parentUserId: string;
  studentId: string;
}

export async function callOpenTutorParentConversation(
  input: OpenTutorParentConversationInput
): Promise<OpenTutorParentConversationResult> {
  return invokeWithFallback<
    OpenTutorParentConversationInput,
    OpenTutorParentConversationResult
  >('openTutorParentConversation', input, async (req) => {
    const { fallbackOpenTutorParentConversation } = await import(
      './fallback-family-comms.service'
    );
    return fallbackOpenTutorParentConversation(req);
  });
}

// ============================================================================
// Faz 5.3 — Kütüphane Masa Rezervasyonu & Çakışmasız Salon İşlemleri
// ============================================================================

export interface CreateLibraryDeskReservationInput {
  orgId: string;
  seatId: string;
  reservationDate: string;
  startTime: string;
  endTime: string;
  shiftServiceId?: string | null;
  studentId?: string | null;
}

export interface CreateLibraryDeskReservationResult {
  reservationId: string;
  orgId: string;
  seatId: string;
  seatCode: string;
  zoneName: string;
  studentId: string;
  reservationDate: string;
  startTime: string;
  endTime: string;
  qrToken: string;
  status: string;
  paymentStatus: string;
  totalAmount: number;
}

export async function callCreateLibraryDeskReservation(
  input: CreateLibraryDeskReservationInput
): Promise<CreateLibraryDeskReservationResult> {
  return invokeWithFallback<
    CreateLibraryDeskReservationInput,
    CreateLibraryDeskReservationResult
  >('createLibraryDeskReservation', input, async (req) => {
    const { fallbackCreateLibraryDeskReservation } = await import(
      './fallback-library-turnstile.service'
    );
    return fallbackCreateLibraryDeskReservation(req);
  });
}

export interface CancelLibraryDeskReservationInput {
  reservationId: string;
  reason?: string;
}

export interface CancelLibraryDeskReservationResult {
  reservationId: string;
  status: 'cancelled';
  cancelledByStaff: boolean;
}

export async function callCancelLibraryDeskReservation(
  input: CancelLibraryDeskReservationInput
): Promise<CancelLibraryDeskReservationResult> {
  return invokeWithFallback<
    CancelLibraryDeskReservationInput,
    CancelLibraryDeskReservationResult
  >('cancelLibraryDeskReservation', input, async (req) => {
    const { fallbackCancelLibraryDeskReservation } = await import(
      './fallback-library-turnstile.service'
    );
    return fallbackCancelLibraryDeskReservation(req);
  });
}

export type LibraryReservationTargetStatus =
  | 'checked_in'
  | 'completed'
  | 'no_show';

export interface UpdateLibraryReservationStatusInput {
  reservationId: string;
  nextStatus: LibraryReservationTargetStatus;
}

export interface UpdateLibraryReservationStatusResult {
  reservationId: string;
  previousStatus: string;
  status: LibraryReservationTargetStatus;
  seatId: string;
  seatCurrentStatus: 'available' | 'occupied';
}

export async function callUpdateLibraryReservationStatus(
  input: UpdateLibraryReservationStatusInput
): Promise<UpdateLibraryReservationStatusResult> {
  return invokeWithFallback<
    UpdateLibraryReservationStatusInput,
    UpdateLibraryReservationStatusResult
  >('updateLibraryReservationStatus', input, async (req) => {
    const { fallbackUpdateLibraryReservationStatus } = await import(
      './fallback-library-turnstile.service'
    );
    return fallbackUpdateLibraryReservationStatus(req);
  });
}

export interface SeatOccupancyPublicSlot {
  seatId: string;
  startTime: string;
  endTime: string;
  status: string;
  isMine: boolean;
}

export interface GetLibrarySeatAvailabilityInput {
  orgId: string;
  reservationDate: string;
}

export interface GetLibrarySeatAvailabilityResult {
  orgId: string;
  reservationDate: string;
  isBlockedDate: boolean;
  slots: SeatOccupancyPublicSlot[];
}

export async function callGetLibrarySeatAvailability(
  input: GetLibrarySeatAvailabilityInput
): Promise<GetLibrarySeatAvailabilityResult> {
  return invokeWithFallback<
    GetLibrarySeatAvailabilityInput,
    GetLibrarySeatAvailabilityResult
  >('getLibrarySeatAvailability', input, async (req) => {
    const { fallbackGetLibrarySeatAvailability } = await import(
      './fallback-library-turnstile.service'
    );
    return fallbackGetLibrarySeatAvailability(req);
  });
}

// ============================================================================
// Faz 5.4 — Turnike / Danışma Paneli (Canlı QR, RFID & NFC, Yoklama, Kartlar)
// ============================================================================

export type TurnstilePassOutcome = 'granted' | 'denied' | 'debounce';
export type TurnstileDirectionInput = 'auto' | 'in' | 'out';
export type TurnstileScanMethodInput = 'qr' | 'card' | 'manual' | 'rfid' | 'nfc';

export interface RecordTurnstilePassInput {
  orgId: string;
  scanCode?: string | null;
  accessMethod?: TurnstileScanMethodInput;
  direction?: TurnstileDirectionInput;
  gateId?: string | null;
  visitorName?: string | null;
  lateThresholdHHMM?: string | null;
}

export interface RecordTurnstilePassResult {
  result: TurnstilePassOutcome;
  reasonCode: string;
  message: string;
  logId: string | null;
  orgId: string;
  entryCategory:
    | 'institution_attendance'
    | 'library_seat_checkin'
    | 'event_ticket_checkin'
    | 'visitor_pass'
    | null;
  direction: 'in' | 'out' | null;
  accessMethod: 'qr' | 'card' | 'manual';
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isLate: boolean;
  parentNotified: boolean;
  referenceId: string | null;
  detailLabel: string | null;
  occurredAtMs: number;
}

export async function callRecordTurnstilePass(
  input: RecordTurnstilePassInput
): Promise<RecordTurnstilePassResult> {
  return invokeWithFallback<RecordTurnstilePassInput, RecordTurnstilePassResult>(
    'recordTurnstilePass',
    input,
    async (req) => {
      const { fallbackRecordTurnstilePass } = await import(
        './fallback-library-turnstile.service'
      );
      return fallbackRecordTurnstilePass(req);
    }
  );
}

export interface BindAccessCardToUserInput {
  orgId: string;
  targetUserId: string;
  cardUid: string;
  cardType: 'rfid' | 'nfc';
  cardLabel?: string | null;
}

export interface BindAccessCardToUserResult {
  cardDocId: string;
  cardUid: string;
  targetUserId: string;
  cardType: 'rfid' | 'nfc';
  deviceName: string;
}

export async function callBindAccessCardToUser(
  input: BindAccessCardToUserInput
): Promise<BindAccessCardToUserResult> {
  return invokeWithFallback<
    BindAccessCardToUserInput,
    BindAccessCardToUserResult
  >('bindAccessCardToUser', input, async (req) => {
    const { fallbackBindAccessCardToUser } = await import(
      './fallback-library-turnstile.service'
    );
    return fallbackBindAccessCardToUser(req);
  });
}

export interface RevokeAccessCardInput {
  orgId: string;
  cardDocId: string;
  reason?: string | null;
}

export interface RevokeAccessCardResult {
  cardDocId: string;
  isActive: false;
}

export async function callRevokeAccessCard(
  input: RevokeAccessCardInput
): Promise<RevokeAccessCardResult> {
  return invokeWithFallback<RevokeAccessCardInput, RevokeAccessCardResult>(
    'revokeAccessCard',
    input,
    async (req) => {
      const { fallbackRevokeAccessCard } = await import(
        './fallback-library-turnstile.service'
      );
      return fallbackRevokeAccessCard(req);
    }
  );
}

export interface ManualBulkCheckoutInput {
  orgId: string;
  userIds?: string[];
  gateId?: string | null;
  note?: string | null;
}

export interface ManualBulkCheckoutResult {
  checkedOutCount: number;
  closedReservationsCount: number;
  parentNotifiedCount: number;
}

export async function callManualBulkCheckoutOpenEntries(
  input: ManualBulkCheckoutInput
): Promise<ManualBulkCheckoutResult> {
  return invokeWithFallback<ManualBulkCheckoutInput, ManualBulkCheckoutResult>(
    'manualBulkCheckoutOpenEntries',
    input,
    async (req) => {
      const { fallbackManualBulkCheckoutOpenEntries } = await import(
        './fallback-library-turnstile.service'
      );
      return fallbackManualBulkCheckoutOpenEntries(req);
    }
  );
}

// ============================================================================
// Faz 5.5 — Yayıncı, Kırtasiye/Mağaza & Öğrenci Mağazası İşlemleri
// ============================================================================

export interface CreateStoreOrderItemInput {
  productId: string;
  quantity: number;
}

export interface CreateStoreOrderAddressInput {
  recipientName: string;
  phone: string;
  city: string;
  district: string;
  addressLine: string;
  postalCode?: string | null;
  notes?: string | null;
}

export type StoreOfflinePaymentMethod = 'pay_on_delivery' | 'pay_at_store';

export interface CreateStoreOrderInput {
  sellerOrgId: string;
  items: CreateStoreOrderItemInput[];
  deliveryMethod: 'store_pickup' | 'cargo' | 'digital';
  offlinePaymentMethod?: StoreOfflinePaymentMethod | null;
  shippingAddress?: CreateStoreOrderAddressInput | null;
  couponCode?: string | null;
  beneficiaryStudentId?: string | null;
  autoSyncToStudentBooks?: boolean;
}

export interface CreateStoreOrderResult {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  requiresCheckout?: boolean;
  commissionAmount?: number;
  pickupCode: string | null;
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  syncedBooksCount: number;
}

export async function callCreateStoreOrder(
  input: CreateStoreOrderInput
): Promise<CreateStoreOrderResult> {
  return invokeWithFallback<CreateStoreOrderInput, CreateStoreOrderResult>(
    'createStoreOrder',
    input,
    async (req) => {
      const { fallbackCreateStoreOrder } = await import(
        './fallback-commerce-payments.service'
      );
      return fallbackCreateStoreOrder(req);
    }
  );
}

export interface UpdateStoreOrderStatusInput {
  orderId: string;
  nextStatus:
    | 'preparing'
    | 'shipped'
    | 'ready_for_pickup'
    | 'delivered'
    | 'cancelled';
  cargoCompany?: string | null;
  cargoTrackingCode?: string | null;
  cancelReason?: string | null;
}

export interface UpdateStoreOrderStatusResult {
  orderId: string;
  previousStatus: string;
  orderStatus: string;
  paymentStatus: string;
  syncedBooksCount: number;
}

export async function callUpdateStoreOrderStatus(
  input: UpdateStoreOrderStatusInput
): Promise<UpdateStoreOrderStatusResult> {
  return invokeWithFallback<
    UpdateStoreOrderStatusInput,
    UpdateStoreOrderStatusResult
  >('updateStoreOrderStatus', input, async (req) => {
    const { fallbackUpdateStoreOrderStatus } = await import(
      './fallback-commerce-payments.service'
    );
    return fallbackUpdateStoreOrderStatus(req);
  });
}

export interface CancelStudentOrderInput {
  orderId: string;
  reason?: string;
}

export interface CancelStudentOrderResult {
  orderId: string;
  orderStatus: 'cancelled';
  paymentStatus: string;
}

export async function callCancelStudentOrder(
  input: CancelStudentOrderInput
): Promise<CancelStudentOrderResult> {
  return invokeWithFallback<CancelStudentOrderInput, CancelStudentOrderResult>(
    'cancelStudentOrder',
    input,
    async (req) => {
      const { fallbackCancelStudentOrder } = await import(
        './fallback-commerce-payments.service'
      );
      return fallbackCancelStudentOrder(req);
    }
  );
}

export interface PublisherBookAdoptionRow {
  resourceId: string;
  title: string;
  resourceType: string;
  activeStudentsCount: number;
}

export interface GetPublisherBookAnalyticsResult {
  orgId: string;
  verifiedCatalogCount: number;
  pendingCatalogCount: number;
  rejectedCatalogCount: number;
  totalStudentAdoptions: number;
  books: PublisherBookAdoptionRow[];
}

export async function callGetPublisherBookAnalytics(
  orgId: string
): Promise<GetPublisherBookAnalyticsResult> {
  return invokeWithFallback<
    { orgId: string },
    GetPublisherBookAnalyticsResult
  >('getPublisherBookAnalytics', { orgId }, async ({ orgId: id }) => {
    const { fallbackGetPublisherBookAnalytics } = await import(
      './fallback-commerce-payments.service'
    );
    return fallbackGetPublisherBookAnalytics(id);
  });
}

// ============================================================================
// Faz 5.6 — PayTR / iyzico Zero-Trust Ödeme Ağ Geçidi & Hakediş Onayları
// ============================================================================

export type PaymentCheckoutType =
  | 'wallet_topup'
  | 'b2b_subscription_invoice'
  | 'platform_online_course'
  | 'platform_event';

export type PaymentGatewayProvider = 'paytr' | 'iyzico' | 'emulator_mock';

export interface ValidateCouponCodeInput {
  code: string;
  applicableTo?: string;
  orgId?: string | null;
  grossAmount?: number;
}

export interface ValidateCouponCodeResult {
  valid: boolean;
  couponId: string | null;
  code: string;
  name: string | null;
  discountType: string | null;
  discountValue: number;
  applicableTo: string | null;
  discountAmount: number;
  finalAmount: number;
  reasonCode: string | null;
  message: string | null;
}

export async function callValidateCouponCode(
  input: ValidateCouponCodeInput
): Promise<ValidateCouponCodeResult> {
  return invokeWithFallback<ValidateCouponCodeInput, ValidateCouponCodeResult>(
    'validateCouponCode',
    input,
    async (req) => {
      const { fallbackValidateCouponCode } = await import(
        './fallback-commerce-payments.service'
      );
      return fallbackValidateCouponCode(req);
    }
  );
}

export interface CreatePaymentCheckoutSessionInput {
  paymentType: PaymentCheckoutType;
  provider?: PaymentGatewayProvider;
  referenceId?: string;
  amount?: number;
  couponCode?: string | null;
  meta?: Record<string, unknown>;
}

export interface CreatePaymentCheckoutSessionResult {
  merchantOid: string;
  paymentType: PaymentCheckoutType;
  provider: PaymentGatewayProvider;
  gatewayMode: 'live' | 'emulator_mock';
  token: string;
  iframeUrl: string | null;
  redirectUrl: string | null;
  grossAmount: number;
  discountAmount: number;
  finalAmount: number;
  appliedCouponCode: string | null;
  currency: 'TRY';
}

export async function callCreatePaymentCheckoutSession(
  input: CreatePaymentCheckoutSessionInput
): Promise<CreatePaymentCheckoutSessionResult> {
  return invokeWithFallback<
    CreatePaymentCheckoutSessionInput,
    CreatePaymentCheckoutSessionResult
  >('createPaymentCheckoutSession', input, async (req) => {
    const { fallbackCreatePaymentCheckoutSession } = await import(
      './fallback-commerce-payments.service'
    );
    return fallbackCreatePaymentCheckoutSession(req);
  });
}

export interface SimulateMockPaymentWebhookInput {
  merchantOid: string;
  outcome: 'paid' | 'failed';
}

export interface SimulateMockPaymentWebhookResult {
  merchantOid: string;
  paymentType: string;
  status: 'paid' | 'failed';
  alreadyProcessed: boolean;
  fulfillment: Record<string, unknown> | null;
}

export async function callSimulateMockPaymentWebhook(
  input: SimulateMockPaymentWebhookInput
): Promise<SimulateMockPaymentWebhookResult> {
  return invokeWithFallback<
    SimulateMockPaymentWebhookInput,
    SimulateMockPaymentWebhookResult
  >('simulateMockPaymentWebhook', input, async (req) => {
    const { fallbackSimulateMockPaymentWebhook } = await import(
      './fallback-commerce-payments.service'
    );
    return fallbackSimulateMockPaymentWebhook(req);
  });
}

export interface UpdatePayoutAccrualStatusInput {
  accrualId: string;
  nextStatus: 'approved' | 'paid' | 'cancelled';
  bankReferenceNo?: string | null;
  adminNote?: string | null;
}

export interface UpdatePayoutAccrualStatusResult {
  accrualId: string;
  previousStatus: string;
  payoutStatus: 'approved' | 'paid' | 'cancelled';
  paidAtIso: string | null;
}

export async function callUpdatePayoutAccrualStatus(
  input: UpdatePayoutAccrualStatusInput
): Promise<UpdatePayoutAccrualStatusResult> {
  return invokeWithFallback<
    UpdatePayoutAccrualStatusInput,
    UpdatePayoutAccrualStatusResult
  >('updatePayoutAccrualStatus', input, async (req) => {
    const { fallbackUpdatePayoutAccrualStatus } = await import(
      './fallback-commerce-payments.service'
    );
    return fallbackUpdatePayoutAccrualStatus(req);
  });
}

// ============================================================================
// Faz 6.1: Kurumsal CRM & İK Kariyer Başvuru Hunisi
// ============================================================================

export type PublicB2bOrgType = 'institution' | 'library' | 'store' | 'publisher';
export type PublicCareerRoleType =
  | 'coach'
  | 'private_tutor'
  | 'hq_admin'
  | 'turnstile_desk'
  | 'content_editor';

export interface SubmitPublicLeadApplicationInput {
  organizationName: string;
  orgType: PublicB2bOrgType;
  contactFullName: string;
  email: string;
  phone: string;
  city: string;
  district?: string | null;
  estimatedStudentOrCapacity?: number | null;
  notes?: string | null;
  kvkkAccepted: boolean;
  websiteTrap?: string;
}

export interface SubmitPublicLeadApplicationResult {
  leadId: string;
  referenceCode: string;
  createdAtIso: string;
}

export async function callSubmitPublicLeadApplication(
  input: SubmitPublicLeadApplicationInput
): Promise<SubmitPublicLeadApplicationResult> {
  return invokeWithFallback<
    SubmitPublicLeadApplicationInput,
    SubmitPublicLeadApplicationResult
  >('submitPublicLeadApplication', input, async (req) => {
    const { fallbackSubmitPublicLeadApplication } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackSubmitPublicLeadApplication(req);
  });
}

export interface RequestPublicCvUploadUrlInput {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  applicantEmail: string;
  websiteTrap?: string;
}

export interface RequestPublicCvUploadUrlResult {
  uploadUrl: string | null;
  storagePath: string;
  expiresAtIso: string;
  isEmulatorStub: boolean;
}

export async function callRequestPublicCvUploadUrl(
  input: RequestPublicCvUploadUrlInput
): Promise<RequestPublicCvUploadUrlResult> {
  return invokeWithFallback<
    RequestPublicCvUploadUrlInput,
    RequestPublicCvUploadUrlResult
  >('requestPublicCvUploadUrl', input, async (req) => {
    const { fallbackRequestPublicCvUploadUrl } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackRequestPublicCvUploadUrl(req);
  });
}

export interface SubmitPublicCareerApplicationInput {
  fullName: string;
  email: string;
  phone: string;
  city: string;
  roleType: PublicCareerRoleType;
  experienceYears: number;
  branchOrSpecialty: string;
  university?: string | null;
  department?: string | null;
  portfolioOrLinkedinUrl?: string | null;
  coverLetter?: string | null;
  cvStoragePath?: string | null;
  kvkkAccepted: boolean;
  websiteTrap?: string;
}

export interface SubmitPublicCareerApplicationResult {
  applicationId: string;
  referenceCode: string;
  createdAtIso: string;
}

export async function callSubmitPublicCareerApplication(
  input: SubmitPublicCareerApplicationInput
): Promise<SubmitPublicCareerApplicationResult> {
  return invokeWithFallback<
    SubmitPublicCareerApplicationInput,
    SubmitPublicCareerApplicationResult
  >('submitPublicCareerApplication', input, async (req) => {
    const { fallbackSubmitPublicCareerApplication } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackSubmitPublicCareerApplication(req);
  });
}

export interface ConvertLeadToOrganizationInput {
  leadId: string;
  orgName?: string | null;
  orgType?: 'institution' | 'library' | 'store' | 'bookstore' | 'publisher';
  city?: string | null;
  district?: string | null;
  ownerEmail: string;
  ownerFullName?: string | null;
  trialDays?: number;
  maxStudents?: number;
  enabledModules?: Partial<{
    coaching: boolean;
    courses: boolean;
    library: boolean;
    store: boolean;
    turnstile: boolean;
    aiAssistant: boolean;
  }>;
}

export interface ConvertLeadToOrganizationResult {
  orgId: string;
  slug: string;
  orgType: string;
  membershipCreated: boolean;
  ownerUid: string | null;
  subscriptionId: string;
}

export async function callConvertLeadToOrganization(
  input: ConvertLeadToOrganizationInput
): Promise<ConvertLeadToOrganizationResult> {
  return invokeWithFallback<
    ConvertLeadToOrganizationInput,
    ConvertLeadToOrganizationResult
  >('convertLeadToOrganization', input, async (req) => {
    const { fallbackConvertLeadToOrganization } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackConvertLeadToOrganization(req);
  });
}

export type CareerNextStatus =
  | 'reviewing'
  | 'interview'
  | 'approved'
  | 'rejected'
  | 'archived';

export interface UpdateCareerApplicationStatusInput {
  applicationId: string;
  nextStatus: CareerNextStatus;
  reviewerNotes?: string | null;
  interviewScore?: number | null;
}

export interface UpdateCareerApplicationStatusResult {
  applicationId: string;
  previousStatus: string;
  status: CareerNextStatus;
  reviewedAtIso: string;
}

export async function callUpdateCareerApplicationStatus(
  input: UpdateCareerApplicationStatusInput
): Promise<UpdateCareerApplicationStatusResult> {
  return invokeWithFallback<
    UpdateCareerApplicationStatusInput,
    UpdateCareerApplicationStatusResult
  >('updateCareerApplicationStatus', input, async (req) => {
    const { fallbackUpdateCareerApplicationStatus } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackUpdateCareerApplicationStatus(req);
  });
}

// ============================================================================
// Faz 6.2 — Çok Kanallı İletişim Merkezi & Otomasyon Callables
// ============================================================================

export type CommsChannelKey = 'in_app' | 'whatsapp' | 'email' | 'push';

export type CommsEventKey =
  | 'wallet_expiring_soon'
  | 'appointment_reminder_1h'
  | 'weekly_report_shared'
  | 'turnstile_entry_exit'
  | 'payment_succeeded'
  | 'system_announcement';

export interface SendTestChannelNotificationInput {
  channel: CommsChannelKey;
  eventType: CommsEventKey;
  recipientUid?: string;
  overrideContact?: string | null;
  customMessage?: string | null;
}

export interface SendTestChannelNotificationResult {
  deliveryMode: 'live' | 'emulator_mock';
  status: string;
  renderedText: string;
  providerMessageId: string | null;
  errorMessage: string | null;
}

export async function callSendTestChannelNotification(
  input: SendTestChannelNotificationInput
): Promise<SendTestChannelNotificationResult> {
  return invokeWithFallback<
    SendTestChannelNotificationInput,
    SendTestChannelNotificationResult
  >('sendTestChannelNotification', input, async (req) => {
    const { fallbackSendTestChannelNotification } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackSendTestChannelNotification(req);
  });
}

export type CommsAutomationJobKey = 'wallet_expiry' | 'upcoming_appointments';

export interface RunCommsAutomationNowInput {
  job: CommsAutomationJobKey;
}

export interface RunCommsAutomationNowResult {
  job: CommsAutomationJobKey;
  scanned: number;
  dispatched: number;
  skipped: number;
}

export async function callRunCommsAutomationNow(
  input: RunCommsAutomationNowInput
): Promise<RunCommsAutomationNowResult> {
  return invokeWithFallback<
    RunCommsAutomationNowInput,
    RunCommsAutomationNowResult
  >('runCommsAutomationNow', input, async (req) => {
    const { fallbackRunCommsAutomationNow } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackRunCommsAutomationNow(req);
  });
}

// ============================================================================
// Faz 6.4 — Canlıya Geçiş (Go-Live) Hazırlık Denetimi Callable
// ============================================================================

export type GoLiveOverallStatus = 'ready' | 'warnings' | 'blocked';

export type GoLiveActionCode =
  | 'MISSING_SYSTEM_SETTINGS'
  | 'MISSING_ACTIVE_ROLES'
  | 'EMPTY_CURRICULUM'
  | 'RUNNING_IN_EMULATOR'
  | 'MISSING_GEMINI_SECRET'
  | 'NO_PAYMENT_GATEWAY_CONFIGURED'
  | 'NO_WHATSAPP_PROVIDER_CONFIGURED'
  | 'EMPTY_APPROVED_CATALOG';

export interface GoLiveSecretServiceStatus {
  configured: boolean;
  configuredCount: number;
  requiredCount: number;
}

export interface GoLiveNativeMailStatus {
  configured: boolean;
  mode: 'firebase_auth_and_trigger_email';
}

export interface GoLiveReadinessReport {
  checkedAtIso: string;
  region: 'europe-west1';
  isEmulator: boolean;
  overallStatus: GoLiveOverallStatus;
  secrets: {
    gemini: GoLiveSecretServiceStatus;
    paytr: GoLiveSecretServiceStatus;
    iyzico: GoLiveSecretServiceStatus;
    twilioWhatsApp: GoLiveSecretServiceStatus;
    metaWhatsApp: GoLiveSecretServiceStatus;
    firebaseNativeMail: GoLiveNativeMailStatus;
  };
  coreData: {
    systemSettingsCount: number;
    curriculumLevelsCount: number;
    curriculumSubjectsCount: number;
    curriculumTopicsCount: number;
    activeRolesCount: number;
    approvedCatalogCount: number;
  };
  actionCodes: GoLiveActionCode[];
}

export async function callGetSystemGoLiveReadiness(): Promise<GoLiveReadinessReport> {
  return invokeWithFallback<Record<string, never>, GoLiveReadinessReport>(
    'getSystemGoLiveReadiness',
    {},
    async () => {
      const { fallbackGetSystemGoLiveReadiness } = await import(
        './fallback-admin-ops.service'
      );
      return fallbackGetSystemGoLiveReadiness();
    }
  );
}

export interface SyncStorageAuthClaimsResult {
  synced: boolean;
  orgRoles: Record<string, string>;
}

export async function callSyncStorageAuthClaims(): Promise<SyncStorageAuthClaimsResult> {
  try {
    return await invokeCallable<Record<string, never>, SyncStorageAuthClaimsResult>(
      'syncStorageAuthClaims',
      {},
      { silentOnUnavailable: true }
    );
  } catch (err) {
    if (err instanceof AppError && err.code === 'FUNCTIONS_UNAVAILABLE') {
      return { synced: false, orgRoles: {} };
    }
    throw err;
  }
}

// ============================================================================
// Faz 6.7 — WhatsApp OTP, Rol Ayrımlı Adımlı Kayıt, Otomatik Veli & Kod Motoru
// ============================================================================

export interface CheckRegistrationAvailabilityInput {
  email?: string;
  phone?: string;
}

export interface CheckRegistrationAvailabilityResult {
  available: boolean;
  emailTaken: boolean;
  phoneTaken: boolean;
  normalizedPhone: string | null;
}

export interface SendWhatsAppOtpInput {
  phone: string;
  purpose?: string;
}

export interface SendWhatsAppOtpResult {
  challengeId: string;
  normalizedPhone: string;
  expiresInSeconds: number;
  deliveryMode: 'live' | 'emulator_mock';
  sandboxPreviewCode: string | null;
}

export interface VerifyWhatsAppOtpInput {
  challengeId: string;
  code: string;
}

export interface VerifyWhatsAppOtpResult {
  verified: boolean;
  normalizedPhone: string;
  otpProofToken: string;
}

export interface DeferPhoneVerificationInput {
  reason?: string;
}

export interface RegisterStudentAccountInput {
  firstName: string;
  lastName: string;
  phone?: string | null;
  otpProofToken?: string | null;
  phoneVerificationDeferred?: boolean;
  isGoogleFlow?: boolean;
  referredByCode?: string | null;
}

export interface RegisterStudentAccountResult {
  uid: string;
  onboardingCompleted: boolean;
  onboardingStep: number;
  referralCode: string;
}

export interface LinkGoogleStudentPasswordInput {
  password: string;
}

export interface CompleteStudentStep2ParentInput {
  relationType: FamilyRelationType;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  password: string;
}

export interface CompleteStudentStep2ParentResult {
  parentUid: string;
  linkId: string;
  isExistingParent: boolean;
}

export interface CompleteStudentStep3OnboardingInput {
  gradeId: string;
  trackId?: string | null;
  branchCode?: string | null;
  curriculumVersion?: string | null;
  targetExamLevelIds?: string[];
  targetUniversity?: string | null;
  city?: string | null;
  district?: string | null;
  connectionCode?: string | null;
}

export interface ResolveAndConnectByCodeInput {
  code: string;
}

export interface ResolveAndConnectByCodeResult {
  connected: boolean;
  targetType: 'focus' | 'coach' | 'tutor' | 'organization' | 'class' | 'none';
  targetId: string | null;
  targetName: string | null;
}

export interface CompleteStudentStep3OnboardingResult {
  completed: boolean;
  defaultRoute: string;
  connection: ResolveAndConnectByCodeResult;
}

export interface DisconnectIndependentCoachResult {
  disconnected: boolean;
}

export interface RegisterEducatorApplicationInput {
  selectedRole: 'coach' | 'private_tutor';
  firstName: string;
  lastName: string;
  phone?: string | null;
  otpProofToken?: string | null;
  phoneVerificationDeferred?: boolean;
  city?: string | null;
  district?: string | null;
  headline?: string | null;
  deliveryModes?: Array<'online' | 'in_person'>;
  referredByCoachCode?: string | null;
}

export interface RegisterEducatorApplicationResult {
  uid: string;
  approvalStatus: string;
  coachCode: string;
  referralCode: string;
  welcomeBonusGranted: boolean;
}

export interface ReviewCoachApprovalAdminInput {
  targetUid: string;
  decision: 'approved' | 'rejected';
  reason?: string | null;
}

export interface ReviewCoachApprovalAdminResult {
  targetUid: string;
  decision: 'approved' | 'rejected';
}

export interface UpdateCoachCustomCodeInput {
  coachCode?: string | null;
  schedulingMode?: 'flexible' | 'slots';
}

export interface UpdateCoachCustomCodeResult {
  coachCode: string | null;
  schedulingMode: 'flexible' | 'slots' | null;
}

export async function callCheckRegistrationAvailability(
  input: CheckRegistrationAvailabilityInput
): Promise<CheckRegistrationAvailabilityResult> {
  return invokeWithFallback<
    CheckRegistrationAvailabilityInput,
    CheckRegistrationAvailabilityResult
  >('checkRegistrationAvailability', input, async (req) => {
    const { fallbackCheckRegistrationAvailability } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackCheckRegistrationAvailability(req);
  });
}

export async function callSendWhatsAppOtp(
  input: SendWhatsAppOtpInput
): Promise<SendWhatsAppOtpResult> {
  return invokeWithFallback<SendWhatsAppOtpInput, SendWhatsAppOtpResult>(
    'sendWhatsAppOtp',
    input,
    async (req) => {
      const { fallbackSendWhatsAppOtp } = await import(
        './fallback-auth-registration.service'
      );
      return fallbackSendWhatsAppOtp(req);
    }
  );
}

export async function callVerifyWhatsAppOtp(
  input: VerifyWhatsAppOtpInput
): Promise<VerifyWhatsAppOtpResult> {
  return invokeWithFallback<VerifyWhatsAppOtpInput, VerifyWhatsAppOtpResult>(
    'verifyWhatsAppOtp',
    input,
    async (req) => {
      const { fallbackVerifyWhatsAppOtp } = await import(
        './fallback-auth-registration.service'
      );
      return fallbackVerifyWhatsAppOtp(req);
    }
  );
}

export async function callDeferPhoneVerification(
  input: DeferPhoneVerificationInput = {}
): Promise<{ deferred: boolean }> {
  return invokeWithFallback<DeferPhoneVerificationInput, { deferred: boolean }>(
    'deferPhoneVerification',
    input,
    async (req) => {
      const { fallbackDeferPhoneVerification } = await import(
        './fallback-auth-registration.service'
      );
      return fallbackDeferPhoneVerification(req);
    }
  );
}

export async function callRegisterStudentAccount(
  input: RegisterStudentAccountInput
): Promise<RegisterStudentAccountResult> {
  return invokeWithFallback<
    RegisterStudentAccountInput,
    RegisterStudentAccountResult
  >('registerStudentAccount', input, async (req) => {
    const { fallbackRegisterStudentAccount } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackRegisterStudentAccount(req);
  });
}

export async function callLinkGoogleStudentPassword(
  input: LinkGoogleStudentPasswordInput
): Promise<{ linked: boolean }> {
  return invokeWithFallback<LinkGoogleStudentPasswordInput, { linked: boolean }>(
    'linkGoogleStudentPassword',
    input,
    async (req) => {
      const { fallbackLinkGoogleStudentPassword } = await import(
        './fallback-auth-registration.service'
      );
      return fallbackLinkGoogleStudentPassword(req);
    }
  );
}

export async function callCompleteStudentStep2Parent(
  input: CompleteStudentStep2ParentInput
): Promise<CompleteStudentStep2ParentResult> {
  return invokeWithFallback<
    CompleteStudentStep2ParentInput,
    CompleteStudentStep2ParentResult
  >('completeStudentStep2Parent', input, async (req) => {
    const { fallbackCompleteStudentStep2Parent } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackCompleteStudentStep2Parent(req);
  });
}

export async function callCompleteStudentStep3Onboarding(
  input: CompleteStudentStep3OnboardingInput
): Promise<CompleteStudentStep3OnboardingResult> {
  return invokeWithFallback<
    CompleteStudentStep3OnboardingInput,
    CompleteStudentStep3OnboardingResult
  >('completeStudentStep3Onboarding', input, async (req) => {
    const { fallbackCompleteStudentStep3Onboarding } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackCompleteStudentStep3Onboarding(req);
  });
}

export async function callResolveAndConnectByCode(
  input: ResolveAndConnectByCodeInput
): Promise<ResolveAndConnectByCodeResult> {
  return invokeWithFallback<
    ResolveAndConnectByCodeInput,
    ResolveAndConnectByCodeResult
  >('resolveAndConnectByCode', input, async (req) => {
    const { fallbackResolveAndConnectByCode } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackResolveAndConnectByCode(req);
  });
}

export async function callDisconnectIndependentCoach(): Promise<DisconnectIndependentCoachResult> {
  return invokeWithFallback<Record<string, never>, DisconnectIndependentCoachResult>(
    'disconnectIndependentCoach',
    {},
    async () => {
      const { fallbackDisconnectIndependentCoach } = await import(
        './fallback-auth-registration.service'
      );
      return fallbackDisconnectIndependentCoach();
    }
  );
}

export async function callRegisterEducatorApplication(
  input: RegisterEducatorApplicationInput
): Promise<RegisterEducatorApplicationResult> {
  return invokeWithFallback<
    RegisterEducatorApplicationInput,
    RegisterEducatorApplicationResult
  >('registerEducatorApplication', input, async (req) => {
    const { fallbackRegisterEducatorApplication } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackRegisterEducatorApplication(req);
  });
}

export async function callReviewCoachApprovalAdmin(
  input: ReviewCoachApprovalAdminInput
): Promise<ReviewCoachApprovalAdminResult> {
  return invokeWithFallback<
    ReviewCoachApprovalAdminInput,
    ReviewCoachApprovalAdminResult
  >('reviewCoachApprovalAdmin', input, async (req) => {
    const { fallbackReviewCoachApprovalAdmin } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackReviewCoachApprovalAdmin(req);
  });
}

export async function callUpdateCoachCustomCode(
  input: UpdateCoachCustomCodeInput
): Promise<UpdateCoachCustomCodeResult> {
  return invokeWithFallback<
    UpdateCoachCustomCodeInput,
    UpdateCoachCustomCodeResult
  >('updateCoachCustomCode', input, async (req) => {
    const { fallbackUpdateCoachCustomCode } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackUpdateCoachCustomCode(req);
  });
}


