// FILE: functions/src/index.ts
export {
  getPublicProviderDisplayBatch,
  requestProviderLink,
  sendDiscoveryMessage,
  respondToProviderLink,
  renewCoachingPeriod,
  endProviderLink,
} from './coaching/link-lifecycle.functions.js';

export { topUpWalletSandbox } from './coaching/wallet-sandbox.function.js';

export { processExpiredCoachingCycles } from './coaching/cycle-scheduler.function.js';

export { generatePeriodicReportPdf } from './reports/periodic-report.functions.js';

export { completeUserOnboarding } from './auth/onboarding.functions.js';
export { syncStorageAuthClaims } from './auth/storage-claims.functions.js';
export {
  checkRegistrationAvailability,
  sendWhatsAppOtp,
  verifyWhatsAppOtp,
  deferPhoneVerification,
} from './auth/whatsapp-otp.functions.js';
export {
  registerStudentAccount,
  linkGoogleStudentPassword,
  completeStudentStep2Parent,
  completeStudentStep3Onboarding,
  resolveAndConnectByCode,
  disconnectIndependentCoach,
} from './auth/student-registration.functions.js';
export {
  registerEducatorApplication,
  reviewCoachApprovalAdmin,
  updateCoachCustomCode,
} from './auth/coach-registration.functions.js';

export {
  requestFamilyLink,
  respondToFamilyLink,
  acceptFamilyKvkkConsent,
  revokeFamilyLink,
} from './family/family-links.functions.js';

export {
  openParentCoachConversation,
  openTutorParentConversation,
} from './family/parent-coach-chat.functions.js';

export {
  processAiSyncQueueScheduled,
  runAiSyncQueueNow,
  retryAiSyncQueueItem,
  enqueueManualRagReindex,
  testGeminiPromptAdmin,
} from './ai/rag-pipeline.functions.js';

export {
  sendStudentAiMessage,
  solveQuestionPhotoAi,
} from './ai/student-assistant.functions.js';

export {
  generateExamAnalysisAiSummary,
  generateAssessmentAiInsight,
} from './ai/academic-insights.functions.js';

export { generateCoachCopilotResponse } from './ai/coach-copilot.functions.js';

export { getMyAiQuotaPools } from './ai/ai-quota.functions.js';

export {
  enrollOrgStudent,
  manageOrgStaffMembership,
  assignOrgCoachToStudent,
  removeOrgMemberSafe,
} from './institution/institution-ops.functions.js';

export {
  enrollInOnlineCourse,
  approveThirdPartyCourseEnrollment,
  updateCourseLessonProgress,
} from './courses/online-courses.functions.js';

export {
  createLibraryDeskReservation,
  cancelLibraryDeskReservation,
  updateLibraryReservationStatus,
  getLibrarySeatAvailability,
} from './library/library-reservations.functions.js';

export {
  recordTurnstilePass,
  bindAccessCardToUser,
  revokeAccessCard,
  manualBulkCheckoutOpenEntries,
} from './turnstile/turnstile.functions.js';

export {
  createStoreOrder,
  updateStoreOrderStatus,
  cancelStudentOrder,
  getPublisherBookAnalytics,
} from './commerce/store-orders.functions.js';

export {
  validateCouponCode,
  createPaymentCheckoutSession,
} from './payments/payment-checkout.functions.js';

export {
  handlePaymentGatewayWebhook,
  simulateMockPaymentWebhook,
} from './payments/payment-webhook.functions.js';

export { updatePayoutAccrualStatus } from './payments/payouts-admin.functions.js';

export {
  submitPublicLeadApplication,
  requestPublicCvUploadUrl,
  submitPublicCareerApplication,
  convertLeadToOrganization,
  updateCareerApplicationStatus,
} from './crm-hr/crm-hr.functions.js';

export {
  runDailyCoachingWalletExpiryReminders,
  runUpcomingAppointmentReminders,
  onPeriodicReportWrittenNotify,
  onTurnstileLogCreatedNotify,
  sendTestChannelNotification,
  runCommsAutomationNow,
  handleWhatsAppStatusWebhook,
} from './comms/automation-triggers.functions.js';

export {
  systemHealthPing,
  getSystemGoLiveReadiness,
} from './system/health-check.functions.js';
