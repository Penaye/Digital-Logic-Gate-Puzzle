# PROJECT_CONTEXT.md — Digital Logic Gate Puzzle

## 1. Tổng Quan Dự Án (Project Overview)
- **Tên dự án**: Digital Logic Gate Puzzle
- **Mục tiêu**: Trò chơi giải đố thiết kế mạch điện tử số (Digital Logic Circuit Design Puzzle) chạy trực tiếp trên trình duyệt web, hỗ trợ chơi ngoại tuyến (PWA), tương thích đồng nhất trên cả máy tính để bàn (chuột + phím tắt) và thiết bị di động (cảm ứng đa điểm, màn hình dọc/ngang), triển khai tĩnh trực tiếp trên **GitHub Pages** không cần máy chủ backend.
- **Công nghệ cốt lõi**:
  - **HTML5**: Semantic layout, SVG-based interactive PCB & IEEE/ANSI logic gate rendering.
  - **CSS3**: Custom Properties (`tokens.css`), Responsive `100dvh` + `safe-area-inset` (`layout.css`), hiệu ứng truyền tín hiệu mạch số (`circuit.css`).
  - **Vanilla JavaScript (ES Modules)**: Tách biệt tuyệt đối giữa **Logic Engine** (thuần dữ liệu/thuật toán, không phụ thuộc DOM) và **UI Renderer / Interaction Layer**. Không sử dụng bất kỳ thư viện/framework bên ngoài nào.

---

## 2. Cấu Trúc Thư Mục Chuẩn (Directory Structure)

```text
logic-gate-puzzle/
├── index.html                  # Khung giao diện chính (Desktop Split View + Mobile Bottom Drawers)
├── manifest.json               # Cấu hình Progressive Web App (PWA)
├── sw.js                       # Service Worker (Cache-First cho tài nguyên tĩnh, chơi ngoại tuyến)
├── README.md                   # Tài liệu hướng dẫn sử dụng, kiến trúc và triển khai GitHub Pages
├── PROJECT_CONTEXT.md          # Tài liệu ngữ cảnh kiến trúc kỹ thuật của dự án
├── assets/
│   ├── icon-192.svg            # Biểu tượng ứng dụng PWA (vector sắc nét)
│   └── icon-512.svg            # Biểu tượng ứng dụng PWA kích thước lớn
├── css/
│   ├── tokens.css              # Design tokens: bảng màu PCB tối, font chữ, spacing, shadow, z-index
│   ├── layout.css              # Bố cục đáp ứng Desktop & Mobile (100dvh, safe-area, bottom drawer)
│   └── circuit.css             # Chuẩn ký hiệu cổng IEEE, chân pin, dây Bezier, LED 7 thanh, hoạt ảnh 0/1
├── js/
│   ├── main.js                 # Điểm khởi chạy ứng dụng, điều phối trạng thái và đăng ký Service Worker
│   ├── engine/
│   │   ├── gates.js            # Hàm thuần tính toán logic 3 trạng thái (0, 1, null) cho cổng, Clock, DFF
│   │   ├── graph.js            # Đồ thị mạch (Nodes, Pins, Wires), sắp xếp Topo Kahn & phát hiện chu trình
│   │   ├── subcircuit.js       # Đóng gói Custom IC, kiểm tra chu trình nội bộ và đánh giá lồng nhau
│   │   └── evaluator.js        # Kiểm thử bảng chân trị (tức thì & từng bước), chấm Par, dừng ở dòng sai đầu
│   ├── data/
│   │   ├── levels.js           # 4 giai đoạn (15 màn chơi), bảng chân trị, định mức Par và mạch mẫu
│   │   └── storage.js          # Lưu trữ localStorage có đánh phiên bản (versioned schema) & tự phục hồi
│   ├── sync/
│   │   └── crossDeviceSync.js  # Nén URL Hash (#sync=...), xuất/nhập JSON, tạo mã QR chuẩn ISO/IEC 18004 thuần JS
│   └── ui/
│       ├── canvas.js           # Vẽ bàn mạch SVG, cổng IEEE, dây cong Bezier, LED 7 thanh, Pan & Zoom
│       ├── pointer.js          # Xử lý thống nhất Pointer Events, vùng chạm 44x44px, kéo dây & chạm nối dây, Pinch Zoom
│       ├── hud.js              # Thanh công cụ, ngăn kéo bảng chân trị, hộp thoại chiến thắng, đồng bộ & hướng dẫn
│       ├── editor.js           # Chế độ tự do Sandbox, trình tạo màn chơi từ bảng chân trị & chia sẻ URL (#level=...)
│       └── history.js          # Hệ thống Undo / Redo bất biến theo snapshot trạng thái đồ thị
└── tests/
    ├── phase1-engine.test.mjs  # Kiểm thử tự động Engine, Kahn Topo, Truth Table, Nested Custom IC, Sample Circuits
    └── phase5-edge.test.mjs    # Kiểm thử tự động các ca biên (chân hở, chu trình ẩn trong IC, hỏng chuỗi Sync/QR)
```

