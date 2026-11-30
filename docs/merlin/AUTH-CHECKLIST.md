# F-04 · Kiểm tra 53 mục Spec Kit

Tất cả 53 mục có dấu [x] trong bản đính kèm. T022 được thay thế bởi T030. Dùng từng hợp đồng dưới đây để kiểm lại ở SHA đang thi công. F-04 có thêm các ca chặn đóng task trong [phiếu F-04](tasks/F-04.md). Phần sửa đề xuất trong phiếu cha cần đồng bộ với spec và test trước khi phát hành.

Các dòng kiểm thử của checklist ghi loại bằng chứng cần lấy. Test file là nơi tái sử dụng hoặc mở rộng. Phần giao diện của các mục này là HTTP JSON, cấu hình, CLI hoặc test report. Form dự án của Studio được mô tả trong [ST-01](tasks/ST-01.md).

## T001

**Chủ sở hữu** [User.cs](../../src/BusinessForge.ControlApi/Auth/Models/User.cs) · **Điểm gọi** `User, WorkspaceMembership, Role`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Model binding của Identity | Đặt model dưới Auth/Models; User kế thừa IdentityUser và giữ WorkspaceId/Role/CreatedAt/IsActive | Compile và serializer chỉ cho phép DTO public ở HTTP |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs).

## T002

**Chủ sở hữu** [IdentityService.cs](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs) · **Điểm gọi** `IdentityService`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| DI nhận file stores và hasher | Đặt orchestration tạo/cập nhật/xóa vào Auth/Services, truyền ct cho disk I/O | Resolve dịch vụ một lần đúng lifetime và dùng chung workspace root |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs).

## T003

**Chủ sở hữu** [PolicyClaims.cs](../../src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs) · **Điểm gọi** `PolicyClaims`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Startup policy registration | Đặt tên policy và requirement/handler trong Auth/Authorization, endpoint tham chiếu cùng constant | Compiler bắt lỗi sai policy symbol; runtime có policy tương ứng |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs).

## T004

**Chủ sở hữu** [AuthEndpoints.cs](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs) · **Điểm gọi** `AuthEndpoints.MapAuthEndpoints`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| IEndpointRouteBuilder trong Program | Đăng ký một route login và một route register, serialize request/response từ contract | Endpoint routing hoạt động cho JSON đã khai báo |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs](../../tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs).

## T005

**Chủ sở hữu** [IdentityOptions.cs](../../src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs) · **Điểm gọi** `IdentityOptions, JwtOptions`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| IConfiguration tại startup | Bind options qua namespace Auth/Configuration; kiểm lifetime và signing key trước khi mở host | DI cấp đúng giá trị cho TokenService |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Configuration/IdentityOptionsTests.cs](../../tests/BusinessForge.ControlApi.Tests/Configuration/IdentityOptionsTests.cs).

## T010

**Chủ sở hữu** [IdentityOptions.cs](../../src/BusinessForge.ControlApi/Auth/Configuration/IdentityOptions.cs) · **Điểm gọi** `JwtOptions.TokenLifetime/SecretKey`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| section Jwt và JWT_SECRET fallback | Giữ lifetime mặc định 1h, đọc secret qua provider, validate trước token signing; tránh ghi giá trị bí mật vào log | Config hợp lệ hoặc khởi động dừng với tên trường |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Configuration/IdentityOptionsTests.cs](../../tests/BusinessForge.ControlApi.Tests/Configuration/IdentityOptionsTests.cs).

## T011

**Chủ sở hữu** [custom-tokens.xml](../../src/BusinessForge.ControlApi/Auth/Configuration/custom-tokens.xml) · **Điểm gọi** `Scope definitions`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Khi review auth contract | Đối chiếu tên scope khai báo với policy và routes trong Program; ghi rõ XML là mô tả nếu runtime không đọc | Các scope mô tả khớp runtime |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs).

