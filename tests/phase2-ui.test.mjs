import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installMockBrowserEnv } from './dom-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexHtmlPath = path.resolve(__dirname, '../index.html');

test('Phase 2 End-to-End UI: IEEE SVG rendering, Bezier wires, Undo/Redo, Cycle UI Lock, Stages 1 & 2', async () => {
  const env = installMockBrowserEnv(indexHtmlPath);

  // Import main.js after browser globals are installed
  await import('../js/main.js');
  env.window.dispatchEvent({ type: 'DOMContentLoaded' });

  const app = env.window.__DLGP_APP__;
  assert.ok(app, 'LogicGatePuzzleApp should initialize on DOMContentLoaded');
  assert.equal(app.currentLevel.id, '1-1');

  // 1. Verify initial Level 1-1 SVG nodes & >=44px pin hit circles
  const hitCircles = app.canvas.svg.querySelectorAll('.pin-hit-target');
  assert.equal(hitCircles.length, 2, 'Level 1-1 starts with 1 INPUT out-pin and 1 OUTPUT in-pin');
  assert.ok(
    Number(hitCircles[0].getAttribute('r')) >= 22,
    'Pin hit circle radius >= 22 => >= 44x44px touch box'
  );

  // 2. Spawn NAND gate via palette button click, wire NOT gate, test Undo & Redo
  const nandPaletteBtn = env.document.querySelector('[data-spawn-type="NAND"]');
  assert.ok(nandPaletteBtn, 'NAND gate button rendered in palette');
  nandPaletteBtn.click();

  const spawnedNodes = [...app.graph.nodes.values()].filter((n) => n.type === 'NAND');
  assert.equal(spawnedNodes.length, 1);
  const nandNode = spawnedNodes[0];

  // Connect A -> NAND.in0, A -> NAND.in1, NAND.out0 -> Y via PointerController Tap-to-Wire!
  const pinA = app.canvas.getPinWorldPosition(app.graph.nodes.get('in_A'), 'out', 0);
  const pinNandIn0 = app.canvas.getPinWorldPosition(nandNode, 'in', 0);
  const screenA = app.canvas.worldToLocalScreen(pinA.x, pinA.y);
  const screenNandIn0 = app.canvas.worldToLocalScreen(pinNandIn0.x, pinNandIn0.y);

  // Tap source pin A
  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 1,
    button: 0,
    clientX: screenA.x,
    clientY: screenA.y,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointerup',
    pointerId: 1,
    button: 0,
    clientX: screenA.x,
    clientY: screenA.y,
    target: app.canvas.svg,
  });
  assert.ok(app.pointer.tapWireSource, 'Quick tap on pin enters Tap-to-Wire mode');
  assert.equal(
    env.document.getElementById('banner-wire-mode').classList.contains('is-hidden'),
    false,
    'Tap-to-wire helper banner becomes visible'
  );

  // Tap target pin NAND.in0 -> completes Bezier wire!
  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 1,
    button: 0,
    clientX: screenNandIn0.x,
    clientY: screenNandIn0.y,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointerup',
    pointerId: 1,
    button: 0,
    clientX: screenNandIn0.x,
    clientY: screenNandIn0.y,
    target: app.canvas.svg,
  });
  assert.equal(app.graph.wires.size, 1, 'Tap-to-wire created wire');

  // Wire remaining 2 connections
  app.connectWire('in_A', 0, nandNode.id, 1);
  app.connectWire(nandNode.id, 0, 'out_Y', 0);
  assert.equal(app.graph.wires.size, 3);

  // Verify Cubic Bezier SVG path (`C ...`) is rendered
  const bezierPaths = app.canvas.svg.querySelectorAll('.wire-base-path');
  assert.equal(bezierPaths.length, 3);
  assert.match(bezierPaths[0].getAttribute('d'), /^M .* C .*/);

  // Test Undo & Redo
  assert.equal(app.history.canUndo(), true);
  env.document.getElementById('btn-undo').click();
  assert.equal(app.graph.wires.size, 2, 'Undo removed last wire');
  assert.equal(app.history.canRedo(), true);
  env.document.getElementById('btn-redo').click();
  assert.equal(app.graph.wires.size, 3, 'Redo restored wire');

  // Run Instant Evaluation on Level 1-1 -> Victory Modal opens!
  env.document.getElementById('btn-run-instant').click();
  assert.equal(
    env.document.getElementById('modal-victory').classList.contains('is-hidden'),
    false,
    'Victory modal opens upon passing Level 1-1'
  );
  assert.equal(app.storage.data.progress['1-1'].optimal, true);

  // 3. Test Combinational Cycle Warning + Locking Run Button on Stage 2 (Level 2-1 Half Adder)
  app.loadCampaignLevel('2-1');
  app.spawnComponent({ type: 'XOR' });
  const xorNode = [...app.graph.nodes.values()].find((n) => n.type === 'XOR');
  // Self-loop XOR.out0 -> XOR.in0
  app.connectWire(xorNode.id, 0, xorNode.id, 0);
  assert.equal(
    env.document.getElementById('banner-cycle-warning').classList.contains('is-hidden'),
    false,
    'Cycle warning banner is visible when combinational cycle exists'
  );
  assert.equal(
    env.document.getElementById('btn-run-instant').disabled,
    true,
    'Run button is locked when combinational cycle exists'
  );
  const redWires = app.canvas.svg.querySelectorAll('.wire-group.is-cycle-error');
  assert.equal(redWires.length, 1, 'Violating cycle wire is highlighted red');

  // 4. Test all Stage 1 (1-1..1-5) and Stage 2 (2-1..2-4) levels end-to-end in UI!
  for (const lid of ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '2-2', '2-3', '2-4']) {
    app.loadCampaignLevel(lid);
    env.document.getElementById('btn-load-sample').click();
    env.document.getElementById('btn-run-instant').click();
    assert.equal(
      app.storage.data.progress[lid]?.optimal,
      true,
      `Level ${lid} passed optimally through UI controller`
    );
  }
});
