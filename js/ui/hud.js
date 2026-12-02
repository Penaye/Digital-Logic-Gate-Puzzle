/**
 * @fileoverview HUD, Toolbar Palette, Collapsible Mobile Truth-Table Drawer,
 * Level Selector Modal, Victory + Custom IC Packaging Modal, and Toast Manager.
 */

import { NODE_TYPES, GATE_DEFINITIONS } from '../engine/gates.js';
import { getNormalizedTestRows } from '../engine/evaluator.js';
import { STAGES, LEVELS } from '../data/levels.js';
import { renderPaletteGateIcon } from './canvas.js';

const IC_COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#eab308'];

export class HUDController {
  /**
   * @param {Object} callbacks
   */
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.els = {
      levelCode: document.getElementById('hud-level-code'),
      levelTitle: document.getElementById('hud-level-title'),
      stageTag: document.getElementById('hud-stage-tag'),
      parBadge: document.getElementById('hud-par-badge'),
      objectiveText: document.getElementById('hud-objective-text'),
      hintBox: document.getElementById('hud-hint-box'),
      paletteContainer: document.getElementById('palette-scroll-container'),
      gateCounter: document.getElementById('hud-gate-counter'),
      zoomReadout: document.getElementById('hud-zoom-readout'),

      bannerCycle: document.getElementById('banner-cycle-warning'),
      bannerCycleText: document.getElementById('banner-cycle-text'),
      bannerWire: document.getElementById('banner-wire-mode'),
      bannerWireText: document.getElementById('banner-wire-text'),

      btnRunInstant: document.getElementById('btn-run-instant'),
      btnRunStep: document.getElementById('btn-run-step'),
      btnMobileRun: document.getElementById('btn-mobile-run'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnDelete: document.getElementById('btn-delete-selected'),
      btnSample: document.getElementById('btn-load-sample'),
      btnPackageICOpen: document.getElementById('btn-package-ic-open'),

      clockBar: document.getElementById('clock-control-bar'),
      btnClockAuto: document.getElementById('btn-clock-auto'),
      btnClockTick: document.getElementById('btn-clock-tick'),

      evalFeedback: document.getElementById('eval-feedback-box'),
      truthTableHead: document.getElementById('truth-table-head'),
      truthTableBody: document.getElementById('truth-table-body'),
      truthTableSection: document.getElementById('truth-table-section'),

      inspectorDrawer: document.getElementById('inspector-drawer'),
      drawerGrabHandle: document.getElementById('drawer-grab-handle'),
      drawerSummaryText: document.getElementById('drawer-summary-text'),
      drawerToggleLabel: document.getElementById('drawer-toggle-label'),

      // Modals
      modalLevels: document.getElementById('modal-levels'),
      levelsModalBody: document.getElementById('levels-modal-body'),

      modalVictory: document.getElementById('modal-victory'),
      victoryTitle: document.getElementById('victory-title'),
      victorySummary: document.getElementById('victory-summary'),
      victoryStats: document.getElementById('victory-stats'),
      icNameInput: document.getElementById('ic-package-name'),
      icColorRow: document.getElementById('ic-color-row'),
      btnSaveVictoryIC: document.getElementById('btn-save-victory-ic'),
      icSavedNotice: document.getElementById('ic-saved-notice'),
      btnNextLevel: document.getElementById('btn-next-level'),

      toastContainer: document.getElementById('toast-container'),
    };

    this.selectedICColor = IC_COLORS[0];
    this._bindEvents();
    this._renderColorSwatches();
  }

