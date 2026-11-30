# Feature Specification: Workspace Authentication and Role Permissions

**Feature Branch**: `main` (BusinessForge main-only policy)

**Created**: 2026-11-19

**Status**: Final

**Input**: User description: "Workspace authentication and role permissions for the BusinessForge Control API: ASP.NET Core Identity with JWT Bearer and policy-based authorization, workspace membership, tenant/resource scope, isolation tests, role-based permissions. No ABP dependency."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign in and access own workspace data (Priority: P1)

A workspace operator creates or signs in to their account, receives an authentication credential (token) for the session, and uses it to access BusinessForge Control API operations. Unauthenticated callers are rejected.

**Why this priority**: Without authentication, no one can be trusted to operate the control plane; it is the foundation that every other protected feature builds on.

**Independent Test**: Start the control plane, register a user, sign in with valid credentials, receive a token, call a protected operation with the token (success), and call the same operation without any credential (rejection with 401).

**Acceptance Scenarios**:

1. **Given** an account does not exist, **When** a caller registers with a username and password, **Then** an account is created and the caller can sign in.
2. **Given** a valid account, **When** the caller signs in with the correct password, **Then** the system issues a bearer token carrying the caller's identity and workspace role claims.
3. **Given** a valid account, **When** the caller signs in with an incorrect password, **Then** the system rejects the sign-in and issues no token.
4. **Given** a valid bearer token, **When** the caller invokes a protected operation, **Then** the system authenticates the caller and executes the operation.
5. **Given** no token (or a malformed token), **When** the caller invokes a protected operation, **Then** the system rejects the request with 401 and the operation is not executed.
6. **Given** an expired or invalid token, **When** the caller invokes a protected operation, **Then** the system rejects the request with 401.

---

### User Story 2 - Enforce role-based permissions (Priority: P2)

A workspace administrator assigns roles to users. The control plane enforces authorization policies so that users can only perform operations their role permits: viewers can read, editors can read and modify, and administrators can additionally manage users, roles, and membership.

**Why this priority**: Authentication alone is insufficient; the control plane must prevent unauthorized modification of business definitions and project settings, which is the core value of the platform.

**Independent Test**: With two users of different roles, attempt read, modify, and admin operations as each user and verify only permitted operations succeed (read by viewer, read+modify by editor, everything by admin).

**Acceptance Scenarios**:

1. **Given** an authenticated user with the viewer role, **When** the user requests a list of projects, **Then** the request succeeds.
2. **Given** an authenticated user with the viewer role, **When** the user attempts to create a project or update settings, **Then** the request is rejected with 403.
3. **Given** an authenticated user with the editor role, **When** the user creates a project or updates project settings, **Then** the request succeeds.
4. **Given** an authenticated user with the editor role, **When** the user attempts an admin operation (creating a user or assigning roles), **Then** the request is rejected with 403.
5. **Given** an authenticated user with the admin role, **When** the user creates a user, assigns a role, or manages membership, **Then** the request succeeds.

---

### User Story 3 - Enforce workspace membership and resource isolation (Priority: P3)

Every user belongs to exactly one workspace. Project resources are scoped to the caller's workspace: a user can only see and act on projects that belong to their own workspace, and can never enumerate, read, or modify another workspace's resources even with a valid token.

**Why this priority**: Multi-workspace isolation is the platform's trust boundary. A token leak in one workspace must never expose another workspace's business definitions.

**Independent Test**: Create two workspaces, each with its own user and project; verify each user sees only their own workspace's projects; verify cross-workspace read and write attempts are rejected (404 for reads, 403 or 404 for writes).

**Acceptance Scenarios**:

1. **Given** two workspaces A and B each with a project, **When** a user in workspace A lists projects, **Then** only workspace A's projects appear.
2. **Given** a user in workspace A and a project in workspace B, **When** the user reads project B by id, **Then** the request is rejected as if the project does not exist (404), and no cross-workspace enumeration is possible.
3. **Given** a user in workspace A, **When** the user attempts to update settings for a project in workspace B, **Then** the request is rejected.
4. **Given** a project created by a user in workspace A, **When** any other user in the same workspace A reads it, **Then** the request succeeds (workspace-level membership grants access within the same workspace).

---

### Edge Cases

