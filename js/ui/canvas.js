/**
 * @fileoverview Interactive SVG PCB & IEEE Logic Gate Renderer.
 * Handles:
 * - Viewport pan/zoom transforms & Fit-to-Screen framing
 * - IEEE/ANSI vector gate silhouettes (AND, NAND, OR, NOR, XOR, XNOR, NOT)
 * - I/O toggle switches, Clock pulse blocks, D Flip-Flop, Custom IC DIP chips, 7-Segment LEDs
 * - Cubic Bezier signal wires (including clean backward feedback arcs)
 * - >= 44x44px touch hit-zones on every pin
 */

import { NODE_TYPES, decodeSevenSegment } from '../engine/gates.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.4;
export const GRID_SNAP = 10;

/**
 * Helper to create an SVG element with attributes.
 * @param {string} tag
 * @param {Record<string, string|number>} [attrs={}]
 * @returns {SVGElement}
 */
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

/**
 * Computes geometry & exact local pin offsets for any node type.
 * @param {import('../engine/graph.js').CircuitNode} node
 * @param {Map<string, any>} [customICRegistry]
 * @returns {{ width: number, height: number, inOffsets: Array<{x: number, y: number}>, outOffsets: Array<{x: number, y: number}> }}
 */
export function getNodeGeometry(node, customICRegistry = null) {
  switch (node.type) {
    case NODE_TYPES.INPUT:
    case NODE_TYPES.CLOCK:
      return {
        width: 92,
        height: 46,
        inOffsets: [],
        outOffsets: [{ x: 48, y: 0 }],
      };

    case NODE_TYPES.OUTPUT:
      return {
        width: 92,
        height: 46,
        inOffsets: [{ x: -48, y: 0 }],
        outOffsets: [],
      };

    case NODE_TYPES.NOT:
      return {
        width: 84,
        height: 52,
        inOffsets: [{ x: -46, y: 0 }],
        outOffsets: [{ x: 46, y: 0 }],
      };

    case NODE_TYPES.AND:
    case NODE_TYPES.NAND:
    case NODE_TYPES.OR:
    case NODE_TYPES.NOR:
    case NODE_TYPES.XOR:
    case NODE_TYPES.XNOR:
      return {
        width: 90,
        height: 62,
        inOffsets: [
          { x: -48, y: -17 },
          { x: -48, y: 17 },
        ],
        outOffsets: [{ x: 48, y: 0 }],
      };

    case NODE_TYPES.DFF:
      return {
        width: 104,
        height: 76,
        inOffsets: [
          { x: -54, y: -18 },
          { x: -54, y: 18 },
        ],
        outOffsets: [
          { x: 54, y: -18 },
          { x: 54, y: 18 },
        ],
      };

    case NODE_TYPES.SEVEN_SEG: {
      const count = 7;
      const spacing = 28;
      const totalH = (count - 1) * spacing + 40;
      const startY = -((count - 1) * spacing) / 2;
      return {
        width: 124,
        height: totalH,
        inOffsets: Array.from({ length: count }, (_, idx) => ({
          x: -64,
          y: startY + idx * spacing,
        })),
        outOffsets: [],
      };
    }

    case NODE_TYPES.CUSTOM_IC: {
      const inCount = node.inputs.length;
      const outCount = node.outputs.length;
      const maxPins = Math.max(inCount, outCount, 1);
      const pinSpacing = 32;
      const height = Math.max(64, (maxPins - 1) * pinSpacing + 42);
      const icDef =
        customICRegistry && node.customTypeId
          ? customICRegistry.get(node.customTypeId)
          : null;
      const nameLen = (icDef?.name || node.label || 'IC').length;
      const width = Math.max(114, nameLen * 8 + 56);
      const halfW = Math.round(width / 2) + 4;

      const inStartY = -((inCount - 1) * pinSpacing) / 2;
      const outStartY = -((outCount - 1) * pinSpacing) / 2;

      return {
        width,
        height,
        inOffsets: Array.from({ length: inCount }, (_, idx) => ({
          x: -halfW,
          y: inStartY + idx * pinSpacing,
        })),
        outOffsets: Array.from({ length: outCount }, (_, idx) => ({
          x: halfW,
          y: outStartY + idx * pinSpacing,
        })),
      };
    }

    default:
      return {
        width: 88,
        height: 56,
        inOffsets: node.inputs.map((_, idx) => ({ x: -46, y: idx * 28 - 14 })),
        outOffsets: node.outputs.map((_, idx) => ({ x: 46, y: idx * 28 })),
      };
  }
}

/**
 * Computes Cubic Bezier SVG path string between `(x1, y1)` and `(x2, y2)`.
 * Automatically forms a clean schematic arc when routing backward feedback wires (`x2 < x1`).
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {string}
 */
export function computeWireBezierPath(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;

  if (dx >= -12) {
    const pull = Math.max(54, Math.abs(dx) * 0.46);
    return `M ${x1} ${y1} C ${x1 + pull} ${y1}, ${x2 - pull} ${y2}, ${x2} ${y2}`;
  }

  // Feedback wire going right-to-left: curve smoothly around nodes
  const horizPull = Math.min(140, Math.max(75, Math.abs(dx) * 0.36));
  const vertLoop = Math.abs(dy) < 55 ? (y1 <= y2 ? -78 : 78) : 0;
  return `M ${x1} ${y1} C ${x1 + horizPull} ${y1 + vertLoop}, ${x2 - horizPull} ${y2 + vertLoop}, ${x2} ${y2}`;
}

