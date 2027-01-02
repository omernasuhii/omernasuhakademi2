// FILE: src/lib/utils/book-question-consensus.ts
import type { ResourceType } from '@/lib/types/constants';

export const BOOK_QUESTION_CONSENSUS_THRESHOLD = 3;
export const MIN_TOPIC_QUESTION_COUNT = 1;
export const MAX_TOPIC_QUESTION_COUNT = 5000;

export type TopicQuestionVerificationStatus =
  | 'empty'
  | 'pending'
  | 'consensus_verified'
  | 'admin_verified';

export type TopicQuestionVotesByUid = Record<string, number>;
export type TopicQuestionProposalsMap = Record<string, TopicQuestionVotesByUid>;

export interface TopicQuestionConsensusMetaEntry {
  status: 'pending' | 'consensus_verified' | 'admin_verified';
  confirmedCount: number;
  agreementCount: number;
  updatedByUid?: string | null;
  updatedAtMs?: number;
}

export type TopicQuestionMetaMap = Record<string, TopicQuestionConsensusMetaEntry>;

export interface TopicVoteBreakdownItem {
  count: number;
  voterCount: number;
}

export interface TopicProposalSummary {
  totalVoters: number;
  topCount: number | null;
  topVoterCount: number;
  reachedConsensus: boolean;
  breakdown: TopicVoteBreakdownItem[];
}

export interface ResolvedBookTopicQuestionState {
  topicId: string;
  totalQuestions: number;
  solvedQuestions: number;
  remainingQuestions: number;
  status: TopicQuestionVerificationStatus;
  agreementCount: number;
  userVote: number | null;
  breakdown: TopicVoteBreakdownItem[];
}

export interface QuickQuestionTargetOption {
  id: string;
  label: string;
  count: number;
}

export const BOOK_RESOURCE_TYPE_LABELS: Readonly<Record<string, string>> = {
  question_bank: 'Soru Bankası',
  topic_book: 'Konu Anlatımı',
  mock_exam: 'Deneme',
  past_exam: 'Çıkmış Sorular',
  ebook_pdf: 'Tekrar / PDF Kaynak',
};

export const SELECTABLE_BOOK_RESOURCE_TYPES: ReadonlyArray<{
  value: ResourceType;
  label: string;
}> = [
  { value: 'question_bank', label: 'Soru Bankası' },
  { value: 'topic_book', label: 'Konu Anlatımı' },
  { value: 'mock_exam', label: 'Deneme' },
  { value: 'ebook_pdf', label: 'Tekrar / PDF Kaynak' },
  { value: 'past_exam', label: 'Çıkmış Sorular' },
];

/** Ham barkod / ISBN metnini yalnızca rakam ve X karakterine indirger. */
export function normalizeBookBarcode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^0-9Xx]/g, '').trim().toUpperCase();
}

/** 10 haneli ISBN-10 veya 13 haneli EAN-13 / ISBN-13 formatını doğrular. */
export function isValidBookBarcode(raw: string | null | undefined): boolean {
  const clean = normalizeBookBarcode(raw);
  return /^\d{9}[\dX]$/.test(clean) || /^\d{13}$/.test(clean);
}

/** Aynı barkoda sahip kitabın tüm platformda tekil ortak dokümanda birleşmesi için deterministik ID üretir. */
export function buildCanonicalBarcodeResourceId(rawBarcode: string): string {
  const clean = normalizeBookBarcode(rawBarcode);
  return `book_isbn_${clean.toLowerCase()}`;
}

/** Pozitif soru sayısı girdisini [1, 5000] aralığına sabitler; geçersizse null döner. */
export function sanitizeTopicQuestionCount(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded < MIN_TOPIC_QUESTION_COUNT || rounded > MAX_TOPIC_QUESTION_COUNT) return null;
  return rounded;
}

/** Bir konudaki kullanıcı oylarını (uid -> sayı) frekans sıralı özete dönüştürür. */
export function summarizeTopicProposals(
  votesByUid: TopicQuestionVotesByUid | null | undefined
): TopicProposalSummary {
  if (!votesByUid || typeof votesByUid !== 'object') {
    return {
      totalVoters: 0,
      topCount: null,
      topVoterCount: 0,
      reachedConsensus: false,
      breakdown: [],
    };
  }

  const freq = new Map<number, number>();
  let totalVoters = 0;

  for (const [uid, rawVal] of Object.entries(votesByUid)) {
    if (!uid.trim()) continue;
    const count = sanitizeTopicQuestionCount(rawVal);
    if (count === null) continue;
    totalVoters += 1;
    freq.set(count, (freq.get(count) ?? 0) + 1);
  }

  const breakdown: TopicVoteBreakdownItem[] = Array.from(freq.entries())
    .map(([count, voterCount]) => ({ count, voterCount }))
    .sort((a, b) => b.voterCount - a.voterCount || a.count - b.count);

  const top = breakdown[0] ?? null;
  return {
    totalVoters,
    topCount: top?.count ?? null,
    topVoterCount: top?.voterCount ?? 0,
    reachedConsensus: Boolean(top && top.voterCount >= BOOK_QUESTION_CONSENSUS_THRESHOLD),
    breakdown,
  };
}

