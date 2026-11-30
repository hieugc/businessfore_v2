import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { AppError, USERNAME_PATTERN } from '../../../shared/errors.ts';
import { parseRole, toPublicUser } from '../../domain/models.ts';
import type { AuthenticatedRequest, UserRecord } from '../../domain/models.ts';
import { AuthService, hashPassword, verifyPassword } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const loginSchema = z.object({
  username: z.string().optional(),
  password: z.string().optional(),
});

const registerSchema = z.object({
  username: z
    .string()
    .refine(
      (u) => u.trim().length > 0 && u.length >= 2 && u.length <= 64 && USERNAME_PATTERN.test(u),
      'Username must be 2-64 characters and contain only letters, digits, underscores and hyphens.'
    ),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  role: z.string().optional(),
});

const createUserSchema = z.object({
  username: z.string().optional(),
  password: z.string().optional(),
  role: z.string().optional(),
});

const updateRoleSchema = z.object({
  role: z.string().optional(),
});

export function createAuthRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body ?? {});
    const username = parsed.success && typeof parsed.data.username === 'string' ? parsed.data.username : '';
    const password = parsed.success && typeof parsed.data.password === 'string' ? parsed.data.password : '';
    if (!username.trim() || !password) {
      res.status(401).end();
      return;
    }

    const user = store.getUserByNormalizedName(username.toUpperCase());
    if (!user || !user.isActive || !verifyPassword(password, user.passwordHash)) {
      res.status(401).end();
      return;
    }

    const token = auth.signJwt(user);
    res.json({
      token,
      user: toPublicUser(user),
    });
  });

  router.get('/api/auth/me', auth.requireAuth(), (req: AuthenticatedRequest, res) => {
    res.json({
      userId: req.auth!.userId,
      workspaceId: req.auth!.workspaceId,
      role: req.auth!.role,
    });
  });

  router.post('/api/auth/register', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const body = registerSchema.parse(req.body ?? {});
    const role = parseRole(body.role, 'Viewer');
    if (!role) {
      throw new AppError(400, 'Invalid role. Must be Viewer, Editor, or Admin.');
    }

    const normalized = body.username.toUpperCase();
    if (store.getUserByNormalizedName(normalized)) {
      throw new AppError(409, 'A user with that username already exists in this workspace.');
    }

    const user: UserRecord = {
      id: crypto.randomUUID(),
      userName: body.username,
      normalizedUserName: normalized,
      passwordHash: hashPassword(body.password),
      workspaceId: req.auth!.workspaceId,
      role,
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    store.insertUser(user);

    res.status(201).json({
      id: user.id,
      username: user.userName,
      workspaceId: user.workspaceId,
      role: user.role,
    });
  });

  router.get('/api/users', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const users = store.listUsersByWorkspace(req.auth!.workspaceId).map(toPublicUser);
    res.json(users);
  });

  router.post('/api/users', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const body = createUserSchema.parse(req.body ?? {});
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || username.length < 2 || username.length > 64 || !USERNAME_PATTERN.test(username)) {
      res.status(400).json(['Username must be 2-64 characters and contain only letters, digits, underscores and hyphens.']);
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json(['Password must be at least 6 characters.']);
      return;
    }
    const role = parseRole(body.role);
    if (!role) {
      throw new AppError(400, 'Invalid role.');
    }
    const normalized = username.toUpperCase();
    if (store.getUserByNormalizedName(normalized)) {
      res.status(409).json(['A user with that username already exists in this workspace.']);
      return;
    }
    const user: UserRecord = {
      id: crypto.randomUUID(),
      userName: username,
      normalizedUserName: normalized,
      passwordHash: hashPassword(password),
      workspaceId: req.auth!.workspaceId,
      role,
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    store.insertUser(user);
    res.status(201).json(toPublicUser(user));
  });

  router.put('/api/users/:userId/role', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId ?? '');
    const existing = store.getUserById(userId);
    if (!existing || existing.workspaceId !== req.auth!.workspaceId) {
      throw new AppError(404, 'User not found in workspace');
    }
    const body = updateRoleSchema.parse(req.body ?? {});
    const newRole = parseRole(body.role);
    if (!newRole) {
      throw new AppError(400, 'Invalid role');
    }
    const updated = store.updateUserRole(userId, req.auth!.workspaceId, newRole);
    if (!updated) {
      throw new AppError(404, 'User not found in workspace');
    }
    res.json(toPublicUser(updated));
  });

  router.delete('/api/users/:userId', auth.requireAuth('Admin'), (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId ?? '');
    const existing = store.getUserById(userId);
    if (!existing || existing.workspaceId !== req.auth!.workspaceId) {
      throw new AppError(404, 'User not found');
    }
    if (existing.id === req.auth!.userId) {
      throw new AppError(400, 'Cannot delete the currently signed-in admin user.');
    }
    store.deleteUser(existing.id, req.auth!.workspaceId);
    res.json({ message: 'User deleted' });
  });

  return router;
}
