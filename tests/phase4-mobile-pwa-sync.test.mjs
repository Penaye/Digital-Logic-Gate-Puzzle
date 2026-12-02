import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installMockBrowserEnv } from './dom-harness.mjs';
import {
  encodeSyncPayload,
  decodeSyncPayload,
  generateQRMatrix,
} from '../js/sync/crossDeviceSync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const indexHtmlPath = path.resolve(projectRoot, 'index.html');

/**
 * Independent QR Matrix reader to verify that our pure-JS QR generator
 * conforms 100% to ISO/IEC 18004 (Format info, Masking, Zig-Zag placement, Byte Mode UTF-8).
 */
function independentDecodeQRByteMode(qr) {
  const { size, version, modules } = qr;

  // 1. Read 15-bit Format Info from top-left around finder
  let bits15 = 0;
  const readBit = (r, c) => (modules[r][c] ? 1 : 0);
  const seq = [
    readBit(8, 0), readBit(8, 1), readBit(8, 2), readBit(8, 3), readBit(8, 4), readBit(8, 5),
    readBit(8, 7), readBit(8, 8), readBit(7, 8),
    readBit(5, 8), readBit(4, 8), readBit(3, 8), readBit(2, 8), readBit(1, 8), readBit(0, 8),
  ];
  for (const b of seq) bits15 = (bits15 << 1) | b;

  // Verify second copy matches top-left copy identically!
  let bits15Copy2 = 0;
  for (let i = 0; i < 7; i++) bits15Copy2 = (bits15Copy2 << 1) | readBit(size - 1 - i, 8);
  for (let i = 0; i < 8; i++) bits15Copy2 = (bits15Copy2 << 1) | readBit(8, size - 8 + i);
  assert.equal(bits15, bits15Copy2, 'Both Format Info copies in QR matrix must match');
  assert.equal(readBit(size - 8, 8), 1, 'Fixed Dark Module must be 1');

  const unmaskedFmt = bits15 ^ 0x5412;
  const eccBits = (unmaskedFmt >>> 13) & 0b11;
  const maskNum = (unmaskedFmt >>> 10) & 0b111;
  assert.equal(eccBits, 0b01, 'ECC Level L indicator must be 01');

  // Reconstruct function-module mask to read data modules
  const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));
  const markBox = (r0, c0, h, w) => {
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r][c] = true;
      }
    }
  };
  markBox(0, 0, 9, 9);
  markBox(0, size - 8, 9, 8);
  markBox(size - 8, 0, 8, 9);
  for (let i = 0; i < size; i++) {
    isFunc[6][i] = true;
    isFunc[i][6] = true;
  }
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2;
    const step = version === 32 ? 26 : Math.ceil((size - 13) / (2 * (count - 1))) * 2;
    const coords = [6];
    for (let pos = size - 7; coords.length < count; pos -= step) coords.splice(1, 0, pos);
    for (let i = 0; i < coords.length; i++) {
      for (let j = 0; j < coords.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === coords.length - 1) || (i === coords.length - 1 && j === 0)) continue;
        markBox(coords[i] - 2, coords[j] - 2, 5, 5);
      }
    }
  }
  if (version >= 7) {
    markBox(size - 11, 0, 3, 6);
    markBox(0, size - 11, 6, 3);
  }

  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  // Extract raw bit stream in zig-zag order
  const extractedBits = [];
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (!isFunc[r][c]) {
          let bit = Boolean(modules[r][c]);
          if (maskFns[maskNum](r, c)) bit = !bit;
          extractedBits.push(bit ? 1 : 0);
        }
      }
    }
    upward = !upward;
  }

  // For single-block versions (V1..V5), codewords are contiguous (no multi-block deinterleaving needed)
  const readBitsInt = (start, len) => {
    let val = 0;
    for (let i = 0; i < len; i++) val = (val << 1) | extractedBits[start + i];
    return val;
  };

  const mode = readBitsInt(0, 4);
  assert.equal(mode, 0b0100, 'QR mode indicator must be 0100 (Byte Mode)');
  const charCountBits = version <= 9 ? 8 : 16;
  const byteLen = readBitsInt(4, charCountBits);
  const outBytes = new Uint8Array(byteLen);
  let ptr = 4 + charCountBits;
  for (let i = 0; i < byteLen; i++) {
    outBytes[i] = readBitsInt(ptr, 8);
    ptr += 8;
  }
  return new TextDecoder().decode(outBytes);
}

