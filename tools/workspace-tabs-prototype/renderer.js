'use strict';

const api = window.workspaceTabs;
const strip = document.querySelector('#tab-strip');
const workspace = document.querySelector('#workspace');
const sidebar = document.querySelector('#sidebar');
const files = document.querySelector('#files');
const content = document.querySelector('#content');
const menu = document.querySelector('#menu');
const photo = '../../src/assets/img/lemon.jpeg';
const ns = 'http://www.w3.org/2000/svg';
let state;
let resources = new Map();
let shape = '';
let contentKey = '';
let activeMenuId = null;
let drag = null;
let hint = null;
let geometryFrame = 0;
let treeOpen;
document.documentElement.dataset.platform = api.platform;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon ' + name);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function button(label, className, onClick, iconName, showText = true) {
  const node = element('button', className);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  if (iconName) node.append(icon(iconName));
  if (showText) node.append(element('span', 'label', label));
  else node.title = label;
  node.addEventListener('click', onClick);
  return node;
}

function activeTab() {
  return state.tabs.find(tab => tab.id === state.activeId);
}

function labelFor(tab) {
  const left = resources.get(tab.left).title;
  return tab.split ? left + ' ｜ ' + (resources.get(tab.right)?.title ?? '选择页签') : left;
}

function makeTab(tab) {
  const slot = element('div', 'tab-slot');
  slot.dataset.slotId = tab.id;
  const node = element('div', 'tab');
  node.setAttribute('role', 'tab');
  node.dataset.tabId = tab.id;
  node.setAttribute('aria-label', labelFor(tab));
  node.title = labelFor(tab);
  const left = resources.get(tab.left);
  node.append(icon(left.kind), element('span', 'label', left.title));
  if (tab.split) {
    const right = resources.get(tab.right);
    node.append(element('span', 'pair-divider'), icon(right?.kind ?? 'split'), element('span', 'label', right?.title ?? '选择页签'));
  }
  const close = button('关闭 ' + labelFor(tab), 'close-tab', () => api.act({type:'close',tabId:tab.id}), 'close', false);
  close.tabIndex = -1;
  node.append(close);
  slot.append(node);
  return slot;
}

function buildEditor(resource) {
  const editor = element('textarea', 'editor');
  editor.value = resource.text;
  editor.spellcheck = false;
  editor.dataset.resourceId = resource.id;
  editor.setAttribute('aria-label', resource.title);
  editor.addEventListener('input', () => api.act({type:'edit',resourceId:resource.id,text:editor.value}));
  return editor;
}

function makePanel(tab, side) {
  const resource = resources.get(tab[side]);
  const panel = element('section', 'panel');
  panel.dataset.side = side;
  panel.setAttribute('aria-label', side === 'right' ? '右侧内容' : '左侧内容');
  if (!resource) {
    panel.classList.add('chooser');
    panel.id = 'chooser';
    panel.append(element('h2', '', '选择右侧页签'));
    for (const other of state.tabs) {
      if (other.id === tab.id || other.split) continue;
      const choice = resources.get(other.left);
      const item = button(choice.title, 'candidate', () => api.act({type:'choose',tabId:tab.id,otherTabId:other.id}), choice.kind);
      item.dataset.otherTabId = other.id;
      panel.append(item);
    }
    if (!panel.querySelector('.candidate')) panel.append(element('p', '', '可从目录树打开文件。'));
    panel.append(button('取消分屏','cancel',() => api.act({type:'unsplit',tabId:tab.id})));
    return panel;
  }
  panel.dataset.resourceId = resource.id;
  if (resource.kind === 'note' || resource.kind === 'text') {
    panel.append(buildEditor(resource));
  } else {
    const isGallery = resource.id === 'image';
    const media = element('div', isGallery ? 'gallery-grid' : 'media ' + resource.kind);
    const img = element('img');
    img.src = photo;
    img.alt = resource.title;
    img.draggable = false;
    panel.append(media);
    if (resource.kind === 'comic') {
      const figure = element('figure');
      const bar = element('footer', 'panel-footer');
      const pager = element('div','pager');
      for (const [direction, caption, delta] of [['left','上一页',-1],['right','下一页',1]]) {
        const control = button(caption, direction, () => {
          const current = resources.get(resource.id);
          api.act({type:'page',resourceId:resource.id,page:current.page + delta});
        }, direction, false);
        if (delta === 1) pager.append(element('span'));
        pager.append(control);
      }
      bar.append(element('span','label',resource.title), pager);
      panel.append(bar);
      figure.append(img);
      media.append(figure);
    } else {
      media.append(img);
      if (isGallery) {
        const footer = element('footer','panel-footer');
        footer.append(element('span','label',resource.title), element('span','count','1 张图片'));
        panel.append(footer);
      }
    }
  }
  const focus = () => {
    const active = activeTab();
    if (active?.id === tab.id && active.focus !== side) api.act({type:'focus',tabId:tab.id,side});
  };
  panel.addEventListener('pointerdown', focus);
  panel.addEventListener('focusin', focus);
  return panel;
}

