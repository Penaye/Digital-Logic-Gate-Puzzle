/**
 * @fileoverview Sandbox workspace helper & Custom Puzzle Level Creator (`EditorController`).
 * Allows players to:
 * - Build arbitrary circuits freely in Sandbox with INPUT, OUTPUT, CLOCK, DFF, 7-SEG, and Custom ICs
 * - Author custom levels from any truth table (auto-generating 2^N templates)
 * - Share & load custom levels via URL Hash (`#level=<base64url>`) with strict validation
 */

import { NODE_TYPES } from '../engine/gates.js';
import { CircuitGraph } from '../engine/graph.js';
import { generateBinaryCombinations } from '../engine/evaluator.js';

/**
 * Encodes a UTF-8 string into URL-safe Base64 (`base64url`).
 * Works identically in both Browsers and Node.js.
 * @param {string} str
 * @returns {string}
 */
export function utf8ToBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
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
 * Decodes a URL-safe Base64 (`base64url`) string back into UTF-8 text.
 * Throws on malformed input so callers can handle corrupt hashes cleanly.
 * @param {string} b64url
 * @returns {string}
 */
export function base64UrlToUtf8(b64url) {
  if (typeof b64url !== 'string' || !b64url.trim()) {
    throw new Error('Empty Base64URL string.');
  }
  const cleaned = b64url.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error('Invalid Base64URL characters.');
  }
  const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
  const binary =
    typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * Creates a clean starter Sandbox `CircuitGraph` with unlocked terminals.
 * @param {Map<string, any>|Array<any>|null} [customICRegistry=null]
 * @returns {CircuitGraph}
 */
export function createDefaultSandboxGraph(customICRegistry = null) {
  const graph = new CircuitGraph({
    allowCycles: true,
    customICRegistry,
  });
  graph.addNode({
    id: 'sb_inA',
    type: NODE_TYPES.INPUT,
    label: 'A',
    x: 120,
    y: 160,
    locked: false,
    state: { value: 0 },
  });
  graph.addNode({
    id: 'sb_inB',
    type: NODE_TYPES.INPUT,
    label: 'B',
    x: 120,
    y: 270,
    locked: false,
    state: { value: 0 },
  });
  graph.addNode({
    id: 'sb_clk',
    type: NODE_TYPES.CLOCK,
    label: 'CLK',
    x: 120,
    y: 380,
    locked: false,
    state: { value: 0 },
  });
  graph.addNode({
    id: 'sb_outY',
    type: NODE_TYPES.OUTPUT,
    label: 'Y',
    x: 680,
    y: 240,
    locked: false,
  });
  return graph;
}

/**
 * Parses raw form fields into a validated custom level object.
 *
 * @param {Object} raw
 * @param {string} raw.title
 * @param {string} raw.inputsText
 * @param {string} raw.outputsText
 * @param {number|string} raw.par
 * @param {string} raw.tableText
 * @returns {{ ok: boolean, level?: Object, error?: string }}
 */
