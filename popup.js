const DEFAULT_DURATION_SECONDS = 60 * 60;
const TRACKED_SITES = [
  "youtube.com",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "reddit.com",
];

document.addEventListener("DOMContentLoaded", () => {
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const timerEl = document.getElementById("timer");
  const statusEl = document.getElementById("status");
  const siteInput = document.getElementById("siteInput");
  const addSiteBtn = document.getElementById("addSiteBtn");
  const blockedSitesList = document.getElementById("blockedSitesList");
  const statsGraph = document.getElementById("statsGraph");
  const themeToggle = document.getElementById("themeToggle");
  const totalTimeEl = document.getElementById("totalTime");

  // --- Dark Mode ---
  const savedTheme = localStorage.getItem("theme");
  if (savedTheme === "dark") document.body.classList.add("dark-mode");

  themeToggle.addEventListener("click", () => {
    document.body.classList.toggle("dark-mode");
    localStorage.setItem(
      "theme",
      document.body.classList.contains("dark-mode") ? "dark" : "light"
    );
  });

  // --- Timer ---
  startBtn.addEventListener("click", () => {
    startBtn.disabled = true;
    chrome.runtime.sendMessage({ action: "startFocus" }, () =>
      setTimeout(safeUpdateStatus, 100)
    );
  });

  stopBtn.addEventListener("click", () => {
    stopBtn.disabled = true;
    chrome.runtime.sendMessage({ action: "stopFocus" }, () =>
      setTimeout(safeUpdateStatus, 100)
    );
  });

  function safeUpdateStatus() {
    chrome.runtime.sendMessage({ action: "getStatus" }, (response) => {
      if (chrome.runtime.lastError || !response) return;
      const { focusMode, timeRemaining } = response;
      let displayTime = focusMode ? timeRemaining : DEFAULT_DURATION_SECONDS;
      if (isNaN(displayTime) || displayTime < 0)
        displayTime = DEFAULT_DURATION_SECONDS;

      timerEl.textContent = formatTime(displayTime);
      statusEl.textContent = focusMode
        ? "Focus mode is ON 🔥"
        : "Focus mode is OFF";
      startBtn.disabled = focusMode;
      stopBtn.disabled = !focusMode;
    });
  }

  function formatTime(seconds) {
    if (seconds < 0) seconds = 0;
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
      if (!blockedSites || blockedSites.length === 0) {
        blockedSitesList.innerHTML =
          "<div style='font-size:12px; color:gray; text-align:center;'>No blocked sites</div>";
        return;
      }
      blockedSites.forEach(addSiteToList);
    });
  }

  function addSiteToList(site) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${site}</span>`;
    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-btn";
    removeBtn.innerHTML = "✖";
    removeBtn.onclick = () => {
      chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
        chrome.storage.sync.set({
          blockedSites: blockedSites.filter((s) => s !== site),
        });
      });
    };
    li.appendChild(removeBtn);
    blockedSitesList.appendChild(li);
  }

  addSiteBtn.addEventListener("click", () => {
    let site = siteInput.value.trim().toLowerCase();
    if (!site) return;

    // CLEANER LOGIC: Remove https, then remove www., then remove paths
    site = site
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "") // Explicitly strip www.
      .replace(/\/$/, "");

    chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
      if (!blockedSites.includes(site)) {
        blockedSites.push(site);
        chrome.storage.sync.set({ blockedSites }, () => {
          siteInput.value = "";
          chrome.tabs.query({}, (tabs) => {
            tabs.forEach((tab) =>
              chrome.runtime.sendMessage({
                action: "checkTab",
                tabId: tab.id,
                url: tab.url,
              })
            );
          });
        });
      }
    });
  });

  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === "sync" && changes.blockedSites) loadBlockedSites();
  });

  // --- Stats ---
  function loadSiteStats() {
    chrome.runtime.sendMessage({ action: "getSiteStats" }, (stats) => {
      if (chrome.runtime.lastError || !stats) return;
      statsGraph.innerHTML = "";

      const validEntries = Object.entries(stats).filter(([site, seconds]) => {
        return (
          site !== "null" &&
          site !== "undefined" &&
          TRACKED_SITES.some((ts) => site.includes(ts))
        );
      });

      const totalSeconds = validEntries.reduce(
        (acc, [_, seconds]) => acc + seconds,
        0
      );
      if (totalTimeEl)
        totalTimeEl.textContent = `Total: ${formatFriendlyTime(totalSeconds)}`;

      if (validEntries.length === 0) {
        statsGraph.innerHTML =
          "<p style='font-size:12px; text-align:center'>No social media usage recorded this week.</p>";
        return;
      }

      const values = validEntries.map((e) => e[1]);
      const maxSeconds = Math.max(...values);
      validEntries
        .sort((a, b) => b[1] - a[1])
        .forEach(([site, seconds]) => {
          if (seconds < 1) return;
          const percent = (seconds / maxSeconds) * 100;

          const row = document.createElement("div");
          row.className = "bar-row";
          row.innerHTML = `
          <div class="bar-label"><strong>${
            site.split(".")[0]
          }</strong> <span>${formatFriendlyTime(seconds)}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width: ${percent}%;"></div></div>
        `;
          statsGraph.appendChild(row);
        });
    });
  }

  function formatFriendlyTime(totalSeconds) {
    if (totalSeconds < 60) return `${totalSeconds}s`;
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    return `${mins}m`;
  }

  loadBlockedSites();
  safeUpdateStatus();
  loadSiteStats();
  setInterval(safeUpdateStatus, 1000);
  setInterval(loadSiteStats, 10000);
});
