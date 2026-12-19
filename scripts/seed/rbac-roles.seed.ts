// FILE: scripts/seed/rbac-roles.seed.ts
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import {
  buildDefaultRbacRoles,
  type RbacRoleSeedRecord,
} from '../../src/lib/config/default-rbac-roles';
import type { RoleId } from '../../src/lib/types/constants';

export type { RbacRoleSeedRecord };

export function buildRbacRolesSeedData(): RbacRoleSeedRecord[] {
  return buildDefaultRbacRoles();
}

export async function seedRbacRoles(
  db: Firestore,
  options: { dryRun?: boolean; actorUid?: string } = {}
): Promise<{ count: number; roleIds: RoleId[] }> {
  const roles = buildRbacRolesSeedData();
  if (options.dryRun) {
    return {
      count: roles.length,
      roleIds: roles.map((r) => r.id),
    };
  }

  const batch = db.batch();
  for (const role of roles) {
    const ref = db.collection('rbac_roles').doc(role.id);
    batch.set(
      ref,
      {
        ...role,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: options.actorUid ?? 'system_phase0_seed',
      },
      { merge: true }
    );
  }
  await batch.commit();

  return {
    count: roles.length,
    roleIds: roles.map((r) => r.id),
  };
}
