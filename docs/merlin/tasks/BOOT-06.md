# BOOT-06 · Write model generator and MSBuild target

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Proof sinh model .NET và TS từ manifest đã hoạt động. Không coi FullBuild là sản phẩm factory CRUD hoàn chỉnh.

**Điểm sửa hoặc kiểm tra chính** [BusinessForge.Build.proj](../../../BusinessForge.Build.proj) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `ValidateBusiness / GenerateModels(input,schema)` | MSBuild target | tool ModelGen đọc tất cả project và validate, sau đó emit partial class + TS theo project; WriteIfChanged tránh churn | src/BusinessForge.GeneratedModels/Generated và studio/src/generated |
| `BuildBackend / BuildFrontend(configuration)` | FullBuild | build .NET solution và npm build đúng thư mục, chuyển status của tool con | assembly .NET và Vite dist |

## Model và thuộc tính

GeneratorArgs(input,schema,csharp,typescript,validate-only); ProjectManifest(schemaVersion,project,types[],entities[],features[],relationships?).

## Mã giả của luồng chính

```text
validateAll(input,schema); for manifest in orderedProjects: emitCsAndTs(manifest)
writeOnlyIfContentDiffers(); compileBothTargets()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** So output 3 manifest trước/sau lượt GenerateModels thứ hai, kiểm output biên dịch được. Thêm manifest mới phải sinh type mới không cần hardcode danh mục.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [BusinessForge.Build.proj](../../../BusinessForge.Build.proj)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
