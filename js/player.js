/**
 * player.js - Comprehensive Video Player Controller
 * Integrates Plyr.js with support for:
 * - Local IndexedDB video blobs (user-uploaded files)
 * - YouTube embeds
 * - Direct MP4 / WebM / HLS stream URLs
 * - okcdn worker streams (with automatic YouTube fallback)
 * - 10s skip ripple, keyboard shortcuts, resume playback, comments & watchlist
 */

let plyrPlayer = null;
let hlsInstance = null;
let currentEpisode = null;
let allEpisodesList = [];
let nextEpisodeTimer = null;
let autoplayNextEnabled = true;

/**
 * Initialize Player
 */
async function initPlayer() {
  const urlParams = new URLSearchParams(window.location.search);
  const dataId = urlParams.get('id');

  try {
    // 1. Gather all episodes (custom uploads + default)
    const customEps = LatentDB.getCustomEpisodes();
    let baseEps = window.DEFAULT_EPISODES || [];

    try {
      if (location.protocol.startsWith('http')) {
        const res = await fetch('okcdn.json');
        if (res.ok) {
          const fresh = await res.json();
          if (Array.isArray(fresh) && fresh.length > 0) baseEps = fresh;
        }
      }
    } catch (e) {}

    allEpisodesList = [...customEps, ...baseEps];

    if (!allEpisodesList.length) {
      document.getElementById('player-content').innerHTML = `
        <div style="aspect-ratio:16/9;background:#000;display:grid;place-items:center;color:#888;">
          No episodes found in database.
        </div>`;
      return;
    }

    // 2. Find target episode or default to first
    currentEpisode = allEpisodesList.find(e => e.dataId === dataId) || allEpisodesList[0];

    // 3. Update Page Title and Metadata
    document.title = `${currentEpisode.title} - India's Got Latent`;
    renderEpisodeDetails(currentEpisode);
    renderSidebar(allEpisodesList, currentEpisode.dataId);
    renderComments(currentEpisode.dataId);
    setupSocialActions(currentEpisode);

    // 4. Load Stream & Launch Player
    await loadAndMountVideo(currentEpisode);

  } catch (err) {
    console.error('Player boot failed:', err);
    document.getElementById('player-content').innerHTML = `
      <div style="aspect-ratio:16/9;background:#000;display:grid;place-items:center;color:#ef4444;padding:20px;text-align:center;">
        <div>
          <h4>Failed to load video stream</h4>
          <p style="margin-top:6px;font-size:0.85rem;color:#aaa">${err.message}</p>
          <a href="index.html" class="btn-action" style="margin-top:14px;display:inline-flex">Return to Episodes</a>
        </div>
      </div>`;
  }
}

/**
 * Render Video Details in Player Page
 */
function renderEpisodeDetails(ep) {
  const titleEl = document.getElementById('video-title');
  if (titleEl) titleEl.textContent = ep.title;

  const metaEl = document.getElementById('video-meta');
  if (metaEl) {
    const seasonTag = ep.isCustom ? 'User Upload' : (ep.season ? ep.season.toUpperCase() : 'IGL');
    const duration = ep.duration || 'Full Episode';
    metaEl.innerHTML = `
      <span class="badge-featured" style="font-size:0.75rem">${seasonTag}</span>
      <span>⏱️ ${duration}</span>
      <span>👀 Free Stream</span>
    `;
  }

  const descEl = document.getElementById('video-description');
  if (descEl) {
    descEl.textContent = ep.description || 'Watch full uncensored episode with exclusive banter, behind the scenes, and special guest appearances.';
  }

  // Update Watchlist button state
  const watchlistBtn = document.getElementById('btn-watchlist');
  if (watchlistBtn) {
    const isSaved = LatentDB.isInWatchlist(ep.dataId);
    watchlistBtn.classList.toggle('active', isSaved);
    watchlistBtn.querySelector('.btn-label').textContent = isSaved ? 'In Watchlist' : 'Watchlist';
  }

  // Update Likes state
  const likeState = LatentDB.getLikeState(ep.dataId);
  const likeBtn = document.getElementById('btn-like');
  const dislikeBtn = document.getElementById('btn-dislike');
  if (likeBtn) likeBtn.classList.toggle('active', !!likeState.liked);
  if (dislikeBtn) dislikeBtn.classList.toggle('active', !!likeState.disliked);

  // Download button (for custom or direct MP4)
  const downloadBtn = document.getElementById('btn-download');
  if (downloadBtn) {
    if (ep.isCustom || ep.type === 'blob' || ep.url || (Array.isArray(ep.sources) && ep.sources.length)) {
      downloadBtn.style.display = 'inline-flex';
    } else {
      downloadBtn.style.display = 'none';
    }
  }
}

