/**
 * @fileoverview Pure directed circuit graph engine managing Nodes, Input/Output Pins,
 * Wires, connection rules, Serialization, and Kahn's Topological Sort with exact
 * closed-loop cycle edge detection. Zero DOM dependencies.
 */

import {
  NODE_TYPES,
  GATE_DEFINITIONS,
  createInitialNodeState,
  normalizeSignal,
} from './gates.js';

/**
 * @typedef {Object} Pin
 * @property {string} id
 * @property {string} nodeId
 * @property {'in' | 'out'} direction
 * @property {number} index
 * @property {string} name
 * @property {0 | 1 | null} value
 */

/**
 * @typedef {Object} CircuitNode
 * @property {string} id
 * @property {string} type
 * @property {string} label
 * @property {number} x
 * @property {number} y
 * @property {boolean} locked
 * @property {string|null} customTypeId
 * @property {Pin[]} inputs
 * @property {Pin[]} outputs
 * @property {Record<string, any>} state
 */

/**
 * @typedef {Object} Wire
 * @property {string} id
 * @property {string} fromNodeId
 * @property {number} fromPinIndex
 * @property {string} toNodeId
 * @property {number} toPinIndex
 * @property {0 | 1 | null} value
 * @property {boolean} isCycleError
 */

export class CircuitGraph {
  /**
   * @param {Object} [options={}]
   * @param {boolean} [options.allowCycles=false] - True for sequential levels / sandbox
   * @param {Map<string, any>|Record<string, any>} [options.customICRegistry=null]
   */
  constructor(options = {}) {
    /** @type {boolean} */
    this.allowCycles = Boolean(options.allowCycles);

    /** @type {Map<string, CircuitNode>} */
    this.nodes = new Map();

    /** @type {Map<string, Wire>} */
    this.wires = new Map();

    /** @type {Map<string, any>} */
    this.customICRegistry = new Map();
    if (options.customICRegistry) {
      this.setCustomICRegistry(options.customICRegistry);
    }

    /** @type {number} */
    this._idCounter = 1;

    /** @type {{ hasCycle: boolean, topLevelCycle: boolean, internalCycleNodeIds: string[], order: string[], layers: string[][], cycleNodeIds: string[], cycleWireIds: string[] }} */
    this.lastTopology = {
      hasCycle: false,
      topLevelCycle: false,
      internalCycleNodeIds: [],
      order: [],
      layers: [],
      cycleNodeIds: [],
      cycleWireIds: [],
    };
  }

  /**
   * Updates the registry of available Custom IC definitions.
   * @param {Map<string, any>|Record<string, any>|Array<any>} registry
   */
  setCustomICRegistry(registry) {
    this.customICRegistry.clear();
    if (registry instanceof Map) {
      for (const [k, v] of registry.entries()) {
        this.customICRegistry.set(k, v);
      }
    } else if (Array.isArray(registry)) {
      for (const item of registry) {
        if (item && item.id) this.customICRegistry.set(item.id, item);
      }
    } else if (registry && typeof registry === 'object') {
      for (const [k, v] of Object.entries(registry)) {
        this.customICRegistry.set(k, v);
      }
    }
    this.analyzeTopology();
  }

  /**
   * Generates a collision-free identifier within this graph.
   * @param {string} prefix
   * @returns {string}
   */
  _nextId(prefix) {
    let candidate = `${prefix}_${this._idCounter++}`;
    while (this.nodes.has(candidate) || this.wires.has(candidate)) {
      candidate = `${prefix}_${this._idCounter++}`;
    }
    return candidate;
  }

