# BOOT-03 · Link an existing external project

| Trạng thái trong ZIP | Phase | Phụ thuộc registry | Mốc thi công đề xuất |
|---|---|---|---|
| TODO | BOOT | Không có | Nền tảng và kiểm chứng |

## Tiến độ đối chiếu

Có script trợ giúp. config/connected-projects.json trong ZIP là object rỗng.

## Kiến trúc và quyền sở hữu source

Script có sẵn nhưng operation thật vẫn TODO. Chọn repo mẫu được phép hoặc git fixture local để kiểm trước khi liên kết project mục tiêu.

**Điểm sửa hoặc kiểm tra chính** [scripts/link-project.sh](../../../scripts/link-project.sh) (đã có trong ZIP). Chữ ký trong bảng mô tả interface của task. Với member đang có, giữ đầy đủ overload và tham số trong source. Với capability chưa có, tên và đường dẫn là đề xuất. Pseudocode diễn tả thuật toán cần đạt.

## Class, method, input → process → output

| Class / hàm / operation | Caller và thời điểm gọi | Xử lý trong implementation | Kết quả / lỗi |
|---|---|---|---|
| `link-project.sh(source_ref,slug)` | operator truyền repo/path và slug | validate slug, từ chối dest có sẵn; symlink local git repo hoặc clone remote vào connected-projects/<slug>; cập nhật config sau thành công | registry entry hoặc exit nonzero |
| `VerifyLink(configEntry)` | sau link | resolve target, xác nhận git root, HEAD, remote nếu có, khớp slug; nếu ghi registry thất bại ghi nhận và phục hồi chỉ path vừa tạo | LinkReceipt đủ phân biệt fixture và onboarding thật |

## Model và thuộc tính

ConnectedProject{source:string,kind:clone/local-link,worktree:string}; dictionary key=slug. Receipt(slug,sourceRef,headSha,verifiedUtc).

## Mã giả của luồng chính

```text
require validSlug && absent(dest); chooseLocalLinkOrClone(sourceRef)
verifyGitHead(dest); persistRegistryEntry(slug,sourceRef,kind,relativePath)
```

## Giao diện

Bề mặt bàn giao là CLI stdout/stderr và artifact có thể đọc lại. Task không yêu cầu thêm màn hình. Khi consumer cần hiển thị kết quả, dùng DTO trên và [quy cách Studio](../CONTRACTS.md).

## Nghiệm thu và bằng chứng

**Ca bắt buộc cho task.** Git fixture trong thư mục tạm → link, đọc HEAD và config; slug đã tồn tại bị từ chối; không chạy trên repo thật cho đến khi biết đích và quyền. Cập nhật status sau evidence onboarding.

**Lệnh hồi quy đã tồn tại trong snapshot.** Các lệnh này chỉ bao phủ baseline; thêm assertion của ca trên vào test tương ứng khi hiện thực phần mới.

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
python3 scripts/taskctl.py show BOOT-03
```

**Đầu ra bàn giao cho Merlin**

- [ ] Đối chiếu implementation tại điểm gọi trên và ghi phần reuse, phần cần thay, package/template cùng phiên bản đã chọn.
- [ ] Kiểm bằng ca bắt buộc, lưu command, dữ liệu fixture, kết quả thực, revision, file/artefact liên quan.
- [ ] Ghi trạng thái, phụ thuộc còn chờ, commit và bằng chứng theo [acceptance](../../../tasks/ACCEPTANCE.md). Task đã DONE chỉ mở lại khi có regression.

## Source đọc trước khi thi công

- [scripts/link-project.sh](../../../scripts/link-project.sh)
- [tasks/ROADMAP.md](../../../tasks/ROADMAP.md)
- [scripts/init.sh](../../../scripts/init.sh)
- [tests/test_bootstrap.py](../../../tests/test_bootstrap.py)
- [config/connected-projects.json](../../../config/connected-projects.json)

[Tiến độ và thứ tự thi công](../README.md) · [Hợp đồng chung](../CONTRACTS.md)
