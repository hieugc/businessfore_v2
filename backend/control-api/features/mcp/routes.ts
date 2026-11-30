import { Router } from 'express';
import {
  handleMcpJsonRpc,
  listMcpResources,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOLS,
} from '../../../mcp/mcp-service.ts';
import type { AuthenticatedRequest } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

export function createMcpRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.get('/api/mcp/tools', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const ctx = {
      store,
      workspaceId: req.auth!.workspaceId,
      userName: req.auth!.userName,
      role: req.auth!.role,
    };
    res.json({
      server: MCP_SERVER_INFO.name,
      version: MCP_SERVER_INFO.version,
      protocolVersion: MCP_PROTOCOL_VERSION,
      endpoint: '/api/mcp',
      stdioCommand: 'npm run mcp',
      tools: MCP_TOOLS,
      resources: listMcpResources(ctx),
    });
  });

  router.post('/api/mcp', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const response = handleMcpJsonRpc(req.body, {
      store,
      workspaceId: req.auth!.workspaceId,
      userName: req.auth!.userName,
      role: req.auth!.role,
    });

    if (response === null) {
      res.status(204).end();
      return;
    }

    res.json(response);
  });

  return router;
}
