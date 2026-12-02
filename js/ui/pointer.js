/**
 * @fileoverview Unified Pointer Events controller for Mouse & Multi-Touch (Desktop & Mobile).
 * Supports:
 * - >= 44x44px screen-space hit testing on every pin (resolved by nearest pin center)
 * - Simultaneous Drag-to-Wire and Tap-to-Wire (tap source pin -> tap target pin)
 * - Dragging nodes with optional grid snapping & single Undo snapshot on drop
 * - Interactive toggling of INPUT / CLOCK switches directly on the board
 * - 1-finger background Pan & 2-finger Pinch-to-Zoom + Mouse Wheel Zoom
 * - Safe cancellation if a node/wire is deleted mid-drag
 */

import { GRID_SNAP } from './canvas.js';

const PIN_MIN_SCREEN_HIT_RADIUS = 24; // Diameter 48px >= 44x44px requirement
const TAP_SLOP_PX = 9;

export class PointerController {
  /**
   * @param {Object} params
   * @param {import('./canvas.js').CircuitCanvas} params.canvas
   * @param {() => import('../engine/graph.js').CircuitGraph} params.getGraph
   * @param {Object} params.callbacks
   */
  constructor({ canvas, getGraph, callbacks }) {
    this.canvas = canvas;
    this.getGraph = getGraph;
    this.cb = callbacks || {};

    /** @type {Map<number, { clientX: number, clientY: number }>} */
    this.activePointers = new Map();

    /** @type {{ mode: string, pointerId?: number, [key: string]: any } | null} */
    this.gesture = null;

    /** @type {{ nodeId: string, direction: 'in' | 'out', pinIndex: number } | null} */
    this.tapWireSource = null;

    /** @type {{ type: string, customTypeId?: string } | null} */
    this.pendingPaletteTool = null;

    this.snapToGrid = true;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerCancel = this._onPointerCancel.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onContextMenu = this._onContextMenu.bind(this);

    this.attach();
  }

  attach() {
    const svg = this.canvas.svg;
    svg.addEventListener('pointerdown', this._onPointerDown);
    svg.addEventListener('pointermove', this._onPointerMove);
    svg.addEventListener('pointerup', this._onPointerUp);
    svg.addEventListener('pointercancel', this._onPointerCancel);
    svg.addEventListener('wheel', this._onWheel, { passive: false });
    svg.addEventListener('contextmenu', this._onContextMenu);
  }

  detach() {
    const svg = this.canvas.svg;
    svg.removeEventListener('pointerdown', this._onPointerDown);
    svg.removeEventListener('pointermove', this._onPointerMove);
    svg.removeEventListener('pointerup', this._onPointerUp);
    svg.removeEventListener('pointercancel', this._onPointerCancel);
    svg.removeEventListener('wheel', this._onWheel);
    svg.removeEventListener('contextmenu', this._onContextMenu);
  }

  /**
   * Safely aborts any in-flight wire drag, tap-to-wire selection, or node drag.
   * Called automatically when nodes are deleted, undone, or board is reset.
   */
  cancelActiveInteraction() {
    this.gesture = null;
    this.tapWireSource = null;
    this.canvas.wireSourcePin = null;
    this.canvas.wireCandidatePin = null;
    this.canvas.renderPreviewWire(null);
    if (this.cb.onWireModeChange) {
      this.cb.onWireModeChange(null);
    }
  }

  /**
   * Sets or clears a component selected in the palette for tap-to-place on canvas.
   * @param {{ type: string, customTypeId?: string, label?: string } | null} tool
   */
  setPendingPaletteTool(tool) {
    this.pendingPaletteTool = tool;
    if (tool) {
      this.tapWireSource = null;
      this.canvas.wireSourcePin = null;
      this.canvas.wireCandidatePin = null;
      this.canvas.renderPreviewWire(null);
    }
    if (this.cb.onPaletteToolChange) {
      this.cb.onPaletteToolChange(tool);
    }
  }