## T012

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `AddJwtBearer / UseAuthentication`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Request tới protected endpoint | Cấu hình authn trước authz, kiểm lifetime/signature, giữ raw claim names, dùng fail của framework cho token invalid | ClaimsPrincipal hợp lệ hoặc 401 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs](../../tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs).

## T020

**Chủ sở hữu** [FileUserStore.cs](../../src/BusinessForge.ControlApi/Auth/Services/FileUserStore.cs) · **Điểm gọi** `CreateAsync / FindByIdAsync / UpdateAsync / DeleteAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| User từ IdentityService, ct | Dùng file store ở workspace root, normalize username theo contract, serialize write, kiểm duplicate và lưu/đọc lại từ process mới | IdentityResult hoặc User?; dữ liệu scope đúng |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/FileUserStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileUserStoreTests.cs).

## T021

**Chủ sở hữu** [FileUserPasswordStore.cs](../../src/BusinessForge.ControlApi/Auth/Services/FileUserPasswordStore.cs) · **Điểm gọi** `HashPassword / VerifyHashedPassword`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| mật khẩu được gửi trong login hoặc create | Dùng PasswordHasher của Identity, so hash bằng VerifyHashedPassword, chỉ trả trạng thái verify; không hardcode tham số thuật toán dựa vào mô tả cũ | PasswordVerificationResult hoặc salted hash dùng để lưu |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/FileUserPasswordStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileUserPasswordStoreTests.cs).

## T022

**Chủ sở hữu** [Role.cs](../../src/BusinessForge.ControlApi/Auth/Models/Role.cs) · **Điểm gọi** `Role enum, User.Role`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| khi lưu model hoặc phát role claim | Mục đã được thay bằng T030; giữ một enum Viewer=0, Editor=1, Admin=2; role persisted trên User/membership theo thiết kế hiện hành | Xác minh consistency khi đổi vai trò; không tạo FileRoleStore |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs).

## T030

**Chủ sở hữu** [FileWorkspaceMembershipStore.cs](../../src/BusinessForge.ControlApi/Auth/Services/FileWorkspaceMembershipStore.cs) · **Điểm gọi** `GetByUserIdAsync / SetActiveAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| UserId Guid, workspace và ct | ghi membership khi tạo user; đọc lại bằng userId; revoke qua active flag thay vì xóa bằng chứng | WorkspaceMembership? hoặc IdentityResult |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/FileWorkspaceMembershipStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileWorkspaceMembershipStoreTests.cs).

## T031

**Chủ sở hữu** [TokenService.cs](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs) · **Điểm gọi** `GenerateTokenAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| User đã xác thực, JwtOptions | Tạo sub, unique_name, workspace_id, role, iat/exp; ký HS256, dùng UTC | JWT string; kiểm claim names raw |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs).

## T040

**Chủ sở hữu** [WorkspaceAccessRequirement.cs](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAccessRequirement.cs) · **Điểm gọi** `WorkspaceAccessRequirement`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| khi chọn policy tài nguyên theo workspace | Định nghĩa requirement của framework; handler diễn giải principal và route khi policy sử dụng nó | Requirement đưa vào authorization context |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/WorkspaceAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/WorkspaceAuthorizationHandlerTests.cs).

## T041

**Chủ sở hữu** [WorkspaceAuthorizationHandler.cs](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs) · **Điểm gọi** `HandleRequirementAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| claim workspace_id, route values, method | Kiểm đúng workspace; context.Succeed hoặc Fail. HTTP 404 đọc khác scope do route/lookup xử lý; handler.Fail một mình không đảm bảo 404 | Decision cho policy, không trả dữ liệu resource |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/WorkspaceAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/WorkspaceAuthorizationHandlerTests.cs).

## T042

