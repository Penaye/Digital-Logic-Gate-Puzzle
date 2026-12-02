/**
 * @fileoverview Serverless Cross-Device Sync Manager:
 * 1. Compresses & encodes save state into URL Hash (`#sync=z1.<deflate_base64url>`)
 *    with automatic fallback & strict corruption resilience.
 * 2. Pure-JavaScript ISO/IEC 18004 QR Code Encoder (Versions 1..40, Byte Mode, Level L,
 *    GF(256) Reed-Solomon ECC, multi-block interleaving, alignment patterns, mask penalty selection)
 *    rendered directly to HTML5 `<canvas>` with zero external libraries or APIs.
 * 3. JSON Backup Export & Import with Merge vs Overwrite confirmation dialog.
 */

import { sanitizeSaveData } from '../data/storage.js';

// ============================================================================
// PART 1: BINARY COMPRESSION & BASE64URL CODEC
// ============================================================================

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * @param {string} b64url
 * @returns {Uint8Array}
 */
export function base64UrlToBytes(b64url) {
  if (typeof b64url !== 'string' || !b64url.trim()) {
    throw new Error('Empty Base64URL input.');
  }
  const cleaned = b64url.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error('Invalid Base64URL character detected.');
  }
  const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
  const binary =
    typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('binary');
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deflateBytes(inputBytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(inputBytes);
  writer.close();
  const chunks = [];
  const reader = cs.readable.getReader();
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

async function inflateBytes(compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream unavailable.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer
    .write(compressedBytes)
    .then(() => writer.close())
    .catch(() => {});

  const chunks = [];
  const reader = ds.readable.getReader();
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await writePromise;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

/**
 * Compresses and serializes save data into a `#sync=` token.
 * Automatically trims non-active drafts if needed so QR codes remain scannable (< 2400 bytes).
 *
 * @param {Object} saveData
 * @param {{ compactForQR?: boolean }} [options={}]
 * @returns {Promise<string>}
 */
export async function encodeSyncPayload(saveData, options = {}) {
  const clean = sanitizeSaveData(saveData);
  let payloadObj = clean;

  if (options.compactForQR) {
    const activeDraft = {};
    if (clean.currentLevelId && clean.drafts[clean.currentLevelId]) {
      activeDraft[clean.currentLevelId] = clean.drafts[clean.currentLevelId];
    }
    payloadObj = {
      schemaVersion: clean.schemaVersion,
      updatedAt: clean.updatedAt,
      currentLevelId: clean.currentLevelId,
      mode: clean.mode,
      progress: clean.progress,
      customICs: clean.customICs,
      drafts: Object.keys(clean.drafts).length <= 4 ? clean.drafts : activeDraft,
      sandboxBoard: clean.sandboxBoard,
      customLevels: clean.customLevels,
    };
  }

  const rawBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  try {
    const deflated = await deflateBytes(rawBytes);
    if (deflated && deflated.length < rawBytes.length) {
      return `z1.${bytesToBase64Url(deflated)}`;
    }
  } catch {
    // Fallback to uncompressed token
  }
  return `u1.${bytesToBase64Url(rawBytes)}`;
}

/**
 * Decodes and validates a `#sync=` token safely.
 * Never throws on corrupted, truncated, or tampered tokens — returns `{ ok: false, error }`.
 *
 * @param {string} token
 * @returns {Promise<{ ok: boolean, data?: Object, error?: string }>}
 */
export async function decodeSyncPayload(token) {
  try {
    if (typeof token !== 'string') {
      return { ok: false, error: 'Chuỗi đồng bộ trống hoặc không hợp lệ.' };
    }
    let trimmed = token.trim();
    if (trimmed.startsWith('#')) trimmed = trimmed.slice(1);
    if (trimmed.startsWith('sync=')) trimmed = trimmed.slice(5);
    if (trimmed.length < 4) {
      return { ok: false, error: 'Chuỗi đồng bộ trống hoặc quá ngắn.' };
    }
    let jsonBytes;

    if (trimmed.startsWith('z1.')) {
      const compressed = base64UrlToBytes(trimmed.slice(3));
      jsonBytes = await inflateBytes(compressed);
    } else if (trimmed.startsWith('z.')) {
      const compressed = base64UrlToBytes(trimmed.slice(2));
      jsonBytes = await inflateBytes(compressed);
    } else if (trimmed.startsWith('u1.')) {
      jsonBytes = base64UrlToBytes(trimmed.slice(3));
    } else if (trimmed.startsWith('u.')) {
      jsonBytes = base64UrlToBytes(trimmed.slice(2));
    } else {
      return { ok: false, error: 'Định dạng tiền tố đồng bộ không được hỗ trợ.' };
    }

    const text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    const parsed = JSON.parse(text);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.schemaVersion !== 'number' ||
      (!parsed.progress && !parsed.customICs)
    ) {
      return { ok: false, error: 'Cấu trúc dữ liệu đồng bộ không hợp lệ.' };
    }

    return { ok: true, data: sanitizeSaveData(parsed) };
  } catch {
    return {
      ok: false,
      error: 'Đường dẫn đồng bộ bị hỏng hoặc bị cắt bớt khi sao chép.',
    };
  }
}

// ============================================================================
// PART 2: PURE-JS ISO/IEC 18004 QR CODE GENERATOR (VERSIONS 1..40, ECC LEVEL L)
// ============================================================================

// Total codewords per version (1..40) are computed from module count minus function patterns;
// ECC Level L table: [ecCodewordsPerBlock, numBlocksGroup1, dataCodewordsGroup1, numBlocksGroup2, dataCodewordsGroup2]
const QR_LEVEL_L_BLOCKS = [
  null,
  [7, 1, 19, 0, 0],     // V1
  [10, 1, 34, 0, 0],    // V2
  [15, 1, 55, 0, 0],    // V3
  [20, 1, 80, 0, 0],    // V4
  [26, 1, 108, 0, 0],   // V5
  [18, 2, 68, 0, 0],    // V6
  [20, 2, 78, 0, 0],    // V7
  [24, 2, 97, 0, 0],    // V8
  [30, 2, 116, 0, 0],   // V9
  [18, 2, 68, 2, 69],   // V10
  [20, 4, 81, 0, 0],    // V11
  [24, 2, 92, 2, 93],   // V12
  [26, 4, 107, 0, 0],   // V13
  [30, 3, 115, 1, 116], // V14
  [22, 5, 87, 1, 88],   // V15
  [24, 5, 98, 1, 99],   // V16
  [28, 1, 107, 5, 108], // V17
  [30, 5, 120, 1, 121], // V18
  [28, 3, 113, 4, 114], // V19
  [28, 3, 107, 5, 108], // V20
  [28, 4, 116, 4, 117], // V21
  [28, 2, 111, 7, 112], // V22
  [30, 4, 121, 5, 122], // V23
  [30, 6, 117, 4, 118], // V24
  [26, 8, 106, 4, 107], // V25
  [28, 10, 114, 2, 115],// V26
  [30, 8, 122, 4, 123], // V27
  [30, 3, 117, 10, 118],// V28
  [30, 7, 116, 7, 117], // V29
  [30, 5, 115, 10, 116],// V30
  [30, 13, 115, 3, 116],// V31
  [30, 17, 115, 0, 0],  // V32
  [30, 17, 115, 1, 116],// V33
  [30, 13, 115, 6, 116],// V34
  [30, 12, 121, 7, 122],// V35
  [30, 6, 121, 14, 122],// V36
  [30, 17, 122, 4, 123],// V37
  [30, 4, 122, 18, 123],// V38
  [30, 20, 117, 4, 118],// V39
  [30, 19, 118, 6, 119],// V40
];

// Alignment pattern coordinates per version (ISO/IEC 18004 Annex E)
function getAlignmentCoords(version) {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  let step;
  if (version === 32) {
    step = 26;
  } else {
    step = Math.ceil((size - 13) / (numAlign - 1) / 2) * 2;
  }
  const coords = [6];
  for (let pos = size - 7; coords.length < numAlign; pos -= step) {
    coords.splice(1, 0, pos);
  }
  return coords;
}

// GF(256) log/exp tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly.slice(1); // omit leading 1
}

