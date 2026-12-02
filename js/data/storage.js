/**
 * @fileoverview Versioned localStorage persistence manager for Digital Logic Gate Puzzle.
 * Stores campaign progress (completed & optimal Par badges), user-created Custom ICs,
 * saved per-level circuit drafts, sandbox board, and UI preferences.
 * Includes schema migration, corruption recovery, and Merge/Overwrite import helpers.
 */

export const STORAGE_KEY = 'dlgp_save_data_v2';
export const LEGACY_STORAGE_KEYS = ['dlgp_save_data_v1'];
export const CURRENT_SCHEMA_VERSION = 2;

/**
 * Creates a clean default state structure.
 * @returns {Object}
 */
export function createDefaultSaveData() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    updatedAt: Date.now(),
    currentLevelId: '1-1',
    mode: 'campaign', // 'campaign' | 'sandbox' | 'custom_level'
    progress: {
      // [levelId]: { completed: boolean, optimal: boolean, bestGates: number, completedAt: number }
    },
    customICs: [
      // CustomICDefinition objects
    ],
    drafts: {
      // [levelId]: serialized CircuitGraph JSON
    },
    sandboxBoard: null,
    customLevels: [
      // User-authored custom puzzle definitions
    ],
    settings: {
      clockPeriodMs: 700,
      stepDelayMs: 220,
      snapToGrid: true,
    },
  };
}

/**
 * Sanitizes and migrates raw parsed save data into a valid `CURRENT_SCHEMA_VERSION` object.
 * Never throws even if fields are missing or corrupted.
 *
 * @param {any} raw
 * @returns {Object}
 */
export function sanitizeSaveData(raw) {
  const base = createDefaultSaveData();
  if (!raw || typeof raw !== 'object') {
    return base;
  }

  if (typeof raw.currentLevelId === 'string' && raw.currentLevelId.trim()) {
    base.currentLevelId = raw.currentLevelId.trim();
  }
  if (['campaign', 'sandbox', 'custom_level'].includes(raw.mode)) {
    base.mode = raw.mode;
  }
  if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
    base.updatedAt = raw.updatedAt;
  }

  // Validate progress records
  if (raw.progress && typeof raw.progress === 'object') {
    for (const [levelId, entry] of Object.entries(raw.progress)) {
      if (!entry || typeof entry !== 'object') continue;
      base.progress[levelId] = {
        completed: Boolean(entry.completed),
        optimal: Boolean(entry.optimal),
        bestGates:
          typeof entry.bestGates === 'number' && Number.isFinite(entry.bestGates)
            ? entry.bestGates
            : null,
        completedAt:
          typeof entry.completedAt === 'number' ? entry.completedAt : Date.now(),
      };
    }
  }

  // Validate Custom ICs
  if (Array.isArray(raw.customICs)) {
    const seenIds = new Set();
    for (const ic of raw.customICs) {
      if (
        !ic ||
        typeof ic !== 'object' ||
        typeof ic.id !== 'string' ||
        !ic.id ||
        seenIds.has(ic.id) ||
        !Array.isArray(ic.inputNames) ||
        !Array.isArray(ic.outputNames) ||
        !ic.graphData ||
        typeof ic.graphData !== 'object'
      ) {
        continue;
      }
      seenIds.add(ic.id);
      base.customICs.push({
        id: ic.id,
        name: String(ic.name || ic.id).slice(0, 18),
        color: typeof ic.color === 'string' ? ic.color : '#0ea5e9',
        sourceLevelId: ic.sourceLevelId || null,
        inputNames: ic.inputNames.map(String),
        outputNames: ic.outputNames.map(String),
        graphData: ic.graphData,
        containsCycle: Boolean(ic.containsCycle),
        containsSequential: Boolean(ic.containsSequential),
        primitiveGateCount:
          typeof ic.primitiveGateCount === 'number' && ic.primitiveGateCount > 0
            ? ic.primitiveGateCount
            : 1,
        createdAt: typeof ic.createdAt === 'number' ? ic.createdAt : Date.now(),
      });
    }
  }

  // Validate level circuit drafts
  if (raw.drafts && typeof raw.drafts === 'object') {
    for (const [levelId, graphJson] of Object.entries(raw.drafts)) {
      if (
        graphJson &&
        typeof graphJson === 'object' &&
        Array.isArray(graphJson.nodes) &&
        Array.isArray(graphJson.wires)
      ) {
        base.drafts[levelId] = graphJson;
      }
    }
  }

  if (
    raw.sandboxBoard &&
    typeof raw.sandboxBoard === 'object' &&
    Array.isArray(raw.sandboxBoard.nodes)
  ) {
    base.sandboxBoard = raw.sandboxBoard;
  }

  if (Array.isArray(raw.customLevels)) {
    base.customLevels = raw.customLevels.filter(
      (lv) =>
        lv &&
        typeof lv === 'object' &&
        typeof lv.title === 'string' &&
        Array.isArray(lv.inputs) &&
        Array.isArray(lv.outputs) &&
        Array.isArray(lv.truthTable)
    );
  }

  if (raw.settings && typeof raw.settings === 'object') {
    base.settings = {
      ...base.settings,
      clockPeriodMs:
        typeof raw.settings.clockPeriodMs === 'number'
          ? Math.min(3000, Math.max(150, raw.settings.clockPeriodMs))
          : base.settings.clockPeriodMs,
      stepDelayMs:
        typeof raw.settings.stepDelayMs === 'number'
          ? Math.min(1500, Math.max(60, raw.settings.stepDelayMs))
          : base.settings.stepDelayMs,
      snapToGrid:
        raw.settings.snapToGrid !== undefined
          ? Boolean(raw.settings.snapToGrid)
          : true,
    };
  }

  base.schemaVersion = CURRENT_SCHEMA_VERSION;
  return base;
}

