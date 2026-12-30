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

export {
  generatePeriodicReportPdf,
  getSharedPeriodicReport,
} from './reports/periodic-report.functions.js';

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
  disconnectStudentCoachingOrOrg,
  disconnectIndependentCoach,
} from './auth/student-registration.functions.js';
export {
  registerEducatorApplication,
  reviewCoachApprovalAdmin,
  updateCoachCustomCode,
} from './auth/coach-registration.functions.js';
export {
  updateStaffRolePermissions,
  updateGlobalModuleFlags,
} from './auth/staff-permissions.js';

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
export { generateAiTextProxy } from './ai/general-ai-proxy.functions.js';

export {
  enrollOrgStudent,
  manageOrgStaffMembership,
  assignOrgCoachToStudent,
  removeOrgMemberSafe,
  generateOrUpdateOrgExternalCoachingCode,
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
  saveUserFcmToken,
  deactivateUserFcmToken,
  getPushChannelStatus,
  markNotificationsRead,
} from './comms/push-notifications.functions.js';

export {
  scheduleDelayedNotification,
  cancelScheduledNotification,
  processDelayedNotificationsCron,
} from './comms/notification-engine.cron.js';

export {
  listAuthorizedChatContacts,
  getOrCreateDirectConversation,
  sendDirectChatMessage,
  markConversationRead,
} from './comms/chat-widget.functions.js';

export {
  systemHealthPing,
  getSystemGoLiveReadiness,
  getServerSecretsStatus,
} from './system/health-check.functions.js';

export {
  getGoogleMapsConfig,
  getManualOAuthUrl,
  handleManualOAuthCallback,
} from './system/integrations-config.functions.js';

export {
  logSystemError,
  listSystemErrorLogs,
  updateSystemErrorLogStatus,
} from './system/error-logs.functions.js';

export { markOnboardingTourCompleted } from './system/onboarding-tour.functions.js';

export {
  adminDepositCoachSystemBalance,
  adminUpdateCoachPricingOverrides,
  coachDepositStudentWallet,
  coachUpsertPackageOrDiscount,
} from './billing/dual-wallet.functions.js';

export {
  startStudentFreeTrial,
  purchaseOrUpgradeStudentSubscription,
  checkAndRenewStudentSubscription,
  toggleStudentAutoRenew,
} from './billing/subscriptions-lifecycle.functions.js';

export {
  executeSubscriptionReminders,
  runSubscriptionRemindersNow,
} from './billing/subscription-reminders.cron.js';

export { syncStudentOverviewState } from './student/student-overview-sync.functions.js';

export {
  syncStudentPastAppointments,
  getDynamicProviderSlotsForStudent,
  bookStudentAppointment,
  rescheduleStudentAppointment,
  cancelStudentAppointment,
} from './appointments/student-appointments.functions.js';

export {
  previewCatalogImportDryRun,
  commitCatalogImportBatch,
} from './catalog/catalog-import.functions.js';

export {
  saveWeeklyProgram,
  logProgramBlockExecution,
  carryOverWeeklyProgramBlocks,
  saveWeeklyProgramTemplate,
  applyWeeklyProgramTemplate,
} from './program/weekly-program.functions.js';

export {
  saveWeeklyProgramDraft,
  publishWeeklyProgram,
  copyWeekProgram,
} from './program/program-coach.functions.js';

export {
  updateStudentTaskProgress,
  logTaskStopwatchSession,
} from './program/program-student.functions.js';

export { nightlyStreakSyncCron } from './program/nightly-streak.cron.js';

export {
  fetchYoutubePlaylist,
  aiDistributeWeeklyTasks,
} from './program/youtube-distributor.functions.js';

export { aiDistributeTaskPool } from './program/program-ai-pool.functions.js';

export { onExamResultCreatedAutoCloseTask } from './program/exam-program-autoclose.trigger.js';

export {
  searchDepartments,
  getTercihAiRecommendation,
} from './guidance/tercih.functions.js';

export {
  issueCalendarFeedToken,
  calendarFeedIcs,
} from './appointments/calendar-ics.functions.js';

export { weeklyMondayPeriodicReportCron } from './reports/weekly-report.cron.js';

export { nightlyAnalyticsRollupAndRiskCron } from './analytics/rollups-and-risk.cron.js';
export { handleWhatsAppInboundWebhook } from './comms/whatsapp-inbound.functions.js';
