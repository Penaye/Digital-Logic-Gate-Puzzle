import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { NODE_TYPES } from '../js/engine/gates.js';
import { CircuitGraph } from '../js/engine/graph.js';
import {
  createCustomICDefinition,
  inspectSubcircuitHierarchy,
} from '../js/engine/subcircuit.js';
import { evaluateCircuit } from '../js/engine/evaluator.js';
import { getLevelById, createGraphForLevel } from '../js/data/levels.js';
import { decodeSyncPayload } from '../js/sync/crossDeviceSync.js';
import { decodeCustomLevelFromHash } from '../js/ui/editor.js';
import { installMockBrowserEnv } from './dom-harness.mjs';
import { LogicGatePuzzleApp } from '../js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const indexHtmlPath = path.resolve(projectRoot, 'index.html');

test('Edge Case 1: Unconnected / Floating pins never falsely pass 0-expected rows & report diagnostics', () => {
  // Level 1-2 (AND Gate): Row 0 expects Y = 0! Leaving Y unconnected (null) MUST FAIL!
  const levelAnd = getLevelById('1-2');
  const emptyBoard = createGraphForLevel(levelAnd);

  const resEmpty = evaluateCircuit(emptyBoard, levelAnd);
  assert.equal(resEmpty.passed, false, 'Unconnected output must NOT pass expected 0');
  assert.equal(resEmpty.failedRowIndex, 0);
  assert.equal(resEmpty.failedRow.hasFloatingOutput, true);
  assert.ok(
    resEmpty.unconnectedWarnings.some((w) => w.nodeId === 'out_Y'),
    'Diagnostic flags unconnected output pin'
  );

  // Half-wired gate: connect A -> NAND1:in0, leave NAND1:in1 unconnected!
  const levelNot = getLevelById('1-1');
  const halfWired = createGraphForLevel(levelNot);
  const g1 = halfWired.addNode({ id: 'half_nand', type: NODE_TYPES.NAND });
  halfWired.addWire('in_A', 0, g1.id, 0);
  halfWired.addWire(g1.id, 0, 'out_Y', 0);

  const resHalf = evaluateCircuit(halfWired, levelNot);
  assert.equal(resHalf.passed, false, 'Half-wired NAND fails on row A=1 (NAND(1, null) = null != 0)');
  assert.equal(resHalf.failedRowIndex, 1);
  assert.ok(
    resHalf.unconnectedWarnings.some((w) => w.nodeId === 'half_nand' && w.pinIndex === 1),
    'Diagnostic flags exact unconnected pin #1 on half_nand'
  );
});

test('Edge Case 2: Deleting a gate while actively dragging a wire or in Tap-to-Wire mode never crashes or leaves ghost wires', async () => {
  const env = installMockBrowserEnv(indexHtmlPath);
  const app = new LogicGatePuzzleApp();
  await app.init();

  app.loadCampaignLevel('1-1');
  app.spawnComponent({ type: NODE_TYPES.NAND }, { x: 350, y: 220 });
  const spawnedGate = [...app.graph.nodes.values()].find((n) => n.type === NODE_TYPES.NAND);
  assert.ok(spawnedGate);

  // Select the gate and begin dragging a wire from its output pin
  app.canvas.selectedNodeId = spawnedGate.id;
  const outPinWorld = app.canvas.getPinWorldPosition(spawnedGate, 'out', 0);
  const outPinScreen = app.canvas.worldToLocalScreen(outPinWorld.x, outPinWorld.y);

  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 1,
    button: 0,
    clientX: outPinScreen.x,
    clientY: outPinScreen.y,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointermove',
    pointerId: 1,
    clientX: outPinScreen.x + 80,
    clientY: outPinScreen.y + 10,
    target: app.canvas.svg,
  });

  assert.equal(
    app.canvas.previewLayer.children.length,
    1,
    'Preview Bezier wire is visible mid-drag'
  );

  // User presses Delete (or clicks Trash) WHILE still holding pointer down!
  app.canvas.selectedNodeId = spawnedGate.id;
  app.deleteSelected();

  assert.equal(app.graph.nodes.has(spawnedGate.id), false, 'Gate deleted cleanly');
  assert.equal(
    app.canvas.previewLayer.children.length,
    0,
    'Ghost preview wire immediately cleaned up'
  );

  // Subsequent pointermove & pointerup from the still-held mouse/finger MUST NOT throw!
  assert.doesNotThrow(() => {
    app.canvas.svg.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: outPinScreen.x + 140,
      clientY: outPinScreen.y + 20,
      target: app.canvas.svg,
    });
    app.canvas.svg.dispatchEvent({
      type: 'pointerup',
      pointerId: 1,
      clientX: outPinScreen.x + 140,
      clientY: outPinScreen.y + 20,
      target: app.canvas.svg,
    });
  });

  // Also test Tap-to-Wire mode where source gate is deleted before second tap
  app.spawnComponent({ type: NODE_TYPES.NAND }, { x: 350, y: 220 });
  const gate2 = [...app.graph.nodes.values()].find((n) => n.type === NODE_TYPES.NAND);
  const g2Pos = app.canvas.worldToLocalScreen(
    ...Object.values(app.canvas.getPinWorldPosition(gate2, 'out', 0))
  );
  // Tap once to arm Tap-to-Wire
  app.canvas.svg.dispatchEvent({ type: 'pointerdown', pointerId: 2, button: 0, clientX: g2Pos.x, clientY: g2Pos.y, target: app.canvas.svg });
  app.canvas.svg.dispatchEvent({ type: 'pointerup', pointerId: 2, button: 0, clientX: g2Pos.x, clientY: g2Pos.y, target: app.canvas.svg });
  assert.ok(app.pointer.tapWireSource, 'Tap-to-wire armed');

  app.deleteNode(gate2.id);
  assert.equal(app.pointer.tapWireSource, null, 'Tap-to-wire disarmed on source deletion');
});

