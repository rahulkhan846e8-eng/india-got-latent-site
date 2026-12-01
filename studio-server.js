/**
 * studio-server.js - Local 4K/2K/1080p Video Encoder Studio Backend
 * Zero external dependencies: uses built-in Node.js http, fs, path, child_process.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync, exec } = require('child_process');

const PORT = 3456;
const ROOT_DIR = __dirname;
const UPLOADS_DIR = path.join(ROOT_DIR, 'studio-uploads');
const ENCODED_DIR = path.join(ROOT_DIR, 'encoded');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(ENCODED_DIR, { recursive: true });

/**
 * Locate ffmpeg.exe and ffprobe.exe (PATH or WinGet folder)
 */
function findBinary(name) {
  try {
    execFileSync(name, ['-version'], { stdio: 'ignore' });
    return name;
  } catch (e) {}

  const wingetDir = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetDir)) {
    const stack = [wingetDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.toLowerCase() === `${name}.exe`) {
          return full;
        }
      }
    }
  }
  return null;
}

const FFMPEG = findBinary('ffmpeg');
const FFPROBE = findBinary('ffprobe');

const QUALITY_PROFILES = [
  { height: 2160, label: '4K (2160p)', crf: 21, audioBitrate: '192k' },
  { height: 1440, label: '2K (1440p)', crf: 22, audioBitrate: '160k' },
  { height: 1080, label: '1080p Full HD', crf: 22, audioBitrate: '128k' },
  { height: 720,  label: '720p HD', crf: 23, audioBitrate: '128k' },
  { height: 480,  label: '480p SD', crf: 24, audioBitrate: '96k' },
  { height: 360,  label: '360p Low', crf: 25, audioBitrate: '96k' }
];

const jobs = new Map();

function sanitizeName(name) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'video';
}