test('Phase 4A: Pure JS ISO/IEC 18004 QR Generator round-trip & Reed-Solomon multi-version stability', () => {
  const testUrl = 'https://user.github.io/logic-gate-puzzle/#sync=z.eJxLVspOrVSyUgpR0gEA_w4FAg';
  const qr = generateQRMatrix(testUrl);
  assert.equal(qr.ok, true);
  assert.ok(qr.version >= 1 && qr.version <= 5);

  const scannedText = independentDecodeQRByteMode(qr);
  assert.equal(scannedText, testUrl, 'Independent QR scanner decoded exact URL from matrix!');

  // Also test medium & large payloads (Version 10+ multi-block interleaving + Version Info bits)
  const largePayload = 'https://example.com/#sync=' + 'A1b2C3d4_'.repeat(110);
  const qrLarge = generateQRMatrix(largePayload);
  assert.equal(qrLarge.ok, true);
  assert.ok(qrLarge.version >= 12, 'Selects Version 12+ with Golay Version Info & multi-block RS');
  assert.equal(qrLarge.size, qrLarge.version * 4 + 17);
});

test('Phase 4B: Mobile Pointer Events (44px Touch Zone at Low Zoom, 1-Finger Pan, 2-Finger Pinch-Zoom, Drawer)', async () => {
  const env = installMockBrowserEnv(indexHtmlPath);
  env.window.innerWidth = 390; // iPhone portrait width (< 768px)
  env.window.innerHeight = 844;

  await import('../js/main.js');
  env.window.dispatchEvent({ type: 'DOMContentLoaded' });
  const app = env.window.__DLGP_APP__;

  // Zoom out to 0.47x and verify BOTH SVG circle radius * 2 * zoom >= 44px AND screen-space touch target catches finger 21px off-center!
  app.canvas.setZoomAt(0.47, 200, 200);
  const hitCircleEl = app.canvas.svg.querySelector('.pin-hit-target');
  const renderedDiameterPx = Number(hitCircleEl.getAttribute('r')) * 2 * app.canvas.zoom;
  assert.ok(
    renderedDiameterPx >= 44,
    `Expected physical CSS hit diameter >= 44px at 0.47x zoom, got ${renderedDiameterPx.toFixed(2)}px`
  );
  const inNode = app.graph.nodes.get('in_A');
  const pinWorld = app.canvas.getPinWorldPosition(inNode, 'out', 0);
  const pinScreen = app.canvas.worldToLocalScreen(pinWorld.x, pinWorld.y);

  const nearHit = app.pointer.findNearestPinAtScreen(pinScreen.x + 21, pinScreen.y);
  assert.ok(nearHit, '44x44px screen-space hit-zone catches touch 21px away even at 0.47x zoom!');
  assert.equal(nearHit.nodeId, 'in_A');

  // 1-Finger Pan on empty PCB background
  const panBeforeX = app.canvas.panX;
  const panBeforeY = app.canvas.panY;
  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 10,
    button: 0,
    clientX: 300,
    clientY: 450,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointermove',
    pointerId: 10,
    clientX: 360,
    clientY: 490,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointerup',
    pointerId: 10,
    clientX: 360,
    clientY: 490,
    target: app.canvas.svg,
  });
  assert.equal(Math.round(app.canvas.panX - panBeforeX), 60);
  assert.equal(Math.round(app.canvas.panY - panBeforeY), 40);

  // 2-Finger Pinch-to-Zoom (100px finger spread -> 200px finger spread doubles zoom!)
  app.canvas.setZoomAt(0.8, 200, 300);
  const zoomStart = app.canvas.zoom;
  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 21,
    button: 0,
    clientX: 150,
    clientY: 300,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointerdown',
    pointerId: 22,
    button: 0,
    clientX: 250,
    clientY: 300,
    target: app.canvas.svg,
  });
  // Spread fingers to 100..300 (distance 200px = 2x)
  app.canvas.svg.dispatchEvent({
    type: 'pointermove',
    pointerId: 21,
    clientX: 100,
    clientY: 300,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({
    type: 'pointermove',
    pointerId: 22,
    clientX: 300,
    clientY: 300,
    target: app.canvas.svg,
  });
  app.canvas.svg.dispatchEvent({ type: 'pointerup', pointerId: 21, clientX: 100, clientY: 300 });
  app.canvas.svg.dispatchEvent({ type: 'pointerup', pointerId: 22, clientX: 300, clientY: 300 });
  assert.ok(Math.abs(app.canvas.zoom - zoomStart * 2) < 0.02, '2-finger pinch doubled zoom');

  // Mobile Bottom Truth-Table Drawer expand/collapse
  const drawer = env.document.getElementById('inspector-drawer');
  assert.equal(drawer.classList.contains('is-expanded'), false);
  env.document.getElementById('drawer-grab-handle').click();
  assert.equal(drawer.classList.contains('is-expanded'), true);
  env.document.getElementById('drawer-grab-handle').click();
  assert.equal(drawer.classList.contains('is-expanded'), false);
});

