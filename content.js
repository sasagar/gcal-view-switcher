(() => {
  "use strict";

  let currentView = null;
  let isApplying = false;

  // Cache of all discovered calendars (survives virtual scroll)
  let cachedCalendars = new Map();

  function detectView() {
    const path = window.location.pathname + window.location.search;

    if (/\/r\/day\b/.test(path)) return "day";
    if (/\/r\/week\b/.test(path)) return "week";
    if (/\/r\/month\b/.test(path)) return "month";

    if (/\/r\/custom/.test(path)) {
      const match = path.match(/\/r\/custom(\d+)/);
      if (match) {
        return parseInt(match[1], 10) <= 1 ? "day" : "week";
      }
    }

    return null;
  }

  // Identify calendar list containers by structure, not by locale-specific text.
  // A calendar list is a div[role="list"] that contains
  // li[role="listitem"] > ... > input[type="checkbox"][aria-label].
  function findCalendarLists() {
    const result = [];
    const lists = document.querySelectorAll('div[role="list"][aria-label]');
    for (const list of lists) {
      const hasCalendarCheckbox = list.querySelector(
        'li[role="listitem"] input[type="checkbox"][aria-label]'
      );
      if (hasCalendarCheckbox) {
        result.push(list);
      }
    }
    return result;
  }

  function findSidebarScrollContainer() {
    const lists = findCalendarLists();
    if (lists.length === 0) return null;

    let el = lists[0].parentElement;
    while (el && el !== document.body) {
      const style = getComputedStyle(el);
      if (
        (style.overflowY === "scroll" || style.overflowY === "auto") &&
        el.scrollHeight > el.clientHeight
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  // Collect calendar entries currently rendered in the DOM
  function collectVisibleEntries() {
    const entries = [];
    const seen = new Set();

    for (const list of findCalendarLists()) {
      const section = list.getAttribute("aria-label") || "";

      const inputs = list.querySelectorAll(
        'li[role="listitem"] input[type="checkbox"][aria-label]'
      );

      for (const input of inputs) {
        const name = input.getAttribute("aria-label");
        if (!name || seen.has(name)) continue;
        seen.add(name);

        entries.push({
          id: name,
          name,
          section,
          checked: input.checked,
          element: input,
        });
      }
    }

    return entries;
  }

  // Scroll sidebar and collect all calendar entries into cache.
  async function fullScan() {
    const scrollContainer = findSidebarScrollContainer();

    if (!scrollContainer) {
      updateCache(collectVisibleEntries());
      return;
    }

    const originalScroll = scrollContainer.scrollTop;
    const totalHeight = scrollContainer.scrollHeight;
    const viewHeight = scrollContainer.clientHeight;
    const step = Math.floor(viewHeight / 2);

    for (let pos = 0; pos <= totalHeight; pos += step) {
      scrollContainer.scrollTop = pos;
      await new Promise((r) => setTimeout(r, 150));
      updateCache(collectVisibleEntries());
    }

    scrollContainer.scrollTop = totalHeight;
    await new Promise((r) => setTimeout(r, 150));
    updateCache(collectVisibleEntries());

    scrollContainer.scrollTop = originalScroll;
  }

  function updateCache(entries) {
    for (const entry of entries) {
      cachedCalendars.set(entry.name, {
        id: entry.name,
        name: entry.name,
        section: entry.section,
        checked: entry.checked,
      });
    }
  }

  function getCachedCalendars() {
    const visible = collectVisibleEntries();
    for (const entry of visible) {
      const cached = cachedCalendars.get(entry.name);
      if (cached) {
        cached.checked = entry.checked;
      }
    }
    return Array.from(cachedCalendars.values());
  }

  async function applyProfile(view) {
    if (isApplying) return;
    isApplying = true;

    try {
      const data = await chrome.storage.local.get("profiles");
      const profiles = data.profiles;
      if (!profiles || !profiles[view]) return;

      const profile = profiles[view];
      const visible = new Set(profile.visible || []);
      const hidden = new Set(profile.hidden || []);

      await new Promise((r) => setTimeout(r, 300));

      const scrollContainer = findSidebarScrollContainer();
      if (!scrollContainer) return;

      const originalScroll = scrollContainer.scrollTop;
      const totalHeight = scrollContainer.scrollHeight;
      const viewHeight = scrollContainer.clientHeight;
      const step = Math.floor(viewHeight / 2);

      for (let pos = 0; pos <= totalHeight + step; pos += step) {
        scrollContainer.scrollTop = Math.min(pos, totalHeight);
        await new Promise((r) => setTimeout(r, 150));

        const entries = collectVisibleEntries();
        for (const entry of entries) {
          if (visible.has(entry.name) && !entry.checked) {
            entry.element.click();
            await new Promise((r) => setTimeout(r, 100));
          } else if (hidden.has(entry.name) && entry.checked) {
            entry.element.click();
            await new Promise((r) => setTimeout(r, 100));
          }
        }
      }

      scrollContainer.scrollTop = originalScroll;
    } finally {
      isApplying = false;
    }
  }

  // Watch for manual checkbox changes in the sidebar.
  // Detect calendar checkboxes by structure (inside a calendar list),
  // not by locale-specific text.
  function startCheckboxWatcher() {
    document.addEventListener("change", async (e) => {
      if (isApplying) return;

      const input = e.target;
      if (
        input.tagName !== "INPUT" ||
        input.type !== "checkbox" ||
        !input.getAttribute("aria-label")
      ) {
        return;
      }

      // Verify it's inside a calendar list (by structure)
      const list = input.closest('div[role="list"]');
      if (!list) return;
      const hasCalendarPattern = list.querySelector(
        'li[role="listitem"] input[type="checkbox"][aria-label]'
      );
      if (!hasCalendarPattern) return;

      const view = detectView();
      if (!view) return;

      const calName = input.getAttribute("aria-label");
      const isChecked = input.checked;

      const cached = cachedCalendars.get(calName);
      if (cached) cached.checked = isChecked;

      const data = await chrome.storage.local.get("profiles");
      const profiles = data.profiles || {};
      const profile = profiles[view] || { visible: [], hidden: [] };

      const visibleSet = new Set(profile.visible || []);
      const hiddenSet = new Set(profile.hidden || []);

      if (isChecked) {
        visibleSet.add(calName);
        hiddenSet.delete(calName);
      } else {
        hiddenSet.add(calName);
        visibleSet.delete(calName);
      }

      profiles[view] = {
        visible: Array.from(visibleSet),
        hidden: Array.from(hiddenSet),
      };

      await chrome.storage.local.set({ profiles });
    });
  }

  function startWatching() {
    setInterval(() => {
      const view = detectView();
      if (view && view !== currentView) {
        currentView = view;
        applyProfile(view);
      }
    }, 500);

    currentView = detectView();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "getCalendars") {
      sendResponse(getCachedCalendars());
      return true;
    }

    if (message.type === "rescan") {
      fullScan().then(() => {
        sendResponse(getCachedCalendars());
      });
      return true;
    }

    if (message.type === "getCurrentView") {
      sendResponse({ view: detectView() });
      return true;
    }
  });

  startCheckboxWatcher();
  startWatching();

  // On page load: wait for sidebar, full scan, apply profile
  async function initialize() {
    for (let i = 0; i < 20; i++) {
      if (findCalendarLists().length > 0) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    await fullScan();

    const view = detectView();
    if (view) {
      currentView = view;
      await applyProfile(view);
    }
  }

  initialize();
})();