---

## 3. Kiến Trúc Phân Lớp & Hợp Đồng Module (Architectural Contracts)

### 3.1. Lớp Logic Engine (`js/engine/*`) — Pure JS, Zero DOM
1. **Mô hình tín hiệu 3 trạng thái (Three-Valued IEEE Logic)**:
   - `0`: Mức logic THẤP (LOW).
   - `1`: Mức logic CAO (HIGH).
   - `null`: Trạng thái chân hở / chưa xác định (Floating / High-Z / Unknown `X`).
   - Sử dụng luật giá trị khống chế chuẩn phần cứng (ví dụ: `0 AND null = 0`, `1 NAND null = null`, `0 NAND null = 1`, `1 OR null = 1`, `1 NOR null = 0`, `XOR(a, null) = null`). Nhờ đó:
     - Mạch hồi tiếp như **SR Latch** tự ổn định xác định từ trạng thái ban đầu khi nhận xung Set/Reset.
     - Chân Output hoặc cổng trên đường truyền bị bỏ quên chưa nối dây sẽ cho ra `null`, không bao giờ vô tình khớp sai với giá trị kỳ vọng `0` hoặc `1`.

2. **Quản lý đồ thị mạch (`graph.js`)**:
   - **Node**: `{ id, type, label, x, y, inputs: Pin[], outputs: Pin[], state: object, customTypeId?: string }`.
   - **Pin**: `{ id, nodeId, direction: 'in' | 'out', index, name, value: 0 | 1 | null }`.
   - **Wire**: `{ id, fromNodeId, fromPinIndex, toNodeId, toPinIndex, value: 0 | 1 | null, isCycleError: boolean }`.
   - **Quy tắc nối dây**:
     - Mỗi chân đầu vào (`direction: 'in'`) chỉ nhận **tối đa 1 dây nối** (nếu nối dây mới vào chân đã có dây hoặc kiểm tra hợp lệ, chặn hoặc thay thế rõ ràng theo thao tác).
     - Mỗi chân đầu ra (`direction: 'out'`) hỗ trợ **fan-out nhiều dây nối**.
     - Không cho phép nối chân cùng chiều (`in -> in`, `out -> out`) hoặc tự nối trực tiếp trên màn tổ hợp.
   - **Thuật toán Kahn (`topologicalSort` & `detectCycles`)**:
     - Chạy mỗi khi thêm/xóa dây hoặc nạp mạch.
     - Trả về `{ hasCycle, order, cycleNodeIds, cycleWireIds }`.
     - Ở màn **mạch tổ hợp (`allowCycles: false`)**: nếu `hasCycle === true` (bao gồm cả vòng lặp nằm sâu bên trong một Custom IC!), đánh dấu `isCycleError = true` cho các dây thuộc chu trình, phát cảnh báo trực quan và khóa nút chạy kiểm thử.
     - Ở màn **mạch tuần tự (`allowCycles: true`)**: cho phép dây hồi tiếp và chuyển sang bộ mô phỏng lặp ổn định theo xung nhịp (Iterative Relaxation + Edge-Triggered State).

3. **Vi mạch tùy chỉnh (`subcircuit.js`)**:
   - Đóng gói một `CircuitGraph` hợp lệ (có ít nhất 1 `INPUT` và 1 `OUTPUT`) thành định nghĩa `CustomICDefinition`:
     `{ id, name, color, inputNames, outputNames, graphData, containsCycle, containsSequential, primitiveGateCount, createdAt }`.
   - Hỗ trợ **đánh giá lồng nhau nhiều cấp (Nested Custom IC)**: mỗi thực thể `CUSTOM_IC` giữ trạng thái nội bộ riêng (`instanceState`) để hai con chip giống nhau đặt trên cùng một bản mạch không bị trộn lẫn trạng thái.
   - Tự động đệ quy tính tổng số cổng nguyên thủy (`primitiveGateCount`) để chấm điểm chuẩn **Par** công bằng, đồng thời phát hiện chu trình ẩn hoặc chống đệ quy vô hạn (self-dependency).

