// FILE: src/lib/hooks/useUserNamesMap.ts
import { useEffect, useMemo, useState } from 'react';
import { resolveUserNamesMap } from '@/lib/services/user-directory.service';

export function useUserNamesMap(
  uids: readonly (string | null | undefined)[],
  options: { orgId?: string | null } = {}
): Record<string, string> {
  const [namesMap, setNamesMap] = useState<Record<string, string>>({});

  const normalizedKey = useMemo(() => {
    const unique = Array.from(
      new Set(
        uids
          .map((u) => (u ?? '').trim())
          .filter(
            (u) =>
              u.length > 0 &&
              u !== 'system' &&
              u !== 'anonymous' &&
              u !== '—' &&
              u !== '-'
          )
      )
    ).sort();
    return unique.join('|');
  }, [uids]);

  const orgId = options.orgId ?? null;

  useEffect(() => {
    if (!normalizedKey) return;
    let cancelled = false;
    const list = normalizedKey.split('|');

    void resolveUserNamesMap(list, { orgId }).then((resolved) => {
      if (cancelled) return;
      if (Object.keys(resolved).length === 0) return;
      setNamesMap((prev) => ({ ...prev, ...resolved }));
    });

    return () => {
      cancelled = true;
    };
  }, [normalizedKey, orgId]);

  return namesMap;
}
