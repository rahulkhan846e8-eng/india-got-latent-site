/**
 * app.js - Homepage Controller
 * Manages video catalog, category filtering, search, hero banner,
 * continue watching, and watchlist.
 */

let allEpisodes = [];
let currentFilter = 'all';
let searchQuery = '';

/**
 * Boot Homepage
 */
async function initApp() {
  renderSkeletons();

  try {
    // 1. Load default built-in episodes
    let baseEpisodes = window.DEFAULT_EPISODES || [];

    // 2. Try fetching latest okcdn.json if served over HTTP
    try {
      if (location.protocol.startsWith('http')) {
        const res = await fetch('okcdn.json');
        if (res.ok) {
          const freshData = await res.json();
          if (Array.isArray(freshData) && freshData.length > 0) {
            baseEpisodes = freshData;
          }
        }
      }
    } catch (e) {
      console.log('Using bundled DEFAULT_EPISODES catalog.');
    }

    // 3. Merge custom user-uploaded episodes
    const customEpisodes = LatentDB.getCustomEpisodes();
    allEpisodes = [...customEpisodes, ...baseEpisodes];

    // 4. Update UI counts and render
    updateCategoryCounts();
    renderHeroBanner();
    renderGrid();
    setupEventListeners();

  } catch (err) {
    console.error('Failed to initialize app:', err);
    document.getElementById('content-area').innerHTML = `
      <div style="text-align:center; padding: 60px 20px; color: var(--muted)">
        <h3>⚠️ Unable to load episodes</h3>
        <p style="margin-top:8px">Please check your connection and refresh.</p>
        <button onclick="location.reload()" class="btn-action" style="margin-top:16px">Refresh Page</button>
      </div>`;
  }
}

/**
 * Render pulsing skeletons
 */
function renderSkeletons() {
  const content = document.getElementById('content-area');
  if (!content) return;

  content.innerHTML = `
    <div class="section-label">Loading Episodes...</div>
    <div class="skeleton-grid">
      ${Array(8).fill(0).map(() => `
        <div class="skeleton-card">
          <div class="skeleton-thumb"></div>
          <div class="skel-info">
            <div class="skel-line title"></div>
            <div class="skel-line meta"></div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

/**
 * Render Top Hero Banner with featured episode
 */
function renderHeroBanner() {
  const heroContainer = document.getElementById('hero-area');
  if (!heroContainer) return;

  // Prioritize latest custom episode or top Season 2 episode
  const featured = allEpisodes[0];
  if (!featured) {
    heroContainer.innerHTML = '';
    return;
  }

  const isSaved = LatentDB.isInWatchlist(featured.dataId);
  const imgUrl = getEpisodeThumb(featured);
  const duration = featured.duration || 'Full Episode';
  const seasonName = getSeasonLabel(featured.season);

  heroContainer.innerHTML = `
    <div class="hero-banner">
      <div class="hero-card">
        <div class="hero-content">
          <div class="hero-badges">
            <span class="badge-featured">⭐ Featured</span>
            <span class="badge-meta">${seasonName}</span>
            <span class="badge-meta">${duration}</span>
          </div>
          <h2 class="hero-title">${featured.title}</h2>
          <p class="hero-description">${featured.description || 'Watch the latest episode with exclusive segments, uncensored comedy, and special guest stars.'}</p>
          <div class="hero-actions">
            <a href="player.html?id=${featured.dataId}" class="btn-hero-play">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z"/>
              </svg>
              Watch Episode
            </a>
            <button class="btn-hero-watchlist" onclick="toggleHeroWatchlist('${featured.dataId}', this)">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
              </svg>
              <span>${isSaved ? 'In Watchlist' : 'Add to Watchlist'}</span>
            </button>
          </div>
        </div>
        <div class="hero-preview">
          <img src="${imgUrl}" alt="${featured.title}" onerror="this.src='https://i.ytimg.com/vi/${featured.youtubeId || 'Z4aMdO8K0XE'}/hqdefault.jpg'" />
          <div class="hero-preview-overlay"></div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Calculate episode counts for filter pills
 */
function updateCategoryCounts() {
  const countAll = allEpisodes.length;
  const countS2 = allEpisodes.filter(e => e.season === 's2').length;
  const countS1 = allEpisodes.filter(e => e.season === 's1').length;
  const countSpecials = allEpisodes.filter(e => e.season === 'special').length;
  const countBonus = allEpisodes.filter(e => e.dataId && (e.dataId.startsWith('bonus-') || e.dataId.includes('bonus'))).length;
  const countUploads = LatentDB.getCustomEpisodes().length;
  const countWatchlist = LatentDB.getWatchlist().length;
  const countProgress = Object.keys(LatentDB.getAllWatchProgress()).length;

  setCountText('cnt-all', countAll);
  setCountText('cnt-s2', countS2);
  setCountText('cnt-s1', countS1);
  setCountText('cnt-specials', countSpecials);
  setCountText('cnt-bonus', countBonus);
  setCountText('cnt-uploads', countUploads);
  setCountText('cnt-watchlist', countWatchlist);
  setCountText('cnt-continue', countProgress);
}

function setCountText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

/**
 * Filter and Render Main Grid
 */
function renderGrid() {
  const container = document.getElementById('content-area');
  if (!container) return;

  let items = [...allEpisodes];

  // Apply search query
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    items = items.filter(e => 
      (e.title && e.title.toLowerCase().includes(q)) ||
      (e.description && e.description.toLowerCase().includes(q)) ||
      (e.dataId && e.dataId.toLowerCase().includes(q))
    );
  }

  // Apply Category Filter
  if (currentFilter === 's2') {
    items = items.filter(e => e.season === 's2');
  } else if (currentFilter === 's1') {
    items = items.filter(e => e.season === 's1');
  } else if (currentFilter === 'special') {
    items = items.filter(e => e.season === 'special');
  } else if (currentFilter === 'bonus') {
    items = items.filter(e => e.dataId && (e.dataId.startsWith('bonus-') || e.dataId.includes('bonus')));
  } else if (currentFilter === 'uploads') {
    items = items.filter(e => e.isCustom || e.type === 'blob');
  } else if (currentFilter === 'watchlist') {
    const saved = LatentDB.getWatchlist();
    items = items.filter(e => saved.includes(e.dataId));
  } else if (currentFilter === 'continue') {
    const history = LatentDB.getAllWatchProgress();
    items = items.filter(e => history[e.dataId]);
  }

  if (items.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 70px 20px; color: var(--muted)">
        <div style="font-size: 48px; margin-bottom: 12px">🔍</div>
        <h3 style="color: var(--text)">No videos found</h3>
        <p style="margin-top: 6px; font-size: 0.9rem">
          ${currentFilter === 'uploads' 
            ? 'You haven\'t uploaded any videos yet. Click "Upload Video" to add your first video!' 
            : 'Try adjusting your search query or switching categories.'}
        </p>
        ${currentFilter === 'uploads' 
          ? `<a href="upload.html" class="btn-action" style="margin-top: 16px; display: inline-flex">Upload Your Video</a>`
          : `<button onclick="resetFilters()" class="btn-action" style="margin-top: 16px">View All Videos</button>`}
      </div>`;
    return;
  }

  // If in 'all' filter and not searching, show structured sections
  if (currentFilter === 'all' && !searchQuery.trim()) {
    renderGroupedSections(container, items);
  } else {
    // Show flat grid
    const label = getFilterTitle(currentFilter, searchQuery);
    container.innerHTML = `
      <div class="section-label">${label} (${items.length})</div>
      <div class="grid">
        ${items.map(renderCardHtml).join('')}
      </div>
    `;
  }
}

