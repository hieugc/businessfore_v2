# BOOT-04 · Package task registry and roadmap

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Registry là nguồn trạng thái; ROADMAP là bản đọc cho con người. Gói tài liệu Merlin chỉ mở rộng metadata, không thay dependency graph gốc.

**Điểm sửa hoặc kiểm tra chính** [tasks/tasks.json](../../../tasks/tasks.json) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `taskctl.load / find_task(data,id)` | show/list | đọc UTF-8, giữ nguyên các trường chưa biết, lookup theo ID | task hoặc None |
| `ValidateCoverage(registry,roadmap,cards)` | khi đóng gói | so tập ID, status hợp lệ, dependency tồn tại, kiểm không cycle, link tới đúng card | coverage report hoặc lỗi ghi rõ ID |

## Model và thuộc tính

TaskRecord(id,phase,title,status,depends_on[],acceptance,notes?,merlin?); Phase(id,…) theo tasks.json.

## Mã giả của luồng chính

```text
ids = registry.tasks.map(id); require unique(ids) && allDependenciesExist()
compareIdsToRoadmapAndTaskCards(); reportCoverage()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** 78 ID duy nhất, 69 development + 9 bootstrap; taskctl show F-05 hiển thị đúng note và đường dẫn blueprint.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [tasks/tasks.json](../../../tasks/tasks.json)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
