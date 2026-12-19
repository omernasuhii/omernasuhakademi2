// FILE: src/lib/utils/turkish-cities.ts

export const PRIORITY_TURKISH_CITIES = [
  'İstanbul',
  'Ankara',
  'Konya',
] as const;

const OTHER_TURKISH_CITIES_RAW = [
  'Adana',
  'Adıyaman',
  'Afyonkarahisar',
  'Ağrı',
  'Aksaray',
  'Amasya',
  'Antalya',
  'Ardahan',
  'Artvin',
  'Aydın',
  'Balıkesir',
  'Bartın',
  'Batman',
  'Bayburt',
  'Bilecik',
  'Bingöl',
  'Bitlis',
  'Bolu',
  'Burdur',
  'Bursa',
  'Çanakkale',
  'Çankırı',
  'Çorum',
  'Denizli',
  'Diyarbakır',
  'Düzce',
  'Edirne',
  'Elazığ',
  'Erzincan',
  'Erzurum',
  'Eskişehir',
  'Gaziantep',
  'Giresun',
  'Gümüşhane',
  'Hakkari',
  'Hatay',
  'Iğdır',
  'Isparta',
  'İzmir',
  'Kahramanmaraş',
  'Karabük',
  'Karaman',
  'Kars',
  'Kastamonu',
  'Kayseri',
  'Kırıkkale',
  'Kırklareli',
  'Kırşehir',
  'Kilis',
  'Kocaeli',
  'Kütahya',
  'Malatya',
  'Manisa',
  'Mardin',
  'Mersin',
  'Muğla',
  'Muş',
  'Nevşehir',
  'Niğde',
  'Ordu',
  'Osmaniye',
  'Rize',
  'Sakarya',
  'Samsun',
  'Siirt',
  'Sinop',
  'Sivas',
  'Şanlıurfa',
  'Şırnak',
  'Tekirdağ',
  'Tokat',
  'Trabzon',
  'Tunceli',
  'Uşak',
  'Van',
  'Yalova',
  'Yozgat',
  'Zonguldak',
] as const;

const TR_COLLATOR = new Intl.Collator('tr', { sensitivity: 'base' });

export const OTHER_TURKISH_CITIES_SORTED: readonly string[] = [
  ...OTHER_TURKISH_CITIES_RAW,
].sort((a, b) => TR_COLLATOR.compare(a, b));

export const TURKISH_CITIES: readonly string[] = [
  ...PRIORITY_TURKISH_CITIES,
  ...OTHER_TURKISH_CITIES_SORTED,
];

function foldCityKey(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/û/g, 'u');
}

const CITY_CANONICAL_LOOKUP = new Map<string, string>();
for (const city of TURKISH_CITIES) {
  CITY_CANONICAL_LOOKUP.set(city.toLocaleLowerCase('tr'), city);
  CITY_CANONICAL_LOOKUP.set(foldCityKey(city), city);
}

export function resolveTurkishCityValue(
  raw: string | null | undefined
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return (
    CITY_CANONICAL_LOOKUP.get(trimmed.toLocaleLowerCase('tr')) ??
    CITY_CANONICAL_LOOKUP.get(foldCityKey(trimmed)) ??
    trimmed
  );
}

export interface TurkishCityOption {
  value: string;
  label: string;
}

const BASE_TURKISH_CITY_OPTIONS: readonly TurkishCityOption[] =
  TURKISH_CITIES.map((city) => ({ value: city, label: city }));

export function getTurkishCityOptions(
  currentValue?: string | null
): readonly TurkishCityOption[] {
  const resolved = resolveTurkishCityValue(currentValue);
  if (!resolved || TURKISH_CITIES.includes(resolved)) {
    return BASE_TURKISH_CITY_OPTIONS;
  }
  return [...BASE_TURKISH_CITY_OPTIONS, { value: resolved, label: resolved }];
}
