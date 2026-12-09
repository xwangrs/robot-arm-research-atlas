import {bendCurve, boundsOf, curveDragInfluence, edgeGeometry, zoomAt} from './geometry.js';

const $ = id => document.getElementById(id);
const viewport = $('viewport');
const world = $('world');
const portrait = matchMedia('(max-width: 720px)');
const svgNS = 'http://www.w3.org/2000/svg';
const cards = new Map();
const curves = new Map();
const studyDialog = $('study-dialog');
const links = [];
const memoryMethods = ['method-frames', 'method-ttt'];
const efficiencyQuestions = ['inference-efficiency', 'sample-efficiency'];
const base = new Map();
const history = [];
const pointers = new Map();
let offsets = new Map();
let view = {x: 0, y: 0, scale: 1};
let drag = null;
let suppressStudyClick = false;
let fitted = true;
let currentMode = '';
let layoutFrame = 0;

function applyView(next) {
  view = next;
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  $('zoom-value').textContent = Math.round(view.scale * 100) + '%';
}

function fit() {
  if (!base.size) return;
  const boxes = Array.from(cards.keys(), box);
  for (const {path} of links) boxes.push(path.getBBox());
  const bounds = boundsOf(boxes);
  const padding = portrait.matches ? 10 : 22;
  const width = viewport.clientWidth, height = viewport.clientHeight;
  const scale = Math.min(1, (width - 2 * padding) / bounds.width, (height - 2 * padding) / bounds.height);
  if (scale <= 0) return;
  applyView({
    x: width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: height / 2 - (bounds.y + bounds.height / 2) * scale,
    scale
  });
  fitted = true;
}

function zoom(factor, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
  fitted = false;
  applyView(zoomAt(view, factor, x, y));
}

function offset(id) {
  return offsets.get(id) || {x: 0, y: 0};
}

function box(id) {
  const card = cards.get(id), origin = base.get(id), delta = offset(id);
  return {x: origin.x + delta.x, y: origin.y + delta.y, width: card.offsetWidth, height: card.offsetHeight};
}

function placeCard(id) {
  const {x, y} = box(id);
  cards.get(id).style.transform = `translate(${x}px, ${y}px)`;
}

// A separate attachment point makes incoming and outgoing curves individually selectable.
function portFraction(edges, id, endpoint) {
  const index = edges.findIndex(edge => edge[endpoint] === id);
  return edges.length > 1 ? 0.23 + 0.54 * index / (edges.length - 1) : 0.5;
}

