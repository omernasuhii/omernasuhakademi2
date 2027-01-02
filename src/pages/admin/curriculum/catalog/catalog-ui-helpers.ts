// FILE: src/pages/admin/curriculum/catalog/catalog-ui-helpers.ts
import type { BadgeTone, SelectOption } from '@/components/ui';
import { RESOURCE_TYPES, type ResourceType } from '@/lib/types/constants';

export const BOOK_RESOURCE_TYPES: readonly ResourceType[] = [
  RESOURCE_TYPES.QUESTION_BANK,
  RESOURCE_TYPES.TOPIC_BOOK,
  RESOURCE_TYPES.MOCK_EXAM,
  RESOURCE_TYPES.EBOOK_PDF,
  RESOURCE_TYPES.PAST_EXAM,
];

export const YOUTUBE_RESOURCE_TYPES: readonly ResourceType[] = [
  RESOURCE_TYPES.YOUTUBE_CHANNEL,
  RESOURCE_TYPES.YOUTUBE_PLAYLIST,
  RESOURCE_TYPES.VIDEO_PLAYLIST,
];

export function getResourceTypeOptions(
  t: (key: string) => string,
  includeAll = false,
  booksOnly = false
): SelectOption[] {
  const base: SelectOption[] = booksOnly
    ? [
        { value: RESOURCE_TYPES.QUESTION_BANK, label: t('adminCatalog.typeQuestionBank') },
        { value: RESOURCE_TYPES.TOPIC_BOOK, label: t('adminCatalog.typeTopicBook') },
        { value: RESOURCE_TYPES.MOCK_EXAM, label: t('adminCatalog.typeMockExam') },
        { value: RESOURCE_TYPES.EBOOK_PDF, label: t('adminCatalog.typeEbookPdf') },
        { value: RESOURCE_TYPES.PAST_EXAM, label: t('adminCatalog.typePastExam') },
      ]
    : [
        { value: RESOURCE_TYPES.QUESTION_BANK, label: t('adminCatalog.typeQuestionBank') },
        { value: RESOURCE_TYPES.TOPIC_BOOK, label: t('adminCatalog.typeTopicBook') },
        { value: RESOURCE_TYPES.MOCK_EXAM, label: t('adminCatalog.typeMockExam') },
        { value: RESOURCE_TYPES.VIDEO_PLAYLIST, label: t('adminCatalog.typeVideoPlaylist') },
        { value: RESOURCE_TYPES.YOUTUBE_CHANNEL, label: t('adminCatalog.typeYoutubeChannel') },
        { value: RESOURCE_TYPES.YOUTUBE_PLAYLIST, label: t('adminCatalog.typeYoutubePlaylist') },
        { value: RESOURCE_TYPES.EBOOK_PDF, label: t('adminCatalog.typeEbookPdf') },
        { value: RESOURCE_TYPES.PAST_EXAM, label: t('adminCatalog.typePastExam') },
      ];
  if (includeAll) {
    return [{ value: 'all', label: t('adminCatalog.filterAllTypes') }, ...base];
  }
  return base;
}

export function getResourceTypeLabel(
  resourceType: ResourceType | string,
  t: (key: string) => string
): string {
  switch (resourceType) {
    case RESOURCE_TYPES.QUESTION_BANK:
      return t('adminCatalog.typeQuestionBank');
    case RESOURCE_TYPES.TOPIC_BOOK:
      return t('adminCatalog.typeTopicBook');
    case RESOURCE_TYPES.MOCK_EXAM:
      return t('adminCatalog.typeMockExam');
    case RESOURCE_TYPES.VIDEO_PLAYLIST:
      return t('adminCatalog.typeVideoPlaylist');
    case RESOURCE_TYPES.YOUTUBE_CHANNEL:
      return t('adminCatalog.typeYoutubeChannel');
    case RESOURCE_TYPES.YOUTUBE_PLAYLIST:
      return t('adminCatalog.typeYoutubePlaylist');
    case RESOURCE_TYPES.EBOOK_PDF:
      return t('adminCatalog.typeEbookPdf');
    case RESOURCE_TYPES.PAST_EXAM:
      return t('adminCatalog.typePastExam');
    default:
      return resourceType;
  }
}

export function getResourceTypeTone(resourceType: ResourceType | string): BadgeTone {
  switch (resourceType) {
    case RESOURCE_TYPES.QUESTION_BANK:
      return 'accent';
    case RESOURCE_TYPES.TOPIC_BOOK:
      return 'info';
    case RESOURCE_TYPES.MOCK_EXAM:
      return 'warning';
    case RESOURCE_TYPES.VIDEO_PLAYLIST:
      return 'success';
    case RESOURCE_TYPES.YOUTUBE_CHANNEL:
      return 'danger';
    case RESOURCE_TYPES.YOUTUBE_PLAYLIST:
      return 'info';
    case RESOURCE_TYPES.EBOOK_PDF:
      return 'neutral';
    case RESOURCE_TYPES.PAST_EXAM:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getDifficultyOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: 'easy', label: t('adminCatalog.diffEasy') },
    { value: 'medium', label: t('adminCatalog.diffMedium') },
    { value: 'hard', label: t('adminCatalog.diffHard') },
    { value: 'mixed', label: t('adminCatalog.diffMixed') },
  ];
  if (includeAll) {
    return [
      { value: 'all', label: t('adminCatalog.filterAllDifficulties') },
      ...base,
    ];
  }
  return base;
}

export function getDifficultyLabel(
  difficulty: string | null | undefined,
  t: (key: string) => string
): string {
  switch (difficulty) {
    case 'easy':
      return t('adminCatalog.diffEasy');
    case 'medium':
      return t('adminCatalog.diffMedium');
    case 'hard':
      return t('adminCatalog.diffHard');
    case 'mixed':
      return t('adminCatalog.diffMixed');
    default:
      return '—';
  }
}

export function getVerificationStatusOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: 'verified', label: t('adminCatalog.statusVerified') },
    { value: 'pending', label: t('adminCatalog.statusPending') },
    { value: 'rejected', label: t('adminCatalog.statusRejected') },
  ];
  if (includeAll) {
    return [
      { value: 'all', label: t('adminCatalog.filterAllStatuses') },
      ...base,
    ];
  }
  return base;
}

export function getVerificationBadgeProps(
  status: string,
  t: (key: string) => string
): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'verified':
      return { label: t('adminCatalog.statusVerified'), tone: 'success' };
    case 'pending':
      return { label: t('adminCatalog.statusPending'), tone: 'warning' };
    case 'rejected':
      return { label: t('adminCatalog.statusRejected'), tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}