  /**
   * Adds a primitive or Custom IC node to the circuit graph.
   * @param {Object} params
   * @param {string} params.type - Node type from NODE_TYPES
   * @param {number} [params.x=0]
   * @param {number} [params.y=0]
   * @param {string} [params.id]
   * @param {string} [params.label]
   * @param {boolean} [params.locked=false]
   * @param {string} [params.customTypeId]
   * @param {Record<string, any>} [params.state]
   * @returns {CircuitNode}
   */
  addNode(params) {
    const {
      type,
      x = 0,
      y = 0,
      id,
      label,
      locked = false,
      customTypeId = null,
      state,
    } = params;

    const nodeId = id || this._nextId('node');
    if (this.nodes.has(nodeId)) {
      throw new Error(`Node ID "${nodeId}" already exists in graph.`);
    }

    let inputNames = [];
    let outputNames = [];
    let defaultLabel = type;

    if (type === NODE_TYPES.CUSTOM_IC) {
      if (!customTypeId) {
        throw new Error('CUSTOM_IC node requires a customTypeId.');
      }
      const icDef = this.customICRegistry.get(customTypeId);
      if (!icDef) {
        throw new Error(`Custom IC definition "${customTypeId}" not found in registry.`);
      }
      inputNames = [...icDef.inputNames];
      outputNames = [...icDef.outputNames];
      defaultLabel = icDef.name || customTypeId;
    } else {
      const def = GATE_DEFINITIONS[type];
      if (!def) {
        throw new Error(`Unsupported node type "${type}".`);
      }
      inputNames = [...def.inputs];
      outputNames = [...def.outputs];
      defaultLabel = def.label;
    }

    const inputs = inputNames.map((name, index) => ({
      id: `${nodeId}:in:${index}`,
      nodeId,
      direction: 'in',
      index,
      name,
      value: null,
    }));

    const outputs = outputNames.map((name, index) => ({
      id: `${nodeId}:out:${index}`,
      nodeId,
      direction: 'out',
      index,
      name,
      value: null,
    }));

    const initialState = {
      ...createInitialNodeState(type),
      ...(state ? structuredClone(state) : {}),
    };

    if (type === NODE_TYPES.INPUT || type === NODE_TYPES.CLOCK) {
      outputs[0].value = normalizeSignal(initialState.value ?? 0);
    } else if (type === NODE_TYPES.DFF) {
      const qVal = normalizeSignal(initialState.q ?? 0);
      outputs[0].value = qVal;
      outputs[1].value = qVal === null ? null : (qVal === 1 ? 0 : 1);
    }

    /** @type {CircuitNode} */
    const node = {
      id: nodeId,
      type,
      label: label !== undefined ? String(label) : defaultLabel,
      x: Number(x) || 0,
      y: Number(y) || 0,
      locked: Boolean(locked),
      customTypeId: type === NODE_TYPES.CUSTOM_IC ? customTypeId : null,
      inputs,
      outputs,
      state: initialState,
    };

    this.nodes.set(nodeId, node);
    this.analyzeTopology();
    return node;
  }

  /**
   * Removes a node and all wires attached to it.
   * Refuses removal if the node is locked unless `force` is true.
   * @param {string} nodeId
   * @param {{ force?: boolean }} [options={}]
   * @returns {{ ok: boolean, removedWireIds: string[], reason?: string }}
   */
  removeNode(nodeId, options = {}) {
    const node = this.nodes.get(nodeId);
    if (!node) {
      return { ok: false, removedWireIds: [], reason: 'NODE_NOT_FOUND' };
    }
    if (node.locked && !options.force) {
      return { ok: false, removedWireIds: [], reason: 'NODE_LOCKED' };
    }

    const removedWireIds = [];
    for (const [wireId, wire] of this.wires.entries()) {
      if (wire.fromNodeId === nodeId || wire.toNodeId === nodeId) {
        if (wire.toNodeId !== nodeId) {
          const targetNode = this.nodes.get(wire.toNodeId);
          if (targetNode && targetNode.inputs[wire.toPinIndex]) {
            targetNode.inputs[wire.toPinIndex].value = null;
          }
        }
        this.wires.delete(wireId);
        removedWireIds.push(wireId);
      }
    }

    this.nodes.delete(nodeId);
    this.analyzeTopology();
    return { ok: true, removedWireIds };
  }