  _bindEvents() {
    // Mobile Bottom Drawer expand/collapse
    this.els.drawerGrabHandle?.addEventListener('click', () => {
      this.toggleMobileDrawer();
    });

    // Close modals on backdrop click or [data-close-modal] buttons
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-close-modal');
        if (targetId) document.getElementById(targetId)?.classList.add('is-hidden');
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          backdrop.classList.add('is-hidden');
        }
      });
    });

    document.getElementById('btn-open-levels')?.addEventListener('click', () => {
      if (this.cb.onOpenLevelsModal) this.cb.onOpenLevelsModal();
    });

    this.els.btnSaveVictoryIC?.addEventListener('click', () => {
      const name = this.els.icNameInput?.value?.trim() || '';
      if (this.cb.onSaveCustomIC) {
        const ok = this.cb.onSaveCustomIC(name, this.selectedICColor);
        if (ok && this.els.icSavedNotice) {
          this.els.icSavedNotice.textContent = `Đã lưu chip "${name}" vào thanh công cụ!`;
          this.els.icSavedNotice.classList.remove('is-hidden');
        }
      }
    });

    this.els.btnNextLevel?.addEventListener('click', () => {
      this.els.modalVictory?.classList.add('is-hidden');
      if (this.cb.onNextLevel) this.cb.onNextLevel();
    });
  }

  _renderColorSwatches() {
    if (!this.els.icColorRow) return;
    this.els.icColorRow.innerHTML = '';
    IC_COLORS.forEach((hex) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-icon-only';
      btn.style.background = hex;
      btn.style.width = '28px';
      btn.style.height = '28px';
      btn.style.minHeight = '28px';
      btn.style.minWidth = '28px';
      btn.style.borderRadius = '50%';
      btn.style.border = hex === this.selectedICColor ? '2px solid #fff' : '2px solid transparent';
      btn.title = `Màu nhãn ${hex}`;
      btn.addEventListener('click', () => {
        this.selectedICColor = hex;
        this._renderColorSwatches();
      });
      this.els.icColorRow.appendChild(btn);
    });
  }

  toggleMobileDrawer(forceExpand) {
    if (!this.els.inspectorDrawer) return;
    const isExpanded =
      forceExpand !== undefined
        ? forceExpand
        : !this.els.inspectorDrawer.classList.contains('is-expanded');
    this.els.inspectorDrawer.classList.toggle('is-expanded', isExpanded);
    if (this.els.drawerToggleLabel) {
      this.els.drawerToggleLabel.textContent = isExpanded ? 'Thu gọn ▼' : 'Mở bảng ▲';
    }
  }

  /**
   * Updates header, objective card, hint, clock controls, and truth table for active level/mode.
   */
  renderLevelInfo(level, mode = 'campaign') {
    if (mode === 'sandbox') {
      this.els.levelCode.textContent = 'SANDBOX';
      this.els.levelTitle.textContent = 'Phòng Thí Nghiệm Tự Do';
      this.els.stageTag.textContent = 'Chế độ tự do • Mọi linh kiện';
      this.els.parBadge.textContent = 'Tự do sáng tạo';
      this.els.objectiveText.textContent =
        'Tự do lắp ghép cổng logic, xung nhịp Clock, D Flip-Flop, LED 7 thanh và đóng gói Custom IC của riêng bạn.';
      this.els.hintBox.textContent =
        'Mẹo: Nhấn nút "+ Tạo Màn Chơi" trên thanh đầu trang nếu muốn nhập bảng chân trị tùy chỉnh và chia sẻ link thử thách cho bạn bè!';
      this.els.truthTableSection?.classList.add('is-hidden');
      this.els.btnRunInstant?.classList.add('is-hidden');
      this.els.btnRunStep?.classList.add('is-hidden');
      this.els.btnMobileRun?.classList.add('is-hidden');
      this.els.btnSample?.classList.add('is-hidden');
      this.els.btnPackageICOpen?.classList.remove('is-hidden');
      this.els.clockBar?.classList.remove('is-hidden');
      if (this.els.drawerSummaryText) {
        this.els.drawerSummaryText.textContent = 'Sandbox • Chế độ mạch tự do';
      }
      this.clearEvalFeedback();
      return;
    }

    this.els.truthTableSection?.classList.remove('is-hidden');
    this.els.btnRunInstant?.classList.remove('is-hidden');
    this.els.btnRunStep?.classList.remove('is-hidden');
    this.els.btnMobileRun?.classList.remove('is-hidden');
    if (level.sampleCircuit) {
      this.els.btnSample?.classList.remove('is-hidden');
    } else {
      this.els.btnSample?.classList.add('is-hidden');
    }
    this.els.btnPackageICOpen?.classList.add('is-hidden');

    const stageObj = STAGES.find((s) => s.id === level.stage);
    this.els.levelCode.textContent = level.id || 'CUSTOM';
    this.els.levelTitle.textContent = level.title;
    this.els.stageTag.textContent = stageObj
      ? stageObj.title
      : 'Màn chơi tùy chỉnh (Custom URL)';
    this.els.parBadge.textContent =
      typeof level.par === 'number' ? `Định mức Par: ≤ ${level.par} cổng` : 'Không giới hạn Par';
    this.els.objectiveText.textContent = level.objective || '';
    this.els.hintBox.textContent = level.hint ? `Gợi ý: ${level.hint}` : '';
    this.els.hintBox.style.display = level.hint ? 'block' : 'none';

    const showClock = Boolean(level.isSequential || (level.clockInputs && level.clockInputs.length > 0));
    this.els.clockBar?.classList.toggle('is-hidden', !showClock);

    const rows = getNormalizedTestRows(level);
    if (this.els.drawerSummaryText) {
      const parTxt = typeof level.par === 'number' ? ` • Par ≤ ${level.par}` : '';
      this.els.drawerSummaryText.textContent = `Bảng chân trị (${rows.length} dòng)${parTxt}`;
    }

    this.clearEvalFeedback();
    this.renderTruthTable(level, null, -1);
  }

  /**
   * Renders the Gate & Custom IC Palette (adapts automatically to Desktop sidebar & Mobile bottom bar).
   * @param {Object} params
   * @param {Object|null} params.level
   * @param {string} params.mode
   * @param {Array<any>} params.customICs
   */
  renderPalette({ level, mode, customICs }) {
    if (!this.els.paletteContainer) return;
    this.els.paletteContainer.innerHTML = '';

    const createSection = (titleText, items) => {
      if (items.length === 0) return;
      const sec = document.createElement('div');
      sec.className = 'palette-section';

      const lbl = document.createElement('div');
      lbl.className = 'palette-section-label';
      lbl.textContent = titleText;
      sec.appendChild(lbl);

      const grid = document.createElement('div');
      grid.className = 'palette-grid';

      for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'palette-item';
        btn.title = item.tooltip || item.name;
        btn.setAttribute('data-spawn-type', item.type);
        if (item.customTypeId) {
          btn.setAttribute('data-custom-id', item.customTypeId);
        }

        btn.innerHTML = `
          ${renderPaletteGateIcon(item.type, item.color || '#569cd6')}
          <span class="palette-item-name">${this._escape(item.name)}</span>
        `;

        if (item.deletable && item.customTypeId) {
          const del = document.createElement('span');
          del.className = 'palette-ic-delete';
          del.title = `Xóa chip ${item.name}`;
          del.textContent = '×';
          del.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (this.cb.onDeleteCustomIC) {
              this.cb.onDeleteCustomIC(item.customTypeId, item.name);
            }
          });
          btn.appendChild(del);
        }

        btn.addEventListener('click', () => {
          if (this.cb.onSpawnComponent) {
            this.cb.onSpawnComponent({
              type: item.type,
              customTypeId: item.customTypeId || null,
              label: item.name,
            });
          }
        });

        grid.appendChild(btn);
      }

      sec.appendChild(grid);
      this.els.paletteContainer.appendChild(sec);
    };

    if (mode === 'sandbox') {
      createSection('Đầu vào / Đầu ra / Hiển thị', [
        { type: NODE_TYPES.INPUT, name: 'INPUT', tooltip: 'Công tắc đầu vào 0/1' },
        { type: NODE_TYPES.OUTPUT, name: 'OUTPUT', tooltip: 'Đèn đo đầu ra' },
        { type: NODE_TYPES.CLOCK, name: 'CLOCK', tooltip: 'Bộ phát xung nhịp tự động' },
        { type: NODE_TYPES.SEVEN_SEG, name: '7-SEG', tooltip: 'Đèn hiển thị LED 7 thanh' },
      ]);

      createSection('Cổng Logic & Flip-Flop', [
        NODE_TYPES.NAND,
        NODE_TYPES.NOT,
        NODE_TYPES.AND,
        NODE_TYPES.OR,
        NODE_TYPES.XOR,
        NODE_TYPES.NOR,
        NODE_TYPES.XNOR,
        NODE_TYPES.DFF,
      ].map((t) => ({
        type: t,
        name: GATE_DEFINITIONS[t].label,
        tooltip: `${GATE_DEFINITIONS[t].fullName}: ${GATE_DEFINITIONS[t].description}`,
      })));
    } else if (level) {
      const allowed =
        Array.isArray(level.allowedGates) && level.allowedGates.length > 0
          ? level.allowedGates
          : [
              NODE_TYPES.NAND,
              NODE_TYPES.NOT,
              NODE_TYPES.AND,
              NODE_TYPES.OR,
              NODE_TYPES.XOR,
              NODE_TYPES.NOR,
              NODE_TYPES.XNOR,
            ];

      createSection(
        'Cổng Logic cho phép',
        allowed.map((t) => ({
          type: t,
          name: GATE_DEFINITIONS[t]?.label || t,
          tooltip: GATE_DEFINITIONS[t]
            ? `${GATE_DEFINITIONS[t].fullName}: ${GATE_DEFINITIONS[t].description}`
            : t,
        }))
      );
    }

    // Custom ICs section
    const canUseIC = mode === 'sandbox' || (level && level.allowCustomIC !== false);
    if (canUseIC && Array.isArray(customICs) && customICs.length > 0) {
      createSection(
        'Vi mạch Custom IC của bạn',
        customICs.map((ic) => ({
          type: NODE_TYPES.CUSTOM_IC,
          customTypeId: ic.id,
          name: ic.name,
          color: ic.color,
          deletable: true,
          tooltip: `Custom IC "${ic.name}" (${ic.inputNames.join(',')} → ${ic.outputNames.join(',')}) • Chi phí: ${ic.primitiveGateCount} cổng gốc`,
        }))
      );
    }
  }

  /**
   * Renders the Truth Table and highlights pass/fail/active rows.
   * For large tables (e.g. 256 rows in 4-bit Adder), renders fast HTML and scrolls to any failing row!
   */
  renderTruthTable(level, evalResult = null, activeRowIndex = -1) {
    if (!this.els.truthTableHead || !this.els.truthTableBody || !level) return;

    const rows = getNormalizedTestRows(level);
    const resultMap = new Map();
    if (evalResult && Array.isArray(evalResult.rowResults)) {
      for (const r of evalResult.rowResults) {
        resultMap.set(r.rowIndex, r);
      }
    }

    // Header
    const inHeaders = level.inputs
      .map((name, idx) => {
        const cls = idx === level.inputs.length - 1 ? ' class="col-divider"' : '';
        return `<th${cls}>${this._escape(name)}</th>`;
      })
      .join('');

    const outHeaders = level.outputs
      .map((name) => `<th>${this._escape(name)}</th>`)
      .join('');

    this.els.truthTableHead.innerHTML = `<tr><th>#</th>${inHeaders}${outHeaders}<th>TT</th></tr>`;

    // Body rows
    const htmlRows = rows.map((row, idx) => {
      const rec = resultMap.get(idx);
      let trClass = '';
      let statusSymbol = '·';

      if (rec) {
        trClass = rec.passed ? 'row-pass' : 'row-fail';
        statusSymbol = rec.passed ? '✓' : '✗';
      } else if (idx === activeRowIndex) {
        trClass = 'row-active';
        statusSymbol = '▶';
      }

      const inCells = row.inputs
        .map((b, cIdx) => {
          const divCls = cIdx === row.inputs.length - 1 ? ' col-divider' : '';
          return `<td class="bit-${b}${divCls}">${b}</td>`;
        })
        .join('');

      const outCells = row.expected
        .map((exp, oIdx) => {
          if (rec && !rec.passed && rec.mismatchIndices.includes(oIdx)) {
            const act = rec.actual[oIdx] === null ? 'X' : rec.actual[oIdx];
            return `<td class="bit-x" title="Kỳ vọng: ${exp}, Thực tế: ${act}">${act}≠${exp}</td>`;
          }
          const bitCls = exp === 'X' ? 'bit-x' : `bit-${exp}`;
          return `<td class="${bitCls}">${exp}</td>`;
        })
        .join('');

      return `<tr class="${trClass}" data-row-index="${idx}" title="${this._escape(row.note || 'Nhấn để thử bộ đầu vào này trên mạch')}">
        <td class="bit-0">${idx + 1}</td>${inCells}${outCells}<td>${statusSymbol}</td>
      </tr>`;
    });

    this.els.truthTableBody.innerHTML = htmlRows.join('');

    // Row click -> apply inputs onto board
    this.els.truthTableBody.querySelectorAll('tr[data-row-index]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.getAttribute('data-row-index'));
        if (Number.isInteger(idx) && rows[idx] && this.cb.onSelectTruthRow) {
          this.cb.onSelectTruthRow(rows[idx].inputs, idx);
        }
      });
    });

    // Auto-scroll to failed or active row
    const focusIdx =
      evalResult && evalResult.failedRowIndex >= 0
        ? evalResult.failedRowIndex
        : activeRowIndex;
    if (focusIdx >= 0) {
      const rowEl = this.els.truthTableBody.querySelector(
        `tr[data-row-index="${focusIdx}"]`
      );
      rowEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  /**
   * Updates cycle warning banner AND locks/unlocks the Run Test buttons as required!
   * @param {Object} topology
   * @param {boolean} isSandbox
   */
  updateCycleState(topology, isSandbox = false) {
    const blocked = !isSandbox && Boolean(topology?.isCycleViolation);
    if (this.els.bannerCycle) {
      this.els.bannerCycle.classList.toggle('is-hidden', !blocked);
      if (blocked && this.els.bannerCycleText) {
        this.els.bannerCycleText.textContent =
          topology.internalCycleNodeIds?.length > 0
            ? 'Cảnh báo chu trình: Chip Custom IC chứa vòng lặp hồi tiếp trên màn mạch tổ hợp! Đã khóa nút Chạy.'
            : 'Phát hiện vòng lặp kín (Kahn Cycle)! Mạch tổ hợp không cho phép nối hồi tiếp. Đã khóa nút Chạy.';
      }
    }

    if (this.els.btnRunInstant) this.els.btnRunInstant.disabled = blocked;
    if (this.els.btnRunStep) this.els.btnRunStep.disabled = blocked;
    if (this.els.btnMobileRun) this.els.btnMobileRun.disabled = blocked;
  }

  /**
   * Shows or hides the Tap-to-Wire helper banner on canvas.
   */
  updateWireModeBanner(sourcePin) {
    if (!this.els.bannerWire) return;
    if (!sourcePin) {
      this.els.bannerWire.classList.add('is-hidden');
      return;
    }
    const targetType = sourcePin.direction === 'out' ? 'Đầu Vào' : 'Đầu Ra';
    this.els.bannerWireText.textContent = `Chế độ chạm nối dây: Hãy chạm vào chân ${targetType} để nối (chạm nền trống để hủy).`;
    this.els.bannerWire.classList.remove('is-hidden');
  }

  /**
   * Updates gate usage readout vs Par target.
   */
  updateGateStats({ componentCount, primitiveGateCount }, par = null) {
    if (!this.els.gateCounter) return;
    if (typeof par === 'number') {
      this.els.gateCounter.innerHTML = `Cổng gốc: <strong>${primitiveGateCount}</strong> / Par ${par} (${componentCount} khối)`;
      this.els.gateCounter.classList.toggle('over-par', primitiveGateCount > par);
    } else {
      this.els.gateCounter.innerHTML = `Linh kiện: <strong>${componentCount}</strong> (${primitiveGateCount} cổng gốc)`;
      this.els.gateCounter.classList.remove('over-par');
    }
  }

  updateHistoryButtons({ canUndo, canRedo }) {
    if (this.els.btnUndo) this.els.btnUndo.disabled = !canUndo;
    if (this.els.btnRedo) this.els.btnRedo.disabled = !canRedo;
  }

  updateDeleteButton(hasSelection) {
    if (this.els.btnDelete) this.els.btnDelete.disabled = !hasSelection;
  }

  updateZoomReadout(zoom) {
    if (this.els.zoomReadout) {
      this.els.zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
    }
  }

  showEvalFeedback(result) {
    if (!this.els.evalFeedback) return;
    this.els.evalFeedback.classList.remove('is-hidden', 'is-pass', 'is-fail');
    this.els.evalFeedback.classList.add(result.passed ? 'is-pass' : 'is-fail');

    let extraWarning = '';
    if (!result.passed && result.unconnectedWarnings?.length > 0) {
      const samplePin = result.unconnectedWarnings[0];
      extraWarning = ` (Phát hiện chân "${samplePin.pinName}" của "${samplePin.nodeLabel}" chưa nối dây)`;
    }
    this.els.evalFeedback.textContent = `${result.message}${extraWarning}`;

    // On mobile, automatically slide open drawer slightly or show feedback if test failed
    if (!result.passed && window.innerWidth < 768) {
      this.toggleMobileDrawer(true);
    }
  }

  clearEvalFeedback() {
    if (this.els.evalFeedback) {
      this.els.evalFeedback.classList.add('is-hidden');
      this.els.evalFeedback.textContent = '';
    }
  }

  /**
   * Opens the Level Select Modal showing all 4 Stages, custom levels, and progress badges.
   */
  openLevelsModal({ currentLevelId, mode, progress, customLevels }) {
    if (!this.els.modalLevels || !this.els.levelsModalBody) return;
    this.els.levelsModalBody.innerHTML = '';

    for (const stage of STAGES) {
      const block = document.createElement('div');
      block.className = 'stage-block';

      const stageLevels = LEVELS.filter((l) => l.stage === stage.id);
      block.innerHTML = `<h4 class="stage-heading" style="color:${stage.accent}">${this._escape(stage.title)}</h4>
        <div style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:4px;">${this._escape(stage.subtitle)}</div>`;

      const grid = document.createElement('div');
      grid.className = 'stage-levels-grid';

      for (const lv of stageLevels) {
        const prog = progress[lv.id];
        const card = document.createElement('button');
        card.type = 'button';
        card.className =
          'level-card' +
          (mode === 'campaign' && currentLevelId === lv.id ? ' is-current' : '');

        let badgeHtml = '<span style="color:var(--text-muted)">Chưa giải</span>';
        if (prog?.optimal) {
          badgeHtml = `<span class="badge-optimal">★ Tối ưu (${prog.bestGates}/${lv.par})</span>`;
        } else if (prog?.completed) {
          badgeHtml = `<span class="badge-done">✓ Đạt (${prog.bestGates}/${lv.par})</span>`;
        }

        card.innerHTML = `
          <div class="level-card-top">
            <span style="color:${stage.accent};font-weight:700;">Màn ${lv.id}</span>
            ${badgeHtml}
          </div>
          <div style="font-weight:700;font-size:0.88rem;color:var(--text-primary);">${this._escape(lv.shortTitle || lv.title)}</div>
          <div style="font-size:0.74rem;color:var(--text-secondary);">Par ≤ ${lv.par} cổng</div>
        `;

        card.addEventListener('click', () => {
          this.els.modalLevels.classList.add('is-hidden');
          if (this.cb.onSelectLevel) this.cb.onSelectLevel(lv.id);
        });
        grid.appendChild(card);
      }

      block.appendChild(grid);
      this.els.levelsModalBody.appendChild(block);
    }

    // Custom Saved Levels if any
    if (Array.isArray(customLevels) && customLevels.length > 0) {
      const cBlock = document.createElement('div');
      cBlock.className = 'stage-block';
      cBlock.innerHTML = `<h4 class="stage-heading" style="color:#f472b6">Màn chơi tùy chỉnh đã lưu</h4>`;
      const cGrid = document.createElement('div');
      cGrid.className = 'stage-levels-grid';

      customLevels.forEach((clv, idx) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'level-card';
        card.innerHTML = `
          <div class="level-card-top"><span style="color:#f472b6">CUSTOM #${idx + 1}</span></div>
          <div style="font-weight:700;font-size:0.88rem;">${this._escape(clv.title)}</div>
          <div style="font-size:0.74rem;color:var(--text-secondary);">${clv.inputs.length} IN → ${clv.outputs.length} OUT</div>
        `;
        card.addEventListener('click', () => {
          this.els.modalLevels.classList.add('is-hidden');
          if (this.cb.onLoadCustomLevel) this.cb.onLoadCustomLevel(clv);
        });
        cGrid.appendChild(card);
      });

      cBlock.appendChild(cGrid);
      this.els.levelsModalBody.appendChild(cBlock);
    }

    this.els.modalLevels.classList.remove('is-hidden');
  }

  /**
   * Opens the Victory Dialog with Optimal/Standard score breakdown & Custom IC packager!
   */
  openVictoryModal({ level, result, hasNextLevel }) {
    if (!this.els.modalVictory) return;

    this.els.victoryTitle.textContent = result.isOptimal
      ? '★ Chiến Thắng Tối Ưu (Optimal Par)!'
      : '✓ Hoàn Thành Màn Chơi (Đạt Chuẩn)!';

    this.els.victorySummary.textContent = result.message;
    this.els.victoryStats.innerHTML = `
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <span class="par-badge">Bảng chân trị: 100% (${result.totalRows}/${result.totalRows} dòng)</span>
        <span class="par-badge">Số cổng gốc sử dụng: ${result.gateStats.primitiveGateCount} ${
      result.par !== null ? `/ Par ${result.par}` : ''
    }</span>
      </div>
    `;

    if (this.els.icNameInput) {
      this.els.icNameInput.value =
        level.suggestedICName ||
        level.shortTitle?.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 12) ||
        'CUSTOM_IC';
    }
    if (this.els.icSavedNotice) {
      this.els.icSavedNotice.classList.add('is-hidden');
      this.els.icSavedNotice.textContent = '';
    }
    if (this.els.btnNextLevel) {
      this.els.btnNextLevel.style.display = hasNextLevel ? 'inline-flex' : 'none';
    }

    this.els.modalVictory.classList.remove('is-hidden');
  }

  /**
   * Displays a non-intrusive toast message.
   * @param {string} message
   * @param {number} [durationMs=2600]
   */
  showToast(message, durationMs = 2600) {
    if (!this.els.toastContainer) return;
    const el = document.createElement('div');
    el.className = 'toast-msg';
    el.textContent = message;
    this.els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, durationMs);
  }

  _escape(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
