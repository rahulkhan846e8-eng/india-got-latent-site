/**
 * upload.js - Video Upload Studio & Management Controller
 * Handles local video file processing, canvas thumbnail generation,
 * YouTube link extraction, IndexedDB storage, and JSON import/export.
 */

let selectedSourceMode = 'file'; // 'file' | 'youtube' | 'url'
let uploadedVideoBlob = null;
let uploadedThumbBlob = null;
let extractedDuration = '';

/**
 * Initialize Upload Studio
 */
document.addEventListener('DOMContentLoaded', () => {
  setupStudioTabs();
  setupSourceTypeSelector();
  setupDropzone();
  setupFormSubmit();
  setupJsonTools();
  renderManageTable();
});

/**
 * Studio Tabs (Upload vs Manage vs Export)
 */
function setupStudioTabs() {
  const tabs = document.querySelectorAll('.studio-tab-btn');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      const target = tab.dataset.target;
      document.getElementById('tab-upload').style.display = target === 'upload' ? 'block' : 'none';
      document.getElementById('tab-manage').style.display = target === 'manage' ? 'block' : 'none';
      document.getElementById('tab-export').style.display = target === 'export' ? 'block' : 'none';

      if (target === 'manage') {
        renderManageTable();
      }
    });
  });
}

/**
 * Source Type Selector (File vs YouTube vs Direct URL)
 */
function setupSourceTypeSelector() {
  const cards = document.querySelectorAll('.source-card');
  cards.forEach(card => {
    card.addEventListener('click', () => {
      cards.forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedSourceMode = card.dataset.source;

      const fileGroup = document.getElementById('source-group-file');
      const ytGroup = document.getElementById('source-group-youtube');
      const urlGroup = document.getElementById('source-group-url');

      if (fileGroup) fileGroup.style.display = selectedSourceMode === 'file' ? 'block' : 'none';
      if (ytGroup) ytGroup.style.display = selectedSourceMode === 'youtube' ? 'block' : 'none';
      if (urlGroup) urlGroup.style.display = selectedSourceMode === 'url' ? 'block' : 'none';
    });
  });

  // YouTube URL input auto-parser
  const ytInput = document.getElementById('yt-url-input');
  if (ytInput) {
    ytInput.addEventListener('input', (e) => {
      const url = e.target.value.trim();
      const ytId = extractYouTubeId(url);
      if (ytId) {
        const thumbPreview = document.getElementById('thumb-preview-img');
        const thumbWrap = document.getElementById('thumb-preview-wrap');
        const ytThumb = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
        if (thumbPreview && thumbWrap) {
          thumbPreview.src = ytThumb;
          thumbWrap.style.display = 'block';
        }
        showToast('YouTube video recognized!');
      }
    });
  }
}

/**
 * File Drag & Drop + Auto Frame Capture
 */
function setupDropzone() {
  const dropzone = document.getElementById('video-dropzone');
  const fileInput = document.getElementById('video-file-input');

  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('click', () => fileInput.click());

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleVideoFile(e.dataTransfer.files[0]);
    }
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleVideoFile(e.target.files[0]);
    }
  });

  // Custom thumbnail file input
  const thumbInput = document.getElementById('thumb-file-input');
  if (thumbInput) {
    thumbInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        uploadedThumbBlob = e.target.files[0];
        const preview = document.getElementById('thumb-preview-img');
        const wrap = document.getElementById('thumb-preview-wrap');
        if (preview && wrap) {
          preview.src = URL.createObjectURL(uploadedThumbBlob);
          wrap.style.display = 'block';
        }
      }
    });
  }
}

/**
 * Process uploaded video file: extract duration & thumbnail frame
 */