**Chủ sở hữu** [PolicyClaims.cs](../../src/BusinessForge.ControlApi/Auth/Authorization/PolicyClaims.cs) · **Điểm gọi** `RequireAuthentication / RequireViewer / RequireEditor / RequireAdmin`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| khi gán policy vào route | Ánh xạ stable policy name ↔ predicate Role; reject role ngoài enum trước hierarchy comparison | Viewer≤Editor≤Admin áp đúng từng route |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs).

## T050

**Chủ sở hữu** [ProjectRegistry.cs](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs) · **Điểm gọi** `CreateAsync / ListAsync / GetAsync / GetSettingsAsync / UpdateSettingsAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| workspaceId đã resolve, slug và ct | Resolve .businessforge/workspaces/{workspaceId}/projects; validate slug, tách file và settings theo workspace | ProjectSummary/settings của workspace hoặc null |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Projects/ProjectRegistryWorkspaceScopeTests.cs](../../tests/BusinessForge.ControlApi.Tests/Projects/ProjectRegistryWorkspaceScopeTests.cs).

## T051

**Chủ sở hữu** [WorkspaceAccessor.cs](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs) · **Điểm gọi** `GetWorkspaceId / GetRequiredWorkspaceId`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| HttpContext.User | đọc raw workspace_id, TryParse Guid, yêu cầu principal authenticated; hàm required fail nếu thiếu | Guid? hoặc Guid có hiệu lực |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/WorkspaceAccessorTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/WorkspaceAccessorTests.cs).

## T052

**Chủ sở hữu** [IdentityService.cs](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs) · **Điểm gọi** `LoadUserByIdAsync / CreateUserAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| username,password,workspaceId,role,ct | validate user, hash password, tạo identity và membership; kiểm nhánh lỗi giữa hai writes có cleanup/khả năng recover | CreateUserResult hoặc User? đúng scope |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs).

## T060

**Chủ sở hữu** [TokenServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs) · **Điểm gọi** `claim/expiration assertions`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| user fixture + lifetime xác định | phát và decode token, assert sub/workspace_id/role và cửa sổ hết hạn; khóa test độc lập | xUnit report cho contract token |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs).

## T061

**Chủ sở hữu** [FileUserPasswordStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileUserPasswordStoreTests.cs) · **Điểm gọi** `HashPassword / VerifyHashedPassword regression`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| password đúng/sai, malformed hash | so verify status, kiểm hai lần hash cùng text có salt khác; tránh so hash literal | pass khi chỉ credential hợp lệ được chấp nhận |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/FileUserPasswordStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileUserPasswordStoreTests.cs).

## T070

**Chủ sở hữu** [AuthEndpoints.cs](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs) · **Điểm gọi** `MapAuthEndpoints → register`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| RegisterRequest Username 2..64,Password ≥6,Role? | validate charset và enum value, lấy workspace từ principal, hạn chế quyền tạo user theo quyết định đã đồng bộ contract; gọi CreateUserAsync | 201 RegisterResponse; invalid 400/duplicate 409/denied 401 hoặc 403 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs](../../tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs).

## T071

