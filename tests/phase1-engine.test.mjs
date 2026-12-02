import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NODE_TYPES,
  computeNOT,
  computeAND,
  computeNAND,
  computeOR,
  computeNOR,
  computeXOR,
  computeXNOR,
  stepDFFState,
  decodeSevenSegment,
} from '../js/engine/gates.js';
import { CircuitGraph } from '../js/engine/graph.js';
import {
  createCustomICDefinition,
  simulateGraphVector,
} from '../js/engine/subcircuit.js';
import {
  evaluateCircuit,
  createStepByStepEvaluator,
} from '../js/engine/evaluator.js';
import {
  LEVELS,
  getLevelById,
  createGraphForLevel,
} from '../js/data/levels.js';

test('Primitive Gates: Truth values & IEEE 3-state floating (null) handling', () => {
  assert.equal(computeNOT(0), 1);
  assert.equal(computeNOT(1), 0);
  assert.equal(computeNOT(null), null);

  assert.equal(computeNAND(1, 1), 0);
  assert.equal(computeNAND(1, 0), 1);
  assert.equal(computeNAND(0, null), 1, 'Controlling 0 on NAND resolves floating input to 1');
  assert.equal(computeNAND(1, null), null, 'Non-controlling 1 on NAND keeps floating null');

  assert.equal(computeAND(1, 1), 1);
  assert.equal(computeAND(0, null), 0);
  assert.equal(computeAND(1, null), null);

  assert.equal(computeOR(0, 0), 0);
  assert.equal(computeOR(1, null), 1);
  assert.equal(computeOR(0, null), null);

  assert.equal(computeNOR(0, 0), 1);
  assert.equal(computeNOR(1, null), 0);

  assert.equal(computeXOR(0, 1), 1);
  assert.equal(computeXOR(1, 1), 0);
  assert.equal(computeXOR(1, null), null);

  assert.equal(computeXNOR(1, 1), 1);
  assert.equal(computeXNOR(0, 1), 0);

  // Rising-edge D Flip-Flop transitions
  let dff = { q: 0, prevClk: 0 };
  let step = stepDFFState([1, 0], dff);
  assert.equal(step.outputs[0], 0, 'Hold when CLK stays 0');
  step = stepDFFState([1, 1], step.nextState);
  assert.equal(step.outputs[0], 1, 'Latch D=1 on rising edge 0 -> 1');
  step = stepDFFState([0, 1], step.nextState);
  assert.equal(step.outputs[0], 1, 'Ignore D change while CLK stays 1');
  step = stepDFFState([0, 0], step.nextState);
  assert.equal(step.outputs[0], 1, 'Ignore falling edge 1 -> 0');
  step = stepDFFState([0, 1], step.nextState);
  assert.equal(step.outputs[0], 0, 'Latch D=0 on next rising edge 0 -> 1');

  assert.equal(decodeSevenSegment([1, 1, 1, 1, 1, 1, 0]), '0');
  assert.equal(decodeSevenSegment([1, 1, 0, 1, 1, 0, 1]), '2');
});

test('Kahn Topological Sort & Cycle Detection: Pin rules and exact closed-loop wire flagging', () => {
  const graph = new CircuitGraph({ allowCycles: false });
  const inA = graph.addNode({ id: 'A', type: NODE_TYPES.INPUT, label: 'A' });
  const g1 = graph.addNode({ id: 'G1', type: NODE_TYPES.NAND });
  const g2 = graph.addNode({ id: 'G2', type: NODE_TYPES.NAND });
  const outY = graph.addNode({ id: 'Y', type: NODE_TYPES.OUTPUT, label: 'Y' });

  // Output fan-out allowed
  assert.equal(graph.addWire(inA.id, 0, g1.id, 0).ok, true);
  assert.equal(graph.addWire(inA.id, 0, g2.id, 1).ok, true);

  // Single-driver rule on input pin enforced
  const secondDriver = graph.addWire(g2.id, 0, g1.id, 0);
  assert.equal(secondDriver.ok, false);
  assert.equal(secondDriver.code, 'INPUT_ALREADY_CONNECTED');

  assert.equal(graph.addWire(g1.id, 0, g2.id, 0).ok, true);
  assert.equal(graph.addWire(g2.id, 0, outY.id, 0).ok, true);
  assert.equal(graph.lastTopology.hasCycle, false);
  assert.equal(graph.lastTopology.order.length, 4);

  // Introduce feedback loop G2 -> G1:in[1] while G2 -> outY is a downstream tail
  const feedback = graph.addWire(g2.id, 0, g1.id, 1, 'wire_feedback');
  assert.equal(feedback.ok, true);
  assert.equal(feedback.topology.hasCycle, true);
  assert.equal(feedback.topology.isCycleViolation, true);

  // Only wires inside the G1 <-> G2 SCC should be marked isCycleError, NOT G2 -> outY!
  assert.equal(feedback.topology.cycleWireIds.includes('wire_feedback'), true);
  const outWire = graph.getWireToInputPin(outY.id, 0);
  assert.equal(outWire.isCycleError, false, 'Downstream output wire must NOT be marked red');
});