export function parseCustomLevelForm({
  title,
  inputsText,
  outputsText,
  par,
  tableText,
}) {
  const cleanTitle = String(title || '').trim() || 'Màn Tùy Chỉnh';
  const inputs = String(inputsText || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const outputs = String(outputsText || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (inputs.length < 1 || inputs.length > 8) {
    return {
      ok: false,
      error: 'Số lượng chân INPUT phải từ 1 đến 8 chân.',
    };
  }
  if (outputs.length < 1 || outputs.length > 8) {
    return {
      ok: false,
      error: 'Số lượng chân OUTPUT phải từ 1 đến 8 chân.',
    };
  }
  if (new Set(inputs).size !== inputs.length || new Set(outputs).size !== outputs.length) {
    return {
      ok: false,
      error: 'Tên các chân INPUT hoặc OUTPUT không được trùng lặp.',
    };
  }

  const lines = String(tableText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

  if (lines.length === 0) {
    return {
      ok: false,
      error: 'Bảng chân trị không được để trống.',
    };
  }

  const truthTable = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const parts = line.split(/->|=>|:|\|/);
    if (parts.length !== 2) {
      return {
        ok: false,
        error: `Dòng #${i + 1} sai cú pháp ("${line}"). Hãy viết dạng: 0 1 -> 1`,
      };
    }

    const parseBits = (segment, allowWildcard) => {
      const tokens = segment.trim().includes(' ') || segment.trim().includes(',')
        ? segment.trim().split(/[\s,]+/).filter(Boolean)
        : segment.trim().split('');
      const bits = [];
      for (const tok of tokens) {
        const up = tok.toUpperCase();
        if (up === '0') bits.push(0);
        else if (up === '1') bits.push(1);
        else if (allowWildcard && (up === 'X' || up === '*')) bits.push('X');
        else return null;
      }
      return bits;
    };

    const inBits = parseBits(parts[0], false);
    const outBits = parseBits(parts[1], true);

    if (!inBits || inBits.length !== inputs.length) {
      return {
        ok: false,
        error: `Dòng #${i + 1}: Số bit đầu vào phải đúng bằng ${inputs.length} (${inputs.join(', ')}).`,
      };
    }
    if (!outBits || outBits.length !== outputs.length) {
      return {
        ok: false,
        error: `Dòng #${i + 1}: Số bit đầu ra phải đúng bằng ${outputs.length} (${outputs.join(', ')}).`,
      };
    }

    truthTable.push({ inputs: inBits, outputs: outBits });
  }

  const parsedPar = Number.parseInt(String(par), 10);
  const cleanPar = Number.isFinite(parsedPar) && parsedPar > 0 ? parsedPar : null;

  const level = {
    id: `custom_${Date.now().toString(36)}`,
    stage: 0,
    title: cleanTitle.slice(0, 60),
    shortTitle: cleanTitle.slice(0, 22),
    objective: `Thiết kế mạch thỏa mãn bảng chân trị tùy chỉnh (${inputs.join(', ')} → ${outputs.join(', ')}).`,
    hint: 'Màn chơi tùy chỉnh cho phép sử dụng mọi cổng logic cơ bản và Custom IC.',
    inputs,
    outputs,
    hasSevenSegmentPreview:
      outputs.length === 7 &&
      outputs.every((n, i) => n.toLowerCase() === 'abcdefg'[i]),
    allowedGates: [
      NODE_TYPES.NAND,
      NODE_TYPES.NOT,
      NODE_TYPES.AND,
      NODE_TYPES.OR,
      NODE_TYPES.XOR,
      NODE_TYPES.NOR,
      NODE_TYPES.XNOR,
      NODE_TYPES.DFF,
    ],
    allowCustomIC: true,
    allowCycles: true,
    par: cleanPar,
    truthTable,
  };

  return { ok: true, level };
}

/**
 * Serializes a custom level into a compact `#level=<token>` payload.
 * @param {Object} level
 * @returns {string}
 */
export function encodeCustomLevelToken(level) {
  const compact = {
    v: 1,
    t: level.title,
    i: level.inputs,
    o: level.outputs,
    p: level.par,
    r: level.truthTable.map(
      (row) =>
        `${row.inputs.join('')}:${row.outputs.join('')}`
    ),
  };
  return utf8ToBase64Url(JSON.stringify(compact));
}

/**
 * Decodes and strictly validates a `#level=<token>` payload.
 * Returns `null` safely if the token is corrupted or malformed.
 * @param {string} token
 * @returns {Object | null}
 */
export function decodeCustomLevelToken(token) {
  try {
    const jsonText = base64UrlToUtf8(token);
    const obj = JSON.parse(jsonText);
    if (
      !obj ||
      obj.v !== 1 ||
      typeof obj.t !== 'string' ||
      !Array.isArray(obj.i) ||
      !Array.isArray(obj.o) ||
      !Array.isArray(obj.r) ||
      obj.i.length < 1 ||
      obj.i.length > 8 ||
      obj.o.length < 1 ||
      obj.o.length > 8 ||
      obj.r.length < 1 ||
      obj.r.length > 512
    ) {
      return null;
    }

    const lines = obj.r
      .map((entry) => {
        if (typeof entry !== 'string' || !entry.includes(':')) return null;
        const [ins, outs] = entry.split(':');
        return `${ins.split('').join(' ')} -> ${outs.split('').join(' ')}`;
      })
      .filter(Boolean);

    if (lines.length !== obj.r.length) return null;

    const parsed = parseCustomLevelForm({
      title: obj.t,
      inputsText: obj.i.join(', '),
      outputsText: obj.o.join(', '),
      par: obj.p,
      tableText: lines.join('\n'),
    });

    if (!parsed.ok) return null;
    parsed.level.id = `shared_${token.slice(0, 10)}`;
    return parsed.level;
  } catch {
    return null;
  }
}

export const parseCustomLevelSpec = parseCustomLevelForm;

export function encodeCustomLevelToUrl(level, baseUrl = '') {
  const token = encodeCustomLevelToken(level);
  const cleanBase = baseUrl.split('#')[0];
  return `${cleanBase}#level=${token}`;
}

export function decodeCustomLevelFromHash(hashOrToken) {
  if (typeof hashOrToken !== 'string' || !hashOrToken.trim()) return null;
  let token = hashOrToken.trim();
  if (token.startsWith('#')) token = token.slice(1);
  if (token.startsWith('level=')) token = token.slice('level='.length);
  if (!token) return null;
  return decodeCustomLevelToken(token);
}

export class EditorController {
  /**
   * @param {Object} callbacks
   */
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.els = {
      modal: document.getElementById('modal-editor'),
      title: document.getElementById('custom-lv-title'),
      inputs: document.getElementById('custom-lv-inputs'),
      outputs: document.getElementById('custom-lv-outputs'),
      par: document.getElementById('custom-lv-par'),
      table: document.getElementById('custom-lv-table'),
      shareUrl: document.getElementById('custom-lv-share-url'),
      btnGenEmpty: document.getElementById('btn-generate-empty-tt'),
      btnBuildUrl: document.getElementById('btn-build-custom-url'),
      btnCopyUrl: document.getElementById('btn-copy-custom-lv-url'),
      btnPlay: document.getElementById('btn-play-custom-level'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnGenEmpty?.addEventListener('click', () => {
      const inputs = (this.els.inputs?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const outputs = (this.els.outputs?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (inputs.length < 1 || inputs.length > 8 || outputs.length < 1 || outputs.length > 8) {
        this._toast('Hãy nhập từ 1–8 chân INPUT và 1–8 chân OUTPUT trước khi sinh bảng mẫu.');
        return;
      }

      const combos = generateBinaryCombinations(inputs.length);
      const zeroOut = outputs.map(() => '0').join(' ');
      this.els.table.value = combos
        .map((bits) => `${bits.join(' ')} -> ${zeroOut}`)
        .join('\n');
      this._toast(`Đã sinh ${combos.length} dòng tổ hợp mẫu.`);
    });

    this.els.btnBuildUrl?.addEventListener('click', () => {
      const parsed = this._readForm();
      if (!parsed.ok) {
        this._toast(parsed.error);
        return;
      }
      const url = this._buildShareUrl(parsed.level);
      if (this.els.shareUrl) {
        this.els.shareUrl.value = url;
      }
      this._toast('Đã tạo đường dẫn chia sẻ màn chơi!');
    });

    this.els.btnCopyUrl?.addEventListener('click', async () => {
      if (!this.els.shareUrl?.value) {
        const parsed = this._readForm();
        if (!parsed.ok) {
          this._toast(parsed.error);
          return;
        }
        this.els.shareUrl.value = this._buildShareUrl(parsed.level);
      }
      try {
        await navigator.clipboard.writeText(this.els.shareUrl.value);
        this._toast('Đã sao chép đường dẫn chia sẻ vào bộ nhớ tạm!');
      } catch {
        this.els.shareUrl?.select();
        this._toast('Hãy nhấn Ctrl+C để sao chép đường dẫn.');
      }
    });

    this.els.btnPlay?.addEventListener('click', () => {
      const parsed = this._readForm();
      if (!parsed.ok) {
        this._toast(parsed.error);
        return;
      }
      const token = encodeCustomLevelToken(parsed.level);
      if (typeof history !== 'undefined' && history.replaceState) {
        history.replaceState(null, '', `#level=${token}`);
      }
      if (this.els.shareUrl) {
        this.els.shareUrl.value = this._buildShareUrl(parsed.level, token);
      }
      this.els.modal?.classList.add('is-hidden');
      if (this.cb.onPlayCustomLevel) {
        this.cb.onPlayCustomLevel(parsed.level, true);
      }
    });
  }

  openModal() {
    this.els.modal?.classList.remove('is-hidden');
  }

  _readForm() {
    return parseCustomLevelForm({
      title: this.els.title?.value,
      inputsText: this.els.inputs?.value,
      outputsText: this.els.outputs?.value,
      par: this.els.par?.value,
      tableText: this.els.table?.value,
    });
  }

  _buildShareUrl(level, precomputedToken = null) {
    const token = precomputedToken || encodeCustomLevelToken(level);
    const base = `${location.origin}${location.pathname}`;
    return `${base}#level=${token}`;
  }

  /**
   * Checks `window.location.hash` for `#level=<token>` on startup or hashchange.
   * Safely ignores corrupt hashes and notifies the user cleanly.
   * @returns {Object | null}
   */
  checkUrlCustomLevel() {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    if (!hash.startsWith('#level=')) return null;

    const token = hash.slice('#level='.length).trim();
    const decoded = decodeCustomLevelToken(token);
    if (!decoded) {
      this._toast('Đường dẫn màn chơi tùy chỉnh không hợp lệ hoặc bị hỏng.');
      return null;
    }
    return decoded;
  }

  _toast(msg) {
    if (this.cb.onToast) this.cb.onToast(msg);
  }
}
