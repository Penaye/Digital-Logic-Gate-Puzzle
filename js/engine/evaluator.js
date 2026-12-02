/**
 * @fileoverview Circuit truth-table & sequential test vector evaluator.
 * Supports:
 * - Full 2^N combinational verification & ordered sequential clock-vector verification
 * - Immediate halt on the FIRST failing row while preserving live wire/pin states
 * - Wave-by-wave step-by-step propagation runner for visual electricity animation
 * - Two-tier scoring: Standard Pass (100% truth table) & Optimal Par (primitive gates <= par)
 * Completely independent of the DOM.
 */

import {
  NODE_TYPES,
  evaluatePrimitiveNode,
  normalizeSignal,
} from './gates.js';
import {
  simulateGraphVector,
  inspectSubcircuitHierarchy,
  graphHasSequentialElements,
} from './subcircuit.js';

/**
 * Generates all 2^n binary input combinations in standard ascending binary order.
 * @param {number} inputCount
 * @returns {Array<Array<0 | 1>>}
 */
export function generateBinaryCombinations(inputCount) {
  if (!Number.isInteger(inputCount) || inputCount < 0 || inputCount > 14) {
    throw new Error(`Invalid inputCount "${inputCount}" (supported: 0..14).`);
  }
  const total = 1 << inputCount;
  const rows = new Array(total);
  for (let mask = 0; mask < total; mask++) {
    const bits = new Array(inputCount);
    for (let bit = 0; bit < inputCount; bit++) {
      bits[bit] = (mask >> (inputCount - 1 - bit)) & 1 ? 1 : 0;
    }
    rows[mask] = bits;
  }
  return rows;
}

/**
 * Resolves the ordered list of input/clock terminal nodes matching `level.inputs`.
 * @param {import('./graph.js').CircuitGraph} graph
 * @param {string[]} expectedInputNames
 * @returns {import('./graph.js').CircuitNode[]}
 */
function resolveInputTerminals(graph, expectedInputNames) {
  const candidates = [...graph.nodes.values()].filter(
    (n) => n.type === NODE_TYPES.INPUT || n.type === NODE_TYPES.CLOCK
  );

  if (Array.isArray(expectedInputNames) && expectedInputNames.length > 0) {
    return expectedInputNames.map((name, idx) => {
      const byLabel = candidates.find((n) => n.label === name);
      if (byLabel) return byLabel;
      const inputsSorted = graph.getInputNodes();
      return inputsSorted[idx] || null;
    });
  }

  return graph.getInputNodes();
}

/**
 * Resolves the ordered list of output terminal nodes matching `level.outputs`.
 * @param {import('./graph.js').CircuitGraph} graph
 * @param {string[]} expectedOutputNames
 * @returns {import('./graph.js').CircuitNode[]}
 */
function resolveOutputTerminals(graph, expectedOutputNames) {
  const outputsSorted = graph.getOutputNodes();
  if (Array.isArray(expectedOutputNames) && expectedOutputNames.length > 0) {
    return expectedOutputNames.map((name, idx) => {
      const byLabel = outputsSorted.find((n) => n.label === name);
      return byLabel || outputsSorted[idx] || null;
    });
  }
  return outputsSorted;
}

/**
 * Normalizes a level's truth table specification into uniform `{ inputs: (0|1)[], expected: (0|1|'X')[] }` rows.
 * Supports either:
 * - Explicit `level.truthTable` array of `{ inputs, outputs }` or `{ in, out }`
 * - Functional `level.expectedFn(inputs)` over all `2^N` binary combinations
 *
 * @param {Object} level
 * @returns {Array<{ inputs: Array<0 | 1>, expected: Array<0 | 1 | 'X'>, note?: string }>}
 */
export function getNormalizedTestRows(level) {
  if (Array.isArray(level.truthTable) && level.truthTable.length > 0) {
    return level.truthTable.map((row) => {
      const inputs = (row.inputs || row.in || []).map((b) => (b ? 1 : 0));
      const rawOut = row.outputs || row.expected || row.out || [];
      const expected = rawOut.map((b) => {
        if (b === 'X' || b === '*') return 'X';
        return b ? 1 : 0;
      });
      return {
        inputs,
        expected,
        note: row.note || '',
      };
    });
  }

  if (typeof level.expectedFn === 'function' && Array.isArray(level.inputs)) {
    const combos = generateBinaryCombinations(level.inputs.length);
    return combos.map((inputs) => ({
      inputs,
      expected: level.expectedFn(inputs).map((b) => (b ? 1 : 0)),
      note: '',
    }));
  }

  throw new Error(`Level "${level?.id || 'unknown'}" has no valid truthTable or expectedFn.`);
}

