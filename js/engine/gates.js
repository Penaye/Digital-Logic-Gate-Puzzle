/**
 * @fileoverview Pure boolean & 3-valued IEEE logic functions for all primitive gates,
 * I/O terminals, 7-Segment display sink, Clock generator, and Rising-Edge D Flip-Flop.
 * Completely independent of the DOM.
 */

/**
 * Valid signal values in the engine:
 * - 0: Logic LOW
 * - 1: Logic HIGH
 * - null: Floating / Unconnected / Unknown (X)
 * @typedef {0 | 1 | null} SignalValue
 */

export const NODE_TYPES = Object.freeze({
  INPUT: 'INPUT',
  OUTPUT: 'OUTPUT',
  NOT: 'NOT',
  AND: 'AND',
  NAND: 'NAND',
  OR: 'OR',
  NOR: 'NOR',
  XOR: 'XOR',
  XNOR: 'XNOR',
  CLOCK: 'CLOCK',
  DFF: 'DFF',
  SEVEN_SEG: 'SEVEN_SEG',
  CUSTOM_IC: 'CUSTOM_IC',
});

/**
 * Metadata catalog for every built-in node type.
 * `gateCost` defines how much the component counts toward a level's Par target.
 */
export const GATE_DEFINITIONS = Object.freeze({
  [NODE_TYPES.INPUT]: {
    type: NODE_TYPES.INPUT,
    label: 'IN',
    fullName: 'Ngõ vào (Input)',
    category: 'io',
    inputs: [],
    outputs: ['OUT'],
    gateCost: 0,
    isSequential: false,
    description: 'Chân cấp tín hiệu đầu vào 0 hoặc 1 cho mạch.',
  },
  [NODE_TYPES.OUTPUT]: {
    type: NODE_TYPES.OUTPUT,
    label: 'OUT',
    fullName: 'Ngõ ra (Output)',
    category: 'io',
    inputs: ['IN'],
    outputs: [],
    gateCost: 0,
    isSequential: false,
    description: 'Chân đo kết quả đầu ra để đối chiếu bảng chân trị.',
  },
  [NODE_TYPES.NOT]: {
    type: NODE_TYPES.NOT,
    label: 'NOT',
    fullName: 'Cổng đảo NOT',
    category: 'gate',
    inputs: ['A'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Đảo ngược mức logic: 0 thành 1 và 1 thành 0.',
  },
  [NODE_TYPES.AND]: {
    type: NODE_TYPES.AND,
    label: 'AND',
    fullName: 'Cổng AND',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Ngõ ra bằng 1 khi và chỉ khi tất cả ngõ vào đều bằng 1.',
  },
  [NODE_TYPES.NAND]: {
    type: NODE_TYPES.NAND,
    label: 'NAND',
    fullName: 'Cổng phổ quát NAND',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Cổng phổ quát (NOT-AND): chỉ bằng 0 khi cả hai ngõ vào đều bằng 1.',
  },
  [NODE_TYPES.OR]: {
    type: NODE_TYPES.OR,
    label: 'OR',
    fullName: 'Cổng OR',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Ngõ ra bằng 1 khi có ít nhất một ngõ vào bằng 1.',
  },
  [NODE_TYPES.NOR]: {
    type: NODE_TYPES.NOR,
    label: 'NOR',
    fullName: 'Cổng NOR',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Cổng phổ quát (NOT-OR): chỉ bằng 1 khi tất cả ngõ vào đều bằng 0.',
  },
  [NODE_TYPES.XOR]: {
    type: NODE_TYPES.XOR,
    label: 'XOR',
    fullName: 'Cổng XOR',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Ngõ ra bằng 1 khi hai ngõ vào có mức logic khác nhau.',
  },
  [NODE_TYPES.XNOR]: {
    type: NODE_TYPES.XNOR,
    label: 'XNOR',
    fullName: 'Cổng XNOR',
    category: 'gate',
    inputs: ['A', 'B'],
    outputs: ['Y'],
    gateCost: 1,
    isSequential: false,
    description: 'Ngõ ra bằng 1 khi hai ngõ vào có mức logic giống nhau.',
  },
  [NODE_TYPES.CLOCK]: {
    type: NODE_TYPES.CLOCK,
    label: 'CLK',
    fullName: 'Xung nhịp (Clock)',
    category: 'sequential',
    inputs: [],
    outputs: ['CLK'],
    gateCost: 0,
    isSequential: true,
    description: 'Bộ phát xung nhịp tuần hoàn luân phiên 0 và 1 cho mạch tuần tự.',
  },
  [NODE_TYPES.DFF]: {
    type: NODE_TYPES.DFF,
    label: 'D-FF',
    fullName: 'D Flip-Flop (Sườn lên)',
    category: 'sequential',
    inputs: ['D', 'CLK'],
    outputs: ['Q', 'Q̄'],
    gateCost: 1,
    isSequential: true,
    description: 'Chốt dữ liệu D vào ngõ ra Q tại sườn lên (0 → 1) của xung CLK.',
  },
  [NODE_TYPES.SEVEN_SEG]: {
    type: NODE_TYPES.SEVEN_SEG,
    label: '7-SEG',
    fullName: 'LED 7 Thanh',
    category: 'display',
    inputs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    outputs: [],
    gateCost: 0,
    isSequential: false,
    description: 'Hiển thị trực quan các đoạn sáng a–g của đèn LED 7 thanh.',
  },
});

/**
 * Normalizes any raw value into a strict 3-state SignalValue (0 | 1 | null).
 * @param {unknown} value
 * @returns {SignalValue}
 */
export function normalizeSignal(value) {
  if (value === 1 || value === true) return 1;
  if (value === 0 || value === false) return 0;
  return null;
}

/**
 * Pure NOT operation under IEEE 3-valued logic.
 * @param {SignalValue} a
 * @returns {SignalValue}
 */
export function computeNOT(a) {
  const s = normalizeSignal(a);
  if (s === null) return null;
  return s === 1 ? 0 : 1;
}

/**
 * Pure AND operation under IEEE 3-valued logic.
 * Controlling value: 0 (0 AND null === 0).
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeAND(a, b) {
  const sa = normalizeSignal(a);
  const sb = normalizeSignal(b);
  if (sa === 0 || sb === 0) return 0;
  if (sa === null || sb === null) return null;
  return 1;
}

/**
 * Pure NAND operation under IEEE 3-valued logic.
 * Controlling value: 0 (0 NAND null === 1).
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeNAND(a, b) {
  return computeNOT(computeAND(a, b));
}

/**
 * Pure OR operation under IEEE 3-valued logic.
 * Controlling value: 1 (1 OR null === 1).
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeOR(a, b) {
  const sa = normalizeSignal(a);
  const sb = normalizeSignal(b);
  if (sa === 1 || sb === 1) return 1;
  if (sa === null || sb === null) return null;
  return 0;
}

/**
 * Pure NOR operation under IEEE 3-valued logic.
 * Controlling value: 1 (1 NOR null === 0).
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeNOR(a, b) {
  return computeNOT(computeOR(a, b));
}

/**
 * Pure XOR operation under IEEE 3-valued logic.
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeXOR(a, b) {
  const sa = normalizeSignal(a);
  const sb = normalizeSignal(b);
  if (sa === null || sb === null) return null;
  return sa !== sb ? 1 : 0;
}

/**
 * Pure XNOR operation under IEEE 3-valued logic.
 * @param {SignalValue} a
 * @param {SignalValue} b
 * @returns {SignalValue}
 */
export function computeXNOR(a, b) {
  const xorVal = computeXOR(a, b);
  return computeNOT(xorVal);
}

/**
 * Creates the initial internal state object for any node type.
 * @param {string} type
 * @returns {Record<string, any>}
 */
export function createInitialNodeState(type) {
  switch (type) {
    case NODE_TYPES.INPUT:
      return { value: 0 };
    case NODE_TYPES.CLOCK:
      return { value: 0, periodMs: 800 };
    case NODE_TYPES.DFF:
      return { q: 0, prevClk: 0 };
    case NODE_TYPES.OUTPUT:
      return { value: null };
    case NODE_TYPES.SEVEN_SEG:
      return { segments: [0, 0, 0, 0, 0, 0, 0], decodedChar: '' };
    default:
      return {};
  }
}

/**
 * Decodes 7-segment signals [a, b, c, d, e, f, g] into a human-readable hex/decimal character
 * when the segments match a standard pattern, or returns '' if non-standard/off.
 * @param {SignalValue[]} segments
 * @returns {string}
 */
export function decodeSevenSegment(segments) {
  if (!Array.isArray(segments) || segments.length < 7) return '';
  const bits = segments.slice(0, 7).map((s) => (s === 1 ? '1' : '0')).join('');
  const PATTERNS = {
    '1111110': '0',
    '0110000': '1',
    '1101101': '2',
    '1111001': '3',
    '0110011': '4',
    '1011011': '5',
    '1011111': '6',
    '1110000': '7',
    '1111111': '8',
    '1111011': '9',
    '1110111': 'A',
    '0011111': 'b',
    '1001110': 'C',
    '0111101': 'd',
    '1001111': 'E',
    '1000111': 'F',
    '0000000': '',
  };
  return Object.prototype.hasOwnProperty.call(PATTERNS, bits) ? PATTERNS[bits] : '·';
}

/**
 * Pure evaluation of a primitive node's combinational output pins given its input pin values
 * and current node state. For DFF, `evaluatePrimitiveGate` outputs the currently latched `Q` and `Q̄`;
 * rising-edge state transitions are handled explicitly by `stepDFFState` for race-free synchronous timing.
 *
 * @param {string} type
 * @param {SignalValue[]} inputValues
 * @param {Record<string, any>} [state={}]
 * @returns {{ outputs: SignalValue[], nextState: Record<string, any> }}
 */
export function evaluatePrimitiveNode(type, inputValues, state = {}) {
  switch (type) {
    case NODE_TYPES.INPUT: {
      const val = normalizeSignal(state.value ?? 0);
      return { outputs: [val], nextState: { ...state, value: val } };
    }
    case NODE_TYPES.CLOCK: {
      const val = normalizeSignal(state.value ?? 0);
      return { outputs: [val], nextState: { ...state, value: val } };
    }
    case NODE_TYPES.OUTPUT: {
      const val = normalizeSignal(inputValues[0]);
      return { outputs: [], nextState: { ...state, value: val } };
    }
    case NODE_TYPES.SEVEN_SEG: {
      const segs = Array.from({ length: 7 }, (_, i) => normalizeSignal(inputValues[i]));
      return {
        outputs: [],
        nextState: {
          ...state,
          segments: segs,
          decodedChar: decodeSevenSegment(segs),
        },
      };
    }
    case NODE_TYPES.NOT:
      return { outputs: [computeNOT(inputValues[0])], nextState: state };
    case NODE_TYPES.AND:
      return { outputs: [computeAND(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.NAND:
      return { outputs: [computeNAND(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.OR:
      return { outputs: [computeOR(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.NOR:
      return { outputs: [computeNOR(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.XOR:
      return { outputs: [computeXOR(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.XNOR:
      return { outputs: [computeXNOR(inputValues[0], inputValues[1])], nextState: state };
    case NODE_TYPES.DFF: {
      const q = normalizeSignal(state.q ?? 0);
      const qBar = q === null ? null : (q === 1 ? 0 : 1);
      return { outputs: [q, qBar], nextState: { ...state } };
    }
    default:
      throw new Error(`Unknown primitive node type: "${type}"`);
  }
}

/**
 * Pure rising-edge transition function for a D Flip-Flop.
 * Samples input D when CLK transitions strictly from 0 to 1.
 *
 * @param {SignalValue[]} inputValues - [D, CLK]
 * @param {{ q: SignalValue, prevClk: SignalValue }} state
 * @returns {{ outputs: SignalValue[], nextState: { q: SignalValue, prevClk: SignalValue }, triggered: boolean }}
 */
export function stepDFFState(inputValues, state = { q: 0, prevClk: 0 }) {
  const d = normalizeSignal(inputValues[0]);
  const clk = normalizeSignal(inputValues[1]);
  const prevClk = normalizeSignal(state.prevClk ?? 0);
  let nextQ = normalizeSignal(state.q ?? 0);
  let triggered = false;

  if (prevClk === 0 && clk === 1) {
    nextQ = d;
    triggered = true;
  }

  const nextPrevClk = clk === null ? 0 : clk;
  const qBar = nextQ === null ? null : (nextQ === 1 ? 0 : 1);

  return {
    outputs: [nextQ, qBar],
    nextState: { q: nextQ, prevClk: nextPrevClk },
    triggered,
  };
}
