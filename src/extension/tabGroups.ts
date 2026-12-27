const title = 'Arkride';

async function groupTab(tabId: number, windowId: number, key: string, signal: AbortSignal) {
  const saved = (await chrome.storage.session.get(key))[key];
  if (typeof saved === 'number') {
    // A matching title alone could be the user's group. Respect moves and renames too.
    const exists = async () => (await chrome.tabGroups.query({ windowId })).some(group => group.id === saved && group.title === title);
    if (await exists()) {
      signal.throwIfAborted();
      try {
        await chrome.tabs.group({ tabIds: tabId, groupId: saved });
        return;
      } catch (error) {
        // The last member may have closed between query and group.
        if (await exists()) throw error;
      }
    }
  }
  signal.throwIfAborted();
  const groupId = await chrome.tabs.group({ tabIds: tabId, createProperties: { windowId } });
  await chrome.tabGroups.update(groupId, { title });
  await chrome.storage.session.set({ [key]: groupId });
}

export async function openGroupedTab(url: string, signal: AbortSignal) {
  const tab = await chrome.tabs.create({ url, active: false });
  const { id, windowId } = tab;
  if (id === undefined) throw new Error('The browser did not return a tab ID.');
  try {
    // The panel and full-page extension have separate queues but share the same origin.
    const key = `arkrideGroup:${windowId}`;
    await navigator.locks.request(key, { signal }, () => groupTab(id, windowId, key, signal));
    signal.throwIfAborted();
    return tab;
  } catch (error) {
    await chrome.tabs.remove(id).catch(() => {}); // The tab may already be gone.
    throw error;
  }
}