/**
 * Load and Mount Video in Player
 */
async function loadAndMountVideo(ep) {
  const container = document.getElementById('player-content');
  if (!container) return;

  // Cleanup old player / HLS if existing
  if (hlsInstance) {
    try { hlsInstance.destroy(); } catch (e) {}
    hlsInstance = null;
  }
  if (plyrPlayer) {
    try { plyrPlayer.destroy(); } catch (e) {}
    plyrPlayer = null;
  }

  const poster = ep.thumbnail || (ep.youtubeId ? `https://i.ytimg.com/vi/${ep.youtubeId}/hqdefault.jpg` : '');

  // 1. User Uploaded Video from IndexedDB
  if (ep.type === 'blob' || (ep.isCustom && !ep.youtubeId && !ep.url && !ep.sources)) {
    const videoBlob = await LatentDB.getVideoBlobFromIndexedDB(ep.dataId);
    if (videoBlob) {
      const blobUrl = URL.createObjectURL(videoBlob);
      container.innerHTML = `
        <div class="video-frame-wrap" id="video-wrap">
          <video id="main-player" playsinline controls poster="${poster}">
            <source src="${blobUrl}" type="${videoBlob.type || 'video/mp4'}" />
          </video>
          ${renderDtapOverlays()}
        </div>
      `;
      setupPlyr('#main-player');
      setupDownloadAction(blobUrl, `${ep.title || 'video'}.mp4`);
      return;
    }
  }

  // 2. HLS (.m3u8) Adaptive Stream
  if (ep.type === 'hls' || (ep.url && ep.url.includes('.m3u8'))) {
    container.innerHTML = `
      <div class="video-frame-wrap" id="video-wrap">
        <video id="main-player" playsinline controls poster="${poster}"></video>
        ${renderDtapOverlays()}
      </div>
    `;
    const videoEl = document.getElementById('main-player');

    if (typeof Hls !== 'undefined' && Hls.isSupported()) {
      hlsInstance = new Hls();
      hlsInstance.loadSource(ep.url);
      hlsInstance.attachMedia(videoEl);
      hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
        const availableQualities = hlsInstance.levels
          .map(l => l.height)
          .filter(Boolean)
          .filter((v, i, a) => a.indexOf(v) === i)
          .sort((a, b) => b - a);

        if (availableQualities.length > 0) {
          setupPlyr('#main-player', {
            quality: {
              default: availableQualities.includes(720) ? 720 : availableQualities[0],
              options: availableQualities,
              forced: true,
              onChange: (newQuality) => {
                hlsInstance.levels.forEach((level, levelIndex) => {
                  if (level.height === newQuality) {
                    hlsInstance.currentLevel = levelIndex;
                  }
                });
              }
            }
          });
        } else {
          setupPlyr('#main-player');
        }
      });
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = ep.url;
      setupPlyr('#main-player');
    } else {
      setupPlyr('#main-player');
    }
    return;
  }

  // 3. Multi-Quality Direct MP4 (ep.sources) OR Single Direct MP4 (ep.url)
  if (ep.type === 'mp4' || ep.url || (Array.isArray(ep.sources) && ep.sources.length > 0)) {
    container.innerHTML = `
      <div class="video-frame-wrap" id="video-wrap">
        <video id="main-player" playsinline controls poster="${poster}"></video>
        ${renderDtapOverlays()}
      </div>
    `;
    const videoEl = document.getElementById('main-player');

    if (Array.isArray(ep.sources) && ep.sources.length > 0) {
      const sorted = [...ep.sources].sort((a, b) => Number(b.size) - Number(a.size));
      const sizes = sorted.map(s => Number(s.size)).filter(Boolean);

      sorted.forEach(s => {
        const srcEl = document.createElement('source');
        srcEl.src = s.url;
        srcEl.type = 'video/mp4';
        if (s.size) srcEl.setAttribute('size', s.size);
        videoEl.appendChild(srcEl);
      });
      videoEl.load();

      const defaultQ = sizes.includes(720) ? 720 : (sizes[0] || 720);
      setupPlyr('#main-player', {
        quality: { default: defaultQ, options: sizes }
      });
      setupDownloadAction(sorted[0].url, `${ep.title || 'video'}-${sorted[0].size || 'hd'}p.mp4`);
    } else {
      const srcEl = document.createElement('source');
      srcEl.src = ep.url;
      srcEl.type = 'video/mp4';
      srcEl.setAttribute('size', 1080);
      videoEl.appendChild(srcEl);
      videoEl.load();

      setupPlyr('#main-player');
      setupDownloadAction(ep.url, `${ep.title || 'video'}.mp4`);
    }
    return;
  }

  // 3. YouTube Embed
  if (ep.type === 'youtube' || (!ep.id && ep.youtubeId)) {
    mountYouTubePlayer(container, ep.youtubeId);
    return;
  }

  // 4. okcdn Stream with automatic fallback
  if (ep.type === 'okcdn' && ep.id) {
    let streamsLoaded = false;

    try {
      // Attempt Cloudflare worker fetch
      const workerUrl = `https://okcdn.moivies.workers.dev/?id=${ep.id}`;
      const res = await fetch(workerUrl, { mode: 'cors' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.status === 'success' && data.streams && data.streams.length > 0) {
          container.innerHTML = `
            <div class="video-frame-wrap" id="video-wrap">
              <video id="main-player" playsinline controls poster="${poster}"></video>
              ${renderDtapOverlays()}
            </div>
          `;
          const videoEl = document.getElementById('main-player');
          data.streams.forEach(stream => {
            let size = 720;
            const m = stream.type?.match(/(\d+)p/);
            if (m) size = parseInt(m[1], 10);
            const source = document.createElement('source');
            source.src = stream.url;
            source.type = 'video/mp4';
            source.setAttribute('size', size);
            videoEl.appendChild(source);
          });
          videoEl.load();
          setupPlyr('#main-player');
          streamsLoaded = true;
        }
      }
    } catch (e) {
      console.warn('okcdn worker stream unavailable, falling back to YouTube', e);
    }

    // Seamless Fallback to YouTube if worker was blocked or had invalid referer
    if (!streamsLoaded) {
      if (ep.youtubeId) {
        mountYouTubePlayer(container, ep.youtubeId);
      } else {
        container.innerHTML = `
          <div style="aspect-ratio:16/9;background:#000;display:grid;place-items:center;color:#ef4444;padding:20px;text-align:center;">
            <div>
              <h4>Stream Temporarily Unavailable</h4>
              <p style="margin-top:6px;font-size:0.85rem;color:#aaa">The CDN stream could not be loaded directly.</p>
              <a href="index.html" class="btn-action" style="margin-top:14px;display:inline-flex">Explore other episodes</a>
            </div>
          </div>`;
      }
    }
  }
}