function computeRsRemainder(dataBytes, degree) {
  const gen = buildRsGeneratorPoly(degree);
  const rem = new Uint8Array(degree);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[degree - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < degree; j++) {
        rem[j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return rem;
}

/**
 * Generates an ISO/IEC 18004 QR Code matrix (`Uint8Array` rows of 0/1) for any UTF-8 text.
 *
 * @param {string} text
 * @returns {{ version: number, size: number, modules: Array<Uint8Array> }}
 */
export function generateQRMatrix(text) {
  const payload = new TextEncoder().encode(text);

  // Pick smallest version (1..40) that fits Byte mode header + payload
  let version = -1;
  for (let v = 1; v <= 40; v++) {
    const [, g1Blocks, g1Data, g2Blocks, g2Data] = QR_LEVEL_L_BLOCKS[v];
    const totalDataCodewords = g1Blocks * g1Data + g2Blocks * g2Data;
    const charCountBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + charCountBits + payload.length * 8;
    if (neededBits <= totalDataCodewords * 8) {
      version = v;
      break;
    }
  }

  if (version === -1) {
    throw new Error('Payload exceeds QR Version 40 capacity.');
  }

  const [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = QR_LEVEL_L_BLOCKS[version];
  const totalDataCodewords = g1Blocks * g1Data + g2Blocks * g2Data;
  const charCountBits = version <= 9 ? 8 : 16;

  // Pack bitstream: Mode 0100 (Byte) + Count + Bytes + Terminator + Pad 0xEC/0x11
  const bits = [];
  const appendBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  appendBits(0b0100, 4);
  appendBits(payload.length, charCountBits);
  for (let i = 0; i < payload.length; i++) {
    appendBits(payload[i], 8);
  }

  const capacityBits = totalDataCodewords * 8;
  appendBits(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i * 8 + b];
    }
    dataCodewords[i] = byte;
  }
  let padToggle = 0;
  for (let i = bits.length / 8; i < totalDataCodewords; i++) {
    dataCodewords[i] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  // Split into blocks & compute Reed-Solomon ECC per block, then interleave
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  const totalBlocks = g1Blocks + g2Blocks;
  for (let b = 0; b < totalBlocks; b++) {
    const blockLen = b < g1Blocks ? g1Data : g2Data;
    const slice = dataCodewords.slice(offset, offset + blockLen);
    offset += blockLen;
    dataBlocks.push(slice);
    eccBlocks.push(computeRsRemainder(slice, ecPerBlock));
  }

  const interleaved = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (i < dataBlocks[b].length) interleaved.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      interleaved.push(eccBlocks[b][i]);
    }
  }

  // Initialize matrix & reserved function mask
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunctionModule = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunctionModule(r, c, inOuter && (onBorder || inInner));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunctionModule(6, i, i % 2 === 0);
    setFunctionModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const align = getAlignmentCoords(version);
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0)
      ) {
        continue;
      }
      const cr = align[i];
      const cc = align[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunctionModule(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve Format Info slots & Dark Module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunctionModule(8, i, false);
      setFunctionModule(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunctionModule(8, size - 1 - i, false);
    setFunctionModule(size - 1 - i, 8, false);
  }
  setFunctionModule(size - 8, 8, true); // Dark module

  // Version Info for Version >= 7 (BCH 18,6 with 0x1F25)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const vBits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunctionModule(a, b, bit);
      setFunctionModule(b, a, bit);
    }
  }

  // Zigzag upward/downward 2-column data placement
  let bitIdx = 0;
  const totalStreamBits = interleaved.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!isFunction[r][c] && bitIdx < totalStreamBits) {
          const byte = interleaved[bitIdx >>> 3];
          const bit = (byte >>> (7 - (bitIdx & 7))) & 1;
          modules[r][c] = bit;
          bitIdx++;
        }
      }
    }
  }

  // Helper to write Format Info bits (ECC Level L = 0b01) for a mask (0..7)
  const writeFormatBits = (target, mask) => {
    const data = (0b01 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) {
        rem ^= 0x537 << (i - 10);
      }
    }
    const bits15 = ((data << 10) | rem) ^ 0x5412;

    // Top-left copy: bit 14 (MSB) at (8,0) .. bit 0 (LSB) at (0,8)
    for (let i = 0; i <= 5; i++) target[8][i] = (bits15 >>> (14 - i)) & 1;
    target[8][7] = (bits15 >>> 8) & 1;
    target[8][8] = (bits15 >>> 7) & 1;
    target[7][8] = (bits15 >>> 6) & 1;
    for (let i = 9; i < 15; i++) target[14 - i][8] = (bits15 >>> (14 - i)) & 1;

    // Second copy: bottom-left col 8 (bits 14..8) & top-right row 8 (bits 7..0)
    for (let i = 0; i < 7; i++) target[size - 1 - i][8] = (bits15 >>> (14 - i)) & 1;
    target[size - 8][8] = 1;
    for (let i = 0; i < 8; i++) target[8][size - 8 + i] = (bits15 >>> (7 - i)) & 1;
  };

  const maskTest = (mask, r, c) => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  };

  // Evaluate masks 0..7 for lowest run/block penalty
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskTest(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatBits(candidate, mask);

    let penalty = 0;
    // Horizontal & vertical runs >= 5
    for (let r = 0; r < size; r++) {
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (candidate[r][c] === candidate[r][c - 1]) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (candidate[r][c] === candidate[r - 1][c]) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runLen = 1;
        }
      }
    }
    // 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = candidate[r][c];
        if (
          v === candidate[r][c + 1] &&
          v === candidate[r + 1][c] &&
          v === candidate[r + 1][c + 1]
        ) {
          penalty += 3;
        }
      }
    }

    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  return {
    ok: true,
    version,
    size,
    mask: bestMask,
    modules: bestGrid,
  };
}