  /**
   * Updates the 2D board coordinates of a node.
   * @param {string} nodeId
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  moveNode(nodeId, x, y) {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    node.x = Number(x);
    node.y = Number(y);
    return true;
  }

  /**
   * Retrieves the wire currently driving a specific input pin, or null if unconnected.
   * @param {string} toNodeId
   * @param {number} toPinIndex
   * @returns {Wire | null}
   */
  getWireToInputPin(toNodeId, toPinIndex) {
    for (const wire of this.wires.values()) {
      if (wire.toNodeId === toNodeId && wire.toPinIndex === toPinIndex) {
        return wire;
      }
    }
    return null;
  }

  /**
   * Retrieves all wires fanned out from a specific output pin.
   * @param {string} fromNodeId
   * @param {number} fromPinIndex
   * @returns {Wire[]}
   */
  getWiresFromOutputPin(fromNodeId, fromPinIndex) {
    const result = [];
    for (const wire of this.wires.values()) {
      if (wire.fromNodeId === fromNodeId && wire.fromPinIndex === fromPinIndex) {
        result.push(wire);
      }
    }
    return result;
  }

  /**
   * Validates whether a new wire from an output pin to an input pin can be added.
   * Enforces:
   * 1. Both nodes and pin indices must exist.
   * 2. An input pin can receive AT MOST ONE wire (single-driver rule).
   * 3. Output pins allow unlimited fan-out.
   *
   * @param {string} fromNodeId
   * @param {number} fromPinIndex
   * @param {string} toNodeId
   * @param {number} toPinIndex
   * @returns {{ ok: boolean, code?: string, message?: string }}
   */
  canAddWire(fromNodeId, fromPinIndex, toNodeId, toPinIndex) {
    const fromNode = this.nodes.get(fromNodeId);
    const toNode = this.nodes.get(toNodeId);
    if (!fromNode || !toNode) {
      return {
        ok: false,
        code: 'INVALID_NODE',
        message: 'Không tìm thấy cổng nguồn hoặc cổng đích.',
      };
    }
    if (
      !Number.isInteger(fromPinIndex) ||
      fromPinIndex < 0 ||
      fromPinIndex >= fromNode.outputs.length
    ) {
      return {
        ok: false,
        code: 'INVALID_OUTPUT_PIN',
        message: 'Chân đầu ra không hợp lệ.',
      };
    }
    if (
      !Number.isInteger(toPinIndex) ||
      toPinIndex < 0 ||
      toPinIndex >= toNode.inputs.length
    ) {
      return {
        ok: false,
        code: 'INVALID_INPUT_PIN',
        message: 'Chân đầu vào không hợp lệ.',
      };
    }

    const existing = this.getWireToInputPin(toNodeId, toPinIndex);
    if (existing) {
      if (
        existing.fromNodeId === fromNodeId &&
        existing.fromPinIndex === fromPinIndex
      ) {
        return {
          ok: false,
          code: 'DUPLICATE_WIRE',
          message: 'Dây nối này đã tồn tại.',
        };
      }
      return {
        ok: false,
        code: 'INPUT_ALREADY_CONNECTED',
        message: 'Mỗi chân đầu vào chỉ được nhận duy nhất một dây nối.',
      };
    }

    return { ok: true };
  }

  /**
   * Connects an output pin (`fromNodeId`, `fromPinIndex`) to an input pin (`toNodeId`, `toPinIndex`).
   * Automatically runs Kahn's cycle analysis afterward.
   *
   * @param {string} fromNodeId
   * @param {number} fromPinIndex
   * @param {string} toNodeId
   * @param {number} toPinIndex
   * @param {string} [explicitId]
   * @returns {{ ok: boolean, wire?: Wire, code?: string, message?: string, topology: ReturnType<CircuitGraph['analyzeTopology']> }}
   */
  addWire(fromNodeId, fromPinIndex, toNodeId, toPinIndex, explicitId) {
    const check = this.canAddWire(fromNodeId, fromPinIndex, toNodeId, toPinIndex);
    if (!check.ok) {
      return {
        ok: false,
        code: check.code,
        message: check.message,
        topology: this.lastTopology,
      };
    }

    const wireId = explicitId || this._nextId('wire');
    const fromNode = this.nodes.get(fromNodeId);
    const toNode = this.nodes.get(toNodeId);
    const initialSignal = fromNode.outputs[fromPinIndex].value;

    /** @type {Wire} */
    const wire = {
      id: wireId,
      fromNodeId,
      fromPinIndex,
      toNodeId,
      toPinIndex,
      value: initialSignal,
      isCycleError: false,
    };

    toNode.inputs[toPinIndex].value = initialSignal;
    this.wires.set(wireId, wire);
    const topology = this.analyzeTopology();

    return {
      ok: true,
      wire,
      topology,
    };
  }

