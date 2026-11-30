# BOOT-08 · Initialize GitHub remote

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Khởi tạo liên kết GitHub do owner cung cấp, repo này đã có main theo registry. Chỉ đối chiếu remote khi làm việc trên bản clone, ZIP không có .git.

**Điểm sửa hoặc kiểm tra chính** [scripts/github-init.sh](../../../scripts/github-init.sh) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `github-init.sh(ownerRepo)` | setup một workspace mới có quyền | kiểm gh auth status, format OWNER/REPO, root repo, nhánh main; kiểm remote hiện có theo script, không gắn nhầm repo | origin đã cấu hình hoặc lỗi |
| `VerifyRemote(origin,expected)` | sau setup | đọc git remote get-url origin và refs/heads/main khi có remote head; normalize SSH/HTTPS trước so repo identity | connection receipt |

## Model và thuộc tính

RemoteIdentity(owner,name,originUrl,branch,headSha?); không lưu credential.

## Mã giả của luồng chính

```text
require ghAuthReady && validOwnerRepo; inspectGitRootAndBranch()
ensureExpectedOrigin(); verifyMainIdentity()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** Trên bản clone mục tiêu, kiểm owner/repo/main khớp. Với ZIP đã giải nén, dùng clone chứa lịch sử trước khi dùng scripts/git-push-main.sh.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [scripts/github-init.sh](../../../scripts/github-init.sh)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
