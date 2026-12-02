import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installMockBrowserEnv } from './dom-harness.mjs';
import {
  parseCustomLevelSpec,
  encodeCustomLevelToUrl,
  decodeCustomLevelFromHash,
} from '../js/ui/editor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexHtmlPath = path.resolve(__dirname, '../index.html');

test('Phase 3: Reusable Custom IC UI, Live 7-Segment LED, Sequential Clock, Sandbox & URL Custom Levels', async () => {
  const env = installMockBrowserEnv(indexHtmlPath);
  await import('../js/main.js');
  env.window.dispatchEvent({ type: 'DOMContentLoaded' });
  const app = env.window.__DLGP_APP__;

  // 1. Solve Level 2-1 (Half Adder), package as Custom IC "HALF_ADD" via Victory Modal, reuse on Level 2-2!
  app.loadCampaignLevel('2-1');
  env.document.getElementById('btn-load-sample').click();
  env.document.getElementById('btn-run-instant').click();

  const icInput = env.document.getElementById('ic-package-name');
  icInput.value = 'HALF_ADD';
  env.document.getElementById('btn-save-victory-ic').click();

  assert.equal(app.storage.data.customICs.length, 1);
  assert.equal(app.storage.data.customICs[0].name, 'HALF_ADD');

  // Switch to Level 2-2 (Full Adder) -> verify HALF_ADD chip button appears in toolbar palette!
  app.loadCampaignLevel('2-2');
  const icPaletteBtn = env.document.querySelector('[data-spawn-type="CUSTOM_IC"]');
  assert.ok(icPaletteBtn, 'Saved Custom IC appears in toolbar palette');
  icPaletteBtn.click(); // Spawn 1st HALF_ADD
  icPaletteBtn.click(); // Spawn 2nd HALF_ADD
  const customNodesOnBoard = [...app.graph.nodes.values()].filter(
    (n) => n.type === 'CUSTOM_IC'
  );
  assert.equal(customNodesOnBoard.length, 2, 'Spawned 2 reusable HALF_ADD chips onto board');

  // 2. Stage 3 Level 3-4: Live 7-Segment Display lighting up digits 0, 1, 2, 3
  app.loadCampaignLevel('3-4');
  env.document.getElementById('btn-load-sample').click();

  // Select [0, 0] -> Digit '0' (6 segments lit: a,b,c,d,e,f)
  app.applyTruthRowInputs([0, 0], 0);
  let litSegs = app.canvas.svg.querySelectorAll('.seg-poly.is-lit');
  assert.equal(litSegs.length, 6, 'Digit 0 lights 6 segments on 7-seg LED');

  // Select [0, 1] -> Digit '1' (2 segments lit: b,c)
  app.applyTruthRowInputs([0, 1], 1);
  litSegs = app.canvas.svg.querySelectorAll('.seg-poly.is-lit');
  assert.equal(litSegs.length, 2, 'Digit 1 lights 2 segments on 7-seg LED');

  // Select [1, 0] -> Digit '2' (5 segments lit: a,b,d,e,g)
  app.applyTruthRowInputs([1, 0], 2);
  litSegs = app.canvas.svg.querySelectorAll('.seg-poly.is-lit');
  assert.equal(litSegs.length, 5, 'Digit 2 lights 5 segments on 7-seg LED');

  env.document.getElementById('btn-run-instant').click();
  assert.equal(app.storage.data.progress['3-4']?.optimal, true);

  // 3. Stage 4 Sequential Circuits & Live Clock Pulse (4-1 SR Latch, 4-2 DFF, 4-3 Register)
  for (const lid of ['3-1', '3-2', '3-3', '4-1', '4-2', '4-3']) {
    app.loadCampaignLevel(lid);
    env.document.getElementById('btn-load-sample').click();
    env.document.getElementById('btn-run-instant').click();
    assert.equal(
      app.storage.data.progress[lid]?.optimal,
      true,
      `Stage 3/4 Level ${lid} passed optimally`
    );
  }

  // Interactive Clock ticking on 4-3 (1-Bit Register):
  app.loadCampaignLevel('4-3');
  env.document.getElementById('btn-load-sample').click();
  // Set DATA=1, LOAD=1 while CLK=0 -> Q should still be 0 before clock rising edge
  app.graph.nodes.get('in_DATA').state.value = 1;
  app.graph.nodes.get('in_DATA').outputs[0].value = 1;
  app.graph.nodes.get('in_LOAD').state.value = 1;
  app.graph.nodes.get('in_LOAD').outputs[0].value = 1;
  app.graph.nodes.get('in_CLK').state.value = 0;
  app.graph.nodes.get('in_CLK').outputs[0].value = 0;
  app._simulateLiveBoard();
  assert.equal(app.graph.nodes.get('out_Q').state.value, 0);

  // Click "Xung 1 bước" (CLK: 0 -> 1 rising edge!) -> Q latches 1!
  env.document.getElementById('btn-clock-tick').click();
  assert.equal(app.graph.nodes.get('out_Q').state.value, 1, 'Rising clock pulse latched DATA=1 into Q');

  // 4. Sandbox Mode + Standalone 7-SEG + Packaging Sandbox IC
  env.document.getElementById('btn-mode-sandbox').click();
  assert.equal(app.mode, 'sandbox');
  app.spawnComponent({ type: 'SEVEN_SEG' });
  assert.equal(
    [...app.graph.nodes.values()].some((n) => n.type === 'SEVEN_SEG'),
    true,
    'Standalone SEVEN_SEG node spawned in Sandbox'
  );
  app.connectWire('sb_inA', 0, 'sb_outY', 0);
  env.document.getElementById('sandbox-ic-name').value = 'BUF_IC';
  env.document.getElementById('btn-confirm-sandbox-ic').click();
  assert.equal(
    app.storage.data.customICs.some((ic) => ic.name === 'BUF_IC'),
    true,
    'Packaged Custom IC from Sandbox board'
  );

  // 5. Custom Level Creator & URL Hash Sharing (#level=...)
  const spec = parseCustomLevelSpec({
    title: 'Cổng Đa Số 3 Ngõ Vào',
    inputsText: 'A, B, C',
    outputsText: 'MAJ',
    par: 5,
    tableText: `
      0 0 0 -> 0
      0 0 1 -> 0
      0 1 0 -> 0
      0 1 1 -> 1
      1 0 0 -> 0
      1 0 1 -> 1
      1 1 0 -> 1
      1 1 1 -> 1
    `,
  });
  assert.equal(spec.ok, true);

  const shareUrl = encodeCustomLevelToUrl(
    spec.level,
    'https://user.github.io/logic-gate-puzzle/'
  );
  assert.ok(shareUrl.includes('#level='));

  const hashPart = shareUrl.slice(shareUrl.indexOf('#'));
  const decodedLv = decodeCustomLevelFromHash(hashPart);
  assert.ok(decodedLv);
  assert.equal(decodedLv.title, 'Cổng Đa Số 3 Ngõ Vào');
  assert.deepEqual(decodedLv.inputs, ['A', 'B', 'C']);
  assert.equal(decodedLv.truthTable.length, 8);

  // Trigger loading via URL hashchange!
  env.location.hash = hashPart;
  await env.window.dispatchEvent({ type: 'hashchange' });
  assert.equal(app.mode, 'custom_level');
  assert.equal(app.currentLevel.title, 'Cổng Đa Số 3 Ngõ Vào');

  // Also test interactive DOM modal buttons (#btn-open-level-creator, #btn-generate-empty-tt, #btn-build-custom-url, #btn-play-custom-level)
  env.document.getElementById('btn-open-level-creator').click();
  assert.equal(env.document.getElementById('modal-editor').classList.contains('is-hidden'), false);
  env.document.getElementById('custom-lv-title').value = 'Cổng Tùy Chỉnh UI';
  env.document.getElementById('custom-lv-inputs').value = 'X, Y';
  env.document.getElementById('custom-lv-outputs').value = 'Z';
  env.document.getElementById('btn-generate-empty-tt').click();
  assert.equal(env.document.getElementById('custom-lv-table').value.split('\n').length, 4);
  env.document.getElementById('btn-build-custom-url').click();
  assert.match(env.document.getElementById('custom-lv-share-url').value, /#level=/);
  env.document.getElementById('btn-play-custom-level').click();
  assert.equal(env.document.getElementById('modal-editor').classList.contains('is-hidden'), true);
  assert.equal(app.currentLevel.title, 'Cổng Tùy Chỉnh UI');
});