  /**
   * Removes an existing wire and resets its destination input pin to floating (`null`).
   * @param {string} wireId
   * @returns {boolean}
   */
  removeWire(wireId) {
    const wire = this.wires.get(wireId);
    if (!wire) return false;

    const toNode = this.nodes.get(wire.toNodeId);
    if (toNode && toNode.inputs[wire.toPinIndex]) {
      toNode.inputs[wire.toPinIndex].value = null;
    }

    this.wires.delete(wireId);
    this.analyzeTopology();
    return true;
  }

  /**
   * Executes Kahn's Topological Sort algorithm across all nodes & wires,
   * then refines any remaining unvisited subgraph via Strongly Connected Components
   * so ONLY true closed-loop wires are flagged as cycle errors (never innocent downstream tails).
   * Also checks Custom IC definitions for internal cycles when `allowCycles === false`.
   *
   * @returns {{
   *   hasCycle: boolean,
   *   isCycleViolation: boolean,
   *   topLevelCycle: boolean,
   *   internalCycleNodeIds: string[],
   *   order: string[],
   *   layers: string[][],
   *   cycleNodeIds: string[],
   *   cycleWireIds: string[]
   * }}
   */
  analyzeTopology() {
    /** @type {Map<string, number>} */
    const inDegree = new Map();
    /** @type {Map<string, Wire[]>} */
    const outgoingWires = new Map();

    for (const nodeId of this.nodes.keys()) {
      inDegree.set(nodeId, 0);
      outgoingWires.set(nodeId, []);
    }

    for (const wire of this.wires.values()) {
      wire.isCycleError = false;
      if (this.nodes.has(wire.fromNodeId) && this.nodes.has(wire.toNodeId)) {
        outgoingWires.get(wire.fromNodeId).push(wire);
        inDegree.set(wire.toNodeId, (inDegree.get(wire.toNodeId) || 0) + 1);
      }
    }

    // Kahn's BFS by topological wave layers
    let currentQueue = [];
    for (const [nodeId, deg] of inDegree.entries()) {
      if (deg === 0) currentQueue.push(nodeId);
    }

    /** @type {string[]} */
    const order = [];
    /** @type {string[][]} */
    const layers = [];

    while (currentQueue.length > 0) {
      layers.push([...currentQueue]);
      const nextQueue = [];

      for (const u of currentQueue) {
        order.push(u);
        for (const wire of outgoingWires.get(u)) {
          const v = wire.toNodeId;
          const nextDeg = inDegree.get(v) - 1;
          inDegree.set(v, nextDeg);
          if (nextDeg === 0) {
            nextQueue.push(v);
          }
        }
      }
      currentQueue = nextQueue;
    }

    const topLevelCycle = order.length < this.nodes.size;
    /** @type {Set<string>} */
    const cycleNodeSet = new Set();
    /** @type {Set<string>} */
    const cycleWireSet = new Set();

    if (topLevelCycle) {
      const visitedSet = new Set(order);
      const residualNodes = [];
      for (const nodeId of this.nodes.keys()) {
        if (!visitedSet.has(nodeId)) {
          residualNodes.push(nodeId);
        }
      }
      const residualSet = new Set(residualNodes);

      // Tarjan's Strongly Connected Components on Kahn residual subgraph
      let indexCounter = 0;
      const indices = new Map();
      const lowlink = new Map();
      const onStack = new Set();
      const stack = [];
      /** @type {Set<string>[]} */
      const sccs = [];

      const strongConnect = (v) => {
        indices.set(v, indexCounter);
        lowlink.set(v, indexCounter);
        indexCounter++;
        stack.push(v);
        onStack.add(v);

        for (const wire of outgoingWires.get(v)) {
          const w = wire.toNodeId;
          if (!residualSet.has(w)) continue;
          if (!indices.has(w)) {
            strongConnect(w);
            lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
          } else if (onStack.has(w)) {
            lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
          }
        }

        if (lowlink.get(v) === indices.get(v)) {
          const component = new Set();
          while (stack.length > 0) {
            const w = stack.pop();
            onStack.delete(w);
            component.add(w);
            if (w === v) break;
          }
          sccs.push(component);
        }
      };

      for (const nodeId of residualNodes) {
        if (!indices.has(nodeId)) {
          strongConnect(nodeId);
        }
      }

      // Map node -> SCC index for components that actually form cycles (size > 1 or self-loop)
      const nodeToCyclicScc = new Map();
      sccs.forEach((comp, sccIdx) => {
        if (comp.size > 1) {
          for (const nid of comp) {
            nodeToCyclicScc.set(nid, sccIdx);
            cycleNodeSet.add(nid);
          }
        } else if (comp.size === 1) {
          const [onlyNode] = comp;
          const hasSelfLoop = outgoingWires
            .get(onlyNode)
            .some((w) => w.toNodeId === onlyNode);
          if (hasSelfLoop) {
            nodeToCyclicScc.set(onlyNode, sccIdx);
            cycleNodeSet.add(onlyNode);
          }
        }
      });

      for (const wire of this.wires.values()) {
        const sccFrom = nodeToCyclicScc.get(wire.fromNodeId);
        const sccTo = nodeToCyclicScc.get(wire.toNodeId);
        if (sccFrom !== undefined && sccFrom === sccTo) {
          cycleWireSet.add(wire.id);
          if (!this.allowCycles) {
            wire.isCycleError = true;
          }
        }
      }
    }

    // Check internal cycles hidden inside Custom ICs
    const internalCycleNodeIds = [];
    for (const node of this.nodes.values()) {
      if (node.type === NODE_TYPES.CUSTOM_IC && node.customTypeId) {
        const icDef = this.customICRegistry.get(node.customTypeId);
        if (icDef && (icDef.containsCycle || icDef.containsSequential)) {
          internalCycleNodeIds.push(node.id);
        }
      }
    }

    const hasCycle = topLevelCycle || internalCycleNodeIds.length > 0;
    const isCycleViolation = !this.allowCycles && hasCycle;

    this.lastTopology = {
      hasCycle,
      isCycleViolation,
      topLevelCycle,
      internalCycleNodeIds,
      order,
      layers,
      cycleNodeIds: [...cycleNodeSet],
      cycleWireIds: [...cycleWireSet],
    };

    return this.lastTopology;
  }