function handleVideoFile(file) {
  if (!file.type.startsWith('video/')) {
    alert('Please select a valid video file (.mp4, .webm, .mkv, .mov).');
    return;
  }

  uploadedVideoBlob = file;

  // Auto-fill title if empty
  const titleInput = document.getElementById('video-title-input');
  if (titleInput && !titleInput.value) {
    const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
    titleInput.value = cleanName;
  }

  // Update dropzone UI
  const dropzoneTitle = document.querySelector('.dropzone-title');
  const dropzoneHint = document.querySelector('.dropzone-hint');
  if (dropzoneTitle) dropzoneTitle.textContent = `Selected: ${file.name}`;
  if (dropzoneHint) dropzoneHint.textContent = `Size: ${(file.size / (1024 * 1024)).toFixed(1)} MB - Click to change`;

  // Create temporary video element to extract duration & frame
  const tempVideo = document.createElement('video');
  tempVideo.preload = 'metadata';
  tempVideo.src = URL.createObjectURL(file);
  tempVideo.muted = true;
  tempVideo.playsInline = true;

  tempVideo.onloadedmetadata = () => {
    // Format duration
    const totalSecs = Math.floor(tempVideo.duration);
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    extractedDuration = m > 0 ? `${m}m ${s}s` : `${s}s`;

    const durInput = document.getElementById('video-duration-input');
    if (durInput) durInput.value = extractedDuration;

    // Seek to 1.5s (or middle) for a clean thumbnail
    tempVideo.currentTime = Math.min(1.5, tempVideo.duration / 2);
  };

  tempVideo.onseeked = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(tempVideo, 0, 0, canvas.width, canvas.height);

      canvas.toBlob((blob) => {
        if (blob) {
          uploadedThumbBlob = blob;
          const preview = document.getElementById('thumb-preview-img');
          const wrap = document.getElementById('thumb-preview-wrap');
          if (preview && wrap) {
            preview.src = URL.createObjectURL(blob);
            wrap.style.display = 'block';
          }
        }
      }, 'image/jpeg', 0.85);
    } catch (e) {
      console.warn('Auto frame extraction failed (CORS/format limitation):', e);
    }
  };

  showToast(`Video loaded: ${file.name}`);
}

/**
 * Handle Upload Form Submit
 */
function setupFormSubmit() {
  const form = document.getElementById('upload-video-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const title = document.getElementById('video-title-input')?.value.trim();
    if (!title) {
      alert('Please enter a video title.');
      return;
    }

    const season = document.getElementById('video-season-select')?.value || 's2';
    const duration = document.getElementById('video-duration-input')?.value.trim() || extractedDuration || 'Unknown';
    const description = document.getElementById('video-desc-input')?.value.trim() || '';
    const customId = 'custom-' + Date.now();

    const submitBtn = document.getElementById('btn-submit-upload');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving Video...';
    }

    try {
      let epRecord = {
        title: title,
        dataId: customId,
        id: customId,
        season: season,
        duration: duration,
        description: description,
        createdAt: Date.now(),
        isCustom: true
      };

      if (selectedSourceMode === 'file') {
        if (!uploadedVideoBlob) {
          alert('Please select a video file to upload.');
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Publish Video'; }
          return;
        }

        epRecord.type = 'blob';

        // Save heavy blob into IndexedDB
        await LatentDB.saveVideoToIndexedDB(customId, uploadedVideoBlob, uploadedThumbBlob);

        // If thumbnail blob exists, save object URL or placeholder
        if (uploadedThumbBlob) {
          epRecord.thumbnail = URL.createObjectURL(uploadedThumbBlob);
        }

      } else if (selectedSourceMode === 'youtube') {
        const ytUrl = document.getElementById('yt-url-input')?.value.trim();
        const ytId = extractYouTubeId(ytUrl);
        if (!ytId) {
          alert('Please enter a valid YouTube link or Video ID.');
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Publish Video'; }
          return;
        }
        epRecord.type = 'youtube';
        epRecord.youtubeId = ytId;
        epRecord.thumbnail = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;

      } else if (selectedSourceMode === 'url') {
        const directUrl = document.getElementById('direct-url-input')?.value.trim();
        if (!directUrl) {
          alert('Please enter a direct video URL (e.g. .mp4).');
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Publish Video'; }
          return;
        }
        epRecord.type = 'mp4';
        epRecord.url = directUrl;
        epRecord.thumbnail = document.getElementById('thumb-url-input')?.value.trim() || 'https://i.ytimg.com/vi/Z4aMdO8K0XE/hqdefault.jpg';
      }

      // Save metadata in localStorage
      LatentDB.saveCustomEpisodeMeta(epRecord);

      showToast('Video published successfully! 🎉');

      // Prompt to watch or view in manager
      setTimeout(() => {
        if (confirm('Your video has been published successfully! Would you like to watch it right now?')) {
          location.href = `player.html?id=${customId}`;
        } else {
          location.reload();
        }
      }, 500);

    } catch (err) {
      console.error('Failed to save custom video:', err);
      alert('Error saving video: ' + err.message);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Publish Video';
      }
    }
  });
}

