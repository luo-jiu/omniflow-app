// Only inspect a detached, inert fragment. Never mount dropped markup or request the image here.
function imageSources(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return Array.from(template.content.querySelectorAll('img'), img => img.getAttribute('src'));
}

function httpImage(raw) {
  if (!raw || !/^https?:\/\//i.test(raw) || /[\u0000-\u0020\\]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function readDroppedImage(transfer, parse = imageSources) {
  const unsupported = { error: 'unsupportedDrop' };
  const multiple = { error: 'singleImage' };
  if (!transfer) return unsupported;
  if (transfer.files?.length > 1) return multiple;
  const html = transfer.getData('text/html');
  const list = transfer.getData('text/uri-list');
  if (html.length > 256 * 1024 || list.length > 32 * 1024) return unsupported;
  const links = list.split(/[\r\n]+/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  if (links.length > 1) return multiple;
  if (html.trim()) {
    const sources = parse(html);
    if (sources.length > 1) return multiple;
    // Link-wrapped images commonly put the *outer* href in text/uri-list.
    const url = httpImage(sources[0]?.trim());
    return url ? { source: url.href } : unsupported;
  }
  if (transfer.files?.length || links.length !== 1) return unsupported;
  const url = httpImage(links[0]);
  if (!url || !/\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname)) return unsupported;
  const plain = transfer.getData('text/plain').trim();
  if (plain && httpImage(plain)?.href !== url.href) return unsupported;
  return { source: url.href };
}

export function bindImageDrop(root, onDrop) {
  let active;
  let timer;
  const restore = [];
  const highlight = (next, types) => {
    if (active === next) return;
    clearTimeout(timer);
    active?.classList.remove('drop-here');
    next?.classList.add('drop-here');
    active = next;
    // Preview only collapsed branches. Pinning, selection and the eventual drop
    // destination are independent of any folders opened during the drag.
    if (!next) {
      while (restore.length) restore.pop()();
    } else if (next.previewFolder && !types?.includes('Files') &&
      (types?.includes('text/uri-list') || types?.includes('text/html'))) {
      timer = setTimeout(() => {
        const close = next.previewFolder();
        if (close) restore.push(close);
      }, 500);
    }
  };
  const target = event => event.target.closest?.('[data-destination]');
  const hover = event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    highlight(target(event) || root, event.dataTransfer.types);
  };
  root.addEventListener('dragenter', hover);
  root.addEventListener('dragover', hover);
  root.addEventListener('dragleave', event => {
    if (!root.contains(event.relatedTarget)) highlight(null);
  });
  root.addEventListener('dragend', () => highlight(null));
  root.addEventListener('drop', event => {
    event.preventDefault();
    const destination = target(event)?.destination;
    highlight(null);
    onDrop(readDroppedImage(event.dataTransfer), destination);
  });
}
