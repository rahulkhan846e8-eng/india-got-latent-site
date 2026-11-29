/**
 * app.js - Disney+ Style Homepage Controller
 * Manages Hero Carousel Slider, 5-Tile Brand Hubs, Header Nav Filters,
 * Search Drawer, Watchlist, Continue Watching, and Episode Grid.
 */

let allEpisodes = [];
let currentFilter = 'all';
let searchQuery = '';
let carouselIndex = 0;
let carouselSlides = [];
let carouselTimer = null;

/**
 * Boot Homepage
 */
async function initApp() {
  renderSkeletons();

  try {
    let baseEpisodes = window.DEFAULT_EPISODES || [];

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

    const customEpisodes = LatentDB.getCustomEpisodes();
    allEpisodes = [...customEpisodes, ...baseEpisodes];

    updateCategoryCounts();
    renderHeroCarousel();
    renderGrid();
    setupEventListeners();
  } catch (err) {
    console.error('Failed to initialize app:', err);
    document.getElementById('content-area').innerHTML = `
      <div style="text-align:center; padding: 60px 20px; color: var(--muted)">
        <h3>Unable to load episodes</h3>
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
    <div class="section-label">Recommended For You</div>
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
 * Render Disney+ Style Hero Carousel Slider
 */
function renderHeroCarousel() {
  const heroContainer = document.getElementById('hero-area');
  if (!heroContainer) return;

  carouselSlides = allEpisodes.slice(0, 6);
  if (!carouselSlides.length) {
    heroContainer.innerHTML = '';
    return;
  }

  heroContainer.innerHTML = `
    <div class="hero-carousel-wrap" id="hero-carousel-wrap">
      <button type="button" class="carousel-arrow prev" id="carousel-prev" aria-label="Previous slide">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="15 18 9 12 15 6"></polyline>
        </svg>
      </button>

      <div class="hero-carousel">
        <div class="carousel-track" id="carousel-track">
          ${carouselSlides.map((ep, idx) => {
            const imgUrl = getEpisodeThumb(ep);
            const seasonName = getSeasonLabel(ep.season);
            const duration = ep.duration || 'Full Episode';
            return `
              <a class="carousel-slide" href="player.html?id=${ep.dataId}">
                <div class="carousel-slide-info">
                  <div class="carousel-badges">
                    <span class="badge-featured">${ep.isCustom ? 'Your Upload' : 'Featured'}</span>
                    <span class="badge-meta">${seasonName}</span>
                    <span class="badge-meta">${duration}</span>
                  </div>
                  <h2 class="carousel-title">${ep.title}</h2>
                  <p class="carousel-desc">${ep.description || 'Stream full uncensored episodes, specials, and bonus segments on Latent+.'}</p>
                  <div class="carousel-cta-row">
                    <span class="btn-disney-play">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M8 5v14l11-7z"/>
                      </svg>
                      Watch Now
                    </span>
                  </div>
                </div>
                <div class="carousel-slide-media">
                  <img src="${imgUrl}" alt="${ep.title}" loading="${idx === 0 ? 'eager' : 'lazy'}"
                       onerror="this.src='https://i.ytimg.com/vi/${ep.youtubeId || 'Z4aMdO8K0XE'}/hqdefault.jpg'" />
                  <div class="carousel-media-fade"></div>
                </div>
              </a>
            `;
          }).join('')}
        </div>

        <div class="carousel-dots" id="carousel-dots">
          ${carouselSlides.map((_, idx) => `
            <button type="button" class="carousel-dot ${idx === 0 ? 'active' : ''}" data-slide="${idx}" aria-label="Slide ${idx + 1}"></button>
          `).join('')}
        </div>
      </div>

      <button type="button" class="carousel-arrow next" id="carousel-next" aria-label="Next slide">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="9 18 15 12 9 6"></polyline>
        </svg>
      </button>
    </div>
  `;

  setupCarouselControls();
}

function setupCarouselControls() {
  const prevBtn = document.getElementById('carousel-prev');
  const nextBtn = document.getElementById('carousel-next');
  const wrap = document.getElementById('hero-carousel-wrap');

  if (prevBtn) {
    prevBtn.addEventListener('click', (e) => {
      e.preventDefault();
      goToSlide(carouselIndex - 1);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', (e) => {
      e.preventDefault();
      goToSlide(carouselIndex + 1);
    });
  }

  document.querySelectorAll('.carousel-dot').forEach(dot => {
    dot.addEventListener('click', (e) => {
      e.preventDefault();
      goToSlide(parseInt(dot.dataset.slide, 10));
    });
  });

  startCarouselAutoplay();

  if (wrap) {
    wrap.addEventListener('mouseenter', () => clearInterval(carouselTimer));
    wrap.addEventListener('mouseleave', startCarouselAutoplay);
  }
}

function startCarouselAutoplay() {
  clearInterval(carouselTimer);
  carouselTimer = setInterval(() => {
    goToSlide(carouselIndex + 1);
  }, 5500);
}

function goToSlide(idx) {
  if (!carouselSlides.length) return;
  carouselIndex = (idx + carouselSlides.length) % carouselSlides.length;

  const track = document.getElementById('carousel-track');
  if (track) {
    track.style.transform = `translateX(-${carouselIndex * 100}%)`;
  }

  document.querySelectorAll('.carousel-dot').forEach((dot, i) => {
    dot.classList.toggle('active', i === carouselIndex);
  });
}

/**
 * Calculate episode counts for filter pills
 */
function updateCategoryCounts() {
  setCountText('cnt-all', allEpisodes.length);
  setCountText('cnt-s2', allEpisodes.filter(e => e.season === 's2').length);
  setCountText('cnt-s1', allEpisodes.filter(e => e.season === 's1').length);
  setCountText('cnt-specials', allEpisodes.filter(e => e.season === 'special').length);
  setCountText('cnt-bonus', allEpisodes.filter(e => e.dataId && (e.dataId.startsWith('bonus-') || e.dataId.includes('bonus'))).length);
  setCountText('cnt-uploads', LatentDB.getCustomEpisodes().length);
  setCountText('cnt-watchlist', LatentDB.getWatchlist().length);
  setCountText('cnt-continue', Object.keys(LatentDB.getAllWatchProgress()).length);
}

function setCountText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

/**
 * Set active filter and sync pills, header nav, and hub tiles
 */
function applyFilter(filterKey, scrollToContent = false) {
  currentFilter = filterKey || 'all';

  document.querySelectorAll('.pill-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === currentFilter);
  });

  document.querySelectorAll('.nav-item-btn[data-nav-filter]').forEach(b => {
    b.classList.toggle('active', b.dataset.navFilter === currentFilter);
  });

  document.querySelectorAll('.hub-tile').forEach(t => {
    t.classList.toggle('active', t.dataset.hubFilter === currentFilter);
  });

  renderGrid();

  if (scrollToContent) {
    document.getElementById('content-area')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/**
 * Filter and Render Main Grid
 */
function renderGrid() {
  const container = document.getElementById('content-area');
  if (!container) return;

  let items = [...allEpisodes];

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    items = items.filter(e =>
      (e.title && e.title.toLowerCase().includes(q)) ||
      (e.description && e.description.toLowerCase().includes(q)) ||
      (e.dataId && e.dataId.toLowerCase().includes(q))
    );
  }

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
        <h3 style="color: var(--text)">No videos found</h3>
        <p style="margin-top: 6px; font-size: 0.9rem">
          ${currentFilter === 'uploads'
            ? 'You haven\'t uploaded any videos yet. Click "Upload" to add your first video!'
            : 'Try adjusting your search query or switching categories.'}
        </p>
        ${currentFilter === 'uploads'
          ? `<a href="upload.html" class="btn-upload-nav" style="margin-top: 16px; display: inline-flex">Upload Your Video</a>`
          : `<button onclick="resetFilters()" class="btn-action" style="margin-top: 16px">View All Videos</button>`}
      </div>`;
    return;
  }

  if (currentFilter === 'all' && !searchQuery.trim()) {
    renderGroupedSections(container, items);
  } else {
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

  if (customItems.length > 0) {
    html += `
      <div class="section-label">Your Uploaded Videos (${customItems.length})</div>
      <div class="grid">
        ${customItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (s2Items.length > 0) {
    html += `
      <div class="section-label">Recommended For You &mdash; Season 2 (${s2Items.length})</div>
      <div class="grid">
        ${s2Items.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (specialItems.length > 0) {
    html += `
      <div class="section-label">Specials &amp; Originals (${specialItems.length})</div>
      <div class="grid">
        ${specialItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  if (s1Items.length > 0) {
    html += `
      <div class="section-label">Season 1 Series (${s1Items.length})</div>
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
      <div class="section-label">Extra &amp; Deleted Footage (${extraItems.length})</div>
      <div class="grid">
        ${extraItems.map(renderCardHtml).join('')}
      </div>
    `;
  }

  container.innerHTML = html;
}

/**
 * Render single Disney+ episode card HTML
 */
function renderCardHtml(ep) {
  const imgUrl = getEpisodeThumb(ep);
  const duration = ep.duration || ep.size || '';
  const isCustom = ep.isCustom || ep.type === 'blob';
  const isYouTube = ep.type === 'youtube';

  const progress = LatentDB.getWatchProgress(ep.dataId);
  const progressFill = progress && progress.percentage ? `
    <div class="watch-progress-bar">
      <div class="watch-progress-fill" style="width: ${progress.percentage}%"></div>
    </div>` : '';

  let badgeHtml = '';
  if (isCustom) {
    badgeHtml = '<div class="type-badge badge-custom">My Video</div>';
  } else if (isYouTube) {
    badgeHtml = '<div class="type-badge badge-youtube">YouTube</div>';
  } else {
    badgeHtml = '<div class="type-badge badge-cdn">HD</div>';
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
            <svg width="20" height="20" viewBox="0 0 24 24">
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
  if (season === 'uploads') return 'My Upload';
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
    btn.addEventListener('click', () => applyFilter(btn.dataset.filter, false));
  });

  // Header Nav Filter Clicks
  document.querySelectorAll('.nav-item-btn[data-nav-filter]').forEach(btn => {
    btn.addEventListener('click', () => applyFilter(btn.dataset.navFilter, btn.dataset.navFilter !== 'all'));
  });

  // 5-Tile Hub Clicks
  document.querySelectorAll('.hub-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      const f = tile.dataset.hubFilter;
      applyFilter(currentFilter === f ? 'all' : f, true);
    });
  });

  // Search Drawer Toggle
  const searchToggle = document.getElementById('nav-search-toggle');
  const searchDrawer = document.getElementById('search-drawer');
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('clear-search');

  if (searchToggle && searchDrawer) {
    searchToggle.addEventListener('click', () => {
      const isOpen = searchDrawer.classList.toggle('open');
      searchToggle.classList.toggle('active', isOpen);
      if (isOpen && searchInput) {
        setTimeout(() => searchInput.focus(), 150);
      }
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      if (clearBtn) clearBtn.style.display = searchQuery ? 'block' : 'none';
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

    document.addEventListener('click', () => themeDropdown.classList.remove('open'));
  }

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
  searchQuery = '';
  const searchInput = document.getElementById('search-input');
  if (searchInput) searchInput.value = '';
  applyFilter('all', false);
}

function showToast(msg) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${msg}</span>`;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.4s ease';
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

window.addEventListener('DOMContentLoaded', initApp);
