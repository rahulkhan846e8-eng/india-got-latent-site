/**
 * db.js - Client-Side Storage Manager
 * Uses IndexedDB for heavy video Blobs and localStorage for metadata,
 * watchlist, playback progress, likes, comments, and theme preference.
 */

const DB_NAME = 'LatentSiteDB';
const DB_VERSION = 1;
const STORE_VIDEOS = 'videos';
const STORE_THUMBS = 'thumbnails';

let dbInstance = null;

/**
 * Initialize IndexedDB
 */
function initDB() {
  return new Promise((resolve, reject) => {
    if (dbInstance) return resolve(dbInstance);

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
        db.createObjectStore(STORE_VIDEOS, { keyPath: 'dataId' });
      }
      if (!db.objectStoreNames.contains(STORE_THUMBS)) {
        db.createObjectStore(STORE_THUMBS, { keyPath: 'dataId' });
      }
    };

    request.onsuccess = (e) => {
      dbInstance = e.target.result;
      resolve(dbInstance);
    };

    request.onerror = (e) => {
      console.error('IndexedDB open error:', e);
      reject(e);
    };
  });
}

/**
 * Save a custom uploaded video file and optional thumbnail to IndexedDB
 */
async function saveVideoToIndexedDB(dataId, videoBlob, thumbBlob) {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_VIDEOS, STORE_THUMBS], 'readwrite');
    tx.oncomplete = () => resolve(true);
    tx.onerror = (e) => reject(e);

    if (videoBlob) {
      tx.objectStore(STORE_VIDEOS).put({ dataId, blob: videoBlob, type: videoBlob.type });
    }
    if (thumbBlob) {
      tx.objectStore(STORE_THUMBS).put({ dataId, blob: thumbBlob, type: thumbBlob.type });
    }
  });
}

/**
 * Get video Blob from IndexedDB
 */
async function getVideoBlobFromIndexedDB(dataId) {
  const db = await initDB();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_VIDEOS, 'readonly');
    const req = tx.objectStore(STORE_VIDEOS).get(dataId);
    req.onsuccess = () => {
      if (req.result && req.result.blob) {
        resolve(req.result.blob);
      } else {
        resolve(null);
      }
    };
    req.onerror = () => resolve(null);
  });
}

/**
 * Get thumbnail Blob URL from IndexedDB
 */
async function getThumbBlobUrl(dataId) {
  const db = await initDB();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_THUMBS, 'readonly');
    const req = tx.objectStore(STORE_THUMBS).get(dataId);
    req.onsuccess = () => {
      if (req.result && req.result.blob) {
        resolve(URL.createObjectURL(req.result.blob));
      } else {
        resolve(null);
      }
    };
    req.onerror = () => resolve(null);
  });
}

/**
 * Delete video and thumbnail from IndexedDB
 */
async function deleteVideoFromIndexedDB(dataId) {
  const db = await initDB();
  return new Promise((resolve) => {
    const tx = db.transaction([STORE_VIDEOS, STORE_THUMBS], 'readwrite');
    tx.objectStore(STORE_VIDEOS).delete(dataId);
    tx.objectStore(STORE_THUMBS).delete(dataId);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

/* ==========================================================================
   LOCALSTORAGE HELPERS (Episodes, Watchlist, Likes, Progress, Comments)
   ========================================================================== */

const STORAGE_KEYS = {
  CUSTOM_EPS: 'latent_custom_episodes',
  WATCHLIST: 'latent_watchlist',
  PROGRESS: 'latent_watch_progress',
  LIKES: 'latent_likes',
  COMMENTS: 'latent_comments',
  THEME: 'latent_theme_accent'
};

/**
 * Get custom episodes stored in localStorage
 */
function getCustomEpisodes() {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.CUSTOM_EPS);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    console.error('Failed reading custom episodes:', e);
    return [];
  }
}

/**
 * Save custom episode metadata
 */
function saveCustomEpisodeMeta(episode) {
  const list = getCustomEpisodes();
  const existingIdx = list.findIndex(e => e.dataId === episode.dataId);
  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], ...episode };
  } else {
    list.unshift(episode);
  }
  localStorage.setItem(STORAGE_KEYS.CUSTOM_EPS, JSON.stringify(list));
  return list;
}