- A token whose workspace claim no longer matches any existing workspace (deleted workspace) is rejected as unauthenticated for all protected operations.
- A user who is removed from their workspace (membership revoked) immediately loses access even with a previously issued token that is not yet expired.
- Calling a protected operation with a syntactically valid but expired token returns 401, not 403.
- Registration input with a duplicate username is rejected (409) and the second registration does not overwrite the first.
- Role changes take effect on the next request: a downgraded user loses elevated permissions without needing to re-sign in.
- The unauthenticated `/health` endpoint remains publicly reachable so infrastructure can probe the service; all other API operations require authentication.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST authenticate API callers using bearer tokens issued after successful username/password sign-in; passwords MUST be stored only in hashed form, never in plaintext or recoverable form.
- **FR-002**: System MUST reject sign-in attempts with unknown users or wrong passwords without revealing which part failed (same generic error for both).
- **FR-003**: System MUST issue tokens with a limited lifetime and reject expired tokens with a 401 response.
- **FR-004**: System MUST support at least three roles: Viewer (read-only), Editor (read + modify business definitions and settings), and Admin (all operations including user and membership management).
- **FR-005**: System MUST enforce authorization by policy: every protected operation declares the minimum role (or permission) required, and the runtime enforces it before the operation executes.
- **FR-006**: System MUST track workspace membership: every user belongs to exactly one workspace, and every project resource belongs to exactly one workspace.
- **FR-007**: System MUST scope every resource operation to the caller's workspace; resources of other workspaces MUST be invisible and unmodifiable (reads of foreign resources fail as not-found; no endpoint may enumerate resources across workspaces).
- **FR-008**: System MUST allow admins of a workspace to create users in their workspace, assign or change roles, and remove users from the workspace.
- **FR-009**: System MUST treat an unauthenticated request to any protected operation as a 401, and an authenticated-but-unauthorized request as a 403.
- **FR-010**: System MUST keep the service health probe publicly reachable without authentication while all other API operations require authentication.
- **FR-011**: System MUST provide automated tests proving: authentication success and failure, expired-token rejection, role-based permission enforcement for all three roles, and cross-workspace isolation (including the not-found semantics for foreign resources).
- **FR-012**: System MUST NOT introduce ABP (ASP.NET Boilerplate) as a dependency of the default stack; authentication and authorization MUST be built with the platform's standard ASP.NET Core Identity and JWT Bearer mechanisms plus policy-based authorization.

### Key Entities *(include if feature involves data)*

- **User**: a person who signs in; has a username, a password (hashed), a workspace, and a role.
- **Workspace**: an isolated tenant boundary; contains users (members) and project resources.
- **Role**: an authorization level within a workspace (Viewer, Editor, Admin) that maps to a set of permitted operations.
- **WorkspaceMembership**: the association of a user to a workspace with a role; the unit of authorization.
- **Token claim set**: the authenticated identity carried by a bearer token: user id, username, workspace id, and role.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of protected API operations reject unauthenticated requests with 401 (verified by automated tests).
- **SC-002**: 100% of role violations are rejected with 403 in automated tests across all three roles and all operation classes.
- **SC-003**: 0 cross-workspace resource reads succeed in automated isolation tests, including attempts by valid users of other workspaces.
- **SC-004**: All automated authentication, authorization, and isolation tests pass on every build, with no manual steps required.
- **SC-005**: Users can complete registration-to-first-protected-call in a single scripted flow with no operator intervention.

## Assumptions

- One workspace per deployment instance is sufficient for v1; the workspace id is carried in the token and used as the scope key (multiple workspaces coexist in the same control-plane store for isolation testing).
- Tokens are bearer-based and stateless with respect to identity claims; membership revocation is enforced by re-checking membership at request time so revoked users lose access without waiting for token expiry.
- Roles are the permission model for v1; fine-grained per-operation permission lists are out of scope (role → permitted operation mapping is fixed).
- Registration is a self-service API operation available to authenticated admins (bootstrap admin seeded out-of-band, e.g., from configuration or environment, for the first deployment).
- The existing project registry API surface (list, get, create, settings) is the set of protected operations; no new business resources are introduced by this feature.
- The React Studio frontend will be wired to this authentication in a later task; this feature scopes to the control-plane API, its token format, and its tests.
- Bootstrap/seed credentials are provisioned via configuration (environment variables) with a deterministic default for local development, documented in the plan.

## Clarifications

### Session 2026-11-19

No critical ambiguities detected. All taxonomy categories assessed as Clear:
- Functional Scope & Behavior: Clear (3 user stories with independent tests, 6+ acceptance scenarios each)
- Domain & Data Model: Clear (5 key entities defined with relationships)
- Non-Functional Requirements: Clear (security posture, isolation semantics, testability requirements)
- Edge Cases: Clear (6 edge cases covering token expiry, revocation, cross-workspace, duplicates)
- Success Criteria: Clear (5 measurable outcomes, all testable)
- Integration & Dependencies: Clear (ASP.NET Core Identity + JWT Bearer, no ABP)
- Completion Signals: Clear (100% test pass rates, 0 cross-workspace leaks)