function applyRatio(percent) {
  const value = Math.max(20, Math.min(80, Math.round(percent)));
  content.firstElementChild.style.flex = '0 0 calc(' + value + '% - 3.5px)';
  content.querySelector('.divider').setAttribute('aria-valuenow', value);
}

function dividerFor(tab) {
  const divider = element('div','divider');
  divider.setAttribute('role','separator');
  divider.tabIndex = 0;
  divider.setAttribute('aria-label','调整左右宽度');
  divider.setAttribute('aria-orientation','vertical');
  divider.setAttribute('aria-valuemin','20');
  divider.setAttribute('aria-valuemax','80');
  divider.onpointerdown = event => {
    if (event.button === 0) divider.setPointerCapture(event.pointerId);
  };
  divider.onpointermove = event => {
    if (!divider.hasPointerCapture(event.pointerId)) return;
    const rect = content.getBoundingClientRect();
    applyRatio((event.clientX - rect.left) / rect.width * 100);
  };
  const commit = () => api.act({type:'resize',tabId:tab.id,ratio:Number(divider.getAttribute('aria-valuenow'))});
  divider.onpointerup = event => {
    if (divider.hasPointerCapture(event.pointerId)) commit();
  };
  divider.onpointercancel = () => applyRatio(activeTab()?.ratio ?? 50);
  divider.onkeydown = event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    applyRatio(Number(divider.getAttribute('aria-valuenow')) + (event.key === 'ArrowLeft' ? -5 : 5));
    commit();
  };
  return divider;
}

function renderContent(tab) {
  if (!tab) {
    if (contentKey !== 'empty') content.replaceChildren(element('p','empty','从目录树打开文件'));
    contentKey = 'empty';
    return;
  }
  const pendingChoices = tab.split && !tab.right ? state.tabs.map(t => [t.id,t.split,t.left]) : [];
  const next = JSON.stringify([tab.id,tab.left,tab.right,tab.split,pendingChoices]);
  if (next !== contentKey) {
    contentKey = next;
    content.classList.toggle('paired',tab.split);
    const panels = [makePanel(tab,'left')];
    if (tab.split) panels.push(dividerFor(tab),makePanel(tab,'right'));
    content.replaceChildren(...panels);
    if (tab.split) applyRatio(tab.ratio ?? 50);
  }
  for (const panel of content.querySelectorAll('[data-side]')) {
    panel.classList.toggle('active',panel.dataset.side === tab.focus);
    const resource = resources.get(panel.dataset.resourceId);
    if (!resource) continue;
    const editor = panel.querySelector('textarea');
    // The owner echoes drafts asynchronously. Keep ongoing composition and the caret in place.
    if (editor && document.activeElement !== editor && editor.value !== resource.text) editor.value = resource.text;
    const pager = panel.querySelector('.pager');
    if (pager) {
      pager.querySelector('span').textContent = resource.page + ' / ' + resource.pageCount;
      pager.querySelector('.left').disabled = resource.page <= 1;
      pager.querySelector('.right').disabled = resource.page >= resource.pageCount;
      const figure = panel.querySelector('figure');
      figure.classList.toggle('even',resource.page % 2 === 0);
      figure.style.setProperty('--crop', (resource.page-1)/(resource.pageCount-1)*100 + '% center');
    }
  }
}