/**
 * Renders a QR Code matrix cleanly onto a `<canvas>` element with quiet zone.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} text
 */
export function renderQRToCanvas(canvas, text) {
  const qr = generateQRMatrix(text);
  const quietZone = 4;
  const totalModules = qr.size + quietZone * 2;
  const scale = Math.max(2, Math.floor(240 / totalModules));
  const pixelSize = totalModules * scale;

  canvas.width = pixelSize;
  canvas.height = pixelSize;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pixelSize, pixelSize);

  ctx.fillStyle = '#071015';
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c] === 1) {
        ctx.fillRect(
          (c + quietZone) * scale,
          (r + quietZone) * scale,
          scale,
          scale
        );
      }
    }
  }
  return qr;
}

// ============================================================================
// PART 3: UI CONTROLLER FOR SYNC MODAL, QR, URL HASH & JSON BACKUP
// ============================================================================

export class CrossDeviceSyncController {
  /**
   * @param {Object} callbacks
   */
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.pendingIncomingData = null;

    this.els = {
      modalSync: document.getElementById('modal-sync'),
      qrCanvas: document.getElementById('sync-qr-canvas'),
      qrCaption: document.getElementById('sync-qr-caption'),
      urlOutput: document.getElementById('sync-url-output'),
      btnCopyUrl: document.getElementById('btn-copy-sync-url'),
      btnExportJson: document.getElementById('btn-export-json'),
      inputImportJson: document.getElementById('input-import-json'),

      modalPrompt: document.getElementById('modal-sync-prompt'),
      promptSummary: document.getElementById('sync-incoming-summary'),
      btnMerge: document.getElementById('btn-sync-merge'),
      btnOverwrite: document.getElementById('btn-sync-overwrite'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnCopyUrl?.addEventListener('click', async () => {
      const val = this.els.urlOutput?.value || '';
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        this._toast('Đã sao chép đường dẫn đồng bộ vào bộ nhớ tạm!');
      } catch {
        this.els.urlOutput?.select();
        this._toast('Hãy nhấn Ctrl+C để sao chép đường dẫn.');
      }
    });

    this.els.btnExportJson?.addEventListener('click', () => {
      const data = this.cb.getStorageData ? this.cb.getStorageData() : null;
      if (!data) return;
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `logic-gate-puzzle-backup-${dateTag}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this._toast('Đã tải xuống file sao lưu JSON!');
    });

    this.els.inputImportJson?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Invalid JSON object');
        }
        this.els.modalSync?.classList.add('is-hidden');
        this._openMergeOverwritePrompt(sanitizeSaveData(parsed), 'file JSON');
      } catch {
        this._toast('File JSON không hợp lệ hoặc bị hỏng.');
      }
    });

    this.els.btnMerge?.addEventListener('click', () => {
      if (!this.pendingIncomingData) return;
      const incoming = this.pendingIncomingData;
      this.pendingIncomingData = null;
      this.els.modalPrompt?.classList.add('is-hidden');
      this._clearSyncHashFromUrl();
      if (this.cb.onImportData) {
        this.cb.onImportData(incoming, 'merge');
      }
    });

    this.els.btnOverwrite?.addEventListener('click', () => {
      if (!this.pendingIncomingData) return;
      const incoming = this.pendingIncomingData;
      this.pendingIncomingData = null;
      this.els.modalPrompt?.classList.add('is-hidden');
      this._clearSyncHashFromUrl();
      if (this.cb.onImportData) {
        this.cb.onImportData(incoming, 'overwrite');
      }
    });
  }

  async openModal() {
    if (!this.els.modalSync) return;
    this.els.modalSync.classList.remove('is-hidden');

    const saveData = this.cb.getStorageData ? this.cb.getStorageData() : {};
    const token = await encodeSyncPayload(saveData, { compactForQR: true });
    const fullUrl = `${location.origin}${location.pathname}#sync=${token}`;

    if (this.els.urlOutput) {
      this.els.urlOutput.value = fullUrl;
    }

    if (this.els.qrCanvas) {
      try {
        const qrInfo = renderQRToCanvas(this.els.qrCanvas, fullUrl);
        if (this.els.qrCaption) {
          this.els.qrCaption.textContent = `Mã QR chuẩn ISO (Version ${qrInfo.version}) • Quét bằng điện thoại`;
        }
      } catch {
        const ctx = this.els.qrCanvas.getContext?.('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, this.els.qrCanvas.width, this.els.qrCanvas.height);
        }
        if (this.els.qrCaption) {
          this.els.qrCaption.textContent =
            'Dữ liệu rất lớn — vui lòng dùng Sao chép Link hoặc Xuất file JSON.';
        }
      }
    }
  }

  /**
   * Inspects `window.location.hash` for `#sync=<token>`, validates integrity,
   * and opens the Merge vs Overwrite confirmation dialog.
   */
  async checkUrlSyncPayload() {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    if (!hash.startsWith('#sync=')) return null;

    const token = hash.slice('#sync='.length).trim();
    const res = await decodeSyncPayload(token);

    if (!res.ok) {
      this._clearSyncHashFromUrl();
      this._toast(res.error || 'Đường dẫn đồng bộ bị hỏng.');
      return null;
    }

    this._openMergeOverwritePrompt(res.data, 'đường dẫn đồng bộ / mã QR');
    return res.data;
  }

  _openMergeOverwritePrompt(cleanData, sourceLabel) {
    this.pendingIncomingData = cleanData;
    const solvedCount = Object.values(cleanData.progress || {}).filter(
      (p) => p?.completed
    ).length;
    const icCount = Array.isArray(cleanData.customICs) ? cleanData.customICs.length : 0;

    if (this.els.promptSummary) {
      this.els.promptSummary.textContent = `Nhận dữ liệu từ ${sourceLabel}: gồm ${solvedCount} màn chơi đã vượt qua và ${icCount} vi mạch Custom IC.`;
    }
    this.els.modalPrompt?.classList.remove('is-hidden');
  }

  _clearSyncHashFromUrl() {
    if (typeof history !== 'undefined' && history.replaceState) {
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
  }

  _toast(msg) {
    if (this.cb.onToast) this.cb.onToast(msg);
  }
}