/**
 * Mount YouTube Player using Plyr
 */
function mountYouTubePlayer(container, ytId) {
  container.innerHTML = `
    <div class="video-frame-wrap" id="video-wrap">
      <div id="main-player" data-plyr-provider="youtube" data-plyr-embed-id="${ytId}"></div>
      ${renderDtapOverlays()}
    </div>
  `;

  setupPlyr('#main-player');
}

/**
 * Setup Plyr instance with controls and event handlers
 */
function setupPlyr(selector, extraOptions = {}) {
  if (typeof Plyr === 'undefined') {
    console.warn('Plyr library not found, relying on native player');
    return;
  }

  plyrPlayer = new Plyr(selector, {
    controls: [
      'play-large', 'play', 'progress', 'current-time', 'duration',
      'mute', 'volume', 'captions', 'settings', 'pip', 'airplay', 'fullscreen'
    ],
    settings: ['captions', 'quality', 'speed'],
    speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 2] },
    fullscreen: { enabled: true, fallback: true, iosNative: true },
    keyboard: { focused: true, global: true },
    tooltips: { controls: true, seek: true },
    ...extraOptions
  });

  window.activePlayer = plyrPlayer;

  // Handle Playback resume
  plyrPlayer.on('ready', () => {
    checkPlaybackResume(currentEpisode.dataId);
    setupDoubleTapSeek();
  });

  // Track playback time
  plyrPlayer.on('timeupdate', () => {
    if (plyrPlayer.currentTime && plyrPlayer.duration) {
      LatentDB.saveWatchProgress(currentEpisode.dataId, plyrPlayer.currentTime, plyrPlayer.duration);
    }
  });

  // Autoplay Next on video end
  plyrPlayer.on('ended', () => {
    handleVideoEnded();
  });
}

