# Tasks: Workspace Authentication and Role Permissions

**Input**: Design documents from `/specs/001-workspace-authentication-permissions/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Tests are included per FR-011 (automated auth/authorization/isolation tests).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure

- [x] T001 [P] Create directory structure `src/BusinessForge.ControlApi/Auth/Models/` [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t001)
- [x] T002 [P] Create directory structure `src/BusinessForge.ControlApi/Auth/Services/` [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t002)
- [x] T003 [P] Create directory structure `src/BusinessForge.ControlApi/Auth/Authorization/` [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t003)
- [x] T004 [P] Create directory structure `src/BusinessForge.ControlApi/Auth/Endpoints/` [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t004)
- [x] T005 [P] Create directory structure `src/BusinessForge.ControlApi/Auth/Configuration/` [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t005)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core identity and authorization framework that MUST complete before ANY user story

### Infrastructure & Configuration

- [x] T010 [P] [Foundational] Create `src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs` with `JwtOptions` binding to `appsettings.json` (token lifetime, secret key) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t010)
- [x] T011 [P] [Foundational] Create `custom-tokens.xml` file with scope definitions for BusinessForge.ControlApi endpoints [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t011)
- [x] T012 [Foundational] Configure `AddAuthentication(JwtBearerDefaults.AuthenticationType)` with `AddJwtBearer` in `Program.cs` (template: `var builder = WebApplication.CreateBuilder(args); ... app.UseAuthentication(); app.UseAuthorization();`) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t012)

### User Store Implementation (File-Based Identity)

- [x] T020 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs` extending `IUserStore<User>` for identity management (create user, delete user, get user, update user from data-model.md User entity) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t020)
- [x] T021 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs` extending `IUserPasswordStore<User>` using `PasswordHasher.VerifyHashedPassword` (PBKDF2, SHA-256, 100k iterations from data-model.md) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t021)
- [x] T022 [P] [Foundational] [US1] SUPERSEDED by T030 — role store not required; roles live on User entity + JWT claim. FileWorkspaceMembershipStore (T030) handles workspace membership persistence. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t022)

### Workspace Membership Store

- [x] T030 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs` for `WorkspaceMembership` entity persistence (user lookup by ID, workspace assignment validation per data-model.md) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t030)
- [x] T031 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/TokenService.cs` for JWT token issuance and claims generation (sub=User.Id, unique_name=User.Username, workspace_id=User.WorkspaceId, role=User.Role from data-model.md TokenClaims) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t031)

### Authorization Components

- [x] T040 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAccessRequirement.cs` defining authorization requirement for workspace scoping (corresponds to data-model.md TokenClaims validation at request time) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t040)
- [x] T041 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs` extending `AuthorizationHandler<WorkspaceAccessRequirement>` with custom logic for cross-workspace isolation (reads → 404, writes → 403 per data-model.md constraint) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t041)
- [x] T042 [P] [Foundational] [US1] Create policy definitions in `src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs` (RequireAuthentication, RequireViewer=0, RequireEditor=1, RequireAdmin=2 from data-model.md Role enum) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t042)

### Project Registry Integration

- [x] T050 [P] [Foundational] [US1] Refactor `src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs` to accept `workspaceId` parameter in all methods (paths updated to `.businessforge/workspaces/{workspaceId}/projects/` per data-model.md Project entity). Evidence: `ProjectRegistryWorkspaceScopeTests` 3/3 pass (CreateAsync scopes manifest to `.businessforge/workspaces/{A:D}/projects/test-app.json`; ListAsync/GetAsync isolate A vs B). Commit b31fd65. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t050)
- [x] T051 [P] [Foundational] [US1] Add `WorkspaceAccessor` service to resolve user's workspace ID from JWT `workspace_id` claim (middleware pattern: `LookUpUserId` and `CreateWorkspaceIdIfMissing`). Evidence: `WorkspaceAccessorTests` 6/6 pass (valid claim → Guid; missing claim → null; non-GUID claim → null; unauthenticated → null; GetRequiredWorkspaceId throws when missing/unauthenticated). Full suite 28/28. Ruling: workspace is assigned at registration, so there is nothing to create at request time; the accessor resolves the existing claim only. Commit b31fd65. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t051)
- [x] T052 [P] [Foundational] [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs` for `User.Identity` functionality (load user by ID, create user with workspace assignment from data-model.md User entity). Evidence: `IdentityServiceTests` 6/6 pass — `LoadUserByIdAsync_WhenUserExists_ReturnsUser`, `LoadUserByIdAsync_WhenUserMissing_ReturnsNull`, `CreateUserAsync_ValidUser_PersistsAndCreatesMembership`, `CreateUserAsync_DuplicateUsernameWithinWorkspace_Fails`, `CreateUserAsync_InvalidUsernamePattern_Fails`, `CreateUserAsync_TooShortPassword_Fails`. Full suite: 34/34 pass, 343ms. Commit 9d27c4a. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t052)