function updateLinks() {
  const edges = links.map(link => link.edge);
  const memoryBranches = edges.filter(edge => edge.from_id === 'memory-stability-plasticity');
  const topics = memoryBranches.filter(edge => !memoryMethods.includes(edge.to_id));
  const methods = memoryBranches.filter(edge => memoryMethods.includes(edge.to_id));
  for (const {edge, path, hit, label} of links) {
    const a = box(edge.from_id), b = box(edge.to_id);
    const methodEdge = methods.includes(edge);
    const siblings = methodEdge ? methods : topics.includes(edge) ? topics : edges.filter(e => e.from_id === edge.from_id);
    const sourcePort = portFraction(siblings, edge.to_id, 'to_id');
    const targetPort = portFraction(edges.filter(e => e.to_id === edge.to_id), edge.from_id, 'from_id');
    let geometry = edgeGeometry(a, b, {self: edge.from_id === edge.to_id});
    if (!portrait.matches && methodEdge && b.y >= a.y + a.height) {
      const sx = a.x + sourcePort * a.width, sy = a.y + a.height;
      const tx = b.x + b.width / 2, ty = b.y, middle = (sy + ty) / 2;
      geometry = {path: `M ${sx} ${sy} C ${sx} ${middle} ${tx} ${middle} ${tx} ${ty}`, x: (sx + tx) / 2, y: middle};
    } else if (!portrait.matches && a.x + a.width < b.x) {
      const sx = a.x + a.width, tx = b.x, middle = (sx + tx) / 2;
      const sy = a.y + sourcePort * a.height, ty = b.y + targetPort * b.height;
      geometry = {path: `M ${sx} ${sy} C ${middle} ${sy} ${middle} ${ty} ${tx} ${ty}`, x: middle, y: (sy + ty) / 2};
    }
    if (portrait.matches && b.y >= a.y + a.height) {
      if (edge.from_id === 'generalization') {
        // The five curves travel through different points in the gap between study cards.
        const center = a.x + a.width / 2;
        const sx = center + 30 * (sourcePort - 0.5), sy = a.y + a.height;
        const tx = Math.max(b.x, Math.min(center, b.x + b.width));
        const ty = tx === center ? b.y : b.y + b.height / 2;
        const midY = (sy + ty) / 2, controlY = tx === center ? midY : ty;
        geometry.path = `M ${sx} ${sy} C ${sx} ${midY} ${sx} ${controlY} ${tx} ${ty}`;
      } else if (methodEdge) {
        // The two method curves leave the bottom and enter the cards through the center aisle.
        const sx = a.x + a.width / 2 + 30 * (0.5 - sourcePort), sy = a.y + a.height;
        const tx = b.x, ty = b.y + b.height / 2;
        geometry.path = `M ${sx} ${sy} C ${sx} ${(sy + ty) / 2} ${sx} ${ty} ${tx} ${ty}`;
      } else if (topics.includes(edge)) {
        // The longest curve leaves the top port so the four left arcs nest.
        const sy = a.y + a.height * (1 - sourcePort), ty = b.y + b.height / 2;
        const outside = Math.min(a.x, b.x) - (18 + (ty - sy) * 0.085);
        geometry.path = `M ${a.x} ${sy} C ${outside} ${sy} ${outside} ${ty} ${b.x} ${ty}`;
      } else if (edge.to_id === 'memory-stability-plasticity') {
        const sx = a.x + a.width / 2, sy = a.y + a.height;
        const tx = b.x + b.width / 4, ty = b.y, middle = (sy + ty) / 2;
        geometry.path = `M ${sx} ${sy} C ${sx} ${middle} ${tx} ${middle} ${tx} ${ty}`;
      } else if (edge.from_id === 'policy' && efficiencyQuestions.includes(edge.to_id)) {
        const tx = b.x + b.width / 2, ty = b.y;
        const sx = Math.max(a.x, Math.min(tx, a.x + a.width)), sy = a.y + a.height;
        const midY = (sy + ty) / 2;
        geometry.path = `M ${sx} ${sy} C ${sx} ${midY} ${tx} ${midY} ${tx} ${ty}`;
      } else if (edge.from_id === 'policy' && (edge.to_id === 'memory' || edge.to_id === 'closed-loop-error')) {
        // Reach the second row through the gap between the two efficiency questions.
        const left = edge.to_id === 'memory';
        const sx = a.x + a.width / 2 + (left ? -15 : 15), sy = a.y + a.height;
        const tx = left ? b.x + b.width : b.x, ty = b.y + b.height / 2;
        geometry.path = `M ${sx} ${sy} C ${sx} ${(sy + ty) / 2} ${sx} ${ty} ${tx} ${ty}`;
      } else if (topics.length && edge.from_id === 'policy' && edge.to_id === 'generalization') {
        const sy = a.y + a.height / 2, ty = b.y + b.height / 2;
        const outside = Math.max(a.x + a.width, b.x + b.width) + 42;
        geometry.path = `M ${a.x + a.width} ${sy} C ${outside} ${sy} ${outside} ${ty} ${b.x + b.width} ${ty}`;
      } else if (edge.from_id === 'root' && edge.to_id === 'policy') {
        const left = box('external'), right = box('video');
        const sx = a.x + a.width * 0.83, sy = a.y + a.height;
        const tx = b.x + b.width / 2, ty = b.y;
        const gapX = (left.x + left.width + right.x) / 2;
        const gapY = Math.min(left.y, right.y), midY = (sy + gapY) / 2;
        geometry.path = `M ${sx} ${sy} C ${sx} ${midY} ${gapX} ${midY} ${gapX} ${gapY} C ${gapX} ${gapY + (ty - gapY) / 2} ${tx} ${ty - 4} ${tx} ${ty}`;
      }
    }
    const bend = offsets.get(hit.dataset.curve);
    const d = bend ? bendCurve(geometry.path, bend) : geometry.path;
    path.setAttribute('d', d);
    hit.setAttribute('d', d);
    if (label) {
      if (bend) {
        const middle = path.getPointAtLength(path.getTotalLength() / 2);
        geometry.x = middle.x;
        geometry.y = middle.y;
      }
      const attribute = edge.to_id === 'instruction-complexity';
      label.style.display = portrait.matches && !attribute ? 'none' : '';
      const dx = attribute ? (portrait.matches ? 0 : 28) : edge.to_id === 'policy' ? 0 : -5;
      label.setAttribute('x', geometry.x + dx);
      label.setAttribute('y', geometry.y - 8);
    }
  }
}