/**
 * Double Tap Skip (Left: -10s, Right: +10s)
 */
function renderDtapOverlays() {
  return `
    <div class="dtap-overlay dtap-left" id="dtap-left">
      <div class="dtap-content">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
          <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z"/>
        </svg>
        <span>10s</span>
      </div>
    </div>
    <div class="dtap-overlay dtap-right" id="dtap-right">
      <div class="dtap-content">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
          <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/>
        </svg>
        <span>10s</span>
      </div>
    </div>
  `;
}

function setupDoubleTapSeek() {
  const wrap = document.getElementById('video-wrap');
  if (!wrap) return;

  let lastTapTime = 0;
  let lastTapSide = null;

  wrap.addEventListener('click', (e) => {
    const rect = wrap.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const isLeftSide = clickX < rect.width / 2;
    const now = Date.now();

    if (now - lastTapTime < 350 && lastTapSide === (isLeftSide ? 'left' : 'right')) {
      // Double tap confirmed!
      if (isLeftSide) {
        seekRelative(-10);
        pulseRipple('dtap-left');
      } else {
        seekRelative(10);
        pulseRipple('dtap-right');
      }
      lastTapTime = 0;
    } else {
      lastTapTime = now;
      lastTapSide = isLeftSide ? 'left' : 'right';
    }
  });
}

function seekRelative(seconds) {
  if (!plyrPlayer) return;
  const target = Math.max(0, Math.min(plyrPlayer.duration || 99999, plyrPlayer.currentTime + seconds));
  plyrPlayer.currentTime = target;
}

function pulseRipple(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('active');
  setTimeout(() => el.classList.remove('active'), 450);
}

/**
 * Playback Resume Prompt
 */
function checkPlaybackResume(dataId) {
  const progress = LatentDB.getWatchProgress(dataId);
  if (progress && progress.time > 15) {
    const minutes = Math.floor(progress.time / 60);
    const seconds = Math.floor(progress.time % 60).toString().padStart(2, '0');
    const timeStr = `${minutes}:${seconds}`;

    const toast = document.createElement('div');
    toast.className = 'resume-toast';
    toast.innerHTML = `
      <span>Resume from <strong>${timeStr}</strong>?</span>
      <button class="btn-resume" id="btn-do-resume">Resume</button>
      <button class="btn-dismiss-resume" id="btn-dismiss-resume">Start Over</button>
    `;

    document.getElementById('video-wrap')?.appendChild(toast);

    document.getElementById('btn-do-resume')?.addEventListener('click', () => {
      if (plyrPlayer) plyrPlayer.currentTime = progress.time;
      toast.remove();
    });

    document.getElementById('btn-dismiss-resume')?.addEventListener('click', () => {
      toast.remove();
    });

    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 8000);
  }
}

/**
 * Handle Next Episode Autoplay
 */
