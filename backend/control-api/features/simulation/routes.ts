import { Router } from 'express';
import { z } from 'zod';
import {
  buildFlowDraftFromPrompt,
  runTestSuite,
  simulateBusinessFlow,
  simulateRule,
  simulateWorkflow,
  validateManifest,
} from '../../../compiler/index.ts';
import { AppError, SLUG_PATTERN } from '../../../shared/errors.ts';
import type { AuthenticatedRequest } from '../../domain/models.ts';
import type { AuthService } from '../../infrastructure/auth-service.ts';
import type { SqliteWorkspaceStore } from '../../infrastructure/sqlite-store.ts';

const simulateSchema = z.object({
  ruleId: z.string().optional(),
  given: z.unknown().optional(),
  workflowId: z.string().optional(),
  currentStateId: z.string().optional(),
  triggerId: z.string().optional(),
  flowId: z.string().optional(),
  flowInput: z.record(z.string(), z.unknown()).optional(),
});

const flowDraftSchema = z.object({
  prompt: z.string().trim().min(3, 'Prompt must be at least 3 characters.').max(2000),
});

export function createSimulationRouter(store: SqliteWorkspaceStore, auth: AuthService): Router {
  const router = Router();

  router.post('/api/projects/:projectId/flows/draft', auth.requireAuth('Editor'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      throw new AppError(400, 'Invalid project id.');
    }
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = flowDraftSchema.parse(req.body ?? {});
    const flow = buildFlowDraftFromPrompt(body.prompt, project.manifest);
    const candidateManifest = {
      ...project.manifest,
      flows: [...(project.manifest.flows ?? []), flow],
    };
    const validation = validateManifest(candidateManifest);

    res.json({
      flow,
      validation,
    });
  });

  router.post('/api/projects/:projectId/simulate', auth.requireAuth('Viewer'), (req: AuthenticatedRequest, res) => {
    const projectId = String(req.params.projectId ?? '');
    if (!SLUG_PATTERN.test(projectId)) {
      throw new AppError(400, 'Invalid project id.');
    }
    const project = store.getProject(req.auth!.workspaceId, projectId);
    if (!project) {
      res.status(404).end();
      return;
    }

    const body = simulateSchema.parse(req.body ?? {});
    const suite = runTestSuite(project.manifest);

    let customRuleResult = null;
    if (body.ruleId) {
      const rule = (project.manifest.rules ?? []).find((r) => r.id === body.ruleId);
      if (rule) {
        customRuleResult = { ruleId: rule.id, given: body.given, ...simulateRule(rule, body.given) };
      }
    }

    let customWorkflowResult = null;
    if (body.workflowId && body.currentStateId && body.triggerId) {
      const wf = (project.manifest.workflows ?? []).find((w) => w.id === body.workflowId);
      if (wf) {
        customWorkflowResult = {
          workflowId: wf.id,
          currentStateId: body.currentStateId,
          triggerId: body.triggerId,
          ...simulateWorkflow(wf, body.currentStateId, body.triggerId),
        };
      }
    }

    let flowSimulationResult = null;
    if (body.flowId) {
      const flow = (project.manifest.flows ?? []).find((f) => f.id === body.flowId);
      if (flow) {
        const projectFixtures = store.fixturesByProject.get(project.id) ?? null;
        flowSimulationResult = simulateBusinessFlow(flow, body.flowInput ?? {}, project.manifest, 0, projectFixtures);
      }
    }

    res.json({
      suite,
      customRuleResult,
      customWorkflowResult,
      flowSimulationResult,
    });
  });

  return router;
}