4. **Bộ đánh giá và chấm điểm (`evaluator.js`)**:
   - Hỗ trợ 2 chế độ kiểm thử:
     - **Chạy tức thì (`evaluateCircuit`)**: Chạy toàn bộ `2^N` hàng bảng chân trị (hoặc chuỗi vector thời gian tuần tự).
     - **Chạy từng bước (`createEvaluationStepper`)**: Trả về từng bước lan truyền theo lớp Topo và từng hàng bảng chân trị để giao diện hiển thị dòng điện chạy mượt mà.
   - **Dừng ngay tại hàng sai đầu tiên**: Trả về `{ passed: false, failedRowIndex, failedRow, nodePinStates, wireStates, unconnectedWarnings }` và giữ nguyên trạng thái tín hiệu trên bàn mạch để người chơi dò lỗi trực tiếp.
   - **Hai mốc thành tích**:
     - **Đạt chuẩn (Completed)**: Đúng 100% toàn bộ hàng kiểm thử.
     - **Tối ưu (Optimal / Par)**: Đạt chuẩn VÀ tổng số cổng logic nguyên thủy sử dụng `<= level.par`.

---

### 3.2. Lộ Trình Màn Chơi (`js/data/levels.js`) — 4 Giai Đoạn, 15 Màn Chơi
- **Giai đoạn 1 — Cổng Phổ Quát (Chỉ dùng NAND)**:
  1. `1-1`: Cổng NOT (Par: 1)
  2. `1-2`: Cổng AND (Par: 2)
  3. `1-3`: Cổng OR (Par: 3)
  4. `1-4`: Cổng NOR (Par: 4)
  5. `1-5`: Cổng XOR (Par: 4)
- **Giai đoạn 2 — Mạch Số Học**:
  6. `2-1`: Half Adder — Bộ cộng bán phần (Par: 2)
  7. `2-2`: Full Adder — Bộ cộng toàn phần (Par: 5)
  8. `2-3`: 2-bit Ripple Adder — Bộ cộng 2-bit (Par: 7)
  9. `2-4`: 4-bit Adder — Bộ cộng 4-bit, 256 tổ hợp kiểm thử (Par: 17)
- **Giai đoạn 3 — Định Tuyến & Hiển Thị**:
  10. `3-1`: 2-to-1 Multiplexer — Bộ chọn kênh MUX (Par: 4)
  11. `3-2`: 1-to-2 Demultiplexer — Bộ phân kênh DEMUX (Par: 3)
  12. `3-3`: 2-to-4 Decoder — Bộ giải mã địa chỉ (Par: 6)
  13. `3-4`: LED 7 Thanh (2-bit Decoder hiển thị số 0–3 trực quan trên LED 7 đoạn) (Par: 5)
- **Giai đoạn 4 — Mạch Tuần Tự & Xung Nhịp Clock**:
  14. `4-1`: SR Latch — Chốt nhớ hồi tiếp từ cổng NOR (Par: 2, `allowCycles: true`)
  15. `4-2`: Master-Slave D Flip-Flop — Mạch lật D kích hoạt sườn lên xung Clock (Par: 9, `allowCycles: true`)
  16. `4-3`: 1-Bit Loadable Register — Thanh ghi 1-bit đồng bộ xung Clock dùng DFF (Par: 5, `allowCycles: true`)
- Toàn bộ màn chơi đều kèm gợi ý kỹ thuật và **mạch mẫu chuẩn (`sampleCircuit`)** phục vụ học tập và tự kiểm thử tự động.

---

### 3.3. Lớp Giao Diện, Cảm Ứng Di Động & Đồng Bộ (`js/ui/*`, `js/sync/*`, `css/*`)
1. **Vẽ mạch chuẩn IEEE & Hiển thị trực quan (`canvas.js`, `circuit.css`)**:
   - Sử dụng SVG вектор sắc nét ở mọi mức thu phóng: ký hiệu chuẩn IEEE/ANSI cho AND, NAND, OR, NOR, XOR, XNOR, NOT, khối INPUT/OUTPUT có nút bấm gạt `0/1`, bộ phát xung `CLOCK`, khối `DFF` có ký hiệu tam giác sườn xung `>`, khối `CUSTOM_IC`, và mô-đun **LED 7 Thanh** sáng trực tiếp theo chân `a..g`.
   - Dây nối đường cong **Cubic Bezier** mượt mà với hiệu ứng xung tín hiệu chạy dọc dây khi mức `1`.
