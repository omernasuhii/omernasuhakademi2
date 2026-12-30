// FILE: src/lib/utils/guidance-engines.ts
import type {
  GuidanceScoreType,
  NormalizedGuidanceDepartment,
} from './legacy-youtube-tercih-normalizer';
import { slugifyTurkishKey } from './catalog-key-utils';

export const MAX_TERCIH_BASKET_ITEMS = 24 as const;

export type YksTrackMode = 'TYT' | 'SAY' | 'EA' | 'SOZ' | 'DIL';
export type TercihRiskBand = 'reach' | 'target' | 'safe' | 'unknown';

export interface CorrectWrongPair {
  correct: number;
  wrong: number;
}

export interface YksCalculatorInput {
  diplomaScore: number; // 50..100
  isBrokenObp: boolean; // Önceki yıl yerleştiyse katsayı 0.30, değilse 0.60
  tyt: {
    turkce: CorrectWrongPair; // max 40
    sosyal: CorrectWrongPair; // max 20
    matematik: CorrectWrongPair; // max 40
    fen: CorrectWrongPair; // max 20
  };
  ayt: {
    matematik: CorrectWrongPair; // max 40
    fizik: CorrectWrongPair; // max 14
    kimya: CorrectWrongPair; // max 13
    biyoloji: CorrectWrongPair; // max 13
    edebiyat: CorrectWrongPair; // max 24
    tarih1: CorrectWrongPair; // max 10
    cografya1: CorrectWrongPair; // max 6
    tarih2: CorrectWrongPair; // max 11
    cografya2: CorrectWrongPair; // max 11
    felsefe: CorrectWrongPair; // max 12
    din: CorrectWrongPair; // max 6
    ydt: CorrectWrongPair; // max 80
  };
}

export interface YksScoreEstimateRow {
  scoreType: YksTrackMode;
  rawScore: number;
  placementScore: number;
  estimatedRank: number;
  tytNet: number;
  aytNet: number;
}

export interface YksCalculatorResult {
  obpContribution: number;
  tytNet: number;
  rows: Record<YksTrackMode, YksScoreEstimateRow>;
}

export interface LgsCalculatorInput {
  turkce: CorrectWrongPair; // max 20 (katsayı 4)
  matematik: CorrectWrongPair; // max 20 (katsayı 4)
  fen: CorrectWrongPair; // max 20 (katsayı 4)
  inkilap: CorrectWrongPair; // max 10 (katsayı 1)
  din: CorrectWrongPair; // max 10 (katsayı 1)
  ingilizce: CorrectWrongPair; // max 10 (katsayı 1)
}

export interface LgsCalculatorResult {
  totalNet: number;
  score: number; // 100..500
  estimatedPercentile: number; // 0.1..99
  subjectNets: {
    turkce: number;
    matematik: number;
    fen: number;
    inkilap: number;
    din: number;
    ingilizce: number;
  };
}

export interface CareerGuideItem {
  id: string;
  title: string;
  scoreType: GuidanceScoreType;
  typicalRankRange: string;
  searchKeyword: string;
  shortDescription: string;
  workAreas: readonly string[];
  keySkills: readonly string[];
}

function clampPair(pair: CorrectWrongPair, maxQuestions: number): { c: number; w: number } {
  const c = Math.min(maxQuestions, Math.max(0, Number.isFinite(pair.correct) ? Math.trunc(pair.correct) : 0));
  const remaining = Math.max(0, maxQuestions - c);
  const w = Math.min(remaining, Math.max(0, Number.isFinite(pair.wrong) ? Math.trunc(pair.wrong) : 0));
  return { c, w };
}