test('Evaluator: Stops immediately at first failing row & preserves live wire states, checks Par', () => {
  const levelXor = getLevelById('1-5'); // XOR: [0,0]->0, [0,1]->1, [1,0]->1, [1,1]->0
  const wrongGraph = createGraphForLevel(levelXor);
  const nand = wrongGraph.addNode({ id: 'bad_nand', type: NODE_TYPES.NAND });
  // NAND outputs: [0,0]->1 (FAILS immediately on row #0!)
  wrongGraph.addWire('in_A', 0, nand.id, 0);
  wrongGraph.addWire('in_B', 0, nand.id, 1);
  wrongGraph.addWire(nand.id, 0, 'out_Y', 0);

  const failRes = evaluateCircuit(wrongGraph, levelXor);
  assert.equal(failRes.passed, false);
  assert.equal(failRes.failedRowIndex, 0, 'Must stop on row 0 immediately');
  assert.equal(failRes.rowResults.length, 1, 'Must not continue evaluating rows 1..3');
  assert.equal(wrongGraph.nodes.get('out_Y').state.value, 1, 'Preserves failing output signal on board');

  // Non-optimal circuit check: NOT gate built with 3 cascaded NAND inverters (Par is 1)
  const levelNot = getLevelById('1-1');
  const subOptNot = createGraphForLevel(levelNot);
  const n1 = subOptNot.addNode({ type: NODE_TYPES.NAND });
  const n2 = subOptNot.addNode({ type: NODE_TYPES.NAND });
  const n3 = subOptNot.addNode({ type: NODE_TYPES.NAND });
  subOptNot.addWire('in_A', 0, n1.id, 0);
  subOptNot.addWire('in_A', 0, n1.id, 1);
  subOptNot.addWire(n1.id, 0, n2.id, 0);
  subOptNot.addWire(n1.id, 0, n2.id, 1);
  subOptNot.addWire(n2.id, 0, n3.id, 0);
  subOptNot.addWire(n2.id, 0, n3.id, 1);
  subOptNot.addWire(n3.id, 0, 'out_Y', 0);

  const subOptRes = evaluateCircuit(subOptNot, levelNot);
  assert.equal(subOptRes.passed, true);
  assert.equal(subOptRes.isOptimal, false);
  assert.equal(subOptRes.grade, 'PASSED');
  assert.equal(subOptRes.gateStats.primitiveGateCount, 3);
});

