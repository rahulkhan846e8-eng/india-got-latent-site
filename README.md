# India's Got Latent - Video Streaming & Creator Platform

A full-featured, high-performance streaming web application inspired by [India's Got Latent](https://igl-8wky.freeforall.dev/), upgraded with modern OLED dark design, instant theme color switching, and a **Creator Studio** where you can upload and stream your own videos directly.

---

## 🌟 Key Features

### 🎬 1. Streaming & Video Player (`player.html`)
- **Multi-Format Video Engine**:
  - Direct local uploaded videos (stored in high-capacity browser `IndexedDB`).
  - YouTube embeds & URLs via custom Plyr player.
  - Direct MP4 / WebM / HLS stream links.
  - Built-in CDN stream integration with automatic YouTube fallback so streams never break.
- **Double-Tap / Arrow Key Seeking**:
  - Double-click or double-tap left side to seek **-10s** (with animated chevron ripple).
  - Double-click or double-tap right side to seek **+10s** (with animated chevron ripple).
- **Keyboard Shortcuts**:
  - `Space` or `K`: Play / Pause
  - `J` / `L`: Skip backward / forward 10s
  - `M`: Mute / Unmute
  - `F`: Fullscreen
  - `Up` / `Down`: Volume control
- **Playback Resume**: Remembers where you stopped and offers a 1-click *"Resume from MM:SS"* prompt.
- **Autoplay Next Episode**: Plays the next episode automatically with a 5-second cancel countdown.
- **Engagement**:
  - Like & Dislike buttons with live state and local persistence.
  - Watchlist bookmarking.
  - Direct video download button (for uploaded and MP4 videos).
  - Share modal: 1-click copy link, WhatsApp, Telegram, and X (Twitter).
  - Interactive Comments Section: post comments with author name, time-ago stamps, and likes.
- **Up Next Sidebar**: Highlights the active episode with real-time animated equalizer sound bars.

---

### 🎨 2. Theme Customizer (Change Colors Instantly)
You can switch the entire website's accent color on the fly using the **palette icon** in the header:
- 🟣 **Neon Violet (Default)**: `#8b5cf6` & `#ec4899`
- 🔵 **Electric Cyan**: `#06b6d4` & `#3b82f6`
- 🟢 **Matrix Emerald**: `#10b981` & `#14b8a6`
- 🔴 **Crimson Flame**: `#f43f5e` & `#fb7185`
- 🟡 **Sunset Amber**: `#f59e0b` & `#eab308`

Your selected color is saved in `localStorage` and stays across all pages.

---

### 🚀 3. Creator Studio & Video Uploads (`upload.html`)
Upload and stream your own videos with three flexible modes:
1. **Local Video File Upload**:
   - Drag & drop or browse `.mp4`, `.webm`, `.mov`, `.mkv` files.
   - **Auto-Calculates Duration** from the file.
   - **Auto-Captures Thumbnail Frame** at 1.5s using HTML5 Canvas.
   - Stores videos in browser **IndexedDB** so large multi-gigabyte video files can be saved and played locally without size limits!
2. **YouTube Video Link**:
   - Paste any YouTube link or video ID.
   - Automatically extracts video ID and fetches official HD thumbnails.
3. **Direct Video Stream URL**:
   - Paste any direct public MP4 or cloud storage link (e.g., Cloudflare R2, Google Drive, AWS S3).
4. **Manage Catalog & Export**:
   - View, watch, or delete your custom uploaded videos.
   - **"Download okcdn.json"**: One click exports your complete combined video catalog (built-in episodes + your custom uploads) to a single JSON file.
   - **"Import okcdn.json"**: Restore backups easily.

---

### 🏠 4. Homepage & Discovery (`index.html`)
- **Cinematic Hero Banner**: Features the latest episode with backdrop preview, badges, duration, and direct watch action.
- **Category Filter Pills**:
  - All Episodes
  - Season 2
  - Season 1
  - Specials & Shows
  - Bonus Segments
  - ⭐ **My Uploads** (filters only your uploaded videos)
  - 🔖 **Watchlist**
  - ▶️ **Continue Watching** (videos in progress with visual percentage bar)
- **Live Search**: Instant real-time search across titles, descriptions, and guest names.
- **Skeletons & Micro-Interactions**: Shimmer skeletons, hover card lift, scale-in play button, frosted glass badges.

---

### ℹ️ 5. Info & Support (`info.html`)
- **About**: Background on India's Got Latent, Samay Raina, and the fan archive project.
- **FAQ**: Interactive accordion addressing common questions.
- **Contact Form**: Interactive contact submission form.
- **DMCA & Copyright**: Formal DMCA policy and takedown template.

---

## 💻 How to Run the Website

### Option 1: Double-Click (Zero Software Required)
Double-click `open-site.bat` or open `index.html` directly in any web browser (Chrome, Edge, Firefox, Brave, Safari).
The site is built with embedded dataset fallbacks, so **everything works 100% out of the box with zero server setup**.

### Option 2: Run Built-In Local Server
Double-click `start-server.bat` (or run `./serve.ps1` in PowerShell).
This runs a native, zero-dependency Windows HTTP server at:
```
http://localhost:8080/
```
and automatically opens your browser!

---

## 📁 Project Structure

```text
india got latent site/
├── index.html          # Main homepage with hero, filter pills, search & grid
├── player.html         # High-definition video player & comments page
├── upload.html         # Video Creator Studio (upload & manage videos)
├── info.html           # Multi-tab About, FAQ, Contact & DMCA
├── okcdn.json          # Complete 43 episode database
├── site.webmanifest    # PWA mobile web app manifest
├── start-server.bat    # 1-click batch launcher for local server
├── open-site.bat       # 1-click shortcut to open site in browser
├── serve.ps1           # Zero-dependency PowerShell local HTTP server
├── css/
│   └── style.css       # Unified design system & responsive styling
└── js/
    ├── app.js          # Homepage controller (search, filters, cards)
    ├── db.js           # IndexedDB & localStorage manager
    ├── data.js         # Built-in offline fallback episode dataset
    ├── player.js       # Player controller (Plyr, seek, resume, comments)
    ├── theme.js        # Dynamic color theme customizer
    └── upload.js       # Studio controller (frame capture, upload, export)
```

---

## 🌐 Free 1-Click Hosting Options

You can easily host this website online for free for anyone to visit:
- **Cloudflare Pages**: Drag and drop the folder into Cloudflare Pages.
- **GitHub Pages**: Push this folder to a GitHub repository and enable GitHub Pages in Settings.
- **Vercel / Netlify**: Drag and drop the project folder for instant global HTTPS deployment.