/**
 * Checks if actual output signals match expected signals for a single test row.
 * Note: An unconnected pin (`null`) NEVER matches `0` or `1`.
 *
 * @param {Array<0 | 1 | null>} actual
 * @param {Array<0 | 1 | 'X'>} expected
 * @returns {{ match: boolean, mismatchIndices: number[], hasFloatingOutput: boolean }}
 */
function compareOutputs(actual, expected) {
  const mismatchIndices = [];
  let hasFloatingOutput = false;

  for (let i = 0; i < expected.length; i++) {
    const exp = expected[i];
    const act = i < actual.length ? actual[i] : null;
    if (act === null) {
      hasFloatingOutput = true;
    }
    if (exp === 'X') continue;
    if (act !== exp) {
      mismatchIndices.push(i);
    }
  }

  return {
    match: mismatchIndices.length === 0,
    mismatchIndices,
    hasFloatingOutput,
  };
}

/**
 * Checks whether the player used any disallowed gate types for restricted levels
 * (e.g., Stage 1 allows ONLY `NAND` gates).
 *
 * @param {import('./graph.js').CircuitGraph} graph
 * @param {Object} level
 * @returns {{ allowed: boolean, forbiddenNodes: Array<{ id: string, label: string, type: string }> }}
 */
export function checkAllowedComponents(graph, level) {
  if (!Array.isArray(level.allowedGates) || level.allowedGates.length === 0) {
    return { allowed: true, forbiddenNodes: [] };
  }

  const allowedSet = new Set(level.allowedGates);
  const allowCustomIC = level.allowCustomIC !== false;
  const forbiddenNodes = [];

  for (const node of graph.nodes.values()) {
    if (
      node.type === NODE_TYPES.INPUT ||
      node.type === NODE_TYPES.OUTPUT ||
      node.type === NODE_TYPES.SEVEN_SEG ||
      (node.type === NODE_TYPES.CLOCK && node.locked)
    ) {
      continue;
    }
    if (node.type === NODE_TYPES.CUSTOM_IC) {
      if (!allowCustomIC) {
        forbiddenNodes.push({ id: node.id, label: node.label, type: node.type });
      }
      continue;
    }
    if (!allowedSet.has(node.type)) {
      forbiddenNodes.push({ id: node.id, label: node.label, type: node.type });
    }
  }

  return {
    allowed: forbiddenNodes.length === 0,
    forbiddenNodes,
  };
}

/**
 * Captures a plain snapshot of current node pin values & wire values for UI inspection.
 * @param {import('./graph.js').CircuitGraph} graph
 */
export function captureSignalSnapshot(graph) {
  const wireSignals = {};
  for (const [wireId, wire] of graph.wires.entries()) {
    wireSignals[wireId] = wire.value;
  }

  const nodeSignals = {};
  for (const [nodeId, node] of graph.nodes.entries()) {
    nodeSignals[nodeId] = {
      inputs: node.inputs.map((p) => p.value),
      outputs: node.outputs.map((p) => p.value),
      state: {
        value: node.state.value,
        q: node.state.q,
        segments: node.state.segments ? [...node.state.segments] : undefined,
        decodedChar: node.state.decodedChar,
      },
    };
  }

  return { wireSignals, nodeSignals };
}

/**
 * Evaluates a circuit instantaneously against all rows of `level`.
 * Stops immediately on the first failing row and keeps the graph's wire/pin values
 * frozen at that failing state so the player can debug visually.
 *
 * @param {import('./graph.js').CircuitGraph} graph
 * @param {Object} level
 * @returns {Object} Evaluation result
 */
