function deliverPendingClip() {
  chrome.storage.local.get(['pendingXhsClip'], (res) => {
    const payload = res && res.pendingXhsClip;
    if (!payload) return;
    if (payload.clippedAt && Date.now() - payload.clippedAt > 5 * 60 * 1000) {
      chrome.storage.local.remove(['pendingXhsClip']);
      return;
    }
    window.postMessage(
      {
        type: 'YANXUE_XHS_CLIP_PAYLOAD',
        payload,
      },
      window.location.origin
    );
    chrome.storage.local.remove(['pendingXhsClip']);
  });
}

if (window.location.pathname.includes('/ai-planner')) {
  setTimeout(deliverPendingClip, 700);
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.pendingXhsClip && changes.pendingXhsClip.newValue) {
    if (window.location.pathname.includes('/ai-planner')) {
      setTimeout(deliverPendingClip, 300);
    }
  }
});
