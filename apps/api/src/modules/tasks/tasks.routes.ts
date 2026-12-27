import { Router } from 'express';
import type { AuthService } from '@bridge/auth';
import {
  AppError,
  type TaskQueuePort,
  type TaskRecord,
  type TaskStatus,
} from '@bridge/shared';
import { createAuthenticate } from '../../http/middleware/authenticate.js';

export interface TaskStatusResponse {
  task_id: string;
  status: TaskStatus;
  owner: {
    user_id: string;
    role: string;
  };
  result?: unknown;
  error: string | null;
}

export function toTaskStatusResponse(task: TaskRecord): TaskStatusResponse {
  return {
    task_id: task.taskId,
    status: task.status,
    owner: {
      user_id: task.owner.userId,
      role: task.owner.role,
    },
    ...(task.result !== undefined ? { result: task.result } : {}),
    error: task.error ?? null,
  };
}

export function createTasksRouter(taskQueue: TaskQueuePort, authService: AuthService): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);

  router.get('/:id', authenticate, async (req, res, next) => {
    try {
      const user = req.user;
      if (!user) {
        throw AppError.unauthorized('Autentikasi diperlukan');
      }

      const rawTaskId = req.params.id;
      const taskId = Array.isArray(rawTaskId) ? rawTaskId[0] : rawTaskId;
      if (!taskId) {
        throw AppError.notFound('Tugas tidak ditemukan');
      }

      const task = await taskQueue.getTask(taskId);

      if (!task) {
        throw AppError.notFound('Tugas tidak ditemukan');
      }

      if (task.owner.userId !== user.id && user.role !== 'admin') {
        throw AppError.forbidden('Akses ditolak');
      }

      res.status(200).json(toTaskStatusResponse(task));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