function handleVideoEnded() {
  if (!autoplayNextEnabled) return;

  const currentIdx = allEpisodesList.findIndex(e => e.dataId === currentEpisode.dataId);
  if (currentIdx >= 0 && currentIdx < allEpisodesList.length - 1) {
    const nextEp = allEpisodesList[currentIdx + 1];
    showAutoplayCountdown(nextEp);
  }
}

function showAutoplayCountdown(nextEp) {
  let secondsLeft = 5;
  const overlay = document.createElement('div');
  overlay.className = 'resume-toast';
  overlay.style.bottom = 'auto';
  overlay.style.top = '20px';
  overlay.style.right = '20px';
  overlay.style.left = 'auto';

  overlay.innerHTML = `
    <span>Playing next in <strong id="cd-timer">${secondsLeft}</strong>s: <strong>${nextEp.title.substr(0, 30)}...</strong></span>
    <button class="btn-resume" id="btn-play-next-now">Play Now</button>
    <button class="btn-dismiss-resume" id="btn-cancel-next">Cancel</button>
  `;

  document.getElementById('video-wrap')?.appendChild(overlay);

  nextEpisodeTimer = setInterval(() => {
    secondsLeft--;
    const timerEl = document.getElementById('cd-timer');
    if (timerEl) timerEl.textContent = secondsLeft;

    if (secondsLeft <= 0) {
      clearInterval(nextEpisodeTimer);
      location.href = `player.html?id=${nextEp.dataId}`;
    }
  }, 1000);

  document.getElementById('btn-play-next-now')?.addEventListener('click', () => {
    clearInterval(nextEpisodeTimer);
    location.href = `player.html?id=${nextEp.dataId}`;
  });

  document.getElementById('btn-cancel-next')?.addEventListener('click', () => {
    clearInterval(nextEpisodeTimer);
    overlay.remove();
  });
}

/**
 * Render Sidebar Episodes
 */
function renderSidebar(episodes, activeDataId) {
  const list = document.getElementById('sidebar-list');
  if (!list) return;

  list.innerHTML = episodes.map(ep => {
    const isActive = ep.dataId === activeDataId;
    const thumb = ep.thumbnail || (ep.youtubeId ? `https://i.ytimg.com/vi/${ep.youtubeId}/hqdefault.jpg` : '');

    return `
      <a class="sidebar-item ${isActive ? 'active' : ''}" href="player.html?id=${ep.dataId}">
        <div class="sidebar-thumb">
          <img src="${thumb}" alt="${ep.title}" loading="lazy" 
               onerror="this.src='https://i.ytimg.com/vi/${ep.youtubeId || 'Z4aMdO8K0XE'}/hqdefault.jpg'" />
        </div>
        <div class="sidebar-info">
          <div class="sidebar-item-title">${ep.title}</div>
          <div class="sidebar-meta">${ep.duration || ''} &bull; ${ep.isCustom ? 'User Upload' : (ep.season ? ep.season.toUpperCase() : '')}</div>
          ${isActive ? `
            <div class="equalizer">
              <div class="eq-bar"></div>
              <div class="eq-bar"></div>
              <div class="eq-bar"></div>
            </div>` : ''}
        </div>
      </a>
    `;
  }).join('');
}

/**
 * Social Sharing and Engagement Setup
 */
