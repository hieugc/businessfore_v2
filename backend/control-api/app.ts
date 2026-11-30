import express from 'express';
import fsSync from 'node:fs';
import path from 'node:path';
import { errorMiddleware } from '../shared/errors.ts';
import { createAuthRouter } from './features/auth/routes.ts';
import { createCodegenRouter } from './features/codegen/routes.ts';
import { createManifestsRouter } from './features/manifests/routes.ts';
import { createMcpRouter } from './features/mcp/routes.ts';
import { createProjectsRouter } from './features/projects/routes.ts';
import { createPublicationRouter } from './features/publication/routes.ts';
import { createSimulationRouter } from './features/simulation/routes.ts';
import { AuthService } from './infrastructure/auth-service.ts';
import { SqliteWorkspaceStore } from './infrastructure/sqlite-store.ts';
import { GenerationWorker } from './workers/generation-worker.ts';

export interface ControlApiOptions {
  attachVite?: boolean;
  dbPath?: string;
  jwtSecret?: string;
  rootDir?: string;
  startWorker?: boolean;
}

export interface ControlApiApp extends express.Express {
  store?: SqliteWorkspaceStore;
  worker?: GenerationWorker;
}

export function resolveRepoRoot(explicitRoot?: string): string {
  const defaultRoot = path.resolve(import.meta.dirname || process.cwd(), '..', '..');
  const configuredRoot = explicitRoot?.trim() || process.env.BUSINESSFORGE_ROOT?.trim();
  if (
    configuredRoot &&
    configuredRoot !== '/' &&
    fsSync.existsSync(path.join(configuredRoot, 'package.json')) &&
    fsSync.existsSync(path.join(configuredRoot, 'studio'))
  ) {
    return path.resolve(configuredRoot);
  }
  return defaultRoot;
}

export function resolveDbPath(repoRoot: string, explicitDbPath?: string): string {
  const candidate = explicitDbPath?.trim() || process.env.BUSINESSFORGE_DB_PATH?.trim();
  if (candidate === ':memory:') return ':memory:';
  if (candidate && candidate !== '/' && path.basename(candidate) !== '') {
    try {
      const isDir = fsSync.existsSync(candidate) && fsSync.statSync(candidate).isDirectory();
      if (!isDir) return candidate;
    } catch {
      return candidate;
    }
  }
  return process.env.BUSINESSFORGE_TEST_MODE === '1'
    ? ':memory:'
    : path.join(repoRoot, '.businessforge', 'studio.db');
}

export async function createControlApiApp(options: ControlApiOptions = {}): Promise<ControlApiApp> {
  const repoRoot = resolveRepoRoot(options.rootDir);
  const resolvedDbPath = resolveDbPath(repoRoot, options.dbPath);

  const store = new SqliteWorkspaceStore(resolvedDbPath);
  await store.seedBootstrapData(repoRoot);
  const auth = new AuthService(store, options.jwtSecret);
  const worker = new GenerationWorker(store);
  if (options.startWorker) {
    worker.start();
  }

  const app: ControlApiApp = express();
  app.store = store;
  app.worker = worker;
  app.use(express.json({ limit: '4mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BusinessForge.ControlApi', storage: resolvedDbPath === ':memory:' ? 'memory-sqlite' : 'sqlite' });
  });

  app.use(createAuthRouter(store, auth));
  app.use(createProjectsRouter(store, auth));
  app.use(createManifestsRouter(store, auth));
  app.use(createCodegenRouter(store, auth));
  app.use(createSimulationRouter(store, auth));
  app.use(createPublicationRouter(store, auth));
  app.use(createMcpRouter(store, auth));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use(errorMiddleware);

  const studioDist = path.join(repoRoot, 'studio', 'dist');
  const useProdStatic = process.env.NODE_ENV === 'production' && fsSync.existsSync(studioDist);

  if (options.attachVite !== false) {
    if (useProdStatic) {
      app.use(express.static(studioDist));
      app.use((_req, res) => {
        res.sendFile(path.join(studioDist, 'index.html'));
      });
    } else {
      const [{ createServer: createViteServer }, { default: react }] = await Promise.all([
        import('vite'),
        import('@vitejs/plugin-react'),
      ]);
      const vite = await createViteServer({
        configFile: false,
        root: path.join(repoRoot, 'studio'),
        plugins: [react()],
        server: {
          middlewareMode: true,
          allowedHosts: true,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  return app;
}
