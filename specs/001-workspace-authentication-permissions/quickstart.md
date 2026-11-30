# Quickstart: Workspace Authentication Validation Guide

**Date**: 2026-11-19

This guide documents runnable validation scenarios to prove the authentication and authorization feature works end-to-end.

## Prerequisites

- Control plane running (via `dotnet run` in BusinessForge.ControlApi)
- Configuration (`appsettings.json`) with BootstrapAdmin section (see below)
- HTTP client (curl, Postman, or browser)

## Bootstrap Configuration

Add to `appsettings.json`:

```json
{
  "BootstrapAdmin": {
    "Username": "admin",
    "Password": "ChangeMe123!",
    "WorkspaceName": "Default"
  }
}
```

Start control plane:

```bash
dotnet run --project src/BusinessForge.ControlApi
```

Server starts at http://localhost:5000

---

## Validation Scenarios

### Scenario 1: Bootstrap Admin Login → Get Token

**Goal**: Verify bootstrap admin can login and receive a valid JWT token.

**Steps**:
```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "username": "admin", "password": "ChangeMe123!" }'
```

**Expected Response**:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCIs...",
  "user": {
    "id": "guid-string",
    "username": "admin",
    "workspaceId": "guid-string",
    "role": "Admin"
  }
}
```

**Test**: Token is valid JWT, user has Admin role.

---

### Scenario 2: Admin Creates User with Editor Role

**Goal**: Verify admin can create a new user and assign Editor role.

**Pre-requisites**: Token from Scenario 1 (`Authorization: Bearer <token>`)

**Steps**:
```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "username": "editor",
    "password": "EditorPass456!",
    "role": "Editor"
  }'
```

**Expected Response**:
```json
{
  "id": "guid-string",
  "username": "editor",
  "workspaceId": "guid-string",
  "role": "Editor"
}
```

**Test**: User created with Editor role assigned.

---

### Scenario 3: Admin Edits Their Own Token to Keep Valid

**Note**: In this MVP, tokens do not refresh. Regenerate admin token if needed by re-running Scenario 1.

---

### Scenario 4: Login as Editor → Create Project (Success)

**Goal**: Verify Editor user can create projects.

**Pre-requisites**: Login as editor first:
```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "username": "editor", "password": "EditorPass456!" }'
```

Get `editor_token` from response.

**Create a project**:
```bash
curl -X POST http://localhost:5000/api/projects \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <editor_token>" \
  -d '{ "slug": "my-test-project", "name": "My Test Project", "description": "A test" }'
```

**Expected Response**:
```json
{
  "id": "my-test-project",
  "name": "My Test Project",
  "description": "A test",
  "entityCount": 0,
  "file": "my-test-project.json",
  "settings": { ... }
}
```

**Test**: 201 Created with project data.

---

### Scenario 5: Editor Attempts User Creation (403)

**Goal**: Verify Editor cannot create users (admin-only operation).

**Steps**:
```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <editor_token>" \
  -d '{ "username": "viewer2", "password": "Viewer123!", "role": "Viewer" }'
```

**Expected Response**:
```json
{
  "error": "Admin privileges required."
},
403 Forbidden
```

**Test**: 403 Forbidden returned.

---

### Scenario 6: Viewer Attempts Project Creation (403)

**Goal**: Verify Viewer (after login) cannot create projects.

**Pre-requisites**: First create a viewer user (needs Admin token):
```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_token>" \
  -d '{ "username": "viewer", "password": "Viewer123!", "role": "Viewer" }'
```

Now login as viewer:
```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "username": "viewer", "password": "Viewer123!" }'
```

Get `viewer_token` and try to create project:

```bash
curl -X POST http://localhost:5000/api/projects \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <viewer_token>" \
  -d '{ "slug": "viewer-project", "name": "Viewer Project", "description": "" }'
```

**Expected Response**:
```json
{
  "error": "Editor privileges required."
},
403 Forbidden
```

**Test**: 403 Forbidden returned.

---

### Scenario 7: Cross-Workspace Isolation (404)

**Goal**: Verify two workspaces cannot see each other's projects.

**Setup**: This scenario assumes second workspace already exists. If not, create a second workspace configuration in `appsettings.json` (for testing, both work on same process, just logically separated).

**Steps**:
1. Login as admin from workspace A: get `admin_token`
2. Login as editor from workspace B: get `editor_token`
3. As editor from workspace B, attempt to read workspace A's project by ID:

```bash
curl -X GET http://localhost:5000/api/projects/my-test-project \
  -H "Authorization: Bearer <editor_token>"
```

**Expected Response**:
```json
{
  "error": "Project not found"
},
404 Not Found
```

**Test**: Cross-workspace read returns 404 (not 403), preventing enumeration.

---

### Scenario 8: Token Expiry (401)

**Goal**: Verify expired tokens are rejected with 401.

**Setup**: Wait for token to expire (>1 hour), or configure shorter token lifetime for testing:

```json
{
  "JwtOptions": {
    "ExpTimeMinutes": 5
  }
}
```

Restart server, get a fresh token, wait 5+ minutes, then use same token:

```bash
curl -X GET http://localhost:5000/api/projects \
  -H "Authorization: Bearer <expired_token>"
```

**Expected Response**:
```json
{
  "error": "Authentication failed."
},
401 Unauthorized
```

**Test**: 401 Unauthorized (not 403 Forbidden).

---

### Scenario 9: Membership Revocation (401)

**Goal**: Verify membership revocation immediately blocks access.

**Setup**:
1. Create a test user: `viewer2`
2. Login and get `viewer2_token`
3. Login as admin, revoke viewer2's membership:

```bash
curl -X DELETE http://localhost:5000/api/users/{viewer2-guid} \
  -H "Authorization: Bearer <admin_token>"
```

4. Login as viewer2 again (token still valid):
```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{ "username": "viewer2", "password": "Viewer2Pass!" }'
```

Regenerated token includes `IsActive=false`. Try to access projects:

```bash
curl -X GET http://localhost:5000/api/projects \
  -H "Authorization: Bearer <new-token>"
```

**Expected Response**:
```json
{
  "error": "Authentication failed."
},
401 Unauthorized
```

**Test**: Revoked membership blocks access even with unexpired token.

---

## Special Test: Health Endpoint (Public)

**Goal**: Verify `/health` is accessible without auth.

**Steps**:
```bash
curl http://localhost:5000/health
```

**Expected Response**:
```json
{
  "status": "ok",
  "service": "BusinessForge.ControlApi"
}
```

**Test**: 200 OK, no token required.

---

## Verification Checklist

- [ ] Scenario 1: Bootstrap admin login succeeds
- [ ] Scenario 2: Admin creates user with Editor role
- [ ] Scenario 4: Editor can create projects
- [ ] Scenario 5: Editor cannot create users (403)
- [ ] Scenario 6: Viewer cannot create projects (403)
- [ ] Scenario 7: Cross-workspace read returns 404
- [ ] Scenario 8: Expired token returns 401
- [ ] Scenario 9: Revoked membership blocks access (401)
- [ ] Special Test: Health endpoint is public (200)

---

## Automated Test Commands (xUnit)

Run via test runner:

```bash
cd tests/BusinessForge.ControlApi.Tests
dotnet test --filter "FullyQualifiedName~Authentication"
dotnet test --filter "FullyQualifiedName~Authorization"
dotnet test --filter "FullyQualifiedName~WorkspaceIsolation"
```

Or specific scenario:

```bash
dotnet test --filter "FullyQualifiedName~CrossWorkspaceRead"
```
