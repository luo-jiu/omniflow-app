import type { UploadManager } from '@/modules/upload-center/engine/upload-manager';
import { UPLOAD_TASK_STATUS } from '@/modules/upload-center/model/upload-task.types';

/** The upload center can retry a failed task with the same staged file. */
export function releaseAfterStagedUpload(manager: Pick<UploadManager, 'getTask' | 'subscribe'>, taskId: string, release: (imported: boolean) => void) {
  function check() {
    const task = manager.getTask(taskId);
    if (!task || task.status === UPLOAD_TASK_STATUS.SUCCESS || task.status === UPLOAD_TASK_STATUS.CANCELED) {
      unsubscribe();
      release(task?.status === UPLOAD_TASK_STATUS.SUCCESS);
    }
  }
  const unsubscribe = manager.subscribe(event => {
    if ((event.type === 'task' && event.task.id === taskId)
      || (event.type === 'records' && event.removedTaskIds.includes(taskId))) check();
  });
  check();
}