  /**
   * Finds the closest pin within a >= 44x44px screen-space touch zone.
   * Optionally filters to only pins compatible with `sourceDirection`.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @param {'in' | 'out' | null} [requireOppositeOf=null]
   * @returns {{ nodeId: string, direction: 'in' | 'out', pinIndex: number, worldX: number, worldY: number } | null}
   */
  findNearestPinAtScreen(clientX, clientY, requireOppositeOf = null) {
    const graph = this.getGraph();
    if (!graph) return null;

    const rect = this.canvas.svg.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const maxScreenDist = Math.max(PIN_MIN_SCREEN_HIT_RADIUS, 22 * this.canvas.zoom);

    let best = null;
    let bestDist = maxScreenDist;

    for (const node of graph.nodes.values()) {
      const checkPinList = (pins, dir) => {
        if (requireOppositeOf && dir === requireOppositeOf) return;
        for (const pin of pins) {
          const wp = this.canvas.getPinWorldPosition(
            node,
            dir,
            pin.index,
            graph.customICRegistry
          );
          if (!wp) continue;
          const sp = this.canvas.worldToLocalScreen(wp.x, wp.y);
          const dist = Math.hypot(localX - sp.x, localY - sp.y);
          if (dist <= bestDist) {
            bestDist = dist;
            best = {
              nodeId: node.id,
              direction: dir,
              pinIndex: pin.index,
              worldX: wp.x,
              worldY: wp.y,
            };
          }
        }
      };

      checkPinList(node.inputs, 'in');
      checkPinList(node.outputs, 'out');
    }

    return best;
  }

  /**
   * Normalizes a pair of opposite-direction pins into `(fromNodeId, fromPinIndex, toNodeId, toPinIndex)`
   * and requests the controller to add the wire.
   */
  _attemptConnectPins(pinA, pinB) {
    const graph = this.getGraph();
    if (!graph) return false;
    if (!graph.nodes.has(pinA.nodeId) || !graph.nodes.has(pinB.nodeId)) {
      return false;
    }
    if (pinA.direction === pinB.direction) {
      if (this.cb.onToast) {
        this.cb.onToast('Hãy nối từ một chân Đầu Ra sang một chân Đầu Vào.');
      }
      return false;
    }

    const outPin = pinA.direction === 'out' ? pinA : pinB;
    const inPin = pinA.direction === 'in' ? pinA : pinB;

    if (this.cb.onConnectWire) {
      return this.cb.onConnectWire(
        outPin.nodeId,
        outPin.pinIndex,
        inPin.nodeId,
        inPin.pinIndex
      );
    }
    return false;
  }

  _onContextMenu(e) {
    e.preventDefault();
    // Right-click on a wire or unlocked node deletes it quickly on desktop
    const wireGroup = e.target.closest?.('[data-wire-id]');
    if (wireGroup && this.cb.onDeleteWire) {
      this.cancelActiveInteraction();
      this.cb.onDeleteWire(wireGroup.getAttribute('data-wire-id'));
      return;
    }
    const nodeGroup = e.target.closest?.('[data-node-id]');
    if (nodeGroup && this.cb.onDeleteNode) {
      this.cancelActiveInteraction();
      this.cb.onDeleteNode(nodeGroup.getAttribute('data-node-id'));
    }
  }

