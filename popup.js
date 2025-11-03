// Move TRACKED_SITES to the top, global for all functions
const TRACKED_SITES = [
  "youtube.com",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "linkedin.com",
];

document.addEventListener("DOMContentLoaded", () => {
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const timerEl = document.getElementById("timer");
  const statusEl = document.getElementById("status");
  const siteInput = document.getElementById("siteInput");
  const addSiteBtn = document.getElementById("addSiteBtn");
  const blockedSitesList = document.getElementById("blockedSitesList");
  const siteStatsList = document.getElementById("siteStats");

  if (
    !startBtn ||
    !stopBtn ||
    !timerEl ||
    !statusEl ||
    !siteInput ||
    !addSiteBtn ||
    !blockedSitesList ||
    !siteStatsList
  ) {
    console.error("Some DOM elements are missing!");
    return;
  }

  // --- Start/Stop Focus ---
  startBtn.addEventListener("click", () =>
    chrome.runtime.sendMessage({ action: "startFocus" }, safeUpdateStatus)
  );
  stopBtn.addEventListener("click", () =>
    chrome.runtime.sendMessage({ action: "stopFocus" }, safeUpdateStatus)
  );

  // --- Update Timer & Status ---
  function safeUpdateStatus() {
    chrome.runtime.sendMessage({ action: "getStatus" }, (response) => {
      if (!response) return;
      const { focusMode, timeRemaining } = response;
      timerEl.textContent = formatTime(timeRemaining);
      statusEl.textContent = focusMode
        ? "Focus mode is ON 🔥"
        : "Focus mode is OFF";
      startBtn.disabled = focusMode;
      stopBtn.disabled = !focusMode;
      startBtn.style.backgroundColor = focusMode ? "grey" : "green";
      stopBtn.style.backgroundColor = focusMode ? "red" : "grey";
    });
  }

  function formatTime(seconds) {
    const min = Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0");
    const sec = (seconds % 60).toString().padStart(2, "0");
    return `${min}:${sec}`;
  }

  // --- Blocked Sites ---
  function loadBlockedSites() {
    blockedSitesList.innerHTML = "";
    chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
      blockedSites.forEach(addSiteToList);
    });
  }

  function addSiteToList(site) {
    const li = document.createElement("li");
    li.textContent = site;

    const removeBtn = document.createElement("button");
    removeBtn.textContent = "❌";
    removeBtn.style.marginLeft = "8px";
    removeBtn.style.background = "transparent";
    removeBtn.style.border = "none";
    removeBtn.style.cursor = "pointer";

    removeBtn.addEventListener("click", () => {
      chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
        chrome.storage.sync.set(
          { blockedSites: blockedSites.filter((s) => s !== site) },
          loadBlockedSites
        );
      });
    });

    li.appendChild(removeBtn);
    blockedSitesList.appendChild(li);
  }

  addSiteBtn.addEventListener("click", () => {
    let site = siteInput.value.trim();
    if (!site) return;
    site = site.replace(/^https?:\/\//, "").replace(/\/$/, "");
    chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
      if (!blockedSites.includes(site)) {
        blockedSites.push(site);
        chrome.storage.sync.set({ blockedSites }, () => {
          addSiteToList(site);
          siteInput.value = "";

          // --- Immediately check all open tabs ---
          chrome.tabs.query({}, (tabs) => {
            tabs.forEach((tab) => {
              chrome.runtime.sendMessage({
                action: "checkTab",
                tabId: tab.id,
                url: tab.url,
              });
            });
          });
        });
      }
    });
  });

  // --- Social Media Stats ---
  function loadSiteStats() {
    if (!siteStatsList) return;

    chrome.runtime.sendMessage({ action: "getSiteStats" }, (stats) => {
      if (!stats) return;

      siteStatsList.innerHTML = "";
      let hasTime = false;

      for (const site of TRACKED_SITES) {
        const seconds = stats[site] || 0;
        if (seconds > 0) {
          const li = document.createElement("li");
          const min = Math.floor(seconds / 60);
          const sec = seconds % 60;
          li.textContent = `${capitalize(site)}: ${min}m ${sec}s`;
          siteStatsList.appendChild(li);
          hasTime = true;
        }
      }

      if (!hasTime) {
        const li = document.createElement("li");
        li.textContent = "No social media usage yet!";
        siteStatsList.appendChild(li);
      }
    });
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  // --- Initial Load ---
  loadBlockedSites();
  safeUpdateStatus();
  loadSiteStats();

  // // --- Interval updates ---
  // // Test: update every 5 minutes
  // setInterval(() => {
  //   loadSiteStats();
  //   safeUpdateStatus();
  // }, 5 * 60 * 1000);

  // Live countdown every second
  setInterval(() => {
    safeUpdateStatus();
  }, 1000);

  setInterval(() => {
    loadWeeklyStats();
  }, 7 * 24 * 60 * 60 * 1000); // once a week

  function loadWeeklyStats() {
    chrome.runtime.sendMessage({ action: "getWeeklyStats" }, (stats) => {
      if (!siteStatsList) return;

      siteStatsList.innerHTML = "";
      let hasTime = false;

      for (const site of TRACKED_SITES) {
        const seconds = stats[site] || 0;
        if (seconds > 0) {
          const li = document.createElement("li");
          const min = Math.floor(seconds / 60);
          const sec = seconds % 60;
          li.textContent = `${capitalize(site)}: ${min}m ${sec}s`;
          siteStatsList.appendChild(li);
          hasTime = true;
        }
      }

      if (!hasTime) {
        const li = document.createElement("li");
        li.textContent = "No social media usage this week!";
        siteStatsList.appendChild(li);
      }
    });
  }
});
