import {
  GoogleIntegrationDefinition,
  GoogleIntegrationId,
} from './types';

export interface GoogleAdapterModuleMap {
  calendar: typeof import('./adapters/calendar');
  meet: typeof import('./adapters/meet');
  tasks: typeof import('./adapters/tasks');
  sheets: typeof import('./adapters/sheets');
  gmail: typeof import('./adapters/gmail');
  contacts: typeof import('./adapters/contacts');
  maps: typeof import('./adapters/maps');
  drive: typeof import('./adapters/drive');
  picker: typeof import('./adapters/picker');
  forms: typeof import('./adapters/forms');
  chat: typeof import('./adapters/chat');
  docs: typeof import('./adapters/docs');
  slides: typeof import('./adapters/slides');
  keep: typeof import('./adapters/keep');
  classroom: typeof import('./adapters/classroom');
}

export type GoogleRegistryMap = {
  [K in GoogleIntegrationId]: GoogleIntegrationDefinition<GoogleAdapterModuleMap[K]>;
};

export const GOOGLE_INTEGRATION_REGISTRY: GoogleRegistryMap = {
  // --- on_demand (İlgili Fazlarda Aktif Edilecekler) ---
  calendar: {
    id: 'calendar',
    label: 'Google Calendar',
    tier: 'on_demand',
    targetPhase: 'Faz 2',
    description: 'Randevu ve müsaitlik takvimi eşitleme',
    requiredScopes: [
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/calendar.events',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/calendar'),
  },
  meet: {
    id: 'meet',
    label: 'Google Meet',
    tier: 'on_demand',
    targetPhase: 'Faz 2',
    description: 'Online görüşme ve seans bağlantıları',
    requiredScopes: ['https://www.googleapis.com/auth/meetings.space.readonly'],
    enabledByDefault: false,
    loader: () => import('./adapters/meet'),
  },
  tasks: {
    id: 'tasks',
    label: 'Google Tasks',
    tier: 'on_demand',
    targetPhase: 'Faz 2',
    description: 'İsteğe bağlı günlük görev eşitleme',
    requiredScopes: ['https://www.googleapis.com/auth/tasks'],
    enabledByDefault: false,
    loader: () => import('./adapters/tasks'),
  },
  sheets: {
    id: 'sheets',
    label: 'Google Sheets',
    tier: 'on_demand',
    targetPhase: 'Faz 1',
    description: 'Müfredat ve kitap listesi toplu içe aktarma',
    requiredScopes: [
      'https://www.googleapis.com/auth/spreadsheets.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/sheets'),
  },
  gmail: {
    id: 'gmail',
    label: 'Gmail',
    tier: 'on_demand',
    targetPhase: 'Faz 3',
    description: 'Rapor e-posta yedeği ve iletişim',
    requiredScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    enabledByDefault: false,
    loader: () => import('./adapters/gmail'),
  },
  contacts: {
    id: 'contacts',
    label: 'Contacts',
    tier: 'on_demand',
    targetPhase: 'Faz 3',
    description: 'Rehber ve kişi eşitleme',
    requiredScopes: ['https://www.googleapis.com/auth/contacts.readonly'],
    enabledByDefault: false,
    loader: () => import('./adapters/contacts'),
  },
  maps: {
    id: 'maps',
    label: 'Google Maps',
    tier: 'on_demand',
    targetPhase: 'Faz 5',
    description: 'Şehir/ilçe bazlı yerel kütüphane, kitapçı ve kurum haritası',
    requiredScopes: [],
    enabledByDefault: false,
    loader: () => import('./adapters/maps'),
  },
  drive: {
    id: 'drive',
    label: 'Google Drive',
    tier: 'on_demand',
    targetPhase: 'Faz 5',
    description: 'Kütüphane dijital arşivi, yayıncı taslakları ve İK CV yükleme',
    requiredScopes: [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/drive'),
  },
  picker: {
    id: 'picker',
    label: 'Google Picker',
    tier: 'on_demand',
    targetPhase: 'Faz 5',
    description: 'Güvenli Drive dosya seçici penceresi',
    requiredScopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/picker'),
  },
  forms: {
    id: 'forms',
    label: 'Google Forms',
    tier: 'on_demand',
    targetPhase: 'Faz 6',
    description: 'CRM dış form bağlantısı ve yanıt alma',
    requiredScopes: [
      'https://www.googleapis.com/auth/forms.body.readonly',
      'https://www.googleapis.com/auth/forms.responses.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/forms'),
  },
  chat: {
    id: 'chat',
    label: 'Google Chat',
    tier: 'on_demand',
    targetPhase: 'Faz 6',
    description: 'Ekip bildirim kanalı',
    requiredScopes: [
      'https://www.googleapis.com/auth/chat.spaces.readonly',
      'https://www.googleapis.com/auth/chat.messages.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/chat'),
  },

  // --- dormant (Pasif İzole — Yönetici Açıkça Etkinleştirirse Yüklenir) ---
  docs: {
    id: 'docs',
    label: 'Google Docs',
    tier: 'dormant',
    targetPhase: 'Pasif (Yönetici Onaylı)',
    description: 'Doküman özetleme ve içerik okuma',
    requiredScopes: [
      'https://www.googleapis.com/auth/documents.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/docs'),
  },
  slides: {
    id: 'slides',
    label: 'Google Slides',
    tier: 'dormant',
    targetPhase: 'Pasif (Yönetici Onaylı)',
    description: 'Sunum slayt özeti',
    requiredScopes: [
      'https://www.googleapis.com/auth/presentations.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/slides'),
  },
  keep: {
    id: 'keep',
    label: 'Google Keep',
    tier: 'dormant',
    targetPhase: 'Pasif (Kurumsal Workspace)',
    description: 'Kurumsal not yönetimi',
    requiredScopes: ['https://www.googleapis.com/auth/keep.readonly'],
    enabledByDefault: false,
    loader: () => import('./adapters/keep'),
  },
  classroom: {
    id: 'classroom',
    label: 'Google Classroom',
    tier: 'dormant',
    targetPhase: 'Pasif (Yönetici Onaylı)',
    description: 'Sınıf ve ders listeleme',
    requiredScopes: [
      'https://www.googleapis.com/auth/classroom.courses.readonly',
      'https://www.googleapis.com/auth/classroom.rosters.readonly',
    ],
    enabledByDefault: false,
    loader: () => import('./adapters/classroom'),
  },
};

export const GOOGLE_INTEGRATION_LIST: ReadonlyArray<
  GoogleIntegrationDefinition<GoogleAdapterModuleMap[GoogleIntegrationId]>
> = Object.values(GOOGLE_INTEGRATION_REGISTRY);

// Explicit runtime activation registry for dormant integrations (all start disabled).
const explicitlyEnabledDormant = new Set<GoogleIntegrationId>();

export function isDormantIntegrationActivated(id: GoogleIntegrationId): boolean {
  const entry = GOOGLE_INTEGRATION_REGISTRY[id];
  if (entry.tier === 'on_demand') return true;
  return explicitlyEnabledDormant.has(id);
}

export function setDormantIntegrationActivated(
  id: GoogleIntegrationId,
  enabled: boolean
): void {
  if (enabled) {
    explicitlyEnabledDormant.add(id);
  } else {
    explicitlyEnabledDormant.delete(id);
  }
}

export async function loadGoogleIntegration<K extends GoogleIntegrationId>(
  id: K,
  options?: { allowDormant?: boolean }
): Promise<GoogleAdapterModuleMap[K]> {
  const entry = GOOGLE_INTEGRATION_REGISTRY[id];
  if (
    entry.tier === 'dormant' &&
    !options?.allowDormant &&
    !explicitlyEnabledDormant.has(id)
  ) {
    throw new Error(
      `"${entry.label}" pasif (dormant) entegrasyondur. Yüklemek için yönetici tarafından açıkça etkinleştirilmelidir.`
    );
  }

  return entry.loader();
}
