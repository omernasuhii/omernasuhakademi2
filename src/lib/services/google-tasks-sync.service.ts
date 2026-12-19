// FILE: src/lib/services/google-tasks-sync.service.ts
import { errorService } from '@/lib/services/error.service';
import type { DailyProgramTask } from '@/lib/types/domains/academic';

const GOOGLE_TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';

export interface GoogleTasksSyncResult {
  syncedCount: number;
  skippedCount: number;
  taskListTitle: string;
}

export async function syncDayTasksToGoogleTasks(params: {
  dateKey: string;
  tasks: readonly DailyProgramTask[];
}): Promise<GoogleTasksSyncResult> {
  if (params.tasks.length === 0) {
    return {
      syncedCount: 0,
      skippedCount: 0,
      taskListTitle: '@default',
    };
  }

  try {
    const [registryMod, oauthMod, firebaseInfra] = await Promise.all([
      import('@/lib/integrations/google/registry'),
      import('@/lib/integrations/google/incremental-oauth'),
      import('@/lib/infra/firebase'),
    ]);

    let accessToken = firebaseInfra.getAccessToken();
    if (
      !accessToken ||
      !oauthMod.hasGrantedGoogleScopes([GOOGLE_TASKS_SCOPE])
    ) {
      const oauthResult = await oauthMod.requestIncrementalGoogleScopes([
        GOOGLE_TASKS_SCOPE,
      ]);
      accessToken = oauthResult.accessToken;
    }

    if (!accessToken) {
      throw new Error('Google Tasks erişim izni alınamadı.');
    }

    const tasksAdapter = await registryMod.loadGoogleIntegration('tasks');

    let syncedCount = 0;
    for (const task of params.tasks) {
      const title = `[Allesta ${params.dateKey}] ${task.type} (${task.targetCount} hedef)`;
      await tasksAdapter.createTask(accessToken, title);
      syncedCount += 1;
    }

    return {
      syncedCount,
      skippedCount: params.tasks.length - syncedCount,
      taskListTitle: 'Görevlerim (@default)',
    };
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      operation: 'syncDayTasksToGoogleTasks',
      metadata: { dateKey: params.dateKey, count: params.tasks.length },
    });
    throw error;
  }
}