/**
 * Merges incoming synced save data (`incoming`) with existing local save data (`current`)
 * without losing completed progress or Custom ICs on either device.
 *
 * @param {Object} current
 * @param {Object} incoming
 * @returns {Object}
 */
export function mergeSaveData(current, incoming) {
  const cleanCurrent = sanitizeSaveData(current);
  const cleanIncoming = sanitizeSaveData(incoming);
  const merged = structuredClone(cleanCurrent);

  merged.updatedAt = Date.now();
  if (cleanIncoming.updatedAt > cleanCurrent.updatedAt) {
    merged.currentLevelId = cleanIncoming.currentLevelId;
  }

  // Merge campaign progress keeping best scores
  for (const [levelId, incProg] of Object.entries(cleanIncoming.progress)) {
    const curProg = merged.progress[levelId];
    if (!curProg) {
      merged.progress[levelId] = structuredClone(incProg);
    } else {
      const bestGatesCandidates = [curProg.bestGates, incProg.bestGates].filter(
        (n) => typeof n === 'number' && Number.isFinite(n)
      );
      merged.progress[levelId] = {
        completed: Boolean(curProg.completed || incProg.completed),
        optimal: Boolean(curProg.optimal || incProg.optimal),
        bestGates:
          bestGatesCandidates.length > 0 ? Math.min(...bestGatesCandidates) : null,
        completedAt: Math.max(curProg.completedAt || 0, incProg.completedAt || 0),
      };
    }
  }

  // Merge Custom ICs (union by ID; if ID collides, keep newer or rename gracefully)
  const icById = new Map(merged.customICs.map((ic) => [ic.id, ic]));
  for (const incIC of cleanIncoming.customICs) {
    if (!icById.has(incIC.id)) {
      icById.set(incIC.id, structuredClone(incIC));
    } else {
      const existing = icById.get(incIC.id);
      if ((incIC.createdAt || 0) > (existing.createdAt || 0)) {
        icById.set(incIC.id, structuredClone(incIC));
      }
    }
  }
  merged.customICs = [...icById.values()];

  // Merge drafts (fill missing drafts, or prefer incoming if newer overall)
  for (const [levelId, draft] of Object.entries(cleanIncoming.drafts)) {
    if (!merged.drafts[levelId] || cleanIncoming.updatedAt >= cleanCurrent.updatedAt) {
      merged.drafts[levelId] = structuredClone(draft);
    }
  }

  if (!merged.sandboxBoard && cleanIncoming.sandboxBoard) {
    merged.sandboxBoard = structuredClone(cleanIncoming.sandboxBoard);
  }

  // Merge custom levels by ID/title
  const existingTitles = new Set(merged.customLevels.map((l) => l.id || l.title));
  for (const clv of cleanIncoming.customLevels) {
    const key = clv.id || clv.title;
    if (!existingTitles.has(key)) {
      merged.customLevels.push(structuredClone(clv));
      existingTitles.add(key);
    }
  }

  return sanitizeSaveData(merged);
}

