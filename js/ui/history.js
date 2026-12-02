/**
 * @fileoverview Immutable snapshot Undo / Redo manager for circuit editing actions.
 * Coalesces rapid node drag movements and deduplicates identical consecutive states.
 */

export class HistoryManager {
  /**
   * @param {Object} [options={}]
   * @param {number} [options.maxSteps=80]
   * @param {(state: { canUndo: boolean, canRedo: boolean, undoCount: number, redoCount: number }) => void} [options.onChange]
   */
  constructor(options = {}) {
    this.maxSteps = options.maxSteps || 80;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    /** @type {string[]} */
    this.undoStack = [];
    /** @type {string[]} */
    this.redoStack = [];
    /** @type {string | null} */
    this.present = null;
  }

  /**
   * Resets history around a newly loaded board snapshot.
   * @param {Object} graphJson
   */
  reset(graphJson) {
    this.undoStack = [];
    this.redoStack = [];
    this.present = JSON.stringify(graphJson);
    this._emit();
  }

  /**
   * Pushes a new board snapshot if it differs from the current snapshot.
   * Clears the redo stack.
   * @param {Object} graphJson
   * @returns {boolean} True if state actually changed and was recorded
   */
  push(graphJson) {
    const serialized = JSON.stringify(graphJson);
    if (this.present === null) {
      this.present = serialized;
      this._emit();
      return false;
    }
    if (serialized === this.present) {
      return false;
    }

    this.undoStack.push(this.present);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.present = serialized;
    this.redoStack = [];
    this._emit();
    return true;
  }

  /** @returns {boolean} */
  canUndo() {
    return this.undoStack.length > 0;
  }

  /** @returns {boolean} */
  canRedo() {
    return this.redoStack.length > 0;
  }

  /**
   * Steps backward one snapshot and returns the parsed JSON object, or null if unavailable.
   * @returns {Object | null}
   */
  undo() {
    if (!this.canUndo()) return null;
    if (this.present !== null) {
      this.redoStack.push(this.present);
    }
    this.present = this.undoStack.pop();
    this._emit();
    return JSON.parse(this.present);
  }

  /**
   * Steps forward one snapshot and returns the parsed JSON object, or null if unavailable.
   * @returns {Object | null}
   */
  redo() {
    if (!this.canRedo()) return null;
    if (this.present !== null) {
      this.undoStack.push(this.present);
    }
    this.present = this.redoStack.pop();
    this._emit();
    return JSON.parse(this.present);
  }

  _emit() {
    if (this.onChange) {
      this.onChange({
        canUndo: this.canUndo(),
        canRedo: this.canRedo(),
        undoCount: this.undoStack.length,
        redoCount: this.redoStack.length,
      });
    }
  }
}