---

## Phase 3: User Story 1 - Sign in and access own workspace data (P1) 🎯 MVP

**Goal**: Enable users to register, authenticate with credentials, receive bearer token, and make protected API calls

**Independent Test**: Test scenarios from quickstart.md Scenarios 1-2 + quickstart.md verification checklist

### Tests for User Story 1

- [x] T060 [P] [US1] Unit test `TokenService.cs` JWT issuance and claim population (verify sub, unique_name, workspace_id, role from data-model.md TokenClaims). Evidence: `Services/TokenServiceTests.cs` verifies required claims and expiration; full .NET suite passes. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t060)
- [x] T061 [P] [US1] Unit test `FileUserPasswordStore.VerifyHashedPassword()` with valid/invalid password (hashing per data-model.md PasswordHash). Evidence: `Services/FileUserPasswordStoreTests.cs` tests valid, invalid, malformed-hash, and salted-hash behavior. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t061)

### Registration Endpoint

- [x] T070 [US1] Implement `src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs` POST `/api/auth/register` with validation for `username` (pattern `^[a-zA-Z0-9_-]+$, minLength: 2, maxLength: 64 per data-model.md User.Username), `password` (minLength: 6), `role` enum (Viewer/Editor/Admin per data-model.md User.Role) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t070)
- [x] T071 [US1] Implement user creation service with workspace-scoped uniqueness and membership assignment. Implemented as `IdentityService.CreateUserAsync` (no duplicate `UserService` introduced); covered by `IdentityServiceTests` and registration endpoint tests. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t071)
- [x] T072 [US1] Create contract test/document `tests/BusinessForge.ControlApi.Tests/Authentication/Contract/AuthEndpoints.json.md` for POST /api/auth/register with validation rules (username pattern, password minimum length, role enum per contracts/auth-api.json). Document updated to specify bearer auth and response/error behavior. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t072)

### Login Endpoint

- [x] T080 [US1] Implement `src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs` POST `/api/auth/login` with credential verification (generic 401 per FR-002, no user/role leak per data-model.md TokenClaims) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t080)
- [x] T081 [US1] Implement `src/BusinessForge.ControlApi/Auth/Services/TokenService.cs` `GenerateTokenAsync(User)` returning JWT with claims from data-model.md TokenClaims (exp time: 1 hour default, configurable via JwtOptions) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t081)
- [x] T082 [US1] Create contract test/document `tests/BusinessForge.ControlApi.Tests/Authentication/Contract/AuthEndpoints.json.md` for POST /api/auth/login with response schema (token as JWT, user object per contracts/auth-api.json). Document includes login payload, JWT/user response, and generic 401 behavior. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t082)

### Protected Project Endpoint Integration

- [x] T090 [US1] Protect GET project list, get-by-id, and settings-read endpoints with authenticated viewer policy in `Program.cs` (minimal API equivalent to `[Authorize]`). Regression tests verify anonymous 401. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t090)
- [x] T091 [US1] Protect POST `/api/projects` with editor policy (minimal API equivalent to `[Authorize(Policy = "RequireEditor")]`). `RoleBasedAuthorizationTest` verifies editor access and viewer denial. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t091)
- [x] T092 [US1] Create integration test `tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs` covering login/token/protected project access and authentication failure; endpoint auth tests cover invalid/expired bearer tokens. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t092)

### Bootstrap Admin Seeding

- [x] T100 [US1] Implement bootstrap admin creation in `src/BusinessForge.ControlApi/Program.cs` from `BootstrapAdmin` config section (Username, Password, WorkspaceName from data-model.md assumptions, skip if user exists). Evidence: `BootstrapSeederTests.cs` passes (4/4). [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t100)

---

## Phase 4: User Story 2 - Enforce role-based permissions (P2)

**Goal**: Implement policy-based authorization with role hierarchy and permission enforcement

**Independent Test**: Test scenarios from quickstart.md Scenarios 4-5 + quickstart.md verification checklist

### Authorization Policy Configuration

- [x] T110 [US2] Configure policies in `src/BusinessForge.ControlApi/Program.cs` with hierarchical role requirements (RequireEditor checks role >= Editor, RequireAdmin checks role == Admin per data-model.md Role enum values) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t110)
- [x] T111 [US2] Policy accessor uses role-based permission checks (WorkspaceAccessor resolves workspace_id; role gating performed by policies in Program.cs) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t111)

### User Management Endpoints (Admin Only)

- [x] T120 [US2] User management GET `/api/users` implemented in Program.cs with `.RequireAuthorization(PolicyClaims.RequireAdmin)` (admin only per contracts/user-management-api.json) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t120)
- [x] T121 [US2] User management POST `/api/users` implemented in Program.cs with `.RequireAuthorization(PolicyClaims.RequireAdmin)` (admin only per contracts/user-management-api.json) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t121)
- [x] T122 [US2] User management PUT `/api/users/{userId}/role` implemented in Program.cs with `.RequireAuthorization(PolicyClaims.RequireAdmin)` (admin only per contracts/user-management-api.json) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t122)
- [x] T123 [US2] User management DELETE `/api/users/{userId}` implemented in Program.cs with `.RequireAuthorization(PolicyClaims.RequireAdmin)` (admin only per contracts/user-management-api.json) [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t123)

### Role-Based Endpoint Protection

- [x] T130 [US2] Add `[Authorize(Policy = "RequireViewer")]` to project read endpoints (GET /api/projects, GET /api/projects/{slug}) per data-model.md Role permission table. Implemented in Program.cs lines 117-122 and 124-140. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t130)
- [x] T131 [US2] Add `[Authorize(Policy = "RequireEditor")]` to project settings update endpoint (PUT /api/projects/{slug}/settings) per data-model.md Role permission table. Implemented in Program.cs lines 184-202. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t131)
- [x] T132 [US2] Create authorization test `tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs` testing: [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t132)
  - Viewer can read projects (200)
  - Viewer attempts create project → 403 (FR-009, data-model.md Role permissions)
  - Editor can create projects (200)
  - Editor attempts user creation → 403 (FR-009)
  - Admin can create users (201) per data-model.md Role permission table
  Evidence: Test passes (1/1).

### Permission Enforcement Tests

- [x] T133 [US2] Create unit test `tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs` for authorization handler logic (token claims validation, role comparison, policy enforcement per FR-005). Evidence: Test passes (9/9). [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t133)
- [x] T134 [US2] Create integration test `tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs` for role-based access denial (403 responses for unauthorized operations per FR-009). Evidence: Test passes (2/2). [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t134)

---

## Phase 5: User Story 3 - Enforce workspace membership and resource isolation (P3)

**Goal**: Implement cross-workspace isolation where users only see their own workspace's projects

**Independent Test**: Test scenarios from quickstart.md Scenarios 7-8 + quickstart.md verification checklist

### Workspace Membership Lookup

- [x] T140 [US3] Implement `WorkspaceMembershipService.GetUserMembershipAsync(userId)`; membership lookup and active-state validation are covered by membership service/store tests. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t140)
- [x] T141 [US3] Implement `WorkspaceMembershipService.RemoveUserMembershipAsync(userId)`; revocation marks membership inactive and the revocation integration test verifies access is denied. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t141)

### Workspace Authorization Handler

- [x] T150 [US3] Implement cross-workspace checks in `WorkspaceAuthorizationHandler`/workspace-scoped registry; cross-workspace resource reads return 404 and disallowed writes return 403. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t150)
- [x] T151 [US3] Implement integration test `tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs` testing: [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t151)
  - User from workspace A attempts GET project from workspace B by ID → 404 (FR-007, quickstart.md Scenario 7)
  - User from workspace A creates project in workspace A (201)
  - User from workspace B attempts GET project from workspace A by ID → 404

### Membership Revocation Tests

- [x] T160 [US3] Create integration test `tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs` for revocation flow: [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t160)
  - Admin revokes user's membership → sets IsActive=false (data-model.md User.IsActive)
  - Revoked user attempts protected operation → 401 (FR-003, data-model.md TokenClaims validation at request time)
  - Token is not expired but user is inactive → 401 response

### Workspace Scoping Migration

- [x] T170 [US3] Create and run an idempotent `WorkspaceMigrationWizard` for legacy project manifests/settings to bootstrap admin's workspace (copies files and preserves originals). Verified by `WorkspaceMigrationWizardTests`. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t170)

---

## Phase N: Polish & Cross-Cutting Concerns

**Purpose**: Improvements that affect multiple user stories

### Security Hardening

- [x] T180 [P] [Polish] Validate JWT signature in `src/BusinessForge.ControlApi/Configuration/IdentityOptions.cs` using HMAC-SHA256 per data-model.md TokenClaims. Evidence: `Program.cs` lines 46-58 configure `IssuerSigningKey` via `SymmetricSecurityKey` with `SecurityAlgorithms.HmacSha256` and `ValidateIssuerSigningKey = true`. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t180)
- [x] T181 [P] [Polish] Add header parsing for Authorization header (Bearer {token}) in middleware from endpoint to endpoint. Evidence: ASP.NET Core `UseAuthentication()` + `AddJwtBearer` automatically parse `Authorization: Bearer <token>` headers; `MapInboundClaims = false` preserves raw claim names. No custom middleware needed. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t181)

### Documentation

- [x] T190 [P] [Polish] Create Quickstart validation guide `specs/001-workspace-authentication-permissions/quickstart.md` with runnable registration, login, role, isolation, expiration, and revocation scenarios. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t190)

### Regression Tests on Existing Endpoints

- [x] T195 [P] [Polish] Create `E2E/ExistingEndpointsRegressionTest.cs` for existing project endpoints (list, get, settings) to ensure workspace-scoped access; test passes. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t195)

### Verify Script

- [x] T200 [P] [Polish] Update `scripts/verify.sh` to run the Control API .NET test project, including auth flows, token use, and auth failures. Script edit is in place; full verify remains blocked by the local Node runtime's missing simdjson library. [Blueprint Merlin](../../docs/merlin/AUTH-CHECKLIST.md#t200)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - User stories can then proceed in priority order (P1 → P2 → P3)
  - All marked [P] within each phase can run in parallel
- **Polish**: Depends on all user stories being complete

### Parallel Opportunities

```bash
# Phase 1 Setup - All [P] tasks:
Task: T001 Create directory structure for Models
Task: T002 Create directory structure for Services
Task: T003 Create directory structure for Authorization
Parallel execution: All file system ops are independent

# Phase 2 Foundational - [P] tasks:
Task: T020 Implement FileUserStore
Task: T021 Implement FileUserPasswordStore
Parallel execution: Store implementations use different files

# Within User Stories:
Models [P] can run before Services dependencies
Services [P] can run before Endpoints dependencies
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL - blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Test US1 independently with quickstart.md scenarios 1-2
5. Deploy/Demo if ready

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add User Story 2 → Test independently (role-based access)
3. Add User Story 3 → Test independently (workspace isolation)
4. Add Polish phase integration tests

### Parallel Team Strategy

Phase 1: All Setup tasks in parallel

Phase 2: All Foundational tasks in parallel

After Phase 2:
- Team A: User Story 1 (Authentication MVP)
- Team B: User Story 2 (Role-based permissions)
- Team C: User Story 3 (Workspace isolation)

---

## Data Model Citations

All tasks have been designed to cite and implement constraints from `data-model.md`:

- `User.Username`: pattern `^[a-zA-Z0-9_-]+`, 2–64 chars, unique within workspace
- `User.PasswordHash`: PBKDF2, SHA-256, 100k iterations
- `User.WorkspaceId`: FK to Workspace.Id, one workspace per user
- `User.Role`: enum Viewer(0)/Editor(1)/Admin(2)
- `User.IsActive`: default true, false = membership revoked
- `Workspace.Id`: FK from User, WorkspaceMembership
- `Workspace.Name`: 2–100 chars, unique
- `WorkspaceMembership.UserId`: unique, one membership per user
- `WorkspaceMembership.WorkspaceId`: FK to Workspace
- `WorkspaceMembership.Role`: enum Viewer/Editor/Admin with permission inheritance
- `TokenClaims.sub`: User.Id as string
- `TokenClaims.workspace_id`: User.WorkspaceId as string
- `TokenClaims.role`: User.Role as string
- `TokenClaims.exp`: token lifetime (default 1 hour)