function receive(snapshot) {
  state = snapshot;
  resources = new Map(state.resources.map(item => [item.id,item]));
  if (treeOpen === undefined) showTree(state.main);
  const tab = activeTab();
  if (!files.childElementCount) {
    for (const resource of state.resources) {
      const item = button(resource.title,'file',() => api.act({type:'open',resourceId:resource.id}),resource.kind);
      item.dataset.resourceId = resource.id;
      files.append(item);
    }
  }
  for (const file of files.children) file.classList.toggle('current',file.dataset.resourceId === tab?.[tab.focus]);
  const nextShape = JSON.stringify(state.tabs.map(t => [t.id,t.left,t.right,t.split]));
  if (shape !== nextShape) {
    const previouslyFocusedId = document.activeElement?.closest('[data-tab-id]')?.dataset.tabId;
    shape = nextShape;
    strip.replaceChildren(...state.tabs.map(makeTab));
    if (previouslyFocusedId) tabNode(previouslyFocusedId)?.focus({preventScroll:true});
    scheduleGeometry();
  }
  for (const item of strip.querySelectorAll('[role=tab]')) {
    item.setAttribute('aria-selected',String(item.dataset.tabId === state.activeId));
    item.tabIndex = item.dataset.tabId === state.activeId ? 0 : -1;
  }
  if (menu.hidden === false && !tabNode(activeMenuId)) hideMenu();
  renderContent(tab);
  paintHint();
}

function showTree(open) {
  treeOpen = open;
  sidebar.hidden = !open;
  workspace.classList.toggle('tree-open', open);
  document.querySelector('#toggle-sidebar').setAttribute('aria-expanded', String(open));
  scheduleGeometry();
}

document.querySelector('#toggle-sidebar').onclick = () => showTree(!treeOpen);
document.querySelector('#file-mode').onclick = () => {
  const tab = activeTab();
  if (tab) tabNode(tab.id)?.focus({preventScroll:true});
  else showTree(true);
};
document.querySelector('#refresh').onclick = () => api.refresh();

function tabNode(id) {
  return id && strip.querySelector('[data-tab-id="' + CSS.escape(id) + '"]');
}

function rectFor(node) {
  const {x,y,width,height} = node.getBoundingClientRect();
  return {x,y,width,height};
}

function scheduleGeometry() {
  if (geometryFrame) return;
  geometryFrame = requestAnimationFrame(() => {
    geometryFrame = 0;
    api.geometry({strip:rectFor(strip),tabs:Array.from(strip.children, slot => ({id:slot.dataset.slotId,...rectFor(slot)}))});
    paintHint();
  });
}

function paintHint() {
  const bounds = strip.getBoundingClientRect();
  for (const slot of strip.children) {
    const tab = slot.firstElementChild;
    const held = tab.dataset.tabId === hint?.tabId;
    tab.classList.toggle('dragging', held);
    if (held) {
      const rect = slot.getBoundingClientRect();
      const left = Math.max(bounds.left, Math.min(bounds.right - rect.width, hint.pointerX - rect.width * hint.grabFraction));
      tab.style.transform = 'translateX(' + (left - rect.left) + 'px)';
    } else {
      tab.style.transform = '';
    }
  }
}