/**
 * Generates polygon coordinates for a 7-segment LED digit centered at `(cx, cy)`.
 * Segments ordered `[a, b, c, d, e, f, g]`.
 */
function buildSevenSegmentPolygons(cx, cy, scale = 1) {
  // Digit box roughly 44 x 76 at scale 1
  const s = (pts) =>
    pts
      .map(([px, py]) => `${(cx + px * scale).toFixed(1)},${(cy + py * scale).toFixed(1)}`)
      .join(' ');

  return [
    // a (top horizontal)
    s([[-14, -34], [14, -34], [10, -28], [-10, -28]]),
    // b (top-right vertical)
    s([[16, -32], [16, -3], [10, -7], [10, -27]]),
    // c (bottom-right vertical)
    s([[16, 3], [16, 32], [10, 27], [10, 7]]),
    // d (bottom horizontal)
    s([[-14, 34], [14, 34], [10, 28], [-10, 28]]),
    // e (bottom-left vertical)
    s([[-16, 3], [-10, 7], [-10, 27], [-16, 32]]),
    // f (top-left vertical)
    s([[-16, -32], [-10, -27], [-10, -7], [-16, -3]]),
    // g (middle horizontal)
    s([[-13, 0], [-9, -3.5], [9, -3.5], [13, 0], [9, 3.5], [-9, 3.5]]),
  ];
}

/**
 * Produces compact inline SVG markup for toolbar palette icons (IEEE gate preview).
 * @param {string} type
 * @param {string} [accent='#569cd6']
 * @returns {string}
 */
