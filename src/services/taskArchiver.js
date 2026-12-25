import { Capacitor } from '@capacitor/core';
import { archiveCompletedTasks } from './dataService.js';

const ARCHIVE_HOUR = 3;

let archiveTimeout = null;
let activeUserId = null;
let isArchiving = false;
let visibilityHandler = null;
let appStateListener = null;

function getMsUntilNextArchive() {
  const now = new Date();
  const target = new Date();
  target.setHours(ARCHIVE_HOUR, 0, 0, 0);

  if (now >= target) {
    target.setDate(target.getDate() + 1);
  }

  return target.getTime() - now.getTime();
}

function getStorageKey(userId) {
  return `lastArchiveCheck_${userId}`;
}

function shouldArchiveNow(userId) {
  if (!userId) return false;
  
  const now = new Date();
  const storageKey = getStorageKey(userId);
  const lastArchiveTimestamp = localStorage.getItem(storageKey);
  
  if (!lastArchiveTimestamp) return true;

  const lastArchiveDate = new Date(parseInt(lastArchiveTimestamp, 10));
  
  // Calculate the start of the current "archive cycle" (the most recent 3 AM)
  const mostRecentArchiveTime = new Date(now.getTime());
  mostRecentArchiveTime.setHours(ARCHIVE_HOUR, 0, 0, 0);

  // If it's currently before 3 AM, the most recent archive cycle started at 3 AM YESTERDAY
  if (now < mostRecentArchiveTime) {
    mostRecentArchiveTime.setDate(mostRecentArchiveTime.getDate() - 1);
  }

  // We should archive if the last archive happened before that most recent 3 AM
  const needsArchive = lastArchiveDate < mostRecentArchiveTime;
  
  if (needsArchive) {
    console.log(`[TaskArchiver] Missed archive window. Last: ${lastArchiveDate.toLocaleString()}, Target was: ${mostRecentArchiveTime.toLocaleString()}`);
  }

  return needsArchive;
}

async function runArchiveCycle(userId) {
  if (!userId || isArchiving) return 0;
  isArchiving = true;
  try {
    const count = await archiveCompletedTasks(userId);
    try {
      localStorage.setItem(getStorageKey(userId), Date.now().toString());
    } catch (e) {}
    return count;
  } finally {
    isArchiving = false;
  }
}

function scheduleNextArchive(userId) {
  if (!userId) return;
  
  if (archiveTimeout) clearTimeout(archiveTimeout);

  const ms = getMsUntilNextArchive();
  const nextDate = new Date(Date.now() + ms);
  console.log(`[TaskArchiver] Next archive scheduled: ${nextDate.toLocaleString()} (Zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone})`);

  archiveTimeout = setTimeout(async () => {
    await runArchiveCycle(userId);
    if (activeUserId === userId) {
      scheduleNextArchive(userId);
    }
  }, ms);
}

function checkAndReschedule() {
  if (!activeUserId) return;
  if (shouldArchiveNow(activeUserId)) {
    runArchiveCycle(activeUserId);
  }
  scheduleNextArchive(activeUserId);
}

export function stopTaskArchiver() {
  activeUserId = null;
  if (archiveTimeout) {
    clearTimeout(archiveTimeout);
    archiveTimeout = null;
  }
  if (visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
  if (appStateListener) {
    appStateListener.remove?.().catch(() => {});
    appStateListener = null;
  }
}

export function initTaskArchiver(userId) {
  if (!userId) {
    console.warn('[TaskArchiver] Cannot initialize without userId');
    return;
  }

  stopTaskArchiver();
  activeUserId = userId;

  console.log(`[TaskArchiver] Initializing for user ${userId}. System Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`);

  checkAndReschedule();

  visibilityHandler = () => {
    if (!document.hidden) {
      checkAndReschedule();
    }
  };
  document.addEventListener('visibilitychange', visibilityHandler);

  if (Capacitor.isNativePlatform()) {
    import('@capacitor/app')
      .then(({ App: CapacitorApp }) =>
        CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            checkAndReschedule();
          }
        })
      )
      .then((listener) => {
        if (activeUserId === userId) {
          appStateListener = listener;
        } else {
          listener?.remove?.().catch(() => {});
        }
      })
      .catch(() => {});
  }
}
