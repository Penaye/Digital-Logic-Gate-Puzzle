/**
 * @fileoverview Complete campaign definition for Digital Logic Gate Puzzle:
 * 4 Stages, 16 Levels (Combinational Universal Gates, Arithmetic, Routing/7-Seg Display,
 * and Clocked Sequential Circuits), complete with Par targets, hints, truth tables,
 * and verified sample circuits for learning & automated regression tests.
 */

import { NODE_TYPES } from '../engine/gates.js';
import { CircuitGraph } from '../engine/graph.js';

export const STAGES = Object.freeze([
  {
    id: 1,
    code: 'STAGE_1',
    title: 'Giai đoạn 1: Cổng Phổ Quát (NAND)',
    subtitle: 'Từ một cổng NAND duy nhất chế tạo mọi cổng logic cơ bản',
    accent: '#22d3ee',
  },
  {
    id: 2,
    code: 'STAGE_2',
    title: 'Giai đoạn 2: Mạch Số Học',
    subtitle: 'Xây dựng bộ cộng nhị phân từ 1-bit đến kiến trúc ALU 4-bit',
    accent: '#10b981',
  },
  {
    id: 3,
    code: 'STAGE_3',
    title: 'Giai đoạn 3: Định Tuyến & Hiển Thị',
    subtitle: 'Điều hướng luồng dữ liệu MUX/Decoder và giải mã LED 7 thanh',
    accent: '#f59e0b',
  },
  {
    id: 4,
    code: 'STAGE_4',
    title: 'Giai đoạn 4: Mạch Tuần Tự & Clock',
    subtitle: 'Vòng lặp hồi tiếp, chốt nhớ SR Latch và D Flip-Flop theo xung nhịp',
    accent: '#a855f7',
  },
]);

