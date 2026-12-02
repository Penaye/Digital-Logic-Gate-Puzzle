# Digital Logic Gate Puzzle

Trò chơi giải đố thiết kế mạch điện tử số chạy hoàn toàn trên trình duyệt: **HTML5 + CSS3 + Vanilla JavaScript ES Modules**, không framework, không máy chủ, chơi được ngoại tuyến (PWA), dùng đồng nhất trên máy tính (chuột, phím tắt) và điện thoại (cảm ứng, dọc/ngang).

## Tính năng chính

- **16 màn chơi / 4 giai đoạn**
  1. Cổng phổ quát (chỉ NAND): NOT, AND, OR, NOR, XOR
  2. Mạch số học: Half Adder, Full Adder, 2-bit Adder, 4-bit Adder (256 tổ hợp)
  3. Định tuyến & hiển thị: 2-to-1 MUX, 1-to-2 DEMUX, 2-to-4 Decoder, LED 7 thanh (hiển thị số 0–3)
  4. Mạch tuần tự có Clock: SR Latch, Master-Slave D Flip-Flop, Thanh ghi 1-bit
- **Kiểm thử tự động** toàn bộ 2^N tổ hợp, chế độ *tức thì* và *từng bước* (dòng điện lan truyền theo lớp Topo). Dừng tại **dòng sai đầu tiên** và giữ nguyên tín hiệu trên dây để dò lỗi.
- **Chấm điểm 2 mốc**: *Đạt chuẩn* (đúng 100%) và *Tối ưu* (số cổng gốc ≤ Par).
- **Phát hiện chu trình bằng thuật toán Kahn** (+ Tarjan SCC để chỉ tô đỏ đúng các dây thuộc vòng lặp). Màn tổ hợp: cảnh báo + khóa nút chạy; màn tuần tự: cho phép hồi tiếp.
- **Custom IC**: đóng gói mạch đã giải thành chip tái sử dụng, lồng nhiều cấp, mỗi thể hiện giữ trạng thái riêng, chi phí Par tính theo số cổng gốc đệ quy; phát hiện vòng lặp/đệ quy ẩn bên trong chip.
- **Sandbox** và **trình tạo màn chơi** từ bảng chân trị bất kỳ, chia sẻ qua `#level=...`.
- **Di động**: Pointer Events thống nhất, `touch-action: none`, vùng chạm chân pin ≥ 44×44 px ở mọi mức zoom, kéo dây hoặc **chạm-để-nối**, kéo 1 ngón để di chuyển, chụm 2 ngón để thu phóng, ngăn kéo bảng chân trị trượt lên, `100dvh` + `safe-area-inset`.
- **Đồng bộ không máy chủ**: tự lưu vào `localStorage` (có phiên bản schema), mã **QR tự vẽ bằng JS thuần** (ISO/IEC 18004, Reed-Solomon GF(256), V1–40), đường dẫn nén `#sync=...` (deflate-raw + Base64URL) với hộp thoại **Gộp / Ghi đè**, xuất/nhập file JSON.

## Chạy cục bộ

ES Modules và Service Worker cần chạy qua HTTP (không mở trực tiếp `file://`):

```bash
cd logic-gate-puzzle
python -m http.server 8080
# mở http://localhost:8080
```

## Triển khai GitHub Pages

1. Đẩy thư mục `logic-gate-puzzle` lên một repository (gốc repo hoặc thư mục con).
2. *Settings → Pages → Deploy from a branch*, chọn nhánh và thư mục.
3. Mọi đường dẫn đều tương đối (`./...`) nên chạy được ở cả `user.github.io/repo/`.

Khi cập nhật code, tăng `CACHE_NAME` trong `sw.js` để người chơi nhận bản mới.

## Thao tác

| Thao tác | Máy tính | Điện thoại |
|---|---|---|
| Thêm linh kiện | Nhấn nút trên thanh bên trái | Nhấn nút trên thanh cuộn ngang phía dưới |
| Nối dây | Kéo từ chân này sang chân kia, hoặc nhấn 2 chân lần lượt | Chạm chân nguồn rồi chạm chân đích (hoặc kéo) |
| Di chuyển bàn mạch | Kéo nền trống | Kéo 1 ngón trên nền trống |
| Thu phóng | Lăn chuột, nút `+ / − / ⛶` | Chụm/mở 2 ngón, nút `+ / − / ⛶` |
| Đổi 0/1 ở ngõ vào | Nhấn ô 0/1 trên khối INPUT | Chạm ô 0/1 |
| Xóa | `Delete`/`Backspace`, chuột phải, nút 🗑 | Chọn rồi nhấn 🗑 |
| Hoàn tác / Làm lại | `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Nút ↶ / ↷ |
| Hủy thao tác | `Esc` | Chạm nền trống |

## Kiến trúc

```text
js/engine/   Logic Engine thuần, không phụ thuộc DOM
  gates.js        Hàm cổng logic 3 trạng thái (0, 1, null = hở), Clock, D Flip-Flop
  graph.js        Đồ thị nút/chân/dây, luật 1 dây/chân vào, Kahn + Tarjan SCC
  subcircuit.js   Custom IC, kiểm tra phân cấp, mô phỏng lồng nhau, hồi tiếp
  evaluator.js    Bảng chân trị, chạy từng bước, dừng dòng sai đầu, chấm Par
js/data/     levels.js (màn chơi + mạch mẫu), storage.js (localStorage có phiên bản)
js/sync/     crossDeviceSync.js (nén #sync=, QR thuần JS, JSON)
js/ui/       canvas.js, pointer.js, hud.js, editor.js, history.js
js/main.js   Điều phối các lớp và đăng ký Service Worker
```

Lớp UI chỉ gọi API của engine; engine không bao giờ chạm vào DOM, nên toàn bộ logic kiểm thử được bằng Node.js.

## Kiểm thử

```bash
cd logic-gate-puzzle
node --test --test-concurrency=1 tests/phase1-engine.test.mjs tests/phase2-ui.test.mjs tests/phase3-advanced.test.mjs tests/phase4-mobile-pwa-sync.test.mjs tests/phase5-edge.test.mjs
```

Các bộ test bao gồm: cổng logic và logic 3 trạng thái, Kahn/chu trình, dừng ở dòng sai, Par, Custom IC lồng 3 cấp (bộ cộng 4-bit, 256 tổ hợp), toàn bộ mạch mẫu đạt Tối ưu, giao diện qua DOM giả lập (`tests/dom-harness.mjs`), bộ giải mã QR độc lập, thu phóng 2 ngón, đồng bộ Gộp/Ghi đè, và các ca biên: chân chưa nối, xóa cổng khi đang kéo dây, vòng lặp/đệ quy trong Custom IC, CSS `100dvh`, chuỗi `#sync=`/`#level=` bị hỏng.

## Mô hình tín hiệu

`null` biểu diễn chân hở. Giá trị khống chế được áp dụng như phần cứng thật (`0 AND X = 0`, `1 OR X = 1`), nên chốt SR tự ổn định, còn ngõ ra chưa nối dây luôn là `X` và không bao giờ vô tình khớp với `0` mong đợi.
