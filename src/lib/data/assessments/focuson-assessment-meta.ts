// FILE: src/lib/data/assessments/focuson-assessment-meta.ts
export type AssessmentTierAccess = 'free' | 'silver' | 'gold';

export interface FocusonAssessmentMetaEntry {
  readonly code: string;
  readonly templateId: string;
  readonly legacyCode: string;
  readonly sequenceOrder: number;
  readonly defaultTierAccess: AssessmentTierAccess;
  readonly dimensionLabels: Readonly<Record<string, string>>;
}

export const FREE_DEFAULT_ASSESSMENT_CODES: readonly string[] = ["caba_test"] as const;

export const SILVER_DEFAULT_ASSESSMENT_CODES: readonly string[] = [
  "vak_s",
  "sp_be",
  "oz_af",
  "adte_20",
  "scm",
  "zs_odo",
  "apk_s",
  "aid_y",
  "abba",
  "apea_3d"
] as const;

export const FOCUSON_ASSESSMENT_META_LIST: readonly FocusonAssessmentMetaEntry[] = [
  {
    "code": "caba_test",
    "legacyCode": "ÇABA",
    "sequenceOrder": 0,
    "defaultTierAccess": "free",
    "dimensionLabels": {
      "zaman_yonetimi": "Zaman Yönetimi ve Planlama",
      "akademik_oz_disiplin": "Akademik Öz-Disiplin ve Sorumluluk",
      "duygusal_dayaniklilik": "Duygusal Dayanıklılık ve Kaygı Yönetimi",
      "motivasyon_farkindalik": "Motivasyon ve Öz-Farkındalık",
      "sinir_yonetimi": "Sınır Yönetimi ve Çevre",
      "gelisim_zihniyeti": "Gelişim Zihniyeti"
    },
    "templateId": "tpl_caba_test"
  },
  {
    "code": "vak_s",
    "legacyCode": "VAK-S",
    "sequenceOrder": 1,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "G": "Görsel Öğrenme",
      "I": "İşitsel Öğrenme",
      "K": "Kinestetik Öğrenme"
    },
    "templateId": "tpl_vak_s"
  },
  {
    "code": "oti_a",
    "legacyCode": "ÖTI-A",
    "sequenceOrder": 2,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "calisma_rutini": "Çalışma Rutini ve Öz-Yönetim",
      "hedef_onemi": "Hedef Önem Derecesi"
    },
    "templateId": "tpl_oti_a"
  },
  {
    "code": "sp_be",
    "legacyCode": "SP-BE",
    "sequenceOrder": 3,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "volkan": "Volkan (Aşırı Uyarılmış / Tepkisel)",
      "buzdagi": "Buzdağı (Donma / Kaçınma)",
      "halterci": "Halterci (Aşırı Yüklenme / Mükemmeliyetçi)"
    },
    "templateId": "tpl_sp_be"
  },
  {
    "code": "cdo_e",
    "legacyCode": "ÇDÖ-E",
    "sequenceOrder": 4,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "planlama": "Planlama ve Organizasyon",
      "sureklilik": "Süreklilik ve İstikrar",
      "disiplin": "Disiplin ve Odak Yönetimi"
    },
    "templateId": "tpl_cdo_e"
  },
  {
    "code": "kolb_dose",
    "legacyCode": "KOLB-DÖSE",
    "sequenceOrder": 5,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "SY": "Somut Yaşantı (Hissederek)",
      "YG": "Yansıtıcı Gözlem (İzleyerek)",
      "SK": "Soyut Kavramsallaştırma (Düşünerek)",
      "AY": "Aktif Yaşantı (Yaparak)"
    },
    "templateId": "tpl_kolb_dose"
  },
  {
    "code": "oz_af",
    "legacyCode": "OZ-AF",
    "sequenceOrder": 6,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "ders_basarisi": "Ders Başarısı",
      "uyku_duzeni": "Uyku Düzeni",
      "aile_iliskileri": "Aile İlişkileri",
      "arkadas_iliskileri": "Arkadaş İlişkileri",
      "motivasyon_ruh_hali": "Motivasyon ve Ruh Hali",
      "fiziksel_saglik": "Fiziksel Sağlık ve Beslenme"
    },
    "templateId": "tpl_oz_af"
  },
  {
    "code": "adte_20",
    "legacyCode": "ADTE-20",
    "sequenceOrder": 7,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "dikkat_eksikligi": "Dikkat Sürdürme Güçlüğü",
      "hiperaktivite_durtusellik": "Hareketlilik ve Dürtüsellik"
    },
    "templateId": "tpl_adte_20"
  },
  {
    "code": "im_om",
    "legacyCode": "İM-OM",
    "sequenceOrder": 8,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "mukemmeliyetcilik": "Mükemmeliyetçi Erteleme",
      "kaygili": "Kaygılı / Gözü Korkmuş Erteleme",
      "hayalperest": "Zaman Yanılsaması",
      "isyankar": "Tepkisel Direnç",
      "hazci": "Anlık Haz Arayışı",
      "bariyer": "Enerji ve İrade Bariyeri"
    },
    "templateId": "tpl_im_om"
  },
  {
    "code": "cz_8",
    "legacyCode": "ÇZ-8",
    "sequenceOrder": 9,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "S": "Sözel - Dilsel Zekâ",
      "M": "Mantıksal - Matematiksel Zekâ",
      "G": "Görsel - Uzamsal Zekâ",
      "R": "Müziksel - Ritmik Zekâ",
      "B": "Bedensel - Kinestetik Zekâ",
      "K": "Kişilerarası (Sosyal) Zekâ",
      "I": "İçsel (Öze Dönük) Zekâ",
      "D": "Doğacı Zekâ"
    },
    "templateId": "tpl_cz_8"
  },
  {
    "code": "dopa",
    "legacyCode": "DOPA",
    "sequenceOrder": 10,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "gorsel_yorgunluk": "Görsel Yorgunluk ve Kayma",
      "odak_kopmasi": "Sürdürülebilir Dikkat Kaybı"
    },
    "templateId": "tpl_dopa"
  },
  {
    "code": "scm",
    "legacyCode": "SCM",
    "sequenceOrder": 11,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "bilgi_eksikligi": "Bilgi Eksikliği (Donanım)",
      "okuma_yorumlama": "Okuma ve Yorumlama Hatası (Yazılım)",
      "dikkat_islem": "Dikkat ve İşlem Hatası (İşlemci)",
      "strateji_zamanlama": "Strateji ve Zamanlama Hatası (Yönetim)"
    },
    "templateId": "tpl_scm"
  },
  {
    "code": "pdar_360",
    "legacyCode": "PDAR-360",
    "sequenceOrder": 12,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "strateji": "Deneme Strateji Yönetimi"
    },
    "templateId": "tpl_pdar_360"
  },
  {
    "code": "ayce",
    "legacyCode": "AYCE",
    "sequenceOrder": 13,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "planlama_hedefleme": "Planlama ve Hedefleme",
      "etkili_tekrar_hafiza": "Etkili Tekrar ve Hafıza",
      "not_alma_aktif_ogrenme": "Not Alma ve Aktif Öğrenme",
      "sure_dikkat_yonetimi": "Süre ve Dikkat Yönetimi"
    },
    "templateId": "tpl_ayce"
  },
  {
    "code": "soc_a",
    "legacyCode": "SOÇ-A",
    "sequenceOrder": 14,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "okuma_hatalari": "Okuma Hataları (Görsel Algı)",
      "dikkat_islem_hatalari": "Dikkat ve İşlem Hataları (Odaklanma)",
      "strateji_zaman_yonetimi": "Strateji ve Çözüm Yöntemi"
    },
    "templateId": "tpl_soc_a"
  },
  {
    "code": "b_avo",
    "legacyCode": "B-AVO",
    "sequenceOrder": 15,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "kaygi_degisimi": "Kaygı Yoğunluğu"
    },
    "templateId": "tpl_b_avo"
  },
  {
    "code": "sw_d",
    "legacyCode": "SW-D",
    "sequenceOrder": 16,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_sw_d"
  },
  {
    "code": "zs_odo",
    "legacyCode": "ZS-ODÖ",
    "sequenceOrder": 17,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "ya_hep_ya_hic": "Ya Hep Ya Hiç (Siyah-Beyaz Düşünme)",
      "felaketlestirme": "Felaketleştirme (Kahinlik)",
      "zihin_okuma": "Zihin Okuma (Niyet Okuma)",
      "etiketleme": "Etiketleme (Kendini Yargılama)",
      "meli_mali": "-Meli / -Malı Katı Kuralları"
    },
    "templateId": "tpl_zs_odo"
  },
  {
    "code": "si_goz",
    "legacyCode": "Sİ-GÖZ",
    "sequenceOrder": 18,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "sihirli": "Fırsat Odaklı Bakış",
      "seffaf": "Veri Odaklı Gerçekçi Bakış",
      "siyah": "Karamsar Bakış"
    },
    "templateId": "tpl_si_goz"
  },
  {
    "code": "apk_s",
    "legacyCode": "APK-S",
    "sequenceOrder": 19,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "bilissel": "Bilişsel Kaygı Belirtileri",
      "fiziksel": "Fiziksel / Somatik Belirtiler",
      "davranissal": "Davranışsal Kaçınma Belirtileri"
    },
    "templateId": "tpl_apk_s"
  },
  {
    "code": "as_eq",
    "legacyCode": "AS-EQ",
    "sequenceOrder": 20,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "oz_bilinc": "Öz-Bilinç",
      "oz_yonetim": "Öz-Yönetim",
      "motivasyon": "İçsel Motivasyon ve Yılmazlık",
      "empati": "Empati",
      "sosyal_beceriler": "Sosyal Beceriler"
    },
    "templateId": "tpl_as_eq"
  },
  {
    "code": "at_cm",
    "legacyCode": "AT-CM",
    "sequenceOrder": 21,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_at_cm"
  },
  {
    "code": "k_e_a",
    "legacyCode": "K-E-A",
    "sequenceOrder": 22,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_k_e_a"
  },
  {
    "code": "ag_mot",
    "legacyCode": "AG-MOT",
    "sequenceOrder": 23,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "umutsuzluk": "Gelecek Kaygısı ve Karamsarlık",
      "bilissel_carpitmalar": "Başarısızlık Çarpıtmaları",
      "dayaniklilik": "Gelecek Umudu ve Yılmazlık (Ters Kodlu)"
    },
    "templateId": "tpl_ag_mot"
  },
  {
    "code": "aid_y",
    "legacyCode": "AID-Y",
    "sequenceOrder": 24,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "inanc_siddeti": "Kısıtlayıcı İnanç Şiddeti"
    },
    "templateId": "tpl_aid_y"
  },
  {
    "code": "amid",
    "legacyCode": "AMID",
    "sequenceOrder": 25,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_amid"
  },
  {
    "code": "abba",
    "legacyCode": "ABBA",
    "sequenceOrder": 26,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "aile_tutumu": "Algılanan Aile Tutumu",
      "benlik_saygisi": "Benlik Saygısı (Öz-Değer)",
      "akademik_benlik": "Akademik Benlik Tasarımı"
    },
    "templateId": "tpl_abba"
  },
  {
    "code": "apea_3d",
    "legacyCode": "APEA-3D",
    "sequenceOrder": 27,
    "defaultTierAccess": "silver",
    "dimensionLabels": {
      "bilissel": "Bilişsel ve Yöntemsel Engeller",
      "duygusal": "Duygusal ve Motivasyonel Engeller",
      "davranissal": "Davranışsal ve Alışkanlık Engelleri"
    },
    "templateId": "tpl_apea_3d"
  },
  {
    "code": "tote",
    "legacyCode": "TOTE",
    "sequenceOrder": 28,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_tote"
  },
  {
    "code": "hirat",
    "legacyCode": "HIRAT",
    "sequenceOrder": 29,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "matematik": "Matematik Soru Hedefi Gerçekleşmesi",
      "paragraf": "Türkçe / Paragraf Rutini",
      "konu_calisma": "Konu Çalışma (Video/Okuma)",
      "deneme": "Deneme Çözüm Rutini",
      "tekrar": "Hata Analizi ve Tekrar",
      "uyku": "Uyku ve Biyolojik Ritim",
      "odak": "Pomodoro ve Odak Kalitesi"
    },
    "templateId": "tpl_hirat"
  },
  {
    "code": "dart",
    "legacyCode": "DART",
    "sequenceOrder": 30,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_dart"
  },
  {
    "code": "mercek",
    "legacyCode": "MERCEK",
    "sequenceOrder": 31,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_mercek"
  },
  {
    "code": "wd_3d",
    "legacyCode": "WD-3D",
    "sequenceOrder": 32,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_wd_3d"
  },
  {
    "code": "t_line",
    "legacyCode": "T-LINE",
    "sequenceOrder": 33,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_t_line"
  },
  {
    "code": "mc_zp",
    "legacyCode": "MÇ-ZP",
    "sequenceOrder": 34,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_mc_zp"
  },
  {
    "code": "sd_sye",
    "legacyCode": "SD-SYE",
    "sequenceOrder": 35,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "akran_siniri": "Akran Baskısına Karşı Sınır",
      "otorite_iletisimi": "Öğretmen / Aile İletişiminde Güvengenlik",
      "icsel_hayir": "Suçluluk Duymadan \"Hayır\" Diyebilme"
    },
    "templateId": "tpl_sd_sye"
  },
  {
    "code": "adde_20",
    "legacyCode": "ADDE-20",
    "sequenceOrder": 36,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "duygusal_destek": "Duygusal Kabul ve Güven Desteği",
      "akademik_destek": "Akademik ve Araçsal Ortam Desteği"
    },
    "templateId": "tpl_adde_20"
  },
  {
    "code": "vgf_e",
    "legacyCode": "VGF-E",
    "sequenceOrder": 37,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "akademik_disiplin": "Akademik Disiplin ve Sorumluluk Gözlemi",
      "duygusal_dayaniklilik": "Duygusal Durum ve Dayanıklılık Gözlemi",
      "yasam_becerileri": "Yaşam Becerileri (Uyku, Düzen, Sosyal)"
    },
    "templateId": "tpl_vgf_e"
  },
  {
    "code": "ab_cte",
    "legacyCode": "AB-CTE",
    "sequenceOrder": 38,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_ab_cte"
  },
  {
    "code": "adt_o",
    "legacyCode": "ADT-Ö",
    "sequenceOrder": 39,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "brans_sevgisi": "Branşlara Genel Yakınlık (1-10)",
      "bilissel_direnc": "Bilişsel ve Temel Eksiklik Direnci",
      "duygusal_direnc": "Duygusal Soğuma ve Kaygı Direnci",
      "davranissal_kacinma": "Davranışsal Kaçınma ve Erteleme"
    },
    "templateId": "tpl_adt_o"
  },
  {
    "code": "ss_dkm",
    "legacyCode": "SS-DKM",
    "sequenceOrder": 40,
    "defaultTierAccess": "gold",
    "dimensionLabels": {},
    "templateId": "tpl_ss_dkm"
  },
  {
    "code": "zg_zp",
    "legacyCode": "ZG-ZP",
    "sequenceOrder": 41,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "sinav_haftasi": "Son 7 Gün Koruma Kalkanı",
      "son_gece": "Son Gece Ritüeli",
      "sinav_sabahi": "Sınav Sabahı Cam Fanus",
      "kriz_ani": "Sınav Anı Kriz Yönetimi"
    },
    "templateId": "tpl_zg_zp"
  },
  {
    "code": "szp_30",
    "legacyCode": "SZP-30",
    "sequenceOrder": 42,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "akademik": "Akademik Deneme & Çıkmış Soru Stratejisi",
      "biyolojik": "Biyolojik Saat ve Beslenme Ritmi",
      "psikolojik": "Psikolojik İzolasyon ve Sakinlik"
    },
    "templateId": "tpl_szp_30"
  },
  {
    "code": "kls",
    "legacyCode": "KLS",
    "sequenceOrder": 43,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "DEGER": "Yaşam Değeri ve Toplumsal Katkı Odağı",
      "KISI": "Özerklik ve Dinamik Çalışma Tarzı",
      "YETI": "Analitik Problem Çözme ve Yaratıcı Üretim"
    },
    "templateId": "tpl_kls"
  },
  {
    "code": "gts_36",
    "legacyCode": "GTS-36",
    "sequenceOrder": 44,
    "defaultTierAccess": "gold",
    "dimensionLabels": {
      "ilgi": "Mesleki İlgi ve Tutku",
      "yetenek": "Yetenek ve Akademik Uyum",
      "deger": "Gelir ve Statü Beklentisi",
      "piyasa": "Gelecek ve İstihdam Potansiyeli"
    },
    "templateId": "tpl_gts_36"
  }
] as const;

export const FOCUSON_ASSESSMENT_META_BY_CODE: Readonly<Record<string, FocusonAssessmentMetaEntry>> =
  Object.fromEntries(FOCUSON_ASSESSMENT_META_LIST.map((entry) => [entry.code, entry]));

export function getFocusonAssessmentMeta(code: string | null | undefined): FocusonAssessmentMetaEntry | null {
  if (!code) return null;
  return FOCUSON_ASSESSMENT_META_BY_CODE[code.trim().toLowerCase()] ?? null;
}
