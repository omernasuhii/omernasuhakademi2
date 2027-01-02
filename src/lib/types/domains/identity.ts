// FILE: src/lib/types/domains/identity.ts
import type {
  BillingModel,
  CoachSchedulingMode,
  ContextType,
  DeliveryMode,
  DevicePlatform,
  FamilyLinkStatus,
  FamilyRelationType,
  LinkAccessStatus,
  LinkRequestSource,
  MembershipStatus,
  OrgStatus,
  OrgType,
  PrepaidTierCode,
  ProviderRole,
  RbacScope,
  RoleId,
  UserApprovalStatus,
  UserStatus,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  ISODateString,
  SoftDeletable,
  SoftDeletableFlagOnly,
  TimeHHMM,
} from '../primitives';

export interface ActiveRoleContext {
  panelKey?: string;
  orgId?: string | null;
  roleId?: RoleId;
}

export interface StudentRoutines {
  wakeUpTime?: TimeHHMM;
  sleepTime?: TimeHHMM;
  schoolHoursPerDay?: number;
  dailyStudyTargetMinutes?: number;
  dailyQuestionTarget?: number;
  restDays?: string[];
}

export interface StudentProfile {
  gradeId?: string;
  trackId?: string;
  branchCode?: string;
  targetExamLevelIds?: string[];
  curriculumVersion?: string;
  ydtLanguage?: string | null;
  targetUniversity?: string;
  targetDepartment?: string;
  targetTyt?: number;
  targetAyt?: number;
  learningStyle?: string;
  routines?: StudentRoutines;
}

export type UserStudentProfile = StudentProfile;

export interface SecretStreakStatus {
  isActive: boolean;
  weeklyExamCount: number;
  weeklyAiQuestionCount: number;
  weekStartIso?: ISODateString;
}

export interface StreakInfo {
  count?: number;
  currentStreak?: number;
  longestStreak?: number;
  freezeRights?: number;
  freezeCount?: number;
  lastActivityDate?: ISODateString | null;
  lastStreakCalculatedDate?: ISODateString | null;
  frozenDates?: ISODateString[];
  secretStreak?: SecretStreakStatus;
}

export interface StudentUiPolicy {
  hideBillingAndPricing?: boolean;
  sourceOrgId?: string | null;
  hiddenRoutes?: string[];
}

export interface UserDoc extends AuditableTimestamps, SoftDeletable {
  uid: string;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  phoneVerificationDeferred?: boolean;
  onboardingCompleted?: boolean;
  onboardingStep?: number;
  approvalStatus?: UserApprovalStatus;
  uiPolicy?: StudentUiPolicy | null;
  username: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  city: string;
  district: string | null;
  locale: string;
  status: UserStatus;
  isDemo: boolean;
  demoExpiresAt: FirestoreTimestamp | null;
  defaultOrgId: string | null;
  activeRoleContext: ActiveRoleContext;
  activeCourseOrgId: string | null;
  activeCoachId: string | null;
  activeCoachOrgId: string | null;
  activeCoachLinkId: string | null;
  studentProfile: StudentProfile | null;
  xp: number;
  streakInfo: StreakInfo;
  completedTours: Record<string, boolean>;
  referralCode: string;
  referredByCode: string | null;
  walletBalance?: number;
  systemBalance?: number;
  subscriptionStatus?: 'none' | 'trial' | 'active' | 'expired' | string;
  subscriptionPlan?: string | null;
  subscriptionPackageId?: string | null;
  subscriptionStartDate?: FirestoreTimestamp | null;
  subscriptionEndDate?: FirestoreTimestamp | null;
  isTrial?: boolean;
  hasUsedTrial?: boolean;
  autoRenew?: boolean;
  askedAiQuestionsCount?: number;
  entitlementSnapshot?: Record<string, unknown> | null;
  specialDiscounts?: Record<string, number>;
  specialDeductionRate?: number | null;
  specialMinDeductionBronze?: number | null;
  specialMinDeductionSilver?: number | null;
  specialMinDeductionGold?: number | null;
  subscriptionHistory?: Array<Record<string, unknown>>;
  isOnline: boolean;
  lastSeenAt: FirestoreTimestamp | null;
}

export interface OrgBranding {
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
}

export interface OrgContact {
  phone?: string;
  email?: string;
  address?: string;
  taxOffice?: string;
  taxNumber?: string;
}

export type OrgEnabledModules = Record<string, boolean>;

export interface OrgLicense {
  planId?: string;
  maxStudents?: number;
  activeStudentCount?: number;
  maxProducts?: number;
  maxSeats?: number;
  maxStaff?: number;
  aiMonthlyQuota?: number;
  expiresAt?: ISODateString | null;
}

export interface OrgFinancialConfig {
  billingModel?: string;
  monthlyFee?: number;
  commissionRate?: number;
  payoutIban?: string;
  isVerified?: boolean;
}

export type MembershipScope = 'full_course' | 'coaching_only';

export interface OrgUiPolicy {
  blockExternalCoachingCodes?: boolean;
  isolateDiscovery?: boolean;
}

