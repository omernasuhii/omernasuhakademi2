// FILE: src/pages/admin/assessments/assessment-sample-presets.ts
import type { CreateAssessmentTemplateInput } from '@/lib/services';
import { DEFAULT_LIKERT_5_OPTIONS } from '@/lib/utils/assessment-scoring';

export function buildVarkSampleDraft(): CreateAssessmentTemplateInput {
  return {
    code: 'vark_learning_style_v1',
    title: 'VARK Öğrenme Stili Envanteri',
    description:
      'Öğrencinin Görsel, İşitsel ve Kinestetik öğrenme baskınlığını ölçen 6 soruluk standart envanter.',
    category: 'learning_style',
    scoringMode: 'dominant_dimension',
    isActive: false,
    questions: [
      {
        id: 'q_vark_1',
        order: 1,
        text: 'Yeni bir konuyu öğrenirken renkli şemalar, zihin haritaları ve grafikler çizmek dikkatimi toplar.',
        questionType: 'likert_5',
        dimensionKey: 'gorsel',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
      {
        id: 'q_vark_2',
        order: 2,
        text: 'Öğrendiğim bir konuyu kendi kendime sesli tekrar ettiğimde çok daha kalıcı oluyor.',
        questionType: 'likert_5',
        dimensionKey: 'isitsel',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
      {
        id: 'q_vark_3',
        order: 3,
        text: 'Teorik açıklamalar yerine doğrudan örnek problem çözerek ve deneyerek öğrenmeyi tercih ederim.',
        questionType: 'likert_5',
        dimensionKey: 'kinestetik',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
      {
        id: 'q_vark_4',
        order: 4,
        text: 'Ders çalışırken metinlerin önemli yerlerini farklı renklerde fosforlu kalemlerle işaretlerim.',
        questionType: 'likert_5',
        dimensionKey: 'gorsel',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
      {
        id: 'q_vark_5',
        order: 5,
        text: 'Video ders dinlemek veya grup tartışmalarına katılmak sadece kitap okumaktan daha verimlidir.',
        questionType: 'likert_5',
        dimensionKey: 'isitsel',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
      {
        id: 'q_vark_6',
        order: 6,
        text: 'Uzun süre masada hareketsiz kalmak yerine yürüyerek veya materyale dokunarak tekrar yaparım.',
        questionType: 'likert_5',
        dimensionKey: 'kinestetik',
        options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
      },
    ],
    resultRules: [
      {
        id: 'rule_vark_gorsel',
        dimensionKey: 'gorsel',
        minScore: 2,
        maxScore: 10,
        label: 'Görsel Öğrenen (Visual)',
        interpretation:
          'Bilgiyi şemalar, kavram haritaları, görsel kodlama ve renkli notlar üzerinden çok daha hızlı işlersin.',
        recommendedAction:
          'Her ünite sonunda tek sayfalık zihin haritası çıkar ve formülleri renkli kartlara yaz.',
      },
      {
        id: 'rule_vark_isitsel',
        dimensionKey: 'isitsel',
        minScore: 2,
        maxScore: 10,
        label: 'İşitsel Öğrenen (Auditory)',
        interpretation:
          'Sesli anlatımlar, tartışmalar ve kendi kendine sesli özetleme yöntemleri hafızanı güçlendirir.',
        recommendedAction:
          'Konu çalışırken 10 dakikalık sesli özetler anlat ve video ders hızını not alarak takip et.',
      },
      {
        id: 'rule_vark_kinestetik',
        dimensionKey: 'kinestetik',
        minScore: 2,
        maxScore: 10,
        label: 'Kinestetik / Uygulamalı Öğrenen',
        interpretation:
          'Uygulama, soru pratiği ve aktif katılım olmadan yalnızca okumak dikkatini dağıtabilir.',
        recommendedAction:
          'Kısa 25 dakikalık Pomodoro bloklarıyla çalış ve her konu okumasının ardından hemen 15 soru çöz.',
      },
    ],
    aiPromptTemplate: [
      'Öğrenci {{studentName}} için "{{templateTitle}}" envanterini yorumla.',
      'Baskın Öğrenme Boyutu: {{dominantDimension}} ({{resultLabel}}).',
      'Boyut Skorları: {{dimensionScoresJson}}',
      'Öğrenci Yanıtları:\n{{answersSummary}}',
      'Kısa, motive edici ve haftalık çalışma programına doğrudan uygulanabilir 3 somut tavsiye üret.',
    ].join('\n\n'),
  };
}