/**
 * Tek bir kullanıcının konu soru sayısı oyunu işler; 3 farklı kullanıcı aynı sayıda buluştuğunda
 * konuyu otomatik olarak `consensus_verified` durumuna yükseltir.
 */
export function computeNextTopicConsensusState(params: {
  currentCounts: Record<string, number> | null | undefined;
  currentCoveredTopicIds: readonly string[] | null | undefined;
  currentProposals: TopicQuestionProposalsMap | null | undefined;
  currentMeta: TopicQuestionMetaMap | null | undefined;
  topicId: string;
  voterUid: string;
  proposedCount: number;
  nowMs?: number;
}): {
  lockedByAdmin: boolean;
  reachedConsensus: boolean;
  appliedCount: number;
  agreementCount: number;
  nextCounts: Record<string, number>;
  nextCoveredTopicIds: string[];
  nextProposals: TopicQuestionProposalsMap;
  nextMeta: TopicQuestionMetaMap;
} {
  const cleanTopicId = params.topicId.trim();
  const cleanUid = params.voterUid.trim();
  const sanitized = sanitizeTopicQuestionCount(params.proposedCount);
  const nowMs = params.nowMs ?? Date.now();

  const existingCounts: Record<string, number> = { ...(params.currentCounts ?? {}) };
  const existingCovered = Array.from(
    new Set((params.currentCoveredTopicIds ?? []).map((id) => id.trim()).filter(Boolean))
  );
  const existingProposals: TopicQuestionProposalsMap = {};
  for (const [tid, map] of Object.entries(params.currentProposals ?? {})) {
    if (map && typeof map === 'object') {
      existingProposals[tid] = { ...map };
    }
  }
  const existingMeta: TopicQuestionMetaMap = { ...(params.currentMeta ?? {}) };

  const currentTopicMeta = existingMeta[cleanTopicId];
  if (currentTopicMeta?.status === 'admin_verified') {
    const lockedVal = existingCounts[cleanTopicId] ?? currentTopicMeta.confirmedCount ?? 0;
    return {
      lockedByAdmin: true,
      reachedConsensus: true,
      appliedCount: lockedVal,
      agreementCount: currentTopicMeta.agreementCount ?? BOOK_QUESTION_CONSENSUS_THRESHOLD,
      nextCounts: existingCounts,
      nextCoveredTopicIds: existingCovered,
      nextProposals: existingProposals,
      nextMeta: existingMeta,
    };
  }

  if (!cleanTopicId || !cleanUid || sanitized === null) {
    return {
      lockedByAdmin: false,
      reachedConsensus: false,
      appliedCount: existingCounts[cleanTopicId] ?? 0,
      agreementCount: currentTopicMeta?.agreementCount ?? 0,
      nextCounts: existingCounts,
      nextCoveredTopicIds: existingCovered,
      nextProposals: existingProposals,
      nextMeta: existingMeta,
    };
  }

  const nextTopicVotes: TopicQuestionVotesByUid = {
    ...(existingProposals[cleanTopicId] ?? {}),
    [cleanUid]: sanitized,
  };
  existingProposals[cleanTopicId] = nextTopicVotes;

  const summary = summarizeTopicProposals(nextTopicVotes);
  const appliedCount = summary.topCount ?? sanitized;
  const reachedConsensus = summary.reachedConsensus;

  existingCounts[cleanTopicId] = appliedCount;
  if (!existingCovered.includes(cleanTopicId)) {
    existingCovered.push(cleanTopicId);
  }

  existingMeta[cleanTopicId] = {
    status: reachedConsensus ? 'consensus_verified' : 'pending',
    confirmedCount: appliedCount,
    agreementCount: summary.topVoterCount,
    updatedByUid: cleanUid,
    updatedAtMs: nowMs,
  };

  return {
    lockedByAdmin: false,
    reachedConsensus,
    appliedCount,
    agreementCount: summary.topVoterCount,
    nextCounts: existingCounts,
    nextCoveredTopicIds: existingCovered,
    nextProposals: existingProposals,
    nextMeta: existingMeta,
  };
}