export interface OrganizationDoc extends AuditableTimestamps, SoftDeletable {
  id: string;
  slug: string;
  name: string;
  orgType: OrgType;
  status: OrgStatus;
  ownerUserId: string;
  parentOrgId: string | null;
  city: string;
  district: string | null;
  geoLat: number | null;
  geoLng: number | null;
  isDiscoverable: boolean;
  shipsNationwide: boolean;
  antiPoachingEnabled: boolean;
  externalCoachingCode?: string | null;
  externalCoachingDefaultCoachId?: string | null;
  allowExternalCoachingSales?: boolean;
  uiPolicy?: OrgUiPolicy | null;
  branding: OrgBranding;
  contact: OrgContact;
  enabledModules: OrgEnabledModules;
  license: OrgLicense;
  financialConfig: OrgFinancialConfig;
}

export interface RbacRoleDoc {
  id: RoleId;
  name: string;
  description: string | null;
  scope: RbacScope;
  hierarchyLevel: number;
  isSystemRole: boolean;
  isActive: boolean;
  allowedPanels: string[];
  allowedRoutes: string[];
  permissions: Record<string, boolean>;
  version: number;
  updatedAt: FirestoreTimestamp;
  updatedBy: string | null;
}

export interface PermissionOverrides {
  grant?: string[];
  revoke?: string[];
}

export interface UserSnapshot {
  uid?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  city?: string;
  gradeId?: string | null;
}

export interface OrgSnapshot {
  id?: string;
  name?: string;
  slug?: string;
  orgType?: OrgType;
  logoUrl?: string | null;
  city?: string;
}

export interface MembershipDoc extends SoftDeletable {
  id: string;
  orgId: string;
  orgType: OrgType;
  userId: string;
  roleId: RoleId;
  secondaryRoleIds: RoleId[];
  membershipScope?: MembershipScope;
  branchId: string | null;
  classId: string | null;
  permissionOverrides: PermissionOverrides;
  status: MembershipStatus;
  isDemo: boolean;
  expiresAt: FirestoreTimestamp | null;
  userSnapshot: UserSnapshot;
  orgSnapshot: OrgSnapshot;
  joinedAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

export interface ProviderProfileDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  coachCode?: string | null;
  schedulingMode?: CoachSchedulingMode;
  welcomeGiftGranted?: boolean;
  providerRoles: ProviderRole[];
  city: string;
  district: string | null;
  deliveryModes: DeliveryMode[];
  subjectIds: string[];
  levelIds: string[];
  headline: string | null;
  bio: string | null;
  experienceYears: number;
  displayHourlyRate: number | null;
  displayMonthlyCoachingFee: number | null;
  affiliatedOrgIds: string[];
  isVerified: boolean;
  isDiscoverable: boolean;
  acceptingNewStudents: boolean;
  maxStudentCapacity: number;
  activeStudentCount: number;
  avgRating: number;
  reviewCount: number;
}

export interface ProviderLinkPermissions {
  canViewAllExams?: boolean;
  canViewPsychometrics?: boolean;
  canAssignTasks?: boolean;
  canViewOtherTutorsTasks?: boolean;
  allowStudentSelfProgramTasks?: boolean;
}

export interface ProviderSnapshot {
  uid?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  avatarUrl?: string | null;
  headline?: string | null;
  city?: string;
  providerRole?: ProviderRole;
  orgId?: string | null;
  orgName?: string | null;
}

export interface StudentProviderLinkDoc extends AuditableTimestamps, SoftDeletable {
  id: string;
  studentId: string;
  providerId: string;
  providerRole: ProviderRole;
  contextType: ContextType;
  orgId: string | null;
  subjectIds: string[];
  requestSource: LinkRequestSource;
  requestMessage: string | null;
  billingModel: BillingModel;
  prepaidTierCode: PrepaidTierCode | null;
  accessStatus: LinkAccessStatus;
  currentPeriodStart: FirestoreTimestamp | null;
  currentPeriodEnd: FirestoreTimestamp | null;
  gracePeriodEnd: FirestoreTimestamp | null;
  lockedAt: FirestoreTimestamp | null;
  lockedFeatures: string[];
  lastPrepaidDeductionTxId: string | null;
  permissions: ProviderLinkPermissions;
  studentSnapshot: UserSnapshot;
  providerSnapshot: ProviderSnapshot;
  startedAt: FirestoreTimestamp | null;
  endedAt: FirestoreTimestamp | null;
}

export interface KvkkConsent {
  accepted?: boolean;
  acceptedAt?: ISODateString | null;
  policyVersion?: string;
}

export interface FamilyPermissions {
  canViewExams?: boolean;
  canViewPrograms?: boolean;
  canViewPsychologyReports?: boolean;
  canViewTurnstileLogs?: boolean;
  canManagePayments?: boolean;
}

export interface FamilyLinkDoc extends AuditableTimestamps, SoftDeletable {
  id: string;
  parentUserId: string;
  studentUserId: string;
  orgId: string | null;
  relationType: FamilyRelationType;
  status: FamilyLinkStatus;
  kvkkConsent: KvkkConsent;
  permissions: FamilyPermissions;
  studentSnapshot: UserSnapshot;
}

export interface UserDeviceDoc {
  id: string;
  userId: string;
  fcmToken: string;
  platform: DevicePlatform | null;
  deviceName: string | null;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}