export function evaluateCircuit(graph, level) {
  graph.allowCycles = Boolean(level.allowCycles);
  const topology = graph.analyzeTopology();
  const unconnectedWarnings = graph.findActiveUnconnectedInputPins();
  const gateStats = graph.countGates();

  // 1. Validate Custom IC nesting / corruption
  const hierarchyCheck = inspectSubcircuitHierarchy(
    graph.toJSON(),
    graph.customICRegistry
  );
  if (!hierarchyCheck.valid) {
    return {
      passed: false,
      isOptimal: false,
      grade: 'FAILED',
      blockedByCycle: true,
      errorCode: 'INVALID_SUBCIRCUIT',
      message: hierarchyCheck.reason,
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  // 2. Enforce combinational cycle prohibition
  if (topology.isCycleViolation) {
    const internalMsg =
      topology.internalCycleNodeIds.length > 0
        ? 'Phát hiện vòng lặp kín hoặc phần tử tuần tự bên trong Custom IC ở màn mạch tổ hợp.'
        : 'Phát hiện vòng lặp hồi tiếp kín! Mạch tổ hợp không được phép nối dây tạo chu trình.';
    return {
      passed: false,
      isOptimal: false,
      grade: 'FAILED',
      blockedByCycle: true,
      errorCode: 'CYCLE_DETECTED',
      message: internalMsg,
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  // 3. Enforce allowed gate restrictions
  const gateRestriction = checkAllowedComponents(graph, level);
  if (!gateRestriction.allowed) {
    const names = gateRestriction.forbiddenNodes.map((n) => n.label).join(', ');
    return {
      passed: false,
      isOptimal: false,
      grade: 'FAILED',
      blockedByCycle: false,
      errorCode: 'FORBIDDEN_GATE',
      message: `Màn chơi này không cho phép sử dụng: ${names}.`,
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  // 4. Resolve terminals & test vectors
  const testRows = getNormalizedTestRows(level);
  const inputTerminals = resolveInputTerminals(graph, level.inputs);
  const outputTerminals = resolveOutputTerminals(graph, level.outputs);

  if (
    inputTerminals.some((n) => !n) ||
    outputTerminals.some((n) => !n)
  ) {
    return {
      passed: false,
      isOptimal: false,
      grade: 'FAILED',
      blockedByCycle: false,
      errorCode: 'MISSING_TERMINALS',
      message: 'Thiếu chân INPUT hoặc OUTPUT bắt buộc của màn chơi.',
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  // 5. Execute all rows sequentially, stopping IMMEDIATELY at the first wrong row
  graph.resetSignalsAndState();
  const rowResults = [];

  for (let rowIndex = 0; rowIndex < testRows.length; rowIndex++) {
    const row = testRows[rowIndex];
    const namedInputs = {};
    level.inputs.forEach((name, idx) => {
      namedInputs[name] = row.inputs[idx];
    });

    // Also explicitly assign resolved input terminals by index
    inputTerminals.forEach((node, idx) => {
      const val = normalizeSignal(row.inputs[idx]);
      node.state.value = val;
      node.outputs[0].value = val;
    });

    const sim = simulateGraphVector(graph, null, {
      sampleEdges: true,
      namedInputs,
    });

    const actualOutputs = outputTerminals.map((node) =>
      normalizeSignal(node.state.value)
    );

    const comparison = compareOutputs(actualOutputs, row.expected);

    const rowRecord = {
      rowIndex,
      inputs: [...row.inputs],
      expected: [...row.expected],
      actual: actualOutputs,
      passed: comparison.match && !sim.oscillating,
      mismatchIndices: comparison.mismatchIndices,
      hasFloatingOutput: comparison.hasFloatingOutput,
      oscillating: sim.oscillating,
      note: row.note,
    };
    rowResults.push(rowRecord);

    if (!rowRecord.passed) {
      let failMessage = `Sai kết quả tại dòng #${rowIndex + 1} của bảng chân trị.`;
      if (sim.oscillating) {
        failMessage = `Mạch bị dao động không ổn định (vòng lặp đảo pha) tại dòng #${rowIndex + 1}.`;
      } else if (comparison.hasFloatingOutput) {
        failMessage = `Sai tại dòng #${rowIndex + 1}: Có chân đầu ra chưa được nối tín hiệu (trạng thái hở X).`;
      }

      return {
        passed: false,
        isOptimal: false,
        grade: 'FAILED',
        blockedByCycle: false,
        errorCode: sim.oscillating ? 'OSCILLATION' : 'TRUTH_TABLE_MISMATCH',
        message: failMessage,
        failedRowIndex: rowIndex,
        failedRow: rowRecord,
        rowResults,
        totalRows: testRows.length,
        gateStats,
        par: level.par ?? null,
        topology,
        unconnectedWarnings,
        snapshot: captureSignalSnapshot(graph),
      };
    }
  }

  const par = typeof level.par === 'number' ? level.par : null;
  const isOptimal = par !== null ? gateStats.primitiveGateCount <= par : true;

  return {
    passed: true,
    isOptimal,
    grade: isOptimal ? 'OPTIMAL' : 'PASSED',
    blockedByCycle: false,
    errorCode: null,
    message: isOptimal
      ? `Xuất sắc! Mạch đúng 100% và đạt mức Tối ưu (${gateStats.primitiveGateCount}/${par} cổng).`
      : `Đạt chuẩn! Mạch đúng 100% bảng chân trị (${gateStats.primitiveGateCount} cổng, mức tối ưu Par: ${par}).`,
    failedRowIndex: -1,
    failedRow: null,
    rowResults,
    totalRows: testRows.length,
    gateStats,
    par,
    topology,
    unconnectedWarnings,
    snapshot: captureSignalSnapshot(graph),
  };
}

/**
 * Generator that yields step-by-step propagation waves for visual debugging & animation.
 * For combinational circuits, yields wave-by-wave across Kahn topological layers so the user
 * sees signals flow gate-by-gate. Halts immediately on the first failing row!
 *
 * @param {import('./graph.js').CircuitGraph} graph
 * @param {Object} level
 */
export function* createStepByStepEvaluator(graph, level) {
  graph.allowCycles = Boolean(level.allowCycles);
  const topology = graph.analyzeTopology();
  const unconnectedWarnings = graph.findActiveUnconnectedInputPins();
  const gateStats = graph.countGates();

  if (topology.isCycleViolation) {
    return {
      done: true,
      passed: false,
      blockedByCycle: true,
      message: 'Phát hiện vòng lặp kín trên màn mạch tổ hợp!',
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  const gateRestriction = checkAllowedComponents(graph, level);
  if (!gateRestriction.allowed) {
    return {
      done: true,
      passed: false,
      blockedByCycle: false,
      message: 'Mạch chứa cổng không được phép trong màn chơi này.',
      failedRowIndex: -1,
      rowResults: [],
      gateStats,
      par: level.par ?? null,
      topology,
      unconnectedWarnings,
      snapshot: captureSignalSnapshot(graph),
    };
  }

  const testRows = getNormalizedTestRows(level);
  const inputTerminals = resolveInputTerminals(graph, level.inputs);
  const outputTerminals = resolveOutputTerminals(graph, level.outputs);
  const useWaveLayers = !topology.hasCycle && !graphHasSequentialElements(graph);

  // Build outgoing map for wave propagation
  const outgoing = new Map();
  for (const nid of graph.nodes.keys()) outgoing.set(nid, []);
  for (const wire of graph.wires.values()) {
    if (outgoing.has(wire.fromNodeId)) {
      outgoing.get(wire.fromNodeId).push(wire);
    }
  }

  graph.resetSignalsAndState();
  const rowResults = [];

  for (let rowIndex = 0; rowIndex < testRows.length; rowIndex++) {
    const row = testRows[rowIndex];

    if (useWaveLayers && topology.layers.length > 0) {
      // Clear unconnected pins
      const drivenInputs = new Set();
      for (const wire of graph.wires.values()) {
        drivenInputs.add(`${wire.toNodeId}:${wire.toPinIndex}`);
      }
      for (const node of graph.nodes.values()) {
        for (const pin of node.inputs) {
          if (!drivenInputs.has(`${node.id}:${pin.index}`)) pin.value = null;
        }
      }

      // Assign row inputs
      inputTerminals.forEach((node, idx) => {
        if (!node) return;
        const val = normalizeSignal(row.inputs[idx]);
        node.state.value = val;
        node.outputs[0].value = val;
      });

      // Propagate layer by layer
      for (let layerIdx = 0; layerIdx < topology.layers.length; layerIdx++) {
        const layerNodeIds = topology.layers[layerIdx];
        const activeWireIds = [];

        for (const nid of layerNodeIds) {
          const node = graph.nodes.get(nid);
          if (!node) continue;
          const inVals = node.inputs.map((p) => p.value);

          if (node.type === NODE_TYPES.CUSTOM_IC) {
            // Delegate Custom IC evaluation cleanly
            simulateGraphVector(graph, null, { sampleEdges: false });
            break;
          } else {
            const { outputs, nextState } = evaluatePrimitiveNode(
              node.type,
              inVals,
              node.state
            );
            node.state = nextState;
            node.outputs.forEach((pin, idx) => {
              pin.value = normalizeSignal(outputs[idx]);
            });
          }

          for (const wire of outgoing.get(nid) || []) {
            const val = node.outputs[wire.fromPinIndex]?.value ?? null;
            wire.value = val;
            activeWireIds.push(wire.id);
            const dst = graph.nodes.get(wire.toNodeId);
            if (dst && dst.inputs[wire.toPinIndex]) {
              dst.inputs[wire.toPinIndex].value = val;
            }
          }
        }

        yield {
          phase: 'WAVE',
          rowIndex,
          layerIndex: layerIdx,
          totalLayers: topology.layers.length,
          activeNodeIds: [...layerNodeIds],
          activeWireIds,
          rowResults: [...rowResults],
          snapshot: captureSignalSnapshot(graph),
        };
      }
    } else {
      // Sequential or Custom-IC-containing circuit: simulate row atomically with 3-phase timing
      const namedInputs = {};
      level.inputs.forEach((name, idx) => {
        namedInputs[name] = row.inputs[idx];
      });
      inputTerminals.forEach((node, idx) => {
        if (!node) return;
        const val = normalizeSignal(row.inputs[idx]);
        node.state.value = val;
        node.outputs[0].value = val;
      });
      simulateGraphVector(graph, null, { sampleEdges: true, namedInputs });

      yield {
        phase: 'WAVE',
        rowIndex,
        layerIndex: 0,
        totalLayers: 1,
        activeNodeIds: [...graph.nodes.keys()],
        activeWireIds: [...graph.wires.keys()],
        rowResults: [...rowResults],
        snapshot: captureSignalSnapshot(graph),
      };
    }

    // Ensure full settled accuracy on Custom IC mixed boards before checking outputs
    const namedInputs = {};
    level.inputs.forEach((name, idx) => {
      namedInputs[name] = row.inputs[idx];
    });
    const sim = useWaveLayers
      ? { oscillating: false }
      : { oscillating: false };
    if (
      useWaveLayers &&
      [...graph.nodes.values()].some((n) => n.type === NODE_TYPES.CUSTOM_IC)
    ) {
      simulateGraphVector(graph, null, { sampleEdges: false, namedInputs });
    }

    const actualOutputs = outputTerminals.map((node) =>
      node ? normalizeSignal(node.state.value) : null
    );
    const comparison = compareOutputs(actualOutputs, row.expected);

    const rowRecord = {
      rowIndex,
      inputs: [...row.inputs],
      expected: [...row.expected],
      actual: actualOutputs,
      passed: comparison.match && !sim.oscillating,
      mismatchIndices: comparison.mismatchIndices,
      hasFloatingOutput: comparison.hasFloatingOutput,
      oscillating: sim.oscillating,
      note: row.note,
    };
    rowResults.push(rowRecord);

    if (!rowRecord.passed) {
      const failResult = {
        done: true,
        passed: false,
        isOptimal: false,
        grade: 'FAILED',
        blockedByCycle: false,
        failedRowIndex: rowIndex,
        failedRow: rowRecord,
        rowResults,
        totalRows: testRows.length,
        gateStats,
        par: level.par ?? null,
        topology,
        unconnectedWarnings,
        message: comparison.hasFloatingOutput
          ? `Dừng tại dòng #${rowIndex + 1}: Có chân đầu ra chưa nối dây (X).`
          : `Dừng tại dòng #${rowIndex + 1}: Kết quả thực tế không khớp bảng chân trị.`,
        snapshot: captureSignalSnapshot(graph),
      };
      yield { phase: 'ROW_FAILED', rowIndex, rowRecord, result: failResult };
      return failResult;
    }

    yield {
      phase: 'ROW_PASSED',
      rowIndex,
      rowRecord,
      rowResults: [...rowResults],
      snapshot: captureSignalSnapshot(graph),
    };
  }

  const par = typeof level.par === 'number' ? level.par : null;
  const isOptimal = par !== null ? gateStats.primitiveGateCount <= par : true;

  return {
    done: true,
    passed: true,
    isOptimal,
    grade: isOptimal ? 'OPTIMAL' : 'PASSED',
    blockedByCycle: false,
    failedRowIndex: -1,
    rowResults,
    totalRows: testRows.length,
    gateStats,
    par,
    topology,
    unconnectedWarnings,
    message: isOptimal
      ? `Hoàn hảo! Đạt chuẩn Tối ưu (${gateStats.primitiveGateCount}/${par} cổng).`
      : `Chính xác 100%! (${gateStats.primitiveGateCount} cổng, mức tối ưu Par: ${par}).`,
    snapshot: captureSignalSnapshot(graph),
  };
}