/** Kitap + konu bazlı toplam, çözülen, kalan soru ve topluluk doğrulama durumunu çözümler. */
export function resolveBookTopicQuestionState(params: {
  topicId: string;
  topicQuestionCounts?: Record<string, number> | null;
  topicQuestionProposals?: TopicQuestionProposalsMap | null;
  topicQuestionMeta?: TopicQuestionMetaMap | null;
  solvedCountsByTopic?: Record<string, number> | null;
  bookVerificationStatus?: string | null;
  actorUid?: string | null;
}): ResolvedBookTopicQuestionState {
  const tid = params.topicId.trim();
  const rawTotal = params.topicQuestionCounts?.[tid];
  const totalQuestions =
    typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal > 0
      ? Math.round(rawTotal)
      : 0;

  const rawSolved = params.solvedCountsByTopic?.[tid];
  const solvedQuestions =
    typeof rawSolved === 'number' && Number.isFinite(rawSolved) && rawSolved > 0
      ? Math.round(rawSolved)
      : 0;

  const remainingQuestions = Math.max(0, totalQuestions - solvedQuestions);
  const topicVotes = params.topicQuestionProposals?.[tid] ?? null;
  const summary = summarizeTopicProposals(topicVotes);
  const meta = params.topicQuestionMeta?.[tid] ?? null;

  let status: TopicQuestionVerificationStatus = 'empty';
  let agreementCount = 0;

  if (meta?.status === 'admin_verified') {
    status = 'admin_verified';
    agreementCount = Math.max(BOOK_QUESTION_CONSENSUS_THRESHOLD, meta.agreementCount || 0);
  } else if (meta?.status === 'consensus_verified' || summary.reachedConsensus) {
    status = 'consensus_verified';
    agreementCount = Math.max(
      BOOK_QUESTION_CONSENSUS_THRESHOLD,
      summary.topVoterCount,
      meta?.agreementCount ?? 0
    );
  } else if (totalQuestions > 0) {
    if (summary.totalVoters > 0 || meta?.status === 'pending') {
      status = 'pending';
      agreementCount = Math.max(1, summary.topVoterCount, meta?.agreementCount ?? 1);
    } else if (params.bookVerificationStatus === 'verified') {
      status = 'admin_verified';
      agreementCount = BOOK_QUESTION_CONSENSUS_THRESHOLD;
    } else {
      status = 'pending';
      agreementCount = 1;
    }
  }

  const userVote =
    params.actorUid && topicVotes && typeof topicVotes[params.actorUid] === 'number'
      ? Math.round(topicVotes[params.actorUid])
      : null;

  return {
    topicId: tid,
    totalQuestions,
    solvedQuestions,
    remainingQuestions,
    status,
    agreementCount,
    userVote,
    breakdown: summary.breakdown,
  };
}

/** Kalan soru sayısına göre tekrar etmeyen hızlı hedef soru seçenekleri üretir. */
export function buildQuickQuestionTargets(
  remainingQuestions: number,
  totalQuestions: number
): QuickQuestionTargetOption[] {
  const base = remainingQuestions > 0 ? remainingQuestions : totalQuestions;
  if (base <= 0) {
    return [
      { id: 'q20', label: '20 soru', count: 20 },
      { id: 'q30', label: '30 soru', count: 30 },
      { id: 'q50', label: '50 soru', count: 50 },
    ];
  }

  const options: QuickQuestionTargetOption[] = [];
  const used = new Set<number>();
  const pushOpt = (id: string, label: string, count: number) => {
    const clean = Math.max(1, Math.round(count));
    if (used.has(clean)) return;
    used.add(clean);
    options.push({ id, label, count: clean });
  };

  if (remainingQuestions > 0) {
    pushOpt('all', `Kalanın Tamamı (${remainingQuestions})`, remainingQuestions);
    if (remainingQuestions >= 10) {
      const half = Math.max(5, Math.ceil(remainingQuestions / 2));
      pushOpt('half', `Yarısı (${half})`, half);
    }
  }
  for (const preset of [20, 30, 50]) {
    if (remainingQuestions <= 0 || preset < remainingQuestions) {
      pushOpt(`p_${preset}`, `${preset} soru`, preset);
    }
  }
  return options.slice(0, 4);
}

/** Çalışma türüne göre varsayılan kaynak türü eşleşmesini döndürür. */
export function mapTaskTypeToPreferredResourceType(
  taskTypeId: string | null | undefined,
  blockType: string | null | undefined
): ResourceType | 'all' {
  const key = (taskTypeId || blockType || '').toLowerCase();
  if (key === 'question_practice' || key.includes('soru') || key.includes('question')) {
    return 'question_bank';
  }
  if (key === 'study' || key.includes('konu')) {
    return 'topic_book';
  }
  if (key === 'mock_exam' || key.includes('deneme')) {
    return 'mock_exam';
  }
  if (key === 'revision' || key.includes('tekrar')) {
    return 'all';
  }
  return 'all';
}

/** Kitapta en az bir konu için onay bekleyen topluluk soru sayısı önerisi olup olmadığını döndürür. */
export function countPendingTopicProposals(
  proposals?: TopicQuestionProposalsMap | null,
  meta?: TopicQuestionMetaMap | null
): number {
  if (!proposals) return 0;
  let pendingTopics = 0;
  for (const [topicId, votes] of Object.entries(proposals)) {
    const m = meta?.[topicId];
    if (m?.status === 'admin_verified') continue;
    const summary = summarizeTopicProposals(votes);
    if (summary.totalVoters > 0 && !summary.reachedConsensus) {
      pendingTopics += 1;
    }
  }
  return pendingTopics;
}
