# Implementation Plan: Workspace Authentication and Role Permissions

**Branch**: `001-workspace-authentication-permissions` | **Date**: 2026-11-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-workspace-authentication-permissions/spec.md`

## Summary

Implement ASP.NET Core Identity with JWT Bearer authentication and policy-based authorization for the BusinessForge Control API. Add workspace membership, tenant/resource scoping, and isolation with role-based permissions (Viewer, Editor, Admin). The solution uses standard ASP.NET Core mechanisms without ABP dependency. The existing `ProjectRegistry` API surface will be protected behind authentication and authorization policies.

## Technical Context

**Language/Version**: C# 13 / .NET 10.0 (SDK 10.0.100 pinned via global.json)

**Primary Dependencies**:
- Microsoft.AspNetCore.Identity (for user management and password hashing)
- Microsoft.AspNetCore.Authentication.JwtBearer (for JWT token validation)
- System.IdentityModel.Tokens.Jwt (for token creation)
- Microsoft.Extensions.Options (for configuration binding)

**Storage**: File-based JSON storage in workspace directories (existing pattern from ProjectRegistry). Users and workspace memberships stored as JSON files under `.businessforge/identity/`. No database required.

**Testing**: xUnit with Microsoft.AspNetCore.Mvc.Testing for integration tests; Moq for unit tests

**Target Platform**: Linux server (ASP.NET Core web API), containerizable

**Project Type**: Web service (Control API) - existing BusinessForge.ControlApi project

**Performance Goals**: Token validation < 10ms; authentication flow < 100ms; support 1000 concurrent authenticated users

**Constraints**:
- No ABP (ASP.NET Boilerplate) dependency in default stack
- Tokens are stateless bearer JWTs with limited lifetime (configurable, default 1 hour)
- Workspace membership revocation checked at request time (not just token expiry)
- Health endpoint (`/health`) remains publicly accessible

**Scale/Scope**:
- Multi-workspace support (multiple workspaces coexist in same control-plane store)
- Three roles: Viewer (read-only), Editor (read+modify), Admin (all operations including user management)
- One workspace per user; projects scoped to workspace

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

The constitution template is unfilled (placeholders only), so no specific gates to evaluate. The plan follows general Spec Kit principles:
- Library-first: Authentication/authorization as reusable services
- Test-first: Integration tests for auth, authorization, isolation
- Integration testing: Cross-workspace isolation tests mandatory
- Simplicity: No ABP, use platform-standard ASP.NET Core Identity + JWT

## Project Structure

### Documentation (this feature)

```text
specs/001-workspace-authentication-permissions/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
└── tasks.md             # Phase 2 output (/speckit-tasks command)
```

### Source Code (repository root)

```text
src/
├── BusinessForge.ControlApi/
│   ├── Program.cs                    # Existing - will add auth middleware
│   ├── Projects/
│   │   ├── ProjectRegistry.cs        # Existing - will add workspace scoping
│   │   └── ...
│   ├── Auth/                         # NEW - Authentication & Authorization
│   │   ├── Models/
│   │   │   ├── User.cs               # User entity
│   │   │   ├── Workspace.cs          # Workspace entity
│   │   │   ├── WorkspaceMembership.cs # Membership entity
│   │   │   ├── Role.cs               # Role enum (Viewer, Editor, Admin)
│   │   │   └── TokenClaims.cs        # JWT claim types
│   │   ├── Services/
│   │   │   ├── IUserService.cs       # User management interface
│   │   │   ├── UserService.cs        # User service implementation
│   │   │   ├── IWorkspaceService.cs  # Workspace management interface
│   │   │   ├── WorkspaceService.cs   # Workspace service implementation
│   │   │   ├── ITokenService.cs      # Token creation/validation interface
│   │   │   ├── TokenService.cs       # JWT token service
│   │   │   └── PasswordHasher.cs     # Password hashing wrapper
│   │   ├── Authorization/
│   │   │   ├── Policies.cs           # Policy definitions (RequireViewer, RequireEditor, RequireAdmin)
│   │   │   ├── WorkspaceAuthorizationHandler.cs # Cross-workspace isolation handler
│   │   │   └── Requirements.cs       # Custom authorization requirements
│   │   ├── Endpoints/
│   │   │   ├── AuthEndpoints.cs      # Register, Login, Refresh endpoints
│   │   │   └── UserManagementEndpoints.cs # Admin user management endpoints
│   │   └── Configuration/
│   │       ├── JwtOptions.cs         # JWT configuration binding
│   │       └── IdentityOptions.cs    # Identity configuration
│   └── BusinessForge.ControlApi.csproj
│
tests/
├── BusinessForge.ControlApi.Tests/
│   ├── Integration/
│   │   ├── AuthenticationTests.cs        # Login, token validation, expiry
│   │   ├── AuthorizationTests.cs         # Role-based permission tests
│   │   ├── WorkspaceIsolationTests.cs    # Cross-workspace isolation tests
│   │   └── TestFixtures/
│   │       ├── WebApplicationFactory.cs  # Test server factory
│   │       └── TestDataSeeder.cs         # Test data setup
│   ├── Unit/
│   │   ├── Services/
│   │   │   ├── TokenServiceTests.cs
│   │   │   ├── UserServiceTests.cs
│   │   │   └── WorkspaceServiceTests.cs
│   │   └── Authorization/
│   │       └── WorkspaceAuthorizationHandlerTests.cs
│   └── BusinessForge.ControlApi.Tests.csproj
```

**Structure Decision**: Single project (BusinessForge.ControlApi) with new Auth feature area. Tests in separate project following existing patterns.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No violations - the plan uses standard ASP.NET Core patterns without introducing unnecessary complexity.

---

## Phase 0: Research (Output: research.md)

Research tasks to resolve technical decisions:

1. **JWT Token Configuration**: Best practices for JWT signing keys (symmetric vs asymmetric), token lifetime, refresh token strategy
2. **ASP.NET Core Identity without EF Core**: Using Identity with custom file-based user stores (no database)
3. **Policy-based Authorization Patterns**: Defining policies for role-based access with workspace scoping
4. **Cross-workspace Isolation**: Middleware/handler pattern for enforcing workspace membership at request time
5. **Password Hashing**: PBKDF2/Argon2 configuration via ASP.NET Core Identity's PasswordHasher
6. **Bootstrap Admin Seeding**: Configuration-driven initial admin user creation

---

## Phase 1: Design & Contracts (Output: data-model.md, contracts/, quickstart.md)

### Entities for data-model.md

1. **User**
   - Id (Guid)
   - Username (string, unique, max 64)
   - PasswordHash (string)
   - CreatedAt (DateTimeOffset)
   - IsActive (bool)

2. **Workspace**
   - Id (Guid)
   - Name (string, unique, max 100)
   - CreatedAt (DateTimeOffset)
   - IsActive (bool)

3. **WorkspaceMembership**
   - UserId (Guid, FK)
   - WorkspaceId (Guid, FK)
   - Role (enum: Viewer, Editor, Admin)
   - JoinedAt (DateTimeOffset)
   - Unique constraint: (UserId) - one workspace per user

4. **Role** (enum)
   - Viewer = 0 (read-only)
   - Editor = 1 (read + modify)
   - Admin = 2 (all operations)

5. **TokenClaims** (JWT claim types)
   - sub (user id)
   - username
   - workspace_id
   - role (string: Viewer|Editor|Admin)
   - exp, iat, iss, aud

### Contracts

1. **Authentication API** (`contracts/auth-api.json`)
   - POST /api/auth/register - Admin creates user in their workspace
   - POST /api/auth/login - Username/password → JWT token
   - POST /api/auth/refresh - Refresh token (if implemented)

2. **User Management API** (`contracts/user-management-api.json`) - Admin only
   - GET /api/users - List users in workspace
   - POST /api/users - Create user (admin only)
   - PUT /api/users/{id}/role - Change user role (admin only)
   - DELETE /api/users/{id} - Remove user from workspace (admin only)

3. **Protected Project API** (existing, now requires auth)
   - All `/api/projects/*` endpoints require authentication
   - Workspace scoping enforced automatically

### quickstart.md

Validation scenarios:
1. Register bootstrap admin via config → login → get token
2. Admin creates user with Editor role → login as Editor → create project (success)
3. Editor attempts user management → 403
4. Viewer attempts project create → 403
5. Two workspaces with users → cross-workspace project access → 404
6. Expired token → 401
7. Revoked membership → 401 on next request

---

## Phase 2: Tasks (Output: tasks.md - generated by /speckit-tasks)

Tasks organized by user story from spec.md:

**Phase 1: Setup** (shared infrastructure)
- T001: Add NuGet packages for Identity, JWT Bearer
- T002: Create Auth feature folder structure
- T003: Add JWT and Identity configuration classes
- T004: Configure authentication/authorization in Program.cs

**Phase 2: Foundational** (blocking prerequisites)
- T010 [P]: Create User, Workspace, WorkspaceMembership, Role models
- T011 [P]: Create file-based user/workspace stores (JSON persistence)
- T012: Implement PasswordHasher wrapper
- T013: Implement TokenService (JWT creation/validation)
- T014: Implement UserService (CRUD, password verification)
- T015: Implement WorkspaceService (CRUD, membership management)

**Phase 3: User Story 1 - Authentication (P1)**
- T020: Define authentication policies in Policies.cs
- T021: Implement AuthEndpoints (register, login)
- T022: Add authentication middleware to pipeline
- T023: Protect existing project endpoints with [Authorize]
- T024: Integration tests - authentication success/failure/expiry

**Phase 4: User Story 2 - Role-based Authorization (P2)**
- T030: Define authorization policies (RequireViewer, RequireEditor, RequireAdmin)
- T031: Implement UserManagementEndpoints (admin only)
- T032: Apply policies to project endpoints (list=Viewer, create=Editor, settings=Editor, admin=Admin)
- T033: Integration tests - role enforcement for all three roles

**Phase 5: User Story 3 - Workspace Isolation (P3)**
- T040: Implement WorkspaceAuthorizationHandler (cross-workspace check)
- T041: Register handler and requirement in DI
- T042: Apply workspace scoping to ProjectRegistry (filter by workspace)
- T043: Integration tests - cross-workspace isolation (read/write/enum)

**Phase 6: Polish & Cross-cutting**
- T050: Bootstrap admin seeding from configuration
- T051: Health endpoint remains public
- T052: Token refresh endpoint (optional)
- T053: Comprehensive test run (all scenarios)
- T054: Documentation updates

---

## Implementation Strategy

**MVP First**: User Story 1 (Authentication) → User Story 2 (Authorization) → User Story 3 (Isolation)
Each phase is independently testable and deployable.

**Incremental Delivery**:
1. Phase 1-2: Core models, services, token infrastructure
2. Phase 3: Working authentication protecting all endpoints
3. Phase 4: Role-based access control on project operations
4. Phase 5: Multi-workspace isolation enforcement
5. Phase 6: Production hardening (bootstrap, health, docs)

**Key Technical Decisions**:
- File-based storage maintains consistency with existing ProjectRegistry pattern
- Stateless JWT tokens with workspace+role claims for authorization decisions
- Membership re-checked on each request (revocation without token expiry wait)
- Policy-based authorization using ASP.NET Core's built-in framework
- No ABP - pure Microsoft.AspNetCore.* packages