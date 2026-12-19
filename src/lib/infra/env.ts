import rawFirebaseConfig from '../../../firebase-applet-config.json';

export interface FirebaseRuntimeConfig {
  readonly projectId: string;
  readonly appId: string;
  readonly apiKey: string;
  readonly authDomain: string;
  readonly firestoreDatabaseId: string;
  readonly storageBucket: string;
  readonly messagingSenderId: string;
  readonly measurementId: string;
  readonly oAuthClientId: string;
  readonly recaptchaSiteKey: string;
}

export interface AppEnv {
  readonly mode: string;
  readonly isDev: boolean;
  readonly isProd: boolean;
  readonly googleMapsApiKey: string;
  readonly firebase: FirebaseRuntimeConfig;
}

function readOptionalEnvString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function requireNonEmptyString(
  value: unknown,
  keyName: string,
  isDev: boolean
): string {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) {
    const message = `[env] Kritik yapılandırma değişkeni eksik veya boş: "${keyName}". Lütfen firebase-applet-config.json veya .env dosyasını kontrol edin.`;
    if (isDev) {
      throw new Error(message);
    }
    throw new Error(`Eksik yapılandırma: ${keyName}`);
  }
  return normalized;
}

function buildEnv(): AppEnv {
  const metaEnv = (import.meta.env ?? {}) as Partial<ImportMetaEnv>;
  const isDev = Boolean(metaEnv.DEV);
  const isProd = Boolean(metaEnv.PROD);
  const mode = readOptionalEnvString(metaEnv.MODE) || (isProd ? 'production' : 'development');

  const firebase: FirebaseRuntimeConfig = Object.freeze({
    projectId: requireNonEmptyString(rawFirebaseConfig.projectId, 'firebase.projectId', isDev),
    appId: requireNonEmptyString(rawFirebaseConfig.appId, 'firebase.appId', isDev),
    apiKey: requireNonEmptyString(rawFirebaseConfig.apiKey, 'firebase.apiKey', isDev),
    authDomain: requireNonEmptyString(rawFirebaseConfig.authDomain, 'firebase.authDomain', isDev),
    firestoreDatabaseId: requireNonEmptyString(
      rawFirebaseConfig.firestoreDatabaseId,
      'firebase.firestoreDatabaseId',
      isDev
    ),
    storageBucket: readOptionalEnvString(rawFirebaseConfig.storageBucket),
    messagingSenderId: readOptionalEnvString(rawFirebaseConfig.messagingSenderId),
    measurementId: readOptionalEnvString(rawFirebaseConfig.measurementId),
    oAuthClientId: readOptionalEnvString(rawFirebaseConfig.oAuthClientId),
    recaptchaSiteKey: readOptionalEnvString(rawFirebaseConfig.recaptchaSiteKey),
  });

  const googleMapsApiKey = readOptionalEnvString(metaEnv.VITE_GOOGLE_MAPS_API_KEY);

  return Object.freeze({
    mode,
    isDev,
    isProd,
    googleMapsApiKey,
    firebase,
  });
}

export const env: AppEnv = buildEnv();
