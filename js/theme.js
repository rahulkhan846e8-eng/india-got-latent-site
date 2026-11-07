/**
 * theme.js - Dynamic Color & Accent Customizer
 * Allows users to change colors on the fly and persists selection.
 */

const THEMES = {
  purple: {
    name: 'Neon Violet (Default)',
    accent: '#8b5cf6',
    accent2: '#ec4899',
    accentGlow: 'rgba(139, 92, 246, 0.35)',
    bg: '#0a0a12',
    surface: '#12121e',
    card: '#181828',
    border: '#2a2a44'
  },
  blue: {
    name: 'Electric Cyan',
    accent: '#06b6d4',
    accent2: '#3b82f6',
    accentGlow: 'rgba(6, 182, 212, 0.35)',
    bg: '#080d16',
    surface: '#0f172a',
    card: '#162238',
    border: '#1e3352'
  },
  emerald: {
    name: 'Matrix Emerald',
    accent: '#10b981',
    accent2: '#14b8a6',
    accentGlow: 'rgba(16, 185, 129, 0.35)',
    bg: '#08120e',
    surface: '#0e1e17',
    card: '#152b21',
    border: '#1e4032'
  },
  crimson: {
    name: 'Crimson Flame',
    accent: '#f43f5e',
    accent2: '#fb7185',
    accentGlow: 'rgba(244, 63, 94, 0.35)',
    bg: '#12080a',
    surface: '#1e0f13',
    card: '#291419',
    border: '#421d25'
  },
  amber: {
    name: 'Sunset Amber',
    accent: '#f59e0b',
    accent2: '#eab308',
    accentGlow: 'rgba(245, 158, 11, 0.35)',
    bg: '#120f08',
    surface: '#1e180d',
    card: '#292011',
    border: '#42331b'
  }
};

function getActiveTheme() {
  return localStorage.getItem('latent_theme_accent') || 'purple';
}

function applyTheme(themeKey) {
  const theme = THEMES[themeKey] || THEMES.purple;
  const root = document.documentElement;

  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--accent2', theme.accent2);
  root.style.setProperty('--accent-glow', theme.accentGlow);
  root.style.setProperty('--bg', theme.bg);
  root.style.setProperty('--surface', theme.surface);
  root.style.setProperty('--card', theme.card);
  root.style.setProperty('--border', theme.border);

  document.body.setAttribute('data-theme', themeKey);
  localStorage.setItem('latent_theme_accent', themeKey);

  // Update active state in picker UI if present
  document.querySelectorAll('.theme-option').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === themeKey);
  });
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(getActiveTheme());
});
// Apply immediately to avoid flash
applyTheme(getActiveTheme());

window.ThemeManager = {
  THEMES,
  getActiveTheme,
  applyTheme
};