function setupSocialActions(ep) {
  // Watchlist Toggle
  const watchlistBtn = document.getElementById('btn-watchlist');
  if (watchlistBtn) {
    watchlistBtn.onclick = () => {
      const isSaved = LatentDB.toggleWatchlist(ep.dataId);
      watchlistBtn.classList.toggle('active', isSaved);
      watchlistBtn.querySelector('.btn-label').textContent = isSaved ? 'In Watchlist' : 'Watchlist';
      showToast(isSaved ? 'Added to Watchlist!' : 'Removed from Watchlist');
    };
  }

  // Like & Dislike
  const likeBtn = document.getElementById('btn-like');
  const dislikeBtn = document.getElementById('btn-dislike');
  if (likeBtn && dislikeBtn) {
    likeBtn.onclick = () => {
      const isLiked = likeBtn.classList.toggle('active');
      dislikeBtn.classList.remove('active');
      LatentDB.setLikeState(ep.dataId, isLiked, false);
      showToast(isLiked ? 'Liked episode! 👍' : 'Removed like');
    };

    dislikeBtn.onclick = () => {
      const isDisliked = dislikeBtn.classList.toggle('active');
      likeBtn.classList.remove('active');
      LatentDB.setLikeState(ep.dataId, false, isDisliked);
      showToast(isDisliked ? 'Disliked episode' : 'Removed dislike');
    };
  }

  // Share Dropdown
  const shareBtn = document.getElementById('btn-share');
  const shareMenu = document.getElementById('share-menu');
  if (shareBtn && shareMenu) {
    shareBtn.onclick = (e) => {
      e.stopPropagation();
      shareMenu.classList.toggle('open');
    };

    document.addEventListener('click', () => {
      shareMenu.classList.remove('open');
    });

    const shareUrl = window.location.href;
    const shareTitle = `${ep.title} - India's Got Latent`;

    document.getElementById('share-wa')?.addEventListener('click', () => {
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(shareTitle + ' ' + shareUrl)}`, '_blank');
    });

    document.getElementById('share-tg')?.addEventListener('click', () => {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`, '_blank');
    });

    document.getElementById('share-x')?.addEventListener('click', () => {
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareTitle)}&url=${encodeURIComponent(shareUrl)}`, '_blank');
    });

    document.getElementById('share-copy')?.addEventListener('click', () => {
      navigator.clipboard.writeText(shareUrl).then(() => {
        showToast('Link copied to clipboard! 📋');
        shareMenu.classList.remove('open');
      });
    });
  }

  // Autoplay Next Toggle
  const autoplayCheckbox = document.getElementById('toggle-autoplay');
  if (autoplayCheckbox) {
    autoplayCheckbox.addEventListener('change', (e) => {
      autoplayNextEnabled = e.target.checked;
    });
  }
}

function setupDownloadAction(url, filename) {
  const btn = document.getElementById('btn-download');
  if (!btn) return;

  btn.onclick = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Download started! 🚀');
  };
}

/**
 * Comments System
 */
function renderComments(dataId) {
  const listEl = document.getElementById('comments-list');
  const countEl = document.getElementById('comments-count');
  if (!listEl) return;

  const comments = LatentDB.getComments(dataId);
  if (countEl) countEl.textContent = `(${comments.length})`;

  if (!comments.length) {
    listEl.innerHTML = `<p style="color:var(--muted);font-size:0.85rem">No comments yet. Be the first to join the conversation!</p>`;
    return;
  }

  listEl.innerHTML = comments.map(c => `
    <div class="comment-card">
      <div class="comment-avatar">${(c.author || 'U')[0].toUpperCase()}</div>
      <div class="comment-body">
        <div class="comment-author-time">
          <span class="comment-author">${escapeHtml(c.author)}</span>
          <span class="comment-time">${formatTimeAgo(c.timestamp)}</span>
        </div>
        <div class="comment-text">${escapeHtml(c.text)}</div>
      </div>
    </div>
  `).join('');
}

function postComment() {
  const authorInput = document.getElementById('comment-author');
  const textInput = document.getElementById('comment-text');

  const author = authorInput?.value.trim() || 'Anonymous Fan';
  const text = textInput?.value.trim();

  if (!text) {
    showToast('Please type a comment first!');
    return;
  }

  LatentDB.addComment(currentEpisode.dataId, author, text);
  if (textInput) textInput.value = '';
  renderComments(currentEpisode.dataId);
  showToast('Comment posted! 💬');
}

function formatTimeAgo(timestamp) {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function escapeHtml(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
  );
}

function showToast(msg) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>✨ ${msg}</span>`;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.4s ease';
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

// Global hook for posting comments
window.postComment = postComment;

// Boot player on page load
window.addEventListener('DOMContentLoaded', initPlayer);
