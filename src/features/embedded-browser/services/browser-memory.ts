export async function readPagePrivateBytes(tabId: string): Promise<number | null> {
  try {
    const bytes = await window.electronEmbeddedBrowser.getPagePrivateBytes(tabId);
    return typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
  } catch {
    // The tab may have closed or changed workspaces while the sample was in flight.
    return null;
  }
}
