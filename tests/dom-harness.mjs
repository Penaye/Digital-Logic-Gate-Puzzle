/**
 * Minimal, dependency-free DOM / SVG / Browser Globals harness for running
 * end-to-end UI + Pointer + App integration tests directly in Node.js!
 */

import fs from 'node:fs';

class MockClassList {
  constructor(owner) {
    this.owner = owner;
    this._set = new Set();
  }
  _syncFromAttr(str) {
    this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  _syncToAttr() {
    this.owner.attributes.set('class', [...this._set].join(' '));
  }
  add(...tokens) {
    for (const t of tokens) if (t) this._set.add(t);
    this._syncToAttr();
  }
  remove(...tokens) {
    for (const t of tokens) this._set.delete(t);
    this._syncToAttr();
  }
  toggle(token, force) {
    const shouldHave = force !== undefined ? Boolean(force) : !this._set.has(token);
    if (shouldHave) this._set.add(token);
    else this._set.delete(token);
    this._syncToAttr();
    return shouldHave;
  }
  contains(token) {
    return this._set.has(token);
  }
}

export class MockElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.style = {};
    this.listeners = new Map();
    this.classList = new MockClassList(this);
    this._textContent = '';
    this._innerHTML = '';
    this.value = '';
    this.disabled = false;
    this.width = 220;
    this.height = 220;
    this._drawnRects = 0;
    this._rect = { left: 0, top: 0, width: 900, height: 600, right: 900, bottom: 600 };
  }

  getContext(type) {
    if (type !== '2d') return null;
    const self = this;
    return {
      fillStyle: '#000000',
      fillRect() {
        self._drawnRects += 1;
      },
      clearRect() {},
    };
  }

  get id() {
    return this.attributes.get('id') || '';
  }
  set id(v) {
    this.setAttribute('id', v);
  }

  get className() {
    return this.attributes.get('class') || '';
  }
  set className(v) {
    this.setAttribute('class', v);
  }

  get textContent() {
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join('') + this._textContent;
    }
    return this._textContent;
  }
  set textContent(v) {
    this.children = [];
    this._textContent = String(v ?? '');
  }

  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(html) {
    this._innerHTML = String(html ?? '');
    this.children = parseSimpleHTMLFragment(this._innerHTML, this.ownerDocument, this);
  }

  get lastChild() {
    return this.children[this.children.length - 1] || null;
  }

  setAttribute(name, val) {
    const str = String(val);
    this.attributes.set(name, str);
    if (name === 'class') {
      this.classList._syncFromAttr(str);
    }
    if (name === 'id' && this.ownerDocument) {
      this.ownerDocument._idMap.set(str, this);
    }
    if (name === 'disabled') {
      this.disabled = true;
    }
    if (name === 'value' && !this.value) {
      this.value = str;
    }
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  appendChild(child) {
    if (child.parentElement) {
      child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
    }
    child.parentElement = this;
    this.children.push(child);
    this._registerSubtreeIds(child);
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }

  _registerSubtreeIds(el) {
    if (!this.ownerDocument) return;
    const eid = el.getAttribute?.('id');
    if (eid) this.ownerDocument._idMap.set(eid, el);
    for (const c of el.children || []) {
      this._registerSubtreeIds(c);
    }
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    if (!this.listeners.has(type)) return;
    this.listeners.set(
      type,
      this.listeners.get(type).filter((f) => f !== fn)
    );
  }

  dispatchEvent(event) {
    event.target = event.target || this;
    event.currentTarget = this;
    event.preventDefault = event.preventDefault || (() => {});
    event.stopPropagation =
      event.stopPropagation ||
      (() => {
        event._stopped = true;
      });
    const list = this.listeners.get(event.type) || [];
    for (const fn of [...list]) {
      fn(event);
    }
    if (!event._stopped && event.bubbles !== false && this.parentElement) {
      this.parentElement.dispatchEvent(event);
    }
  }

  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click', bubbles: true });
  }

  getBoundingClientRect() {
    return { ...this._rect };
  }

  setPointerCapture() {}
  releasePointerCapture() {}
  scrollIntoView() {}

  matches(selector) {
    const s = selector.trim();
    if (s.startsWith('#')) return this.id === s.slice(1);
    if (s.startsWith('.') && !s.includes('[')) {
      const classes = s.split('.').filter(Boolean);
      return classes.length > 0 && classes.every((c) => this.classList.contains(c));
    }
    // tag[attr="val"] or [attr="val"] or [attr]
    const attrMatch = s.match(/^([a-zA-Z0-9_-]*)\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
    if (attrMatch) {
      const [, tagPart, attrName, attrVal] = attrMatch;
      if (tagPart && this.tagName !== tagPart.toUpperCase()) return false;
      if (!this.attributes.has(attrName)) return false;
      if (attrVal !== undefined && this.attributes.get(attrName) !== attrVal) return false;
      return true;
    }
    return this.tagName === s.toUpperCase();
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches && cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector) {
    const results = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function parseSimpleHTMLFragment(html, doc, parent) {
  const rootChildren = [];
  const stack = [{ children: rootChildren, el: parent }];
  const tagRegex = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  const voidTags = new Set(['META', 'LINK', 'INPUT', 'BR', 'HR', 'IMG', 'LINE', 'CIRCLE', 'RECT', 'PATH', 'POLYGON', 'POLYLINE']);
  let m;

  while ((m = tagRegex.exec(html)) !== null) {
    const [full, tagName, attrStr, textNode] = m;
    if (textNode !== undefined) {
      const top = stack[stack.length - 1];
      if (top.el && textNode.trim()) {
        top.el._textContent += textNode.trim();
      }
      continue;
    }
    const isClosing = full.startsWith('</');
    if (isClosing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClosing = full.endsWith('/>') || voidTags.has(tagName.toUpperCase());
    const el = new MockElement(tagName, doc);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const k = am[1];
      if (k === '/') continue;
      el.setAttribute(k, am[2] !== undefined ? am[2] : '');
    }
    const currentParent = stack[stack.length - 1];
    el.parentElement = currentParent.el || null;
    currentParent.children.push(el);
    if (el.id && doc) doc._idMap.set(el.id, el);

    if (!selfClosing) {
      stack.push({ children: el.children, el });
    }
  }
  return rootChildren;
}

export function installMockBrowserEnv(indexHtmlPath) {
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const storageMap = new Map();

  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const docListeners = new Map();
  const winListeners = new Map();

  const document = {
    _idMap: new Map(),
    body: null,
    activeElement: null,
    createElement: (tag) => new MockElement(tag, document),
    createElementNS: (_ns, tag) => new MockElement(tag, document),
    getElementById: (id) => document._idMap.get(id) || null,
    querySelectorAll: (sel) => document.body.querySelectorAll(sel),
    querySelector: (sel) => document.body.querySelector(sel),
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
  };

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyEl = new MockElement('BODY', document);
  document.body = bodyEl;
  bodyEl.innerHTML = bodyMatch ? bodyMatch[1] : html;

  const locationObj = {
    protocol: 'https:',
    origin: 'https://example.github.io',
    pathname: '/logic-gate-puzzle/',
    search: '',
    hash: '',
    get href() {
      return `${this.origin}${this.pathname}${this.search}${this.hash}`;
    },
  };

  const windowObj = {
    document,
    localStorage,
    location: locationObj,
    innerWidth: 1280,
    innerHeight: 800,
    navigator: {
      clipboard: {
        writeText: async () => {},
      },
    },
    history: {
      replaceState: (_s, _t, url) => {
        const idx = String(url).indexOf('#');
        locationObj.hash = idx >= 0 ? String(url).slice(idx) : '';
      },
    },
    requestAnimationFrame: (cb) => {
      cb();
      return 1;
    },
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of winListeners.get(ev.type) || []) fn(ev);
    },
  };

  globalThis.window = windowObj;
  globalThis.document = document;
  globalThis.localStorage = localStorage;
  globalThis.location = locationObj;
  globalThis.requestAnimationFrame = windowObj.requestAnimationFrame;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: windowObj.navigator,
      configurable: true,
    });
  } catch {
    // Node 24 defines global navigator getter; leave intact if non-configurable
  }

  return { window: windowObj, document, localStorage, location: locationObj };
}
