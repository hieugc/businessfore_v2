import crypto from 'node:crypto';
import type { NextFunction, Response } from 'express';
import { ROLE_RANK } from '../domain/models.ts';
import type { AuthContext, AuthenticatedRequest, Role, UserRecord } from '../domain/models.ts';
import type { SqliteWorkspaceStore } from './sqlite-store.ts';

const TOKEN_LIFETIME_SECONDS = 3600;

function base64UrlEncode(data: Buffer | string): string {
  return Buffer.from(data)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLength), 'base64');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class AuthService {
  private readonly store: SqliteWorkspaceStore;
  private readonly jwtSecret: string;

  constructor(store: SqliteWorkspaceStore, jwtSecret?: string) {
    this.store = store;
    this.jwtSecret = jwtSecret || process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
  }

  signJwt(user: UserRecord): string {
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        sub: user.id,
        unique_name: user.userName,
        workspace_id: user.workspaceId,
        role: user.role,
        iss: 'businessforge',
        aud: 'businessforge',
        iat: now,
        exp: now + TOKEN_LIFETIME_SECONDS,
      })
    );
    const signingInput = `${header}.${payload}`;
    const signature = base64UrlEncode(
      crypto.createHmac('sha256', this.jwtSecret).update(signingInput).digest()
    );
    return `${signingInput}.${signature}`;
  }

  verifyJwt(token: string): AuthContext | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', this.jwtSecret).update(`${header}.${payload}`).digest()
    );
    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    try {
      const parsed = JSON.parse(base64UrlDecode(payload).toString('utf8')) as {
        sub?: string;
        workspace_id?: string;
        role?: string;
        iss?: string;
        aud?: string;
        exp?: number;
      };
      const now = Math.floor(Date.now() / 1000);
      if (
        parsed.iss !== 'businessforge' ||
        parsed.aud !== 'businessforge' ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= now ||
        !parsed.sub ||
        !parsed.workspace_id ||
        !parsed.role ||
        !(parsed.role in ROLE_RANK)
      ) {
        return null;
      }

      const user = this.store.getUserById(parsed.sub);
      if (
        !user ||
        !user.isActive ||
        user.workspaceId !== parsed.workspace_id ||
        user.role !== parsed.role
      ) {
        return null;
      }

      return {
        userId: user.id,
        userName: user.userName,
        workspaceId: user.workspaceId,
        role: user.role,
      };
    } catch {
      return null;
    }
  }

  requireAuth(minRole?: Role) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const ctx = this.verifyJwt(token);
      if (!ctx) {
        res.status(401).json({ error: 'Invalid or expired token.' });
        return;
      }
      if (minRole && ROLE_RANK[ctx.role] < ROLE_RANK[minRole]) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }
      req.auth = ctx;
      next();
    };
  }
}