/**
 * Render Manage Videos Table
 */
function renderManageTable() {
  const tableBody = document.getElementById('manage-table-body');
  if (!tableBody) return;

  const customEps = LatentDB.getCustomEpisodes();
  const builtInEps = window.DEFAULT_EPISODES || [];
  const all = [...customEps, ...builtInEps];

  if (!all.length) {
    tableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)">No videos found</td></tr>`;
    return;
  }

  tableBody.innerHTML = all.map(ep => {
    const isCustom = ep.isCustom || ep.type === 'blob';
    const thumb = ep.thumbnail || (ep.youtubeId ? `https://i.ytimg.com/vi/${ep.youtubeId}/hqdefault.jpg` : '');

    return `
      <tr>
        <td>
          <img src="${thumb}" class="manage-thumb-preview" alt="" onerror="this.src='https://i.ytimg.com/vi/Z4aMdO8K0XE/hqdefault.jpg'" />
        </td>
        <td>
          <strong>${ep.title}</strong>
          <div style="font-size:0.75rem;color:var(--muted)">ID: ${ep.dataId}</div>
        </td>
        <td>
          <span class="badge-meta">${ep.season ? ep.season.toUpperCase() : 'IGL'}</span>
        </td>
        <td>
          <span style="font-size:0.75rem;font-weight:700;color:${isCustom ? 'var(--accent)' : 'var(--text-secondary)'}">
            ${isCustom ? '⭐ Your Upload' : 'Official Archive'}
          </span>
        </td>
        <td>${ep.duration || 'Full'}</td>
        <td>
          <a href="player.html?id=${ep.dataId}" class="btn-table-action" target="_blank">Watch</a>
          ${isCustom ? `
            <button class="btn-table-action delete" onclick="deleteVideo('${ep.dataId}')">Delete</button>
          ` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

async function deleteVideo(dataId) {
  if (confirm('Are you sure you want to delete this video?')) {
    await LatentDB.removeCustomEpisode(dataId);
    showToast('Video deleted');
    renderManageTable();
  }
}
window.deleteVideo = deleteVideo;

/**
 * JSON Export & Import Tools
 */
function setupJsonTools() {
  // Export okcdn.json
  const exportBtn = document.getElementById('btn-export-json');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const customEps = LatentDB.getCustomEpisodes();
      const baseEps = window.DEFAULT_EPISODES || [];
      const combined = [...customEps, ...baseEps];

      const jsonStr = JSON.stringify(combined, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = 'okcdn.json';
      document.body.appendChild(a);
      a.click();
      a.remove();

      showToast('okcdn.json downloaded! You can place it in your site folder.');
    });
  }

  // Import okcdn.json
  const importInput = document.getElementById('import-json-input');
  if (importInput) {
    importInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target.result);
          if (Array.isArray(parsed)) {
            // Save imported custom episodes
            parsed.forEach(ep => {
              if (ep.dataId) LatentDB.saveCustomEpisodeMeta(ep);
            });
            showToast(`Imported ${parsed.length} episodes successfully!`);
            renderManageTable();
          } else {
            alert('Invalid JSON: Must be an array of episode objects.');
          }
        } catch (err) {
          alert('Failed to parse JSON file: ' + err.message);
        }
      };
      reader.readAsText(file);
    });
  }
}

/**
 * Helper to extract YouTube video ID from various link formats
 */
function extractYouTubeId(url) {
  if (!url) return '';
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : (url.length === 11 ? url : '');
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
