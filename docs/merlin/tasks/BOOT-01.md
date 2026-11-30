# BOOT-01 · Clone reference repositories

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Clone source tham khảo phục vụ review package/template, giữ ngoài build graph. Task registry ghi DONE về bootstrap script; inventory máy đích phụ thuộc lượt chạy thực.

**Điểm sửa hoặc kiểm tra chính** [scripts/clone-references.sh](../../../scripts/clone-references.sh) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `clone-references.sh --minimal/--all` | khi cần xem upstream theo ADR | đọc danh mục trong script, resolve clone hiện có, chạy git cho từng ref và ghi nhận revision thực tế | checkout trong .references và log cho operator |
| `InventoryReference(path)` | khi lập biên bản dependency | ghi remote/revision, license file và mục đích review; kiểm build không có ProjectReference vào thư mục clone | reference inventory |

## Model và thuộc tính

Reference(name,url,localPath,revision,licenseRef,scope:design-only).

## Mã giả của luồng chính

```text
refs = selectReferences(mode); cloneOrInspectEach(refs)
record(remote,gitHead,licensePath); confirmIgnoredByBuild()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** Chạy minimal trong workspace test rồi chạy lại, kiểm không tạo project trùng; solution vẫn build khi không có .references.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [scripts/clone-references.sh](../../../scripts/clone-references.sh)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