  /**
   * Resets all transient wire signals, gate pins, and sequential states (DFF / Custom IC instances)
   * back to clean power-on state before a deterministic test run.
   */
  resetSignalsAndState() {
    for (const node of this.nodes.values()) {
      for (const pin of node.inputs) {
        pin.value = null;
      }
      for (const pin of node.outputs) {
        pin.value = null;
      }

      if (node.type === NODE_TYPES.INPUT || node.type === NODE_TYPES.CLOCK) {
        const val = normalizeSignal(node.state.value ?? 0);
        node.state.value = val;
        node.outputs[0].value = val;
      } else if (node.type === NODE_TYPES.DFF) {
        node.state.q = 0;
        node.state.prevClk = 0;
        node.outputs[0].value = 0;
        node.outputs[1].value = 1;
      } else if (node.type === NODE_TYPES.OUTPUT) {
        node.state.value = null;
      } else if (node.type === NODE_TYPES.SEVEN_SEG) {
        node.state.segments = [0, 0, 0, 0, 0, 0, 0];
        node.state.decodedChar = '';
      } else if (node.type === NODE_TYPES.CUSTOM_IC) {
        delete node.state._instanceGraph;
      }
    }

    for (const wire of this.wires.values()) {
      const fromNode = this.nodes.get(wire.fromNodeId);
      const val = fromNode ? fromNode.outputs[wire.fromPinIndex].value : null;
      wire.value = val;
      const toNode = this.nodes.get(wire.toNodeId);
      if (toNode && toNode.inputs[wire.toPinIndex]) {
        toNode.inputs[wire.toPinIndex].value = val;
      }
    }
  }

