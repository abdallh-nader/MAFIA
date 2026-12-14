// Tiny DOM patcher: updates the live DOM to match new HTML while keeping focus, input values,
// CSS animation state and scroll positions of unchanged nodes (so the UI never flickers on server pushes).

const tpl = document.createElement('template');

export function patch(root, html) {
  tpl.innerHTML = html;
  syncChildren(root, tpl.content);
}

function syncChildren(oldParent, newParent) {
  const olds = Array.from(oldParent.childNodes);
  const news = Array.from(newParent.childNodes);
  const max = Math.max(olds.length, news.length);
  for (let i = 0; i < max; i++) {
    const o = olds[i], n = news[i];
    if (!n) { o.remove(); continue; }
    if (!o) { oldParent.appendChild(document.importNode(n, true)); continue; }
    if (o.nodeType !== n.nodeType || (o.nodeType === 1 && (o.tagName !== n.tagName || o.getAttribute('data-key') !== n.getAttribute('data-key')))) {
      o.replaceWith(document.importNode(n, true)); continue;
    }
    if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    syncAttrs(o, n);
    if (o.hasAttribute('data-static')) continue;
    syncChildren(o, n);
  }
}

function syncAttrs(o, n) {
  for (const a of Array.from(o.attributes)) if (!n.hasAttribute(a.name)) { if (!(a.name === 'value' && isField(o))) o.removeAttribute(a.name); }
  for (const a of Array.from(n.attributes)) {
    if (o.getAttribute(a.name) !== a.value) {
      if (a.name === 'value' && isField(o)) { if (document.activeElement !== o) o.value = a.value; o.setAttribute('value', a.value); continue; }
      o.setAttribute(a.name, a.value);
    }
  }
  if (o.tagName === 'INPUT' && (o.type === 'checkbox' || o.type === 'radio')) o.checked = n.hasAttribute('checked');
  if (o.tagName === 'SELECT' && document.activeElement !== o && n.value !== undefined) {
    const sel = n.querySelector('option[selected]'); if (sel) o.value = sel.value;
  }
}
const isField = (el) => el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
