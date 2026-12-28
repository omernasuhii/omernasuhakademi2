// FILE: src/lib/config/catalog-import-templates.ts
import type { CatalogImportDomain } from '@/lib/utils/legacy-data-normalizer';

export type CatalogImportFormat = 'csv' | 'json';
export const MAX_CATALOG_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export interface CatalogImportTemplateAsset {
  filename: string;
  mimeType: string;
  content: string;
}

const UTF8_BOM = '\uFEFF';

const CURRICULUM_CSV = [
  'level,subject,topic,subtopics,tracks,electiveGroup,questionCount,estimatedMinutes',
  'TYT,Matematik,Temel Kavramlar,"Doğal Sayılar | Tam Sayılar | Tek ve Çift Sayılar",TYT,,40,90',
  'AYT,Fizik,Vektörler,"Bileşke Vektör | Dik Bileşenler",SAY,,14,60',
  'AYT,Din Kültürü ve Ahlak Bilgisi,Bilgi ve İnanç,"İslamda Bilgi Kaynakları | İman ve Bilgi",SOZ,din_kulturu,6,45',
].join('\n');

const CURRICULUM_JSON = JSON.stringify(
  [
    {
      level: 'TYT', subject: 'Matematik', topic: 'Temel Kavramlar',
      subtopics: ['Doğal Sayılar', 'Tam Sayılar', 'Tek ve Çift Sayılar'],
      tracks: ['TYT'], questionCount: 40, estimatedMinutes: 90,
    },
    {
      level: 'AYT', subject: 'Fizik', topic: 'Vektörler',
      subtopics: ['Bileşke Vektör', 'Dik Bileşenler'],
      tracks: ['SAY'], questionCount: 14, estimatedMinutes: 60,
    },
    {
      level: 'AYT', subject: 'Din Kültürü ve Ahlak Bilgisi', topic: 'Bilgi ve İnanç',
      subtopics: ['İslamda Bilgi Kaynakları', 'İman ve Bilgi'],
      tracks: ['SOZ'], electiveGroup: 'din_kulturu', questionCount: 6, estimatedMinutes: 45,
    },
  ],
  null,
  2
);

const YOUTUBE_CSV = [
  'resourceType,title,channelName,url,subjectTitle,levelCodes,videoCount,tags',
  'youtube_channel,Mert Hoca Matematik,Mert Hoca,https://www.youtube.com/@merthoca,Matematik,"TYT,AYT",420,"tyt,ayt,matematik"',
  'youtube_playlist,70 Günde TYT Matematik Kampı,Mert Hoca,https://www.youtube.com/playlist?list=PLxSXQclq3muA1234567890,Matematik,TYT,70,"kamp,tyt,temel"',
].join('\n');

const YOUTUBE_JSON = JSON.stringify(
  [
    {
      resourceType: 'youtube_channel', title: 'Mert Hoca Matematik', channelName: 'Mert Hoca',
      url: 'https://www.youtube.com/@merthoca', subjectTitle: 'Matematik',
      levelCodes: ['TYT', 'AYT'], videoCount: 420, tags: ['tyt', 'ayt', 'matematik'],
    },
    {
      resourceType: 'youtube_playlist', title: '70 Günde TYT Matematik Kampı', channelName: 'Mert Hoca',
      url: 'https://www.youtube.com/playlist?list=PLxSXQclq3muA1234567890', subjectTitle: 'Matematik',
      levelCodes: ['TYT'], videoCount: 70, tags: ['kamp', 'tyt', 'temel'],
    },
  ],
  null,
  2
);

const TERCIH_CSV = [
  'programCode,universityName,universityType,city,facultyName,departmentName,scoreType,scholarshipType,year,quota,minScore,minRank',
  '105510112,İstanbul Teknik Üniversitesi,devlet,İstanbul,Bilgisayar ve Bilişim Fakültesi,Bilgisayar Mühendisliği,SAY,Ücretsiz,2024,90,536.42,1450',
  '101110204,Ankara Üniversitesi,devlet,Ankara,Hukuk Fakültesi,Hukuk,EA,Ücretsiz,2024,350,458.15,8900',
].join('\n');

