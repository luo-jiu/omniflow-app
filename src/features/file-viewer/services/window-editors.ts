// The native close handshake is shared by recoverable library drafts and local edits.
let leases = 0;
let locals = 0;

export function trackWindowEditor(kind: 'library' | 'local') {
  function update(delta: number) {
    if (kind === 'library') leases += delta;
    else locals += delta;
    if (typeof window !== 'undefined') window.electronWindow?.setEditorsActive?.(leases + locals > 0, locals > 0);
  }
  update(1);
  return () => update(-1);
}
