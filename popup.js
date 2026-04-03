(() => {
  "use strict";

  const msg = chrome.i18n.getMessage;
  const views = ["day", "week", "month"];
  const viewLabels = {
    day: msg("colDay"),
    week: msg("colWeek"),
    month: msg("colMonth"),
  };

  const statusEl = document.getElementById("status");
  const settingsEl = document.getElementById("settings");
  const noCalendarEl = document.getElementById("no-calendar");
  const loadingEl = document.getElementById("loading");
  const tableContainer = document.getElementById("table-container");

  // Set static text from i18n
  document.getElementById("title").textContent = msg("headerTitle");
  loadingEl.textContent = msg("loading");
  noCalendarEl.textContent = msg("openGoogleCalendar");

  const rescanBtn = document.getElementById("rescan-btn");
  rescanBtn.textContent = msg("rescan");
  rescanBtn.title = msg("rescanTitle");

  function showStatus(text) {
    statusEl.textContent = text;
    statusEl.className = "status success";
    setTimeout(() => {
      statusEl.className = "status";
    }, 1500);
  }

  function saveProfiles() {
    const profiles = {};

    for (const view of views) {
      const visible = [];
      const hidden = [];

      const checkboxes = document.querySelectorAll(
        `input[type="checkbox"][data-view="${view}"]`
      );
      checkboxes.forEach((cb) => {
        if (cb.checked) {
          visible.push(cb.dataset.calName);
        } else {
          hidden.push(cb.dataset.calName);
        }
      });

      profiles[view] = { visible, hidden };
    }

    chrome.storage.local.set({ profiles }, () => {
      showStatus(msg("saved"));
    });
  }

  function buildUI(calendarList, savedProfiles) {
    const sections = new Map();
    for (const cal of calendarList) {
      const sec = cal.section || "";
      if (!sections.has(sec)) sections.set(sec, []);
      sections.get(sec).push(cal);
    }

    tableContainer.innerHTML = "";

    for (const [sectionName, cals] of sections) {
      if (sectionName) {
        const heading = document.createElement("div");
        heading.className = "section-heading";
        heading.textContent = sectionName;
        tableContainer.appendChild(heading);
      }

      const table = document.createElement("table");

      const thead = document.createElement("thead");
      const headerRow = document.createElement("tr");
      const nameHeader = document.createElement("th");
      nameHeader.textContent = msg("colCalendar");
      nameHeader.className = "col-name";
      headerRow.appendChild(nameHeader);

      for (const view of views) {
        const th = document.createElement("th");
        th.textContent = viewLabels[view];
        th.className = "col-view";
        headerRow.appendChild(th);
      }
      thead.appendChild(headerRow);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const cal of cals) {
        const row = document.createElement("tr");

        const nameCell = document.createElement("td");
        nameCell.className = "col-name";
        nameCell.textContent = cal.name;
        nameCell.title = cal.name;
        row.appendChild(nameCell);

        for (const view of views) {
          const cell = document.createElement("td");
          cell.className = "col-view";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.dataset.view = view;
          checkbox.dataset.calName = cal.name;

          const profile = savedProfiles?.[view];
          if (profile) {
            const visibleSet = new Set(profile.visible || []);
            checkbox.checked = visibleSet.has(cal.name);
          } else {
            checkbox.checked = cal.checked !== false;
          }

          checkbox.addEventListener("change", saveProfiles);

          cell.appendChild(checkbox);
          row.appendChild(cell);
        }

        tbody.appendChild(row);
      }

      table.appendChild(tbody);
      tableContainer.appendChild(table);
    }

    loadingEl.style.display = "none";
    settingsEl.style.display = "block";
  }

  rescanBtn.addEventListener("click", async () => {
    showStatus(msg("rescanning"));
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const calendars = await chrome.tabs.sendMessage(tab.id, { type: "rescan" });
      if (calendars && calendars.length > 0) {
        const data = await chrome.storage.local.get("profiles");
        buildUI(calendars, data.profiles);
        showStatus(msg("rescanResult", [String(calendars.length)]));
      }
    } catch {
      showStatus(msg("rescanFailed"));
    }
  });

  async function init() {
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (!tab || !tab.url?.includes("calendar.google.com")) {
        loadingEl.style.display = "none";
        noCalendarEl.style.display = "block";
        noCalendarEl.textContent = msg("openGoogleCalendar");
        return;
      }

      const response = await chrome.tabs.sendMessage(tab.id, {
        type: "getCalendars",
      });

      if (!response || response.length === 0) {
        loadingEl.style.display = "none";
        noCalendarEl.style.display = "block";
        noCalendarEl.textContent = msg("noCalendarsFound");
        return;
      }

      const data = await chrome.storage.local.get("profiles");
      buildUI(response, data.profiles);
    } catch {
      loadingEl.style.display = "none";
      noCalendarEl.style.display = "block";
      noCalendarEl.textContent = msg("communicationFailed");
    }
  }

  init();
})();