function storageKey() { return 'robot-arm-atlas:offline:scope-v1:' + currentMode; }

function readOffsets() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey()) || '{}');
    return new Map(Object.entries(stored).filter(([id, p]) =>
      (cards.has(id) || curves.has(id)) && Number.isFinite(p?.x) && Number.isFinite(p?.y)));
  } catch { return new Map(); }
}

function persist() {
  try {
    if (offsets.size) localStorage.setItem(storageKey(), JSON.stringify(Object.fromEntries(offsets)));
    else localStorage.removeItem(storageKey());
  } catch { /* Private or read-only file contexts can still use the current layout. */ }
  $('undo-move').disabled = history.length === 0;
}

function move(id, delta) {
  if (delta.x === 0 && delta.y === 0) offsets.delete(id);
  else offsets.set(id, delta);
  if (cards.has(id)) placeCard(id);
  updateLinks();
}

function finishMove() {
  if (drag) {
    const {id, before} = drag;
    drag.element.classList.remove('dragging');
    const after = offset(id);
    if (after.x !== before.x || after.y !== before.y) {
      history.push({id, before});
      persist();
    }
  }
  drag = null;
}

function resetLayout() {
  finishMove();
  if (offsets.size) history.push({layout: new Map(offsets)});
  offsets.clear();
  persist();
  for (const id of cards.keys()) placeCard(id);
  updateLinks();
  fit();
}

function undoMove() {
  finishMove();
  const last = history.pop();
  if (!last) return;
  if (last.layout) {
    offsets = last.layout;
    for (const id of cards.keys()) placeCard(id);
    updateLinks();
    if (fitted) fit();
  } else {
    move(last.id, last.before);
  }
  persist();
}

function hasInstructionBranch() {
  return ['instruction-complexity', 'instruction-simple', 'instruction-complex'].every(id => cards.has(id));
}

