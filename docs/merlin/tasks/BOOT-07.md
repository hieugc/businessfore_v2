# BOOT-07 · Implement task status CLI

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Python CLI là nơi thực hiện chuyển trạng thái của registry nội bộ. Mermaid/Studio có thể đọc trạng thái sau này qua adapter.

**Điểm sửa hoặc kiểm tra chính** [scripts/taskctl.py](../../../scripts/taskctl.py) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `set_status(data,task_id,status)` | taskctl set | kiểm ID, enum và dependency DONE trước khi set DONE; lưu JSON UTF-8 ở main sau validate | TaskRecord cập nhật hoặc ValueError |
| `main(summary/list/show)` | operator/agent xem việc tiếp theo | aggregate theo status, lọc phase hoặc print JSON của task theo ID | stdout/exit code rõ ràng |

## Model và thuộc tính

Status ∈ TODO/IN_PROGRESS/BLOCKED/DONE; depends_on:list<string>. CLI kiểm dependency; bằng chứng và review còn do người thực thi ghi nhận.

## Mã giả của luồng chính

```text
task = find_task(load(),id); require valid(status)
if status==DONE: require allDependsOnDone(task); task.status=status; saveJson()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** Set B-05 DONE khi B-04 TODO phải fail trên fixture; show trả blueprint path; test round-trip giữ trường merlin sau cập nhật status.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [scripts/taskctl.py](../../../scripts/taskctl.py)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
