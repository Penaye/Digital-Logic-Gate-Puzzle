/**
 * @fileoverview Application entry point coordinating Logic Engine, Storage,
 * Undo/Redo History, SVG PCB Renderer, Pointer Events, HUD, Sandbox Editor,
 * Cross-Device Sync, and PWA Service Worker registration.
 */

import { NODE_TYPES } from './engine/gates.js';
import { CircuitGraph } from './engine/graph.js';
import { createCustomICDefinition, simulateGraphVector } from './engine/subcircuit.js';
import { evaluateCircuit, createStepByStepEvaluator } from './engine/evaluator.js';
import { LEVELS, getLevelById, getNextLevel, createGraphForLevel } from './data/levels.js';
import { StorageManager } from './data/storage.js';
import { CircuitCanvas, GRID_SNAP } from './ui/canvas.js';
import { PointerController } from './ui/pointer.js';
import { HUDController } from './ui/hud.js';
import { HistoryManager } from './ui/history.js';
import { EditorController, createDefaultSandboxGraph } from './ui/editor.js';
import { CrossDeviceSyncController } from './sync/crossDeviceSync.js';

export class LogicGatePuzzleApp {
  constructor() {
    this.storage = new StorageManager();
    this.mode = this.storage.data.mode === 'sandbox' ? 'sandbox' : 'campaign';
    this.currentLevel =
      getLevelById(this.storage.data.currentLevelId) || LEVELS[0];

    /** @type {CircuitGraph} */
    this.graph = new CircuitGraph();

    this.stepTimer = null;
    this.clockInterval = null;
    this.spawnOffsetIndex = 0;

    this.hud = new HUDController({
      onSpawnComponent: (item) => this.spawnComponent(item),
      onDeleteCustomIC: (icId, icName) => this.handleDeleteCustomIC(icId, icName),
      onSelectTruthRow: (inputs, rowIdx) => this.applyTruthRowInputs(inputs, rowIdx),
      onOpenLevelsModal: () =>
        this.hud.openLevelsModal({
          currentLevelId: this.currentLevel?.id,
          mode: this.mode,
          progress: this.storage.data.progress,
          customLevels: this.storage.data.customLevels,
        }),
      onSelectLevel: (levelId) => this.loadCampaignLevel(levelId),
      onLoadCustomLevel: (customLv) => this.loadCustomLevel(customLv),
      onSaveCustomIC: (name, color) => this.packageCurrentGraphAsIC(name, color),
      onNextLevel: () => {
        const next = getNextLevel(this.currentLevel?.id);
        if (next) this.loadCampaignLevel(next.id);
      },
    });

    const svgEl = document.getElementById('circuit-svg');
    this.canvas = new CircuitCanvas(svgEl, {
      onViewportChange: (zoom) => this.hud.updateZoomReadout(zoom),
    });

    this.history = new HistoryManager({
      onChange: (state) => this.hud.updateHistoryButtons(state),
    });

    this.pointer = new PointerController({
      canvas: this.canvas,
      getGraph: () => this.graph,
      callbacks: {
        onConnectWire: (fromNodeId, fromPin, toNodeId, toPin) =>
          this.connectWire(fromNodeId, fromPin, toNodeId, toPin),
        onDeleteWire: (wireId) => this.deleteWire(wireId),
        onDeleteNode: (nodeId) => this.deleteNode(nodeId),
        onToggleInputNode: (nodeId) => this.toggleInputNode(nodeId),
        onNodeMoved: () => this.commitGraphMutation(),
        onSelectionChange: ({ nodeId, wireId }) =>
          this.hud.updateDeleteButton(Boolean(nodeId || wireId)),
        onWireModeChange: (srcPin) => this.hud.updateWireModeBanner(srcPin),
        onPlaceComponentAt: (tool, wx, wy) => {
          this.spawnComponent(tool, { x: wx, y: wy });
          this.pointer.setPendingPaletteTool(null);
        },
        onToast: (msg) => this.hud.showToast(msg),
      },
    });

    this.editor = new EditorController({
      onPlayCustomLevel: (customLv, saveToLibrary = true) => {
        if (saveToLibrary) {
          const exists = this.storage.data.customLevels.some(
            (l) => l.id === customLv.id
          );
          if (!exists) {
            this.storage.data.customLevels.push(customLv);
            this.storage.save();
          }
        }
        this.loadCustomLevel(customLv);
      },
      onToast: (msg) => this.hud.showToast(msg),
    });

    this.sync = new CrossDeviceSyncController({
      getStorageData: () => {
        this._persistActiveDraft();
        return this.storage.data;
      },
      onImportData: (incomingData, strategy) => {
        this.storage.applyImportedData(incomingData, strategy);
        if (this.storage.data.mode === 'sandbox') {
          this.enterSandboxMode();
        } else {
          this.loadCampaignLevel(this.storage.data.currentLevelId || '1-1');
        }
        this.hud.showToast(
          strategy === 'overwrite'
            ? 'Đã ghi đè dữ liệu đồng bộ thành công!'
            : 'Đã gộp dữ liệu tiến độ & Custom IC thành công!'
        );
      },
      onToast: (msg) => this.hud.showToast(msg),
    });

    this._bindTopAndQuickControls();
    this._bindKeyboardShortcuts();
  }