function collectLevels() {
  // Rank by actual edges. A child may occur before its parent in the input.
  const levels = new Map([...cards.keys()].map(id => [id, 0]));
  for (let pass = 0; pass < cards.size - 1; pass++) {
    let changed = false;
    for (const {edge} of links) {
      const level = levels.get(edge.from_id) + 1;
      if (level > levels.get(edge.to_id)) {
        levels.set(edge.to_id, level);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const groups = new Map();
  for (const id of cards.keys()) {
    // The task attribute is placed beside the goal, independently of the research columns.
    if (id.startsWith('instruction-') && hasInstructionBranch()) continue;
    const depth = levels.get(id);
    if (!groups.has(depth)) groups.set(depth, []);
    groups.get(depth).push(id);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, ids]) => ids);
}

function desktopLayout(levels) {
  const gapY = 14, gapX = 62;
  const height = ids => ids.reduce((sum, id) => sum + cards.get(id).offsetHeight, 0) + (ids.length - 1) * gapY;
  const columns = levels.map(ids => ids.filter(id => !memoryMethods.includes(id))).filter(ids => ids.length);
  const totalHeight = Math.max(...columns.map(height));
  let startX = 0;
  for (const ids of columns) {
    const maxWidth = Math.max(...ids.map(id => cards.get(id).offsetWidth));
    let y = (totalHeight - height(ids)) / 2;
    if (ids.every(id => id.startsWith('mem-'))) {
      const parentId = 'memory-stability-plasticity';
      const parentCenter = base.get(parentId).y + cards.get(parentId).offsetHeight / 2;
      y = Math.max(0, Math.min(totalHeight - height(ids), parentCenter - height(ids) / 2));
    }
    for (const id of ids) {
      const card = cards.get(id);
      base.set(id, {x: startX + (maxWidth - card.offsetWidth) / 2, y});
      y += card.offsetHeight + gapY;
    }
    startX += maxWidth + gapX;
  }
  const methods = memoryMethods.filter(id => cards.has(id));
  if (methods.length) {
    const parent = box('memory-stability-plasticity');
    const gap = 28, y = totalHeight + 42;
    const groupWidth = methods.reduce((w, id) => w + cards.get(id).offsetWidth, 0) + gap * (methods.length - 1);
    let x = base.get('memory-stability-plasticity').x + (parent.width - groupWidth) / 2;
    for (const id of methods) {
      base.set(id, {x, y});
      x += cards.get(id).offsetWidth + gap;
    }
  }
  if (!hasInstructionBranch()) return;
  const root = base.get('root'), branch = base.get('policy');
  const simple = cards.get('instruction-simple'), complex = cards.get('instruction-complex');
  const bottom = base.get('external').y - 24;
  const top = bottom - complex.offsetHeight - gapY - simple.offsetHeight;
  base.set('instruction-simple', {x: branch.x, y: top});
  base.set('instruction-complex', {x: branch.x, y: bottom - complex.offsetHeight});
  const attribute = cards.get('instruction-complexity');
  base.set('instruction-complexity', {
    x: root.x + (cards.get('root').offsetWidth - attribute.offsetWidth) / 2,
    y: (top + bottom - attribute.offsetHeight) / 2
  });
}

function mobileLayout(levels, width) {
  let y = 0;
  const memoryChildren = links.filter(({edge}) => edge.from_id === 'memory').map(({edge}) => edge.to_id);
  const memoryBranches = links.filter(({edge}) => edge.from_id === 'memory-stability-plasticity').map(({edge}) => edge.to_id);
  const memoryTopics = memoryBranches.filter(id => !memoryMethods.includes(id));
  const methods = memoryBranches.filter(id => memoryMethods.includes(id));
  const compact = viewport.clientHeight < 520;
  const branchGap = compact ? 14 : 23;
  const siblingGap = compact ? 6 : 10;
  function placeRow(ids, alignLeft = false, alignBottom = false) {
    let height = 0;
    ids.forEach((id, i) => {
      const card = cards.get(id);
      const x = ids.length === 1 && !alignLeft ? (width - card.offsetWidth) / 2 : i === 0 ? 0 : width - card.offsetWidth;
      base.set(id, {x, y});
      height = Math.max(height, card.offsetHeight);
    });
    if (alignBottom) {
      for (const id of ids) base.get(id).y += height - cards.get(id).offsetHeight;
    }
    y += height + siblingGap;
  }
  function placeMemoryColumns() {
    const itemsHeight = ids => ids.reduce((sum, id) => sum + cards.get(id).offsetHeight, 0) + Math.max(0, ids.length - 1) * siblingGap;
    const height = Math.max(itemsHeight(memoryTopics), itemsHeight(methods));
    for (const column of [memoryTopics, methods]) {
      let top = y + (height - itemsHeight(column)) / 2;
      for (const id of column) {
        const card = cards.get(id);
        base.set(id, {x: column === memoryTopics ? 0 : width - card.offsetWidth, y: top});
        top += card.offsetHeight + siblingGap;
      }
    }
    y += height + siblingGap;
  }
  for (const level of levels) {
    const ids = level.filter(id => !memoryChildren.includes(id) && !memoryTopics.includes(id) && !methods.includes(id));
    if (!ids.length) continue;
    if (ids.includes('root') && hasInstructionBranch()) {
      placeRow(['instruction-simple', 'instruction-complex'], false, true);
      y += branchGap;
      placeRow(['root', 'instruction-complexity']);
    } else if (ids.includes('external') && ids.includes('video')) {
      placeRow(['external', 'video']);
      for (const id of ids.filter(id => id !== 'external' && id !== 'video')) placeRow([id]);
    } else if (ids.includes('memory') && ids.includes('closed-loop-error')) {
      const questions = efficiencyQuestions.filter(id => ids.includes(id));
      if (questions.length) placeRow(questions);
      placeRow(['memory', 'closed-loop-error']);
      for (const child of memoryChildren) {
        placeRow([child], true);
        if (child === 'memory-stability-plasticity') {
          placeMemoryColumns();
        }
      }
      for (const id of ids.filter(id => id !== 'memory' && id !== 'closed-loop-error' && !questions.includes(id))) placeRow([id]);
    } else {
      for (let i = 0; i < ids.length; i += 2) placeRow(ids.slice(i, i + 2));
    }
    y += branchGap - siblingGap;
  }
}

function layout() {
  layoutFrame = 0;
  const mode = portrait.matches ? 'portrait' : 'wide';
  if (currentMode !== mode) {
    finishMove();
    currentMode = mode;
    offsets = readOffsets();
    history.length = 0;
    $('undo-move').disabled = true;
    fitted = true;
  }
  // Give paired cards room to wrap before fitting the whole tree to a phone.
  const width = Math.min(620, Math.max(455, viewport.clientWidth * 1.4));
  for (const [id, card] of cards) {
    const secondary = id === 'external' || id === 'video';
    const detail = id.startsWith('gen-') || id === 'memory-stability-plasticity';
    const rootOrAttribute = id === 'root' || id === 'instruction-complexity';
    const example = id === 'instruction-simple' || id === 'instruction-complex';
    const memoryTopic = id.startsWith('mem-');
    const desktopWidth = rootOrAttribute ? 192 : secondary ? 204 : id === 'policy' || example || memoryTopic ? 244 : detail ? 332 : 298;
    const wideGap = memoryTopic || memoryMethods.includes(id) || efficiencyQuestions.includes(id);
    const paired = secondary || id.startsWith('gen-') || example || wideGap || id === 'memory' || id === 'closed-loop-error';
    const pairGap = wideGap ? 82 : 30;
    const mobileWidth = rootOrAttribute && hasInstructionBranch() ? (width - 74) / 2 : paired ? (width - pairGap) / 2 : width;
    card.style.width = (portrait.matches ? mobileWidth : desktopWidth) + 'px';
  }
  const levels = collectLevels();
  if (portrait.matches) mobileLayout(levels, width);
  else desktopLayout(levels);
  for (const id of cards.keys()) placeCard(id);
  updateLinks();
  if (fitted) fit();
}

function requestLayout() {
  if (!layoutFrame) layoutFrame = requestAnimationFrame(layout);
}

function textElement(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function showStudy(node) {
  if (studyDialog.open) return;
  const study = node.study;
  $('study-title').textContent = node.title;
  $('study-name').textContent = study.name;
  $('study-question').textContent = node.body.join(' ');
  for (const field of ['method', 'result', 'boundary']) {
    $('study-' + field).textContent = study[field];
  }
  const paper = $('study-paper'), repo = $('study-repo');
  paper.textContent = study.paperLabel;
  paper.href = study.paperUrl;
  repo.textContent = 'GitHub 仓库 · ' + study.stars.toLocaleString('zh-CN') + ' ★';
  repo.href = study.repoUrl;
  $('study-stars-date').textContent = 'GitHub 星数记录于 ' + study.starsAsOf;
  studyDialog.showModal();
  studyDialog.scrollTop = 0;
}

function renderNode(node) {
  const card = document.createElement('article');
  card.className = 'graph-node';
  card.classList.toggle('overview-node', !node.body.length && !node.study);
  card.id = 'node-' + node.id;
  card.dataset.node = node.id;
  if (!node.study) card.tabIndex = 0;
  if (node.k) card.append(textElement('p', 'node-k', node.k));
  const title = textElement('h2', 'node-title', node.title);
  title.id = 'title-' + node.id;
  card.setAttribute('aria-labelledby', title.id);
  card.append(title);
  if (node.questionTitle) card.append(textElement('h3', 'question-title', node.questionTitle));
  for (const paragraph of node.body) card.append(textElement('p', 'node-body', paragraph));
  if (node.study) {
    card.classList.add('study-node');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'study-trigger';
    button.setAttribute('aria-label', node.title + '，查看 ' + node.study.name + ' 的实验');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'study-dialog');
    button.append(textElement('span', 'study-citation', node.study.name + ' · ' + node.study.stars.toLocaleString('zh-CN') + ' ★'));
    button.append(textElement('span', 'study-open', '查看实验 ›'));
    button.addEventListener('click', event => {
      if (event.detail === 0 || !suppressStudyClick) showStudy(node);
    });
    card.append(button);
  }
  world.append(card);
  cards.set(node.id, card);
}

async function loadGraph() {
  const embedded = $('atlas-data');
  if (embedded) return JSON.parse(embedded.textContent);
  const response = await fetch('./data.json');
  if (!response.ok) throw new Error('图谱数据读取失败');
  return (await response.json()).focus_graph;
}

async function init() {
  const graph = await loadGraph();
  for (const node of graph.nodes) renderNode(node);
  for (const edge of graph.edges) {
    const source = cards.get(edge.from_id), target = cards.get(edge.to_id);
    const path = document.createElementNS(svgNS, 'path');
    const curveId = 'curve:' + edge.id;
    path.dataset.curve = curveId;
    path.dataset.edge = edge.id;
    path.dataset.from = edge.from_id;
    path.dataset.to = edge.to_id;
    path.setAttribute('marker-end', 'url(#arrow)');
    const title = document.createElementNS(svgNS, 'title');
    title.textContent = [source.querySelector('h2').textContent, edge.relation, target.querySelector('h2').textContent].join(' ');
    path.setAttribute('aria-label', title.textContent);
    path.append(title);
    $('links').append(path);
    const hit = document.createElementNS(svgNS, 'path');
    hit.classList.add('edge-hit');
    hit.dataset.edge = edge.id;
    hit.dataset.curve = curveId;
    hit.setAttribute('tabindex', '0');
    hit.setAttribute('aria-label', title.textContent + '，可拖动调整弧度');
    hit.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');
    $('edge-hits').append(hit);
    curves.set(curveId, hit);
    let label;
    if (edge.relation && edge.from_id === 'root') {
      label = document.createElementNS(svgNS, 'text');
      label.setAttribute('text-anchor', 'middle');
      label.textContent = edge.relation;
      $('links').append(label);
    }
    links.push({edge, path, hit, label});
    if (edge.from_id === 'policy') target.classList.add('question-node');
  }
  layout();
  $('status').hidden = true;
  const observer = new ResizeObserver(requestLayout);
  observer.observe(viewport);
  for (const card of cards.values()) observer.observe(card);
}

$('fit-view').addEventListener('click', fit);
$('home-link').addEventListener('click', fit);
$('undo-move').addEventListener('click', undoMove);
$('reset-layout').addEventListener('click', resetLayout);
$('zoom-in').addEventListener('click', () => zoom(1.2));
$('zoom-out').addEventListener('click', () => zoom(1 / 1.2));
$('close-study').addEventListener('click', () => studyDialog.close());
studyDialog.addEventListener('click', event => {
  if (event.target === studyDialog) studyDialog.close();
});

function point(event) {
  const bounds = viewport.getBoundingClientRect();
  return {x: event.clientX - bounds.left, y: event.clientY - bounds.top};
}

viewport.addEventListener('wheel', event => {
  event.preventDefault();
  const cursor = point(event);
  const factor = Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.002);
  zoom(factor, cursor.x, cursor.y);
}, {passive: false});

