/**
 * @fileoverview Custom IC (Subcircuit) packaging, dependency cycle validation,
 * and nested stateful instance creation/evaluation. Zero DOM dependencies.
 */

import {
  NODE_TYPES,
  GATE_DEFINITIONS,
  evaluatePrimitiveNode,
  stepDFFState,
  normalizeSignal,
} from './gates.js';
import { CircuitGraph } from './graph.js';

export const MAX_IC_NESTING_DEPTH = 16;
export const MAX_SETTLE_TICKS = 64;

/**
 * Checks whether a graph directly contains sequential primitive components (`DFF` or `CLOCK`)
 * or Custom ICs marked as sequential.
 * @param {CircuitGraph} graph
 * @returns {boolean}
 */
export function graphHasSequentialElements(graph) {
  for (const node of graph.nodes.values()) {
    if (node.type === NODE_TYPES.DFF || node.type === NODE_TYPES.CLOCK) {
      return true;
    }
    if (node.type === NODE_TYPES.CUSTOM_IC && node.customTypeId) {
      const def = graph.customICRegistry.get(node.customTypeId);
      if (def && (def.containsSequential || def.containsCycle)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Validates that Custom IC references inside a graph do not form a recursive
 * dependency loop (e.g., IC_A embeds IC_B which embeds IC_A) and do not exceed max depth.
 *
 * @param {any} graphData
 * @param {Map<string, any>} registry
 * @param {Set<string>} [ancestorIds=new Set()]
 * @param {number} [depth=0]
 * @returns {{ valid: boolean, reason?: string, containsCycle: boolean, containsSequential: boolean }}
 */
export function inspectSubcircuitHierarchy(
  graphData,
  registry,
  ancestorIds = new Set(),
  depth = 0
) {
  if (depth > MAX_IC_NESTING_DEPTH) {
    return {
      valid: false,
      reason: `Độ sâu lồng chip vượt quá giới hạn an toàn (${MAX_IC_NESTING_DEPTH}).`,
      containsCycle: true,
      containsSequential: false,
    };
  }

  if (!graphData || !Array.isArray(graphData.nodes)) {
    return {
      valid: false,
      reason: 'Dữ liệu mạch bên trong Custom IC không hợp lệ.',
      containsCycle: false,
      containsSequential: false,
    };
  }

  let containsCycle = false;
  let containsSequential = false;

  for (const rawNode of graphData.nodes) {
    if (!rawNode) continue;
    if (rawNode.type === NODE_TYPES.DFF || rawNode.type === NODE_TYPES.CLOCK) {
      containsSequential = true;
    }
    if (rawNode.type === NODE_TYPES.CUSTOM_IC) {
      const childId = rawNode.customTypeId;
      if (!childId || !registry.has(childId)) {
        return {
          valid: false,
          reason: `Thiếu định nghĩa chip con "${childId || '?'}".`,
          containsCycle,
          containsSequential,
        };
      }
      if (ancestorIds.has(childId)) {
        return {
          valid: false,
          reason: `Phát hiện đệ quy vòng lặp giữa các Custom IC ("${childId}").`,
          containsCycle: true,
          containsSequential,
        };
      }
      const childDef = registry.get(childId);
      const nextAncestors = new Set(ancestorIds);
      nextAncestors.add(childId);
      const subCheck = inspectSubcircuitHierarchy(
        childDef.graphData,
        registry,
        nextAncestors,
        depth + 1
      );
      if (!subCheck.valid) {
        return subCheck;
      }
      if (subCheck.containsCycle || childDef.containsCycle) {
        containsCycle = true;
      }
      if (subCheck.containsSequential || childDef.containsSequential) {
        containsSequential = true;
      }
    }
  }

  const tempGraph = CircuitGraph.fromJSON(graphData, {
    allowCycles: true,
    customICRegistry: registry,
  });
  const topo = tempGraph.analyzeTopology();
  if (topo.hasCycle) {
    containsCycle = true;
  }

  return {
    valid: true,
    containsCycle,
    containsSequential,
  };
}

/**
 * Packages a working `CircuitGraph` into a reusable Custom IC definition.
 *
 * @param {Object} params
 * @param {CircuitGraph} params.graph - Source circuit graph to encapsulate
 * @param {string} params.name - Short chip display name (e.g. "HALF_ADD", "MUX2")
 * @param {string} [params.id] - Optional explicit ID
 * @param {string} [params.color='#0ea5e9'] - Accent color stripe for the IC package
 * @param {string} [params.sourceLevelId] - Level where this IC was created
 * @returns {{ ok: boolean, icDefinition?: any, message?: string }}
 */
export function createCustomICDefinition(params) {
  const {
    graph,
    name,
    id,
    color = '#0ea5e9',
    sourceLevelId = null,
  } = params;

  const trimmedName = String(name || '').trim();
  if (!trimmedName) {
    return { ok: false, message: 'Tên vi mạch Custom IC không được để trống.' };
  }

  const inputNodes = graph.getInputNodes();
  const outputNodes = graph.getOutputNodes();

  if (inputNodes.length === 0) {
    return { ok: false, message: 'Mạch cần ít nhất 1 chân INPUT để đóng gói thành IC.' };
  }
  if (outputNodes.length === 0) {
    return { ok: false, message: 'Mạch cần ít nhất 1 chân OUTPUT để đóng gói thành IC.' };
  }

  const icId =
    id ||
    `ic_${trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')}_${Date.now().toString(36)}`;

  const serialized = graph.toJSON();

  // Normalize internal INPUT/OUTPUT ordering indices so pin mapping is 100% deterministic
  const inputOrderMap = new Map(inputNodes.map((n, idx) => [n.id, idx]));
  const outputOrderMap = new Map(outputNodes.map((n, idx) => [n.id, idx]));

  for (const rawNode of serialized.nodes) {
    rawNode.locked = true;
    if (inputOrderMap.has(rawNode.id)) {
      rawNode.state = { ...rawNode.state, order: inputOrderMap.get(rawNode.id), value: 0 };
    }
    if (outputOrderMap.has(rawNode.id)) {
      rawNode.state = { ...rawNode.state, order: outputOrderMap.get(rawNode.id), value: null };
    }
  }

  const ancestorCheckSet = new Set([icId]);
  const hierarchy = inspectSubcircuitHierarchy(
    serialized,
    graph.customICRegistry,
    ancestorCheckSet,
    0
  );
  if (!hierarchy.valid) {
    return { ok: false, message: hierarchy.reason };
  }

  const { primitiveGateCount } = graph.countGates();

  const icDefinition = {
    id: icId,
    name: trimmedName.slice(0, 18),
    color,
    sourceLevelId,
    inputNames: inputNodes.map((n, idx) => n.label || `IN${idx}`),
    outputNames: outputNodes.map((n, idx) => n.label || `OUT${idx}`),
    graphData: serialized,
    containsCycle: hierarchy.containsCycle,
    containsSequential: hierarchy.containsSequential,
    primitiveGateCount: Math.max(1, primitiveGateCount),
    createdAt: Date.now(),
  };

  return { ok: true, icDefinition };
}

/**
 * Ensures a `CUSTOM_IC` node holds its own isolated internal `CircuitGraph` instance
 * so multiple copies of the same IC maintain independent sequential states.
 *
 * @param {import('./graph.js').CircuitNode} node
 * @param {Map<string, any>} registry
 * @param {number} depth
 * @returns {CircuitGraph}
 */
function getOrCreateICInstanceGraph(node, registry, depth) {
  if (depth > MAX_IC_NESTING_DEPTH) {
    throw new Error(`Exceeded maximum Custom IC nesting depth (${MAX_IC_NESTING_DEPTH}).`);
  }
  if (!node.state._instanceGraph) {
    const icDef = registry.get(node.customTypeId);
    if (!icDef) {
      throw new Error(`Missing Custom IC definition "${node.customTypeId}".`);
    }
    const subGraph = CircuitGraph.fromJSON(icDef.graphData, {
      allowCycles: true,
      customICRegistry: registry,
    });
    subGraph.resetSignalsAndState();
    node.state._instanceGraph = subGraph;
  }
  return node.state._instanceGraph;
}

/**
 * Runs synchronous unit-delay micro-ticks on a graph until wire signals reach a fixed point
 * (without advancing rising-edge DFF clocks).
 *
 * @param {CircuitGraph} graph
 * @param {number} depth
 * @returns {{ settled: boolean, ticks: number }}
 */
function settleGraphCombinationalAndLatches(graph, depth) {
  const topo = graph.lastTopology;
  const hasSeq = graphHasSequentialElements(graph);

  // Fast O(V + E) single-pass topological evaluation when strictly acyclic & combinational
  if (!topo.hasCycle && !hasSeq) {
    // Clear input pins that have no driving wire
    const drivenInputs = new Set();
    for (const wire of graph.wires.values()) {
      drivenInputs.add(`${wire.toNodeId}:${wire.toPinIndex}`);
    }
    for (const node of graph.nodes.values()) {
      for (const pin of node.inputs) {
        if (!drivenInputs.has(`${node.id}:${pin.index}`)) {
          pin.value = null;
        }
      }
    }

    const outgoing = new Map();
    for (const nid of graph.nodes.keys()) outgoing.set(nid, []);
    for (const wire of graph.wires.values()) {
      if (outgoing.has(wire.fromNodeId)) {
        outgoing.get(wire.fromNodeId).push(wire);
      }
    }

    for (const nodeId of topo.order) {
      const node = graph.nodes.get(nodeId);
      if (!node) continue;
      const inVals = node.inputs.map((p) => p.value);

      if (node.type === NODE_TYPES.CUSTOM_IC) {
        const subGraph = getOrCreateICInstanceGraph(node, graph.customICRegistry, depth + 1);
        const subOuts = simulateGraphVector(subGraph, inVals, {
          sampleEdges: false,
          depth: depth + 1,
        }).outputs;
        node.outputs.forEach((pin, idx) => {
          pin.value = normalizeSignal(subOuts[idx]);
        });
      } else {
        const { outputs, nextState } = evaluatePrimitiveNode(node.type, inVals, node.state);
        node.state = nextState;
        node.outputs.forEach((pin, idx) => {
          pin.value = normalizeSignal(outputs[idx]);
        });
      }

      for (const wire of outgoing.get(nodeId)) {
        const val = node.outputs[wire.fromPinIndex]?.value ?? null;
        wire.value = val;
        const dst = graph.nodes.get(wire.toNodeId);
        if (dst && dst.inputs[wire.toPinIndex]) {
          dst.inputs[wire.toPinIndex].value = val;
        }
      }
    }

    return { settled: true, ticks: 1 };
  }

  // Synchronous unit-delay relaxation for feedback loops (SR Latch, Master-Slave DFF, etc.)
  // Ensure unconnected pins are null and connected pins reflect current source outputs at tick 0
  for (const node of graph.nodes.values()) {
    for (const pin of node.inputs) {
      pin.value = null;
    }
    if (node.type === NODE_TYPES.INPUT || node.type === NODE_TYPES.CLOCK) {
      node.outputs[0].value = normalizeSignal(node.state.value ?? 0);
    } else if (node.type === NODE_TYPES.DFF) {
      const q = normalizeSignal(node.state.q ?? 0);
      node.outputs[0].value = q;
      node.outputs[1].value = q === null ? null : (q === 1 ? 0 : 1);
    }
  }

  for (const wire of graph.wires.values()) {
    const src = graph.nodes.get(wire.fromNodeId);
    const val = src ? (src.outputs[wire.fromPinIndex]?.value ?? null) : null;
    wire.value = val;
    const dst = graph.nodes.get(wire.toNodeId);
    if (dst && dst.inputs[wire.toPinIndex]) {
      dst.inputs[wire.toPinIndex].value = val;
    }
  }

  for (let tick = 1; tick <= MAX_SETTLE_TICKS; tick++) {
    let anyChanged = false;
    /** @type {Map<string, Array<0 | 1 | null>>} */
    const nextOutputsByNode = new Map();
    /** @type {Map<string, Record<string, any>>} */
    const nextStateByNode = new Map();

    // 1. Compute all next gate outputs simultaneously from current input pin values
    for (const node of graph.nodes.values()) {
      const inVals = node.inputs.map((p) => p.value);
      if (node.type === NODE_TYPES.CUSTOM_IC) {
        const subGraph = getOrCreateICInstanceGraph(node, graph.customICRegistry, depth + 1);
        const res = simulateGraphVector(subGraph, inVals, {
          sampleEdges: false,
          depth: depth + 1,
        });
        nextOutputsByNode.set(node.id, res.outputs.map(normalizeSignal));
        nextStateByNode.set(node.id, node.state);
      } else {
        const { outputs, nextState } = evaluatePrimitiveNode(node.type, inVals, node.state);
        nextOutputsByNode.set(node.id, outputs.map(normalizeSignal));
        nextStateByNode.set(node.id, nextState);
      }
    }

    // 2. Commit all gate outputs & states simultaneously
    for (const node of graph.nodes.values()) {
      const prevState = node.state;
      const newState = nextStateByNode.get(node.id);
      if (node.type === NODE_TYPES.OUTPUT && prevState.value !== newState.value) {
        anyChanged = true;
      }
      if (
        node.type === NODE_TYPES.SEVEN_SEG &&
        prevState.decodedChar !== newState.decodedChar
      ) {
        anyChanged = true;
      }
      node.state = newState;

      const nextOuts = nextOutputsByNode.get(node.id) || [];
      node.outputs.forEach((pin, idx) => {
        const nextVal = nextOuts[idx] ?? null;
        if (pin.value !== nextVal) {
          pin.value = nextVal;
          anyChanged = true;
        }
      });
    }

    // 3. Propagate across all wires simultaneously
    for (const wire of graph.wires.values()) {
      const src = graph.nodes.get(wire.fromNodeId);
      const nextVal = src ? (src.outputs[wire.fromPinIndex]?.value ?? null) : null;
      if (wire.value !== nextVal) {
        wire.value = nextVal;
        anyChanged = true;
      }
      const dst = graph.nodes.get(wire.toNodeId);
      if (dst && dst.inputs[wire.toPinIndex]) {
        if (dst.inputs[wire.toPinIndex].value !== nextVal) {
          dst.inputs[wire.toPinIndex].value = nextVal;
          anyChanged = true;
        }
      }
    }

    if (!anyChanged) {
      return { settled: true, ticks: tick };
    }
  }

  return { settled: false, ticks: MAX_SETTLE_TICKS };
}

/**
 * Recursively samples synchronous rising edges (`CLK: 0 -> 1`) on all DFF nodes
 * and sequential Custom ICs simultaneously.
 *
 * @param {CircuitGraph} graph
 * @param {number} depth
 * @returns {boolean} True if any DFF latched a new value or updated clock state
 */
function sampleGraphRisingEdges(graph, depth) {
  let stateMutated = false;

  for (const node of graph.nodes.values()) {
    if (node.type === NODE_TYPES.DFF) {
      const inVals = node.inputs.map((p) => p.value);
      const prevQ = node.state.q;
      const { outputs, nextState, triggered } = stepDFFState(inVals, node.state);
      node.state = nextState;
      node.outputs[0].value = outputs[0];
      node.outputs[1].value = outputs[1];
      if (triggered || prevQ !== nextState.q) {
        stateMutated = true;
      }
    } else if (node.type === NODE_TYPES.CUSTOM_IC) {
      const icDef = graph.customICRegistry.get(node.customTypeId);
      if (icDef && (icDef.containsSequential || icDef.containsCycle)) {
        const subGraph = getOrCreateICInstanceGraph(node, graph.customICRegistry, depth + 1);
        const childChanged = sampleGraphRisingEdges(subGraph, depth + 1);
        if (childChanged) {
          const subSettle = settleGraphCombinationalAndLatches(subGraph, depth + 1);
          const subOutNodes = subGraph.getOutputNodes();
          node.outputs.forEach((pin, idx) => {
            pin.value = subOutNodes[idx]
              ? normalizeSignal(subOutNodes[idx].state.value)
              : null;
          });
          if (subSettle) stateMutated = true;
        }
      }
    }
  }

  return stateMutated;
}

/**
 * Simulates applying one input vector to `graph` (either top-level board or nested Custom IC)
 * using three-phase hardware-accurate timing:
 *   Phase A: Apply inputs & settle combinational paths / asynchronous gate latches.
 *   Phase B: Simultaneously sample rising clock edges on all D Flip-Flops (if `sampleEdges !== false`).
 *   Phase C: Settle downstream combinational logic from updated D Flip-Flop outputs.
 *
 * @param {CircuitGraph} graph
 * @param {Array<0 | 1 | null>} [inputVector] - Optional input values mapped to `graph.getInputNodes()`
 * @param {{ sampleEdges?: boolean, depth?: number, namedInputs?: Record<string, 0 | 1> }} [options={}]
 * @returns {{
 *   outputs: Array<0 | 1 | null>,
 *   settled: boolean,
 *   oscillating: boolean,
 *   ticks: number
 * }}
 */
export function simulateGraphVector(graph, inputVector, options = {}) {
  const { sampleEdges = true, depth = 0, namedInputs = null } = options;

  if (depth > MAX_IC_NESTING_DEPTH) {
    throw new Error(`Exceeded maximum Custom IC nesting depth (${MAX_IC_NESTING_DEPTH}).`);
  }

  const inputNodes = graph.getInputNodes();
  if (Array.isArray(inputVector)) {
    inputNodes.forEach((node, idx) => {
      if (idx < inputVector.length) {
        const v = normalizeSignal(inputVector[idx]);
        node.state.value = v;
        node.outputs[0].value = v;
      }
    });
  }

  if (namedInputs && typeof namedInputs === 'object') {
    for (const node of graph.nodes.values()) {
      if (
        (node.type === NODE_TYPES.INPUT || node.type === NODE_TYPES.CLOCK) &&
        Object.prototype.hasOwnProperty.call(namedInputs, node.label)
      ) {
        const v = normalizeSignal(namedInputs[node.label]);
        node.state.value = v;
        node.outputs[0].value = v;
      }
    }
  }

  // Propagate updated INPUT / CLOCK output pins onto directly attached wires
  for (const wire of graph.wires.values()) {
    const src = graph.nodes.get(wire.fromNodeId);
    if (src && (src.type === NODE_TYPES.INPUT || src.type === NODE_TYPES.CLOCK)) {
      const val = src.outputs[wire.fromPinIndex]?.value ?? null;
      wire.value = val;
      const dst = graph.nodes.get(wire.toNodeId);
      if (dst && dst.inputs[wire.toPinIndex]) {
        dst.inputs[wire.toPinIndex].value = val;
      }
    }
  }

  // Phase A: Settle combinational gates & gate-level latches
  const phaseA = settleGraphCombinationalAndLatches(graph, depth);
  let totalTicks = phaseA.ticks;
  let settled = phaseA.settled;

  // Phase B & C: Sample synchronous rising edges on DFFs, then propagate new Q outputs
  if (sampleEdges && graphHasSequentialElements(graph)) {
    const edgeTriggered = sampleGraphRisingEdges(graph, depth);
    if (edgeTriggered) {
      for (const wire of graph.wires.values()) {
        const src = graph.nodes.get(wire.fromNodeId);
        if (src) {
          const val = src.outputs[wire.fromPinIndex]?.value ?? null;
          wire.value = val;
          const dst = graph.nodes.get(wire.toNodeId);
          if (dst && dst.inputs[wire.toPinIndex]) {
            dst.inputs[wire.toPinIndex].value = val;
          }
        }
      }
      const phaseC = settleGraphCombinationalAndLatches(graph, depth);
      totalTicks += phaseC.ticks;
      settled = settled && phaseC.settled;
    }
  }

  const outputNodes = graph.getOutputNodes();
  const outputs = outputNodes.map((n) => normalizeSignal(n.state.value));

  return {
    outputs,
    settled,
    oscillating: !settled,
    ticks: totalTicks,
  };
}
