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
import type {
  ProgramBlockStatus,
  WeeklyProgramBlock,
  WeeklyProgramSummary,
  WeeklyProgramTemplateBlock,
} from '@/lib/utils/weekly-program-engine';
import { stripUndefinedDeep } from '@/lib/utils/firestore-safe';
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

export function getCloudFunctionHttpUrl(functionName: string): string {
  const projectId =
    (typeof app.options.projectId === 'string' && app.options.projectId.trim()) ||
    'gen-lang-client-0140076974';
  const metaEnv = (import.meta.env ?? {}) as Record<string, string | undefined>;
  if (metaEnv.VITE_USE_FIREBASE_EMULATOR === 'true') {
    const port = Number(metaEnv.VITE_FUNCTIONS_EMULATOR_PORT || '5001');
    const safePort = Number.isFinite(port) && port > 0 ? port : 5001;
    return `http://127.0.0.1:${safePort}/${projectId}/${FUNCTIONS_REGION}/${functionName}`;
  }
  return `https://${FUNCTIONS_REGION}-${projectId}.cloudfunctions.net/${functionName}`;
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
  if (rawMessage.includes('MISSING_STAFF_PERMISSION')) {
    return new AppError(
      'MISSING_STAFF_PERMISSION',
      rawMessage.replace(/^.*MISSING_STAFF_PERMISSION:\s*/, '') ||
        'Bu işlem için gerekli personel yetkisine sahip değilsiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('SUPER_ADMIN_IMMUTABLE')) {
    return new AppError(
      'SUPER_ADMIN_IMMUTABLE',
      'Süper Yönetici rolü kilitlidir ve yetkileri değiştirilemez.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('END_USER_ROLE_NOT_IN_MATRIX')) {
    return new AppError(
      'END_USER_ROLE_NOT_IN_MATRIX',
      'Son kullanıcı rolleri personel izin matrisinde yer almaz.',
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
  if (rawMessage.includes('CHANGE_WINDOW_EXPIRED')) {
    return new AppError(
      'CHANGE_WINDOW_EXPIRED',
      rawMessage.replace(/^.*CHANGE_WINDOW_EXPIRED:\s*/, '') ||
        'Randevuya izin verilen süreden az kaldığı için değişiklik veya iptal yapılamaz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('PROVIDER_SLOT_CONFLICT')) {
    return new AppError(
      'PROVIDER_SLOT_CONFLICT',
      rawMessage.replace(/^.*PROVIDER_SLOT_CONFLICT:\s*/, '') ||
        'Seçilen saat diliminde eğitmenin başka bir görüşmesi veya kapalı saati bulunuyor.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('STUDENT_SLOT_CONFLICT')) {
    return new AppError(
      'STUDENT_SLOT_CONFLICT',
      rawMessage.replace(/^.*STUDENT_SLOT_CONFLICT:\s*/, '') ||
        'Bu saat aralığında zaten başka bir randevunuz bulunuyor.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('SUBSCRIPTION_REQUIRED_FOR_COACHING')) {
    return new AppError(
      'SUBSCRIPTION_REQUIRED_FOR_COACHING',
      rawMessage.replace(/^.*SUBSCRIPTION_REQUIRED_FOR_COACHING:\s*/, '') ||
        'Koçluk görüşmesi planlayabilmek için aktif aboneliğiniz bulunmalıdır.',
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
  if (rawMessage.includes('COACH_SYSTEM_BALANCE_INSUFFICIENT')) {
    return new AppError(
      'COACH_SYSTEM_BALANCE_INSUFFICIENT',
      rawMessage.replace(/^.*COACH_SYSTEM_BALANCE_INSUFFICIENT:\s*/, '') ||
        'Koçunuzun sistem bakiyesi yetersiz olduğu için aktivasyon tamamlanamadı. Koçunuza acil bildirim iletildi.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('INSUFFICIENT_STUDENT_BALANCE')) {
    return new AppError(
      'INSUFFICIENT_STUDENT_BALANCE',
      rawMessage.replace(/^.*INSUFFICIENT_STUDENT_BALANCE:\s*/, '') ||
        'Öğrenci TL cüzdan bakiyeniz bu paket için yetersiz. Koçunuzla iletişime geçerek cüzdanınıza bakiye tanımlatabilirsiniz.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('NO_COACH_ASSIGNED')) {
    return new AppError(
      'NO_COACH_ASSIGNED',
      rawMessage.replace(/^.*NO_COACH_ASSIGNED:\s*/, '') ||
        'Bu işlem için önce bir eğitim koçuna bağlı olmalısınız.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('TRIAL_ALREADY_USED')) {
    return new AppError(
      'TRIAL_ALREADY_USED',
      rawMessage.replace(/^.*TRIAL_ALREADY_USED:\s*/, '') ||
        '7 günlük ücretsiz deneme hakkınızı daha önce kullandınız.',
      'warning',
      { operation }
    );
  }
  if (rawMessage.includes('SUBSCRIPTION_ALREADY_ACTIVE')) {
    return new AppError(
      'SUBSCRIPTION_ALREADY_ACTIVE',
      rawMessage.replace(/^.*SUBSCRIPTION_ALREADY_ACTIVE:\s*/, '') ||
        'Zaten aktif bir aboneliğiniz bulunuyor.',
      'warning',
      { operation }
    );
  }
  const normalizedMsg = rawMessage.trim().toLowerCase();
  const isBareInternal = !normalizedMsg || /^internal(?:\s*\[\d+\])?$/.test(normalizedMsg);
  if (
    rawCode.includes('not-found') ||
    rawCode.includes('unavailable') ||
    (rawCode.includes('internal') && isBareInternal) ||
    isBareInternal ||
    normalizedMsg.includes('failed to fetch') ||
    normalizedMsg.includes('cors')
  ) {
    console.warn(`[CloudFunctions] Servis erişim hatası (${operation}):`, {
      rawCode,
      rawMessage,
    });
    return new AppError(
      'FUNCTIONS_UNAVAILABLE',
      `Sunucu servisine şu anda ulaşılamıyor (${operation}). Lütfen internet bağlantınızı kontrol edip tekrar deneyin.`,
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

/**
 * Üretim (`PROD === true`) derlemelerinde istemci tarafı fallback yazımlarını
 * sıfır-güven (Zero-Trust) gereği varsayılan olarak kapatır.
 * Yalnızca geliştirme ortamında veya açıkça `VITE_ALLOW_CLIENT_FALLBACK === 'true'`
 * tanımlandığında yerel fallback çalışır.
 */
export function isClientFallbackAllowed(envOverride?: {
  PROD?: boolean;
  VITE_ALLOW_CLIENT_FALLBACK?: string;
}): boolean {
  const env =
    envOverride ??
    ((import.meta as unknown as { env?: { PROD?: boolean; VITE_ALLOW_CLIENT_FALLBACK?: string } }).env ?? {});
  if (env.PROD === true) {
    return env.VITE_ALLOW_CLIENT_FALLBACK === 'true';
  }
  return env.VITE_ALLOW_CLIENT_FALLBACK !== 'false';
}

async function invokeWithFallback<TReq, TRes>(
  name: string,
  payload: TReq,
  fallback: (req: TReq) => Promise<TRes>
): Promise<TRes> {
  const allowFallback = isClientFallbackAllowed();
  try {
    return await invokeCallable<TReq, TRes>(name, payload, {
      silentOnUnavailable: allowFallback,
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'FUNCTIONS_UNAVAILABLE') {
      if (!allowFallback) {
        const prodError = new AppError(
          'FUNCTIONS_UNAVAILABLE',
          `Sunucu servisine şu anda ulaşılamıyor (${name}). Lütfen birkaç saniye sonra tekrar deneyin.`,
          'error',
          { operation: name, productionFallbackDisabled: true }
        );
        void errorService.capture(prodError, {
          source: 'client',
          severity: 'error',
          operation: `${name}:prod_strict`,
          metadata: { callable: name },
        });
        throw prodError;
      }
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
  shareToken?: string;
}

export interface SharedPeriodicReportMetricRow {
  label: string;
  value: string;
}

export interface GetSharedPeriodicReportInput {
  reportId: string;
  shareToken?: string | null;
}

export interface SharedPeriodicReportView {
  id: string;
  periodType: string;
  periodStart: string;
  periodEnd: string;
  studentDisplayName: string;
  coachDisplayName: string | null;
  metricsRows: SharedPeriodicReportMetricRow[];
  coachComment: string | null;
  nextTargets: string[];
  aiAnalysisText: string | null;
  pdfDownloadUrl: string | null;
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

export async function callGetSharedPeriodicReport(
  input: GetSharedPeriodicReportInput
): Promise<SharedPeriodicReportView> {
  const fn = httpsCallable<
    GetSharedPeriodicReportInput,
    SharedPeriodicReportView
  >(getFunctionsClient(), 'getSharedPeriodicReport');
  const result = await fn(input);
  return result.data;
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
  | 'institution_admin'
  | 'library_admin'
  | 'store_admin'
  | 'publisher'
  | 'demo_user'
  | 'super_admin';

export interface CompleteUserOnboardingInput {
  selectedRole: SelfOnboardingRoleId;
  firstName: string;
  lastName: string;
  city: string;
  district?: string | null;
  phone?: string | null;
  otpProofToken?: string | null;
  phoneVerificationDeferred?: boolean;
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

export type GeminiModelOption = string;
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
  fallbackModelOverride?: GeminiModelOption | null;
  userPrompt: string;
  systemInstruction?: string;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface TestGeminiPromptAdminResult {
  text: string;
  modelUsed: GeminiModelOption;
  usedFallback?: boolean;
  primaryModelFailed?: string | null;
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
  diagramSvg?: string | null;
  ttsScript?: string;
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

export type PaymentGatewayProvider = 'paytr' | 'emulator_mock';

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
    twilioWhatsApp: GoLiveSecretServiceStatus;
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
  origin?: string;
}

export interface SendWhatsAppOtpResult {
  challengeId: string;
  normalizedPhone: string;
  expiresInSeconds: number;
  deliveryMode: 'live' | 'emulator_mock';
  sandboxPreviewCode: string | null;
}

export interface VerifyWhatsAppOtpInput {
  challengeId?: string;
  uid?: string;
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
  targetType:
    | 'focus'
    | 'coach'
    | 'tutor'
    | 'organization'
    | 'class'
    | 'external_org_coaching'
    | 'none';
  targetId: string | null;
  targetName: string | null;
  awaitingCoachAssignment?: boolean;
}

export interface CompleteStudentStep3OnboardingResult {
  completed: boolean;
  defaultRoute: string;
  connection: ResolveAndConnectByCodeResult;
}

export interface DisconnectIndependentCoachResult {
  disconnected: boolean;
}

export interface DisconnectStudentCoachingOrOrgInput {
  target: 'coaching' | 'course_org';
  reason?: string | null;
}

export interface DisconnectStudentCoachingOrOrgResult {
  disconnected: boolean;
  target: 'coaching' | 'course_org';
}

export interface GenerateOrUpdateOrgExternalCoachingCodeInput {
  orgId: string;
  regenerateCode?: boolean;
  allowExternalCoachingSales?: boolean;
  externalCoachingDefaultCoachId?: string | null;
  blockExternalCoachingCodes?: boolean;
}

export interface GenerateOrUpdateOrgExternalCoachingCodeResult {
  orgId: string;
  externalCoachingCode: string | null;
  allowExternalCoachingSales: boolean;
  externalCoachingDefaultCoachId: string | null;
  blockExternalCoachingCodes: boolean;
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
  return invokeCallable<
    CheckRegistrationAvailabilityInput,
    CheckRegistrationAvailabilityResult
  >('checkRegistrationAvailability', stripUndefinedDeep(input));
}

export async function callSendWhatsAppOtp(
  input: SendWhatsAppOtpInput
): Promise<SendWhatsAppOtpResult> {
  return invokeCallable<SendWhatsAppOtpInput, SendWhatsAppOtpResult>(
    'sendWhatsAppOtp',
    stripUndefinedDeep(input)
  );
}

export async function callVerifyWhatsAppOtp(
  input: VerifyWhatsAppOtpInput
): Promise<VerifyWhatsAppOtpResult> {
  return invokeCallable<VerifyWhatsAppOtpInput, VerifyWhatsAppOtpResult>(
    'verifyWhatsAppOtp',
    stripUndefinedDeep(input)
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

export async function callDisconnectStudentCoachingOrOrg(
  input: DisconnectStudentCoachingOrOrgInput
): Promise<DisconnectStudentCoachingOrOrgResult> {
  return invokeWithFallback<
    DisconnectStudentCoachingOrOrgInput,
    DisconnectStudentCoachingOrOrgResult
  >('disconnectStudentCoachingOrOrg', input, async (req) => {
    const { fallbackDisconnectStudentCoachingOrOrg } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackDisconnectStudentCoachingOrOrg(req);
  });
}

export async function callGenerateOrUpdateOrgExternalCoachingCode(
  input: GenerateOrUpdateOrgExternalCoachingCodeInput
): Promise<GenerateOrUpdateOrgExternalCoachingCodeResult> {
  return invokeWithFallback<
    GenerateOrUpdateOrgExternalCoachingCodeInput,
    GenerateOrUpdateOrgExternalCoachingCodeResult
  >('generateOrUpdateOrgExternalCoachingCode', input, async (req) => {
    const { fallbackGenerateOrUpdateOrgExternalCoachingCode } = await import(
      './fallback-auth-registration.service'
    );
    return fallbackGenerateOrUpdateOrgExternalCoachingCode(req);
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

// ============================================================================
// Faz 6.9 — B2B2C Çift Katmanlı Cüzdan & Dinamik Abonelik Motoru
// ============================================================================

export interface AdminDepositCoachSystemBalanceInput {
  coachId: string;
  amount: number;
  bucket?: 'cash' | 'bonus';
  note?: string;
}

export interface AdminDepositCoachSystemBalanceResult {
  coachId: string;
  newSystemBalance: number;
  cashBalance: number;
  bonusBalance: number;
  transactionId: string;
  referralReward?: { rewarded: boolean; referrerUserId?: string; bonusAmount?: number };
}

export interface AdminUpdateCoachPricingOverridesInput {
  coachId: string;
  specialDeductionRate: number | null;
  specialMinDeductionBronze: number | null;
  specialMinDeductionSilver: number | null;
  specialMinDeductionGold: number | null;
}

export interface CoachDepositStudentWalletInput {
  studentId: string;
  amount: number;
  note?: string;
}

export interface AutoRenewalOutcomeResult {
  status: 'exempt' | 'still_active' | 'renewed' | 'expired';
  reason?: string;
  packageId?: string;
  finalStudentPrice?: number;
  totalCoachDeduction?: number;
  subscriptionEndDateIso?: string;
}

export interface CoachDepositStudentWalletResult {
  studentId: string;
  transactionId: string;
  newStudentBalance: number;
  autoRenewalResult: AutoRenewalOutcomeResult;
}

export interface CoachUpsertPackageOrDiscountInput {
  action:
    | 'update_template_price'
    | 'upsert_custom_package'
    | 'delete_custom_package'
    | 'set_student_discount';
  templateKey?: 'bronze' | 'silver' | 'gold';
  listPrice?: number;
  packageId?: string;
  packageData?: Record<string, unknown>;
  studentId?: string;
  discountPercent?: number;
}

export interface StartStudentFreeTrialResult {
  packageId: string;
  packageName: string;
  subscriptionEndDateIso: string;
  entitlementSnapshot: Record<string, unknown>;
}

export interface PurchaseOrUpgradeStudentSubscriptionInput {
  packageId: string;
  couponCode?: string | null;
}

export interface PurchaseOrUpgradeStudentSubscriptionResult {
  packageId: string;
  packageName: string;
  newStudentBalance: number;
  subscriptionEndDateIso: string;
  transactionId: string;
  action: 'started' | 'upgraded';
  pricing: {
    coachOriginalPrice: number;
    studentSpecialDiscountPercent: number;
    studentSpecialDiscountAmount: number;
    studentPriceBeforeCoupon: number;
    couponDiscountAmount: number;
    finalStudentPrice: number;
    totalCoachDeduction: number;
  };
}

export interface SubscriptionRemindersSummaryResult {
  dateKey: string;
  scannedStudents: number;
  coachAlertsSent: number;
  parentWhatsAppSent: number;
  studentInAppSent: number;
  skippedDisabled: boolean;
}

export async function callAdminDepositCoachSystemBalance(
  input: AdminDepositCoachSystemBalanceInput
): Promise<AdminDepositCoachSystemBalanceResult> {
  return invokeWithFallback<
    AdminDepositCoachSystemBalanceInput,
    AdminDepositCoachSystemBalanceResult
  >('adminDepositCoachSystemBalance', input, async (req) => {
    const { fallbackAdminDepositCoachSystemBalance } = await import(
      './fallback-dual-wallet.service'
    );
    return fallbackAdminDepositCoachSystemBalance(req);
  });
}

export async function callAdminUpdateCoachPricingOverrides(
  input: AdminUpdateCoachPricingOverridesInput
): Promise<AdminUpdateCoachPricingOverridesInput> {
  return invokeWithFallback<
    AdminUpdateCoachPricingOverridesInput,
    AdminUpdateCoachPricingOverridesInput
  >('adminUpdateCoachPricingOverrides', input, async (req) => {
    const { fallbackAdminUpdateCoachPricingOverrides } = await import(
      './fallback-dual-wallet.service'
    );
    return fallbackAdminUpdateCoachPricingOverrides(req);
  });
}

export async function callCoachDepositStudentWallet(
  input: CoachDepositStudentWalletInput
): Promise<CoachDepositStudentWalletResult> {
  return invokeWithFallback<
    CoachDepositStudentWalletInput,
    CoachDepositStudentWalletResult
  >('coachDepositStudentWallet', input, async (req) => {
    const { fallbackCoachDepositStudentWallet } = await import(
      './fallback-dual-wallet.service'
    );
    return fallbackCoachDepositStudentWallet(req);
  });
}

export async function callCoachUpsertPackageOrDiscount(
  input: CoachUpsertPackageOrDiscountInput
): Promise<Record<string, unknown>> {
  return invokeWithFallback<CoachUpsertPackageOrDiscountInput, Record<string, unknown>>(
    'coachUpsertPackageOrDiscount',
    input,
    async (req) => {
      const { fallbackCoachUpsertPackageOrDiscount } = await import(
        './fallback-dual-wallet.service'
      );
      return fallbackCoachUpsertPackageOrDiscount(req);
    }
  );
}

export async function callStartStudentFreeTrial(
  input: { packageId?: string } = {}
): Promise<StartStudentFreeTrialResult> {
  return invokeWithFallback<{ packageId?: string }, StartStudentFreeTrialResult>(
    'startStudentFreeTrial',
    input,
    async (req) => {
      const { fallbackStartStudentFreeTrial } = await import(
        './fallback-dual-wallet.service'
      );
      return fallbackStartStudentFreeTrial(req);
    }
  );
}

export async function callPurchaseOrUpgradeStudentSubscription(
  input: PurchaseOrUpgradeStudentSubscriptionInput
): Promise<PurchaseOrUpgradeStudentSubscriptionResult> {
  return invokeWithFallback<
    PurchaseOrUpgradeStudentSubscriptionInput,
    PurchaseOrUpgradeStudentSubscriptionResult
  >('purchaseOrUpgradeStudentSubscription', input, async (req) => {
    const { fallbackPurchaseOrUpgradeStudentSubscription } = await import(
      './fallback-dual-wallet.service'
    );
    return fallbackPurchaseOrUpgradeStudentSubscription(req);
  });
}

export async function callCheckAndRenewStudentSubscription(
  input: { studentId?: string } = {}
): Promise<AutoRenewalOutcomeResult> {
  return invokeWithFallback<{ studentId?: string }, AutoRenewalOutcomeResult>(
    'checkAndRenewStudentSubscription',
    input,
    async (req) => {
      const { fallbackCheckAndRenewStudentSubscription } = await import(
        './fallback-dual-wallet.service'
      );
      return fallbackCheckAndRenewStudentSubscription(req);
    }
  );
}

export async function callToggleStudentAutoRenew(input: {
  autoRenew: boolean;
}): Promise<{ autoRenew: boolean }> {
  return invokeWithFallback<{ autoRenew: boolean }, { autoRenew: boolean }>(
    'toggleStudentAutoRenew',
    input,
    async (req) => {
      const { fallbackToggleStudentAutoRenew } = await import(
        './fallback-dual-wallet.service'
      );
      return fallbackToggleStudentAutoRenew(req);
    }
  );
}

export async function callRunSubscriptionRemindersNow(): Promise<SubscriptionRemindersSummaryResult> {
  return invokeWithFallback<Record<string, never>, SubscriptionRemindersSummaryResult>(
    'runSubscriptionRemindersNow',
    {},
    async () => {
      const { fallbackRunSubscriptionRemindersNow } = await import(
        './fallback-dual-wallet.service'
      );
      return fallbackRunSubscriptionRemindersNow();
    }
  );
}

export interface SyncStudentOverviewStateResult {
  streakInfo: {
    count: number;
    currentStreak: number;
    longestStreak: number;
    freezeRights: number;
    freezeCount: number;
    lastActivityDate: string | null;
    lastStreakCalculatedDate: string;
    frozenDates: string[];
    secretStreak: {
      isActive: boolean;
      weeklyExamCount: number;
      weeklyAiQuestionCount: number;
      weekStartIso: string;
    };
  };
  secretStreak: {
    isActive: boolean;
    weeklyExamCount: number;
    weeklyAiQuestionCount: number;
    weekStartIso: string;
  };
  pendingExamWarningsCount: number;
  overdueExamPenaltyCount: number;
  xpTotal: number;
  generatedRemindersCount: number;
}

export async function callSyncStudentOverviewState(): Promise<SyncStudentOverviewStateResult> {
  return invokeWithFallback<Record<string, never>, SyncStudentOverviewStateResult>(
    'syncStudentOverviewState',
    {},
    async () => {
      const { computeReadOnlyStudentOverviewSyncFallback } = await import(
        './student-overview.service'
      );
      return computeReadOnlyStudentOverviewSyncFallback();
    }
  );
}

// ============================================================================
// Faz 6.11 — Dinamik Çok-Eğitmenli Öğrenci Randevu Yönetimi (Zero-Trust)
// ============================================================================

export type StudentAppointmentProviderRole = 'coach' | 'private_tutor';
export type StudentAppointmentDeliveryMode = 'online' | 'in_person';

export interface SyncStudentPastAppointmentsResult {
  updatedCount: number;
}

export interface GetDynamicProviderSlotsInput {
  providerId: string;
  providerRole: StudentAppointmentProviderRole;
  serviceId?: string | null;
  isoDate: string;
  excludeAppointmentId?: string | null;
}

export interface DynamicProviderSlotItem {
  startTime: string;
  endTime: string;
  startsAtMs: number;
  endsAtMs: number;
  available: boolean;
  unavailableReason?: 'past' | 'blocked_date' | 'provider_busy' | 'student_busy';
}

export interface GetDynamicProviderSlotsResult {
  isoDate: string;
  schedulingMode: 'slotted' | 'flexible';
  changeWindowHours: number;
  isBlockedDate: boolean;
  slots: DynamicProviderSlotItem[];
  providerBusyRanges: Array<{ startTime: string; endTime: string }>;
  studentBusyRanges: Array<{ startTime: string; endTime: string }>;
  serviceSummary: {
    serviceId: string;
    title: string;
    durationMinutes: number;
    bufferMinutes: number;
    deliveryMode: 'online' | 'in_person' | 'hybrid';
    isOnlineAvailable: boolean;
    maxParticipants: number;
    requiresApproval: boolean;
    roomId: string | null;
    roomName: string | null;
    subjectName: string | null;
  };
}

export interface BookStudentAppointmentInput {
  providerId: string;
  providerRole: StudentAppointmentProviderRole;
  serviceId?: string | null;
  startsAtMs: number;
  deliveryMode: StudentAppointmentDeliveryMode;
  studentNote?: string | null;
}

export interface BookStudentAppointmentResult {
  appointmentId: string;
  status: 'pending' | 'confirmed';
  appointmentDate: string;
  startTime: string;
  endTime: string;
  startsAtMs: number;
  endsAtMs: number;
}

export interface RescheduleStudentAppointmentInput {
  appointmentId: string;
  newStartsAtMs: number;
  deliveryMode?: StudentAppointmentDeliveryMode;
  studentNote?: string | null;
}

export interface CancelStudentAppointmentInput {
  appointmentId: string;
  reason?: string | null;
}

export interface CancelStudentAppointmentResult {
  appointmentId: string;
  status: 'cancelled';
}

export async function callSyncStudentPastAppointments(): Promise<SyncStudentPastAppointmentsResult> {
  return invokeWithFallback<
    Record<string, never>,
    SyncStudentPastAppointmentsResult
  >('syncStudentPastAppointments', {}, async () => ({ updatedCount: 0 }));
}

export async function callGetDynamicProviderSlotsForStudent(
  input: GetDynamicProviderSlotsInput
): Promise<GetDynamicProviderSlotsResult> {
  return invokeWithFallback<
    GetDynamicProviderSlotsInput,
    GetDynamicProviderSlotsResult
  >('getDynamicProviderSlotsForStudent', input, async (req) => {
    const { computeReadOnlyDynamicProviderSlotsFallback } = await import(
      './student-appointments.service'
    );
    return computeReadOnlyDynamicProviderSlotsFallback(req);
  });
}

export async function callBookStudentAppointment(
  input: BookStudentAppointmentInput
): Promise<BookStudentAppointmentResult> {
  return invokeCallable<
    BookStudentAppointmentInput,
    BookStudentAppointmentResult
  >('bookStudentAppointment', input);
}

export async function callRescheduleStudentAppointment(
  input: RescheduleStudentAppointmentInput
): Promise<BookStudentAppointmentResult> {
  return invokeCallable<
    RescheduleStudentAppointmentInput,
    BookStudentAppointmentResult
  >('rescheduleStudentAppointment', input);
}

export async function callCancelStudentAppointment(
  input: CancelStudentAppointmentInput
): Promise<CancelStudentAppointmentResult> {
  return invokeCallable<
    CancelStudentAppointmentInput,
    CancelStudentAppointmentResult
  >('cancelStudentAppointment', input);
}

// ============================================================================
// FAZ 6.14 — EYLEM BAZLI PERSONEL RBAC & GLOBAL MODÜL AÇ / KAPA
// ============================================================================

export interface UpdateStaffRolePermissionsInput {
  roleId: string;
  permissions: string[];
  label?: string;
  description?: string | null;
  isActive?: boolean;
}

export interface UpdateStaffRolePermissionsResult {
  roleId: string;
  permissions: string[];
  version: number;
  isActive: boolean;
}

export interface UpdateGlobalModuleFlagsInput {
  flags: Record<
    string,
    {
      enabled: boolean;
      maintenanceMessage?: string | null;
    }
  >;
}

export interface UpdateGlobalModuleFlagsResult {
  flags: Record<
    string,
    {
      enabled: boolean;
      maintenanceMessage: string | null;
    }
  >;
  updatedAtIso: string;
}

export async function callUpdateStaffRolePermissions(
  input: UpdateStaffRolePermissionsInput
): Promise<UpdateStaffRolePermissionsResult> {
  return invokeWithFallback<
    UpdateStaffRolePermissionsInput,
    UpdateStaffRolePermissionsResult
  >('updateStaffRolePermissions', input, async (req) => {
    const { fallbackUpdateStaffRolePermissions } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackUpdateStaffRolePermissions(req);
  });
}

export async function callUpdateGlobalModuleFlags(
  input: UpdateGlobalModuleFlagsInput
): Promise<UpdateGlobalModuleFlagsResult> {
  return invokeWithFallback<
    UpdateGlobalModuleFlagsInput,
    UpdateGlobalModuleFlagsResult
  >('updateGlobalModuleFlags', input, async (req) => {
    const { fallbackUpdateGlobalModuleFlags } = await import(
      './fallback-admin-ops.service'
    );
    return fallbackUpdateGlobalModuleFlags(req);
  });
}

// ============================================================================
// ADIM 1.4 — MERKEZİ SİSTEM HATA GÜNLÜĞÜ (system_error_logs) CALLABLE KÖPRÜLERİ
// ============================================================================

export type SystemErrorSource =
  | 'client_boundary'
  | 'client_async'
  | 'client_window'
  | 'server';

export type SystemErrorSeverity = 'info' | 'warning' | 'error' | 'critical';

export type SystemErrorStatus =
  | 'open'
  | 'investigating'
  | 'resolved'
  | 'archived';

export interface SystemErrorLogDto {
  id: string;
  fingerprint: string;
  source: SystemErrorSource;
  severity: SystemErrorSeverity;
  status: SystemErrorStatus;
  route: string;
  message: string;
  stack: string | null;
  componentStack: string | null;
  metadata: Record<string, unknown> | null;
  userUid: string | null;
  userRoleId: string | null;
  userAgent: string | null;
  appVersion: string | null;
  occurrenceCount: number;
  firstOccurredAtIso: string | null;
  lastOccurredAtIso: string | null;
  resolutionNote: string | null;
  resolvedByUid: string | null;
  resolvedAtIso: string | null;
  isDeleted: boolean;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface LogSystemErrorInput {
  source: SystemErrorSource;
  severity?: SystemErrorSeverity;
  route?: string;
  message: string;
  stack?: string | null;
  componentStack?: string | null;
  userAgent?: string | null;
  appVersion?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface LogSystemErrorResult {
  logged: boolean;
  deduplicated: boolean;
  logId: string;
}

export interface ListSystemErrorLogsInput {
  status?: SystemErrorStatus | 'all';
  severity?: SystemErrorSeverity | 'all';
  source?: SystemErrorSource | 'all';
  searchQuery?: string;
  includeArchived?: boolean;
  limit?: number;
}

export interface ListSystemErrorLogsCounts {
  open: number;
  investigating: number;
  resolved: number;
  archived: number;
  criticalOpen: number;
}

export interface ListSystemErrorLogsResult {
  items: SystemErrorLogDto[];
  totalMatched: number;
  counts: ListSystemErrorLogsCounts;
}

export interface UpdateSystemErrorLogStatusInput {
  logId: string;
  status: SystemErrorStatus;
  resolutionNote?: string | null;
}

export interface UpdateSystemErrorLogStatusResult {
  updated: boolean;
  logId: string;
  status: SystemErrorStatus;
  isDeleted: boolean;
}

export async function callLogSystemError(
  input: LogSystemErrorInput
): Promise<LogSystemErrorResult> {
  const sanitized = stripUndefinedDeep(input);
  try {
    const fn = httpsCallable<LogSystemErrorInput, LogSystemErrorResult>(
      getFunctionsClient(),
      'logSystemError'
    );
    const result = await fn(sanitized);
    return result.data;
  } catch (err) {
    throw mapFunctionsError(err, 'logSystemError');
  }
}

export async function callListSystemErrorLogs(
  input?: ListSystemErrorLogsInput
): Promise<ListSystemErrorLogsResult> {
  const sanitized = stripUndefinedDeep(input ?? {});
  return invokeWithFallback<ListSystemErrorLogsInput, ListSystemErrorLogsResult>(
    'listSystemErrorLogs',
    sanitized,
    async (req) => {
      const { fallbackListSystemErrorLogs } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackListSystemErrorLogs(req);
    }
  );
}

export async function callUpdateSystemErrorLogStatus(
  input: UpdateSystemErrorLogStatusInput
): Promise<UpdateSystemErrorLogStatusResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<
    UpdateSystemErrorLogStatusInput,
    UpdateSystemErrorLogStatusResult
  >('updateSystemErrorLogStatus', sanitized, async (req) => {
    const { fallbackUpdateSystemErrorLogStatus } = await import(
      './fallback-program-engagement.service'
    );
    return fallbackUpdateSystemErrorLogStatus(req);
  });
}

export async function reportClientErrorSafely(
  input: LogSystemErrorInput
): Promise<LogSystemErrorResult | null> {
  try {
    return await callLogSystemError(input);
  } catch {
    return null;
  }
}

export type PushDevicePlatform = 'web' | 'android' | 'ios';

export interface UserDeviceSummaryDto {
  deviceId: string;
  platform: PushDevicePlatform;
  deviceLabel: string | null;
  lastSeenAtIso: string | null;
}

export interface SaveUserFcmTokenInput {
  token: string;
  platform?: PushDevicePlatform;
  deviceLabel?: string | null;
  userAgent?: string | null;
}

export interface SaveUserFcmTokenResult {
  saved: boolean;
  deviceId: string;
  platform: PushDevicePlatform;
  reassignedFromAnotherUser: boolean;
}

export interface DeactivateUserFcmTokenInput {
  token?: string;
  deviceId?: string;
  deactivateAllForCurrentUser?: boolean;
}

export interface DeactivateUserFcmTokenResult {
  deactivated: boolean;
  count: number;
}

export interface GetPushChannelStatusResult {
  ready: boolean;
  activeDeviceCount: number;
  devices: UserDeviceSummaryDto[];
}

export interface MarkNotificationsReadInput {
  notificationIds?: string[];
  markAll?: boolean;
}

export interface MarkNotificationsReadResult {
  updatedCount: number;
  hasMore: boolean;
}

export async function callSaveUserFcmToken(
  input: SaveUserFcmTokenInput
): Promise<SaveUserFcmTokenResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<SaveUserFcmTokenInput, SaveUserFcmTokenResult>(
    'saveUserFcmToken',
    sanitized
  );
}

export async function callDeactivateUserFcmToken(
  input: DeactivateUserFcmTokenInput
): Promise<DeactivateUserFcmTokenResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<DeactivateUserFcmTokenInput, DeactivateUserFcmTokenResult>(
    'deactivateUserFcmToken',
    sanitized
  );
}

export async function callGetPushChannelStatus(): Promise<GetPushChannelStatusResult> {
  return invokeWithFallback<Record<string, never>, GetPushChannelStatusResult>(
    'getPushChannelStatus',
    {},
    async () => {
      const { fallbackGetPushChannelStatus } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackGetPushChannelStatus();
    }
  );
}

export async function callMarkNotificationsRead(
  input: MarkNotificationsReadInput
): Promise<MarkNotificationsReadResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<MarkNotificationsReadInput, MarkNotificationsReadResult>(
    'markNotificationsRead',
    sanitized,
    async (req) => {
      const { fallbackMarkNotificationsRead } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackMarkNotificationsRead(req);
    }
  );
}

export type DelayedNotificationCategory =
  | 'system'
  | 'program'
  | 'exam'
  | 'appointment'
  | 'payment'
  | 'chat'
  | 'announcement'
  | 'reminder';

export interface ScheduleDelayedNotificationInput {
  targetUserId: string;
  title: string;
  body: string;
  scheduledForMs: number;
  category?: DelayedNotificationCategory;
  actionUrl?: string | null;
  urgent?: boolean;
  dedupKey?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ScheduleDelayedNotificationResult {
  scheduled: boolean;
  deduplicated: boolean;
  logId: string;
  scheduledForMs: number;
}

export interface CancelScheduledNotificationInput {
  logId: string;
  reason?: string | null;
}

export interface CancelScheduledNotificationResult {
  cancelled: boolean;
  logId: string;
}

export async function callScheduleDelayedNotification(
  input: ScheduleDelayedNotificationInput
): Promise<ScheduleDelayedNotificationResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<
    ScheduleDelayedNotificationInput,
    ScheduleDelayedNotificationResult
  >('scheduleDelayedNotification', sanitized);
}

export async function callCancelScheduledNotification(
  input: CancelScheduledNotificationInput
): Promise<CancelScheduledNotificationResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<
    CancelScheduledNotificationInput,
    CancelScheduledNotificationResult
  >('cancelScheduledNotification', sanitized);
}

export type ChatContactContextRole =
  | 'coach'
  | 'private_tutor'
  | 'student'
  | 'parent'
  | 'org_admin'
  | 'support';

export type DirectConversationContextType =
  | 'student_coach'
  | 'student_tutor'
  | 'parent_coach'
  | 'parent_tutor'
  | 'org_coordination'
  | 'support';

export interface ChatParticipantMetaDto {
  uid: string;
  displayName: string;
  roleId: string;
  avatarUrl: string | null;
  contextRole: ChatContactContextRole;
}

export interface AuthorizedChatContactDto {
  uid: string;
  displayName: string;
  roleId: string;
  avatarUrl: string | null;
  contextRole: ChatContactContextRole;
  relationLabel: string;
  orgId: string | null;
  orgName: string | null;
}

export interface DirectConversationDto {
  id: string;
  participantIds: string[];
  participantMeta: Record<string, ChatParticipantMetaDto>;
  contextType: DirectConversationContextType;
  orgId: string | null;
  lastMessageText: string | null;
  lastMessageAtIso: string | null;
  lastSenderUid: string | null;
  unreadCounts: Record<string, number>;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface ListAuthorizedChatContactsResult {
  contacts: AuthorizedChatContactDto[];
}

export interface GetOrCreateDirectConversationInput {
  peerUid: string;
  preferredContextRole?: ChatContactContextRole;
}

export interface GetOrCreateDirectConversationResult {
  created: boolean;
  conversation: DirectConversationDto;
}

export interface SendDirectChatMessageInput {
  conversationId: string;
  text: string;
}

export interface SendDirectChatMessageResult {
  sent: boolean;
  conversationId: string;
  messageId: string;
  createdAtMs: number;
  notifiedPeer: boolean;
}

export interface MarkConversationReadInput {
  conversationId: string;
}

export interface MarkConversationReadResult {
  updated: boolean;
  conversationId: string;
}

export async function callListAuthorizedChatContacts(): Promise<ListAuthorizedChatContactsResult> {
  return invokeWithFallback<Record<string, never>, ListAuthorizedChatContactsResult>(
    'listAuthorizedChatContacts',
    {},
    async () => {
      const { fallbackListAuthorizedChatContacts } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackListAuthorizedChatContacts();
    }
  );
}

export async function callGetOrCreateDirectConversation(
  input: GetOrCreateDirectConversationInput
): Promise<GetOrCreateDirectConversationResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<
    GetOrCreateDirectConversationInput,
    GetOrCreateDirectConversationResult
  >('getOrCreateDirectConversation', sanitized);
}

export async function callSendDirectChatMessage(
  input: SendDirectChatMessageInput
): Promise<SendDirectChatMessageResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<SendDirectChatMessageInput, SendDirectChatMessageResult>(
    'sendDirectChatMessage',
    sanitized
  );
}

export async function callMarkConversationRead(
  input: MarkConversationReadInput
): Promise<MarkConversationReadResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<MarkConversationReadInput, MarkConversationReadResult>(
    'markConversationRead',
    sanitized
  );
}

export type OnboardingTourOutcome = 'completed' | 'skipped';

export interface MarkOnboardingTourCompletedInput {
  tourKey: string;
  version: number;
  outcome?: OnboardingTourOutcome;
}

export interface MarkOnboardingTourCompletedResult {
  saved: boolean;
  tourKey: string;
  version: number;
  outcome: OnboardingTourOutcome;
}

export async function callMarkOnboardingTourCompleted(
  input: MarkOnboardingTourCompletedInput
): Promise<MarkOnboardingTourCompletedResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<
    MarkOnboardingTourCompletedInput,
    MarkOnboardingTourCompletedResult
  >('markOnboardingTourCompleted', sanitized, async (req) => {
    const { fallbackMarkOnboardingTourCompleted } = await import(
      './fallback-program-engagement.service'
    );
    return fallbackMarkOnboardingTourCompleted(req);
  });
}

export async function markOnboardingTourCompletedSafely(
  input: MarkOnboardingTourCompletedInput
): Promise<MarkOnboardingTourCompletedResult | null> {
  try {
    return await callMarkOnboardingTourCompleted(input);
  } catch {
    return null;
  }
}

export interface CatalogImportDiffSampleItem {
  id: string;
  label: string;
}

export interface CatalogImportCollectionPreviewDto {
  collectionName: string;
  summary: {
    toCreate: number;
    toUpdate: number;
    unchanged: number;
    invalid: number;
    totalIncoming: number;
  };
  sampleCreates: CatalogImportDiffSampleItem[];
  sampleUpdates: CatalogImportDiffSampleItem[];
}

export interface CatalogImportServerIssueDto {
  index: number;
  collectionName: string;
  code: string;
  message: string;
  recordId?: string;
}

export interface PreviewCatalogImportDryRunInput {
  domain: 'curriculum' | 'youtube' | 'tercih' | 'rag';
  curriculum?: {
    levels?: readonly Record<string, unknown>[];
    subjects?: readonly Record<string, unknown>[];
    topics?: readonly Record<string, unknown>[];
  };
  youtube?: { items?: readonly Record<string, unknown>[] };
  tercih?: { items?: readonly Record<string, unknown>[] };
  rag?: { chunks?: readonly Record<string, unknown>[] };
  sourceLabel?: string | null;
}

export interface PreviewCatalogImportDryRunResult {
  domain: 'curriculum' | 'youtube' | 'tercih' | 'rag';
  previewDigest: string;
  totals: {
    toCreate: number;
    toUpdate: number;
    unchanged: number;
    invalid: number;
    totalIncoming: number;
  };
  collections: CatalogImportCollectionPreviewDto[];
  invalidCount: number;
  issues: CatalogImportServerIssueDto[];
  hasMoreIssues: boolean;
}

export interface CommitCatalogImportBatchInput extends PreviewCatalogImportDryRunInput {
  expectedPreviewDigest?: string | null;
  chunkIndex?: number;
  totalChunks?: number;
}

export interface CommitCatalogImportBatchCollectionResultDto {
  collectionName: string;
  created: number;
  updated: number;
  unchanged: number;
  invalid: number;
  written: number;
  batchCount: number;
}

export interface CommitCatalogImportBatchResult {
  committed: boolean;
  domain: 'curriculum' | 'youtube' | 'tercih' | 'rag';
  previewDigest: string;
  totals: {
    created: number;
    updated: number;
    unchanged: number;
    invalid: number;
    written: number;
  };
  collections: CommitCatalogImportBatchCollectionResultDto[];
  invalidCount: number;
  issues: CatalogImportServerIssueDto[];
  auditLogId: string | null;
}

export async function callPreviewCatalogImportDryRun(
  input: PreviewCatalogImportDryRunInput
): Promise<PreviewCatalogImportDryRunResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<
    PreviewCatalogImportDryRunInput,
    PreviewCatalogImportDryRunResult
  >('previewCatalogImportDryRun', sanitized, async (req) => {
    const { fallbackPreviewCatalogImportDryRun } = await import(
      './fallback-catalog-import.service'
    );
    return fallbackPreviewCatalogImportDryRun(req);
  });
}

export async function callCommitCatalogImportBatch(
  input: CommitCatalogImportBatchInput
): Promise<CommitCatalogImportBatchResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<
    CommitCatalogImportBatchInput,
    CommitCatalogImportBatchResult
  >('commitCatalogImportBatch', sanitized, async (req) => {
    const { fallbackCommitCatalogImportBatch } = await import(
      './fallback-catalog-import.service'
    );
    return fallbackCommitCatalogImportBatch(req);
  });
}

// ============================================================================
// BLOK 3 — HAFTALIK PROGRAM VE ŞABLON CLOUD FUNCTIONS KÖPRÜLERİ
// ============================================================================

export interface SaveWeeklyProgramInput {
  studentUid: string;
  weekStartIso: string;
  blocks: WeeklyProgramBlock[];
  coachWeeklyGoalNote?: string | null;
  expectedContentHash?: string | null;
  applySpacedRepetition?: boolean;
  repetitionModel?: 'daily_1_3_7_14_30' | 'milestone_4w_12w';
  startingRepeatLevel?: 'level1' | 'level2' | 'level3';
  allowVirtualBooks?: boolean;
}

export interface SaveWeeklyProgramResult {
  saved: true;
  programId: string;
  weekStartIso: string;
  isoWeekKey: string;
  contentHash: string;
  summary: WeeklyProgramSummary;
  blockCount: number;
  spacedRepetitionCreatedCount?: number;
}

export interface LogProgramBlockExecutionInput {
  studentUid: string;
  weekStartIso: string;
  blockId: string;
  status: Exclude<ProgramBlockStatus, 'carried_over'>;
  actualMinutes?: number;
  completedQuestions?: number;
  correctCount?: number | null;
  wrongCount?: number | null;
  blankCount?: number | null;
  studentReflection?: string | null;
}

export interface LogProgramBlockExecutionResult {
  updated: true;
  programId: string;
  blockId: string;
  block: WeeklyProgramBlock;
  contentHash: string;
  summary: WeeklyProgramSummary;
}

export interface CarryOverWeeklyProgramBlocksInput {
  studentUid: string;
  sourceWeekStartIso: string;
  blockIds?: string[];
  targetDayStrategy?: 'preserve_day' | 'start_of_week';
  markSourceAsCarriedOver?: boolean;
}

export interface CarryOverWeeklyProgramBlocksResult {
  carried: boolean;
  sourceWeekStartIso: string;
  targetWeekStartIso: string;
  targetProgramId: string;
  carriedCount: number;
  skippedAlreadyCarriedCount: number;
  skippedLockedIds: string[];
  targetSummary: WeeklyProgramSummary;
}

export interface SaveWeeklyProgramTemplateInput {
  templateId?: string;
  scope?: 'personal' | 'institution' | 'system';
  title?: string;
  description?: string | null;
  examCategory?: 'YKS' | 'LGS' | 'KPSS' | 'SCHOOL' | 'OTHER';
  trackId?: string | null;
  tags?: string[];
  blocks?: WeeklyProgramTemplateBlock[];
  archive?: boolean;
}

export interface SaveWeeklyProgramTemplateResult {
  saved: true;
  templateId: string;
  archived: boolean;
  blockCount: number;
}

export interface ApplyWeeklyProgramTemplateInput {
  templateId: string;
  studentUid: string;
  targetWeekStartIso: string;
  mode: 'replace_planned' | 'merge_append';
  lockAppliedBlocks?: boolean;
}

export interface ApplyWeeklyProgramTemplateResult {
  applied: true;
  programId: string;
  weekStartIso: string;
  addedCount: number;
  replacedCount: number;
  preservedCompletedCount: number;
  contentHash: string;
  summary: WeeklyProgramSummary;
}

export async function callSaveWeeklyProgram(
  input: SaveWeeklyProgramInput
): Promise<SaveWeeklyProgramResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<SaveWeeklyProgramInput, SaveWeeklyProgramResult>(
    'saveWeeklyProgram',
    sanitized
  );
}

export async function callLogProgramBlockExecution(
  input: LogProgramBlockExecutionInput
): Promise<LogProgramBlockExecutionResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<LogProgramBlockExecutionInput, LogProgramBlockExecutionResult>(
    'logProgramBlockExecution',
    sanitized
  );
}

export async function callCarryOverWeeklyProgramBlocks(
  input: CarryOverWeeklyProgramBlocksInput
): Promise<CarryOverWeeklyProgramBlocksResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<CarryOverWeeklyProgramBlocksInput, CarryOverWeeklyProgramBlocksResult>(
    'carryOverWeeklyProgramBlocks',
    sanitized
  );
}

export async function callSaveWeeklyProgramTemplate(
  input: SaveWeeklyProgramTemplateInput
): Promise<SaveWeeklyProgramTemplateResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<SaveWeeklyProgramTemplateInput, SaveWeeklyProgramTemplateResult>(
    'saveWeeklyProgramTemplate',
    sanitized
  );
}

export async function callApplyWeeklyProgramTemplate(
  input: ApplyWeeklyProgramTemplateInput
): Promise<ApplyWeeklyProgramTemplateResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<ApplyWeeklyProgramTemplateInput, ApplyWeeklyProgramTemplateResult>(
    'applyWeeklyProgramTemplate',
    sanitized
  );
}

// ============================================================================
// BLOK 3 (ADIM 3.8) — KOÇ TASLAK / YAYIN / HAFTA KOPYALAMA KÖPRÜLERİ
// ============================================================================

export type WeeklyProgramDraftInputBlock =
  | WeeklyProgramBlock
  | (Omit<WeeklyProgramBlock, 'status'> & {
      status: ProgramBlockStatus | 'awaiting_result';
      taskTypeId?: string | null;
      measurementMode?: 'numeric' | 'boolean' | null;
      weight?: number | null;
      bookId?: string | null;
      bookTitle?: string | null;
      spacedRepetitionEnabled?: boolean;
      spacedRepetitionSourceBlockId?: string | null;
      spacedRepetitionOffsetDays?: number | null;
      awaitingResultSinceIso?: string | null;
      linkedExamResultId?: string | null;
    });

export interface SaveWeeklyProgramDraftInput {
  studentUid: string;
  weekStartIso: string;
  blocks: WeeklyProgramDraftInputBlock[];
  coachWeeklyGoalNote?: string | null;
  expectedDraftContentHash?: string | null;
}

export interface SaveWeeklyProgramDraftResult {
  saved: true;
  programId: string;
  weekStartIso: string;
  isoWeekKey: string;
  publishState: 'draft' | 'published';
  hasPendingDraftRevision: true;
  draftContentHash: string;
  draftSummary: WeeklyProgramSummary & {
    awaitingResultBlocksCount?: number;
    weightedCompletionPercent?: number;
  };
  blockCount: number;
}

export interface PublishWeeklyProgramInput {
  studentUid: string;
  weekStartIso: string;
  blocks?: WeeklyProgramDraftInputBlock[];
  coachWeeklyGoalNote?: string | null;
  applySpacedRepetition?: boolean;
  repetitionModel?: 'daily_1_3_7_14_30' | 'milestone_4w_12w';
  startingRepeatLevel?: 'level1' | 'level2' | 'level3';
  allowVirtualBooks?: boolean;
  notifyStudent?: boolean;
}

export interface PublishWeeklyProgramResult {
  published: true;
  programId: string;
  weekStartIso: string;
  isoWeekKey: string;
  contentHash: string;
  summary: WeeklyProgramSummary & {
    awaitingResultBlocksCount?: number;
    weightedCompletionPercent?: number;
  };
  blockCount: number;
  preservedStudentExecutionCount: number;
  spacedRepetitionCreatedCount: number;
  spacedRepetitionAffectedWeeks: string[];
}

export interface CopyWeekProgramInput {
  sourceStudentUid: string;
  sourceWeekStartIso: string;
  targetStudentUid?: string | null;
  targetWeekStartIso: string;
  mode: 'replace_planned' | 'merge_append';
  targetDestination?: 'draft' | 'published';
  preferSourceDraft?: boolean;
  includeSpacedRepetitionBlocks?: boolean;
  lockCopiedBlocks?: boolean;
}

export interface CopyWeekProgramResult {
  copied: true;
  sourceProgramId: string;
  targetProgramId: string;
  targetWeekStartIso: string;
  targetDestination: 'draft' | 'published';
  copiedCount: number;
  replacedCount: number;
  preservedCompletedCount: number;
  summary: WeeklyProgramSummary & {
    awaitingResultBlocksCount?: number;
    weightedCompletionPercent?: number;
  };
  contentHash: string;
}

export async function callSaveWeeklyProgramDraft(
  input: SaveWeeklyProgramDraftInput
): Promise<SaveWeeklyProgramDraftResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<SaveWeeklyProgramDraftInput, SaveWeeklyProgramDraftResult>(
    'saveWeeklyProgramDraft',
    sanitized
  );
}

export async function callPublishWeeklyProgram(
  input: PublishWeeklyProgramInput
): Promise<PublishWeeklyProgramResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<PublishWeeklyProgramInput, PublishWeeklyProgramResult>(
    'publishWeeklyProgram',
    sanitized
  );
}

export async function callCopyWeekProgram(
  input: CopyWeekProgramInput
): Promise<CopyWeekProgramResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<CopyWeekProgramInput, CopyWeekProgramResult>(
    'copyWeekProgram',
    sanitized
  );
}

// ============================================================================
// BLOK 3 (ADIM 3.9) — ÖĞRENCİ GÖREV YÜRÜTME & CANLI KRONOMETRE KÖPRÜLERİ
// ============================================================================

export type StudentTaskTargetStatus =
  | 'planned'
  | 'in_progress'
  | 'completed'
  | 'partial'
  | 'missed'
  | 'awaiting_result';

export type WeeklyProgramExecutionBlock = Omit<WeeklyProgramBlock, 'status'> & {
  status: ProgramBlockStatus | 'awaiting_result';
  taskTypeId?: string | null;
  measurementMode?: 'numeric' | 'boolean' | null;
  weight?: number | null;
  bookId?: string | null;
  bookTitle?: string | null;
  spacedRepetitionEnabled?: boolean;
  spacedRepetitionSourceBlockId?: string | null;
  spacedRepetitionOffsetDays?: number | null;
  awaitingResultSinceIso?: string | null;
  linkedExamResultId?: string | null;
  requiresExamResultOnComplete?: boolean;
  stopwatchSecondsTotal?: number;
  stopwatchSessionCount?: number;
  lastStopwatchAtMs?: number | null;
};

export interface UpdateStudentTaskProgressInput {
  studentUid: string;
  weekStartIso: string;
  blockId: string;
  status: StudentTaskTargetStatus;
  actualMinutes?: number;
  completedQuestions?: number;
  correctCount?: number | null;
  wrongCount?: number | null;
  blankCount?: number | null;
  studentReflection?: string | null;
}

export interface UpdateStudentTaskProgressResult {
  updated: true;
  programId: string;
  weekStartIso: string;
  blockId: string;
  block: WeeklyProgramExecutionBlock;
  requiresExamResultEntry: boolean;
  lockedToAwaitingResult: boolean;
  awaitingResultSinceIso: string | null;
  dayWeightedCompletionPercent: number;
  dayMeetsStreakThreshold: boolean;
  contentHash: string;
  summary: WeeklyProgramSummary & {
    awaitingResultBlocksCount?: number;
    weightedCompletionPercent?: number;
  };
}

export interface LogTaskStopwatchSessionInput {
  studentUid: string;
  weekStartIso: string;
  blockId: string;
  sessionId: string;
  startedAtMs: number;
  endedAtMs: number;
  elapsedSeconds: number;
  autoMarkInProgress?: boolean;
  studentNote?: string | null;
}

export interface LogTaskStopwatchSessionResult {
  logged: true;
  deduplicated: boolean;
  programId: string;
  blockId: string;
  sessionId: string;
  addedMinutes: number;
  stopwatchSecondsTotal: number;
  stopwatchSessionCount: number;
  actualMinutes: number;
  status: ProgramBlockStatus | 'awaiting_result';
  dayWeightedCompletionPercent: number;
  dayMeetsStreakThreshold: boolean;
  contentHash: string;
  summary: WeeklyProgramSummary & {
    awaitingResultBlocksCount?: number;
    weightedCompletionPercent?: number;
  };
}

export async function callUpdateStudentTaskProgress(
  input: UpdateStudentTaskProgressInput
): Promise<UpdateStudentTaskProgressResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<UpdateStudentTaskProgressInput, UpdateStudentTaskProgressResult>(
    'updateStudentTaskProgress',
    sanitized
  );
}

export async function callLogTaskStopwatchSession(
  input: LogTaskStopwatchSessionInput
): Promise<LogTaskStopwatchSessionResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<LogTaskStopwatchSessionInput, LogTaskStopwatchSessionResult>(
    'logTaskStopwatchSession',
    sanitized
  );
}

// ============================================================================
// BLOK 3 (ADIM 3.13) — YOUTUBE OYNATMA LİSTESİ & SIRALI HAFTALIK DAĞITICI
// ============================================================================

export type YoutubeDistributionMode =
  | 'by_duration'
  | 'by_video_count'
  | 'balanced_ai';

export interface YoutubePlaylistVideoDto {
  videoId: string;
  position: number;
  title: string;
  durationSeconds: number;
  durationMinutes: number;
  url: string;
  thumbnailUrl: string | null;
}

export interface FetchYoutubePlaylistInput {
  playlistUrlOrId: string;
  maxVideos?: number;
  forceRefresh?: boolean;
}

export interface FetchYoutubePlaylistResult {
  playlistId: string;
  playlistUrl: string;
  title: string;
  channelTitle: string;
  totalVideoCount: number;
  totalDurationMinutes: number;
  videos: YoutubePlaylistVideoDto[];
  cached: boolean;
  fetchedAtMs: number;
}

export interface DistributedYoutubeBlockPlanDto {
  dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  title: string;
  plannedMinutes: number;
  videoCount: number;
  videoStartPosition: number;
  videoEndPosition: number;
  videoIds: string[];
  videoTitles: string[];
  firstVideoUrl: string;
  coachNote: string;
}

export interface AiDistributeWeeklyTasksInput {
  studentUid: string;
  weekStartIso: string;
  playlistId?: string | null;
  playlistTitle: string;
  videos: Array<{
    videoId: string;
    position: number;
    title: string;
    durationSeconds?: number;
    durationMinutes: number;
    url?: string;
  }>;
  mode: YoutubeDistributionMode;
  selectedDays: number[];
  maxMinutesPerDay: number;
  maxVideosPerDay: number;
  existingDayLoadMinutes?: Record<number, number>;
  subjectTitle?: string | null;
  useAiEnrichment?: boolean;
}

export interface AiDistributeWeeklyTasksResult {
  weekStartIso: string;
  mode: YoutubeDistributionMode;
  aiEnhanced: boolean;
  blocks: DistributedYoutubeBlockPlanDto[];
  assignedVideoCount: number;
  assignedMinutesTotal: number;
  overflowVideoCount: number;
  overflowMinutesTotal: number;
  overflowStartPosition: number | null;
  estimatedWeeksNeeded: number;
}

export async function callFetchYoutubePlaylist(
  input: FetchYoutubePlaylistInput
): Promise<FetchYoutubePlaylistResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeCallable<FetchYoutubePlaylistInput, FetchYoutubePlaylistResult>(
    'fetchYoutubePlaylist',
    sanitized
  );
}

export async function callAiDistributeWeeklyTasks(
  input: AiDistributeWeeklyTasksInput
): Promise<AiDistributeWeeklyTasksResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<AiDistributeWeeklyTasksInput, AiDistributeWeeklyTasksResult>(
    'aiDistributeWeeklyTasks',
    sanitized,
    async (req) => {
      const { fallbackAiDistributeWeeklyTasks } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackAiDistributeWeeklyTasks(req);
    }
  );
}

// ============================================================================
// AŞAMA 4: TERCİH ROBOTU & REHBERLİK CALLABLES
// ============================================================================

export interface SearchDepartmentsInput {
  scoreType?: string | null;
  city?: string | null;
  universityType?: string | null;
  scholarshipType?: string | null;
  minRank?: number | null;
  maxRank?: number | null;
  minScore?: number | null;
  maxScore?: number | null;
  queryText?: string | null;
  sortBy?: 'minRank_asc' | 'minScore_desc' | 'university_asc';
  limit?: number;
}

export interface GuidanceDepartmentDto {
  id: string;
  programCode: string | null;
  universityName: string;
  universityType: 'devlet' | 'vakif' | 'kktc' | 'yurtdisi' | 'other';
  city: string;
  citySlug: string;
  facultyName: string | null;
  departmentName: string;
  departmentSlug: string;
  scoreType: 'SAY' | 'EA' | 'SOZ' | 'DIL' | 'TYT' | 'OTHER';
  scholarshipType: string | null;
  educationType: string | null;
  durationYears: number | null;
  year: number | null;
  quota: number | null;
  minScore: number | null;
  minRank: number | null;
}

export interface SearchDepartmentsResult {
  items: GuidanceDepartmentDto[];
  totalMatched: number;
  facets: {
    cities: string[];
    universityTypes: string[];
    scholarshipTypes: string[];
  };
  stats: {
    minRank: number | null;
    maxRank: number | null;
    avgMinScore: number | null;
    totalQuota: number;
  };
}

export interface GetTercihAiRecommendationInput {
  scoreType: string;
  studentRank: number;
  studentScore?: number | null;
  preferredCities?: string[];
  preferredKeywords?: string | null;
  orgId?: string | null;
  basket?: GuidanceDepartmentDto[];
}

export interface GetTercihAiRecommendationResult {
  reach: GuidanceDepartmentDto[];
  target: GuidanceDepartmentDto[];
  safe: GuidanceDepartmentDto[];
  coachSummary: string;
  strategicTips: string[];
  modelUsed: string;
  providerMode: string;
  remainingQuota: number | null;
}

export async function callSearchDepartments(
  input: SearchDepartmentsInput
): Promise<SearchDepartmentsResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<SearchDepartmentsInput, SearchDepartmentsResult>(
    'searchDepartments',
    sanitized,
    async (req) => {
      const { fallbackSearchDepartments } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackSearchDepartments(req);
    }
  );
}

export async function callGetTercihAiRecommendation(
  input: GetTercihAiRecommendationInput
): Promise<GetTercihAiRecommendationResult> {
  const sanitized = stripUndefinedDeep(input);
  return invokeWithFallback<GetTercihAiRecommendationInput, GetTercihAiRecommendationResult>(
    'getTercihAiRecommendation',
    sanitized,
    async (req) => {
      const { fallbackGetTercihAiRecommendation } = await import(
        './fallback-program-engagement.service'
      );
      return fallbackGetTercihAiRecommendation(req);
    }
  );
}

export interface IssueCalendarFeedTokenResult {
  token: string;
  expiresAtIso: string;
  feedUrl: string;
}

export async function callIssueCalendarFeedToken(): Promise<IssueCalendarFeedTokenResult> {
  return invokeCallable<Record<string, never>, IssueCalendarFeedTokenResult>(
    'issueCalendarFeedToken',
    {}
  );
}

// ============================================================================
// TAŞINAN SUNUCU UÇ NOKTALARI (CLOUD FUNCTIONS CALLABLES)
// ============================================================================

export interface AiDistributeTaskPoolInput {
  studentLabel: string;
  selectedDays: readonly number[];
  dayLabels: Record<number, string>;
  existingDayLoadMinutes: Record<number, number>;
  idealTasksPerDay: number;
  preserveVideoOrder: boolean;
  prioritizeMockExams: boolean;
  prioritizeWeakSubjects?: boolean;
  subjectMultipliers?: Record<string, number>;
  coachInstruction: string;
  items: Array<{
    id: string;
    title: string;
    taskTypeId: string;
    subjectTitle: string;
    plannedMinutes: number;
    targetQuestions: number;
    splitMode: 'auto' | 'manual';
    splitDays: number;
    isVideo: boolean;
    isExam: boolean;
  }>;
}

export interface AiDistributeTaskPoolResult {
  strategySummary: string;
  assignments: Array<{
    itemId: string;
    dayOfWeek: number;
    partIndex: number;
    totalParts: number;
    plannedMinutes: number;
    targetQuestions: number;
    note: string | null;
  }>;
  modelUsed: string;
}

export async function callAiDistributeTaskPool(
  input: AiDistributeTaskPoolInput
): Promise<AiDistributeTaskPoolResult> {
  return invokeCallable<AiDistributeTaskPoolInput, AiDistributeTaskPoolResult>(
    'aiDistributeTaskPool',
    stripUndefinedDeep(input)
  );
}

export interface GenerateAiTextProxyInput {
  prompt: string;
  systemInstruction?: string;
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface GenerateAiTextProxyResult {
  text: string;
  modelUsed: GeminiModelOption;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

export async function callGenerateAiTextProxy(
  input: GenerateAiTextProxyInput
): Promise<GenerateAiTextProxyResult> {
  return invokeCallable<GenerateAiTextProxyInput, GenerateAiTextProxyResult>(
    'generateAiTextProxy',
    stripUndefinedDeep(input)
  );
}

export async function callGetServerSecretsStatus(): Promise<{
  secrets: GoLiveReadinessReport['secrets'];
}> {
  return invokeCallable<
    Record<string, never>,
    { secrets: GoLiveReadinessReport['secrets'] }
  >('getServerSecretsStatus', {});
}

export async function callGetGoogleMapsConfig(): Promise<{ apiKey: string }> {
  return invokeCallable<Record<string, never>, { apiKey: string }>(
    'getGoogleMapsConfig',
    {}
  );
}

export interface ManualOAuthUrlCallableResult {
  configured: boolean;
  redirectUri: string;
  url?: string;
  missing?: string[];
}

export async function callGetManualOAuthUrl(): Promise<ManualOAuthUrlCallableResult> {
  return invokeCallable<Record<string, never>, ManualOAuthUrlCallableResult>(
    'getManualOAuthUrl',
    {}
  );
}


