// FILE: src/lib/types/domains/commerce.ts
import type {
  LedgerPaymentMethod,
  LedgerStatus,
  OrderDeliveryMethod,
  PayeeType,
  StoreProductCategory,
  SubscriberType,
  SubscriptionBillingType,
  SubscriptionPlanCode,
  WalletBalanceBucket,
  WalletOwnerType,
  WalletReferenceType,
  WalletTransactionType,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  ISODateString,
  SoftDeletableFlagOnly,
  TTLExpirable,
} from '../primitives';

export interface StoreProductDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  sellerOrgId: string;
  sellerCity: string;
  sellerDistrict: string | null;
  shipsNationwide: boolean;
  resourceId: string | null;
  title: string;
  description: string | null;
  category: StoreProductCategory;
  sku: string | null;
  price: number;
  compareAtPrice: number | null;
  stockQuantity: number;
  criticalStockThreshold: number;
  imageUrls: string[];
  isCampaignFeatured: boolean;
  isActive: boolean;
}

export interface OrderItem {
  productId: string;
  resourceId?: string | null;
  title: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ShippingAddress {
  recipientName: string;
  phone: string;
  city: string;
  district: string;
  addressLine: string;
  postalCode?: string | null;
  notes?: string | null;
}

export interface StoreOrderDoc extends AuditableTimestamps {
  id: string;
  orderNumber: string;
  buyerUserId: string;
  beneficiaryStudentId: string | null;
  autoSyncToStudentBooks: boolean;
  sellerOrgId: string;
  items: OrderItem[];
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  commissionAmount: number;
  couponCode: string | null;
  deliveryMethod: OrderDeliveryMethod;
  shippingAddress: ShippingAddress | null;
  cargoCompany: string | null;
  cargoTrackingCode: string | null;
  paymentProvider: string | null;
  paymentStatus: string;
  orderStatus: string;
}

export interface OrderReturnDoc extends AuditableTimestamps {
  id: string;
  orderId: string;
  buyerUserId: string;
  sellerOrgId: string;
  returnType: string;
  items: OrderItem[];
  reason: string;
  refundAmount: number;
  status: string;
}

export interface SubscriptionDoc extends AuditableTimestamps {
  id: string;
  subscriberType: SubscriberType;
  billingType: SubscriptionBillingType;
  userId: string | null;
  orgId: string | null;
  planCode: SubscriptionPlanCode | string;
  status: string;
  activeStudentQuota: number;
  productQuota: number;
  seatQuota: number;
  aiQuestionQuota: number;
  aiQuestionUsed: number;
  autoRenew: boolean;
  startsAt: FirestoreTimestamp;
  endsAt: FirestoreTimestamp;
}

export interface WalletDoc {
  id: string;
  ownerType: WalletOwnerType;
  ownerUserId: string | null;
  ownerOrgId: string | null;
  cashBalance: number;
  bonusBalance: number;
  currency: string;
  updatedAt: FirestoreTimestamp;
}

export interface WalletTransactionDoc {
  id: string;
  walletId: string;
  studentId?: string | null;
  coachId?: string | null;
  type?: 'DEPOSIT' | 'WITHDRAWAL' | string | null;
  transactionType: WalletTransactionType | string;
  balanceBucket: WalletBalanceBucket;
  amount: number;
  coachDeductionAmount?: number | null;
  balanceAfter: number;
  coachBalanceAfter?: number | null;
  packageId?: string | null;
  packageName?: string | null;
  couponCode?: string | null;
  referenceType: WalletReferenceType | string | null;
  referenceId: string | null;
  description: string | null;
  createdAt: FirestoreTimestamp;
}

export interface PayoutAccrualDoc {
  id: string;
  payeeType: PayeeType;
  payeeUserId: string | null;
  payeeOrgId: string | null;
  sourceType: string;
  sourceId: string;
  grossAmount: number;
  platformCommission: number;
  netPayableAmount: number;
  payoutStatus: string;
  paidAt: FirestoreTimestamp | null;
  createdAt: FirestoreTimestamp;
}

export interface ProviderClientLedgerDoc
  extends AuditableTimestamps,
    SoftDeletableFlagOnly {
  id: string;
  providerId: string;
  studentId: string;
  linkId: string;
  orgId: string | null;
  title: string;
  billingCycleDays: number;
  agreedAmount: number;
  paidAmount: number;
  currency: string;
  dueDate: ISODateString;
  paidAt: FirestoreTimestamp | null;
  paymentMethod: LedgerPaymentMethod | null;
  status: LedgerStatus;
  reminderSentAt: FirestoreTimestamp | null;
  notes: string | null;
}

export interface CouponDoc {
  id: string;
  orgId: string | null;
  code: string;
  name: string;
  discountType: string;
  discountValue: number;
  applicableTo: string;
  maxUsage: number | null;
  currentUsage: number;
  startsAt: FirestoreTimestamp | null;
  endsAt: FirestoreTimestamp | null;
  isActive: boolean;
  createdAt: FirestoreTimestamp;
}

export interface ReferralDoc {
  id: string;
  referrerUserId: string;
  refereeUserId: string;
  referralCode: string;
  rewardType: string;
  rewardAmount: number;
  status: string;
  createdAt: FirestoreTimestamp;
}

export interface AbandonedCartDoc extends TTLExpirable {
  id: string;
  orgId: string | null;
  userId: string;
  contactEmail: string | null;
  contactPhone: string | null;
  items: OrderItem[];
  subtotalAmount: number;
  currency: string;
  recoveryCouponId: string | null;
  reminderCount: number;
  lastReminderSentAt: FirestoreTimestamp | null;
  reminderChannelsUsed: string[];
  status: string;
  recoveredOrderId: string | null;
  abandonedAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}