  async init() {
    this._registerServiceWorker();

    // Re-fit subtly on orientation or major viewport resize (Desktop <-> Portrait <-> Landscape)
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.canvas.fitToGraph(this.graph), 150);
    });
    let lastStageW = 0;
    let lastStageH = 0;
    if (typeof ResizeObserver !== 'undefined') {
      const stageEl = document.getElementById('canvas-stage');
      if (stageEl) {
        const ro = new ResizeObserver((entries) => {
          const cr = entries[0]?.contentRect;
          if (!cr || cr.width === 0 || cr.height === 0) return;
          if (
            lastStageW > 0 &&
            (Math.abs(cr.width - lastStageW) > 60 || Math.abs(cr.height - lastStageH) > 60)
          ) {
            this.canvas.fitToGraph(this.graph);
          }
          lastStageW = cr.width;
          lastStageH = cr.height;
        });
        ro.observe(stageEl);
      }
    }

    // React dynamically when URL hash changes (#level=... or #sync=...)
    window.addEventListener('hashchange', async () => {
      const lv = this.editor.checkUrlCustomLevel?.();
      if (lv) {
        this.loadCustomLevel(lv);
      } else if (this.sync.checkUrlSyncPayload) {
        await this.sync.checkUrlSyncPayload();
      }
    });

    // Check URL Hash for shared custom puzzle or cross-device sync
    const sharedLevel = this.editor.checkUrlCustomLevel?.();
    if (sharedLevel) {
      this.loadCustomLevel(sharedLevel);
    } else if (this.mode === 'sandbox') {
      this.enterSandboxMode();
    } else {
      this.loadCampaignLevel(this.currentLevel.id);
    }

    if (this.sync.checkUrlSyncPayload) {
      await this.sync.checkUrlSyncPayload();
    }
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Non-blocking if sw.js is not yet present or running in restricted preview
      });
    }
  }

  _bindTopAndQuickControls() {
    document.getElementById('btn-brand-home')?.addEventListener('click', () => {
      this.loadCampaignLevel(this.storage.data.currentLevelId || '1-1');
    });

    document.getElementById('btn-mode-sandbox')?.addEventListener('click', () => {
      if (this.mode === 'sandbox') {
        this.loadCampaignLevel(this.storage.data.currentLevelId || '1-1');
      } else {
        this.enterSandboxMode();
      }
    });

    document.getElementById('btn-modal-go-sandbox')?.addEventListener('click', () => {
      document.getElementById('modal-levels')?.classList.add('is-hidden');
      this.enterSandboxMode();
    });

    document.getElementById('btn-modal-go-creator')?.addEventListener('click', () => {
      document.getElementById('modal-levels')?.classList.add('is-hidden');
      this.editor.openModal?.();
    });

    document.getElementById('btn-open-level-creator')?.addEventListener('click', () => {
      if (this.editor.openModal) {
        this.editor.openModal();
      } else {
        document.getElementById('modal-editor')?.classList.remove('is-hidden');
      }
    });

    document.getElementById('btn-mobile-level-creator')?.addEventListener('click', () => {
      if (this.editor.openModal) {
        this.editor.openModal();
      } else {
        document.getElementById('modal-editor')?.classList.remove('is-hidden');
      }
    });

    document.getElementById('btn-open-sync')?.addEventListener('click', () => {
      if (this.sync.openModal) {
        this.sync.openModal();
      } else {
        document.getElementById('modal-sync')?.classList.remove('is-hidden');
      }
    });

    // Undo / Redo / Delete / Clear
    document.getElementById('btn-undo')?.addEventListener('click', () => this.undo());
    document.getElementById('btn-redo')?.addEventListener('click', () => this.redo());
    document.getElementById('btn-delete-selected')?.addEventListener('click', () =>
      this.deleteSelected()
    );
    document.getElementById('btn-clear-board')?.addEventListener('click', () =>
      this.resetCurrentBoard()
    );

    // Zoom Controls
    document.getElementById('btn-zoom-in')?.addEventListener('click', () =>
      this.canvas.setZoomAt(this.canvas.zoom * 1.2)
    );
    document.getElementById('btn-zoom-out')?.addEventListener('click', () =>
      this.canvas.setZoomAt(this.canvas.zoom / 1.2)
    );
    document.getElementById('btn-zoom-fit')?.addEventListener('click', () =>
      this.canvas.fitToGraph(this.graph)
    );

    // Evaluation Controls
    document.getElementById('btn-run-instant')?.addEventListener('click', () =>
      this.runInstantEvaluation()
    );
    document.getElementById('btn-mobile-run')?.addEventListener('click', () =>
      this.runInstantEvaluation()
    );
    document.getElementById('btn-run-step')?.addEventListener('click', () =>
      this.runStepByStepEvaluation()
    );
    document.getElementById('btn-load-sample')?.addEventListener('click', () =>
      this.loadSampleSolution()
    );

    // Sandbox Custom IC Packaging Modal
    document.getElementById('btn-package-ic-open')?.addEventListener('click', () => {
      document.getElementById('modal-sandbox-ic')?.classList.remove('is-hidden');
    });
    document.getElementById('btn-confirm-sandbox-ic')?.addEventListener('click', () => {
      const name = document.getElementById('sandbox-ic-name')?.value?.trim() || 'MY_CHIP';
      const ok = this.packageCurrentGraphAsIC(name, '#0ea5e9');
      if (ok) {
        document.getElementById('modal-sandbox-ic')?.classList.add('is-hidden');
      }
    });

    // Live Clock Controls
    document.getElementById('btn-clock-tick')?.addEventListener('click', () =>
      this.pulseClockNodesOnce()
    );
    document.getElementById('btn-clock-auto')?.addEventListener('click', () =>
      this.toggleAutoClock()
    );
  }

  _bindKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      // Ignore shortcuts while typing in form inputs/textareas
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          this.redo();
        } else {
          this.undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        this.deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        this.stopStepRunner();
        this.pointer.cancelActiveInteraction();
        this.pointer.setPendingPaletteTool(null);
        this.canvas.render(this.graph);
        document.querySelectorAll('.modal-backdrop').forEach((m) =>
          m.classList.add('is-hidden')
        );
      }
    });
  }

  _stopTimers() {
    this.stopStepRunner();
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
      const btn = document.getElementById('btn-clock-auto');
      if (btn) btn.textContent = 'Chạy Clock';
    }
  }

  stopStepRunner() {
    if (this.stepTimer) {
      clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
    this.canvas.waveActiveNodeIds.clear();
  }

  /**
   * Loads a campaign level (restoring user draft if present, else clean terminals).
   * @param {string} levelId
   */
  loadCampaignLevel(levelId) {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    const level = getLevelById(levelId) || LEVELS[0];
    this.mode = 'campaign';
    this.currentLevel = level;
    this.storage.data.mode = 'campaign';
    this.storage.data.currentLevelId = level.id;
    this.storage.save();

    const modeBtn = document.getElementById('btn-mode-sandbox');
    if (modeBtn) modeBtn.textContent = 'Sandbox';

    const savedDraft = this.storage.data.drafts[level.id];
    if (savedDraft) {
      this.graph = CircuitGraph.fromJSON(savedDraft, {
        allowCycles: Boolean(level.allowCycles),
        customICRegistry: this.storage.data.customICs,
      });
    } else {
      this.graph = createGraphForLevel(level, {
        customICRegistry: this.storage.data.customICs,
      });
    }

    this._afterBoardLoaded();
  }

  /**
   * Loads a user-created or URL-shared custom level.
   * @param {Object} customLevel
   */
  loadCustomLevel(customLevel) {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    this.mode = 'custom_level';
    this.currentLevel = customLevel;
    this.storage.data.mode = 'campaign';

    const modeBtn = document.getElementById('btn-mode-sandbox');
    if (modeBtn) modeBtn.textContent = 'Sandbox';

    this.graph = createGraphForLevel(customLevel, {
      customICRegistry: this.storage.data.customICs,
    });

    this._afterBoardLoaded();
  }

  /**
   * Switches into free-form Sandbox mode with all components unlocked.
   */
  enterSandboxMode() {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    this.mode = 'sandbox';
    this.currentLevel = null;
    this.storage.data.mode = 'sandbox';
    this.storage.save();

    const modeBtn = document.getElementById('btn-mode-sandbox');
    if (modeBtn) modeBtn.textContent = '← Về Màn Chơi';

    if (this.storage.data.sandboxBoard) {
      this.graph = CircuitGraph.fromJSON(this.storage.data.sandboxBoard, {
        allowCycles: true,
        customICRegistry: this.storage.data.customICs,
      });
    } else {
      this.graph = createDefaultSandboxGraph(this.storage.data.customICs);
    }

    this._afterBoardLoaded();
  }

  _afterBoardLoaded() {
    this.canvas.currentLevel = this.currentLevel;
    this.canvas.selectedNodeId = null;
    this.canvas.selectedWireId = null;
    this.hud.updateDeleteButton(false);

    this.hud.renderLevelInfo(this.currentLevel, this.mode);
    this.hud.renderPalette({
      level: this.currentLevel,
      mode: this.mode,
      customICs: this.storage.data.customICs,
    });

    this._simulateLiveBoard();
    this.history.reset(this.graph.toJSON());
    this.canvas.render(this.graph);
    requestAnimationFrame(() => this.canvas.fitToGraph(this.graph));
  }

  _persistActiveDraft() {
    const json = this.graph.toJSON();
    if (this.mode === 'sandbox') {
      this.storage.saveDraft('__sandbox__', json);
    } else if (this.mode === 'campaign' && this.currentLevel?.id) {
      this.storage.saveDraft(this.currentLevel.id, json);
    }
  }

  commitGraphMutation() {
    this.stopStepRunner();
    this._simulateLiveBoard();
    this.history.push(this.graph.toJSON());
    this._persistActiveDraft();
    this.canvas.render(this.graph);
  }

  _simulateLiveBoard() {
    const topo = this.graph.analyzeTopology();
    this.hud.updateCycleState(topo, this.mode === 'sandbox');
    this.hud.updateGateStats(
      this.graph.countGates(),
      this.mode === 'sandbox' ? null : this.currentLevel?.par
    );

    if (!topo.isCycleViolation) {
      simulateGraphVector(this.graph, null, { sampleEdges: true });
    }
  }

  /**
   * Spawns a gate, I/O terminal, or Custom IC near the center of the visible canvas.
   */
  spawnComponent(item, explicitCoords = null) {
    this.stopStepRunner();
    this.pointer.cancelActiveInteraction();

    let wx;
    let wy;
    if (explicitCoords) {
      wx = explicitCoords.x;
      wy = explicitCoords.y;
    } else {
      const rect = this.canvas.svg.getBoundingClientRect();
      const centerWorld = this.canvas.screenToWorld(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
      const stagger = ((this.spawnOffsetIndex++ % 5) - 2) * 24;
      wx = Math.round((centerWorld.x + stagger) / GRID_SNAP) * GRID_SNAP;
      wy = Math.round((centerWorld.y + stagger) / GRID_SNAP) * GRID_SNAP;
    }

    // Auto-name INPUT / OUTPUT terminals when spawned in Sandbox
    let customLabel = undefined;
    if (item.type === NODE_TYPES.INPUT) {
      const idx = this.graph.getInputNodes().length;
      customLabel = idx < 8 ? String.fromCharCode(65 + idx) : `IN${idx}`;
    } else if (item.type === NODE_TYPES.OUTPUT) {
      const idx = this.graph.getOutputNodes().length;
      customLabel = idx === 0 ? 'Y' : `Y${idx}`;
    }

    const node = this.graph.addNode({
      type: item.type,
      customTypeId: item.customTypeId || null,
      label: customLabel,
      x: wx,
      y: wy,
      locked: false,
    });

    this.canvas.selectedNodeId = node.id;
    this.canvas.selectedWireId = null;
    this.hud.updateDeleteButton(true);
    this.commitGraphMutation();
  }

  connectWire(fromNodeId, fromPinIndex, toNodeId, toPinIndex) {
    const res = this.graph.addWire(fromNodeId, fromPinIndex, toNodeId, toPinIndex);
    if (!res.ok) {
      this.hud.showToast(res.message || 'Không thể nối dây này.');
      this.canvas.render(this.graph);
      return false;
    }
    this.hud.clearEvalFeedback();
    this.commitGraphMutation();
    return true;
  }

  deleteWire(wireId) {
    this.pointer.cancelActiveInteraction();
    if (this.graph.removeWire(wireId)) {
      if (this.canvas.selectedWireId === wireId) {
        this.canvas.selectedWireId = null;
        this.hud.updateDeleteButton(false);
      }
      this.commitGraphMutation();
    }
  }

  deleteNode(nodeId) {
    this.pointer.cancelActiveInteraction();
    const res = this.graph.removeNode(nodeId);
    if (!res.ok) {
      if (res.reason === 'NODE_LOCKED') {
        this.hud.showToast('Không thể xóa chân đầu vào/đầu ra cố định của màn chơi.');
      }
      return;
    }
    if (this.canvas.selectedNodeId === nodeId) {
      this.canvas.selectedNodeId = null;
      this.hud.updateDeleteButton(false);
    }
    this.commitGraphMutation();
  }

  deleteSelected() {
    // Always cancel any active wire drag BEFORE deleting!
    this.pointer.cancelActiveInteraction();
    if (this.canvas.selectedWireId) {
      this.deleteWire(this.canvas.selectedWireId);
    } else if (this.canvas.selectedNodeId) {
      this.deleteNode(this.canvas.selectedNodeId);
    }
  }

  resetCurrentBoard() {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    if (this.mode === 'sandbox') {
      this.graph = createDefaultSandboxGraph(this.storage.data.customICs);
    } else if (this.currentLevel) {
      this.graph = createGraphForLevel(this.currentLevel, {
        customICRegistry: this.storage.data.customICs,
      });
    }
    this.canvas.selectedNodeId = null;
    this.canvas.selectedWireId = null;
    this.hud.updateDeleteButton(false);
    this.hud.clearEvalFeedback();
    if (this.currentLevel) {
      this.hud.renderTruthTable(this.currentLevel, null, -1);
    }
    this.commitGraphMutation();
    this.canvas.fitToGraph(this.graph);
    this.hud.showToast('Đã làm mới bàn mạch.');
  }

  loadSampleSolution() {
    if (!this.currentLevel?.sampleCircuit) return;
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    this.graph = createGraphForLevel(this.currentLevel, {
      customICRegistry: this.storage.data.customICs,
      useSample: true,
    });
    this.hud.clearEvalFeedback();
    this.hud.renderTruthTable(this.currentLevel, null, -1);
    this.commitGraphMutation();
    this.canvas.fitToGraph(this.graph);
    this.hud.showToast('Đã lắp mạch mẫu chuẩn. Nhấn Kiểm Thử để xem hoạt động!');
  }

  toggleInputNode(nodeId) {
    this.stopStepRunner();
    const node = this.graph.nodes.get(nodeId);
    if (!node) return;
    if (node.type !== NODE_TYPES.INPUT && node.type !== NODE_TYPES.CLOCK) return;

    const nextVal = node.state.value === 1 ? 0 : 1;
    node.state.value = nextVal;
    node.outputs[0].value = nextVal;

    this._simulateLiveBoard();
    this.canvas.render(this.graph);
  }

  applyTruthRowInputs(inputs, rowIndex) {
    this.stopStepRunner();
    const candidates = [...this.graph.nodes.values()].filter(
      (n) => n.type === NODE_TYPES.INPUT || n.type === NODE_TYPES.CLOCK
    );
    if (this.currentLevel?.inputs) {
      this.currentLevel.inputs.forEach((name, idx) => {
        const node = candidates.find((n) => n.label === name);
        if (node && idx < inputs.length) {
          node.state.value = inputs[idx] ? 1 : 0;
          node.outputs[0].value = node.state.value;
        }
      });
    }
    this._simulateLiveBoard();
    if (this.currentLevel) {
      this.hud.renderTruthTable(this.currentLevel, null, rowIndex);
    }
    this.canvas.render(this.graph);
  }

  pulseClockNodesOnce() {
    const clocks = [...this.graph.nodes.values()].filter(
      (n) => n.type === NODE_TYPES.CLOCK
    );
    if (clocks.length === 0) {
      this.hud.showToast('Không có bộ phát xung CLOCK trên bàn mạch.');
      return;
    }
    for (const c of clocks) {
      c.state.value = c.state.value === 1 ? 0 : 1;
      c.outputs[0].value = c.state.value;
    }
    this._simulateLiveBoard();
    this.canvas.render(this.graph);
  }

  toggleAutoClock() {
    const btn = document.getElementById('btn-clock-auto');
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
      if (btn) btn.textContent = 'Chạy Clock';
      return;
    }
    const period = this.storage.data.settings.clockPeriodMs || 700;
    this.clockInterval = setInterval(() => {
      this.pulseClockNodesOnce();
    }, Math.round(period / 2));
    if (btn) btn.textContent = '⏸ Dừng Clock';
  }

  undo() {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();
    const prev = this.history.undo();
    if (!prev) return;
    this._restoreSnapshot(prev);
  }

  redo() {
    this._stopTimers();
    this.pointer.cancelActiveInteraction();
    const next = this.history.redo();
    if (!next) return;
    this._restoreSnapshot(next);
  }

  _restoreSnapshot(snapshotJson) {
    const allowCycles =
      this.mode === 'sandbox' ? true : Boolean(this.currentLevel?.allowCycles);
    this.graph = CircuitGraph.fromJSON(snapshotJson, {
      allowCycles,
      customICRegistry: this.storage.data.customICs,
    });
    this.canvas.selectedNodeId = null;
    this.canvas.selectedWireId = null;
    this.hud.updateDeleteButton(false);
    this._simulateLiveBoard();
    this._persistActiveDraft();
    this.canvas.render(this.graph);
  }

  /**
   * Runs instant evaluation over all 2^N combinations.
   * Stops at the first wrong row & freezes signals for debugging!
   */
  runInstantEvaluation() {
    if (!this.currentLevel || this.mode === 'sandbox') return;
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    const result = evaluateCircuit(this.graph, this.currentLevel);
    this.canvas.render(this.graph);
    this.hud.renderTruthTable(this.currentLevel, result, result.failedRowIndex);
    this.hud.showEvalFeedback(result);

    if (result.passed) {
      this._handleLevelPassed(result);
    }
  }

  /**
   * Runs visual wave-by-wave step propagation across the circuit & truth table.
   */
  runStepByStepEvaluation() {
    if (!this.currentLevel || this.mode === 'sandbox') return;
    this._stopTimers();
    this.pointer.cancelActiveInteraction();

    const gen = createStepByStepEvaluator(this.graph, this.currentLevel);
    const delay =
      this.currentLevel.inputs.length >= 6
        ? 25
        : this.storage.data.settings.stepDelayMs || 200;

    const advance = () => {
      const step = gen.next();
      if (step.done) {
        this.canvas.waveActiveNodeIds.clear();
        const finalResult = step.value;
        this.canvas.render(this.graph);
        if (finalResult) {
          this.hud.renderTruthTable(
            this.currentLevel,
            finalResult,
            finalResult.failedRowIndex
          );
          this.hud.showEvalFeedback(finalResult);
          if (finalResult.passed) {
            this._handleLevelPassed(finalResult);
          }
        }
        return;
      }

      const payload = step.value;
      this.canvas.waveActiveNodeIds = new Set(payload.activeNodeIds || []);
      this.canvas.render(this.graph);
      this.hud.renderTruthTable(
        this.currentLevel,
        { rowResults: payload.rowResults || [], failedRowIndex: -1 },
        payload.rowIndex
      );

      this.stepTimer = setTimeout(advance, delay);
    };

    advance();
  }

  _handleLevelPassed(result) {
    if (this.mode === 'campaign' && this.currentLevel?.id) {
      this.storage.recordLevelVictory(this.currentLevel.id, {
        isOptimal: result.isOptimal,
        gateCount: result.gateStats.primitiveGateCount,
      });
      this._persistActiveDraft();
    }
    const hasNext =
      this.mode === 'campaign' && Boolean(getNextLevel(this.currentLevel?.id));
    this.hud.openVictoryModal({
      level: this.currentLevel,
      result,
      hasNextLevel: hasNext,
    });
  }

  /**
   * Packages the current board into a reusable Custom IC chip and refreshes the toolbar!
   */
  packageCurrentGraphAsIC(name, color = '#0ea5e9') {
    const res = createCustomICDefinition({
      graph: this.graph,
      name,
      color,
      sourceLevelId: this.currentLevel?.id || 'sandbox',
    });

    if (!res.ok) {
      this.hud.showToast(res.message || 'Không thể đóng gói Custom IC.');
      return false;
    }

    this.storage.saveCustomIC(res.icDefinition);
    this.graph.setCustomICRegistry(this.storage.data.customICs);
    this.hud.renderPalette({
      level: this.currentLevel,
      mode: this.mode,
      customICs: this.storage.data.customICs,
    });
    this.hud.showToast(`Đã tạo vi mạch "${res.icDefinition.name}"!`);
    return true;
  }

  handleDeleteCustomIC(icId, icName) {
    // Prevent deleting an IC currently placed on the active board
    const inUse = [...this.graph.nodes.values()].some(
      (n) => n.type === NODE_TYPES.CUSTOM_IC && n.customTypeId === icId
    );
    if (inUse) {
      this.hud.showToast(
        `Chip "${icName}" đang được dùng trên bàn mạch hiện tại. Hãy xóa nó khỏi mạch trước.`
      );
      return;
    }
    this.storage.deleteCustomIC(icId);
    this.graph.setCustomICRegistry(this.storage.data.customICs);
    this.hud.renderPalette({
      level: this.currentLevel,
      mode: this.mode,
      customICs: this.storage.data.customICs,
    });
    this.hud.showToast(`Đã xóa chip "${icName}".`);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    const app = new LogicGatePuzzleApp();
    window.__DLGP_APP__ = app;
    app.init();
  });
}
