# Research: Workspace Authentication and Role Permissions

**Date**: 2026-11-19
**Feature**: specs/001-workspace-authentication-permissions

---

## 1. JWT Token Configuration

**Decision**: Use symmetric signing (HMAC SHA-256) with a configurable secret key. Access tokens: 1 hour lifetime. No refresh tokens in MVP (users re-login).

**Rationale**:
- Symmetric keys are simpler for single-service deployment (no key rotation complexity)
- 1-hour lifetime balances security with usability
- Refresh tokens add complexity; re-login is acceptable for control-plane API
- Configuration via `JwtOptions` class binding to `appsettings.json` / environment variables

**Alternatives Considered**:
- Asymmetric (RSA/ECDSA): Better for multi-service but overkill for single control plane
- Longer token lifetime: Increases risk window for token leakage
- Refresh tokens: Adds token storage/revocation complexity; defer to future iteration

---

## 2. ASP.NET Core Identity without EF Core

**Decision**: Implement custom `IUserStore<User>` and `IRoleStore<Role>` backed by file-based JSON storage. Use `PasswordHasher<User>` from Identity for password hashing.

**Rationale**:
- Maintains consistency with existing ProjectRegistry file-based pattern
- No database dependency for control plane
- Identity's `PasswordHasher` uses PBKDF2 with configurable iterations (secure default)
- Custom stores give full control over persistence format

**Alternatives Considered**:
- SQLite with EF Core: Adds database dependency, migration complexity
- In-memory only: Not persistent across restarts
- Full Identity with EF Core: Violates "no ABP" and adds heavy dependency

**Implementation Pattern**:
```csharp
// Minimal custom store implementation
public class FileUserStore : IUserStore<User>, IUserPasswordStore<User>
{
    // JSON file per user under .businessforge/identity/users/{id}.json
    // Workspace membership in .businessforge/identity/memberships/{userId}.json
}
```

---

## 3. Policy-based Authorization Patterns

**Decision**: Define policies in `Program.cs` / `Policies.cs` using `AuthorizationPolicyBuilder`. Use role claims from JWT for policy evaluation. Custom `WorkspaceAuthorizationHandler` for cross-workspace isolation.

**Rationale**:
- ASP.NET Core's policy system is built for this exact use case
- Role claim in JWT → `User.IsInRole()` works automatically
- Custom requirement/handler for workspace scoping keeps logic centralized
- Policies can be applied via `[Authorize(Policy = "RequireEditor")]` attributes or `RequireAuthorization()` in minimal APIs

**Policy Definitions**:
- `RequireAuthentication` - any authenticated user (default)
- `RequireViewer` - role >= Viewer
- `RequireEditor` - role >= Editor
- `RequireAdmin` - role == Admin
- `RequireWorkspaceAccess` - custom handler validates workspace membership

---

## 4. Cross-workspace Isolation

**Decision**: Implement `IAuthorizationHandler<WorkspaceAccessRequirement>` that:
1. Extracts `workspace_id` claim from token
2. For project operations, verifies the requested project belongs to that workspace
3. Returns 404 (not 403) for cross-workspace reads to avoid enumeration
4. Returns 403 for cross-workspace writes

**Rationale**:
- Spec requires "reads of foreign resources fail as not-found" (FR-007)
- Handler runs after authentication, before controller logic
- Centralizes isolation logic rather than scattering in each endpoint
- ProjectRegistry already has workspace-scoped methods; handler enforces at API boundary

**Implementation**:
```csharp
public class WorkspaceAccessRequirement : IAuthorizationRequirement { }

public class WorkspaceAuthorizationHandler : AuthorizationHandler<WorkspaceAccessRequirement>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        WorkspaceAccessRequirement requirement)
    {
        var workspaceClaim = context.User.FindFirst("workspace_id");
        // Validate against requested resource's workspace
    }
}
```

---

## 5. Password Hashing

**Decision**: Use `Microsoft.AspNetCore.Identity.PasswordHasher<User>` with default PBKDF2 (100,000 iterations, SHA-256).

**Rationale**:
- Battle-tested, maintained by Microsoft
- Configurable iteration count for future hardening
- Constant-time verification prevents timing attacks
- Integrates with Identity's `IUserPasswordStore`

**Configuration**: Can be adjusted via `IdentityOptions.Password.RequireDigit` etc. if needed, but defaults are secure.

---

## 6. Bootstrap Admin Seeding

**Decision**: Seed initial admin user from configuration/environment variables at startup. Configuration section `BootstrapAdmin` with `Username`, `Password`, `WorkspaceName`. If user exists, skip. Password must be changed on first login (force flag).

**Rationale**:
- Spec assumption: "bootstrap admin seeded out-of-band from configuration" (Assumption 116)
- No UI for initial setup; API-only control plane
- Environment variables work for container deployments
- Force password change mitigates default credential risk

**Configuration Example**:
```json
{
  "BootstrapAdmin": {
    "Username": "admin",
    "Password": "ChangeMe123!",
    "WorkspaceName": "Default"
  }
}
```

---

## 7. ProjectRegistry Workspace Scoping

**Decision**: Modify `ProjectRegistry` to accept `workspaceId` parameter in all methods. Store projects under workspace-specific directories: `.businessforge/workspaces/{workspaceId}/projects/`.

**Rationale**:
- Current `ProjectRegistry` has no workspace concept
- File system isolation matches token-based isolation
- Minimal changes to existing logic (add workspaceId to paths)
- Maintains atomic write guarantees per workspace

**Migration**: Existing projects without workspace → assign to bootstrap admin's workspace on first access.

---

## Summary of Decisions

| Area | Decision | Key Rationale |
|------|----------|---------------|
| JWT Signing | HMAC SHA-256, 1hr expiry | Simplicity, single service |
| User Store | File-based JSON + Identity PasswordHasher | Consistency, no DB, secure |
| Authorization | Policy-based + custom workspace handler | Built-in framework, centralized logic |
| Isolation | 404 for cross-workspace reads | Spec requirement (FR-007) |
| Bootstrap Admin | Config/environment seeded | Spec assumption, container-friendly |
| Project Scoping | WorkspaceId in paths, filtered by claim | File-system matches token claims |