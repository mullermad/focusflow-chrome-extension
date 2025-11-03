// --- Constants ---
const FOCUS_DURATION = 60 * 60; // 60 minutes in seconds

const TRACKED_SITES = [
  "youtube.com",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "linkedin.com",
];

let activeSite = null;
let lastActiveTime = Date.now();

// --- Messaging ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "startFocus") {
    startFocus();
    sendResponse({ success: true });
  } else if (msg.action === "stopFocus") {
    stopFocus();
    sendResponse({ success: true });
  } else if (msg.action === "getStatus") {
    getStatus().then(sendResponse);
    return true;
  } else if (msg.action === "getSiteStats") {
    getWeeklyStats().then(sendResponse);
    return true;
  } else if (msg.action === "checkTab" && msg.tabId && msg.url) {
    checkAndBlock({ id: msg.tabId, url: msg.url });
  }
});

// --- Focus Timer ---
async function startFocus() {
  const startTime = Date.now();
  await chrome.storage.local.set({
    focusMode: true,
    startTime,
    duration: FOCUS_DURATION,
  });

  chrome.tabs.query({}, (tabs) => tabs.forEach(checkAndBlock));
}

async function stopFocus() {
  await chrome.storage.local.set({
    focusMode: false,
    startTime: null,
    duration: FOCUS_DURATION,
  });
}

async function getStatus() {
  const data = await chrome.storage.local.get([
    "focusMode",
    "startTime",
    "duration",
  ]);
  const { focusMode, startTime, duration } = data;
  let timeRemaining = duration ?? FOCUS_DURATION;

  if (focusMode && startTime) {
    const elapsed = Math.floor((Date.now() - startTime) / 1000);
    timeRemaining = duration - elapsed;
    if (timeRemaining <= 0) {
      stopFocus();
      return { focusMode: false, timeRemaining: FOCUS_DURATION };
    }
  }

  return { focusMode: !!focusMode, timeRemaining };
}

// --- Tab Blocking ---
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  chrome.storage.local.get("focusMode", ({ focusMode }) => {
    if (focusMode) checkAndBlock(tab);
    trackSiteTime(tab);
  });
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  chrome.tabs.get(activeInfo.tabId, (tab) => {
    chrome.storage.local.get("focusMode", ({ focusMode }) => {
      if (focusMode) checkAndBlock(tab);
      trackSiteTime(tab);
    });
  });
});

function checkAndBlock(tab) {
  if (!tab.url) return;
  let hostname;
  try {
    hostname = new URL(tab.url).hostname.toLowerCase();
  } catch {
    return;
  }

  chrome.storage.sync.get({ blockedSites: [] }, ({ blockedSites }) => {
    for (const site of blockedSites) {
      const cleaned = site
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "")
        .toLowerCase();
      if (hostname === cleaned || hostname.endsWith(cleaned)) {
        chrome.tabs.update(tab.id, {
          url: chrome.runtime.getURL("blocked.html"),
        });
        return;
      }
    }
  });
}

// --- Time Tracking ---

async function trackSiteTime(tab) {
  if (!tab.url) return;
  let hostname;
  try {
    hostname = new URL(tab.url).hostname.replace("www.", "").toLowerCase();
  } catch {
    return;
  }

  const matchedSite = TRACKED_SITES.find((site) => hostname.endsWith(site));
  if (!matchedSite) {
    activeSite = null;
    lastActiveTime = Date.now();
    return;
  }

  if (activeSite) {
    const now = Date.now();
    const delta = Math.floor((now - lastActiveTime) / 1000);
    const weekKey = getWeekKey();
    const storage = await chrome.storage.local.get("timeTracking");
    const timeTracking = storage.timeTracking || {};

    if (!timeTracking[weekKey]) timeTracking[weekKey] = {};
    if (!timeTracking[weekKey][activeSite])
      timeTracking[weekKey][activeSite] = 0;

    timeTracking[weekKey][activeSite] += delta;
    await chrome.storage.local.set({ timeTracking });
  }

  activeSite = matchedSite; // use the canonical site name
  lastActiveTime = Date.now();
}

// --- Weekly Key ---
function getWeekKey() {
  const now = new Date();
  const year = now.getFullYear();
  const week = getWeekNumber(now);
  return `week-${year}-${week}`;
}

// ISO Week Number
function getWeekNumber(d) {
  d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

// --- Get Weekly Stats ---
async function getWeeklyStats() {
  const weekKey = getWeekKey();
  const storage = await chrome.storage.local.get("timeTracking");
  const timeTracking = storage.timeTracking || {};
  return timeTracking[weekKey] || {};
}

// --- Notifications ---
function notifyTimeSpent(stats) {
  let message = "";
  for (const [site, seconds] of Object.entries(stats)) {
    if (seconds > 0) {
      const min = Math.floor(seconds / 60);
      const sec = seconds % 60;
      message += `${capitalize(site)}: ${min}m ${sec}s\n`;
    }
  }
  if (!message) return;

  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Social Media Time Report (This Week)",
    message,
  });
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// --- Weekly notifications (commented for now) ---

setInterval(async () => {
  const stats = await getWeeklyStats();
  notifyTimeSpent(stats);
}, 7 * 24 * 60 * 60 * 1000); // once a week
