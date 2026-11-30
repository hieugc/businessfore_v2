# Hợp đồng dùng chung · BusinessForge

## Ba ranh giới của xưởng ứng dụng

| Ranh giới | Nguồn đầu vào | Chủ sở hữu kết quả | Khi gọi |
|---|---|---|---|
| Control plane | Credential, claim workspace, project registry, scoped manifest/settings, job | ControlApi xử lý identity, metadata, rights, lifecycle và audit | Khi người dùng/CLI/MCP đọc project, sửa draft, tạo và theo dõi job |
| Compiler/build | Snapshot manifest versioned + toolchain pin + base commit | ModelGen/emitters tạo artifact có stable ID; MSBuild điều phối | Khi validate/generate/build/diff, trước publish |
| App đích | Code/metadata được generate, DI custom handlers và dữ liệu của ứng dụng | Mỗi project đích có EF schema, API, UI và test suite riêng | Khi chạy CRM/HRM/Inventory hoặc ứng dụng mới từ factory |

ControlApi có manifest workspace scoped; ModelGen trong Build.proj mặc định đọc business/projects. Job thật phải chụp đúng manifest của workspace vào input cô lập, truyền đúng input/output của job vào generator rồi lưu artifact reference. Tránh dùng cả thư mục mẫu của platform làm input ngầm cho mọi request.

## Dữ liệu hiện có

| Hợp đồng | Trường / quy tắc | Source gốc |
|---|---|---|
| ProjectManifest | schemaVersion="1.0", project, description?, types, entities, features, relationships theo required/optional của schema. V1 dùng tên entity và field; revision/stable IDs mở rộng ở B-08. | [JSON Schema](../../business/schema/project-manifest-v1.schema.json) |
| Entity, Field | name, primaryKey? (mặc định Id), fields[]. Field name/type/required, unique?, precision?, scale?. Ví dụ CRM Contact.LeadId optional; quan hệ oneToMany và setNull. | [CRM](../../business/projects/crm.json) |
| Custom type | enum/constants có values[], recordStruct có baseType. Class/smart enum và lookup cần thực hiện ở B-03. | [ModelGen](../../tools/BusinessForge.ModelGen/Program.cs) |
| ProjectSummary / settings | Id,Name,Description,EntityCount,File,Settings. DatabaseProvider mặc định PostgreSQL; BuildConfiguration hiện mặc định Debug; GenerateBackend/GenerateFrontend bool mặc định true. | [ProjectRegistry](../../src/BusinessForge.ControlApi/Projects/ProjectRegistry.cs) |
| Platform auth | User kế thừa IdentityUser, WorkspaceId, Role, CreatedAt, IsActive; membership gồm UserId, WorkspaceId, Role, JoinedAt, IsActive. Raw JWT sub, unique_name, workspace_id, role, iat, exp. | [TokenService](../../src/BusinessForge.ControlApi/Auth/Services/TokenService.cs) |
| Platform DB | GenerationJob, unique(workspace_id,idempotency_key), index(status,created_at). PostgreSQL metadata optional ở startup. | [MetadataDbContext](../../src/BusinessForge.ControlApi/Persistence/MetadataDbContext.cs) |
| TaskRecord | id,phase,title,status,depends_on[],acceptance,notes?,merlin. taskctl set dựa vào statusCodes và chặn DONE khi dependency chưa DONE. | [Registry](../../tasks/tasks.json) |

## Quy ước đề xuất cho các hợp đồng mới

- Một stable ID là định danh nghiệp vụ xuyên revision. Không lấy tên hiển thị, vị trí UI hoặc số dòng làm khóa. SourceRef gồm repository/project, commit SHA, relative path và span. Quy ước cho index mới: dòng/cột bắt đầu từ 1, end exclusive; adapter chuyển từ vị trí 0-based của compiler trước khi ghi.
- C# dùng PascalCase, DTO JSON dùng camelCase; Guid trao đổi dạng chuỗi chuẩn; thời gian UTC dạng ISO 8601; nullable khai báo rõ và giữ khác với 0/false/empty string. Hash SHA-256 hex lowercase trên bytes UTF-8 canonically serialized. Giữ thứ tự danh sách có ý nghĩa như execution stages; chỉ sort các tập không thứ tự.
- Thêm field optional vào v1 khi backward-compatible. Thay đổi cần thông tin mới để hiểu chính xác thì tăng schemaVersion, có adapter đọc v1 và fixture migration. Đổi tên business field giữ stable ID; chỉnh kiểu có thể tác động serializer, SQL migration, DTO và UI.
- Với API mới: derive workspace từ principal; kiểm quyền trước khi thực thi. Đề xuất 400 cho body malformed, 401 chưa xác thực, 403 operation thiếu quyền, 404 resource ngoài scope, 409 concurrency/idempotency conflict, 422 semantic validation, 503 dependency chưa sẵn sàng. Với endpoint đã có, ưu tiên contract thực + quyết định migration trong [F-04/F-05](ACTIVE-WORK.md).
- Async I/O .NET nhận CancellationToken từ caller; transaction chỉ bao DB cùng boundary; external HTTP ở ngoài transaction. Idempotency phải có scope, payload fingerprint và hành vi retry sau ambiguous result. Với mutation dùng expected version hoặc revision/digest; phản hồi conflict cho phép giữ draft đủ để compare/retry.
- Đường dẫn output app đích ở generated-apps/<slug>/ hoặc staging riêng theo job. DTO, EF model, TS API client và Resource descriptors derivable từ contract. Mapping generated/custom ghi theo relative path + SHA; build/migrate/apply/push có boundary tách bạch. Code mẫu ở phiếu là pseudocode, không phải lệnh CLI đã ship.