test('Nested Custom ICs: HALF_ADD -> FULL_ADD -> 4-bit Adder (256 combinations) + hidden cycle check', () => {
  const registry = new Map();

  // 1. Package Half Adder from level 2-1 sample
  const levelHA = getLevelById('2-1');
  const graphHA = createGraphForLevel(levelHA, { useSample: true });
  const pkgHA = createCustomICDefinition({
    graph: graphHA,
    name: 'HALF_ADD',
    id: 'ic_half_add',
  });
  assert.equal(pkgHA.ok, true);
  assert.equal(pkgHA.icDefinition.primitiveGateCount, 2);
  registry.set(pkgHA.icDefinition.id, pkgHA.icDefinition);

  // 2. Build Full Adder using TWO nested HALF_ADD Custom ICs + 1 OR gate
  const levelFA = getLevelById('2-2');
  const graphFA = createGraphForLevel(levelFA, { customICRegistry: registry });
  const ha1 = graphFA.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_half_add' });
  const ha2 = graphFA.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_half_add' });
  const orCarry = graphFA.addNode({ type: NODE_TYPES.OR });

  graphFA.addWire('in_A', 0, ha1.id, 0);
  graphFA.addWire('in_B', 0, ha1.id, 1);
  graphFA.addWire(ha1.id, 0, ha2.id, 0); // SUM1 -> ha2.A
  graphFA.addWire('in_Cin', 0, ha2.id, 1);
  graphFA.addWire(ha2.id, 0, 'out_SUM', 0);
  graphFA.addWire(ha1.id, 1, orCarry.id, 0);
  graphFA.addWire(ha2.id, 1, orCarry.id, 1);
  graphFA.addWire(orCarry.id, 0, 'out_Cout', 0);

  const faRes = evaluateCircuit(graphFA, levelFA);
  assert.equal(faRes.passed, true);
  assert.equal(faRes.isOptimal, true);
  assert.equal(faRes.gateStats.primitiveGateCount, 5);

  const pkgFA = createCustomICDefinition({
    graph: graphFA,
    name: 'FULL_ADD',
    id: 'ic_full_add',
  });
  assert.equal(pkgFA.ok, true);
  assert.equal(pkgFA.icDefinition.primitiveGateCount, 5);
  registry.set(pkgFA.icDefinition.id, pkgFA.icDefinition);

  // 3. Build 4-bit Adder (Level 2-4) using 1 HALF_ADD + 3 nested FULL_ADD chips!
  const levelAdd4 = getLevelById('2-4');
  const graphAdd4 = createGraphForLevel(levelAdd4, { customICRegistry: registry });
  const bit0 = graphAdd4.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_half_add' });
  const bit1 = graphAdd4.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_full_add' });
  const bit2 = graphAdd4.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_full_add' });
  const bit3 = graphAdd4.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_full_add' });

  graphAdd4.addWire('in_A0', 0, bit0.id, 0);
  graphAdd4.addWire('in_B0', 0, bit0.id, 1);
  graphAdd4.addWire(bit0.id, 0, 'out_S0', 0);

  const stages = [
    { bit: 1, chip: bit1, prevCarryNode: bit0, prevCarryPin: 1 },
    { bit: 2, chip: bit2, prevCarryNode: bit1, prevCarryPin: 1 },
    { bit: 3, chip: bit3, prevCarryNode: bit2, prevCarryPin: 1 },
  ];
  for (const st of stages) {
    graphAdd4.addWire(`in_A${st.bit}`, 0, st.chip.id, 0);
    graphAdd4.addWire(`in_B${st.bit}`, 0, st.chip.id, 1);
    graphAdd4.addWire(st.prevCarryNode.id, st.prevCarryPin, st.chip.id, 2);
    graphAdd4.addWire(st.chip.id, 0, `out_S${st.bit}`, 0);
  }
  graphAdd4.addWire(bit3.id, 1, 'out_Cout', 0);

  const add4Res = evaluateCircuit(graphAdd4, levelAdd4);
  assert.equal(add4Res.passed, true, 'All 256 combinations of 4-bit Adder must pass');
  assert.equal(add4Res.totalRows, 256);
  assert.equal(add4Res.gateStats.componentCount, 4, 'Only 4 IC packages on board');
  assert.equal(add4Res.gateStats.primitiveGateCount, 17, 'Expands recursively to 17 primitive gates');
  assert.equal(add4Res.isOptimal, true);

  // 4. Package cyclic SR_LATCH and verify placing it inside a combinational level triggers cycle violation!
  const levelSR = getLevelById('4-1');
  const graphSR = createGraphForLevel(levelSR, { useSample: true });
  const pkgSR = createCustomICDefinition({
    graph: graphSR,
    name: 'SR_LATCH',
    id: 'ic_sr_latch',
  });
  assert.equal(pkgSR.ok, true);
  assert.equal(pkgSR.icDefinition.containsCycle, true);
  registry.set('ic_sr_latch', pkgSR.icDefinition);

  const combBoard = createGraphForLevel(getLevelById('2-1'), { customICRegistry: registry });
  combBoard.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_sr_latch' });
  const cyclicCheck = evaluateCircuit(combBoard, getLevelById('2-1'));
  assert.equal(cyclicCheck.passed, false);
  assert.equal(cyclicCheck.blockedByCycle, true);
});

test('Campaign Integrity: All 16 levels across 4 stages pass 100% and achieve Optimal Par', () => {
  assert.ok(LEVELS.length >= 13, `Expected >12 levels, got ${LEVELS.length}`);

  for (const level of LEVELS) {
    const sampleGraph = createGraphForLevel(level, { useSample: true });
    const result = evaluateCircuit(sampleGraph, level);
    assert.equal(
      result.passed,
      true,
      `Level ${level.id} (${level.title}) sample circuit failed: ${result.message}`
    );
    assert.equal(
      result.isOptimal,
      true,
      `Level ${level.id} (${level.title}) exceeded Par (${result.gateStats.primitiveGateCount} > ${level.par})`
    );
  }

  // Also test Step-by-Step generator on Level 3-4 (7-Segment) and Level 4-2 (Master-Slave DFF)
  for (const lid of ['3-4', '4-2']) {
    const lv = getLevelById(lid);
    const g = createGraphForLevel(lv, { useSample: true });
    const gen = createStepByStepEvaluator(g, lv);
    let stepCount = 0;
    let cur = gen.next();
    while (!cur.done) {
      stepCount++;
      cur = gen.next();
    }
    assert.ok(stepCount > 0);
    assert.equal(cur.value.passed, true, `Step-by-step evaluation failed on ${lid}`);
  }
});
