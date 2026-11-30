# Autonomous Development Workflow

## Source of Truth
- Spec-Kit artifacts are the source of truth.
- Read constitution, spec, plan and tasks before coding.
- Never duplicate existing features or tasks.
- Resolve missing requirements using evidence and documented assumptions.

## Development
- Use Superpowers TDD: RED -> GREEN -> REFACTOR.
- Use Context7 for current official library documentation.
- Use Serena for semantic code navigation and safe refactoring.
- Reuse existing packages, NuGet, CLI and OSS libraries.
- Minimize unrelated code changes.

## Browser Testing
- Use Playwright CLI skills for E2E testing.
- Verify UI, screenshots, console and network errors.
- Do not claim success without runtime evidence.

## .NET
- Build in Release configuration.
- Run focused tests and full relevant test suites.
- Preserve existing architectural boundaries.
- Validate dependency direction and contracts.

## Task Management
- Implement tasks in dependency order.
- Update tasks.md after verification.
- Mark DONE only with test evidence.
- Record TODO and BLOCKED with explicit reasons.
- Continue to the next independent task after a blocker.

## Completion
- Run Spec-Kit analyze and converge.
- Report files changed, tests, build results and remaining tasks.
- Never fabricate test results or commit SHAs.