**Chủ sở hữu** [IdentityService.cs](../../src/BusinessForge.ControlApi/Auth/Services/IdentityService.cs) · **Điểm gọi** `CreateUserAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| đăng ký + workspace thực của caller | check uniqueness và tạo membership cùng workspace; kiểm quan hệ lookup global login so với uniqueness scoped trước khi support cùng username ở hai workspace | identity + membership cùng trỏ user, lỗi rõ khi trùng |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/IdentityServiceTests.cs).

## T072

**Chủ sở hữu** [AuthEndpoints.json.md](../../tests/BusinessForge.ControlApi.Tests/Authentication/Contract/AuthEndpoints.json.md) · **Điểm gọi** `Register contract`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| trước thay đổi DTO/register policy | đồng bộ contracts/auth-api.json với MapAuthEndpoints và tài liệu test, thống nhất admin-only, enum mặc định và error payload | contract fixture đối chiếu request thật |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs](../../tests/BusinessForge.ControlApi.Tests/Endpoints/RegisterEndpointTests.cs).

## T080

**Chủ sở hữu** [AuthEndpoints.cs](../../src/BusinessForge.ControlApi/Auth/Endpoints/AuthEndpoints.cs) · **Điểm gọi** `GetExistingUserAsync / VerifyHashedPassword`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| LoginRequest, POST login | normalize username; verify user active + password bằng Identity; lỗi auth trả chung; project sang DTO chỉ liệt kê trường public | 200 LoginResponse hoặc 401 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Endpoints/LoginEndpointTests.cs](../../tests/BusinessForge.ControlApi.Tests/Endpoints/LoginEndpointTests.cs).

## T081

**Chủ sở hữu** [TokenService.cs](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs) · **Điểm gọi** `GenerateTokenAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| user verified bởi T080 | phát signed JWT với issuer/audience do host trông đợi, token lifetime từ config; test signed token qua protected route | bearer token và identity public |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/TokenServiceTests.cs).

## T082

**Chủ sở hữu** [AuthEndpoints.json.md](../../tests/BusinessForge.ControlApi.Tests/Authentication/Contract/AuthEndpoints.json.md) · **Điểm gọi** `Login contract`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| JSON trả về từ endpoint | assert exact public fields của user và token presence, đối chiếu schema và contract document; không serialize IdentityUser nguyên object | schema regression cho successful/failed login |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Endpoints/LoginEndpointTests.cs](../../tests/BusinessForge.ControlApi.Tests/Endpoints/LoginEndpointTests.cs).

## T090

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `MapGet project list/detail/settings`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| bearer principal có Viewer | dependency WorkspaceAccessor→ProjectRegistry, lọc scope ngay trước query/read, map not found | 200 scoped, anonymous 401, sai workspace detail 404 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/E2E/ExistingEndpointsRegressionTest.cs](../../tests/BusinessForge.ControlApi.Tests/E2E/ExistingEndpointsRegressionTest.cs).

## T091

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `MapPost /api/projects`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| CreateProjectRequest + Editor principal | gắn RequireEditor, gọi registry với workspace từ claim; map duplicate và invalid input | 201 hoặc 400/403/409 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs).

## T092

**Chủ sở hữu** [UserStoriesTest_Us1_SigninAndAccessData.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs) · **Điểm gọi** `US1 integration`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| fixture admin, user và workspace test | login HTTP thật trong test host, dùng bearer truy cập project, kiểm invalid credential và protected route toàn tuyến | evidence theo user story thay vì chỉ unit pass |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs).

## T100