function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    if (!FFPROBE) return reject(new Error('ffprobe.exe not found on this PC.'));
    const args = [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-show_entries', 'format=duration',
      '-of', 'json',
      filePath
    ];
    const proc = spawn(FFPROBE, args);
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', d => (stdout += d));
    proc.stderr.on('data', d => (stderr += d));
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(stderr || 'ffprobe failed'));
      try {
        const parsed = JSON.parse(stdout);
        const stream = (parsed.streams && parsed.streams[0]) || {};
        const duration = parseFloat(parsed.format?.duration || 0);
        resolve({
          width: Number(stream.width) || 1920,
          height: Number(stream.height) || 1080,
          duration: isNaN(duration) ? 0 : duration
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}

function runFfmpegThumbnail(inputPath, outThumb, duration) {
  return new Promise((resolve) => {
    if (!FFMPEG) return resolve(false);
    const seekTime = duration > 5 ? Math.min(3, Math.floor(duration * 0.1)) : 0;
    const proc = spawn(FFMPEG, [
      '-y', '-ss', String(seekTime), '-i', inputPath,
      '-vframes', '1', '-vf', 'scale=640:-2', '-q:v', '2', outThumb
    ]);
    proc.on('close', code => resolve(code === 0));
  });
}

function runFfmpegEncode(inputPath, outFile, profile, durationSec, onProgress) {
  return new Promise((resolve, reject) => {
    if (!FFMPEG) return reject(new Error('ffmpeg.exe not found on this PC.'));
    const args = [
      '-y',
      '-i', inputPath,
      '-vf', `scale=-2:${profile.height}`,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', String(profile.crf),
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-c:a', 'aac',
      '-b:a', profile.audioBitrate,
      '-progress', 'pipe:1',
      '-nostats',
      outFile
    ];

    const proc = spawn(FFMPEG, args);
    let stderr = '';

    proc.stdout.on('data', chunk => {
      const lines = chunk.toString().split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = parseInt(line.split('=')[1], 10);
          if (!isNaN(us) && durationSec > 0) {
            const pct = Math.min(99, Math.max(0, Math.round((us / 1000000 / durationSec) * 100)));
            onProgress(pct);
          }
        }
      }
    });

    proc.stderr.on('data', d => {
      stderr += d.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });

    proc.on('close', code => {
      if (code === 0) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-300)}`));
      }
    });
  });
}

async function processJob(job, requestedHeights) {
  job.status = 'encoding';
  const baseName = sanitizeName(path.parse(job.originalName).name);
  const folderName = `${baseName}_${job.id}`;
  const outDir = path.join(ENCODED_DIR, folderName);
  fs.mkdirSync(outDir, { recursive: true });
  job.outputDir = outDir;
  job.outputFolderName = folderName;

  // Extract thumbnail first
  const thumbPath = path.join(outDir, 'thumbnail.jpg');
  await runFfmpegThumbnail(job.inputPath, thumbPath, job.duration);

  const selectedProfiles = QUALITY_PROFILES.filter(p => requestedHeights.includes(p.height));

  job.tasks = selectedProfiles.map(p => ({
    height: p.height,
    label: p.label,
    filename: `${p.height}p.mp4`,
    status: 'pending',
    progress: 0,
    sizeMB: null
  }));

  for (let i = 0; i < selectedProfiles.length; i++) {
    const profile = selectedProfiles[i];
    const task = job.tasks[i];
    const outFile = path.join(outDir, task.filename);
    task.status = 'encoding';

    try {
      await runFfmpegEncode(job.inputPath, outFile, profile, job.duration, pct => {
        task.progress = pct;
      });
      const stat = fs.statSync(outFile);
      task.sizeMB = Number((stat.size / (1024 * 1024)).toFixed(1));
      task.progress = 100;
      task.status = 'done';
    } catch (err) {
      task.status = 'error';
      task.error = err.message;
    }
  }

  // Clean up temporary uploaded source file after encoding finishes
  try {
    if (fs.existsSync(job.inputPath)) fs.unlinkSync(job.inputPath);
  } catch (e) {}

  job.status = 'completed';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  // Serve Studio HTML & CSS
  if (req.method === 'GET' && (pathname === '/' || pathname === '/studio.html')) {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'studio.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  if (req.method === 'GET' && pathname === '/css/style.css') {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'css', 'style.css'));
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
    return res.end(css);
  }

  // Health / Tool check
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      ffmpeg: Boolean(FFMPEG),
      ffprobe: Boolean(FFPROBE)
    });
  }

  // Raw stream upload
  if (req.method === 'POST' && pathname === '/api/upload') {
    const rawName = urlObj.searchParams.get('filename') || 'video.mp4';
    const jobId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const safeName = sanitizeName(rawName);
    const inputPath = path.join(UPLOADS_DIR, `${jobId}_${safeName}`);

    const writeStream = fs.createWriteStream(inputPath);
    req.pipe(writeStream);

    writeStream.on('finish', async () => {
      try {
        const info = await probeVideo(inputPath);
        const available = QUALITY_PROFILES.filter(p => p.height <= info.height);
        // Always include at least 360p if source is smaller
        if (available.length === 0) available.push(QUALITY_PROFILES[QUALITY_PROFILES.length - 1]);

        const job = {
          id: jobId,
          originalName: rawName,
          inputPath,
          width: info.width,
          height: info.height,
          duration: info.duration,
          status: 'ready',
          tasks: [],
          outputDir: null,
          outputFolderName: null
        };
        jobs.set(jobId, job);

        sendJson(res, 200, {
          jobId,
          originalName: rawName,
          width: info.width,
          height: info.height,
          duration: info.duration,
          availableQualities: available
        });
      } catch (err) {
        try { fs.unlinkSync(inputPath); } catch (e) {}
        sendJson(res, 500, { error: 'Failed to analyze video: ' + err.message });
      }
    });

    writeStream.on('error', err => {
      sendJson(res, 500, { error: 'Upload write failed: ' + err.message });
    });
    return;
  }

  // Start Encoding
  if (req.method === 'POST' && pathname === '/api/encode') {
    try {
      const body = await readJsonBody(req);
      const job = jobs.get(body.jobId);
      if (!job) return sendJson(res, 404, { error: 'Job not found' });
      if (job.status !== 'ready') return sendJson(res, 400, { error: 'Job already started' });

      const heights = Array.isArray(body.qualities) && body.qualities.length
        ? body.qualities.map(Number)
        : [1080, 720, 480, 360];

      processJob(job, heights);
      return sendJson(res, 200, { started: true, jobId: job.id });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Poll Status
  if (req.method === 'GET' && pathname === '/api/status') {
    const jobId = urlObj.searchParams.get('jobId');
    const job = jobs.get(jobId);
    if (!job) return sendJson(res, 404, { error: 'Job not found' });
    return sendJson(res, 200, {
      id: job.id,
      status: job.status,
      outputDir: job.outputDir,
      outputFolderName: job.outputFolderName,
      tasks: job.tasks
    });
  }

  // Open Output Folder in Windows Explorer
  if (req.method === 'POST' && pathname === '/api/open-folder') {
    try {
      const body = await readJsonBody(req);
      const job = jobs.get(body.jobId);
      const target = (job && job.outputDir && fs.existsSync(job.outputDir)) ? job.outputDir : ENCODED_DIR;
      exec(`explorer.exe "${target}"`);
      return sendJson(res, 200, { opened: target });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('==========================================================');
  console.log(` Latent+ Video Encoder Studio running at: http://localhost:${PORT}/`);
  console.log(` FFmpeg:  ${FFMPEG || 'NOT FOUND'}`);
  console.log(` FFprobe: ${FFPROBE || 'NOT FOUND'}`);
  console.log('==========================================================');
});