## Backend và công cụ có thể tái sử dụng

| Việc | Đã hiện diện trong archive | Phần được đề xuất |
|---|---|---|
| .NET pipeline | net10.0, global.json 10.0.100 rollForward latestPatch; ASP.NET minimal APIs + Identity/JwtBearer; Npgsql EF package trong ControlApi | worker BackgroundService/telemetry, typed IR, EF app đích, approval/migration flow |
| Codegen | NJsonSchema validation, ModelGen emit text C#/TS, scripts/modelctl.py, Build.proj có 5 target | chọn official scaffolder, NSwag, Scriban/Roslyn nếu cần; custom code cho semantics thuộc BusinessForge |
| UI | studio/package.json pin React và react-dom 19.3.1, Vite 6.4.6, TypeScript 5.9.3 | Refine cho CRUD app đích; React Router cho routing, React Flow/ELK/Mermaid cho graph, Monaco readonly cho source |
| Test | xUnit ControlApi.Tests, Testcontainers PostgreSQL, Python bootstrap và smoke scripts | phát thêm tests dựa trên business examples, generated app E2E và multi-project acceptance |
| Source control | scripts/github-init.sh, scripts/git-push-main.sh, workflow M3 | GitHub App, fenced lease, isolated job snapshots, verified receipts khi retry |

Version của package **đang đề xuất** phải được chọn dựa trên khả năng tương thích tại thời điểm triển khai, chốt pin ở project cần dùng, ghi direct/transitive và license theo AGENTS.md. Không thêm thư viện chỉ vì nó xuất hiện trong một phiếu.

## Hệ thống giao diện

| Thành phần | Token hiện có / quy cách đề xuất |
|---|---|
| Font | Inter, ui-sans-serif, system-ui, -apple-system, sans-serif là stack CSS hiện có. Không phụ thuộc CDN để mở trên Mac; JSON/source/log dùng ui-monospace, SFMono-Regular, monospace. |
| Bề mặt | body #f5f7fb, card #fff, text #162239, border #dfe5ee, phụ #627188 / #6c7b92, accent #3157a7, selected background #eaf1ff, error #b42318. |
| Typography hiện tại | H1 38px desktop, 31px ở ≤560px; eyebrow 11px/800; subtitle/body card 13px; code/footer 12px. Đề xuất form body 14–16px, heading section 20–24px, label 13px/600 và đủ chỗ cho tiếng Việt. |
| Layout hiện tại | main max-width 1050px, padding 28px 22px; grid auto-fit min 220px, gap 16px; card radius 12px, padding 20px. Editor/graph tương lai rộng hơn có inspector riêng, mobile xếp dọc hoặc dùng tabs. |
| Trạng thái | Loading hiển thị đúng vùng đang tải; Empty có hành động phù hợp quyền; Error gắn field và mã; 409 giữ draft và cho xem diff; Forbidden có giải thích; Retry chỉ khi operation có thể lặp. |
| Tương tác | Dùng button, form/label, table headers thực; focus-visible dễ thấy, desktop điều khiển được bằng bàn phím, link tải có tên artifact. Đổi workspace phải bỏ cache scoped và hủy request cũ. |
| Font/màu với task headless | CLI, compiler, SQL và HTTP JSON không render font hoặc màu. Task card xác định consumer nào dùng DTO nếu cần trình bày. |

## Ba fixture xuyên suốt

| Domain | Source | Case đề xuất để nghiệm thu factory |
|---|---|---|
| CRM | [crm.json](../../business/projects/crm.json) | Lead/Contact, AssignLead: authorize → validate owner → HRM fixture → commit + notify qua outbox. |
| Inventory | [inventory.json](../../business/projects/inventory.json) | Product/StockItem: unique SKU nếu khai báo, decimal price giữ precision và quantity tuân rule test. |
| HRM | [hrm.json](../../business/projects/hrm.json) | Employee/LeaveRequest: chỉ người có quyền xử lý transition; case dates/role có expected lấy từ rule đã author. |

Chỉ các field/quan hệ khai báo trong JSON là dữ liệu hiện hành. Những rule, handler hoặc policy cần thêm cho case end-to-end tương lai phải thể hiện trong manifest/examples trước khi phát test; không hardcode theo tên CRM/HRM/Inventory trong compiler.
