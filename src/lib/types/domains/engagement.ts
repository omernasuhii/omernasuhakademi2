// FILE: src/lib/types/domains/engagement.ts
import type {
  ContextType,
  ConversationType,
  EventRsvpStatus,
  ProviderRole,
  RoleId,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  ISODateString,
  SoftDeletableFlagOnly,
  TimeHHMM,
} from '../primitives';

export interface PricingVariation {
  id: string;
  label: string;
  sessionCount?: number;
  durationMinutes?: number;
  price: number;
}

export type AppointmentDeliveryMode = 'online' | 'in_person' | 'hybrid';

export interface ServiceDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  contextType: ContextType;
  ownerProviderId: string | null;
  title: string;
  description: string | null;
  serviceType: string;
  providerRole: ProviderRole | string;
  subjectId: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  basePrice: number;
  pricingVariations: PricingVariation[];
  isOnlineAvailable: boolean;
  deliveryMode?: AppointmentDeliveryMode;
  requiresApproval?: boolean;
  roomId?: string | null;
  roomName?: string | null;
  assignedProviderIds: string[];
  maxParticipants: number;
  cancellationPolicy: string | null;
  isActive: boolean;
}

export interface TimeRange {
  start: TimeHHMM;
  end: TimeHHMM;
}

export interface WeeklyHoursMap {
  monday?: TimeRange[];
  tuesday?: TimeRange[];
  wednesday?: TimeRange[];
  thursday?: TimeRange[];
  friday?: TimeRange[];
  saturday?: TimeRange[];
  sunday?: TimeRange[];
  [dayKey: string]: TimeRange[] | undefined;
}

export interface ProviderScheduleDoc {
  id: string;
  orgId: string | null;
  contextType: ContextType;
  providerId: string;
  providerRole: ProviderRole | string;
  weeklyHours: WeeklyHoursMap;
  blockedDates: ISODateString[];
  changeWindowHours?: number;
  updatedAt: FirestoreTimestamp;
}

export interface AppointmentDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  contextType: ContextType;
  linkId: string | null;
  serviceId: string;
  serviceTitle?: string | null;
  studentId: string;
  providerId: string;
  providerName?: string | null;
  providerRole: ProviderRole | string;
  subjectName?: string | null;
  requesterId: string;
  bookedByRole?: 'student' | 'parent' | 'coach' | 'private_tutor' | 'admin' | string;
  isParentMeeting?: boolean;
  appointmentDate: ISODateString;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  startsAt?: FirestoreTimestamp | null;
  endsAt?: FirestoreTimestamp | null;
  durationMinutes?: number;
  bufferMinutes?: number;
  isOnline: boolean;
  deliveryMode?: 'online' | 'in_person';
  meetingUrl: string | null;
  roomId: string | null;
  roomName?: string | null;
  participantCount?: number;
  sessionNotes: string | null;
  studentNote?: string | null;
  status: string;
  paymentStatus: string;
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  completedAt?: FirestoreTimestamp | null;
}

export interface ConversationParticipantMeta {
  uid: string;
  fullName: string;
  roleId?: RoleId | string;
  avatarUrl?: string | null;
}

export interface ConversationDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  conversationType: ConversationType;
  participantIds: string[];
  participantMeta: Record<string, ConversationParticipantMeta>;
  unreadCounts: Record<string, number>;
  contactMaskingEnabled: boolean;
  lastMessageText: string | null;
  lastMessageAt: FirestoreTimestamp | null;
}

export interface ConversationMessageDoc {
  id: string;
  conversationId: string;
  senderId: string;
  messageText: string | null;
  attachmentUrl: string | null;
  attachmentType: string | null;
  readBy: string[];
  createdAt: FirestoreTimestamp;
}

export interface AcademyEventDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  organizerId: string;
  city: string | null;
  title: string;
  description: string | null;
  category: string;
  targetAudience: string[];
  isOnline: boolean;
  locationText: string | null;
  meetingUrl: string | null;
  bannerUrl: string | null;
  startsAt: FirestoreTimestamp;
  endsAt: FirestoreTimestamp;
  capacity: number | null;
  registeredCount: number;
  ticketPrice: number;
  status: string;
}

export interface EventRegistrationDoc {
  id: string;
  eventId: string;
  userId: string;
  orgId: string | null;
  rsvpStatus: EventRsvpStatus;
  ticketCode: string | null;
  checkedInAt: FirestoreTimestamp | null;
  paidAmount: number;
  paymentStatus?: 'free' | 'pay_at_venue' | 'paid' | string;
  registeredAt: FirestoreTimestamp;
}

export interface AcademicCalendarDoc {
  id: string;
  orgId: string | null;
  title: string;
  description: string | null;
  category: string;
  targetAudience: string[];
  startDate: ISODateString;
  endDate: ISODateString;
  createdAt: FirestoreTimestamp;
}

export interface AnnouncementDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  authorId: string;
  title: string;
  summary: string | null;
  content: string;
  category: string | null;
  priority: string;
  targetAudience: string[];
  isPinned: boolean;
  bannerUrl: string | null;
  actionUrl: string | null;
  status: string;
  viewsCount: number;
}

export interface CommunityPostDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  authorId: string;
  postType: string;
  title: string | null;
  body: string;
  mediaUrls: string[];
  tags: string[];
  likesCount: number;
  commentsCount: number;
  moderationStatus: string;
}

export interface CommunityPostCommentDoc extends SoftDeletableFlagOnly {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  likesCount: number;
  createdAt: FirestoreTimestamp;
}
