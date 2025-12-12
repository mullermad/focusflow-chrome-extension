// --- Constants ---
const FOCUS_DURATION = 60 * 60; // 60 minutes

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

// --- Global Cache for Instant Blocking ---
let CACHE_FOCUS_MODE = false;
let CACHE_BLOCKED_SITES = [];

// --- Initialization ---
chrome.alarms.create("heartbeat", { periodInMinutes: 1 });

// Load initial state
chrome.storage.local.get(
  "focusMode",
  (data) => (CACHE_FOCUS_MODE = !!data.focusMode)
);
chrome.storage.sync.get(
  { blockedSites: [] },
  (data) => (CACHE_BLOCKED_SITES = data.blockedSites || [])
);

// Listen for updates
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === "local" && changes.focusMode) {
    CACHE_FOCUS_MODE = changes.focusMode.newValue;
    if (CACHE_FOCUS_MODE) blockAllTabs();
  }
  if (namespace === "sync" && changes.blockedSites) {
    CACHE_BLOCKED_SITES = changes.blockedSites.newValue || [];
    if (CACHE_FOCUS_MODE) blockAllTabs();
  }
});

// --- Messaging ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "startFocus") {
    startFocus().then(() => sendResponse({ success: true }));
    return true;
  } else if (msg.action === "stopFocus") {
    stopFocus().then(() => sendResponse({ success: true }));
    return true;
  } else if (msg.action === "getStatus") {
    getStatus().then(sendResponse);
    return true;
  } else if (msg.action === "getSiteStats") {
    getWeeklyStats().then(sendResponse);
    return true;
  } else if (msg.action === "checkTab" && msg.tabId && msg.url) {
    if (CACHE_FOCUS_MODE && shouldBlockUrl(msg.url)) {
      chrome.tabs.update(msg.tabId, {
        url: chrome.runtime.getURL("blocked.html"),
      });
    }
  }
});

// --- Alarm (Heartbeat) ---
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "heartbeat") {
    updateCurrentSession();
    checkTimerStatus();
  }
});

// --- INSTANT BLOCKING LISTENER ---
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    if (CACHE_FOCUS_MODE && shouldBlockUrl(changeInfo.url)) {
      chrome.tabs.update(tabId, { url: chrome.runtime.getURL("blocked.html") });
    }
    handleStateChange();
  }
});

// --- Focus Logic ---
async function startFocus() {
  const startTime = Date.now();
  await chrome.storage.local.set({
    focusMode: true,
    startTime,
    duration: FOCUS_DURATION,
  });
}

async function stopFocus() {
  await chrome.storage.local.set({
    focusMode: false,
    startTime: null,
    duration: FOCUS_DURATION,
  });
}

function blockAllTabs() {
  chrome.tabs.query({}, (tabs) => {
    tabs.forEach((tab) => {
      if (tab.url && shouldBlockUrl(tab.url)) {
        chrome.tabs.update(tab.id, {
          url: chrome.runtime.getURL("blocked.html"),
        });
      }
    });
  });
}

// --- INTELLIGENT BLOCK CHECKER ---
function shouldBlockUrl(url) {
  if (!url || url.startsWith("chrome://") || url.includes("blocked.html"))
    return false;

  try {
    let hostname = new URL(url).hostname.toLowerCase();

    // Check against every site in the blocked list
    return CACHE_BLOCKED_SITES.some((site) => {
      // Clean up the blocked site (remove http, www, paths)
      let cleanSite = site
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, "")
        .toLowerCase();

      // Match if hostname IS the site OR hostname ENDS WITH .site
      // Example: "facebook.com" blocks "facebook.com" AND "web.facebook.com"
      return hostname === cleanSite || hostname.endsWith("." + cleanSite);
    });
  } catch (e) {
    return false;
  }
}

// --- Timer Status Logic ---
async function checkTimerStatus() {
  const data = await chrome.storage.local.get([
    "focusMode",
    "startTime",
    "duration",
  ]);
  if (data.focusMode && data.startTime) {
    const elapsed = Math.floor((Date.now() - data.startTime) / 1000);
    const duration = data.duration || FOCUS_DURATION;

    if (elapsed >= duration) {
      await stopFocus();
      await chrome.storage.sync.set({ blockedSites: [] });
    }
  }
}

async function getStatus() {
  const data = await chrome.storage.local.get([
    "focusMode",
    "startTime",
    "duration",
  ]);
  const { focusMode, startTime, duration } = data;

  if (!focusMode || !startTime)
    return { focusMode: false, timeRemaining: FOCUS_DURATION };

  const elapsed = Math.floor((Date.now() - startTime) / 1000);
  let timeRemaining = (duration || FOCUS_DURATION) - elapsed;

  if (timeRemaining <= 0)
    return { focusMode: false, timeRemaining: FOCUS_DURATION };

  return { focusMode: true, timeRemaining };
}

// --- Tracking Logic ---
let currentTracking = { domain: null, startTime: null };

function getTrackedDomain(url) {
  if (!url) return null;
  try {
    const hostname = new URL(url).hostname.replace("www.", "").toLowerCase();
    return TRACKED_SITES.find((site) => hostname.includes(site));
  } catch {
    return null;
  }
}

async function updateCurrentSession() {
  if (
    !currentTracking.domain ||
    !TRACKED_SITES.includes(currentTracking.domain) ||
    !currentTracking.startTime
  )
    return;
  const now = Date.now();
  const seconds = Math.floor((now - currentTracking.startTime) / 1000);
  currentTracking.startTime = now;

  if (seconds > 0) {
    const weekKey = getWeekKey();
    const storage = await chrome.storage.local.get("timeTracking");
    const timeTracking = storage.timeTracking || {};
    if (!timeTracking[weekKey]) timeTracking[weekKey] = {};
    if (!timeTracking[weekKey][currentTracking.domain])
      timeTracking[weekKey][currentTracking.domain] = 0;

    timeTracking[weekKey][currentTracking.domain] += seconds;
    await chrome.storage.local.set({ timeTracking });
  }
}

async function handleStateChange() {
  await updateCurrentSession();

  chrome.windows.getCurrent((win) => {
    if (!win || !win.focused) {
      currentTracking = { domain: null, startTime: null };
      return;
    }

    chrome.tabs.query({ active: true, windowId: win.id }, (tabs) => {
      const tab = tabs[0];
      if (!tab) {
        currentTracking = { domain: null, startTime: null };
        return;
      }

      // Attempt Block
      if (CACHE_FOCUS_MODE && shouldBlockUrl(tab.url)) {
        chrome.tabs.update(tab.id, {
          url: chrome.runtime.getURL("blocked.html"),
        });
        // Don't track time if blocked
        currentTracking = { domain: null, startTime: null };
        return;
      }

      const domain = getTrackedDomain(tab.url);
      if (domain) {
        if (currentTracking.domain !== domain) {
          currentTracking = { domain: domain, startTime: Date.now() };
        }
      } else {
        currentTracking = { domain: null, startTime: null };
      }
    });
  });
}

// Listeners
chrome.tabs.onActivated.addListener(handleStateChange);
chrome.windows.onFocusChanged.addListener(handleStateChange);

// Date Helpers
function getWeekKey() {
  const now = new Date();
  const year = now.getFullYear();
  const week = getWeekNumber(now);
  return `week-${year}-${week}`;
}
function getWeekNumber(d) {
  d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}
async function getWeeklyStats() {
  const weekKey = getWeekKey();
  const storage = await chrome.storage.local.get("timeTracking");
  return (storage.timeTracking || {})[weekKey] || {};
}