  /**
   * Finds all unconnected input pins on OUTPUT terminals or active logic nodes
   * that sit in the backward cone feeding OUTPUT / SEVEN_SEG terminals.
   * Useful for diagnostics ("Chân pin chưa nối dây").
   *
   * @returns {Array<{ nodeId: string, nodeLabel: string, nodeType: string, pinIndex: number, pinName: string }>}
   */
  findActiveUnconnectedInputPins() {
    /** @type {Map<string, Wire[]>} */
    const incomingByNode = new Map();
    for (const nodeId of this.nodes.keys()) {
      incomingByNode.set(nodeId, []);
    }
    for (const wire of this.wires.values()) {
      if (incomingByNode.has(wire.toNodeId)) {
        incomingByNode.get(wire.toNodeId).push(wire);
      }
    }

    // Backward BFS from OUTPUT and SEVEN_SEG nodes
    const activeNodes = new Set();
    const queue = [];
    for (const node of this.nodes.values()) {
      if (node.type === NODE_TYPES.OUTPUT || node.type === NODE_TYPES.SEVEN_SEG) {
        activeNodes.add(node.id);
        queue.push(node.id);
      }
    }

    while (queue.length > 0) {
      const nid = queue.shift();
      for (const wire of incomingByNode.get(nid) || []) {
        if (!activeNodes.has(wire.fromNodeId) && this.nodes.has(wire.fromNodeId)) {
          activeNodes.add(wire.fromNodeId);
          queue.push(wire.fromNodeId);
        }
      }
    }

    const warnings = [];
    for (const nid of activeNodes) {
      const node = this.nodes.get(nid);
      if (!node) continue;
      for (const pin of node.inputs) {
        const connected = this.getWireToInputPin(node.id, pin.index);
        if (!connected) {
          warnings.push({
            nodeId: node.id,
            nodeLabel: node.label,
            nodeType: node.type,
            pinIndex: pin.index,
            pinName: pin.name,
          });
        }
      }
    }
    return warnings;
  }

  /**
   * Counts both direct logic components and recursively expanded primitive gates
   * (so Custom ICs accurately contribute their underlying gate count toward Par).
   *
   * @param {Set<string>} [visitedICs=new Set()]
   * @returns {{ componentCount: number, primitiveGateCount: number }}
   */
  countGates(visitedICs = new Set()) {
    let componentCount = 0;
    let primitiveGateCount = 0;

    for (const node of this.nodes.values()) {
      if (node.type === NODE_TYPES.CUSTOM_IC) {
        componentCount += 1;
        const icDef = node.customTypeId
          ? this.customICRegistry.get(node.customTypeId)
          : null;
        if (icDef) {
          if (typeof icDef.primitiveGateCount === 'number') {
            primitiveGateCount += icDef.primitiveGateCount;
          } else if (icDef.graphData && !visitedICs.has(icDef.id)) {
            const nextVisited = new Set(visitedICs);
            nextVisited.add(icDef.id);
            const sub = CircuitGraph.fromJSON(icDef.graphData, {
              allowCycles: true,
              customICRegistry: this.customICRegistry,
            });
            primitiveGateCount += sub.countGates(nextVisited).primitiveGateCount;
          } else {
            primitiveGateCount += 1;
          }
        } else {
          primitiveGateCount += 1;
        }
      } else {
        const def = GATE_DEFINITIONS[node.type];
        const cost = def ? def.gateCost : 0;
        if (cost > 0) {
          componentCount += 1;
          primitiveGateCount += cost;
        }
      }
    }

    return { componentCount, primitiveGateCount };
  }