viewport.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointers.size >= 2) return;
  const start = point(event);
  const card = event.target.closest('[data-node]');
  const curveId = event.target.closest('[data-curve]')?.dataset.curve;
  const studyButton = card?.querySelector('.study-trigger');
  // Keep a study tap on its button until the browser dispatches its native click.
  (studyButton || viewport).setPointerCapture(event.pointerId);
  suppressStudyClick = pointers.size > 0;
  pointers.set(event.pointerId, start);
  if (pointers.size === 1 && (card || curveId)) {
    const id = card ? card.dataset.node : curveId;
    const element = card || curves.get(curveId);
    const influence = card ? 1 : curveDragInfluence(element.getAttribute('d'), {
      x: (start.x - view.x) / view.scale, y: (start.y - view.y) / view.scale
    });
    drag = {id, element, influence, before: offset(id), start, moved: false};
    (studyButton || element).focus({preventScroll: true});
  } else {
    finishMove();
    viewport.classList.add('panning');
  }
});

viewport.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  const next = point(event);
  pointers.delete(event.pointerId);
  const other = pointers.values().next().value;
  pointers.set(event.pointerId, next);
  if (drag) {
    const dx = next.x - drag.start.x, dy = next.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    suppressStudyClick = true;
    fitted = false;
    drag.element.classList.add('dragging');
    const scale = view.scale * drag.influence;
    move(drag.id, {x: drag.before.x + dx / scale, y: drag.before.y + dy / scale});
  } else if (other) {
    const previousDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
    if (previousDistance < 1) return;
    const distance = Math.hypot(next.x - other.x, next.y - other.y);
    const scaled = zoomAt(view, distance / previousDistance, (other.x + previous.x) / 2, (other.y + previous.y) / 2);
    fitted = false;
    applyView({...scaled, x: scaled.x + (next.x - previous.x) / 2, y: scaled.y + (next.y - previous.y) / 2});
  } else {
    fitted = false;
    applyView({...view, x: view.x + next.x - previous.x, y: view.y + next.y - previous.y});
  }
});