2. **Tương tác đa nền tảng (`pointer.js`)**:
   - Hợp nhất Chuột + Cảm ứng qua **Pointer Events** (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) với `touch-action: none`.
   - Vùng nhận cảm ứng mỗi chân pin đạt tối thiểu **44×44px** (hit-area vô hình bao quanh chân kim loại).
   - Hỗ trợ song song **Kéo để nối dây (Drag-to-wire)** và **Chạm để nối dây (Tap-to-wire: chạm chân nguồn -> chạm chân đích)**.
   - Hỗ trợ kéo 1 ngón trên nền trống để di chuyển bàn mạch (Pan), chụm/mở 2 ngón để thu phóng (Pinch-to-Zoom) quanh tâm hai ngón, lăn chuột thu phóng và cụm nút `+ / - / Căn vừa`.
3. **Bố cục thích ứng (`layout.css`, `hud.js`)**:
   - Sử dụng `100dvh` (kèm fallback `100vh`) và `env(safe-area-inset-*)`.
   - Dưới `768px`: tự động chuyển sang giao diện di động chuyên dụng — thanh linh kiện cuộn ngang dưới đáy, bảng chân trị nằm trong ngăn kéo trượt lên (Bottom Sheet Drawer) thu gọn được, cụm nút Undo/Redo/Xóa/Chạy vừa tầm ngón cái.
4. **Đồng bộ không máy chủ & PWA (`storage.js`, `crossDeviceSync.js`, `sw.js`)**:
   - Lưu trữ `localStorage` có `SCHEMA_VERSION = 2` kèm cơ chế kiểm tra tính toàn vẹn.
   - Nén dữ liệu bằng `CompressionStream('deflate-raw')` + Base64URL vào `#sync=...` (có fallback tương thích tuyệt đối).
   - Bộ tạo **Mã QR chuẩn ISO/IEC 18004 thuần JavaScript** (Byte mode, Reed-Solomon GF(256) ECC, tự chọn Version 1–40 & tối ưu Mask) vẽ trực tiếp ra Canvas/SVG không gọi API ngoài.
   - Khi mở link `#sync=...`, hiển thị hộp thoại hỏi người dùng **Gộp tiến độ (Merge)** hay **Ghi đè (Overwrite)**, kèm hỗ trợ xuất/nhập file `.json`.

---

## 4. Quy Trình 5 Phase & Tiêu Chí Nghiệm Thu
- **Phase 1**: Tạo cấu trúc thư mục, `PROJECT_CONTEXT.md`, `js/engine/*`, `js/data/levels.js` và chạy bộ unit test Node.js xác nhận thuật toán Kahn, bảng chân trị, Custom IC lồng nhau và 100% mạch mẫu.
- **Phase 2**: Xây dựng `index.html`, `css/*`, `js/ui/canvas.js`, `js/ui/pointer.js`, `js/ui/hud.js`, `js/ui/history.js`, `js/data/storage.js`, `js/main.js`; chạy mượt Giai đoạn 1 & 2 trên trình duyệt.
- **Phase 3**: Hoàn thiện đóng gói Custom IC tái sử dụng, hiển thị LED 7 thanh, mô phỏng xung nhịp Clock thời gian thực cho Giai đoạn 3 & 4, chế độ Sandbox và tạo/chia sẻ màn chơi tùy chỉnh (`js/ui/editor.js`).
- **Phase 4**: Tối ưu cảm ứng di động (44px hit-box, tap-to-wire, pinch-zoom, mobile bottom drawers `100dvh`), PWA ngoại tuyến (`manifest.json`, `sw.js`) và đồng bộ đa thiết bị (`js/sync/crossDeviceSync.js` với QR thuần JS, URL Hash, JSON).
- **Phase 5**: Kiểm thử triệt để các ca biên (chân pin chưa nối dây, xóa cổng khi đang kéo dây, vòng lặp ẩn trong Custom IC, chiều cao `100dvh`, URL đồng bộ hỏng), sửa sạch lỗi và hoàn thiện `README.md`.
