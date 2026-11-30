import test from 'node:test';
import assert from 'node:assert/strict';
import { login, listProjects, createProject, ApiError } from '../src/session-api.ts';

test('login verifies the authenticated workspace using the issued bearer', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url, options]);
    return Response.json(url.endsWith('/login') ? { token: 'test-token' } :
      { userId: 'u1', workspaceId: 'w1', role: 'Editor' });
  };
  const session = await login('editor', 'password', undefined, fetcher);
  assert.equal(session.workspaceId, 'w1');
  assert.equal(session.role, 'Editor');
  assert.equal(new Headers(calls[1][1].headers).get('authorization'), 'Bearer test-token');
  assert.equal(calls[0][0], '/api/auth/login');
});

test('project catalog sends bearer and abort signal', async () => {
  const controller = new AbortController();
  const rows = await listProjects('test-token', controller.signal, async (url, options) => {
    assert.equal(url, '/api/projects');
    assert.equal(options.signal, controller.signal);
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-token');
    return Response.json([{id: 'crm'}]);
  });
  assert.equal(rows[0].id, 'crm');
});

test('401 is distinguishable from a network failure and conflicts preserve API message', async () => {
  await assert.rejects(() => listProjects('expired', undefined, async () =>
    new Response(null, {status: 401})), e => e instanceof ApiError && e.status === 401);
  await assert.rejects(() => createProject('token', {slug:'crm',name:'CRM'}, undefined, async () =>
    Response.json({error:'Project already exists'}, {status:409})),
    e => e instanceof ApiError && e.status === 409 && e.message === 'Project already exists');
});