  /**
   * Returns INPUT nodes sorted consistently (by explicit `order` state, then Y coordinate, then ID).
   * @returns {CircuitNode[]}
   */
  getInputNodes() {
    return [...this.nodes.values()]
      .filter((n) => n.type === NODE_TYPES.INPUT)
      .sort((a, b) => {
        const oa = a.state.order ?? Number.POSITIVE_INFINITY;
        const ob = b.state.order ?? Number.POSITIVE_INFINITY;
        if (oa !== ob) return oa - ob;
        if (a.y !== b.y) return a.y - b.y;
        return a.id.localeCompare(b.id);
      });
  }

  /**
   * Returns OUTPUT nodes sorted consistently (by explicit `order` state, then Y coordinate, then ID).
   * @returns {CircuitNode[]}
   */
  getOutputNodes() {
    return [...this.nodes.values()]
      .filter((n) => n.type === NODE_TYPES.OUTPUT)
      .sort((a, b) => {
        const oa = a.state.order ?? Number.POSITIVE_INFINITY;
        const ob = b.state.order ?? Number.POSITIVE_INFINITY;
        if (oa !== ob) return oa - ob;
        if (a.y !== b.y) return a.y - b.y;
        return a.id.localeCompare(b.id);
      });
  }

  /**
   * Serializes the entire circuit graph into a clean JSON-compatible object.
   * Excludes transient `_instanceGraph` caches on Custom IC nodes.
   * @returns {{ allowCycles: boolean, nodes: Array<any>, wires: Array<any> }}
   */
  toJSON() {
    const nodes = [];
    for (const node of this.nodes.values()) {
      const cleanState = {};
      for (const [k, v] of Object.entries(node.state || {})) {
        if (!k.startsWith('_')) {
          cleanState[k] = structuredClone(v);
        }
      }
      nodes.push({
        id: node.id,
        type: node.type,
        label: node.label,
        x: Math.round(node.x * 100) / 100,
        y: Math.round(node.y * 100) / 100,
        locked: node.locked,
        customTypeId: node.customTypeId,
        state: cleanState,
      });
    }

    const wires = [];
    for (const wire of this.wires.values()) {
      wires.push({
        id: wire.id,
        fromNodeId: wire.fromNodeId,
        fromPinIndex: wire.fromPinIndex,
        toNodeId: wire.toNodeId,
        toPinIndex: wire.toPinIndex,
      });
    }

    return {
      allowCycles: this.allowCycles,
      nodes,
      wires,
    };
  }

  /**
   * Reconstructs a `CircuitGraph` from serialized JSON data safely,
   * skipping malformed or dangling wires without crashing.
   *
   * @param {any} data
   * @param {{ allowCycles?: boolean, customICRegistry?: Map<string, any>|Record<string, any> }} [options={}]
   * @returns {CircuitGraph}
   */
  static fromJSON(data, options = {}) {
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid circuit JSON data.');
    }

    const allowCycles =
      options.allowCycles !== undefined
        ? Boolean(options.allowCycles)
        : Boolean(data.allowCycles);

    const graph = new CircuitGraph({
      allowCycles,
      customICRegistry: options.customICRegistry,
    });

    if (Array.isArray(data.nodes)) {
      for (const rawNode of data.nodes) {
        if (!rawNode || typeof rawNode.type !== 'string') continue;
        if (
          rawNode.type === NODE_TYPES.CUSTOM_IC &&
          (!rawNode.customTypeId || !graph.customICRegistry.has(rawNode.customTypeId))
        ) {
          // Skip missing Custom IC definitions gracefully instead of crashing whole app
          continue;
        }
        graph.addNode({
          id: rawNode.id,
          type: rawNode.type,
          label: rawNode.label,
          x: rawNode.x,
          y: rawNode.y,
          locked: rawNode.locked,
          customTypeId: rawNode.customTypeId,
          state: rawNode.state,
        });
      }
    }

    if (Array.isArray(data.wires)) {
      for (const rawWire of data.wires) {
        if (!rawWire) continue;
        graph.addWire(
          rawWire.fromNodeId,
          rawWire.fromPinIndex,
          rawWire.toNodeId,
          rawWire.toPinIndex,
          rawWire.id
        );
      }
    }

    graph.analyzeTopology();
    return graph;
  }
}