export function renderPaletteGateIcon(type, accent = '#569cd6') {
  switch (type) {
    case NODE_TYPES.NOT:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-32" y1="0" x2="-18" y2="0" stroke="#94a3b8" stroke-width="2.2"/><polygon points="-18,-14 12,0 -18,14" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><circle cx="17" cy="0" r="4.2" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="22" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2.2"/></svg>`;
    case NODE_TYPES.AND:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-32" y1="-8" x2="-20" y2="-8" stroke="#94a3b8" stroke-width="2"/><line x1="-32" y1="8" x2="-20" y2="8" stroke="#94a3b8" stroke-width="2"/><path d="M-20,-14 L0,-14 A14,14 0 0,1 0,14 L-20,14 Z" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="14" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.NAND:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-32" y1="-8" x2="-20" y2="-8" stroke="#94a3b8" stroke-width="2"/><line x1="-32" y1="8" x2="-20" y2="8" stroke="#94a3b8" stroke-width="2"/><path d="M-20,-14 L-2,-14 A14,14 0 0,1 -2,14 L-20,14 Z" fill="#10212b" stroke="#22d3ee" stroke-width="2.2"/><circle cx="17" cy="0" r="4.2" fill="#10212b" stroke="#22d3ee" stroke-width="2.2"/><line x1="22" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.OR:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-32" y1="-8" x2="-16" y2="-8" stroke="#94a3b8" stroke-width="2"/><line x1="-32" y1="8" x2="-16" y2="8" stroke="#94a3b8" stroke-width="2"/><path d="M-22,-14 Q-4,-14 16,0 Q-4,14 -22,14 Q-11,0 -22,-14 Z" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="16" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.NOR:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-32" y1="-8" x2="-16" y2="-8" stroke="#94a3b8" stroke-width="2"/><line x1="-32" y1="8" x2="-16" y2="8" stroke="#94a3b8" stroke-width="2"/><path d="M-22,-14 Q-6,-14 12,0 Q-6,14 -22,14 Q-11,0 -22,-14 Z" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><circle cx="17.5" cy="0" r="4.2" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="22" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.XOR:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><path d="M-25,-14 Q-14,0 -25,14" fill="none" stroke="${accent}" stroke-width="2.2"/><path d="M-19,-14 Q-1,-14 18,0 Q-1,14 -19,14 Q-8,0 -19,-14 Z" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="18" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.XNOR:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><path d="M-26,-14 Q-15,0 -26,14" fill="none" stroke="${accent}" stroke-width="2.2"/><path d="M-20,-14 Q-4,-14 12,0 Q-4,14 -20,14 Q-9,0 -20,-14 Z" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><circle cx="17.5" cy="0" r="4" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><line x1="22" y1="0" x2="32" y2="0" stroke="#94a3b8" stroke-width="2"/></svg>`;
    case NODE_TYPES.DFF:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><rect x="-20" y="-15" width="40" height="30" rx="4" fill="#10212b" stroke="#a855f7" stroke-width="2.2"/><polyline points="-20,3 -13,8 -20,13" fill="none" stroke="#a855f7" stroke-width="2"/><text x="2" y="1" fill="#e2e8f0" font-size="10" font-family="monospace" text-anchor="middle" dominant-baseline="central">DFF</text></svg>`;
    case NODE_TYPES.CLOCK:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><rect x="-24" y="-14" width="48" height="28" rx="6" fill="#10212b" stroke="#a855f7" stroke-width="2.2"/><polyline points="-15,6 -15,-6 -5,-6 -5,6 5,6 5,-6 15,-6" fill="none" stroke="#22d3ee" stroke-width="2.2"/></svg>`;
    case NODE_TYPES.INPUT:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><rect x="-24" y="-13" width="42" height="26" rx="6" fill="#10212b" stroke="#00f5a0" stroke-width="2"/><text x="-3" y="1" fill="#00f5a0" font-size="11" font-weight="bold" font-family="monospace" text-anchor="middle" dominant-baseline="central">0/1</text><line x1="18" y1="0" x2="30" y2="0" stroke="#94a3b8" stroke-width="2.2"/></svg>`;
    case NODE_TYPES.OUTPUT:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><line x1="-30" y1="0" x2="-14" y2="0" stroke="#94a3b8" stroke-width="2.2"/><circle cx="3" cy="0" r="12" fill="#162632" stroke="#00f5a0" stroke-width="2.2"/><circle cx="3" cy="0" r="5" fill="#00f5a0"/></svg>`;
    case NODE_TYPES.SEVEN_SEG:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><rect x="-14" y="-16" width="28" height="32" rx="3" fill="#070d11" stroke="#38bdf8" stroke-width="1.8"/><text x="0" y="1" fill="#00f5a0" font-size="18" font-weight="bold" font-family="monospace" text-anchor="middle" dominant-baseline="central">8</text></svg>`;
    default:
      return `<svg class="palette-item-icon" viewBox="-36 -20 72 40"><rect x="-24" y="-14" width="48" height="28" rx="4" fill="#10212b" stroke="${accent}" stroke-width="2.2"/><path d="M-24,-5 A5,5 0 0,1 -24,5" fill="none" stroke="${accent}" stroke-width="2"/></svg>`;
  }
}

export class CircuitCanvas {
  /**
   * @param {SVGSVGElement} svgElement
   * @param {Object} [options={}]
   * @param {(zoom: number) => void} [options.onViewportChange]
   */
  constructor(svgElement, options = {}) {
    this.svg = svgElement;
    this.onViewportChange = options.onViewportChange || null;

    this.panX = 40;
    this.panY = 30;
    this.zoom = 1;

    this.selectedNodeId = null;
    this.selectedWireId = null;
    /** @type {Set<string>} */
    this.waveActiveNodeIds = new Set();

    /** @type {{ nodeId: string, direction: 'in' | 'out', pinIndex: number } | null} */
    this.wireSourcePin = null;
    /** @type {{ nodeId: string, direction: 'in' | 'out', pinIndex: number } | null} */
    this.wireCandidatePin = null;
    /** @type {{ x1: number, y1: number, x2: number, y2: number } | null} */
    this.previewWireCoords = null;

    /** @type {Object | null} */
    this.currentLevel = null;

    this._initSvgLayers();
  }

  _initSvgLayers() {
    this.svg.innerHTML = '';

    const defs = svgEl('defs');
    // Minor 20px PCB grid
    const minorPattern = svgEl('pattern', {
      id: 'pcb-minor-grid',
      width: 20,
      height: 20,
      patternUnits: 'userSpaceOnUse',
    });
    minorPattern.appendChild(
      svgEl('path', {
        d: 'M 20 0 L 0 0 0 20',
        fill: 'none',
        stroke: 'var(--pcb-grid-minor)',
        'stroke-width': 1,
      })
    );

    // Major 100px PCB grid
    const majorPattern = svgEl('pattern', {
      id: 'pcb-major-grid',
      width: 100,
      height: 100,
      patternUnits: 'userSpaceOnUse',
    });
    majorPattern.appendChild(
      svgEl('rect', { width: 100, height: 100, fill: 'url(#pcb-minor-grid)' })
    );
    majorPattern.appendChild(
      svgEl('path', {
        d: 'M 100 0 L 0 0 0 100',
        fill: 'none',
        stroke: 'var(--pcb-grid-major)',
        'stroke-width': 1.2,
      })
    );

    defs.appendChild(minorPattern);
    defs.appendChild(majorPattern);
    this.svg.appendChild(defs);

    // Infinite-feel grid background rect transformed via patternTransform
    this.gridPattern = majorPattern;
    this.bgRect = svgEl('rect', {
      class: 'pcb-background-rect',
      x: 0,
      y: 0,
      width: '100%',
      height: '100%',
      fill: 'url(#pcb-major-grid)',
    });
    this.svg.appendChild(this.bgRect);

    // Main world viewport group
    this.viewportGroup = svgEl('g', { class: 'pcb-viewport' });
    this.decorLayer = svgEl('g', { class: 'pcb-decor-layer' });
    this.wiresLayer = svgEl('g', { class: 'pcb-wires-layer' });
    this.previewLayer = svgEl('g', { class: 'pcb-preview-layer' });
    this.nodesLayer = svgEl('g', { class: 'pcb-nodes-layer' });

    this.viewportGroup.appendChild(this.decorLayer);
    this.viewportGroup.appendChild(this.wiresLayer);
    this.viewportGroup.appendChild(this.previewLayer);
    this.viewportGroup.appendChild(this.nodesLayer);
    this.svg.appendChild(this.viewportGroup);

    this._applyViewportTransform();
  }

  _applyViewportTransform() {
    const transformStr = `translate(${this.panX.toFixed(2)}, ${this.panY.toFixed(2)}) scale(${this.zoom.toFixed(4)})`;
    this.viewportGroup.setAttribute('transform', transformStr);
    this.gridPattern.setAttribute('patternTransform', transformStr);

    // Dynamically keep every .pin-hit-target >= 44x44 CSS pixels on screen regardless of zoom!
    const minWorldHitRadius = Math.max(22, Math.ceil(23 / Math.max(0.1, this.zoom)));
    if (this.nodesLayer) {
      this.nodesLayer.querySelectorAll('.pin-hit-target').forEach((circle) => {
        circle.setAttribute('r', String(minWorldHitRadius));
      });
    }

    if (this.onViewportChange) {
      this.onViewportChange(this.zoom);
    }
  }

  /**
   * Converts client `(clientX, clientY)` coordinates into circuit world `(x, y)` coordinates.
   * @param {number} clientX
   * @param {number} clientY
   * @returns {{ x: number, y: number }}
   */
  screenToWorld(clientX, clientY) {
    const rect = this.svg.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom,
    };
  }

  /**
   * Converts circuit world `(x, y)` coordinates into SVG element local pixel coordinates.
   * @param {number} worldX
   * @param {number} worldY
   * @returns {{ x: number, y: number }}
   */
  worldToLocalScreen(worldX, worldY) {
    return {
      x: worldX * this.zoom + this.panX,
      y: worldY * this.zoom + this.panY,
    };
  }

  /**
   * Translates the camera by screen delta `(dx, dy)`.
   * @param {number} dx
   * @param {number} dy
   */
  panBy(dx, dy) {
    this.panX += dx;
    this.panY += dy;
    this._applyViewportTransform();
  }

  /**
   * Zooms smoothly around a specific client screen anchor `(clientX, clientY)`.
   * @param {number} nextZoom
   * @param {number} [clientX]
   * @param {number} [clientY]
   */
  setZoomAt(nextZoom, clientX, clientY) {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
    const rect = this.svg.getBoundingClientRect();
    const anchorX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const anchorY = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    const worldBeforeX = (anchorX - this.panX) / this.zoom;
    const worldBeforeY = (anchorY - this.panY) / this.zoom;

    this.zoom = clamped;
    this.panX = anchorX - worldBeforeX * this.zoom;
    this.panY = anchorY - worldBeforeY * this.zoom;
    this._applyViewportTransform();
  }

  /**
   * Automatically centers and scales the viewport to frame all nodes in `graph` cleanly
   * on both Desktop and Mobile screens.
   * @param {import('../engine/graph.js').CircuitGraph} graph
   */
  fitToGraph(graph) {
    const rect = this.svg.getBoundingClientRect();
    const viewW = rect.width || 800;
    const viewH = rect.height || 520;

    if (!graph || graph.nodes.size === 0) {
      this.zoom = 1;
      this.panX = 40;
      this.panY = 40;
      this._applyViewportTransform();
      return;
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const node of graph.nodes.values()) {
      const geom = getNodeGeometry(node, graph.customICRegistry);
      minX = Math.min(minX, node.x - geom.width / 2 - 24);
      maxX = Math.max(maxX, node.x + geom.width / 2 + 24);
      minY = Math.min(minY, node.y - geom.height / 2 - 20);
      maxY = Math.max(maxY, node.y + geom.height / 2 + 20);
    }

    if (this.currentLevel && this.currentLevel.hasSevenSegmentPreview) {
      maxX += 165;
    }

    const isMobile = viewW < 768;
    const padX = isMobile ? 28 : 56;
    const padTop = isMobile ? 48 : 52;
    const padBottom = isMobile ? 96 : 64;

    const contentW = Math.max(240, maxX - minX);
    const contentH = Math.max(180, maxY - minY);
    const availW = Math.max(160, viewW - padX * 2);
    const availH = Math.max(140, viewH - padTop - padBottom);

    const idealZoom = Math.min(availW / contentW, availH / contentH, 1.15);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, idealZoom));

    const centerWorldX = (minX + maxX) / 2;
    const centerWorldY = (minY + maxY) / 2;

    this.panX = viewW / 2 - centerWorldX * this.zoom;
    this.panY = padTop + availH / 2 - centerWorldY * this.zoom;
    this._applyViewportTransform();
  }

  /**
   * Computes exact world coordinates `(x, y)` of a specific pin on `node`.
   * @param {import('../engine/graph.js').CircuitNode} node
   * @param {'in' | 'out'} direction
   * @param {number} pinIndex
   * @param {Map<string, any>} [registry]
   * @returns {{ x: number, y: number } | null}
   */
  getPinWorldPosition(node, direction, pinIndex, registry = null) {
    if (!node) return null;
    const geom = getNodeGeometry(node, registry);
    const list = direction === 'in' ? geom.inOffsets : geom.outOffsets;
    const offset = list[pinIndex];
    if (!offset) return null;
    return {
      x: node.x + offset.x,
      y: node.y + offset.y,
    };
  }

  /**
   * Updates only the live preview wire without rebuilding the entire circuit DOM.
   * @param {{ x1: number, y1: number, x2: number, y2: number } | null} coords
   */
  renderPreviewWire(coords) {
    this.previewWireCoords = coords;
    this.previewLayer.innerHTML = '';
    if (!coords) return;
    const d = computeWireBezierPath(coords.x1, coords.y1, coords.x2, coords.y2);
    this.previewLayer.appendChild(
      svgEl('path', {
        class: 'wire-preview-path',
        d,
      })
    );
  }

  /**
   * Full declarative SVG render of the `CircuitGraph`.
   * Fast and crisp for circuit graphs of 1–150 nodes.
   *
   * @param {import('../engine/graph.js').CircuitGraph} graph
   */
  render(graph) {
    this.decorLayer.innerHTML = '';
    this.wiresLayer.innerHTML = '';
    this.nodesLayer.innerHTML = '';

    const cycleNodeSet = new Set([
      ...(graph.lastTopology?.cycleNodeIds || []),
      ...(graph.lastTopology?.internalCycleNodeIds || []),
    ]);

    // 1. Optional Board-Mounted 7-Segment Preview Widget for Level 3-4
    if (this.currentLevel && this.currentLevel.hasSevenSegmentPreview) {
      this._renderLevelSevenSegPreview(graph);
    }

    // 2. Render all Cubic Bezier Wires
    for (const wire of graph.wires.values()) {
      const fromNode = graph.nodes.get(wire.fromNodeId);
      const toNode = graph.nodes.get(wire.toNodeId);
      if (!fromNode || !toNode) continue;

      const p1 = this.getPinWorldPosition(
        fromNode,
        'out',
        wire.fromPinIndex,
        graph.customICRegistry
      );
      const p2 = this.getPinWorldPosition(
        toNode,
        'in',
        wire.toPinIndex,
        graph.customICRegistry
      );
      if (!p1 || !p2) continue;

      const d = computeWireBezierPath(p1.x, p1.y, p2.x, p2.y);
      const sigClass =
        wire.value === 1 ? 'sig-1' : wire.value === 0 ? 'sig-0' : 'sig-null';

      const classes = ['wire-group', sigClass];
      if (wire.isCycleError) classes.push('is-cycle-error');
      if (this.selectedWireId === wire.id) classes.push('is-selected');

      const g = svgEl('g', {
        class: classes.join(' '),
        'data-wire-id': wire.id,
      });

      g.appendChild(svgEl('path', { class: 'wire-hit-path', d }));
      g.appendChild(svgEl('path', { class: 'wire-base-path', d }));
      g.appendChild(svgEl('path', { class: 'wire-pulse-path', d }));
      this.wiresLayer.appendChild(g);
    }

    // 3. Render Preview Wire if active
    this.renderPreviewWire(this.previewWireCoords);

    // 4. Render all Nodes & Pins
    for (const node of graph.nodes.values()) {
      const isCycleViolationNode = !graph.allowCycles && cycleNodeSet.has(node.id);
      const nodeEl = this._buildNodeElement(node, graph, isCycleViolationNode);
      this.nodesLayer.appendChild(nodeEl);
    }
  }

  _renderLevelSevenSegPreview(graph) {
    const outputs = graph.getOutputNodes();
    if (outputs.length < 7) return;
    const segValues = outputs.slice(0, 7).map((n) => (n.state.value === 1 ? 1 : 0));

    // Anchor to the right of output terminals
    const avgY =
      outputs.reduce((acc, n) => acc + n.y, 0) / Math.max(1, outputs.length);
    const maxOutX = Math.max(...outputs.map((n) => n.x));
    const cx = maxOutX + 135;
    const cy = avgY;

    const wrap = svgEl('g', { class: 'seven-seg-preview-board' });
    wrap.appendChild(
      svgEl('rect', {
        x: cx - 48,
        y: cy - 72,
        width: 96,
        height: 144,
        rx: 10,
        class: 'seven-seg-bezel',
      })
    );
    wrap.appendChild(
      svgEl('text', {
        x: cx,
        y: cy - 55,
        class: 'node-sub-label',
        'text-anchor': 'middle',
      })
    );
    const decoded = decodeSevenSegment(segValues);
    wrap.lastChild.textContent = decoded ? `LED: [ ${decoded} ]` : 'LED 7 THANH';

    const polys = buildSevenSegmentPolygons(cx, cy + 8, 1.25);
    polys.forEach((pts, idx) => {
      wrap.appendChild(
        svgEl('polygon', {
          points: pts,
          class: segValues[idx] === 1 ? 'seg-poly is-lit' : 'seg-poly',
        })
      );
    });

    this.decorLayer.appendChild(wrap);
  }

  _buildNodeElement(node, graph, isCycleViolationNode) {
    const geom = getNodeGeometry(node, graph.customICRegistry);
    const classes = ['circuit-node'];
    if (this.selectedNodeId === node.id) classes.push('is-selected');
    if (this.waveActiveNodeIds.has(node.id)) classes.push('is-wave-active');
    if (isCycleViolationNode) classes.push('is-cycle-node');

    const g = svgEl('g', {
      class: classes.join(' '),
      transform: `translate(${node.x}, ${node.y})`,
      'data-node-id': node.id,
      'data-type': node.type,
    });

    // Draw Gate/Terminal Body & IEEE Silhouette
    this._appendIEEEGateShape(g, node, geom, graph.customICRegistry);

    // Draw Input Pins (with >= 44x44px hit circles!)
    node.inputs.forEach((pin, idx) => {
      const offset = geom.inOffsets[idx];
      if (!offset) return;
      g.appendChild(this._buildPinGroup(node.id, 'in', idx, pin.value, offset));
    });

    // Draw Output Pins (with >= 44x44px hit circles!)
    node.outputs.forEach((pin, idx) => {
      const offset = geom.outOffsets[idx];
      if (!offset) return;
      g.appendChild(this._buildPinGroup(node.id, 'out', idx, pin.value, offset));
    });

    return g;
  }

  _buildPinGroup(nodeId, direction, pinIndex, signalValue, offset) {
    const sigClass =
      signalValue === 1 ? 'sig-1' : signalValue === 0 ? 'sig-0' : 'sig-null';
    const classes = ['pin-group', sigClass];

    if (
      this.wireSourcePin &&
      this.wireSourcePin.nodeId === nodeId &&
      this.wireSourcePin.direction === direction &&
      this.wireSourcePin.pinIndex === pinIndex
    ) {
      classes.push('is-wire-source');
    }
    if (
      this.wireCandidatePin &&
      this.wireCandidatePin.nodeId === nodeId &&
      this.wireCandidatePin.direction === direction &&
      this.wireCandidatePin.pinIndex === pinIndex
    ) {
      classes.push('is-wire-candidate');
    }

    const pg = svgEl('g', {
      class: classes.join(' '),
      transform: `translate(${offset.x}, ${offset.y})`,
      'data-pin-node': nodeId,
      'data-pin-dir': direction,
      'data-pin-index': pinIndex,
    });

    // >= 44x44px screen-space touch target even when zoomed out!
    const minWorldHitRadius = Math.max(22, Math.ceil(23 / Math.max(0.1, this.zoom)));
    pg.appendChild(
      svgEl('circle', { class: 'pin-hit-target', cx: 0, cy: 0, r: minWorldHitRadius })
    );
    pg.appendChild(svgEl('circle', { class: 'pin-halo', cx: 0, cy: 0, r: 13 }));
    pg.appendChild(svgEl('circle', { class: 'pin-visual', cx: 0, cy: 0, r: 6 }));
    return pg;
  }

  _appendIEEEGateShape(g, node, geom, registry) {
    switch (node.type) {
      case NODE_TYPES.INPUT: {
        const val = node.state.value === 1 ? 1 : 0;
        g.appendChild(
          svgEl('line', { x1: 32, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('rect', {
            x: -44,
            y: -21,
            width: 76,
            height: 42,
            rx: 8,
            class: 'node-body-shape',
          })
        );
        const labelText = svgEl('text', {
          x: -22,
          y: 0,
          class: 'node-label',
        });
        labelText.textContent = node.label;
        g.appendChild(labelText);

        // Interactive toggle button inside INPUT block
        const pill = svgEl('rect', {
          x: 0,
          y: -14,
          width: 26,
          height: 28,
          rx: 6,
          class: `input-toggle-pill val-${val}`,
          'data-toggle-input': node.id,
        });
        g.appendChild(pill);

        const bitTxt = svgEl('text', {
          x: 13,
          y: 0,
          class: `input-bit-text val-${val}`,
        });
        bitTxt.textContent = String(val);
        g.appendChild(bitTxt);
        break;
      }

      case NODE_TYPES.CLOCK: {
        const val = node.state.value === 1 ? 1 : 0;
        g.appendChild(
          svgEl('line', { x1: 32, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('rect', {
            x: -44,
            y: -21,
            width: 76,
            height: 42,
            rx: 8,
            class: 'node-body-shape',
          })
        );
        // Square-wave symbol
        g.appendChild(
          svgEl('polyline', {
            points: '-35,7 -35,-5 -26,-5 -26,7 -17,7 -17,-5 -10,-5',
            fill: 'none',
            stroke: val === 1 ? 'var(--sig-high)' : 'var(--accent-purple)',
            'stroke-width': 2,
          })
        );
        const pill = svgEl('rect', {
          x: 0,
          y: -14,
          width: 26,
          height: 28,
          rx: 6,
          class: `input-toggle-pill val-${val}`,
          'data-toggle-input': node.id,
        });
        g.appendChild(pill);
        const bitTxt = svgEl('text', {
          x: 13,
          y: 0,
          class: `input-bit-text val-${val}`,
        });
        bitTxt.textContent = String(val);
        g.appendChild(bitTxt);

        const sub = svgEl('text', {
          x: -22,
          y: 14,
          class: 'node-sub-label',
          'text-anchor': 'middle',
        });
        sub.textContent = node.label || 'CLK';
        g.appendChild(sub);
        break;
      }

      case NODE_TYPES.OUTPUT: {
        const val = node.state.value;
        const valKey = val === 1 ? '1' : val === 0 ? '0' : 'null';
        g.appendChild(
          svgEl('line', { x1: -48, y1: 0, x2: -32, y2: 0, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('rect', {
            x: -32,
            y: -21,
            width: 76,
            height: 42,
            rx: 8,
            class: 'node-body-shape',
          })
        );
        g.appendChild(
          svgEl('circle', {
            cx: -12,
            cy: 0,
            r: 12,
            class: `output-lamp val-${valKey}`,
          })
        );
        const bitTxt = svgEl('text', {
          x: -12,
          y: 0,
          class: 'node-label',
          style: val === 1 ? 'fill:#03140e' : '',
        });
        bitTxt.textContent = val === null ? 'X' : String(val);
        g.appendChild(bitTxt);

        const lbl = svgEl('text', { x: 19, y: 0, class: 'node-label' });
        lbl.textContent = node.label;
        g.appendChild(lbl);
        break;
      }

      case NODE_TYPES.NOT: {
        g.appendChild(
          svgEl('line', { x1: -46, y1: 0, x2: -28, y2: 0, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: 31, y1: 0, x2: 46, y2: 0, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('polygon', {
            points: '-28,-22 18,0 -28,22',
            class: 'node-body-shape',
          })
        );
        g.appendChild(
          svgEl('circle', { cx: 24.5, cy: 0, r: 6, class: 'node-body-shape' })
        );
        const t = svgEl('text', { x: -12, y: 0, class: 'node-sub-label', 'text-anchor': 'middle' });
        t.textContent = 'NOT';
        g.appendChild(t);
        break;
      }

      case NODE_TYPES.AND:
      case NODE_TYPES.NAND: {
        const isNand = node.type === NODE_TYPES.NAND;
        g.appendChild(
          svgEl('line', { x1: -48, y1: -17, x2: -32, y2: -17, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: -48, y1: 17, x2: -32, y2: 17, class: 'node-lead-line' })
        );
        const rightEnd = isNand ? 20 : 28;
        g.appendChild(
          svgEl('path', {
            d: `M -32 -25 L ${rightEnd - 24} -25 A 25 25 0 0 1 ${rightEnd - 24} 25 L -32 25 Z`,
            class: 'node-body-shape',
          })
        );
        if (isNand) {
          g.appendChild(
            svgEl('circle', { cx: 27, cy: 0, r: 6, class: 'node-body-shape' })
          );
          g.appendChild(
            svgEl('line', { x1: 33, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        } else {
          g.appendChild(
            svgEl('line', { x1: 29, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        }
        const t = svgEl('text', { x: -8, y: 0, class: 'node-sub-label', 'text-anchor': 'middle' });
        t.textContent = node.type;
        g.appendChild(t);
        break;
      }

      case NODE_TYPES.OR:
      case NODE_TYPES.NOR: {
        const isNor = node.type === NODE_TYPES.NOR;
        g.appendChild(
          svgEl('line', { x1: -48, y1: -17, x2: -26, y2: -17, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: -48, y1: 17, x2: -26, y2: 17, class: 'node-lead-line' })
        );
        const tipX = isNor ? 21 : 30;
        g.appendChild(
          svgEl('path', {
            d: `M -34 -25 Q -6 -25 ${tipX} 0 Q -6 25 -34 25 Q -18 0 -34 -25 Z`,
            class: 'node-body-shape',
          })
        );
        if (isNor) {
          g.appendChild(
            svgEl('circle', { cx: 27.5, cy: 0, r: 6, class: 'node-body-shape' })
          );
          g.appendChild(
            svgEl('line', { x1: 34, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        } else {
          g.appendChild(
            svgEl('line', { x1: 30, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        }
        const t = svgEl('text', { x: -8, y: 0, class: 'node-sub-label', 'text-anchor': 'middle' });
        t.textContent = node.type;
        g.appendChild(t);
        break;
      }

      case NODE_TYPES.XOR:
      case NODE_TYPES.XNOR: {
        const isXnor = node.type === NODE_TYPES.XNOR;
        g.appendChild(
          svgEl('line', { x1: -48, y1: -17, x2: -31, y2: -17, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: -48, y1: 17, x2: -31, y2: 17, class: 'node-lead-line' })
        );
        // Exclusive input arc
        g.appendChild(
          svgEl('path', {
            d: 'M -38 -25 Q -22 0 -38 25',
            fill: 'none',
            stroke: 'var(--gate-stroke)',
            'stroke-width': 2.3,
            'stroke-linecap': 'round',
          })
        );
        const tipX = isXnor ? 21 : 30;
        g.appendChild(
          svgEl('path', {
            d: `M -30 -25 Q -4 -25 ${tipX} 0 Q -4 25 -30 25 Q -15 0 -30 -25 Z`,
            class: 'node-body-shape',
          })
        );
        if (isXnor) {
          g.appendChild(
            svgEl('circle', { cx: 27.5, cy: 0, r: 6, class: 'node-body-shape' })
          );
          g.appendChild(
            svgEl('line', { x1: 34, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        } else {
          g.appendChild(
            svgEl('line', { x1: 30, y1: 0, x2: 48, y2: 0, class: 'node-lead-line' })
          );
        }
        const t = svgEl('text', { x: -5, y: 0, class: 'node-sub-label', 'text-anchor': 'middle' });
        t.textContent = node.type;
        g.appendChild(t);
        break;
      }

      case NODE_TYPES.DFF: {
        g.appendChild(
          svgEl('line', { x1: -54, y1: -18, x2: -42, y2: -18, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: -54, y1: 18, x2: -42, y2: 18, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: 42, y1: -18, x2: 54, y2: -18, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('line', { x1: 42, y1: 18, x2: 54, y2: 18, class: 'node-lead-line' })
        );
        g.appendChild(
          svgEl('rect', {
            x: -42,
            y: -34,
            width: 84,
            height: 68,
            rx: 6,
            class: 'node-body-shape',
          })
        );
        // IEEE Rising-edge clock wedge '>'
        g.appendChild(
          svgEl('polyline', {
            points: '-42,11 -32,18 -42,25',
            fill: 'none',
            stroke: 'var(--accent-purple)',
            'stroke-width': 2,
          })
        );
        const labels = [
          { x: -30, y: -18, txt: 'D', anchor: 'start' },
          { x: -29, y: 18, txt: 'CLK', anchor: 'start' },
          { x: 32, y: -18, txt: 'Q', anchor: 'end' },
          { x: 32, y: 18, txt: 'Q̄', anchor: 'end' },
        ];
        for (const l of labels) {
          const el = svgEl('text', {
            x: l.x,
            y: l.y,
            class: 'node-sub-label',
            'text-anchor': l.anchor,
          });
          el.textContent = l.txt;
          g.appendChild(el);
        }
        const qState = svgEl('text', { x: 2, y: -1, class: 'node-label' });
        qState.textContent = `Q=${node.state.q ?? 0}`;
        g.appendChild(qState);
        break;
      }

      case NODE_TYPES.SEVEN_SEG: {
        const halfW = geom.width / 2 - 12;
        const halfH = geom.height / 2;
        geom.inOffsets.forEach((off, idx) => {
          g.appendChild(
            svgEl('line', {
              x1: off.x,
              y1: off.y,
              x2: -halfW,
              y2: off.y,
              class: 'node-lead-line',
            })
          );
        });
        g.appendChild(
          svgEl('rect', {
            x: -halfW,
            y: -halfH,
            width: halfW * 2 + 10,
            height: geom.height,
            rx: 8,
            class: 'seven-seg-bezel',
          })
        );
        geom.inOffsets.forEach((off, idx) => {
          const t = svgEl('text', {
            x: -halfW + 8,
            y: off.y,
            class: 'node-sub-label',
            'text-anchor': 'start',
          });
          t.textContent = node.inputs[idx]?.name || '';
          g.appendChild(t);
        });
        const segs = node.state.segments || [0, 0, 0, 0, 0, 0, 0];
        const polys = buildSevenSegmentPolygons(16, 0, 1.35);
        polys.forEach((pts, idx) => {
          g.appendChild(
            svgEl('polygon', {
              points: pts,
              class: segs[idx] === 1 ? 'seg-poly is-lit' : 'seg-poly',
            })
          );
        });
        break;
      }

      case NODE_TYPES.CUSTOM_IC: {
        const icDef =
          registry && node.customTypeId ? registry.get(node.customTypeId) : null;
        const accent = icDef?.color || '#0ea5e9';
        const bodyW = geom.width - 16;
        const bodyH = geom.height;
        const halfW = bodyW / 2;
        const halfH = bodyH / 2;

        geom.inOffsets.forEach((off) => {
          g.appendChild(
            svgEl('line', {
              x1: off.x,
              y1: off.y,
              x2: -halfW,
              y2: off.y,
              class: 'node-lead-line',
            })
          );
        });
        geom.outOffsets.forEach((off) => {
          g.appendChild(
            svgEl('line', {
              x1: halfW,
              y1: off.y,
              x2: off.x,
              y2: off.y,
              class: 'node-lead-line',
            })
          );
        });

        g.appendChild(
          svgEl('rect', {
            x: -halfW,
            y: -halfH,
            width: bodyW,
            height: bodyH,
            rx: 7,
            class: 'node-body-shape',
            style: `stroke: ${accent}`,
          })
        );
        // Top DIP IC orientation notch + color stripe
        g.appendChild(
          svgEl('rect', {
            x: -halfW + 2,
            y: -halfH + 2,
            width: bodyW - 4,
            height: 6,
            rx: 3,
            fill: accent,
            opacity: 0.85,
          })
        );
        g.appendChild(
          svgEl('path', {
            d: `M -8 ${-halfH} A 8 8 0 0 0 8 ${-halfH}`,
            fill: 'var(--bg-pcb)',
            stroke: accent,
            'stroke-width': 1.8,
          })
        );

        const titleEl = svgEl('text', { x: 0, y: 0, class: 'node-label' });
        titleEl.textContent = icDef?.name || node.label || 'IC';
        g.appendChild(titleEl);

        node.inputs.forEach((pin, idx) => {
          const off = geom.inOffsets[idx];
          if (!off) return;
          const pt = svgEl('text', {
            x: -halfW + 7,
            y: off.y,
            class: 'node-sub-label',
            'text-anchor': 'start',
          });
          pt.textContent = pin.name.slice(0, 5);
          g.appendChild(pt);
        });

        node.outputs.forEach((pin, idx) => {
          const off = geom.outOffsets[idx];
          if (!off) return;
          const pt = svgEl('text', {
            x: halfW - 7,
            y: off.y,
            class: 'node-sub-label',
            'text-anchor': 'end',
          });
          pt.textContent = pin.name.slice(0, 5);
          g.appendChild(pt);
        });
        break;
      }

      default:
        break;
    }
  }
}
