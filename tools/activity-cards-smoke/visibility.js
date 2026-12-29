// Inspect painted text, not titles or accessibility-only descriptions. A clipped final
// glyph is a regression even when the full value is still present in textContent.
function inside(rect, outer, tolerance = 1) {
  return rect.width > 0 && rect.height > 0 && rect.left >= outer.left - tolerance && rect.top >= outer.top - tolerance
    && rect.right <= outer.right + tolerance && rect.bottom <= outer.bottom + tolerance;
}
const box = node => node.getBoundingClientRect();
function shown(node) {
  return node?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })
    && box(node).width > 0 && box(node).height > 0;
}

function textMeasurement(node, card, dots) {
  if (!shown(node)) return { text: '', fits: true };
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let fits = true;
  let text = '';
  for (let part = walker.nextNode(); part; part = walker.nextNode()) {
    if (!part.nodeValue.trim() || !shown(part.parentElement) || part.parentElement.closest('svg')) continue;
    const range = document.createRange();
    range.selectNodeContents(part);
    text += part.nodeValue;
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      fits &&= inside(rect, box(card)) && inside(rect, { top: 0, left: 0, right: innerWidth, bottom: innerHeight });
      for (let parent = part.parentElement; parent !== card && parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const bounds = box(parent);
        if (style.overflowX !== 'visible' && (rect.right > bounds.right + 1 || rect.left < bounds.left - 1)) fits = false;
        if (style.overflowY !== 'visible' && (rect.bottom > bounds.bottom + 2 || rect.top < bounds.top - 2)) fits = false;
      }
      if (dots && rect.bottom > dots.top + 1 && rect.top < dots.bottom - 1
        && rect.right > dots.left + 1 && rect.left < dots.right - 1) fits = false;
    }
  }
  return { text: text.trim(), fits };
}

export function inspectCard(card) {
  const activity = card.querySelector('.card-activity');
  const facts = card.querySelector('.card-facts,.card-summary');
  const dots = card.querySelector('[data-file-label-dots]');
  const title = card.querySelector('.card-title,.file-label-card-title');
  const area = shown(dots) ? box(dots) : null;
  const swatches = dots ? [...dots.children].filter(shown) : [];
  const rect = box(card);
  return {
    id: Number(card.dataset.fileLabelNodeId), width: Math.round(rect.width),
    visible: shown(card) && inside(rect, { top: 0, left: 0, right: innerWidth, bottom: innerHeight })
      && card.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
    status: activity?.dataset.status, title: shown(title) && inside(box(title), rect),
    titleInset: Math.round(rect.bottom - box(title).bottom),
    below: shown(activity) && box(activity).top >= box(title).bottom - 1,
    source: textMeasurement(card.querySelector('.card-source'), card, area).text,
    hasTypeLabel: !!card.querySelector('.card-tag-pill'),
    type: textMeasurement(card.querySelector('.card-tag-pill'), card, area),
    activity: textMeasurement(activity, card, area),
    position: textMeasurement(card.querySelector('.card-position'), card, area),
    facts: textMeasurement(facts, card, area),
    detail: textMeasurement(card.querySelector('.card-detail'), card, area),
    colors: area && inside(area, rect) ? swatches.map(dot => {
      const style = getComputedStyle(dot);
      return style.backgroundImage.includes('radial-gradient') ? style.getPropertyValue('--file-label-fill') : '';
    }) : [],
  };
}