**Chủ sở hữu** [BootstrapSeeder.cs](../../src/BusinessForge.ControlApi/Auth/Services/BootstrapSeeder.cs) · **Điểm gọi** `SeedBootstrapAdminAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| section BootstrapAdmin khi startup | validate options, tìm user đã tồn tại, tạo user/membership một lần, dùng workspace ID test tách biệt; tránh log password | Admin và workspace sử dụng được sau restart |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/BootstrapSeederTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/BootstrapSeederTests.cs).

## T110

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `AddAuthorization policy registrations`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| claim role do JWT handler cấp | kiểm Enum.IsDefined và membership còn thực trước khi so role hierarchy; kiểm response thay đổi nếu role bị hạ trong phiên | 403 operation thiếu quyền; administrative action cho Admin |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs).

## T111

**Chủ sở hữu** [WorkspaceAccessor.cs](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceAccessor.cs) · **Điểm gọi** `GetRequiredWorkspaceId + policy assertion`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| authenticated request | accessor chỉ resolve workspace; route chọn policy role tương ứng trong Program | scoped call dùng đúng Guid và policy |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/WorkspaceAccessorTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/WorkspaceAccessorTests.cs).

## T120

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `GET /api/users`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Admin principal | chỉ list users trong workspace, project public DTO, không trả hash hay metadata identity nội bộ | 200 danh sách, 403 nếu không phải admin |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs).

## T121

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `POST /api/users`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| CreateUserRequest, Admin principal | validate role/username, create user + membership ở current workspace, map duplicate | 201 public DTO hoặc 400/403/409 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs).

## T122

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `PUT /api/users/{userId}/role`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| RoleRequest, caller scope | validate target nằm cùng workspace, parse defined role, update user và membership; kiểm token cũ sau thay đổi | cập nhật role hoặc lỗi quyền/scope |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs).

## T123

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `DELETE /api/users/{userId}`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| userId trong route, Admin | kiểm scope, revoke/remove theo handler hiện hành, assert subsequent auth bị chặn; giữ responses nhất quán | response của route, target ngoài scope không bị thay đổi |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs).

## T130

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `GET /api/projects và /{projectId}`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| viewer/member hiện hành | resolve workspace từ claims, filter trước projection, enumerate đúng scoped catalog | list/detail hoặc 404 ngoài scope |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs).

## T131

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `PUT /api/projects/{projectId}/settings`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| settings payload, editor/member | validate provider/configuration theo registry; lưu vào workspace caller và giữ int/bool theo contract | settings cập nhật hoặc 403/404 |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs).

## T132

**Chủ sở hữu** [RoleBasedAuthorizationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs) · **Điểm gọi** `Role matrix integration`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| cùng project với token Viewer, Editor, Admin | thực hiện các operation đọc/tạo project và quản trị users từ API thật; đối chiếu status của từng ô | assert matrix theo role, body public |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleBasedAuthorizationTest.cs).

## T133

**Chủ sở hữu** [PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs) · **Điểm gọi** `AuthorizationHandler unit cases`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| ClaimsPrincipal synthetic + workspace route | test missing/invalid claim, route match/mismatch, role predicate đúng; phân biệt handler result với HTTP result | unit assertion trên success/failure |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Unit/PolicyAuthorizationHandlerTests.cs).

## T134

**Chủ sở hữu** [RoleEnforcementTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs) · **Điểm gọi** `Protected route denial cases`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| bearer hợp lệ thiếu permission | gọi write/admin route, verify denied đồng thời không có dữ liệu thay đổi | 403 và persisted state nguyên vẹn |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/RoleEnforcementTest.cs).

## T140

**Chủ sở hữu** [WorkspaceMembershipService.cs](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs) · **Điểm gọi** `GetUserMembershipAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| userId,ct sau token validated | gọi GetByUserIdAsync, inactive hoặc absent trả null; so workspace/role với claim khi tích hợp middleware | WorkspaceMembership? cho authorization |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Services/FileWorkspaceMembershipStoreTests.cs](../../tests/BusinessForge.ControlApi.Tests/Services/FileWorkspaceMembershipStoreTests.cs).

## T141