/**
 * Render grouped sections for the default homepage view
 */
function renderGroupedSections(container, items) {
  const customItems = items.filter(e => e.isCustom || e.type === 'blob');
  const s2Items = items.filter(e => e.season === 's2' && !e.isCustom);
  const specialItems = items.filter(e => e.season === 'special' && !e.isCustom);
  const s1Items = items.filter(e => e.season === 's1' && e.dataId && e.dataId.startsWith('ep-') && !e.isCustom);
  const bonusItems = items.filter(e => e.season === 's1' && e.dataId && e.dataId.startsWith('bonus-') && !e.isCustom);
  const extraItems = items.filter(e => e.season === 's1' && e.dataId && e.dataId.startsWith('extra-') && !e.isCustom);

  let html = '';

  // Show user's uploads first if present!
  if (customItems.length > 0) {
    html += `
      <div class="section-label">⭐ Your Uploaded Videos (${customItems.length})</div>
      <div class="grid">
        ${customItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (s2Items.length > 0) {
    html += `
      <div class="section-label">Season 2 Episodes (${s2Items.length})</div>
      <div class="grid">
        ${s2Items.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (specialItems.length > 0) {
    html += `
      <div class="section-label">Specials & Shows (${specialItems.length})</div>
      <div class="grid">
        ${specialItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (s1Items.length > 0) {
    html += `
      <div class="section-label">Season 1 Episodes (${s1Items.length})</div>
      <div class="grid">
        ${s1Items.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (bonusItems.length > 0) {
    html += `
      <div class="section-label">Bonus Segments (${bonusItems.length})</div>
      <div class="grid">
        ${bonusItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (extraItems.length > 0) {
    html += `
      <div class="section-label">Extra & Deleted Footage (${extraItems.length})</div>
      <div class="grid">
        ${extraItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  container.innerHTML = html;
}

/**
 * Render single episode card HTML
 */
function renderCardHtml(ep) {
  const imgUrl = getEpisodeThumb(ep);
  const duration = ep.duration || ep.size || '';
  const isCustom = ep.isCustom || ep.type === 'blob';
  const isYouTube = ep.type === 'youtube';

  // Watch progress
  const progress = LatentDB.getWatchProgress(ep.dataId);
  const progressFill = progress && progress.percentage ? `
    <div class="watch-progress-bar">
      <div class="watch-progress-fill" style="width: ${progress.percentage}%"></div>
    </div>` : '';

  // Badge
  let badgeHtml = '';
  if (isCustom) {
    badgeHtml = '<div class="type-badge badge-custom">My Video</div>';
  } else if (isYouTube) {
    badgeHtml = '<div class="type-badge badge-youtube">YouTube</div>';
  } else {
    badgeHtml = '<div class="type-badge badge-cdn">HD Stream</div>';
  }

  return `
    <a class="card" href="player.html?id=${ep.dataId}">
      <div class="thumb">
        <img src="${imgUrl}" alt="${ep.title}" loading="lazy" decoding="async" 
             onerror="this.src='https://i.ytimg.com/vi/${ep.youtubeId || 'Z4aMdO8K0XE'}/hqdefault.jpg'" />
        ${badgeHtml}
        ${duration ? `<div class="duration-badge">${duration}</div>` : ''}
        <div class="play-overlay">
          <div class="play-btn">
            <svg width="22" height="22" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z"/>
            </svg>
          </div>
        </div>
        ${progressFill}
      </div>
      <div class="card-info">
        <div class="card-title">${ep.title}</div>
        <div class="card-meta-row">
          <span class="card-season">${getSeasonLabel(ep.season)}</span>
          <span>${duration}</span>
        </div>
      </div>
    </a>
  `;
}

/**
 * Determine best thumbnail URL
 */
function getEpisodeThumb(ep) {
  if (ep.thumbnail) return ep.thumbnail;
  if (ep.localImage) return `img/${ep.localImage}`;
  if (ep.youtubeId) return `https://i.ytimg.com/vi/${ep.youtubeId}/hqdefault.jpg`;
  return 'https://i.ytimg.com/vi/Z4aMdO8K0XE/hqdefault.jpg';
}

function getSeasonLabel(season) {
  if (season === 's2') return 'Season 2';
  if (season === 's1') return 'Season 1';
  if (season === 'special') return 'Special';
  if (season === 'uploads') return 'User Upload';
  return 'Episode';
}

function getFilterTitle(filter, search) {
  if (search.trim()) return `Search results for "${search}"`;
  switch (filter) {
    case 's2': return 'Season 2 Episodes';
    case 's1': return 'Season 1 Episodes';
    case 'special': return 'Specials & Shows';
    case 'bonus': return 'Bonus Segments';
    case 'uploads': return 'Your Uploaded Videos';
    case 'watchlist': return 'Your Watchlist';
    case 'continue': return 'Continue Watching';
    default: return 'All Episodes';
  }
}

/**
 * Event Listeners Setup
 */
function setupEventListeners() {
  // Category Pill Clicks
  document.querySelectorAll('.pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter || 'all';
      renderGrid();
    });
  });

  // Search input handler
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('clear-search');

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      if (clearBtn) {
        clearBtn.style.display = searchQuery ? 'block' : 'none';
      }
      renderGrid();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      searchQuery = '';
      clearBtn.style.display = 'none';
      renderGrid();
    });
  }

  // Theme dropdown trigger
  const themeTrigger = document.getElementById('theme-trigger');
  const themeDropdown = document.getElementById('theme-dropdown');
  if (themeTrigger && themeDropdown) {
    themeTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      themeDropdown.classList.toggle('open');
    });

    document.addEventListener('click', () => {
      themeDropdown.classList.remove('open');
    });
  }

  // Theme option clicks
  document.querySelectorAll('.theme-option').forEach(btn => {
    btn.addEventListener('click', () => {
      const themeKey = btn.dataset.theme;
      if (window.ThemeManager) {
        window.ThemeManager.applyTheme(themeKey);
        showToast(`Theme changed to ${window.ThemeManager.THEMES[themeKey].name}`);
      }
    });
  });
}

function resetFilters() {
  currentFilter = 'all';
  searchQuery = '';
  const searchInput = document.getElementById('search-input');
  if (searchInput) searchInput.value = '';
  document.querySelectorAll('.pill-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === 'all');
  });
  renderGrid();
}

function toggleHeroWatchlist(dataId, btn) {
  const isAdded = LatentDB.toggleWatchlist(dataId);
  const svg = btn.querySelector('svg');
  const text = btn.querySelector('span');

  if (isAdded) {
    svg.setAttribute('fill', 'currentColor');
    text.textContent = 'In Watchlist';
    showToast('Saved to your Watchlist!');
  } else {
    svg.setAttribute('fill', 'none');
    text.textContent = 'Add to Watchlist';
    showToast('Removed from Watchlist');
  }
  updateCategoryCounts();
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

// Initialize on DOM load
window.addEventListener('DOMContentLoaded', initApp);