strip.onpointerdown = event => {
  const tab = event.target.closest('[role=tab]');
  if (event.button !== 0 || !tab || event.target.closest('button') || drag) return;
  event.preventDefault();
  hideMenu();
  drag = {pointerId:event.pointerId,tabId:tab.dataset.tabId,originX:event.screenX,originY:event.screenY,started:false};
  strip.setPointerCapture(event.pointerId);
};
window.addEventListener('pointermove', event => {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const position = {x:event.screenX,y:event.screenY};
  if (!drag.started && Math.hypot(position.x-drag.originX, position.y-drag.originY) < 4) return;
  if (!drag.started) {
    drag.started = true;
    api.startDrag({tabId:drag.tabId,...position,originX:drag.originX,originY:drag.originY});
  } else {
    api.moveDrag(position);
  }
},true);
function finishDrag(event, cancel, reason) {
  if (!drag || (event && event.pointerId !== drag.pointerId)) return;
  const current = drag;
  drag = null;
  if (strip.hasPointerCapture(current.pointerId)) strip.releasePointerCapture(current.pointerId);
  if (current.started && cancel) api.cancelDrag(reason);
  if (current.started && !cancel) api.endDrag({x:event.screenX,y:event.screenY});
  if (!current.started && !cancel) {
    api.act({type:'activate',tabId:current.tabId});
    tabNode(current.tabId)?.focus({preventScroll:true});
  }
}
window.addEventListener('pointerup',event => finishDrag(event,false),true);
window.addEventListener('pointercancel',event => finishDrag(event,true),true);
strip.onlostpointercapture = event => finishDrag(event,true);

function hideMenu() {
  menu.hidden = true;
  activeMenuId = null;
}
function showMenu(tabId,x,y) {
  const tab = state.tabs.find(t => t.id === tabId);
  if (!tab) return;
  activeMenuId = tabId;
  const items = tab.split ? [['unsplit','取消合并','split']] : [['split','分屏','split']];
  if (tab.right) items.unshift(['swap','交换左右','swap']);
  menu.replaceChildren(...items.map(([type,title,glyph]) => {
    const item = button(title,'menu-item',() => {
      hideMenu();
      api.act({type,tabId});
    },glyph);
    item.setAttribute('role','menuitem');
    return item;
  }));
  menu.hidden = false;
  menu.style.left = Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4)) + 'px';
  menu.style.top = Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4)) + 'px';
  menu.firstElementChild.focus();
}
strip.oncontextmenu = event => {
  const node = event.target.closest('[role=tab]');
  if (!node) return;
  event.preventDefault();
  showMenu(node.dataset.tabId,event.clientX,event.clientY);
};
strip.onkeydown = event => {
  const node = event.target.closest('[role=tab]');
  if (!node || event.target.closest('button')) return;
  const id = node.dataset.tabId;
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    event.preventDefault();
    const rect = node.getBoundingClientRect();
    showMenu(id,rect.x,rect.bottom);
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    api.act({type:'activate',tabId:id});
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    const tabs = state.tabs;
    const index = tabs.findIndex(t => t.id === id);
    const target = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].id;
    api.act({type:'activate',tabId:target});
    tabNode(target)?.focus();
  }
};
document.addEventListener('pointerdown',event => {
  if (!menu.contains(event.target)) hideMenu();
},true);
document.addEventListener('keydown',event => {
  if (event.key === 'Escape') {
    if (!menu.hidden) tabNode(activeMenuId)?.focus();
    hideMenu();
    finishDrag(null,true,'escape');
    return;
  }
  if (menu.hidden || !['ArrowDown','ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const items = [...menu.children];
  const next = items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
  items[(next + items.length) % items.length].focus();
});
window.addEventListener('blur',hideMenu);
strip.addEventListener('scroll',scheduleGeometry);
new ResizeObserver(scheduleGeometry).observe(strip);
api.onState(receive);
api.onFullscreen(fullscreen => document.documentElement.classList.toggle('fullscreen', fullscreen));
api.onHint(value => { hint = value; paintHint(); });
api.ready();