const TERCIH_JSON = JSON.stringify(
  [
    {
      programCode: '105510112', universityName: 'İstanbul Teknik Üniversitesi', universityType: 'devlet',
      city: 'İstanbul', facultyName: 'Bilgisayar ve Bilişim Fakültesi', departmentName: 'Bilgisayar Mühendisliği',
      scoreType: 'SAY', scholarshipType: 'Ücretsiz', year: 2024, quota: 90, minScore: 536.42, minRank: 1450,
    },
    {
      programCode: '101110204', universityName: 'Ankara Üniversitesi', universityType: 'devlet',
      city: 'Ankara', facultyName: 'Hukuk Fakültesi', departmentName: 'Hukuk',
      scoreType: 'EA', scholarshipType: 'Ücretsiz', year: 2024, quota: 350, minScore: 458.15, minRank: 8900,
    },
  ],
  null,
  2
);

const RAG_CSV = [
  'sourceKey,title,category,audienceRoles,tags,content',
  'coach-weekly-plan-guide,Haftalık Çalışma Planı Hazırlama Rehberi,coaching_guide,"coach,student","planlama,takip","Eğitim koçu haftalık programı oluştururken öğrencinin son iki deneme sınavındaki konu eksiklerini önceliklendirir ve günlük çalışma süresini dengeli bloklara böler."',
  'exam-net-analysis-guide,Deneme Sınavı Net Analizi Kuralları,academic_guide,"student,coach,parent","deneme,analiz","TYT ve AYT deneme sonuçları girildiğinde 4 yanlış 1 doğruyu götürür kuralı otomatik uygulanır ve ders bazlı gelişim trendi son 5 sınav üzerinden hesaplanır."',
].join('\n');

const RAG_JSON = JSON.stringify(
  [
    {
      sourceKey: 'coach-weekly-plan-guide', title: 'Haftalık Çalışma Planı Hazırlama Rehberi',
      category: 'coaching_guide', audienceRoles: ['coach', 'student'], tags: ['planlama', 'takip'],
      content: 'Eğitim koçu haftalık programı oluştururken öğrencinin son iki deneme sınavındaki konu eksiklerini önceliklendirir ve günlük çalışma süresini dengeli bloklara böler.',
    },
    {
      sourceKey: 'exam-net-analysis-guide', title: 'Deneme Sınavı Net Analizi Kuralları',
      category: 'academic_guide', audienceRoles: ['student', 'coach', 'parent'], tags: ['deneme', 'analiz'],
      content: 'TYT ve AYT deneme sonuçları girildiğinde 4 yanlış 1 doğruyu götürür kuralı otomatik uygulanır ve ders bazlı gelişim trendi son 5 sınav üzerinden hesaplanır.',
    },
  ],
  null,
  2
);

const TEMPLATE_MAP: Readonly<Record<CatalogImportDomain, Record<CatalogImportFormat, string>>> = {
  curriculum: { csv: CURRICULUM_CSV, json: CURRICULUM_JSON },
  youtube: { csv: YOUTUBE_CSV, json: YOUTUBE_JSON },
  tercih: { csv: TERCIH_CSV, json: TERCIH_JSON },
  rag: { csv: RAG_CSV, json: RAG_JSON },
};

/** Seçilen katalog alanı ve format için örnek CSV veya JSON şablon içeriğini döndürür. */
export function getCatalogImportTemplate(domain: CatalogImportDomain, format: CatalogImportFormat): CatalogImportTemplateAsset {
  return {
    filename: `katalog-${domain}-sablon.${format}`,
    mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
    content: TEMPLATE_MAP[domain][format],
  };
}

/** Şablonu tarayıcıda indirir; CSV dosyalarında Türkçe karakter uyumu için UTF-8 BOM ekler. */
export function triggerCatalogTemplateDownload(domain: CatalogImportDomain, format: CatalogImportFormat): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const asset = getCatalogImportTemplate(domain, format);
  const blob = new Blob([format === 'csv' ? `${UTF8_BOM}${asset.content}` : asset.content], { type: asset.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = asset.filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
