const RULESET_ID = 'olgu_ebys_redirect';
const STORAGE_KEY = 'oldstyleEbysEnabled';

async function applyState(enabled) {
  const isEnabled = enabled !== false;
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: isEnabled ? [RULESET_ID] : [],
      disableRulesetIds: isEnabled ? [] : [RULESET_ID]
    });
  } catch (err) {
    console.warn('[OldStyle EBYS] Kural seti güncellenemedi:', err);
  }

  try {
    await chrome.action.setBadgeText({ text: isEnabled ? 'AÇIK' : 'KAPALI' });
    await chrome.action.setBadgeBackgroundColor({
      color: isEnabled ? '#15803d' : '#64748b'
    });
  } catch (err) {
    console.warn('[OldStyle EBYS] Rozet güncellenemedi:', err);
  }

  return isEnabled;
}

async function syncFromStorage() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const enabled = stored[STORAGE_KEY] !== false;
  if (stored[STORAGE_KEY] === undefined) {
    await chrome.storage.local.set({ [STORAGE_KEY]: true });
  }
  return applyState(enabled);
}

chrome.runtime.onInstalled.addListener(() => {
  syncFromStorage();
});

chrome.runtime.onStartup.addListener(() => {
  syncFromStorage();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'GET_STATE') {
    syncFromStorage()
      .then((enabled) => sendResponse({ ok: true, enabled }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'SET_ENABLED') {
    const nextEnabled = Boolean(message.enabled);
    chrome.storage.local
      .set({ [STORAGE_KEY]: nextEnabled })
      .then(() => applyState(nextEnabled))
      .then((enabled) => sendResponse({ ok: true, enabled }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});