/**
 * Storage controller with optional custom backend (defaults to `globalThis.localStorage`,
 * falls back to in-memory map if storage is unavailable or blocked in private browsing).
 */
export class StorageManager {
  /**
   * @param {Storage|null} [backend]
   */
  constructor(backend = undefined) {
    this._memoryFallback = new Map();
    this._backend =
      backend !== undefined
        ? backend
        : typeof globalThis !== 'undefined' && globalThis.localStorage
          ? globalThis.localStorage
          : null;
    this.data = this.load();
  }

  _readRaw(key) {
    try {
      if (this._backend) {
        return this._backend.getItem(key);
      }
    } catch {
      // Ignore SecurityError / QuotaError and use memory fallback
    }
    return this._memoryFallback.get(key) ?? null;
  }

  _writeRaw(key, value) {
    this._memoryFallback.set(key, value);
    try {
      if (this._backend) {
        this._backend.setItem(key, value);
        return true;
      }
    } catch {
      return false;
    }
    return true;
  }

  /**
   * Loads and validates save data from localStorage, migrating legacy keys if present.
   * @returns {Object}
   */
  load() {
    let rawText = this._readRaw(STORAGE_KEY);
    if (!rawText) {
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        const legacy = this._readRaw(legacyKey);
        if (legacy) {
          rawText = legacy;
          break;
        }
      }
    }

    if (!rawText) {
      this.data = createDefaultSaveData();
      return this.data;
    }

    try {
      const parsed = JSON.parse(rawText);
      this.data = sanitizeSaveData(parsed);
    } catch {
      this.data = createDefaultSaveData();
    }
    return this.data;
  }

  /**
   * Persists current `this.data` to localStorage with updated timestamp.
   * @returns {boolean}
   */
  save() {
    this.data.schemaVersion = CURRENT_SCHEMA_VERSION;
    this.data.updatedAt = Date.now();
    return this._writeRaw(STORAGE_KEY, JSON.stringify(this.data));
  }

  /**
   * Records level completion & updates optimal Par badge if achieved.
   * @param {string} levelId
   * @param {{ isOptimal: boolean, gateCount: number }} stats
   */
  recordLevelVictory(levelId, { isOptimal, gateCount }) {
    const prev = this.data.progress[levelId] || {
      completed: false,
      optimal: false,
      bestGates: null,
      completedAt: 0,
    };

    const nextBest =
      prev.bestGates === null ? gateCount : Math.min(prev.bestGates, gateCount);

    this.data.progress[levelId] = {
      completed: true,
      optimal: Boolean(prev.optimal || isOptimal),
      bestGates: nextBest,
      completedAt: Date.now(),
    };
    this.save();
  }

  /**
   * Saves the active circuit draft for a campaign level or sandbox.
   * @param {string} key - levelId or `'__sandbox__'`
   * @param {Object} graphJson
   */
  saveDraft(key, graphJson) {
    if (key === '__sandbox__') {
      this.data.sandboxBoard = graphJson;
    } else {
      this.data.drafts[key] = graphJson;
    }
    this.save();
  }

  /**
   * Adds or updates a packaged Custom IC definition.
   * @param {Object} icDef
   */
  saveCustomIC(icDef) {
    const idx = this.data.customICs.findIndex((item) => item.id === icDef.id);
    if (idx >= 0) {
      this.data.customICs[idx] = icDef;
    } else {
      this.data.customICs.push(icDef);
    }
    this.save();
  }

  /**
   * Deletes a Custom IC by ID.
   * @param {string} icId
   */
  deleteCustomIC(icId) {
    this.data.customICs = this.data.customICs.filter((ic) => ic.id !== icId);
    this.save();
  }

  /**
   * Applies imported data in either `'merge'` or `'overwrite'` mode.
   * @param {Object} incomingData
   * @param {'merge' | 'overwrite'} [strategy='merge']
   * @returns {Object} Updated save data
   */
  applyImportedData(incomingData, strategy = 'merge') {
    if (strategy === 'overwrite') {
      this.data = sanitizeSaveData(incomingData);
    } else {
      this.data = mergeSaveData(this.data, incomingData);
    }
    this.save();
    return this.data;
  }
}