function endPointer(event) {
  if (!pointers.delete(event.pointerId)) return;
  finishMove();
  viewport.classList.toggle('panning', pointers.size > 0);
}
viewport.addEventListener('pointerup', endPointer);
viewport.addEventListener('pointercancel', endPointer);
viewport.addEventListener('lostpointercapture', endPointer);

viewport.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey) return;
  const step = {ArrowLeft: [-25, 0], ArrowRight: [25, 0], ArrowUp: [0, -25], ArrowDown: [0, 25]}[event.key];
  const id = event.target.closest('[data-node]')?.dataset.node || event.target.closest('[data-curve]')?.dataset.curve;
  if (step && event.altKey && id) {
    const before = offset(id);
    history.push({id, before});
    move(id, {x: before.x + step[0], y: before.y + step[1]});
    fitted = false;
    persist();
  } else if (step && !event.altKey) {
    fitted = false;
    applyView({...view, x: view.x - step[0], y: view.y - step[1]});
  } else if (event.key === '+' || event.key === '=') zoom(1.2);
  else if (event.key === '-') zoom(1 / 1.2);
  else if (event.key === 'Home' || event.key === '0') fit();
  else return;
  event.preventDefault();
});

init().catch(() => { $('status').textContent = '无法读取图谱数据，请检查离线文件。'; });
