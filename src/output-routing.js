'use strict';
(function exposeOutputRouting(root) {
  function clampSlideIndex(index, total) {
    const count = Math.max(1, Math.floor(Number(total) || 1));
    return Math.max(0, Math.min(count - 1, Math.floor(Number(index) || 0)));
  }
  function resolveDisplayRoute(display, items, liveItem, liveIndex, liveBlank, mainMode, slideCountForItem) {
    if (display?.__churchflowOutputRole === 'confidence') return { role: 'confidence', blank: liveBlank };
    const routeId = String(display?.__churchflowRoutedItemId || '');
    const routedItem = routeId ? (items || []).find((item) => item.id === routeId) || null : null;
    const item = routedItem || liveItem || null;
    const total = typeof slideCountForItem === 'function' ? slideCountForItem(item) : 1;
    const index = routedItem ? clampSlideIndex(display.__churchflowRoutedIndex, total) : clampSlideIndex(liveIndex, total);
    return {
      role: 'audience',
      item,
      index,
      blank: Boolean(liveBlank),
      mode: display?.__churchflowOutputMode || mainMode,
      independent: Boolean(routedItem)
    };
  }
  const api = Object.freeze({ clampSlideIndex, resolveDisplayRoute });
  if (root) root.churchflowOutputRouting = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
