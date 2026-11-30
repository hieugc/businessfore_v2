# BOOT-09 · Push initial source to main

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| DONE | BOOT | Không có | Đã ghi DONE trong registry · kiểm hồi quy khi thành phần thay đổi |

## Tiến độ đối chiếu

Bootstrap tasks represent locally prepared source; machine-specific steps remain unexecuted.

## Kiến trúc và quyền sở hữu source

Bootstrap push dùng generation ID, verify script và kiểm SHA remote. Chạy trên worktree cô lập vì script hiện git add -A.

**Điểm sửa hoặc kiểm tra chính** [scripts/git-push-main.sh](../../../scripts/git-push-main.sh) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `git-push-main.sh(generation_id,message)` | operator push batch đã review | validate ID, bắt buộc main, fetch origin/main và kiểm ancestor; chạy verify trước stage/commit, dùng trailer và push thường | commit + push hoặc dừng nếu diverged |
| `VerifyPublishedHead(localSha,remoteRef)` | sau push | đọc ls-remote main, so SHA; ghi .businessforge/last-push.json sau khi khớp | {generationId,mainSha} hoặc lỗi verification |

## Model và thuộc tính

Generation ID pattern BF-<scope>-<ít nhất 6 chữ số>; PushRecord(generationId,mainSha).

## Mã giả của luồng chính

```text
require currentBranch==main && fastForwardPossible(); verify()
if stagedDiff: commitWithGenerationTrailer(id); pushMain()
require lsRemoteMain()==HEAD; writeLastPushReceipt()
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** Dùng bare remote fixture có commit cạnh tranh → dừng; no change không sinh commit mới. Không stage local secrets, artifacts hoặc thay đổi ngoài task vào batch.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [scripts/git-push-main.sh](../../../scripts/git-push-main.sh)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
