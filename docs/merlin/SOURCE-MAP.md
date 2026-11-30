# Source map · Thành phần đã có trong ZIP

Dùng mục lục theo file để mở ngay member cần sửa. Danh sách lấy từ các declaration nhiều dòng trong source C#, entry Python, MSBuild và Studio. Các record positional nằm trong chữ ký type. Bảng thuộc tính hiển thị những property khai báo tại class; với IdentityUser tham chiếu thêm framework base class. Các handler Minimal API khai báo bằng lambda nằm ở mục route thay vì một controller class.


## src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs

[src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs · L1](../../src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs#L1)

**Types**

- `public static class PolicyClaims`

**Thuộc tính và constant**

- `public const string RequireAuthentication = "RequireAuthentication";`
- `public const string RequireViewer = "RequireViewer";`
- `public const string RequireEditor = "RequireEditor";`
- `public const string RequireAdmin = "RequireAdmin";`


## src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAccessRequirement.cs

[src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAccessRequirement.cs · L1](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAccessRequirement.cs#L1)

**Types**

- `public class WorkspaceAccessRequirement : IAuthorizationRequirement`


## src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs

[src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs · L1](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs#L1)

**Types**

- `public class WorkspaceAuthorizationHandler : AuthorizationHandler<WorkspaceAccessRequirement>`

**Chữ ký method / hàm local có khai báo**

- `protected override Task HandleRequirementAsync(AuthorizationHandlerContext context, WorkspaceAccessRequirement requirement)` · [src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs · L16](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs#L16)


## src/BusinessForge.ControlApi/Auth/Configuration/BootstrapAdminOptions.cs

[src/BusinessForge.ControlApi/Auth/Configuration/BootstrapAdminOptions.cs · L1](../../src/BusinessForge.ControlApi/Auth/Configuration/BootstrapAdminOptions.cs#L1)

**Types**

- `public class BootstrapAdminOptions`

**Thuộc tính và constant**

- `public string? Username { get; set; }`
- `public string? Password { get; set; }`
- `public string? WorkspaceName { get; set; }`
- `public string? WorkspaceId { get; set; }`
- `public bool AutoCreateWorkspace { get; set; } = true;`


## src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs

[src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs · L1](../../src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs#L1)

**Types**

- `public class JwtOptions`
- `public class IdentityOptions`

**Thuộc tính và constant**

- `public string SecretKey { get; set; } = string.Empty;`
- `public TimeSpan TokenLifetime { get; set; } = TimeSpan.FromHours(1);`
- `public JwtOptions Jwt { get; set; } = new();`


## src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs

[src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs · L1](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs#L1)

**Types**

- `public sealed record RegisterRequest(string? Username, string? Password, string? Role)`
- `public sealed record RegisterResponse(string Id, string Username, string WorkspaceId, string Role)`
- `public sealed record LoginRequest(string Username, string Password)`
- `public sealed record LoginResponse(string Token, User User)`
- `public static class AuthEndpoints`

**Chữ ký method / hàm local có khai báo**

- `public static void MapAuthEndpoints(this IEndpointRouteBuilder routes)` · [src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs · L33](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs#L33)
- `private static async Task<User?> GetExistingUserAsync( IdentityService identityService, string normalizedUsername, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs · L147](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs#L147)

- `POST /api/auth/register` · [src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs · L35](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs#L35)
- `POST /api/auth/login` · [src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs · L108](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs#L108)

## src/BusinessForge.ControlApi/Auth/Models/Requests.cs

[src/BusinessForge.ControlApi/Auth/Models/Requests.cs · L1](../../src/BusinessForge.ControlApi/Auth/Models/Requests.cs#L1)

**Types**

- `public sealed record CreateUserRequest(string Username, string Password, string Role)`
- `public sealed record RoleRequest(string Role)`
- `public sealed record UpdateUserFields(Role? Role = null, bool? IsActive = null)`


## src/BusinessForge.ControlApi/Auth/Models/Role.cs

[src/BusinessForge.ControlApi/Auth/Models/Role.cs · L1](../../src/BusinessForge.ControlApi/Auth/Models/Role.cs#L1)

**Types**

- `public enum Role`


## src/BusinessForge.ControlApi/Auth/Models/User.cs

[src/BusinessForge.ControlApi/Auth/Models/User.cs · L1](../../src/BusinessForge.ControlApi/Auth/Models/User.cs#L1)

**Types**

- `public sealed class User : IdentityUser`

**Thuộc tính và constant**

- `public Guid WorkspaceId { get; set; }`
- `public Role Role { get; set; } = Role.Viewer;`
- `public DateTimeOffset CreatedAt { get; set; }`
- `public bool IsActive { get; set; } = true;`


## src/BusinessForge.ControlApi/Auth/Models/WorkspaceMembership.cs

[src/BusinessForge.ControlApi/Auth/Models/WorkspaceMembership.cs · L1](../../src/BusinessForge.ControlApi/Auth/Models/WorkspaceMembership.cs#L1)

**Types**

- `public class WorkspaceMembership`

**Thuộc tính và constant**

- `public Guid UserId { get; set; }`
- `public Guid WorkspaceId { get; set; }`
- `public Role Role { get; set; } = Role.Viewer;`
- `public DateTimeOffset JoinedAt { get; set; }`
- `public bool IsActive { get; set; } = true;`


## src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs

[src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs#L1)

**Types**

- `public static class BootstrapSeeder`

**Chữ ký method / hàm local có khai báo**

- `public static async Task SeedBootstrapAdminAsync(IServiceProvider serviceProvider, ILogger logger = null)` · [src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs · L22](../../src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs#L22)


## src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs

[src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L1)

**Types**

- `public sealed class FileUserPasswordStore : IUserPasswordStore<User>`

**Chữ ký method / hàm local có khai báo**

- `public FileUserPasswordStore(FileUserStore inner)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L14](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L14)
- `public async Task<IdentityResult> CreateAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L19](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L19)
- `public async Task<IdentityResult> DeleteAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L24](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L24)
- `public async Task<User?> FindByIdAsync(string userId, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L29](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L29)
- `public async Task<User?> FindByNameAsync(string normalizedUserName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L34](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L34)
- `public Task<string> GetUserIdAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L39](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L39)
- `public Task<string?> GetUserNameAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L44](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L44)
- `public Task SetUserNameAsync(User user, string? userName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L49](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L49)
- `public Task<string?> GetNormalizedUserNameAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L54](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L54)
- `public Task SetNormalizedUserNameAsync(User user, string? normalizedName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L59](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L59)
- `public async Task<IdentityResult> UpdateAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L64](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L64)
- `public void Dispose()` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L69](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L69)
- `public Task SetPasswordHashAsync(User user, string? passwordHash, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L74](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L74)
- `public Task<string?> GetPasswordHashAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L80](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L80)
- `public Task<bool> HasPasswordAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L85](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L85)
- `public string HashPassword(string password)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L93](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L93)
- `public PasswordVerificationResult VerifyHashedPassword(User user, string password)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs · L101](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs#L101)


## src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs

[src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L1)

**Types**

- `public sealed class FileUserStore : IUserStore<User>, IUserPasswordStore<User>`
- `private sealed record StoredUser( string Id, string UserName, string NormalizedUserName, string? PasswordHash, Guid WorkspaceId, int Role, DateTimeOffset CreatedAt, bool IsActive)`

**Chữ ký method / hàm local có khai báo**

- `public FileUserStore(string workspaceRoot)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L18](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L18)
- `private async Task<IList<StoredUser>> LoadAsync(CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L42](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L42)
- `private async Task SaveAsync(IList<StoredUser> users, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L57](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L57)
- `public async Task<IdentityResult> CreateAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L74](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L74)
- `public async Task<IdentityResult> DeleteAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L94](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L94)
- `public async Task<User?> FindByIdAsync(string userId, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L104](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L104)
- `public async Task<User?> FindByNameAsync(string normalizedUserName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L111](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L111)
- `public Task<string> GetUserIdAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L118](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L118)
- `public Task<string?> GetUserNameAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L119](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L119)
- `public Task SetUserNameAsync(User user, string? userName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L120](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L120)
- `public Task<string?> GetNormalizedUserNameAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L125](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L125)
- `public Task SetNormalizedUserNameAsync(User user, string? normalizedName, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L126](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L126)
- `public async Task<IdentityResult> UpdateAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L132](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L132)
- `public async Task<IList<User>> ListAllAsync(CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L155](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L155)
- `public void Dispose()` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L161](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L161)
- `public Task SetPasswordHashAsync(User user, string? passwordHash, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L164](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L164)
- `public Task<string?> GetPasswordHashAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L169](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L169)
- `public Task<bool> HasPasswordAsync(User user, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L170](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L170)
- `private static User FromStored(StoredUser su)` · [src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs · L173](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs#L173)


## src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs

[src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L1)

**Types**

- `public sealed class FileWorkspaceMembershipStore : IDisposable`

**Chữ ký method / hàm local có khai báo**

- `public FileWorkspaceMembershipStore(string workspaceRoot)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L17](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L17)
- `private async Task<IList<WorkspaceMembership>> LoadAsync(CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L29](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L29)
- `private async Task SaveAsync(IList<WorkspaceMembership> memberships, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L44](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L44)
- `public async Task<IdentityResult> AddAsync(WorkspaceMembership membership, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L63](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L63)
- `public async Task<WorkspaceMembership?> GetByUserIdAsync(Guid userId, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L77](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L77)
- `public async Task<IReadOnlyList<WorkspaceMembership>> GetByWorkspaceIdAsync(Guid workspaceId, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L86](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L86)
- `public async Task<IdentityResult> SetActiveAsync(Guid userId, bool isActive, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L95](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L95)
- `public void Dispose()` · [src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs · L107](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs#L107)


## src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs

[src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L1)

**Types**

- `public sealed class IdentityService`
- `public sealed record CreateUserResult(IdentityResult Result, User? User)`
- `public sealed record UpdateUserResult(IdentityResult Result, User? User)`

**Thuộc tính và constant**

- `public FileUserStore UserStore => _userStore;`
- `public FileUserPasswordStore PasswordStore => _passwordStore;`
- `public FileWorkspaceMembershipStore MembershipStore => _membershipStore;`

**Chữ ký method / hàm local có khai báo**

- `public IdentityService( FileUserStore userStore, FileUserPasswordStore passwordStore, FileWorkspaceMembershipStore membershipStore)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L26](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L26)
- `public async Task<User?> LoadUserByIdAsync(string userId, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L43](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L43)
- `public async Task<CreateUserResult> CreateUserAsync( string username, string password, Guid workspaceId, Role role, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L51](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L51)
- `public async Task<UpdateUserResult> UpdateUserAsync( string userId, UpdateUserFields fields, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L117](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L117)
- `public async Task<IdentityResult> DeleteUserAsync(string userId, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L142](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L142)
- `private static IdentityError[]? Validate(string username, string password, Role role)` · [src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs · L151](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs#L151)


## src/BusinessForge.ControlApi/Auth/Services/TokenService.cs

[src/BusinessForge.ControlApi/Auth/Services/TokenService.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs#L1)

**Types**

- `public sealed class TokenService`

**Chữ ký method / hàm local có khai báo**

- `public TokenService(JwtOptions jwtOptions)` · [src/BusinessForge.ControlApi/Auth/Services/TokenService.cs · L19](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs#L19)
- `public async Task<string> GenerateTokenAsync(User user, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/TokenService.cs · L27](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs#L27)


## src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs

[src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs#L1)

**Types**

- `public sealed class WorkspaceAccessor`

**Chữ ký method / hàm local có khai báo**

- `public WorkspaceAccessor(IHttpContextAccessor httpContextAccessor)` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs · L13](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs#L13)
- `public Guid? GetWorkspaceId()` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs · L22](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs#L22)
- `public Guid GetRequiredWorkspaceId()` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs · L39](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs#L39)


## src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs

[src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs · L1](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs#L1)

**Types**

- `public sealed class WorkspaceMembershipService`

**Chữ ký method / hàm local có khai báo**

- `public WorkspaceMembershipService(FileWorkspaceMembershipStore membershipStore)` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs · L15](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs#L15)
- `public async Task<WorkspaceMembership?> GetUserMembershipAsync(Guid userId, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs · L30](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs#L30)
- `public async Task<IdentityResult> RemoveUserMembershipAsync(Guid userId, CancellationToken ct)` · [src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs · L53](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs#L53)


## src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs

[src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs · L1](../../src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs#L1)

**Types**

- `public sealed class GenerationJobRegistry(MetadataDbContext db)`

**Chữ ký method / hàm local có khai báo**

- `public async Task<GenerationJob> CreateAsync(Guid workspaceId, string idempotencyKey, string projectId, string manifestVersion, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs · L9](../../src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs#L9)
- `public async Task<GenerationJob?> ClaimNextAsync(string workerId, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs · L39](../../src/BusinessForge.ControlApi/Persistence/GenerationJobRegistry.cs#L39)


## src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs

[src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs · L1](../../src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs#L1)

**Types**

- `public sealed class MetadataDbContext(DbContextOptions<MetadataDbContext> options)`

**Thuộc tính và constant**

- `public DbSet<GenerationJob> GenerationJobs => Set<GenerationJob>();`

**Chữ ký method / hàm local có khai báo**

- `protected override void OnModelCreating(ModelBuilder modelBuilder)` · [src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs · L10](../../src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs#L10)


## src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs

[src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs · L1](../../src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs#L1)

**Types**

- `public sealed class InitialMetadata : Migration`

**Chữ ký method / hàm local có khai báo**

- `protected override void Up(MigrationBuilder migrationBuilder)` · [src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs · L10](../../src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs#L10)
- `protected override void Down(MigrationBuilder migrationBuilder)` · [src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs · L34](../../src/BusinessForge.ControlApi/Persistence/Migrations/20261123000000_InitialMetadata.cs#L34)


## src/BusinessForge.ControlApi/Persistence/Models/GenerationJob.cs

[src/BusinessForge.ControlApi/Persistence/Models/GenerationJob.cs · L1](../../src/BusinessForge.ControlApi/Persistence/Models/GenerationJob.cs#L1)

**Types**

- `public sealed class GenerationJob`

**Thuộc tính và constant**

- `public Guid Id { get; set; } = Guid.NewGuid();`
- `public Guid WorkspaceId { get; set; }`
- `public string IdempotencyKey { get; set; } = string.Empty;`
- `public string ProjectId { get; set; } = string.Empty;`
- `public string ManifestVersion { get; set; } = string.Empty;`
- `public string Status { get; set; } = "Pending";`
- `public string? WorkerId { get; set; }`
- `public int AttemptCount { get; set; }`
- `public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;`
- `public DateTimeOffset? ClaimedAt { get; set; }`
- `public DateTimeOffset? CompletedAt { get; set; }`


## src/BusinessForge.ControlApi/Program.cs

[src/BusinessForge.ControlApi/Program.cs · L1](../../src/BusinessForge.ControlApi/Program.cs#L1)

- `GET /health` · [src/BusinessForge.ControlApi/Program.cs · L154](../../src/BusinessForge.ControlApi/Program.cs#L154)
- `GET /api/auth/me` · [src/BusinessForge.ControlApi/Program.cs · L157](../../src/BusinessForge.ControlApi/Program.cs#L157)
- `GET /api/projects` · [src/BusinessForge.ControlApi/Program.cs · L166](../../src/BusinessForge.ControlApi/Program.cs#L166)
- `GET /api/projects/{projectId}` · [src/BusinessForge.ControlApi/Program.cs · L173](../../src/BusinessForge.ControlApi/Program.cs#L173)
- `POST /api/projects` · [src/BusinessForge.ControlApi/Program.cs · L192](../../src/BusinessForge.ControlApi/Program.cs#L192)
- `GET /api/projects/{projectId}/settings` · [src/BusinessForge.ControlApi/Program.cs · L215](../../src/BusinessForge.ControlApi/Program.cs#L215)
- `PUT /api/projects/{projectId}/settings` · [src/BusinessForge.ControlApi/Program.cs · L234](../../src/BusinessForge.ControlApi/Program.cs#L234)
- `GET /api/users` · [src/BusinessForge.ControlApi/Program.cs · L254](../../src/BusinessForge.ControlApi/Program.cs#L254)
- `POST /api/users` · [src/BusinessForge.ControlApi/Program.cs · L278](../../src/BusinessForge.ControlApi/Program.cs#L278)
- `PUT /api/users/{userId}/role` · [src/BusinessForge.ControlApi/Program.cs · L315](../../src/BusinessForge.ControlApi/Program.cs#L315)
- `DELETE /api/users/{userId}` · [src/BusinessForge.ControlApi/Program.cs · L360](../../src/BusinessForge.ControlApi/Program.cs#L360)

## src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs

[src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs · L1](../../src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs#L1)

**Types**

- `public sealed class WorkspaceMigrationWizard(string workspaceRoot)`

**Chữ ký method / hàm local có khai báo**

- `public async Task MigrateAsync(Guid workspaceId, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs · L9](../../src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs#L9)


## src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs

[src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L1](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L1)

**Types**

- `public sealed record CreateProjectRequest(string Slug, string Name, string? Description)`
- `public sealed record ProjectSettings`
- `public sealed record ProjectSummary( string Id, string Name, string Description, int EntityCount, string File, ProjectSettings Settings)`
- `internal sealed record ProjectRegistration( string Id, string Name, string Description, DateTimeOffset CreatedAt)`
- `public sealed class ProjectAlreadyExistsException(string slug)`
- `public sealed class ProjectRegistry`
- `private sealed record WorkspaceLayout( string StateDirectory, string ManifestDirectory, string SettingsDirectory, string RegistryPath)`

**Thuộc tính và constant**

- `public string DatabaseProvider { get; init; } = "PostgreSQL";`
- `public string BuildConfiguration { get; init; } = "Debug";`
- `public bool GenerateBackend { get; init; } = true;`
- `public bool GenerateFrontend { get; init; } = true;`

**Chữ ký method / hàm local có khai báo**

- `public ProjectRegistry(string workspaceRoot)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L53](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L53)
- `public async Task<IReadOnlyList<ProjectSummary>> ListAsync( Guid workspaceId, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L58](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L58)
- `public async Task<ProjectSummary?> GetAsync( Guid workspaceId, string projectId, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L84](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L84)
- `public async Task<ProjectSummary> CreateAsync( Guid workspaceId, CreateProjectRequest request, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L94](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L94)
- `public async Task<ProjectSettings?> GetSettingsAsync( Guid workspaceId, string projectId, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L164](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L164)
- `public async Task<ProjectSettings?> UpdateSettingsAsync( Guid workspaceId, string projectId, ProjectSettings settings, CancellationToken cancellationToken = default)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L187](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L187)
- `private WorkspaceLayout LayoutFor(Guid workspaceId)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L214](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L214)
- `private async Task<List<ProjectRegistration>> EnsureRegistryAsync( WorkspaceLayout layout, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L225](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L225)
- `private async Task<List<ProjectRegistration>> ReadRegistryAsync( WorkspaceLayout layout, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L278](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L278)
- `private async Task WriteRegistryAsync( WorkspaceLayout layout, IEnumerable<ProjectRegistration> registrations, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L287](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L287)
- `private async Task<ProjectSummary?> ToSummaryAsync( WorkspaceLayout layout, ProjectRegistration registration, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L296](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L296)
- `private async Task<ProjectSettings> ReadSettingsAsync( WorkspaceLayout layout, string projectId, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L322](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L322)
- `private static ProjectSettings ValidateSettings(ProjectSettings settings)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L337](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L337)
- `private static string ManifestPath(WorkspaceLayout layout, string slug)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L361](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L361)
- `private static string SettingsPath(WorkspaceLayout layout, string slug)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L367](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L367)
- `private static string ResolveInside(string directory, string child)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L373](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L373)
- `private static void ValidateSlug(string slug)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L387](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L387)
- `private static string GetString(JsonElement element, string property)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L393](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L393)
- `private static string ToDisplayName(string slug)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L400](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L400)
- `private static async Task WriteJsonAtomicallyAsync<T>( string path, T value, CancellationToken cancellationToken)` · [src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs · L406](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs#L406)


## src/BusinessForge.GeneratedModels/Generated/Crm.g.cs

[src/BusinessForge.GeneratedModels/Generated/Crm.g.cs · L1](../../src/BusinessForge.GeneratedModels/Generated/Crm.g.cs#L1)

**Types**

- `public readonly record struct CrmCustomerCode(string Value)`
- `public static class CrmLeadSource`
- `public enum CrmLeadStatus`
- `public sealed partial class CrmContact`
- `public sealed partial class CrmLead`

**Thuộc tính và constant**

- `public const string Website = "Website";`
- `public const string Referral = "Referral";`
- `public const string Campaign = "Campaign";`
- `public System.Guid Id { get; set; }`
- `public string Email { get; set; } = string.Empty;`
- `public CrmCustomerCode? CustomerCode { get; set; }`
- `public System.Guid? LeadId { get; set; }`
- `public CrmLead? Lead { get; set; }`
- `public System.Guid Id { get; set; }`
- `public string Name { get; set; } = string.Empty;`
- `public CrmLeadStatus Status { get; set; }`
- `public string Source { get; set; } = string.Empty;`
- `public System.Guid? OwnerId { get; set; }`
- `public System.Collections.Generic.ICollection<CrmContact> Contacts { get; set; } = new System.Collections.Generic.List<CrmContact>();`


## src/BusinessForge.GeneratedModels/Generated/Hrm.g.cs

[src/BusinessForge.GeneratedModels/Generated/Hrm.g.cs · L1](../../src/BusinessForge.GeneratedModels/Generated/Hrm.g.cs#L1)

**Types**

- `public enum HrmLeaveStatus`
- `public sealed partial class HrmEmployee`
- `public sealed partial class HrmLeaveRequest`

**Thuộc tính và constant**

- `public System.Guid Id { get; set; }`
- `public string DisplayName { get; set; } = string.Empty;`
- `public bool IsActive { get; set; }`
- `public System.Collections.Generic.ICollection<HrmLeaveRequest> LeaveRequests { get; set; } = new System.Collections.Generic.List<HrmLeaveRequest>();`
- `public System.Guid Id { get; set; }`
- `public System.Guid EmployeeId { get; set; }`
- `public System.DateOnly StartDate { get; set; }`
- `public System.DateOnly EndDate { get; set; }`
- `public HrmLeaveStatus Status { get; set; }`
- `public HrmEmployee Employee { get; set; } = null!;`


## src/BusinessForge.GeneratedModels/Generated/Inventory.g.cs

[src/BusinessForge.GeneratedModels/Generated/Inventory.g.cs · L1](../../src/BusinessForge.GeneratedModels/Generated/Inventory.g.cs#L1)

**Types**

- `public enum InventoryStockStatus`
- `public sealed partial class InventoryProduct`
- `public sealed partial class InventoryStockItem`

**Thuộc tính và constant**

- `public System.Guid Id { get; set; }`
- `public string Sku { get; set; } = string.Empty;`
- `public decimal Price { get; set; }`
- `public System.Collections.Generic.ICollection<InventoryStockItem> StockItems { get; set; } = new System.Collections.Generic.List<InventoryStockItem>();`
- `public System.Guid Id { get; set; }`
- `public System.Guid ProductId { get; set; }`
- `public int Quantity { get; set; }`
- `public InventoryStockStatus Status { get; set; }`
- `public InventoryProduct Product { get; set; } = null!;`


## tools/BusinessForge.ModelGen/BusinessManifestValidator.cs

[tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L1](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L1)

**Types**

- `internal static class BusinessManifestValidator`

**Chữ ký method / hàm local có khai báo**

- `internal static void ValidateSemantics(JsonElement root, string file, HashSet<string> seenProjects)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L16](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L16)
- `private static void ValidateFieldMetadata( string project, string entity, string fieldName, JsonElement field, string fieldType)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L108](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L108)
- `private static void ValidateRelationships( string project, JsonElement root, Dictionary<string, JsonElement> entities, Dictionary<string, Dictionary<string, JsonElement>> fieldsByEntity, Dictionary<string, JsonElement> typeDefinitions, Dictionary<string, HashSet<string>> navigationNames)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L129](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L129)
- `private static void AddNavigationName( string project, string entity, string navigation, Dictionary<string, HashSet<string>> navigationNames)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L213](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L213)
- `private static string EffectiveStorageType( JsonElement field, Dictionary<string, JsonElement> typeDefinitions, string context)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L220](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L220)
- `private static string GetPrimaryKeyName(JsonElement entity)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L233](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L233)
- `private static bool GetBoolean(JsonElement element, string name)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L236](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L236)
- `private static string GetString(JsonElement element, string name)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L239](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L239)
- `private static JsonElement[] ReadArray(JsonElement root, string name)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L242](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L242)
- `private static void RequireIdentifier(string name, string context)` · [tools/BusinessForge.ModelGen/BusinessManifestValidator.cs · L245](../../tools/BusinessForge.ModelGen/BusinessManifestValidator.cs#L245)


## tools/BusinessForge.ModelGen/Program.cs

[tools/BusinessForge.ModelGen/Program.cs · L1](../../tools/BusinessForge.ModelGen/Program.cs#L1)

**Types**

- `internal static class Keywords`
- `internal sealed record NavigationProperty(string Name, string TargetEntity, bool IsCollection, bool Required)`

**Chữ ký method / hàm local có khai báo**

- `static Dictionary<string, string> ParseArgs(string[] args)` · [tools/BusinessForge.ModelGen/Program.cs · L175](../../tools/BusinessForge.ModelGen/Program.cs#L175)
- `static string Required(Dictionary<string, string> args, string name)` · [tools/BusinessForge.ModelGen/Program.cs · L187](../../tools/BusinessForge.ModelGen/Program.cs#L187)
- `static string GetString(JsonElement obj, string name)` · [tools/BusinessForge.ModelGen/Program.cs · L190](../../tools/BusinessForge.ModelGen/Program.cs#L190)
- `static JsonElement[] ReadArray(JsonElement obj, string name)` · [tools/BusinessForge.ModelGen/Program.cs · L191](../../tools/BusinessForge.ModelGen/Program.cs#L191)
- `static string RequireIdentifier(string value)` · [tools/BusinessForge.ModelGen/Program.cs · L193](../../tools/BusinessForge.ModelGen/Program.cs#L193)
- `static string Pascal(string value)` · [tools/BusinessForge.ModelGen/Program.cs · L200](../../tools/BusinessForge.ModelGen/Program.cs#L200)
- `static string CsPrimitive(string type)` · [tools/BusinessForge.ModelGen/Program.cs · L201](../../tools/BusinessForge.ModelGen/Program.cs#L201)
- `static string TsPrimitive(string type)` · [tools/BusinessForge.ModelGen/Program.cs · L209](../../tools/BusinessForge.ModelGen/Program.cs#L209)
- `static Dictionary<string, List<NavigationProperty>> BuildNavigationProperties( JsonElement[] entities, JsonElement[] relationships)` · [tools/BusinessForge.ModelGen/Program.cs · L217](../../tools/BusinessForge.ModelGen/Program.cs#L217)
- `static string CsFieldType(string type, Dictionary<string, JsonElement> definitions, string prefix)` · [tools/BusinessForge.ModelGen/Program.cs · L275](../../tools/BusinessForge.ModelGen/Program.cs#L275)
- `static string TsFieldType(string type, Dictionary<string, JsonElement> definitions, string prefix)` · [tools/BusinessForge.ModelGen/Program.cs · L281](../../tools/BusinessForge.ModelGen/Program.cs#L281)
- `static void WriteIfChanged(string path, string content)` · [tools/BusinessForge.ModelGen/Program.cs · L283](../../tools/BusinessForge.ModelGen/Program.cs#L283)


## scripts/modelctl.py

- `identifier(name)` · [scripts/modelctl.py · L13](../../scripts/modelctl.py#L13)
- `load(project)` · [scripts/modelctl.py · L19](../../scripts/modelctl.py#L19)
- `save(path, manifest)` · [scripts/modelctl.py · L27](../../scripts/modelctl.py#L27)
- `add_entity(manifest, name)` · [scripts/modelctl.py · L31](../../scripts/modelctl.py#L31)
- `add_field(manifest, entity, name, field_type, required, *, unique=False, precision=None, scale=None)` · [scripts/modelctl.py · L38](../../scripts/modelctl.py#L38)
- `add_relationship(manifest, name, from_entity, to_entity, cardinality, *, foreign_key=None, inverse_name=None, join_table=None, on_delete='restrict')` · [scripts/modelctl.py · L63](../../scripts/modelctl.py#L63)
- `add_enum(manifest, name, values, kind)` · [scripts/modelctl.py · L114](../../scripts/modelctl.py#L114)
- `add_value_type(manifest, name, base_type)` · [scripts/modelctl.py · L125](../../scripts/modelctl.py#L125)
- `main()` · [scripts/modelctl.py · L134](../../scripts/modelctl.py#L134)

## scripts/taskctl.py

- `load()` · [scripts/taskctl.py · L12](../../scripts/taskctl.py#L12)
- `find_task(data, task_id)` · [scripts/taskctl.py · L16](../../scripts/taskctl.py#L16)
- `set_status(data, task_id, status)` · [scripts/taskctl.py · L20](../../scripts/taskctl.py#L20)
- `main()` · [scripts/taskctl.py · L33](../../scripts/taskctl.py#L33)

## MSBuild và trang Studio

- `ValidateBusiness` · dependency `(không)`.
- `GenerateModels` · dependency `ValidateBusiness`.
- `BuildBackend` · dependency `GenerateModels`.
- `BuildFrontend` · dependency `GenerateModels`.
- `FullBuild` · dependency `BuildBackend;BuildFrontend`.

[BusinessForge.Build.proj · L1](../../BusinessForge.Build.proj#L1)

- [studio/src/main.tsx · L1](../../studio/src/main.tsx#L1) · App(), useState<Project[]>, useEffect fetch /api/projects, createRoot; ba trạng thái dữ liệu, lỗi hoặc danh sách rỗng.
- [studio/src/style.css · L1](../../studio/src/style.css#L1) · typography, card grid và breakpoint 560px.