**Chủ sở hữu** [WorkspaceMembershipService.cs](../../src/BusinessForge.ControlApi/Auth/Services/WorkspaceMembershipService.cs) · **Điểm gọi** `RemoveUserMembershipAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| userId,ct từ admin flow | gọi SetActiveAsync(false) và refresh liveness; đối chiếu User.IsActive nếu cập nhật nhiều store | IdentityResult; lần dùng token sau bị chặn |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs).

## T150

**Chủ sở hữu** [WorkspaceAuthorizationHandler.cs](../../src/BusinessForge.ControlApi/Auth/Authorization/WorkspaceAuthorizationHandler.cs) · **Điểm gọi** `HandleRequirementAsync + scoped registry`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| route/resource và workspace_id | so ID nếu route có workspace, đồng thời mọi read/write dùng registry đã lọc; dùng API test cho status theo spec | ngoài scope read 404, write denial theo operation |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs).

## T151

**Chủ sở hữu** [CrossWorkspaceIsolationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs) · **Điểm gọi** `cross-workspace scenario`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| hai workspace với user và project độc lập | tạo tài nguyên mỗi phía rồi đọc qua HTTP bằng user phía kia; so list/detail và dữ liệu của B | không lộ tài nguyên A vào B |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authorization/Integration/CrossWorkspaceIsolationTest.cs).

## T160

**Chủ sở hữu** [MembershipRevocationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs) · **Điểm gọi** `revocation integration`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| token chưa hết hạn của user có membership | revoke membership qua service/route, dùng lại cùng token, assert bị từ chối trước business operation | 401 và zero mutation |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/MembershipRevocationTest.cs).

## T170

**Chủ sở hữu** [WorkspaceMigrationWizard.cs](../../src/BusinessForge.ControlApi/Projects/Migrations/WorkspaceMigrationWizard.cs) · **Điểm gọi** `MigrateAsync`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| legacy manifests/settings, bootstrapWorkspaceId | copy sang workspace đích theo thuật toán hiện có, bảo vệ file đích, giữ original; chạy lần 2 và so hash | workspace materialized, idempotent migration |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Projects/WorkspaceMigrationWizardTests.cs](../../tests/BusinessForge.ControlApi.Tests/Projects/WorkspaceMigrationWizardTests.cs).

## T180

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `JwtBearer TokenValidationParameters`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| bearer token trên protected resource | framework validate signing key, algorithm/lifetime và options đúng theo cấu hình; kiểm invalid/expired trên test host | 401 với credential không hợp lệ |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs](../../tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs).

## T181

**Chủ sở hữu** [Program.cs](../../src/BusinessForge.ControlApi/Program.cs) · **Điểm gọi** `UseAuthentication + AddJwtBearer`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| Authorization HTTP header | framework trích Bearer, giữ raw claim names; regression /me đọc sub/role giống TokenService | principal hoặc 401, không ghi token vào log |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs](../../tests/BusinessForge.ControlApi.Tests/Configuration/JwtAuthenticationTests.cs).

## T190

**Chủ sở hữu** [quickstart.md](../../specs/001-workspace-authentication-permissions/quickstart.md) · **Điểm gọi** `quickstart auth scenarios`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| test host + bootstrap test values | chạy theo thứ tự login→register→role→isolation→revoke, ghi status code và expected fields đã lọc | biên bản có môi trường/phiên bản/id scenario |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs](../../tests/BusinessForge.ControlApi.Tests/Authentication/Integration/UserStoriesTest_Us1_SigninAndAccessData.cs).

## T195

**Chủ sở hữu** [ExistingEndpointsRegressionTest.cs](../../tests/BusinessForge.ControlApi.Tests/E2E/ExistingEndpointsRegressionTest.cs) · **Điểm gọi** `project endpoint regressions`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| token và workspace fixture trước/sau thay đổi | so danh sách/detail/settings đúng shape, status và ownership; kiểm dữ liệu legacy sau migration wizard | regression report cho API cũ |

**Kiểm chứng** [tests/BusinessForge.ControlApi.Tests/E2E/ExistingEndpointsRegressionTest.cs](../../tests/BusinessForge.ControlApi.Tests/E2E/ExistingEndpointsRegressionTest.cs).

## T200

**Chủ sở hữu** [verify.sh](../../scripts/verify.sh) · **Điểm gọi** `scripts/verify.sh`.

| Input / khi gọi | Cách triển khai và kiểm tra | Output / tiêu chí đạt |
|---|---|---|
| clean repo với SDK Node .NET Docker và deps | Python suite → dotnet test → FullBuild → schema/relationship/API smoke; ghi rõ config thực; nếu Node bị thiếu lib xử lý toolchain rồi chạy lại | log đủ tất cả pha trên cùng source SHA; thiếu phase giữ F-04 mở |

**Kiểm chứng** [scripts/verify.sh](../../scripts/verify.sh).