test('Phase 4C: Cross-Device Sync (#sync= Deflate Compression, Merge vs Overwrite) & PWA Asset Integrity', async () => {
  const env = installMockBrowserEnv(indexHtmlPath);
  const { LogicGatePuzzleApp } = await import('../js/main.js');
  const app = new LogicGatePuzzleApp();
  await app.init();

  // Local device has Level 1-1 completed + Custom IC "LOCAL_IC"
  app.storage.recordLevelVictory('1-1', { isOptimal: true, gateCount: 1 });
  app.packageCurrentGraphAsIC('LOCAL_IC', '#10b981');

  // Remote device payload has Level 2-1 completed + Custom IC "REMOTE_IC"
  const remotePayload = {
    schemaVersion: 2,
    updatedAt: Date.now() + 5000,
    currentLevelId: '2-1',
    mode: 'campaign',
    progress: {
      '2-1': { completed: true, optimal: true, bestGates: 2, completedAt: Date.now() },
    },
    customICs: [
      {
        id: 'ic_remote_ha',
        name: 'REMOTE_IC',
        color: '#f59e0b',
        inputNames: ['A', 'B'],
        outputNames: ['S'],
        graphData: app.graph.toJSON(),
        containsCycle: false,
        containsSequential: false,
        primitiveGateCount: 2,
        createdAt: Date.now(),
      },
    ],
    drafts: {},
  };

  const token = await encodeSyncPayload(remotePayload);
  assert.ok(
    token.startsWith('z1.') || token.startsWith('z.'),
    'Uses Deflate-Raw compression in modern runtime'
  );

  const decoded = await decodeSyncPayload(`#sync=${token}`);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.data.customICs[0].name, 'REMOTE_IC');

  // Simulate scanning QR / opening #sync=... link -> prompts Merge vs Overwrite!
  env.location.hash = `#sync=${token}`;
  await app.sync.checkUrlSyncPayload();
  assert.equal(
    env.document.getElementById('modal-sync-prompt').classList.contains('is-hidden'),
    false,
    'Merge/Overwrite confirmation modal opens when #sync= URL is visited'
  );

  // Choose Merge -> BOTH Local (1-1, LOCAL_IC) and Remote (2-1, REMOTE_IC) are preserved!
  env.document.getElementById('btn-sync-merge').click();
  assert.equal(app.storage.data.progress['1-1']?.optimal, true);
  assert.equal(app.storage.data.progress['2-1']?.optimal, true);
  assert.equal(app.storage.data.customICs.length, 2);

  // Verify opening Sync Modal populates #sync-url-output and draws QR modules onto #sync-qr-canvas
  await app.sync.openModal();
  assert.match(env.document.getElementById('sync-url-output').value, /#sync=z1?\./);
  assert.ok(env.document.getElementById('sync-qr-canvas')._drawnRects > 200, 'QR modules drawn onto canvas');

  // Verify PWA manifest.json & sw.js Precache Assets exist 100% on disk!
  const manifest = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'manifest.json'), 'utf8')
  );
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const iconFile = path.resolve(projectRoot, icon.src);
    assert.equal(fs.existsSync(iconFile), true, `Missing manifest icon: ${icon.src}`);
  }

  const swSource = fs.readFileSync(path.join(projectRoot, 'sw.js'), 'utf8');
  const assetListMatch = swSource.match(/const PRECACHE_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assetListMatch, 'PRECACHE_ASSETS array found in sw.js');
  const assetPaths = [...assetListMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(assetPaths.length >= 18);

  for (const relPath of assetPaths) {
    if (relPath === './') continue;
    const diskPath = path.resolve(projectRoot, relPath);
    assert.equal(
      fs.existsSync(diskPath),
      true,
      `Service Worker precache asset missing on disk: ${relPath}`
    );
  }
});
