import { Router } from 'express';
import type { AuthService } from '../../infrastructure/auth-service.ts';

export function createMcpRouter(auth: AuthService): Router {
  const router = Router();

  router.get('/api/mcp/tools', auth.requireAuth('Viewer'), (_req, res) => {
    res.json({
      server: 'businessforge-studio-mcp',
      version: '1.0.0',
      tools: [
        { name: 'businessforge.validate_manifest', description: 'Validate BusinessManifest schema and cross-references' },
        { name: 'businessforge.compile_ir', description: 'Compile manifest to deterministic Business IR' },
        { name: 'businessforge.diff_revisions', description: 'Compute typed revision diff and SQL migration safety report' },
        { name: 'businessforge.emit_codegen', description: 'Generate SQL, C# CleanArchitecture, OpenAPI, TypeScript, Refine, and Tests' },
        { name: 'businessforge.run_acceptance_tests', description: 'Simulate validation rules and workflow transitions' },
        { name: 'businessforge.publish_main_ff', description: 'Verify fast-forward push readiness and quality gates' },
      ],
    });
  });

  return router;
}