test('Edge Case 3: Cycles inside Custom ICs (1-level, 2-level nested, and mutual recursion)', () => {
  const registry = new Map();

  // 3A. Build SR_LATCH (has internal NOR feedback loop)
  const srGraph = createGraphForLevel(getLevelById('4-1'), { useSample: true });
  const srPkg = createCustomICDefinition({
    graph: srGraph,
    name: 'SR_LATCH',
    id: 'ic_sr',
  });
  assert.equal(srPkg.ok, true);
  assert.equal(srPkg.icDefinition.containsCycle, true);
  registry.set('ic_sr', srPkg.icDefinition);

  // 3B. Wrap SR_LATCH inside an outer seemingly-acyclic wrapper IC "OUTER_WRAP"
  const outerGraph = new CircuitGraph({ allowCycles: true, customICRegistry: registry });
  outerGraph.addNode({ id: 'in_S', type: NODE_TYPES.INPUT, label: 'S' });
  outerGraph.addNode({ id: 'in_R', type: NODE_TYPES.INPUT, label: 'R' });
  const innerChip = outerGraph.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_sr' });
  outerGraph.addNode({ id: 'out_Q', type: NODE_TYPES.OUTPUT, label: 'Q' });
  outerGraph.addWire('in_S', 0, innerChip.id, 0);
  outerGraph.addWire('in_R', 0, innerChip.id, 1);
  outerGraph.addWire(innerChip.id, 0, 'out_Q', 0);

  const outerPkg = createCustomICDefinition({
    graph: outerGraph,
    name: 'OUTER_WRAP',
    id: 'ic_outer',
  });
  assert.equal(outerPkg.ok, true);
  assert.equal(
    outerPkg.icDefinition.containsCycle,
    true,
    '2-level nested Custom IC inherits containsCycle = true'
  );
  registry.set('ic_outer', outerPkg.icDefinition);

  // Place OUTER_WRAP on combinational level 2-1 -> MUST block evaluation with CYCLE_DETECTED!
  const combGraph = createGraphForLevel(getLevelById('2-1'), { customICRegistry: registry });
  const placedOuter = combGraph.addNode({ type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_outer' });
  combGraph.addWire('in_A', 0, placedOuter.id, 0);
  combGraph.addWire('in_B', 0, placedOuter.id, 1);
  combGraph.addWire(placedOuter.id, 0, 'out_SUM', 0);

  const evalRes = evaluateCircuit(combGraph, getLevelById('2-1'));
  assert.equal(evalRes.passed, false);
  assert.equal(evalRes.blockedByCycle, true);
  assert.equal(evalRes.errorCode, 'CYCLE_DETECTED');

  // 3C. Maliciously tampered mutual recursion: IC_ALPHA -> IC_BETA -> IC_ALPHA
  registry.set('ic_alpha', {
    id: 'ic_alpha',
    name: 'ALPHA',
    inputNames: ['A'],
    outputNames: ['Y'],
    graphData: {
      nodes: [{ id: 'n1', type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_beta' }],
      wires: [],
    },
  });
  registry.set('ic_beta', {
    id: 'ic_beta',
    name: 'BETA',
    inputNames: ['A'],
    outputNames: ['Y'],
    graphData: {
      nodes: [{ id: 'n2', type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_alpha' }],
      wires: [],
    },
  });

  const corruptCheck = inspectSubcircuitHierarchy(
    { nodes: [{ id: 'top', type: NODE_TYPES.CUSTOM_IC, customTypeId: 'ic_alpha' }], wires: [] },
    registry
  );
  assert.equal(corruptCheck.valid, false, 'Mutual IC recursion caught cleanly without stack overflow');
});

test('Edge Case 4 & 5: 100dvh + safe-area CSS verification & Corrupted Sync / Custom URL resilience', async () => {
  // Verify CSS 100dvh + 100vh fallback + touch-action: none + global .is-hidden
  const tokensCss = fs.readFileSync(path.join(projectRoot, 'css/tokens.css'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(projectRoot, 'css/layout.css'), 'utf8');

  assert.match(tokensCss, /height:\s*100vh;\s*height:\s*100dvh;/);
  assert.match(tokensCss, /env\(safe-area-inset-bottom/);
  assert.match(layoutCss, /touch-action:\s*none/);
  assert.match(layoutCss, /\.is-hidden\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // Test wide array of corrupted / truncated / garbage #sync= and #level= payloads
  const badSyncPayloads = [
    '',
    '#sync=',
    '#sync=!!!not-base64$$$',
    '#sync=z.AAAA_truncated_deflate_stream',
    '#sync=u.bm90LWpzb24tYXQtYWxs', // "not-json-at-all"
    '#sync=u.e30', // "{}" missing required progress & customICs fields
  ];

  for (const bad of badSyncPayloads) {
    const res = await decodeSyncPayload(bad);
    assert.equal(res.ok, false, `Corrupt sync payload "${bad}" must fail safely`);
  }

  const badLevelHashes = [
    '',
    '#level=',
    '#level=***bad***',
    '#level=eyJ2IjoxfQ', // incomplete JSON schema
  ];
  for (const badLv of badLevelHashes) {
    assert.equal(decodeCustomLevelFromHash(badLv), null);
  }
});