/** 4 yanlış 1 doğru (YKS) veya 3 yanlış 1 doğru (LGS) kuralıyla net hesaplar. */
export function computeSubjectNet(pair: CorrectWrongPair, maxQuestions: number, wrongPenaltyDivisor: 3 | 4): number {
  const { c, w } = clampPair(pair, maxQuestions);
  const net = c - w / wrongPenaltyDivisor;
  return Math.round(net * 100) / 100;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampScore(n: number): number {
  return round2(Math.min(560, Math.max(100, n)));
}

/** Yerleştirme puanından puan türüne göre gerçekçi tahmini YKS sıralaması üretir. */
export function estimateYksRankFromPlacementScore(scoreType: YksTrackMode, placementScore: number): number {
  const clamped = Math.min(560, Math.max(130, placementScore));
  const anchors: Record<YksTrackMode, ReadonlyArray<readonly [number, number]>> = {
    TYT: [
      [550, 250], [520, 2_500], [480, 18_000], [440, 65_000],
      [400, 160_000], [360, 340_000], [320, 620_000], [280, 1_100_000], [200, 2_200_000], [130, 3_000_000],
    ],
    SAY: [
      [550, 300], [525, 2_200], [495, 11_000], [460, 32_000],
      [420, 75_000], [380, 145_000], [340, 260_000], [300, 440_000], [240, 820_000], [130, 1_500_000],
    ],
    EA: [
      [540, 200], [500, 2_000], [460, 12_000], [420, 42_000],
      [380, 115_000], [340, 250_000], [300, 490_000], [250, 900_000], [130, 1_600_000],
    ],
    SOZ: [
      [530, 150], [490, 1_800], [450, 9_500], [410, 34_000],
      [370, 95_000], [330, 210_000], [290, 420_000], [240, 780_000], [130, 1_400_000],
    ],
    DIL: [
      [540, 150], [500, 1_500], [460, 6_500], [420, 16_000],
      [380, 32_000], [340, 56_000], [300, 90_000], [240, 140_000], [130, 220_000],
    ],
  };

  const curve = anchors[scoreType];
  if (clamped >= curve[0][0]) return curve[0][1];
  for (let i = 0; i < curve.length - 1; i += 1) {
    const [hiScore, hiRank] = curve[i];
    const [loScore, loRank] = curve[i + 1];
    if (clamped <= hiScore && clamped >= loScore) {
      const ratio = (hiScore - clamped) / Math.max(1, hiScore - loScore);
      return Math.max(1, Math.round(hiRank + ratio * (loRank - hiRank)));
    }
  }
  return curve[curve.length - 1][1];
}

/**
 * ÖSYM katsayılarıyla TYT, SAY, EA, SÖZ ve DİL ham puan, yerleştirme puanı
 * (OBP / kırık OBP dahil) ve tahmini sıralama hesaplar.
 */
export function calculateYksScores(input: YksCalculatorInput): YksCalculatorResult {
  const safeDiploma = Math.min(100, Math.max(50, Number.isFinite(input.diplomaScore) ? input.diplomaScore : 80));
  const obpContribution = round2(safeDiploma * (input.isBrokenObp ? 0.3 : 0.6));

  const tytTr = computeSubjectNet(input.tyt.turkce, 40, 4);
  const tytSos = computeSubjectNet(input.tyt.sosyal, 20, 4);
  const tytMat = computeSubjectNet(input.tyt.matematik, 40, 4);
  const tytFen = computeSubjectNet(input.tyt.fen, 20, 4);
  const tytNet = round2(tytTr + tytSos + tytMat + tytFen);

  const tytRaw = clampScore(100 + tytTr * 3.3 + tytSos * 3.4 + tytMat * 3.3 + tytFen * 3.4);
  const tytPlacement = clampScore(tytRaw + obpContribution);

  const aytMat = computeSubjectNet(input.ayt.matematik, 40, 4);
  const aytFiz = computeSubjectNet(input.ayt.fizik, 14, 4);
  const aytKim = computeSubjectNet(input.ayt.kimya, 13, 4);
  const aytBiy = computeSubjectNet(input.ayt.biyoloji, 13, 4);
  const aytEd = computeSubjectNet(input.ayt.edebiyat, 24, 4);
  const aytTar1 = computeSubjectNet(input.ayt.tarih1, 10, 4);
  const aytCog1 = computeSubjectNet(input.ayt.cografya1, 6, 4);
  const aytTar2 = computeSubjectNet(input.ayt.tarih2, 11, 4);
  const aytCog2 = computeSubjectNet(input.ayt.cografya2, 11, 4);
  const aytFel = computeSubjectNet(input.ayt.felsefe, 12, 4);
  const aytDin = computeSubjectNet(input.ayt.din, 6, 4);
  const aytYdt = computeSubjectNet(input.ayt.ydt, 80, 4);

  const tytContrib40 = (tytRaw - 100) * 0.4;

  const sayAytNet = round2(aytMat + aytFiz + aytKim + aytBiy);
  const sayRaw = clampScore(100 + tytContrib40 + aytMat * 3.0 + aytFiz * 2.85 + aytKim * 3.07 + aytBiy * 3.07);
  const sayPlacement = clampScore(sayRaw + obpContribution);

  const eaAytNet = round2(aytMat + aytEd + aytTar1 + aytCog1);
  const eaRaw = clampScore(100 + tytContrib40 + aytMat * 3.0 + aytEd * 3.0 + aytTar1 * 2.8 + aytCog1 * 3.33);
  const eaPlacement = clampScore(eaRaw + obpContribution);

  const sozAytNet = round2(aytEd + aytTar1 + aytCog1 + aytTar2 + aytCog2 + aytFel + aytDin);
  const sozRaw = clampScore(
    100 + tytContrib40 + aytEd * 3.0 + aytTar1 * 2.8 + aytCog1 * 3.33 + aytTar2 * 2.91 + aytCog2 * 2.91 + aytFel * 3.0 + aytDin * 3.33
  );
  const sozPlacement = clampScore(sozRaw + obpContribution);

  const dilRaw = clampScore(100 + tytContrib40 + aytYdt * 3.0);
  const dilPlacement = clampScore(dilRaw + obpContribution);

  return {
    obpContribution,
    tytNet,
    rows: {
      TYT: {
        scoreType: 'TYT',
        rawScore: tytRaw,
        placementScore: tytPlacement,
        estimatedRank: estimateYksRankFromPlacementScore('TYT', tytPlacement),
        tytNet,
        aytNet: 0,
      },
      SAY: {
        scoreType: 'SAY',
        rawScore: sayRaw,
        placementScore: sayPlacement,
        estimatedRank: estimateYksRankFromPlacementScore('SAY', sayPlacement),
        tytNet,
        aytNet: sayAytNet,
      },
      EA: {
        scoreType: 'EA',
        rawScore: eaRaw,
        placementScore: eaPlacement,
        estimatedRank: estimateYksRankFromPlacementScore('EA', eaPlacement),
        tytNet,
        aytNet: eaAytNet,
      },
      SOZ: {
        scoreType: 'SOZ',
        rawScore: sozRaw,
        placementScore: sozPlacement,
        estimatedRank: estimateYksRankFromPlacementScore('SOZ', sozPlacement),
        tytNet,
        aytNet: sozAytNet,
      },
      DIL: {
        scoreType: 'DIL',
        rawScore: dilRaw,
        placementScore: dilPlacement,
        estimatedRank: estimateYksRankFromPlacementScore('DIL', dilPlacement),
        tytNet,
        aytNet: aytYdt,
      },
    },
  };
}

/** MEB LGS (3 yanlış 1 doğru, 4x ana ders + 1x ara ders katsayıları) puan ve tahmini yüzdelik dilim hesaplar. */
export function calculateLgsScore(input: LgsCalculatorInput): LgsCalculatorResult {
  const turkce = computeSubjectNet(input.turkce, 20, 3);
  const matematik = computeSubjectNet(input.matematik, 20, 3);
  const fen = computeSubjectNet(input.fen, 20, 3);
  const inkilap = computeSubjectNet(input.inkilap, 10, 3);
  const din = computeSubjectNet(input.din, 10, 3);
  const ingilizce = computeSubjectNet(input.ingilizce, 10, 3);

  const totalNet = round2(turkce + matematik + fen + inkilap + din + ingilizce);
  const weighted = Math.max(0, turkce * 4 + matematik * 4 + fen * 4 + inkilap + din + ingilizce);
  const maxWeighted = 20 * 4 + 20 * 4 + 20 * 4 + 10 + 10 + 10; // 270
  const score = round2(Math.min(500, Math.max(100, 195 + (weighted / maxWeighted) * 305)));

  let estimatedPercentile = 50;
  if (score >= 490) estimatedPercentile = 0.25;
  else if (score >= 470) estimatedPercentile = 1.2;
  else if (score >= 440) estimatedPercentile = 3.8;
  else if (score >= 400) estimatedPercentile = 9.5;
  else if (score >= 350) estimatedPercentile = 20.5;
  else if (score >= 300) estimatedPercentile = 36.0;
  else estimatedPercentile = 60.0;

  return {
    totalNet,
    score,
    estimatedPercentile,
    subjectNets: { turkce, matematik, fen, inkilap, din, ingilizce },
  };
}

/** Öğrencinin sıralamasına göre bir bölümün Hayal / Hedef / Güvenli bandını sınıflandırır. */
export function classifyDepartmentRiskBand(
  deptMinRank: number | null,
  studentRank: number | null
): TercihRiskBand {
  if (!deptMinRank || !studentRank || studentRank <= 0) return 'unknown';
  const ratio = deptMinRank / studentRank;
  if (ratio < 0.85) return 'reach';
  if (ratio <= 1.25) return 'target';
  return 'safe';
}

/** 24 tercih sınırını koruyarak sepete bölüm ekler (zaten varsa eklemez). */
export function addDepartmentToBasket(
  basket: readonly NormalizedGuidanceDepartment[],
  dept: NormalizedGuidanceDepartment
): { next: NormalizedGuidanceDepartment[]; status: 'added' | 'duplicate' | 'full' } {
  if (basket.some((item) => item.id === dept.id)) {
    return { next: [...basket], status: 'duplicate' };
  }
  if (basket.length >= MAX_TERCIH_BASKET_ITEMS) {
    return { next: [...basket], status: 'full' };
  }
  return { next: [...basket, dept], status: 'added' };
}

/** Sepetteki bir bölümü yukarı (-1) veya aşağı (+1) taşır. */
export function reorderBasketItem(
  basket: readonly NormalizedGuidanceDepartment[],
  index: number,
  direction: -1 | 1
): NormalizedGuidanceDepartment[] {
  const target = index + direction;
  if (index < 0 || index >= basket.length || target < 0 || target >= basket.length) {
    return [...basket];
  }
  const copy = [...basket];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

/** Türkiye YKS temel meslek rehberi veri seti (Tercih Robotu ile dinamik köprülü). */
export const CAREER_GUIDE_CATALOG: readonly CareerGuideItem[] = [
  {
    id: 'tip',
    title: 'Tıp (Hekimlik)',
    scoreType: 'SAY',
    typicalRankRange: '1 – 28.000',
    searchKeyword: 'Tıp',
    shortDescription: 'İnsan sağlığını koruma, hastalıkları teşhis ve tedavi etme alanında 6 yıllık kapsamlı tıp eğitimi.',
    workAreas: ['Devlet & Özel Hastaneler', 'Akademi & TUS Uzmanlık', 'Klinik Araştırma', 'Sağlık Yönetimi'],
    keySkills: ['Yüksek sorumluluk', 'Analitik karar verme', 'İletişim & empati', 'Sürekli öğrenme'],
  },
  {
    id: 'bilgisayar-muhendisligi',
    title: 'Bilgisayar & Yazılım Mühendisliği',
    scoreType: 'SAY',
    typicalRankRange: '100 – 140.000',
    searchKeyword: 'Bilgisayar Mühendisliği',
    shortDescription: 'Yazılım mimarisi, yapay zeka, siber güvenlik, bulut sistemleri ve veri mühendisliği tasarımı.',
    workAreas: ['Teknoloji Şirketleri', 'FinTech & Bankacılık', 'Savunma Sanayii', 'Global Uzaktan Çalışma'],
    keySkills: ['Algoritmik düşünme', 'Matematiksel modelleme', 'Problem çözme', 'Takım çalışması'],
  },
  {
    id: 'dis-hekimligi',
    title: 'Diş Hekimliği',
    scoreType: 'SAY',
    typicalRankRange: '15.000 – 45.000',
    searchKeyword: 'Diş Hekimliği',
    shortDescription: 'Ağız ve diş sağlığı teşhis, tedavi, estetik ve cerrahi uygulamalarına odaklı 5 yıllık lisans programı.',
    workAreas: ['Özel Klinikler', 'ADSM / Kamu Hastaneleri', 'DUS Uzmanlık', 'Akademi'],
    keySkills: ['El becerisi', 'Detay odaklılık', 'Hasta iletişimi', 'Estetik bakış'],
  },
  {
    id: 'endustri-muhendisligi',
    title: 'Endüstri Mühendisliği',
    scoreType: 'SAY',
    typicalRankRange: '1.500 – 160.000',
    searchKeyword: 'Endüstri Mühendisliği',
    shortDescription: 'Üretim, tedarik zinciri, veri analitiği ve iş süreçlerini verimlilik odaklı optimize eden mühendislik dalı.',
    workAreas: ['Üretim & Otomotiv', 'Yönetim Danışmanlığı', 'E-Ticaret & Lojistik', 'Ürün Yönetimi'],
    keySkills: ['Sistem düşüncesi', 'Optimizasyon', 'İletişim & liderlik', 'Veri analizi'],
  },
  {
    id: 'hukuk',
    title: 'Hukuk',
    scoreType: 'EA',
    typicalRankRange: '500 – 75.000',
    searchKeyword: 'Hukuk',
    shortDescription: 'Birey, toplum ve kurumlar arası hukuki ilişkileri düzenleyen adalet ve mevzuat eğitimi.',
    workAreas: ['Avukatlık & Hukuk Büroları', 'Hakimlik & Savcılık', 'Kurumsal Hukuk Müşavirliği', 'Bilişim Hukuku'],
    keySkills: ['Okuma & yorumlama', 'İkna ve hitabet', 'Etik duruş', 'Araştırma disiplini'],
  },
  {
    id: 'psikoloji',
    title: 'Psikoloji',
    scoreType: 'EA',
    typicalRankRange: '2.000 – 180.000',
    searchKeyword: 'Psikoloji',
    shortDescription: 'İnsan davranışı, bilişsel süreçler, klinik değerlendirme ve örgütsel psikoloji bilimi.',
    workAreas: ['Klinik Psikoloji', 'İnsan Kaynakları', 'Eğitim Kurumları', 'Akademik Araştırma'],
    keySkills: ['Aktif dinleme', 'Empati', 'Bilimsel gözlem', 'İstatistiksel analiz'],
  },
  {
    id: 'isletme-iktisat',
    title: 'İşletme & İktisat',
    scoreType: 'EA',
    typicalRankRange: '300 – 350.000',
    searchKeyword: 'İşletme',
    shortDescription: 'Finans, pazarlama, girişimcilik, makroekonomi ve kurumsal strateji yönetimi.',
    workAreas: ['Finans & Denetim', 'Pazarlama & Marka', 'Girişimcilik', 'Kamu Kurumları'],
    keySkills: ['Stratejik düşünme', 'Sayısal yorumlama', 'İkna & sunum', 'Yabancı dil'],
  },
  {
    id: 'ozel-egitim-ogretmenligi',
    title: 'Özel Eğitim & Okul Öncesi Öğretmenliği',
    scoreType: 'SOZ',
    typicalRankRange: '1.000 – 45.000',
    searchKeyword: 'Öğretmenliği',
    shortDescription: 'Erken çocukluk ve özel gereksinimli bireylerin eğitim ve gelişim süreçlerini yöneten pedagoji alanı.',
    workAreas: ['MEB Okulları', 'Rehabilitasyon Merkezleri', 'Özel Eğitim Kurumları', 'RAM'],
    keySkills: ['Sabır ve şefkat', 'Pedagojik iletişim', 'Yaratıcı öğretim', 'Gözlem becerisi'],
  },
  {
    id: 'ingiliz-dili-tercumanlik',
    title: 'Mütercim-Tercümanlık & İngilizce Öğretmenliği',
    scoreType: 'DIL',
    typicalRankRange: '500 – 35.000',
    searchKeyword: 'İngilizce',
    shortDescription: 'Uluslararası iletişim, yazılı/sözlü çeviri, lokalizasyon ve yabancı dil öğretimi.',
    workAreas: ['Uluslararası Kuruluşlar', 'Çeviri & Lokalizasyon', 'Eğitim Kurumları', 'Dış Ticaret'],
    keySkills: ['İleri dil hakimiyeti', 'Kültürlerarası iletişim', 'Hızlı kavrama', 'Yazılı anlatım'],
  },
];

/** Meslek rehberinde puan türü ve anahtar kelimeye göre filtreleme yapar. */
export function filterCareerGuide(params: {
  scoreType?: GuidanceScoreType | 'ALL';
  queryText?: string;
}): CareerGuideItem[] {
  const q = params.queryText?.trim() ? slugifyTurkishKey(params.queryText) : '';
  return CAREER_GUIDE_CATALOG.filter((item) => {
    if (params.scoreType && params.scoreType !== 'ALL' && item.scoreType !== params.scoreType) {
      return false;
    }
    if (q) {
      const hay = slugifyTurkishKey(`${item.title} ${item.shortDescription} ${item.workAreas.join(' ')}`);
      return hay.includes(q);
    }
    return true;
  });
}
