"""
Latent+ Hugging Face Auto-Publisher
===================================
Native Windows Tkinter GUI that:
  1. Takes a video file (or a multi-quality folder from Video Quality Studio)
  2. Uploads it to your Hugging Face Dataset (e.g. gendudoraemon/videos)
  3. Grabs the direct CDN URL(s)
  4. Updates okcdn.json & js/data.js automatically
  5. Commits & pushes to GitHub (and deploys to Netlify if configured)

Double-click "START - HuggingFace Publisher.bat" to open.
"""

import json
import os
import queue
import re
import subprocess
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, scrolledtext, ttk
from urllib.parse import quote

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(BASE_DIR, "hf_config.json")
OKCDN_JSON = os.path.join(BASE_DIR, "okcdn.json")
DATA_JS = os.path.join(BASE_DIR, "js", "data.js")
NETLIFY_SITE_ID = "1b2ca489-6adc-49d0-92c9-0610b9727339"

# Dark theme palette
BG        = "#1a1a2e"
BG2       = "#16213e"
ACCENT    = "#0f3460"
HIGHLIGHT = "#e94560"
FG        = "#eaeaea"
FG_DIM    = "#888888"
GREEN     = "#4caf50"
RED       = "#ef5350"
BLUE      = "#42a5f5"
YELLOW    = "#ffca28"
BTN_GO    = "#2e7d32"

FONT_TITLE = ("Segoe UI", 18, "bold")
FONT_BODY  = ("Segoe UI", 10)
FONT_MONO  = ("Consolas", 9)
FONT_BTN   = ("Segoe UI", 10, "bold")
FONT_SMALL = ("Segoe UI", 8)


def load_config():
    defaults = {
        "hf_token": "",
        "repo_id": "gendudoraemon/videos",
        "netlify_token": "",
        "auto_git_push": True,
    }
    if os.path.isfile(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                defaults.update(data)
        except Exception:
            pass
    return defaults


def save_config(cfg):
    with open(CONFIG_FILE, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)


def slugify(text):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return s[:40] or "episode"


def _hidden_startupinfo():
    if os.name == "nt":
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        return si
    return None


def probe_duration_str(filepath):
    """Best-effort duration string via ffprobe if available."""
    try:
        import shutil
        ffprobe = shutil.which("ffprobe")
        if not ffprobe:
            winget_dir = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Packages")
            if os.path.isdir(winget_dir):
                for root, _, files in os.walk(winget_dir):
                    for f in files:
                        if f.lower() == "ffprobe.exe":
                            ffprobe = os.path.join(root, f)
                            break
        if not ffprobe:
            return ""
        res = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filepath],
            capture_output=True, text=True, startupinfo=_hidden_startupinfo()
        )
        secs = int(float(res.stdout.strip()))
        h, rem = divmod(secs, 3600)
        m, s = divmod(rem, 60)
        if h > 0:
            return f"{h}h {m}m"
        return f"{m}m {s}s" if m > 0 else f"{s}s"
    except Exception:
        return ""


class HFPublisherApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Latent+ Hugging Face Auto-Publisher")
        self.geometry("780x700")
        self.minsize(700, 620)
        self.configure(bg=BG)

        self.cfg = load_config()
        self.msg_queue = queue.Queue()
        self.is_running = False
        self.selected_mode = "file"  # "file" or "folder"
        self.selected_path = None
        self.selected_thumb = None

        self._build_ui()
        self._poll_queue()

    def _build_ui(self):
        hdr = tk.Frame(self, bg=BG2, pady=12, padx=18)
        hdr.pack(fill="x")
        tk.Label(hdr, text="Latent+ Hugging Face Auto-Publisher", font=FONT_TITLE, bg=BG2, fg=FG).pack(anchor="w")
        tk.Label(
            hdr,
            text="Pick a video (or encoded quality folder) → Auto-uploads to Hugging Face → Updates your website & pushes live!",
            font=FONT_SMALL, bg=BG2, fg=FG_DIM
        ).pack(anchor="w")

        # Notebook tabs
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("TNotebook", background=BG, borderwidth=0)
        style.configure("TNotebook.Tab", background=BG2, foreground=FG, padding=[14, 6], font=("Segoe UI", 9, "bold"))
        style.map("TNotebook.Tab", background=[("selected", ACCENT)])

        nb = ttk.Notebook(self)
        nb.pack(fill="both", expand=True, padx=16, pady=12)

        tab_pub = tk.Frame(nb, bg=BG, padx=10, pady=10)
        tab_cfg = tk.Frame(nb, bg=BG, padx=10, pady=10)
        nb.add(tab_pub, text="  ▶ Publish Video  ")
        nb.add(tab_cfg, text="  ⚙ Hugging Face & Site Settings  ")

        self._build_publish_tab(tab_pub)
        self._build_settings_tab(tab_cfg)

    def _build_publish_tab(self, parent):
        # 1. File / Folder picker
        box1 = tk.Frame(parent, bg=BG2, padx=14, pady=12, highlightthickness=1, highlightbackground=ACCENT)
        box1.pack(fill="x", pady=(0, 10))

        self.path_label = tk.Label(box1, text="No video or folder selected...", font=FONT_BODY, bg=BG2, fg=FG, anchor="w")
        self.path_label.pack(fill="x", pady=(0, 8))

        btn_pick_row = tk.Frame(box1, bg=BG2)
        btn_pick_row.pack(fill="x")

        tk.Button(
            btn_pick_row, text="Select Single Video (.mp4)", font=FONT_BTN,
            bg=ACCENT, fg=FG, relief="flat", padx=12, pady=6, cursor="hand2",
            command=self._pick_single_file
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            btn_pick_row, text="Select Quality Folder (1080p/720p/480p)", font=FONT_BTN,
            bg=ACCENT, fg=FG, relief="flat", padx=12, pady=6, cursor="hand2",
            command=self._pick_quality_folder
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            btn_pick_row, text="Optional Thumbnail", font=FONT_BODY,
            bg="#222a45", fg=FG, relief="flat", padx=10, pady=6, cursor="hand2",
            command=self._pick_thumb
        ).pack(side="right")

        self.thumb_label = tk.Label(box1, text="Thumbnail: Auto / YouTube fallback", font=FONT_SMALL, bg=BG2, fg=FG_DIM, anchor="w")
        self.thumb_label.pack(fill="x", pady=(6, 0))

        # 2. Metadata form
        form = tk.Frame(parent, bg=BG2, padx=14, pady=12, highlightthickness=1, highlightbackground=ACCENT)
        form.pack(fill="x", pady=(0, 10))
        form.columnconfigure(1, weight=1)
        form.columnconfigure(3, weight=1)

        tk.Label(form, text="Episode Title:", font=FONT_BODY, bg=BG2, fg=FG).grid(row=0, column=0, sticky="w", pady=4, padx=(0, 8))
        self.ent_title = tk.Entry(form, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, relief="flat")
        self.ent_title.grid(row=0, column=1, columnspan=3, sticky="ew", pady=4, ipady=4)

        tk.Label(form, text="Season:", font=FONT_BODY, bg=BG2, fg=FG).grid(row=1, column=0, sticky="w", pady=4, padx=(0, 8))
        self.cmb_season = ttk.Combobox(form, values=["s2", "s1", "special", "uploads"], state="readonly", width=15)
        self.cmb_season.set("s2")
        self.cmb_season.grid(row=1, column=1, sticky="w", pady=4)

        tk.Label(form, text="Episode ID (optional):", font=FONT_BODY, bg=BG2, fg=FG).grid(row=1, column=2, sticky="e", pady=4, padx=(12, 8))
        self.ent_id = tk.Entry(form, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, relief="flat")
        self.ent_id.grid(row=1, column=3, sticky="ew", pady=4, ipady=4)

        tk.Label(form, text="Duration:", font=FONT_BODY, bg=BG2, fg=FG).grid(row=2, column=0, sticky="w", pady=4, padx=(0, 8))
        self.ent_dur = tk.Entry(form, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, relief="flat", width=18)
        self.ent_dur.grid(row=2, column=1, sticky="w", pady=4, ipady=4)

        tk.Label(form, text="Description:", font=FONT_BODY, bg=BG2, fg=FG).grid(row=2, column=2, sticky="e", pady=4, padx=(12, 8))
        self.ent_desc = tk.Entry(form, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, relief="flat")
        self.ent_desc.insert(0, "Full episode online stream. Ad-free direct stream.")
        self.ent_desc.grid(row=2, column=3, sticky="ew", pady=4, ipady=4)

        # 3. Publish Button + Progress
        self.btn_publish = tk.Button(
            parent, text="🚀  Upload to Hugging Face & Publish to Website", font=FONT_BTN,
            bg=BTN_GO, fg=FG, relief="flat", padx=20, pady=10, cursor="hand2",
            command=self._start_publish
        )
        self.btn_publish.pack(fill="x", pady=(0, 10))

        self.status_lbl = tk.Label(parent, text="Ready", font=FONT_SMALL, bg=BG, fg=YELLOW, anchor="w")
        self.status_lbl.pack(fill="x")

        # 4. Live Log
        self.log_box = scrolledtext.ScrolledText(
            parent, height=11, bg="#0e111a", fg=FG, font=FONT_MONO,
            relief="flat", borderwidth=0, state="disabled"
        )
        self.log_box.pack(fill="both", expand=True, pady=(4, 0))

    def _build_settings_tab(self, parent):
        box = tk.Frame(parent, bg=BG2, padx=16, pady=16, highlightthickness=1, highlightbackground=ACCENT)
        box.pack(fill="x")
        box.columnconfigure(1, weight=1)

        tk.Label(box, text="Hugging Face Write Token:", font=FONT_BODY, bg=BG2, fg=FG).grid(row=0, column=0, sticky="w", pady=6, padx=(0, 10))
        self.ent_hf_token = tk.Entry(box, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, show="*", relief="flat")
        self.ent_hf_token.insert(0, self.cfg.get("hf_token", ""))
        self.ent_hf_token.grid(row=0, column=1, sticky="ew", pady=6, ipady=4)

        tk.Label(box, text="Dataset Repo (user/name):", font=FONT_BODY, bg=BG2, fg=FG).grid(row=1, column=0, sticky="w", pady=6, padx=(0, 10))
        self.ent_repo = tk.Entry(box, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, relief="flat")
        self.ent_repo.insert(0, self.cfg.get("repo_id", "gendudoraemon/videos"))
        self.ent_repo.grid(row=1, column=1, sticky="ew", pady=6, ipady=4)

        tk.Label(box, text="Netlify Token (optional):", font=FONT_BODY, bg=BG2, fg=FG).grid(row=2, column=0, sticky="w", pady=6, padx=(0, 10))
        self.ent_netlify = tk.Entry(box, font=FONT_BODY, bg="#0e111a", fg=FG, insertbackground=FG, show="*", relief="flat")
        self.ent_netlify.insert(0, self.cfg.get("netlify_token", ""))
        self.ent_netlify.grid(row=2, column=1, sticky="ew", pady=6, ipady=4)

        self.var_git = tk.BooleanVar(value=self.cfg.get("auto_git_push", True))
        tk.Checkbutton(
            box, text="Auto-commit & push updates to GitHub", variable=self.var_git,
            font=FONT_BODY, bg=BG2, fg=FG, selectcolor=ACCENT, activebackground=BG2, activeforeground=FG
        ).grid(row=3, column=0, columnspan=2, sticky="w", pady=8)

        tk.Button(
            box, text="💾  Save Settings", font=FONT_BTN,
            bg=BTN_GO, fg=FG, relief="flat", padx=16, pady=8, cursor="hand2",
            command=self._save_settings
        ).grid(row=4, column=0, columnspan=2, sticky="w", pady=(8, 4))

        tk.Label(
            parent,
            text="Get your Hugging Face Write Token at: https://huggingface.co/settings/tokens (Role: Write)",
            font=FONT_SMALL, bg=BG, fg=FG_DIM
        ).pack(anchor="w", pady=(10, 0))

    def _save_settings(self):
        self.cfg["hf_token"] = self.ent_hf_token.get().strip()
        self.cfg["repo_id"] = self.ent_repo.get().strip() or "gendudoraemon/videos"
        self.cfg["netlify_token"] = self.ent_netlify.get().strip()
        self.cfg["auto_git_push"] = bool(self.var_git.get())
        save_config(self.cfg)
        messagebox.showinfo("Saved", "Settings saved to hf_config.json!")

    def _pick_single_file(self):
        fp = filedialog.askopenfilename(
            title="Select Video File",
            filetypes=[("Video Files", "*.mp4 *.mkv *.mov *.webm *.avi"), ("All Files", "*.*")]
        )
        if not fp:
            return
        self.selected_mode = "file"
        self.selected_path = fp
        fname = os.path.basename(fp)
        self.path_label.configure(text=f"Selected File: {fname}", fg=GREEN)
        if not self.ent_title.get().strip():
            self.ent_title.insert(0, os.path.splitext(fname)[0])
        dur = probe_duration_str(fp)
        if dur:
            self.ent_dur.delete(0, "end")
            self.ent_dur.insert(0, dur)

    def _pick_quality_folder(self):
        folder = filedialog.askdirectory(title="Select Encoded Quality Folder (e.g. encoded/MyVideo)")
        if not folder:
            return
        self.selected_mode = "folder"
        self.selected_path = folder
        self.path_label.configure(text=f"Selected Folder: {os.path.basename(folder)}", fg=BLUE)
        if not self.ent_title.get().strip():
            self.ent_title.insert(0, os.path.basename(folder).replace("_", " "))
        thumb_candidate = os.path.join(folder, "thumbnail.jpg")
        if os.path.isfile(thumb_candidate):
            self.selected_thumb = thumb_candidate
            self.thumb_label.configure(text=f"Thumbnail: {thumb_candidate}", fg=GREEN)
        mp4s = [f for f in os.listdir(folder) if f.lower().endswith(".mp4")]
        if mp4s:
            dur = probe_duration_str(os.path.join(folder, mp4s[0]))
            if dur:
                self.ent_dur.delete(0, "end")
                self.ent_dur.insert(0, dur)

    def _pick_thumb(self):
        fp = filedialog.askopenfilename(
            title="Select Thumbnail Image",
            filetypes=[("Image Files", "*.jpg *.jpeg *.png *.webp"), ("All Files", "*.*")]
        )
        if fp:
            self.selected_thumb = fp
            self.thumb_label.configure(text=f"Thumbnail: {os.path.basename(fp)}", fg=GREEN)

    def _log(self, msg, color=FG):
        self.msg_queue.put(("log", msg, color))

    def _poll_queue(self):
        try:
            while True:
                item = self.msg_queue.get_nowait()
                if item[0] == "log":
                    _, msg, color = item
                    self.log_box.configure(state="normal")
                    tag = f"tag_{color}"
                    self.log_box.tag_configure(tag, foreground=color)
                    self.log_box.insert("end", msg + "\n", tag)
                    self.log_box.see("end")
                    self.log_box.configure(state="disabled")
                elif item[0] == "status":
                    self.status_lbl.configure(text=item[1])
                elif item[0] == "done":
                    self.is_running = False
                    self.btn_publish.configure(state="normal")
                    if item[1]:
                        messagebox.showinfo("Published!", item[2])
        except queue.Empty:
            pass
        self.after(150, self._poll_queue)

    def _start_publish(self):
        if self.is_running:
            return
        token = self.ent_hf_token.get().strip() or self.cfg.get("hf_token", "")
        repo_id = self.ent_repo.get().strip() or self.cfg.get("repo_id", "")
        title = self.ent_title.get().strip()

        if not token:
            messagebox.showwarning("Missing HF Token", "Go to the Settings tab and paste your Hugging Face Write Token first!")
            return
        if not self.selected_path:
            messagebox.showwarning("No Video", "Please select a video file or quality folder first.")
            return
        if not title:
            messagebox.showwarning("Missing Title", "Please enter an Episode Title.")
            return

        self.cfg["hf_token"] = token
        self.cfg["repo_id"] = repo_id
        self.cfg["netlify_token"] = self.ent_netlify.get().strip()
        self.cfg["auto_git_push"] = bool(self.var_git.get())
        save_config(self.cfg)

        self.is_running = True
        self.btn_publish.configure(state="disabled")
        threading.Thread(
            target=self._publish_worker,
            args=(token, repo_id, title, self.cmb_season.get(), self.ent_id.get().strip(), self.ent_dur.get().strip(), self.ent_desc.get().strip()),
            daemon=True
        ).start()

    def _hf_url(self, repo_id, path_in_repo):
        encoded_path = "/".join(quote(part, safe="") for part in path_in_repo.split("/"))
        return f"https://huggingface.co/datasets/{repo_id}/resolve/main/{encoded_path}"

    def _publish_worker(self, token, repo_id, title, season, custom_id, duration, description):
        try:
            from huggingface_hub import HfApi
            api = HfApi(token=token)
            data_id = custom_id or f"{season}-{slugify(title)}"
            remote_folder = slugify(title)

            self.msg_queue.put(("status", "Connecting to Hugging Face..."))
            self._log(f"[HF] Target Dataset: {repo_id}", BLUE)

            thumb_url = ""
            if self.selected_thumb and os.path.isfile(self.selected_thumb):
                thumb_ext = os.path.splitext(self.selected_thumb)[1] or ".jpg"
                remote_thumb = f"{remote_folder}/thumbnail{thumb_ext}"
                self._log(f"[UPLOAD] Uploading thumbnail -> {remote_thumb} ...", YELLOW)
                api.upload_file(
                    path_or_fileobj=self.selected_thumb,
                    path_in_repo=remote_thumb,
                    repo_id=repo_id,
                    repo_type="dataset",
                )
                thumb_url = self._hf_url(repo_id, remote_thumb)
                self._log(f"[OK] Thumbnail URL: {thumb_url}", GREEN)

            episode_entry = {
                "title": title,
                "dataId": data_id,
                "season": season,
                "duration": duration or "Full Episode",
                "type": "mp4",
                "description": description,
            }
            if thumb_url:
                episode_entry["thumbnail"] = thumb_url

            if self.selected_mode == "file":
                fname = os.path.basename(self.selected_path)
                remote_path = f"{remote_folder}/{fname}"
                self.msg_queue.put(("status", f"Uploading {fname} to Hugging Face..."))
                self._log(f"[UPLOAD] Uploading {fname} -> {remote_path} ...", YELLOW)
                api.upload_file(
                    path_or_fileobj=self.selected_path,
                    path_in_repo=remote_path,
                    repo_id=repo_id,
                    repo_type="dataset",
                )
                video_url = self._hf_url(repo_id, remote_path)
                episode_entry["url"] = video_url
                self._log(f"[OK] Stream URL: {video_url}", GREEN)
            else:
                # Multi-quality folder
                sources = []
                for fname in sorted(os.listdir(self.selected_path)):
                    if fname.lower().endswith(".mp4"):
                        m = re.search(r"(\d{3,4})p", fname, re.IGNORECASE)
                        size = int(m.group(1)) if m else 720
                        fpath = os.path.join(self.selected_path, fname)
                        remote_path = f"{remote_folder}/{fname}"
                        self.msg_queue.put(("status", f"Uploading {fname} to Hugging Face..."))
                        self._log(f"[UPLOAD] Uploading {fname} -> {remote_path} ...", YELLOW)
                        api.upload_file(
                            path_or_fileobj=fpath,
                            path_in_repo=remote_path,
                            repo_id=repo_id,
                            repo_type="dataset",
                        )
                        sources.append({"size": size, "url": self._hf_url(repo_id, remote_path)})
                if not sources:
                    raise RuntimeError("No .mp4 files found in the selected folder.")
                sources.sort(key=lambda s: s["size"], reverse=True)
                episode_entry["sources"] = sources
                episode_entry["url"] = sources[0]["url"]
                self._log(f"[OK] Uploaded {len(sources)} qualities!", GREEN)

            # Update okcdn.json & js/data.js
            self.msg_queue.put(("status", "Updating okcdn.json & js/data.js..."))
            with open(OKCDN_JSON, "r", encoding="utf-8") as f:
                catalog = json.load(f)

            existing_idx = next((i for i, ep in enumerate(catalog) if ep.get("dataId") == data_id), None)
            if existing_idx is not None:
                if not thumb_url and catalog[existing_idx].get("thumbnail"):
                    episode_entry["thumbnail"] = catalog[existing_idx]["thumbnail"]
                if catalog[existing_idx].get("youtubeId"):
                    episode_entry["youtubeId"] = catalog[existing_idx]["youtubeId"]
                catalog[existing_idx] = episode_entry
                self._log(f"[CATALOG] Updated existing episode '{data_id}' in okcdn.json", BLUE)
            else:
                catalog.insert(0, episode_entry)
                self._log(f"[CATALOG] Added new episode '{data_id}' to okcdn.json", BLUE)

            with open(OKCDN_JSON, "w", encoding="utf-8") as f:
                json.dump(catalog, f, indent=2, ensure_ascii=False)

            with open(DATA_JS, "w", encoding="utf-8") as f:
                f.write("window.DEFAULT_EPISODES = " + json.dumps(catalog, indent=2, ensure_ascii=False) + ";\n")

            # Git commit & push
            if self.cfg.get("auto_git_push", True):
                self.msg_queue.put(("status", "Pushing changes to GitHub..."))
                self._log("[GIT] Committing & pushing okcdn.json + js/data.js ...", YELLOW)
                subprocess.run(["git", "add", "okcdn.json", "js/data.js"], cwd=BASE_DIR, check=True, startupinfo=_hidden_startupinfo())
                subprocess.run(["git", "commit", "-m", f"feat: publish {title} ({data_id})"], cwd=BASE_DIR, check=True, startupinfo=_hidden_startupinfo())
                subprocess.run(["git", "push", "origin", "main"], cwd=BASE_DIR, check=True, startupinfo=_hidden_startupinfo())
                self._log("[GIT] Pushed to GitHub successfully!", GREEN)

            # Optional Netlify CLI deploy if netlify_token provided
            netlify_tok = self.cfg.get("netlify_token", "").strip()
            if netlify_tok:
                self.msg_queue.put(("status", "Deploying to Netlify..."))
                self._log("[NETLIFY] Deploying updated site to Netlify...", YELLOW)
                npx_cmd = r"C:\Program Files\nodejs\npx.cmd"
                r = subprocess.run(
                    [npx_cmd, "-y", "netlify-cli", "deploy", "--prod", "--dir=.", f"--site={NETLIFY_SITE_ID}", f"--auth={netlify_tok}"],
                    cwd=BASE_DIR, capture_output=True, text=True, startupinfo=_hidden_startupinfo()
                )
                if r.returncode == 0:
                    self._log("[NETLIFY] Live site updated!", GREEN)
                else:
                    self._log(f"[NETLIFY] Deploy note: {r.stderr[-250:]}", RED)

            live_url = f"https://india-got-latent-stream.netlify.app/player.html?id={data_id}"
            self.msg_queue.put(("status", "Published!"))
            self._log(f"[DONE] Episode ready: {live_url}", GREEN)
            self.msg_queue.put(("done", True, f"Uploaded & saved to website!\n\nEpisode ID: {data_id}\nURL: {live_url}"))

        except Exception as exc:
            self._log(f"[ERROR] {exc}", RED)
            self.msg_queue.put(("status", "Error occurred"))
            self.msg_queue.put(("done", False, ""))


if __name__ == "__main__":
    app = HFPublisherApp()
    app.mainloop()