/**
 * Delete custom episode
 */
async function removeCustomEpisode(dataId) {
  let list = getCustomEpisodes();
  list = list.filter(e => e.dataId !== dataId);
  localStorage.setItem(STORAGE_KEYS.CUSTOM_EPS, JSON.stringify(list));
  await deleteVideoFromIndexedDB(dataId);
  return list;
}

/**
 * Watchlist management
 */
function getWatchlist() {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.WATCHLIST);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    return [];
  }
}

function isInWatchlist(dataId) {
  return getWatchlist().includes(dataId);
}

function toggleWatchlist(dataId) {
  let list = getWatchlist();
  if (list.includes(dataId)) {
    list = list.filter(id => id !== dataId);
  } else {
    list.push(dataId);
  }
  localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(list));
  return list.includes(dataId);
}

/**
 * Playback progress (resume video)
 */
function getWatchProgress(dataId) {
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_KEYS.PROGRESS) || '{}');
    return map[dataId] || null;
  } catch (e) {
    return null;
  }
}

function saveWatchProgress(dataId, currentTime, duration) {
  if (!dataId || !currentTime) return;
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_KEYS.PROGRESS) || '{}');
    if (currentTime > 5 && duration && currentTime < duration - 15) {
      map[dataId] = {
        time: currentTime,
        duration: duration,
        percentage: Math.round((currentTime / duration) * 100),
        updatedAt: Date.now()
      };
    } else if (currentTime >= duration - 15) {
      delete map[dataId]; // Completed
    }
    localStorage.setItem(STORAGE_KEYS.PROGRESS, JSON.stringify(map));
  } catch (e) {}
}

function getAllWatchProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.PROGRESS) || '{}');
  } catch (e) {
    return {};
  }
}

/**
 * Likes management
 */
function getLikeState(dataId) {
  try {
    const likes = JSON.parse(localStorage.getItem(STORAGE_KEYS.LIKES) || '{}');
    return likes[dataId] || { liked: false, disliked: false, count: 0 };
  } catch (e) {
    return { liked: false, disliked: false, count: 0 };
  }
}

function setLikeState(dataId, liked, disliked) {
  try {
    const likes = JSON.parse(localStorage.getItem(STORAGE_KEYS.LIKES) || '{}');
    likes[dataId] = { liked, disliked };
    localStorage.setItem(STORAGE_KEYS.LIKES, JSON.stringify(likes));
    return likes[dataId];
  } catch (e) {
    return { liked, disliked };
  }
}

/**
 * Comments management
 */
function getComments(dataId) {
  try {
    const commentsMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMMENTS) || '{}');
    return commentsMap[dataId] || [];
  } catch (e) {
    return [];
  }
}

function addComment(dataId, author, text) {
  if (!text || !text.trim()) return [];
  try {
    const commentsMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMMENTS) || '{}');
    const list = commentsMap[dataId] || [];
    const newComment = {
      id: 'c_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      author: author || 'Fan Member',
      text: text.trim(),
      timestamp: Date.now(),
      likes: 0
    };
    list.unshift(newComment);
    commentsMap[dataId] = list;
    localStorage.setItem(STORAGE_KEYS.COMMENTS, JSON.stringify(commentsMap));
    return list;
  } catch (e) {
    return [];
  }
}

function likeComment(dataId, commentId) {
  try {
    const commentsMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMMENTS) || '{}');
    const list = commentsMap[dataId] || [];
    const comment = list.find(c => c.id === commentId);
    if (comment) {
      comment.likes = (comment.likes || 0) + 1;
      localStorage.setItem(STORAGE_KEYS.COMMENTS, JSON.stringify(commentsMap));
    }
    return list;
  } catch (e) {
    return [];
  }
}

// Make globally available
window.LatentDB = {
  initDB,
  saveVideoToIndexedDB,
  getVideoBlobFromIndexedDB,
  getThumbBlobUrl,
  deleteVideoFromIndexedDB,
  getCustomEpisodes,
  saveCustomEpisodeMeta,
  removeCustomEpisode,
  getWatchlist,
  isInWatchlist,
  toggleWatchlist,
  getWatchProgress,
  saveWatchProgress,
  getAllWatchProgress,
  getLikeState,
  setLikeState,
  getComments,
  addComment,
  likeComment
};