  _onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.11 : 1 / 1.11;
    this.canvas.setZoomAt(this.canvas.zoom * factor, e.clientX, e.clientY);
  }

  _onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;

    const svg = this.canvas.svg;
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }

    this.activePointers.set(e.pointerId, {
      clientX: e.clientX,
      clientY: e.clientY,
    });

    // Multi-touch: 2 fingers -> switch immediately into Pinch-to-Zoom + Two-Finger Pan
    if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()];
      const midX = (pts[0].clientX + pts[1].clientX) / 2;
      const midY = (pts[0].clientY + pts[1].clientY) / 2;
      const dist = Math.max(10, Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY));

      // Rollback any partial node drag that started a few ms ago with finger #1
      if (this.gesture?.mode === 'DRAG_NODE' && this.gesture.nodeId) {
        const g = this.getGraph();
        if (g && g.nodes.has(this.gesture.nodeId)) {
          g.moveNode(this.gesture.nodeId, this.gesture.origNodeX, this.gesture.origNodeY);
          this.canvas.render(g);
        }
      }
      this.canvas.renderPreviewWire(null);
      this.canvas.wireCandidatePin = null;

      this.gesture = {
        mode: 'PINCH',
        prevMidX: midX,
        prevMidY: midY,
        prevDist: dist,
      };
      return;
    }

    if (this.activePointers.size > 2) return;

    const graph = this.getGraph();
    if (!graph) return;

    // 1. Check if pointer hit an INPUT / CLOCK toggle switch pill first (unless mid-wiring)
    const toggleTarget = e.target.closest?.('[data-toggle-input]');
    if (toggleTarget && !this.tapWireSource && !this.pendingPaletteTool) {
      const nodeId = toggleTarget.getAttribute('data-toggle-input');
      this.gesture = {
        mode: 'TOGGLE_INPUT',
        pointerId: e.pointerId,
        nodeId,
        startX: e.clientX,
        startY: e.clientY,
      };
      return;
    }

    // 2. Check >= 44x44px pin hit-zone (nearest pin center)
    const hitPin = this.findNearestPinAtScreen(e.clientX, e.clientY);
    if (hitPin && !this.pendingPaletteTool) {
      // If already in Tap-to-Wire mode with an active source pin:
      if (this.tapWireSource) {
        if (!graph.nodes.has(this.tapWireSource.nodeId)) {
          this.cancelActiveInteraction();
        } else if (
          this.tapWireSource.nodeId === hitPin.nodeId &&
          this.tapWireSource.direction === hitPin.direction &&
          this.tapWireSource.pinIndex === hitPin.pinIndex
        ) {
          // Tapping same pin again cancels tap-to-wire
          this.cancelActiveInteraction();
          this.canvas.render(graph);
          return;
        } else if (this.tapWireSource.direction !== hitPin.direction) {
          // Complete Tap-to-Wire connection!
          const sourceCopy = { ...this.tapWireSource };
          this.cancelActiveInteraction();
          this._attemptConnectPins(sourceCopy, hitPin);
          return;
        } else {
          // Same direction pin tapped -> switch active source pin to the newly tapped pin
          this.tapWireSource = {
            nodeId: hitPin.nodeId,
            direction: hitPin.direction,
            pinIndex: hitPin.pinIndex,
          };
          this.canvas.wireSourcePin = this.tapWireSource;
          if (this.cb.onWireModeChange) this.cb.onWireModeChange(this.tapWireSource);
          this.canvas.render(graph);
          return;
        }
      }

      // Start Drag-to-Wire (which also promotes to Tap-to-Wire if released quickly!)
      this.canvas.selectedNodeId = null;
      this.canvas.selectedWireId = null;
      this.canvas.wireSourcePin = {
        nodeId: hitPin.nodeId,
        direction: hitPin.direction,
        pinIndex: hitPin.pinIndex,
      };
      this.gesture = {
        mode: 'DRAG_WIRE',
        pointerId: e.pointerId,
        sourcePin: hitPin,
        startClientX: e.clientX,
        startClientY: e.clientY,
        movedBeyondSlop: false,
      };
      this.canvas.render(graph);
      return;
    }

    // 3. Check if pointer hit a Node body
    const nodeEl = e.target.closest?.('[data-node-id]');
    if (nodeEl && !this.pendingPaletteTool) {
      const nodeId = nodeEl.getAttribute('data-node-id');
      const node = graph.nodes.get(nodeId);
      if (node) {
        if (this.tapWireSource) {
          this.cancelActiveInteraction();
        }
        this.canvas.selectedNodeId = nodeId;
        this.canvas.selectedWireId = null;
        if (this.cb.onSelectionChange) {
          this.cb.onSelectionChange({ nodeId, wireId: null });
        }

        const worldPt = this.canvas.screenToWorld(e.clientX, e.clientY);
        this.gesture = {
          mode: 'DRAG_NODE',
          pointerId: e.pointerId,
          nodeId,
          origNodeX: node.x,
          origNodeY: node.y,
          grabOffsetX: node.x - worldPt.x,
          grabOffsetY: node.y - worldPt.y,
          startClientX: e.clientX,
          startClientY: e.clientY,
          hasMoved: false,
        };
        this.canvas.render(graph);
        return;
      }
    }

    // 4. Check if pointer hit a Wire curve
    const wireEl = e.target.closest?.('[data-wire-id]');
    if (wireEl && !this.pendingPaletteTool) {
      const wireId = wireEl.getAttribute('data-wire-id');
      if (this.tapWireSource) {
        this.cancelActiveInteraction();
      }
      this.canvas.selectedWireId = wireId;
      this.canvas.selectedNodeId = null;
      if (this.cb.onSelectionChange) {
        this.cb.onSelectionChange({ nodeId: null, wireId });
      }
      this.canvas.render(graph);
      this.gesture = {
        mode: 'SELECT_WIRE',
        pointerId: e.pointerId,
        wireId,
      };
      return;
    }

    // 5. Empty PCB background: start 1-finger Pan (or Tap on release to place tool / clear state)
    this.gesture = {
      mode: 'PAN',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      movedBeyondSlop: false,
    };
  }

  _onPointerMove(e) {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, {
        clientX: e.clientX,
        clientY: e.clientY,
      });
    }

    const graph = this.getGraph();
    if (!graph) return;

    // Update live preview wire when hovering on desktop in Tap-to-Wire mode
    if (!this.gesture && this.tapWireSource) {
      if (!graph.nodes.has(this.tapWireSource.nodeId)) {
        this.cancelActiveInteraction();
        return;
      }
      const srcNode = graph.nodes.get(this.tapWireSource.nodeId);
      const srcPos = this.canvas.getPinWorldPosition(
        srcNode,
        this.tapWireSource.direction,
        this.tapWireSource.pinIndex,
        graph.customICRegistry
      );
      if (srcPos) {
        const hoverPin = this.findNearestPinAtScreen(
          e.clientX,
          e.clientY,
          this.tapWireSource.direction
        );
        const dstPos = hoverPin
          ? { x: hoverPin.worldX, y: hoverPin.worldY }
          : this.canvas.screenToWorld(e.clientX, e.clientY);

        const coords =
          this.tapWireSource.direction === 'out'
            ? { x1: srcPos.x, y1: srcPos.y, x2: dstPos.x, y2: dstPos.y }
            : { x1: dstPos.x, y1: dstPos.y, x2: srcPos.x, y2: srcPos.y };
        this.canvas.renderPreviewWire(coords);
      }
      return;
    }

    if (!this.gesture) return;

    // 2-Finger Pinch-to-Zoom + Pan
    if (this.gesture.mode === 'PINCH' && this.activePointers.size >= 2) {
      const pts = [...this.activePointers.values()];
      const midX = (pts[0].clientX + pts[1].clientX) / 2;
      const midY = (pts[0].clientY + pts[1].clientY) / 2;
      const dist = Math.max(
        10,
        Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY)
      );

      const scaleDelta = dist / this.gesture.prevDist;
      this.canvas.panBy(midX - this.gesture.prevMidX, midY - this.gesture.prevMidY);
      this.canvas.setZoomAt(this.canvas.zoom * scaleDelta, midX, midY);

      this.gesture.prevMidX = midX;
      this.gesture.prevMidY = midY;
      this.gesture.prevDist = dist;
      return;
    }

    if (this.gesture.pointerId !== e.pointerId) return;

    if (this.gesture.mode === 'PAN') {
      const dx = e.clientX - this.gesture.lastClientX;
      const dy = e.clientY - this.gesture.lastClientY;
      if (
        Math.hypot(
          e.clientX - this.gesture.startClientX,
          e.clientY - this.gesture.startClientY
        ) > TAP_SLOP_PX
      ) {
        this.gesture.movedBeyondSlop = true;
      }
      this.canvas.panBy(dx, dy);
      this.gesture.lastClientX = e.clientX;
      this.gesture.lastClientY = e.clientY;
      return;
    }

    if (this.gesture.mode === 'DRAG_NODE') {
      // Guard if node was deleted mid-drag!
      if (!graph.nodes.has(this.gesture.nodeId)) {
        this.cancelActiveInteraction();
        return;
      }
      const dist = Math.hypot(
        e.clientX - this.gesture.startClientX,
        e.clientY - this.gesture.startClientY
      );
      if (dist > 4) {
        this.gesture.hasMoved = true;
      }
      const worldPt = this.canvas.screenToWorld(e.clientX, e.clientY);
      let nx = worldPt.x + this.gesture.grabOffsetX;
      let ny = worldPt.y + this.gesture.grabOffsetY;
      if (this.snapToGrid) {
        nx = Math.round(nx / GRID_SNAP) * GRID_SNAP;
        ny = Math.round(ny / GRID_SNAP) * GRID_SNAP;
      }
      graph.moveNode(this.gesture.nodeId, nx, ny);
      this.canvas.render(graph);
      return;
    }

    if (this.gesture.mode === 'DRAG_WIRE') {
      const src = this.gesture.sourcePin;
      // Guard if source node was deleted while dragging wire!
      if (!graph.nodes.has(src.nodeId)) {
        this.cancelActiveInteraction();
        this.canvas.render(graph);
        return;
      }

      if (
        Math.hypot(
          e.clientX - this.gesture.startClientX,
          e.clientY - this.gesture.startClientY
        ) > TAP_SLOP_PX
      ) {
        this.gesture.movedBeyondSlop = true;
      }

      const srcNode = graph.nodes.get(src.nodeId);
      const srcWorld = this.canvas.getPinWorldPosition(
        srcNode,
        src.direction,
        src.pinIndex,
        graph.customICRegistry
      );
      if (!srcWorld) return;

      const candidate = this.findNearestPinAtScreen(
        e.clientX,
        e.clientY,
        src.direction
      );
      const prevCand = this.canvas.wireCandidatePin;
      const candChanged =
        (prevCand?.nodeId || null) !== (candidate?.nodeId || null) ||
        (prevCand?.pinIndex ?? -1) !== (candidate?.pinIndex ?? -1);

      this.canvas.wireCandidatePin = candidate
        ? {
            nodeId: candidate.nodeId,
            direction: candidate.direction,
            pinIndex: candidate.pinIndex,
          }
        : null;

      const endWorld = candidate
        ? { x: candidate.worldX, y: candidate.worldY }
        : this.canvas.screenToWorld(e.clientX, e.clientY);

      const coords =
        src.direction === 'out'
          ? { x1: srcWorld.x, y1: srcWorld.y, x2: endWorld.x, y2: endWorld.y }
          : { x1: endWorld.x, y1: endWorld.y, x2: srcWorld.x, y2: srcWorld.y };

      if (candChanged) {
        this.canvas.previewWireCoords = coords;
        this.canvas.render(graph);
      } else {
        this.canvas.renderPreviewWire(coords);
      }
    }
  }

  _onPointerUp(e) {
    this.activePointers.delete(e.pointerId);
    try {
      this.canvas.svg.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const graph = this.getGraph();
    const gState = this.gesture;

    if (!gState) return;

    if (gState.mode === 'PINCH') {
      if (this.activePointers.size < 2) {
        this.gesture = null;
      }
      return;
    }

    if (gState.pointerId !== e.pointerId) return;
    this.gesture = null;

    if (!graph) return;

    if (gState.mode === 'TOGGLE_INPUT') {
      const moved = Math.hypot(e.clientX - gState.startX, e.clientY - gState.startY);
      if (moved <= TAP_SLOP_PX && this.cb.onToggleInputNode) {
        this.cb.onToggleInputNode(gState.nodeId);
      }
      return;
    }

    if (gState.mode === 'DRAG_NODE') {
      if (gState.hasMoved && graph.nodes.has(gState.nodeId)) {
        if (this.cb.onNodeMoved) {
          this.cb.onNodeMoved(gState.nodeId);
        }
      }
      return;
    }

    if (gState.mode === 'DRAG_WIRE') {
      const src = gState.sourcePin;
      this.canvas.wireCandidatePin = null;
      this.canvas.renderPreviewWire(null);

      if (!graph.nodes.has(src.nodeId)) {
        this.cancelActiveInteraction();
        this.canvas.render(graph);
        return;
      }

      const targetPin = this.findNearestPinAtScreen(
        e.clientX,
        e.clientY,
        src.direction
      );

      if (targetPin && targetPin.nodeId !== undefined) {
        this.canvas.wireSourcePin = null;
        this.tapWireSource = null;
        if (this.cb.onWireModeChange) this.cb.onWireModeChange(null);
        this._attemptConnectPins(src, targetPin);
        return;
      }

      // If pointer barely moved (< TAP_SLOP_PX), enter Tap-to-Wire mode!
      if (!gState.movedBeyondSlop) {
        this.tapWireSource = {
          nodeId: src.nodeId,
          direction: src.direction,
          pinIndex: src.pinIndex,
        };
        this.canvas.wireSourcePin = this.tapWireSource;
        if (this.cb.onWireModeChange) {
          this.cb.onWireModeChange(this.tapWireSource);
        }
        this.canvas.render(graph);
        return;
      }

      // Otherwise drag released on empty board -> cancel wire preview
      this.canvas.wireSourcePin = null;
      this.canvas.render(graph);
      return;
    }

    if (gState.mode === 'PAN') {
      if (!gState.movedBeyondSlop) {
        // Clean tap on empty canvas!
        if (this.pendingPaletteTool && this.cb.onPlaceComponentAt) {
          const worldPt = this.canvas.screenToWorld(e.clientX, e.clientY);
          const wx = this.snapToGrid
            ? Math.round(worldPt.x / GRID_SNAP) * GRID_SNAP
            : worldPt.x;
          const wy = this.snapToGrid
            ? Math.round(worldPt.y / GRID_SNAP) * GRID_SNAP
            : worldPt.y;
          this.cb.onPlaceComponentAt(this.pendingPaletteTool, wx, wy);
          return;
        }

        if (this.tapWireSource) {
          this.cancelActiveInteraction();
          this.canvas.render(graph);
          return;
        }

        if (this.canvas.selectedNodeId || this.canvas.selectedWireId) {
          this.canvas.selectedNodeId = null;
          this.canvas.selectedWireId = null;
          if (this.cb.onSelectionChange) {
            this.cb.onSelectionChange({ nodeId: null, wireId: null });
          }
          this.canvas.render(graph);
        }
      }
    }
  }

  _onPointerCancel(e) {
    this.activePointers.delete(e.pointerId);
    if (this.gesture && this.gesture.pointerId === e.pointerId) {
      this.gesture = null;
      this.canvas.wireCandidatePin = null;
      if (!this.tapWireSource) {
        this.canvas.wireSourcePin = null;
      }
      this.canvas.renderPreviewWire(null);
      const g = this.getGraph();
      if (g) this.canvas.render(g);
    }
  }
}
