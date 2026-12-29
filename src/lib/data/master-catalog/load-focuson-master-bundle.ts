// FILE: src/lib/data/master-catalog/load-focuson-master-bundle.ts
import type { CatalogImportDomain } from '@/lib/utils/legacy-data-normalizer';

export interface LoadedMasterCatalogPreset {
  readonly domain: CatalogImportDomain;
  readonly filename: string;
  readonly payloadText: string;
}

/**
 * FocusON master katalog JSON paketlerini yalnızca yönetici talep ettiğinde
 * dinamik chunk (code-splitting) olarak yükler; ana istemci paketini şişirmez.
 */
export async function loadFocusonMasterCatalogPreset(
  domain: CatalogImportDomain
): Promise<LoadedMasterCatalogPreset> {
  if (domain === 'curriculum') {
    const mod = await import('./focuson-curriculum.json');
    return {
      domain,
      filename: 'focuson-curriculum.json',
      payloadText: JSON.stringify(mod.default ?? mod, null, 2),
    };
  }
  if (domain === 'youtube') {
    const mod = await import('./focuson-youtube.json');
    return {
      domain,
      filename: 'focuson-youtube.json',
      payloadText: JSON.stringify(mod.default ?? mod, null, 2),
    };
  }
  if (domain === 'tercih') {
    const mod = await import('./focuson-tercih.json');
    return {
      domain,
      filename: 'focuson-tercih.json',
      payloadText: JSON.stringify(mod.default ?? mod, null, 2),
    };
  }
  const mod = await import('./focuson-rag.json');
  return {
    domain: 'rag',
    filename: 'focuson-rag.json',
    payloadText: JSON.stringify(mod.default ?? mod, null, 2),
  };
}