export const LEVELS = [
  // =========================================================================
  // GIAI ĐOẠN 1: CỔNG PHỔ QUÁT (CHỈ DÙNG CỔNG NAND)
  // =========================================================================
  {
    id: '1-1',
    stage: 1,
    order: 1,
    title: 'Cổng Đảo NOT',
    shortTitle: 'NOT Gate',
    objective: 'Chỉ dùng cổng NAND, hãy tạo mạch đảo tín hiệu: ngõ ra Y = NOT(A).',
    hint: 'Nối đồng thời ngõ vào A vào cả hai chân đầu vào của cùng một cổng NAND.',
    inputs: ['A'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND],
    allowCustomIC: false,
    allowCycles: false,
    par: 1,
    suggestedICName: 'MY_NOT',
    truthTable: [
      { inputs: [0], outputs: [1] },
      { inputs: [1], outputs: [0] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 120, y: 220, locked: true, state: { order: 0, value: 0 } },
        { id: 'g1', type: NODE_TYPES.NAND, x: 340, y: 220 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 560, y: 220, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g1', toPinIndex: 0 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g1', toPinIndex: 1 },
        { fromNodeId: 'g1', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '1-2',
    stage: 1,
    order: 2,
    title: 'Cổng AND từ NAND',
    shortTitle: 'AND Gate',
    objective: 'Chỉ dùng cổng NAND, tạo cổng AND: Y = 1 khi cả A và B đều bằng 1.',
    hint: 'NAND chính là NOT(AND(A, B)). Chỉ cần đảo ngược đầu ra của một cổng NAND thêm một lần nữa!',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND],
    allowCustomIC: true,
    allowCycles: false,
    par: 2,
    suggestedICName: 'MY_AND',
    truthTable: [
      { inputs: [0, 0], outputs: [0] },
      { inputs: [0, 1], outputs: [0] },
      { inputs: [1, 0], outputs: [0] },
      { inputs: [1, 1], outputs: [1] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 120, y: 170, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 120, y: 290, locked: true, state: { order: 1, value: 0 } },
        { id: 'g1', type: NODE_TYPES.NAND, x: 300, y: 230 },
        { id: 'g2', type: NODE_TYPES.NAND, x: 470, y: 230 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 650, y: 230, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g1', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'g1', toPinIndex: 1 },
        { fromNodeId: 'g1', fromPinIndex: 0, toNodeId: 'g2', toPinIndex: 0 },
        { fromNodeId: 'g1', fromPinIndex: 0, toNodeId: 'g2', toPinIndex: 1 },
        { fromNodeId: 'g2', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '1-3',
    stage: 1,
    order: 3,
    title: 'Cổng OR (Định luật De Morgan)',
    shortTitle: 'OR Gate',
    objective: 'Chỉ dùng cổng NAND, thiết kế cổng OR: Y = 1 khi A = 1 hoặc B = 1.',
    hint: 'Theo định luật De Morgan: A OR B = NAND(NOT(A), NOT(B)). Hãy đảo từng ngõ vào trước khi đưa vào cổng NAND cuối.',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND],
    allowCustomIC: true,
    allowCycles: false,
    par: 3,
    suggestedICName: 'MY_OR',
    truthTable: [
      { inputs: [0, 0], outputs: [0] },
      { inputs: [0, 1], outputs: [1] },
      { inputs: [1, 0], outputs: [1] },
      { inputs: [1, 1], outputs: [1] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 110, y: 160, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 110, y: 300, locked: true, state: { order: 1, value: 0 } },
        { id: 'na', type: NODE_TYPES.NAND, x: 290, y: 160 },
        { id: 'nb', type: NODE_TYPES.NAND, x: 290, y: 300 },
        { id: 'g_or', type: NODE_TYPES.NAND, x: 480, y: 230 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 660, y: 230, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'na', toPinIndex: 0 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'na', toPinIndex: 1 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'nb', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'nb', toPinIndex: 1 },
        { fromNodeId: 'na', fromPinIndex: 0, toNodeId: 'g_or', toPinIndex: 0 },
        { fromNodeId: 'nb', fromPinIndex: 0, toNodeId: 'g_or', toPinIndex: 1 },
        { fromNodeId: 'g_or', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '1-4',
    stage: 1,
    order: 4,
    title: 'Cổng NOR từ NAND',
    shortTitle: 'NOR Gate',
    objective: 'Chỉ dùng cổng NAND, thiết kế cổng NOR: Y = 1 duy nhất khi cả A = 0 và B = 0.',
    hint: 'NOR là đảo của OR: ghép thêm 1 cổng NAND làm bộ đảo ở đầu ra của mạch OR (3 cổng NAND).',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND],
    allowCustomIC: true,
    allowCycles: false,
    par: 4,
    suggestedICName: 'MY_NOR',
    truthTable: [
      { inputs: [0, 0], outputs: [1] },
      { inputs: [0, 1], outputs: [0] },
      { inputs: [1, 0], outputs: [0] },
      { inputs: [1, 1], outputs: [0] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 100, y: 160, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 100, y: 300, locked: true, state: { order: 1, value: 0 } },
        { id: 'na', type: NODE_TYPES.NAND, x: 260, y: 160 },
        { id: 'nb', type: NODE_TYPES.NAND, x: 260, y: 300 },
        { id: 'gor', type: NODE_TYPES.NAND, x: 430, y: 230 },
        { id: 'ginv', type: NODE_TYPES.NAND, x: 590, y: 230 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 750, y: 230, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'na', toPinIndex: 0 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'na', toPinIndex: 1 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'nb', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'nb', toPinIndex: 1 },
        { fromNodeId: 'na', fromPinIndex: 0, toNodeId: 'gor', toPinIndex: 0 },
        { fromNodeId: 'nb', fromPinIndex: 0, toNodeId: 'gor', toPinIndex: 1 },
        { fromNodeId: 'gor', fromPinIndex: 0, toNodeId: 'ginv', toPinIndex: 0 },
        { fromNodeId: 'gor', fromPinIndex: 0, toNodeId: 'ginv', toPinIndex: 1 },
        { fromNodeId: 'ginv', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '1-5',
    stage: 1,
    order: 5,
    title: 'Cổng XOR (4 Cổng NAND Kinh Điển)',
    shortTitle: 'XOR Gate',
    objective: 'Chỉ dùng cổng NAND, tạo cổng XOR: Y = 1 khi A và B khác nhau (tối ưu chỉ với 4 cổng NAND!).',
    hint: 'Đặt M = NAND(A, B). Khi đó Y = NAND(NAND(A, M), NAND(M, B)) chỉ tốn đúng 4 cổng NAND!',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND],
    allowCustomIC: true,
    allowCycles: false,
    par: 4,
    suggestedICName: 'MY_XOR',
    truthTable: [
      { inputs: [0, 0], outputs: [0] },
      { inputs: [0, 1], outputs: [1] },
      { inputs: [1, 0], outputs: [1] },
      { inputs: [1, 1], outputs: [0] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 100, y: 160, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 100, y: 310, locked: true, state: { order: 1, value: 0 } },
        { id: 'g_mid', type: NODE_TYPES.NAND, x: 270, y: 235 },
        { id: 'g_top', type: NODE_TYPES.NAND, x: 440, y: 155 },
        { id: 'g_bot', type: NODE_TYPES.NAND, x: 440, y: 315 },
        { id: 'g_out', type: NODE_TYPES.NAND, x: 610, y: 235 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 770, y: 235, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g_mid', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'g_mid', toPinIndex: 1 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g_top', toPinIndex: 0 },
        { fromNodeId: 'g_mid', fromPinIndex: 0, toNodeId: 'g_top', toPinIndex: 1 },
        { fromNodeId: 'g_mid', fromPinIndex: 0, toNodeId: 'g_bot', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'g_bot', toPinIndex: 1 },
        { fromNodeId: 'g_top', fromPinIndex: 0, toNodeId: 'g_out', toPinIndex: 0 },
        { fromNodeId: 'g_bot', fromPinIndex: 0, toNodeId: 'g_out', toPinIndex: 1 },
        { fromNodeId: 'g_out', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },

  // =========================================================================
  // GIAI ĐOẠN 2: MẠCH SỐ HỌC (ARITHMETIC CIRCUITS)
  // =========================================================================
  {
    id: '2-1',
    stage: 2,
    order: 6,
    title: 'Half Adder (Bộ Cộng Bán Phần)',
    shortTitle: 'Half Adder',
    objective: 'Cộng hai bit A và B để tạo tổng SUM và bit nhớ CARRY. Hãy lưu thành Custom IC sau khi qua màn!',
    hint: 'SUM = A XOR B, còn CARRY = A AND B.',
    inputs: ['A', 'B'],
    outputs: ['SUM', 'CARRY'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 2,
    suggestedICName: 'HALF_ADD',
    truthTable: [
      { inputs: [0, 0], outputs: [0, 0] },
      { inputs: [0, 1], outputs: [1, 0] },
      { inputs: [1, 0], outputs: [1, 0] },
      { inputs: [1, 1], outputs: [0, 1] },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 120, y: 170, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 120, y: 300, locked: true, state: { order: 1, value: 0 } },
        { id: 'g_xor', type: NODE_TYPES.XOR, x: 360, y: 170 },
        { id: 'g_and', type: NODE_TYPES.AND, x: 360, y: 300 },
        { id: 'out_S', type: NODE_TYPES.OUTPUT, label: 'SUM', x: 600, y: 170, locked: true, state: { order: 0 } },
        { id: 'out_C', type: NODE_TYPES.OUTPUT, label: 'CARRY', x: 600, y: 300, locked: true, state: { order: 1 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g_xor', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'g_xor', toPinIndex: 1 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'g_and', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'g_and', toPinIndex: 1 },
        { fromNodeId: 'g_xor', fromPinIndex: 0, toNodeId: 'out_S', toPinIndex: 0 },
        { fromNodeId: 'g_and', fromPinIndex: 0, toNodeId: 'out_C', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '2-2',
    stage: 2,
    order: 7,
    title: 'Full Adder (Bộ Cộng Toàn Phần)',
    shortTitle: 'Full Adder',
    objective: 'Cộng 3 bit (A, B và bit nhớ vào Cin) tạo ra SUM và bit nhớ ra Cout. Đóng gói chip FULL_ADD để dùng cho bộ cộng nhiều bit!',
    hint: 'Ghép 2 bộ Half Adder liên tiếp và dùng 1 cổng OR nối hai đầu ra CARRY của chúng (tổng cộng 5 cổng).',
    inputs: ['A', 'B', 'Cin'],
    outputs: ['SUM', 'Cout'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 5,
    suggestedICName: 'FULL_ADD',
    expectedFn: ([a, b, cin]) => {
      const total = a + b + cin;
      return [total & 1, total >= 2 ? 1 : 0];
    },
    sampleCircuit: {
      nodes: [
        { id: 'in_A', type: NODE_TYPES.INPUT, label: 'A', x: 100, y: 130, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B', type: NODE_TYPES.INPUT, label: 'B', x: 100, y: 230, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_Cin', type: NODE_TYPES.INPUT, label: 'Cin', x: 100, y: 340, locked: true, state: { order: 2, value: 0 } },
        { id: 'xor1', type: NODE_TYPES.XOR, x: 290, y: 150 },
        { id: 'and1', type: NODE_TYPES.AND, x: 290, y: 270 },
        { id: 'xor2', type: NODE_TYPES.XOR, x: 480, y: 170 },
        { id: 'and2', type: NODE_TYPES.AND, x: 480, y: 310 },
        { id: 'or1', type: NODE_TYPES.OR, x: 650, y: 290 },
        { id: 'out_S', type: NODE_TYPES.OUTPUT, label: 'SUM', x: 800, y: 170, locked: true, state: { order: 0 } },
        { id: 'out_C', type: NODE_TYPES.OUTPUT, label: 'Cout', x: 800, y: 290, locked: true, state: { order: 1 } },
      ],
      wires: [
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'xor1', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'xor1', toPinIndex: 1 },
        { fromNodeId: 'in_A', fromPinIndex: 0, toNodeId: 'and1', toPinIndex: 0 },
        { fromNodeId: 'in_B', fromPinIndex: 0, toNodeId: 'and1', toPinIndex: 1 },
        { fromNodeId: 'xor1', fromPinIndex: 0, toNodeId: 'xor2', toPinIndex: 0 },
        { fromNodeId: 'in_Cin', fromPinIndex: 0, toNodeId: 'xor2', toPinIndex: 1 },
        { fromNodeId: 'xor1', fromPinIndex: 0, toNodeId: 'and2', toPinIndex: 0 },
        { fromNodeId: 'in_Cin', fromPinIndex: 0, toNodeId: 'and2', toPinIndex: 1 },
        { fromNodeId: 'and1', fromPinIndex: 0, toNodeId: 'or1', toPinIndex: 0 },
        { fromNodeId: 'and2', fromPinIndex: 0, toNodeId: 'or1', toPinIndex: 1 },
        { fromNodeId: 'xor2', fromPinIndex: 0, toNodeId: 'out_S', toPinIndex: 0 },
        { fromNodeId: 'or1', fromPinIndex: 0, toNodeId: 'out_C', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '2-3',
    stage: 2,
    order: 8,
    title: '2-bit Adder (Bộ Cộng Nhị Phân 2-bit)',
    shortTitle: '2-bit Adder',
    objective: 'Cộng số nhị phân 2-bit A[1:0] với B[1:0] tạo tổng S[1:0] và nhớ tràn Cout.',
    hint: 'Dùng 1 Half Adder cho cặp bit thấp (A0, B0) rồi truyền CARRY sang Cin của 1 Full Adder cho cặp bit cao (A1, B1)!',
    inputs: ['A1', 'A0', 'B1', 'B0'],
    outputs: ['S1', 'S0', 'Cout'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 7,
    suggestedICName: 'ADD2',
    expectedFn: ([a1, a0, b1, b0]) => {
      const valA = (a1 << 1) | a0;
      const valB = (b1 << 1) | b0;
      const sum = valA + valB;
      return [(sum >> 1) & 1, sum & 1, (sum >> 2) & 1];
    },
    sampleCircuit: {
      nodes: [
        { id: 'in_A1', type: NODE_TYPES.INPUT, label: 'A1', x: 90, y: 110, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_A0', type: NODE_TYPES.INPUT, label: 'A0', x: 90, y: 200, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_B1', type: NODE_TYPES.INPUT, label: 'B1', x: 90, y: 290, locked: true, state: { order: 2, value: 0 } },
        { id: 'in_B0', type: NODE_TYPES.INPUT, label: 'B0', x: 90, y: 380, locked: true, state: { order: 3, value: 0 } },
        // Bit 0 Half Adder
        { id: 'ha_xor', type: NODE_TYPES.XOR, x: 280, y: 250 },
        { id: 'ha_and', type: NODE_TYPES.AND, x: 280, y: 350 },
        // Bit 1 Full Adder
        { id: 'fa_xor1', type: NODE_TYPES.XOR, x: 280, y: 130 },
        { id: 'fa_and1', type: NODE_TYPES.AND, x: 450, y: 210 },
        { id: 'fa_xor2', type: NODE_TYPES.XOR, x: 490, y: 120 },
        { id: 'fa_and2', type: NODE_TYPES.AND, x: 490, y: 310 },
        { id: 'fa_or', type: NODE_TYPES.OR, x: 660, y: 270 },
        // Outputs
        { id: 'out_S1', type: NODE_TYPES.OUTPUT, label: 'S1', x: 820, y: 120, locked: true, state: { order: 0 } },
        { id: 'out_S0', type: NODE_TYPES.OUTPUT, label: 'S0', x: 820, y: 210, locked: true, state: { order: 1 } },
        { id: 'out_Cout', type: NODE_TYPES.OUTPUT, label: 'Cout', x: 820, y: 300, locked: true, state: { order: 2 } },
      ],
      wires: [
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'ha_xor', toPinIndex: 0 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'ha_xor', toPinIndex: 1 },
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'ha_and', toPinIndex: 0 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'ha_and', toPinIndex: 1 },
        { fromNodeId: 'ha_xor', fromPinIndex: 0, toNodeId: 'out_S0', toPinIndex: 0 },

        { fromNodeId: 'in_A1', fromPinIndex: 0, toNodeId: 'fa_xor1', toPinIndex: 0 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'fa_xor1', toPinIndex: 1 },
        { fromNodeId: 'in_A1', fromPinIndex: 0, toNodeId: 'fa_and1', toPinIndex: 0 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'fa_and1', toPinIndex: 1 },
        { fromNodeId: 'fa_xor1', fromPinIndex: 0, toNodeId: 'fa_xor2', toPinIndex: 0 },
        { fromNodeId: 'ha_and', fromPinIndex: 0, toNodeId: 'fa_xor2', toPinIndex: 1 },
        { fromNodeId: 'fa_xor1', fromPinIndex: 0, toNodeId: 'fa_and2', toPinIndex: 0 },
        { fromNodeId: 'ha_and', fromPinIndex: 0, toNodeId: 'fa_and2', toPinIndex: 1 },
        { fromNodeId: 'fa_and1', fromPinIndex: 0, toNodeId: 'fa_or', toPinIndex: 0 },
        { fromNodeId: 'fa_and2', fromPinIndex: 0, toNodeId: 'fa_or', toPinIndex: 1 },
        { fromNodeId: 'fa_xor2', fromPinIndex: 0, toNodeId: 'out_S1', toPinIndex: 0 },
        { fromNodeId: 'fa_or', fromPinIndex: 0, toNodeId: 'out_Cout', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '2-4',
    stage: 2,
    order: 9,
    title: '4-bit Adder (Bộ Cộng Ripple Carry 4-bit)',
    shortTitle: '4-bit Adder',
    objective: 'Cộng hai số nhị phân 4-bit A[3:0] + B[3:0] tạo tổng S[3:0] và nhớ tràn Cout (kiểm thử toàn bộ 256 tổ hợp!).',
    hint: 'Hãy tận dụng các Custom IC HALF_ADD và FULL_ADD bạn đã đóng gói ở màn trước để lắp mạch siêu gọn trong 4 khối!',
    inputs: ['A3', 'A2', 'A1', 'A0', 'B3', 'B2', 'B1', 'B0'],
    outputs: ['S3', 'S2', 'S1', 'S0', 'Cout'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 17,
    suggestedICName: 'ADD4',
    expectedFn: ([a3, a2, a1, a0, b3, b2, b1, b0]) => {
      const a = (a3 << 3) | (a2 << 2) | (a1 << 1) | a0;
      const b = (b3 << 3) | (b2 << 2) | (b1 << 1) | b0;
      const sum = a + b;
      return [
        (sum >> 3) & 1,
        (sum >> 2) & 1,
        (sum >> 1) & 1,
        sum & 1,
        (sum >> 4) & 1,
      ];
    },
    sampleCircuit: (() => {
      const nodes = [
        { id: 'in_A3', type: NODE_TYPES.INPUT, label: 'A3', x: 80, y: 70, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_A2', type: NODE_TYPES.INPUT, label: 'A2', x: 80, y: 135, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_A1', type: NODE_TYPES.INPUT, label: 'A1', x: 80, y: 200, locked: true, state: { order: 2, value: 0 } },
        { id: 'in_A0', type: NODE_TYPES.INPUT, label: 'A0', x: 80, y: 265, locked: true, state: { order: 3, value: 0 } },
        { id: 'in_B3', type: NODE_TYPES.INPUT, label: 'B3', x: 80, y: 345, locked: true, state: { order: 4, value: 0 } },
        { id: 'in_B2', type: NODE_TYPES.INPUT, label: 'B2', x: 80, y: 410, locked: true, state: { order: 5, value: 0 } },
        { id: 'in_B1', type: NODE_TYPES.INPUT, label: 'B1', x: 80, y: 475, locked: true, state: { order: 6, value: 0 } },
        { id: 'in_B0', type: NODE_TYPES.INPUT, label: 'B0', x: 80, y: 540, locked: true, state: { order: 7, value: 0 } },
        // Bit 0 Half Adder
        { id: 'b0_xor', type: NODE_TYPES.XOR, x: 260, y: 480 },
        { id: 'b0_and', type: NODE_TYPES.AND, x: 260, y: 555 },
      ];
      const wires = [
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'b0_xor', toPinIndex: 0 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'b0_xor', toPinIndex: 1 },
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'b0_and', toPinIndex: 0 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'b0_and', toPinIndex: 1 },
        { fromNodeId: 'b0_xor', fromPinIndex: 0, toNodeId: 'out_S0', toPinIndex: 0 },
      ];

      const carrySources = [
        { nodeId: 'b0_and', pin: 0 },
        { nodeId: 'b1_or', pin: 0 },
        { nodeId: 'b2_or', pin: 0 },
      ];

      for (let bit = 1; bit <= 3; bit++) {
        const baseX = 250 + (bit - 1) * 210;
        const baseY = 390 - (bit - 1) * 140;
        nodes.push(
          { id: `b${bit}_xor1`, type: NODE_TYPES.XOR, x: baseX, y: baseY - 40 },
          { id: `b${bit}_and1`, type: NODE_TYPES.AND, x: baseX, y: baseY + 35 },
          { id: `b${bit}_xor2`, type: NODE_TYPES.XOR, x: baseX + 125, y: baseY - 50 },
          { id: `b${bit}_and2`, type: NODE_TYPES.AND, x: baseX + 125, y: baseY + 25 },
          { id: `b${bit}_or`, type: NODE_TYPES.OR, x: baseX + 215, y: baseY + 30 }
        );
        const cin = carrySources[bit - 1];
        wires.push(
          { fromNodeId: `in_A${bit}`, fromPinIndex: 0, toNodeId: `b${bit}_xor1`, toPinIndex: 0 },
          { fromNodeId: `in_B${bit}`, fromPinIndex: 0, toNodeId: `b${bit}_xor1`, toPinIndex: 1 },
          { fromNodeId: `in_A${bit}`, fromPinIndex: 0, toNodeId: `b${bit}_and1`, toPinIndex: 0 },
          { fromNodeId: `in_B${bit}`, fromPinIndex: 0, toNodeId: `b${bit}_and1`, toPinIndex: 1 },
          { fromNodeId: `b${bit}_xor1`, fromPinIndex: 0, toNodeId: `b${bit}_xor2`, toPinIndex: 0 },
          { fromNodeId: cin.nodeId, fromPinIndex: cin.pin, toNodeId: `b${bit}_xor2`, toPinIndex: 1 },
          { fromNodeId: `b${bit}_xor1`, fromPinIndex: 0, toNodeId: `b${bit}_and2`, toPinIndex: 0 },
          { fromNodeId: cin.nodeId, fromPinIndex: cin.pin, toNodeId: `b${bit}_and2`, toPinIndex: 1 },
          { fromNodeId: `b${bit}_and1`, fromPinIndex: 0, toNodeId: `b${bit}_or`, toPinIndex: 0 },
          { fromNodeId: `b${bit}_and2`, fromPinIndex: 0, toNodeId: `b${bit}_or`, toPinIndex: 1 },
          { fromNodeId: `b${bit}_xor2`, fromPinIndex: 0, toNodeId: `out_S${bit}`, toPinIndex: 0 }
        );
      }

      nodes.push(
        { id: 'out_S3', type: NODE_TYPES.OUTPUT, label: 'S3', x: 960, y: 110, locked: true, state: { order: 0 } },
        { id: 'out_S2', type: NODE_TYPES.OUTPUT, label: 'S2', x: 960, y: 200, locked: true, state: { order: 1 } },
        { id: 'out_S1', type: NODE_TYPES.OUTPUT, label: 'S1', x: 960, y: 290, locked: true, state: { order: 2 } },
        { id: 'out_S0', type: NODE_TYPES.OUTPUT, label: 'S0', x: 960, y: 380, locked: true, state: { order: 3 } },
        { id: 'out_Cout', type: NODE_TYPES.OUTPUT, label: 'Cout', x: 960, y: 470, locked: true, state: { order: 4 } }
      );
      wires.push({ fromNodeId: 'b3_or', fromPinIndex: 0, toNodeId: 'out_Cout', toPinIndex: 0 });

      return { nodes, wires };
    })(),
  },

  // =========================================================================
  // GIAI ĐOẠN 3: ĐỊNH TUYẾN & HIỂN THỊ (ROUTING & DISPLAY)
  // =========================================================================
  {
    id: '3-1',
    stage: 3,
    order: 10,
    title: '2-to-1 MUX (Bộ Chọn Kênh Dữ Liệu)',
    shortTitle: '2-to-1 MUX',
    objective: 'Khi chân chọn SEL = 0 thì đưa D0 ra Y; khi SEL = 1 thì đưa D1 ra Y.',
    hint: 'Y = (D0 AND NOT(SEL)) OR (D1 AND SEL). Hãy lưu thành chip MUX2 để dùng cho Thanh ghi ở Giai đoạn 4!',
    inputs: ['D0', 'D1', 'SEL'],
    outputs: ['Y'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR, NODE_TYPES.NOR, NODE_TYPES.XNOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 4,
    suggestedICName: 'MUX2',
    expectedFn: ([d0, d1, sel]) => [sel === 0 ? d0 : d1],
    sampleCircuit: {
      nodes: [
        { id: 'in_D0', type: NODE_TYPES.INPUT, label: 'D0', x: 110, y: 140, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_D1', type: NODE_TYPES.INPUT, label: 'D1', x: 110, y: 240, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_SEL', type: NODE_TYPES.INPUT, label: 'SEL', x: 110, y: 340, locked: true, state: { order: 2, value: 0 } },
        { id: 'g_not', type: NODE_TYPES.NOT, x: 280, y: 320 },
        { id: 'g_and0', type: NODE_TYPES.AND, x: 450, y: 170 },
        { id: 'g_and1', type: NODE_TYPES.AND, x: 450, y: 290 },
        { id: 'g_or', type: NODE_TYPES.OR, x: 630, y: 230 },
        { id: 'out_Y', type: NODE_TYPES.OUTPUT, label: 'Y', x: 790, y: 230, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_SEL', fromPinIndex: 0, toNodeId: 'g_not', toPinIndex: 0 },
        { fromNodeId: 'in_D0', fromPinIndex: 0, toNodeId: 'g_and0', toPinIndex: 0 },
        { fromNodeId: 'g_not', fromPinIndex: 0, toNodeId: 'g_and0', toPinIndex: 1 },
        { fromNodeId: 'in_D1', fromPinIndex: 0, toNodeId: 'g_and1', toPinIndex: 0 },
        { fromNodeId: 'in_SEL', fromPinIndex: 0, toNodeId: 'g_and1', toPinIndex: 1 },
        { fromNodeId: 'g_and0', fromPinIndex: 0, toNodeId: 'g_or', toPinIndex: 0 },
        { fromNodeId: 'g_and1', fromPinIndex: 0, toNodeId: 'g_or', toPinIndex: 1 },
        { fromNodeId: 'g_or', fromPinIndex: 0, toNodeId: 'out_Y', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '3-2',
    stage: 3,
    order: 11,
    title: '1-to-2 DEMUX (Bộ Phân Kênh)',
    shortTitle: '1-to-2 DEMUX',
    objective: 'Định tuyến luồng dữ liệu IN sang đường Y0 nếu SEL = 0, hoặc sang đường Y1 nếu SEL = 1.',
    hint: 'Y0 = IN AND NOT(SEL), còn Y1 = IN AND SEL (chỉ tốn 3 cổng!).',
    inputs: ['IN', 'SEL'],
    outputs: ['Y0', 'Y1'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR, NODE_TYPES.NOR, NODE_TYPES.XNOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 3,
    suggestedICName: 'DEMUX2',
    expectedFn: ([inp, sel]) => (sel === 0 ? [inp, 0] : [0, inp]),
    sampleCircuit: {
      nodes: [
        { id: 'in_IN', type: NODE_TYPES.INPUT, label: 'IN', x: 110, y: 170, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_SEL', type: NODE_TYPES.INPUT, label: 'SEL', x: 110, y: 300, locked: true, state: { order: 1, value: 0 } },
        { id: 'g_not', type: NODE_TYPES.NOT, x: 290, y: 260 },
        { id: 'g_and0', type: NODE_TYPES.AND, x: 470, y: 180 },
        { id: 'g_and1', type: NODE_TYPES.AND, x: 470, y: 310 },
        { id: 'out_Y0', type: NODE_TYPES.OUTPUT, label: 'Y0', x: 660, y: 180, locked: true, state: { order: 0 } },
        { id: 'out_Y1', type: NODE_TYPES.OUTPUT, label: 'Y1', x: 660, y: 310, locked: true, state: { order: 1 } },
      ],
      wires: [
        { fromNodeId: 'in_SEL', fromPinIndex: 0, toNodeId: 'g_not', toPinIndex: 0 },
        { fromNodeId: 'in_IN', fromPinIndex: 0, toNodeId: 'g_and0', toPinIndex: 0 },
        { fromNodeId: 'g_not', fromPinIndex: 0, toNodeId: 'g_and0', toPinIndex: 1 },
        { fromNodeId: 'in_IN', fromPinIndex: 0, toNodeId: 'g_and1', toPinIndex: 0 },
        { fromNodeId: 'in_SEL', fromPinIndex: 0, toNodeId: 'g_and1', toPinIndex: 1 },
        { fromNodeId: 'g_and0', fromPinIndex: 0, toNodeId: 'out_Y0', toPinIndex: 0 },
        { fromNodeId: 'g_and1', fromPinIndex: 0, toNodeId: 'out_Y1', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '3-3',
    stage: 3,
    order: 12,
    title: '2-to-4 Decoder (Bộ Giải Mã Địa Chỉ)',
    shortTitle: '2-to-4 Decoder',
    objective: 'Từ mã nhị phân 2-bit (A1, A0), kích hoạt chính xác 1 trong 4 đường đầu ra Y0, Y1, Y2, Y3 lên mức 1.',
    hint: 'Tạo NOT(A1) và NOT(A0), sau đó dùng 4 cổng AND cho 4 tổ hợp 00, 01, 10, 11.',
    inputs: ['A1', 'A0'],
    outputs: ['Y0', 'Y1', 'Y2', 'Y3'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR, NODE_TYPES.NOR, NODE_TYPES.XNOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 6,
    suggestedICName: 'DEC2_4',
    expectedFn: ([a1, a0]) => {
      const idx = (a1 << 1) | a0;
      return [idx === 0 ? 1 : 0, idx === 1 ? 1 : 0, idx === 2 ? 1 : 0, idx === 3 ? 1 : 0];
    },
    sampleCircuit: {
      nodes: [
        { id: 'in_A1', type: NODE_TYPES.INPUT, label: 'A1', x: 100, y: 170, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_A0', type: NODE_TYPES.INPUT, label: 'A0', x: 100, y: 330, locked: true, state: { order: 1, value: 0 } },
        { id: 'not1', type: NODE_TYPES.NOT, x: 270, y: 130 },
        { id: 'not0', type: NODE_TYPES.NOT, x: 270, y: 290 },
        { id: 'and0', type: NODE_TYPES.AND, x: 480, y: 110 },
        { id: 'and1', type: NODE_TYPES.AND, x: 480, y: 205 },
        { id: 'and2', type: NODE_TYPES.AND, x: 480, y: 300 },
        { id: 'and3', type: NODE_TYPES.AND, x: 480, y: 395 },
        { id: 'out_Y0', type: NODE_TYPES.OUTPUT, label: 'Y0', x: 680, y: 110, locked: true, state: { order: 0 } },
        { id: 'out_Y1', type: NODE_TYPES.OUTPUT, label: 'Y1', x: 680, y: 205, locked: true, state: { order: 1 } },
        { id: 'out_Y2', type: NODE_TYPES.OUTPUT, label: 'Y2', x: 680, y: 300, locked: true, state: { order: 2 } },
        { id: 'out_Y3', type: NODE_TYPES.OUTPUT, label: 'Y3', x: 680, y: 395, locked: true, state: { order: 3 } },
      ],
      wires: [
        { fromNodeId: 'in_A1', fromPinIndex: 0, toNodeId: 'not1', toPinIndex: 0 },
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'not0', toPinIndex: 0 },
        { fromNodeId: 'not1', fromPinIndex: 0, toNodeId: 'and0', toPinIndex: 0 },
        { fromNodeId: 'not0', fromPinIndex: 0, toNodeId: 'and0', toPinIndex: 1 },
        { fromNodeId: 'not1', fromPinIndex: 0, toNodeId: 'and1', toPinIndex: 0 },
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'and1', toPinIndex: 1 },
        { fromNodeId: 'in_A1', fromPinIndex: 0, toNodeId: 'and2', toPinIndex: 0 },
        { fromNodeId: 'not0', fromPinIndex: 0, toNodeId: 'and2', toPinIndex: 1 },
        { fromNodeId: 'in_A1', fromPinIndex: 0, toNodeId: 'and3', toPinIndex: 0 },
        { fromNodeId: 'in_A0', fromPinIndex: 0, toNodeId: 'and3', toPinIndex: 1 },
        { fromNodeId: 'and0', fromPinIndex: 0, toNodeId: 'out_Y0', toPinIndex: 0 },
        { fromNodeId: 'and1', fromPinIndex: 0, toNodeId: 'out_Y1', toPinIndex: 0 },
        { fromNodeId: 'and2', fromPinIndex: 0, toNodeId: 'out_Y2', toPinIndex: 0 },
        { fromNodeId: 'and3', fromPinIndex: 0, toNodeId: 'out_Y3', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '3-4',
    stage: 3,
    order: 13,
    title: 'Điều Khiển LED 7 Thanh (Hiển Thị Số 0–3)',
    shortTitle: 'LED 7 Thanh',
    objective: 'Giải mã số nhị phân 2-bit (B1, B0) thành 7 đoạn sáng a, b, c, d, e, f, g để đèn LED 7 thanh hiển thị trực quan chữ số 0, 1, 2, 3.',
    hint: 'Quan sát bảng chân trị: e = NOT(B0), g = B1, a = d = B1 OR NOT(B0), b = B0 OR NOT(B0) = 1, c = NAND(B1, NOT(B0)), f = NOR(B1, B0)!',
    inputs: ['B1', 'B0'],
    outputs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    hasSevenSegmentPreview: true,
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.XOR, NODE_TYPES.NOR, NODE_TYPES.XNOR],
    allowCustomIC: true,
    allowCycles: false,
    par: 5,
    suggestedICName: 'SEG_0_3',
    truthTable: [
      { inputs: [0, 0], outputs: [1, 1, 1, 1, 1, 1, 0], note: 'Hiển thị số 0' },
      { inputs: [0, 1], outputs: [0, 1, 1, 0, 0, 0, 0], note: 'Hiển thị số 1' },
      { inputs: [1, 0], outputs: [1, 1, 0, 1, 1, 0, 1], note: 'Hiển thị số 2' },
      { inputs: [1, 1], outputs: [1, 1, 1, 1, 0, 0, 1], note: 'Hiển thị số 3' },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_B1', type: NODE_TYPES.INPUT, label: 'B1', x: 100, y: 190, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_B0', type: NODE_TYPES.INPUT, label: 'B0', x: 100, y: 340, locked: true, state: { order: 1, value: 0 } },
        { id: 'nb0', type: NODE_TYPES.NOT, x: 270, y: 340 },
        { id: 'g_ad', type: NODE_TYPES.OR, x: 460, y: 120 },
        { id: 'g_b', type: NODE_TYPES.OR, x: 460, y: 210 },
        { id: 'g_c', type: NODE_TYPES.NAND, x: 460, y: 300 },
        { id: 'g_f', type: NODE_TYPES.NOR, x: 460, y: 410 },
        { id: 'out_a', type: NODE_TYPES.OUTPUT, label: 'a', x: 700, y: 80, locked: true, state: { order: 0 } },
        { id: 'out_b', type: NODE_TYPES.OUTPUT, label: 'b', x: 700, y: 145, locked: true, state: { order: 1 } },
        { id: 'out_c', type: NODE_TYPES.OUTPUT, label: 'c', x: 700, y: 210, locked: true, state: { order: 2 } },
        { id: 'out_d', type: NODE_TYPES.OUTPUT, label: 'd', x: 700, y: 275, locked: true, state: { order: 3 } },
        { id: 'out_e', type: NODE_TYPES.OUTPUT, label: 'e', x: 700, y: 340, locked: true, state: { order: 4 } },
        { id: 'out_f', type: NODE_TYPES.OUTPUT, label: 'f', x: 700, y: 405, locked: true, state: { order: 5 } },
        { id: 'out_g', type: NODE_TYPES.OUTPUT, label: 'g', x: 700, y: 470, locked: true, state: { order: 6 } },
      ],
      wires: [
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'nb0', toPinIndex: 0 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'g_ad', toPinIndex: 0 },
        { fromNodeId: 'nb0', fromPinIndex: 0, toNodeId: 'g_ad', toPinIndex: 1 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'g_b', toPinIndex: 0 },
        { fromNodeId: 'nb0', fromPinIndex: 0, toNodeId: 'g_b', toPinIndex: 1 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'g_c', toPinIndex: 0 },
        { fromNodeId: 'nb0', fromPinIndex: 0, toNodeId: 'g_c', toPinIndex: 1 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'g_f', toPinIndex: 0 },
        { fromNodeId: 'in_B0', fromPinIndex: 0, toNodeId: 'g_f', toPinIndex: 1 },

        { fromNodeId: 'g_ad', fromPinIndex: 0, toNodeId: 'out_a', toPinIndex: 0 },
        { fromNodeId: 'g_b', fromPinIndex: 0, toNodeId: 'out_b', toPinIndex: 0 },
        { fromNodeId: 'g_c', fromPinIndex: 0, toNodeId: 'out_c', toPinIndex: 0 },
        { fromNodeId: 'g_ad', fromPinIndex: 0, toNodeId: 'out_d', toPinIndex: 0 },
        { fromNodeId: 'nb0', fromPinIndex: 0, toNodeId: 'out_e', toPinIndex: 0 },
        { fromNodeId: 'g_f', fromPinIndex: 0, toNodeId: 'out_f', toPinIndex: 0 },
        { fromNodeId: 'in_B1', fromPinIndex: 0, toNodeId: 'out_g', toPinIndex: 0 },
      ],
    },
  },

  // =========================================================================
  // GIAI ĐOẠN 4: MẠCH TUẦN TỰ CÓ XUNG NHỊP CLOCK (SEQUENTIAL CIRCUITS)
  // =========================================================================
  {
    id: '4-1',
    stage: 4,
    order: 14,
    title: 'SR Latch (Chốt Nhớ Hồi Tiếp)',
    shortTitle: 'SR Latch',
    objective: 'Xây dựng ô nhớ 1-bit đầu tiên bằng dây nối hồi tiếp chéo: R=1 xóa Q về 0, S=1 đặt Q lên 1, và S=R=0 giữ nguyên giá trị nhớ trước đó!',
    hint: 'Dùng 2 cổng NOR nối hồi tiếp chéo nhau: Q = NOR(R, Q̄) và Q̄ = NOR(S, Q). Màn mạch tuần tự cho phép nối vòng lặp hồi tiếp!',
    inputs: ['S', 'R'],
    outputs: ['Q', 'Q̄'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.NOR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: true,
    isSequential: true,
    par: 2,
    suggestedICName: 'SR_LATCH',
    truthTable: [
      { inputs: [0, 1], outputs: [0, 1], note: 'Reset (Xóa Q = 0)' },
      { inputs: [0, 0], outputs: [0, 1], note: 'Hold (Nhớ mức 0)' },
      { inputs: [1, 0], outputs: [1, 0], note: 'Set (Ghi Q = 1)' },
      { inputs: [0, 0], outputs: [1, 0], note: 'Hold (Nhớ mức 1)' },
      { inputs: [0, 1], outputs: [0, 1], note: 'Reset lại về 0' },
      { inputs: [0, 0], outputs: [0, 1], note: 'Hold (Nhớ mức 0)' },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_R', type: NODE_TYPES.INPUT, label: 'R', x: 120, y: 160, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_S', type: NODE_TYPES.INPUT, label: 'S', x: 120, y: 320, locked: true, state: { order: 0, value: 0 } },
        { id: 'nor_top', type: NODE_TYPES.NOR, x: 380, y: 170 },
        { id: 'nor_bot', type: NODE_TYPES.NOR, x: 380, y: 310 },
        { id: 'out_Q', type: NODE_TYPES.OUTPUT, label: 'Q', x: 640, y: 170, locked: true, state: { order: 0 } },
        { id: 'out_Qb', type: NODE_TYPES.OUTPUT, label: 'Q̄', x: 640, y: 310, locked: true, state: { order: 1 } },
      ],
      wires: [
        { fromNodeId: 'in_R', fromPinIndex: 0, toNodeId: 'nor_top', toPinIndex: 0 },
        { fromNodeId: 'nor_bot', fromPinIndex: 0, toNodeId: 'nor_top', toPinIndex: 1 },
        { fromNodeId: 'nor_top', fromPinIndex: 0, toNodeId: 'nor_bot', toPinIndex: 0 },
        { fromNodeId: 'in_S', fromPinIndex: 0, toNodeId: 'nor_bot', toPinIndex: 1 },
        { fromNodeId: 'nor_top', fromPinIndex: 0, toNodeId: 'out_Q', toPinIndex: 0 },
        { fromNodeId: 'nor_bot', fromPinIndex: 0, toNodeId: 'out_Qb', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '4-2',
    stage: 4,
    order: 15,
    title: 'D Flip-Flop (Mạch Lật D Sườn Lên Clock)',
    shortTitle: 'D Flip-Flop',
    objective: 'Thiết kế mạch D Flip-Flop Master-Slave từ các cổng logic: ngõ ra Q chỉ cập nhật theo D đúng vào thời điểm sườn lên (0 → 1) của xung CLK, và đứng yên khi CLK = 1 hoặc CLK = 0!',
    hint: 'Ghép nối tiếp tầng Master D-Latch (mở khi NOT(CLK) = 1) với tầng Slave SR-Latch (mở khi CLK = 1). Nhấn "Lắp mạch mẫu" nếu bạn muốn quan sát cấu trúc chuẩn Master-Slave!',
    inputs: ['D', 'CLK'],
    clockInputs: ['CLK'],
    outputs: ['Q'],
    allowedGates: [NODE_TYPES.NAND, NODE_TYPES.NOT, NODE_TYPES.AND, NODE_TYPES.OR, NODE_TYPES.NOR, NODE_TYPES.XOR],
    allowCustomIC: true,
    allowCycles: true,
    isSequential: true,
    par: 10,
    suggestedICName: 'MS_DFF',
    truthTable: [
      { inputs: [0, 0], outputs: ['X'], note: 'Chuẩn bị D=0 khi CLK=0' },
      { inputs: [0, 1], outputs: [0], note: 'Sườn lên CLK ↑: chốt Q = 0' },
      { inputs: [1, 1], outputs: [0], note: 'CLK đang ở 1, đổi D=1 → Q vẫn giữ 0!' },
      { inputs: [1, 0], outputs: [0], note: 'Sườn xuống CLK ↓: Q vẫn giữ 0' },
      { inputs: [1, 1], outputs: [1], note: 'Sườn lên CLK ↑: chốt Q = 1' },
      { inputs: [0, 1], outputs: [1], note: 'CLK đang ở 1, đổi D=0 → Q vẫn giữ 1!' },
      { inputs: [0, 0], outputs: [1], note: 'Sườn xuống CLK ↓: Q vẫn giữ 1' },
      { inputs: [0, 1], outputs: [0], note: 'Sườn lên CLK ↑: chốt Q = 0' },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_D', type: NODE_TYPES.INPUT, label: 'D', x: 90, y: 150, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_CLK', type: NODE_TYPES.CLOCK, label: 'CLK', x: 90, y: 340, locked: true, state: { order: 1, value: 0 } },
        { id: 'not_d', type: NODE_TYPES.NOT, x: 230, y: 225 },
        { id: 'not_clk', type: NODE_TYPES.NOT, x: 230, y: 340 },
        // Master stage (enabled when CLK = 0 => not_clk = 1)
        { id: 'm_and_r', type: NODE_TYPES.AND, x: 380, y: 150 },
        { id: 'm_and_s', type: NODE_TYPES.AND, x: 380, y: 270 },
        { id: 'm_nor_q', type: NODE_TYPES.NOR, x: 530, y: 165 },
        { id: 'm_nor_qb', type: NODE_TYPES.NOR, x: 530, y: 265 },
        // Slave stage (enabled when CLK = 1)
        { id: 's_and_r', type: NODE_TYPES.AND, x: 690, y: 165 },
        { id: 's_and_s', type: NODE_TYPES.AND, x: 690, y: 285 },
        { id: 's_nor_q', type: NODE_TYPES.NOR, x: 840, y: 175 },
        { id: 's_nor_qb', type: NODE_TYPES.NOR, x: 840, y: 285 },
        { id: 'out_Q', type: NODE_TYPES.OUTPUT, label: 'Q', x: 990, y: 175, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_D', fromPinIndex: 0, toNodeId: 'not_d', toPinIndex: 0 },
        { fromNodeId: 'in_CLK', fromPinIndex: 0, toNodeId: 'not_clk', toPinIndex: 0 },
        // Master Rm = NOT(D) & NOT(CLK), Sm = D & NOT(CLK)
        { fromNodeId: 'not_d', fromPinIndex: 0, toNodeId: 'm_and_r', toPinIndex: 0 },
        { fromNodeId: 'not_clk', fromPinIndex: 0, toNodeId: 'm_and_r', toPinIndex: 1 },
        { fromNodeId: 'in_D', fromPinIndex: 0, toNodeId: 'm_and_s', toPinIndex: 0 },
        { fromNodeId: 'not_clk', fromPinIndex: 0, toNodeId: 'm_and_s', toPinIndex: 1 },
        // Master cross-coupled NOR: m_nor_q = NOR(Rm, Qm_bar), m_nor_qb = NOR(Qm, Sm)
        { fromNodeId: 'm_and_r', fromPinIndex: 0, toNodeId: 'm_nor_q', toPinIndex: 0 },
        { fromNodeId: 'm_nor_qb', fromPinIndex: 0, toNodeId: 'm_nor_q', toPinIndex: 1 },
        { fromNodeId: 'm_nor_q', fromPinIndex: 0, toNodeId: 'm_nor_qb', toPinIndex: 0 },
        { fromNodeId: 'm_and_s', fromPinIndex: 0, toNodeId: 'm_nor_qb', toPinIndex: 1 },
        // Slave Rs = Qm_bar & CLK, Ss = Qm & CLK
        { fromNodeId: 'm_nor_qb', fromPinIndex: 0, toNodeId: 's_and_r', toPinIndex: 0 },
        { fromNodeId: 'in_CLK', fromPinIndex: 0, toNodeId: 's_and_r', toPinIndex: 1 },
        { fromNodeId: 'm_nor_q', fromPinIndex: 0, toNodeId: 's_and_s', toPinIndex: 0 },
        { fromNodeId: 'in_CLK', fromPinIndex: 0, toNodeId: 's_and_s', toPinIndex: 1 },
        // Slave cross-coupled NOR: Q = NOR(Rs, Q_bar), Q_bar = NOR(Q, Ss)
        { fromNodeId: 's_and_r', fromPinIndex: 0, toNodeId: 's_nor_q', toPinIndex: 0 },
        { fromNodeId: 's_nor_qb', fromPinIndex: 0, toNodeId: 's_nor_q', toPinIndex: 1 },
        { fromNodeId: 's_nor_q', fromPinIndex: 0, toNodeId: 's_nor_qb', toPinIndex: 0 },
        { fromNodeId: 's_and_s', fromPinIndex: 0, toNodeId: 's_nor_qb', toPinIndex: 1 },
        { fromNodeId: 's_nor_q', fromPinIndex: 0, toNodeId: 'out_Q', toPinIndex: 0 },
      ],
    },
  },
  {
    id: '4-3',
    stage: 4,
    order: 16,
    title: 'Thanh Ghi 1-Bit (Synchronous Register)',
    shortTitle: '1-Bit Register',
    objective: 'Sử dụng khối D Flip-Flop (D-FF) kết hợp mạch chọn kênh MUX: tại sườn lên xung CLK, nếu LOAD = 1 thì nạp DATA vào Q; nếu LOAD = 0 thì giữ nguyên Q cũ!',
    hint: 'Đặt một bộ 2-to-1 MUX trước chân D của D-FF: chân D0 nhận đường hồi tiếp từ ngõ ra Q, chân D1 nhận DATA, chân chọn là LOAD!',
    inputs: ['DATA', 'LOAD', 'CLK'],
    clockInputs: ['CLK'],
    outputs: ['Q'],
    allowedGates: [
      NODE_TYPES.NAND,
      NODE_TYPES.NOT,
      NODE_TYPES.AND,
      NODE_TYPES.OR,
      NODE_TYPES.NOR,
      NODE_TYPES.XOR,
      NODE_TYPES.DFF,
    ],
    allowCustomIC: true,
    allowCycles: true,
    isSequential: true,
    par: 5,
    suggestedICName: 'REG1',
    truthTable: [
      { inputs: [1, 1, 0], outputs: [0], note: 'Chuẩn bị DATA=1, LOAD=1 (CLK=0)' },
      { inputs: [1, 1, 1], outputs: [1], note: 'CLK ↑ với LOAD=1 → nạp Q = 1' },
      { inputs: [0, 0, 0], outputs: [1], note: 'Đổi DATA=0 nhưng tắt LOAD=0 (CLK=0)' },
      { inputs: [0, 0, 1], outputs: [1], note: 'CLK ↑ với LOAD=0 → bảo toàn Q = 1!' },
      { inputs: [0, 1, 0], outputs: [1], note: 'Bật LOAD=1 với DATA=0 (CLK=0)' },
      { inputs: [0, 1, 1], outputs: [0], note: 'CLK ↑ với LOAD=1 → nạp Q = 0' },
      { inputs: [1, 0, 0], outputs: [0], note: 'Đổi DATA=1 nhưng LOAD=0 (CLK=0)' },
      { inputs: [1, 0, 1], outputs: [0], note: 'CLK ↑ với LOAD=0 → bảo toàn Q = 0!' },
    ],
    sampleCircuit: {
      nodes: [
        { id: 'in_DATA', type: NODE_TYPES.INPUT, label: 'DATA', x: 100, y: 150, locked: true, state: { order: 0, value: 0 } },
        { id: 'in_LOAD', type: NODE_TYPES.INPUT, label: 'LOAD', x: 100, y: 260, locked: true, state: { order: 1, value: 0 } },
        { id: 'in_CLK', type: NODE_TYPES.CLOCK, label: 'CLK', x: 100, y: 370, locked: true, state: { order: 2, value: 0 } },
        { id: 'not_ld', type: NODE_TYPES.NOT, x: 260, y: 240 },
        { id: 'and_hold', type: NODE_TYPES.AND, x: 420, y: 120 },
        { id: 'and_load', type: NODE_TYPES.AND, x: 420, y: 220 },
        { id: 'or_mux', type: NODE_TYPES.OR, x: 570, y: 175 },
        { id: 'dff1', type: NODE_TYPES.DFF, x: 720, y: 230 },
        { id: 'out_Q', type: NODE_TYPES.OUTPUT, label: 'Q', x: 900, y: 215, locked: true, state: { order: 0 } },
      ],
      wires: [
        { fromNodeId: 'in_LOAD', fromPinIndex: 0, toNodeId: 'not_ld', toPinIndex: 0 },
        { fromNodeId: 'dff1', fromPinIndex: 0, toNodeId: 'and_hold', toPinIndex: 0 },
        { fromNodeId: 'not_ld', fromPinIndex: 0, toNodeId: 'and_hold', toPinIndex: 1 },
        { fromNodeId: 'in_DATA', fromPinIndex: 0, toNodeId: 'and_load', toPinIndex: 0 },
        { fromNodeId: 'in_LOAD', fromPinIndex: 0, toNodeId: 'and_load', toPinIndex: 1 },
        { fromNodeId: 'and_hold', fromPinIndex: 0, toNodeId: 'or_mux', toPinIndex: 0 },
        { fromNodeId: 'and_load', fromPinIndex: 0, toNodeId: 'or_mux', toPinIndex: 1 },
        { fromNodeId: 'or_mux', fromPinIndex: 0, toNodeId: 'dff1', toPinIndex: 0 },
        { fromNodeId: 'in_CLK', fromPinIndex: 0, toNodeId: 'dff1', toPinIndex: 1 },
        { fromNodeId: 'dff1', fromPinIndex: 0, toNodeId: 'out_Q', toPinIndex: 0 },
      ],
    },
  },
];

/**
 * Looks up a level definition by ID.
 * @param {string} levelId
 * @returns {Object | null}
 */
export function getLevelById(levelId) {
  return LEVELS.find((l) => l.id === levelId) || null;
}

/**
 * Returns the next campaign level following `currentLevelId`, or null if at the end.
 * @param {string} currentLevelId
 * @returns {Object | null}
 */
export function getNextLevel(currentLevelId) {
  const idx = LEVELS.findIndex((l) => l.id === currentLevelId);
  if (idx === -1 || idx + 1 >= LEVELS.length) return null;
  return LEVELS[idx + 1];
}

/**
 * Builds a fresh `CircuitGraph` initialized with either the clean starting I/O terminals
 * for `level`, or its complete `sampleCircuit` blueprint.
 *
 * @param {Object} level
 * @param {Object} [options={}]
 * @param {Map<string, any>|Record<string, any>} [options.customICRegistry]
 * @param {boolean} [options.useSample=false]
 * @returns {CircuitGraph}
 */
export function createGraphForLevel(level, options = {}) {
  const { customICRegistry = null, useSample = false } = options;

  if (useSample && level.sampleCircuit) {
    return CircuitGraph.fromJSON(
      {
        allowCycles: Boolean(level.allowCycles),
        nodes: level.sampleCircuit.nodes,
        wires: level.sampleCircuit.wires,
      },
      {
        allowCycles: Boolean(level.allowCycles),
        customICRegistry,
      }
    );
  }

  const graph = new CircuitGraph({
    allowCycles: Boolean(level.allowCycles),
    customICRegistry,
  });

  const inputCount = level.inputs.length;
  const outputCount = level.outputs.length;
  const clockSet = new Set(level.clockInputs || []);

  const inSpacing = inputCount > 5 ? 64 : 92;
  const outSpacing = outputCount > 5 ? 64 : 92;
  const centerY = 280;
  const inStartY = Math.max(70, Math.round(centerY - ((inputCount - 1) * inSpacing) / 2));
  const outStartY = Math.max(70, Math.round(centerY - ((outputCount - 1) * outSpacing) / 2));

  level.inputs.forEach((name, idx) => {
    const isClock = clockSet.has(name);
    graph.addNode({
      id: `in_${name}`,
      type: isClock ? NODE_TYPES.CLOCK : NODE_TYPES.INPUT,
      label: name,
      x: 100,
      y: inStartY + idx * inSpacing,
      locked: true,
      state: { order: idx, value: 0 },
    });
  });

  level.outputs.forEach((name, idx) => {
    graph.addNode({
      id: `out_${name}`,
      type: NODE_TYPES.OUTPUT,
      label: name,
      x: 780,
      y: outStartY + idx * outSpacing,
      locked: true,
      state: { order: idx, value: null },
    });
  });

  return graph;
}
