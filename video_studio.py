"""
Latent+ Video Quality Studio
============================
Native Windows Tkinter GUI to split any 4K / 2K / 1080p / any video file
into lower qualities (2160p, 1440p, 1080p, 720p, 480p, 360p) and save
each video into its own separate folder inside `encoded/`.

Speed optimizations:
  1. Auto-detects GPU hardware encoder (Intel QSV / NVIDIA NVENC / AMD AMF)
  2. Instant stream-copy (-c copy) when output matches source resolution (.mp4)
  3. Single-pass multi-output filter_complex (decodes source ONCE for all qualities)

Double-click "START - Video Quality Studio.bat" to open.
"""

import json
import os
import queue
import re
import shutil
import subprocess
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, scrolledtext, ttk

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ENCODED_DIR = os.path.join(BASE_DIR, "encoded")
os.makedirs(ENCODED_DIR, exist_ok=True)

# Dark theme palette matching user's reference studio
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
BTN_STOP  = "#b71c1c"

FONT_TITLE = ("Segoe UI", 18, "bold")
FONT_BODY  = ("Segoe UI", 10)
FONT_MONO  = ("Consolas", 9)
FONT_BTN   = ("Segoe UI", 10, "bold")
FONT_SMALL = ("Segoe UI", 8)

QUALITY_PROFILES = [
    {"height": 2160, "label": "4K (2160p)",    "crf": "21", "qsv_q": "22", "abitrate": "192k"},
    {"height": 1440, "label": "2K (1440p)",    "crf": "22", "qsv_q": "23", "abitrate": "160k"},
    {"height": 1080, "label": "1080p Full HD", "crf": "22", "qsv_q": "23", "abitrate": "128k"},
    {"height": 720,  "label": "720p HD",       "crf": "23", "qsv_q": "24", "abitrate": "128k"},
    {"height": 480,  "label": "480p SD",       "crf": "24", "qsv_q": "25", "abitrate": "96k"},
    {"height": 360,  "label": "360p Low",      "crf": "25", "qsv_q": "26", "abitrate": "96k"},
]


def find_binary(name):
    """Locate ffmpeg.exe or ffprobe.exe in PATH or WinGet Packages."""
    found = shutil.which(name)
    if found:
        return found

    winget_dir = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Packages")
    if os.path.isdir(winget_dir):
        target = f"{name}.exe".lower()
        for root, _, files in os.walk(winget_dir):
            for f in files:
                if f.lower() == target:
                    return os.path.join(root, f)
    return None


FFMPEG_BIN = find_binary("ffmpeg")
FFPROBE_BIN = find_binary("ffprobe")


def _hidden_startupinfo():
    if os.name == "nt":
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        return si
    return None


def detect_hw_encoder():
    """Return fastest available H.264 encoder: nvenc, qsv, amf, or libx264."""
    if not FFMPEG_BIN:
        return "libx264"
    si = _hidden_startupinfo()
    for enc in ("h264_nvenc", "h264_qsv", "h264_amf"):
        try:
            r = subprocess.run(
                [FFMPEG_BIN, "-hide_banner", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1", "-c:v", enc, "-f", "null", "-"],
                capture_output=True, timeout=6, startupinfo=si
            )
            if r.returncode == 0:
                return enc
        except Exception:
            pass
    return "libx264"


def sanitize_folder_name(name):
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", name).strip("_")
    return cleaned or "video"


def probe_video(filepath):
    """Return (width, height, duration_sec, vcodec) using ffprobe."""
    if not FFPROBE_BIN:
        raise RuntimeError("ffprobe.exe not found on this PC.")

    cmd = [
        FFPROBE_BIN,
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height,codec_name",
        "-show_entries", "format=duration",
        "-of", "json",
        filepath,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, startupinfo=_hidden_startupinfo())
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or "Failed to probe video file.")

    data = json.loads(res.stdout)
    stream = (data.get("streams") or [{}])[0]
    width = int(stream.get("width") or 1920)
    height = int(stream.get("height") or 1080)
    vcodec = str(stream.get("codec_name") or "").lower()
    try:
        duration = float((data.get("format") or {}).get("duration") or 0)
    except (ValueError, TypeError):
        duration = 0.0
    return width, height, duration, vcodec


class VideoStudioApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Latent+ Video Quality Studio (4K / 2K / HD)")
        self.geometry("760x640")
        self.minsize(680, 560)
        self.configure(bg=BG)

        self.selected_file = None
        self.source_width = 0
        self.source_height = 0
        self.source_duration = 0.0
        self.source_codec = ""
        self.hw_encoder = "libx264"
        self.last_output_dir = ENCODED_DIR
        self.is_running = False
        self.stop_requested = False
        self.active_proc = None
        self.msg_queue = queue.Queue()
        self.quality_vars = {}

        self._build_ui()
        self._poll_queue()
        threading.Thread(target=self._init_tools, daemon=True).start()

    def _init_tools(self):
        if not FFMPEG_BIN or not FFPROBE_BIN:
            self._log("[ERROR] ffmpeg / ffprobe not found. Please install FFmpeg.", RED)
            return
        self.hw_encoder = detect_hw_encoder()
        enc_names = {
            "h264_nvenc": "NVIDIA NVENC GPU (Ultra Fast)",
            "h264_qsv":   "Intel QuickSync GPU (Fast)",
            "h264_amf":   "AMD AMF GPU (Fast)",
            "libx264":    "CPU libx264 (veryfast)",
        }
        self._log(f"[READY] Encoder: {enc_names.get(self.hw_encoder, self.hw_encoder)}", GREEN)

    def _build_ui(self):
        hdr = tk.Frame(self, bg=BG2, pady=12, padx=18)
        hdr.pack(fill="x")
        tk.Label(hdr, text="Latent+ Video Quality Studio", font=FONT_TITLE, bg=BG2, fg=FG).pack(anchor="w")
        tk.Label(
            hdr,
            text="Select any 4K, 2K, 1080p, or lower video — GPU-accelerated single-pass splitting into a separate folder",
            font=FONT_SMALL, bg=BG2, fg=FG_DIM
        ).pack(anchor="w")

        body = tk.Frame(self, bg=BG, padx=18, pady=14)
        body.pack(fill="both", expand=True)

        # File selection card
        file_box = tk.Frame(body, bg=BG2, padx=14, pady=12, highlightthickness=1, highlightbackground=ACCENT)
        file_box.pack(fill="x", pady=(0, 12))

        top_row = tk.Frame(file_box, bg=BG2)
        top_row.pack(fill="x")

        self.file_label = tk.Label(
            top_row, text="No video selected...", font=FONT_BODY, bg=BG2, fg=FG, anchor="w"
        )
        self.file_label.pack(side="left", fill="x", expand=True)

        self.btn_browse = tk.Button(
            top_row, text="Select Video File", font=FONT_BTN,
            bg=ACCENT, fg=FG, activebackground=HIGHLIGHT, activeforeground=FG,
            relief="flat", padx=14, pady=6, cursor="hand2", command=self._browse_file
        )
        self.btn_browse.pack(side="right")

        self.info_label = tk.Label(
            file_box, text="Supports .mp4, .mkv, .mov, .webm, .avi (up to 4K 2160p)",
            font=FONT_SMALL, bg=BG2, fg=FG_DIM, anchor="w"
        )
        self.info_label.pack(fill="x", pady=(6, 0))

        # Quality checkboxes
        q_box = tk.Frame(body, bg=BG2, padx=14, pady=12, highlightthickness=1, highlightbackground=ACCENT)
        q_box.pack(fill="x", pady=(0, 12))

        tk.Label(
            q_box, text="Select Qualities to Generate:", font=("Segoe UI", 10, "bold"),
            bg=BG2, fg=FG
        ).pack(anchor="w", pady=(0, 8))

        q_grid = tk.Frame(q_box, bg=BG2)
        q_grid.pack(fill="x")

        for idx, prof in enumerate(QUALITY_PROFILES):
            var = tk.BooleanVar(value=(prof["height"] <= 1080))
            self.quality_vars[prof["height"]] = var
            cb = tk.Checkbutton(
                q_grid, text=prof["label"], variable=var,
                font=FONT_BODY, bg=BG2, fg=FG, selectcolor=ACCENT,
                activebackground=BG2, activeforeground=FG, cursor="hand2"
            )
            cb.grid(row=idx // 3, column=idx % 3, sticky="w", padx=10, pady=4)

        # Action buttons
        btn_row = tk.Frame(body, bg=BG)
        btn_row.pack(fill="x", pady=(0, 12))

        self.btn_start = tk.Button(
            btn_row, text="▶  Start Encoding", font=FONT_BTN,
            bg=BTN_GO, fg=FG, relief="flat", padx=20, pady=8,
            cursor="hand2", command=self._start_encoding
        )
        self.btn_start.pack(side="left", padx=(0, 10))

        self.btn_stop = tk.Button(
            btn_row, text="■  Stop", font=FONT_BTN,
            bg=BTN_STOP, fg=FG, relief="flat", padx=16, pady=8,
            cursor="hand2", state="disabled", command=self._stop_encoding
        )
        self.btn_stop.pack(side="left", padx=(0, 10))

        self.btn_open = tk.Button(
            btn_row, text="📂  Open Output Folder", font=FONT_BTN,
            bg=ACCENT, fg=FG, relief="flat", padx=16, pady=8,
            cursor="hand2", command=self._open_output_folder
        )
        self.btn_open.pack(side="right")

        # Progress bar
        prog_frame = tk.Frame(body, bg=BG)
        prog_frame.pack(fill="x", pady=(0, 10))

        self.status_label = tk.Label(
            prog_frame, text="Idle — Ready", font=FONT_SMALL, bg=BG, fg=YELLOW, anchor="w"
        )
        self.status_label.pack(fill="x", pady=(0, 4))

        style = ttk.Style()
        style.theme_use("clam")
        style.configure(
            "Studio.Horizontal.TProgressbar",
            troughcolor=BG2, background=GREEN, bordercolor=BG2, lightcolor=GREEN, darkcolor=GREEN
        )
        self.progress = ttk.Progressbar(
            prog_frame, style="Studio.Horizontal.TProgressbar", mode="determinate", maximum=100
        )
        self.progress.pack(fill="x")

        # Live Log
        self.log_box = scrolledtext.ScrolledText(
            body, height=12, bg="#0e111a", fg=FG, font=FONT_MONO,
            relief="flat", borderwidth=0, state="disabled"
        )
        self.log_box.pack(fill="both", expand=True)

    def _log(self, msg, color=FG):
        self.msg_queue.put(("log", msg, color))

    def _poll_queue(self):
        try:
            while True:
                item = self.msg_queue.get_nowait()
                kind = item[0]
                if kind == "log":
                    _, msg, color = item
                    self.log_box.configure(state="normal")
                    tag = f"tag_{color}"
                    self.log_box.tag_configure(tag, foreground=color)
                    self.log_box.insert("end", msg + "\n", tag)
                    self.log_box.see("end")
                    self.log_box.configure(state="disabled")
                elif kind == "status":
                    self.status_label.configure(text=item[1])
                elif kind == "progress":
                    self.progress["value"] = item[1]
                elif kind == "done":
                    self.is_running = False
                    self.btn_start.configure(state="normal")
                    self.btn_browse.configure(state="normal")
                    self.btn_stop.configure(state="disabled")
                    if item[1]:
                        messagebox.showinfo("Done", f"All qualities saved to:\n{self.last_output_dir}")
        except queue.Empty:
            pass
        self.after(150, self._poll_queue)

    def _browse_file(self):
        filepath = filedialog.askopenfilename(
            title="Select a Video File (4K, 2K, 1080p, etc.)",
            filetypes=[
                ("Video Files", "*.mp4 *.mkv *.mov *.webm *.avi *.flv *.ts *.m4v"),
                ("All Files", "*.*"),
            ],
        )
        if not filepath:
            return

        self.selected_file = filepath
        fname = os.path.basename(filepath)
        self.file_label.configure(text=fname)
        self.info_label.configure(text="Analyzing video resolution...", fg=YELLOW)
        self.update_idletasks()

        try:
            w, h, dur, vcodec = probe_video(filepath)
            self.source_width = w
            self.source_height = h
            self.source_duration = dur
            self.source_codec = vcodec

            mins = int(dur // 60)
            secs = int(dur % 60)
            src_tag = "4K UHD" if h >= 2160 else ("2K QHD" if h >= 1440 else f"{h}p")
            self.info_label.configure(
                text=f"Detected: {w}x{h} ({src_tag}, {vcodec})  •  Duration: {mins}m {secs}s",
                fg=GREEN
            )

            any_selected = False
            for prof in QUALITY_PROFILES:
                should_check = prof["height"] <= h
                self.quality_vars[prof["height"]].set(should_check)
                if should_check:
                    any_selected = True
            if not any_selected:
                self.quality_vars[360].set(True)

            self._log(f"[LOADED] {fname} ({w}x{h}, {vcodec}, {mins}m {secs}s)", BLUE)
        except Exception as exc:
            self.info_label.configure(text=f"Error reading video: {exc}", fg=RED)
            self._log(f"[ERROR] {exc}", RED)

    def _start_encoding(self):
        if self.is_running:
            return
        if not self.selected_file or not os.path.isfile(self.selected_file):
            messagebox.showwarning("No Video", "Please select a video file first.")
            return
        if not FFMPEG_BIN:
            messagebox.showerror("FFmpeg Missing", "ffmpeg.exe was not found on this PC.")
            return

        selected = [p for p in QUALITY_PROFILES if self.quality_vars[p["height"]].get()]
        if not selected:
            messagebox.showwarning("No Quality Selected", "Please check at least one quality.")
            return

        self.is_running = True
        self.stop_requested = False
        self.btn_start.configure(state="disabled")
        self.btn_browse.configure(state="disabled")
        self.btn_stop.configure(state="normal")
        self.progress["value"] = 0

        threading.Thread(target=self._encode_worker, args=(self.selected_file, selected), daemon=True).start()

    def _stop_encoding(self):
        self.stop_requested = True
        if self.active_proc and self.active_proc.poll() is None:
            try:
                self.active_proc.terminate()
            except Exception:
                pass
        self._log("[STOPPED] Encoding cancelled by user.", YELLOW)

    def _build_encoder_args(self, prof, encoder):
        if encoder == "h264_qsv":
            return ["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", prof["qsv_q"], "-pix_fmt", "nv12"]
        if encoder == "h264_nvenc":
            return ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", prof["crf"], "-pix_fmt", "yuv420p"]
        if encoder == "h264_amf":
            return ["-c:v", "h264_amf", "-quality", "speed", "-qp_i", prof["crf"], "-qp_p", prof["crf"]]
        return ["-c:v", "libx264", "-preset", "veryfast", "-crf", prof["crf"], "-pix_fmt", "yuv420p"]

    def _run_multi_pass(self, filepath, encode_profiles, out_dir, encoder):
        """Encode all selected resolutions in ONE single FFmpeg pass."""
        n = len(encode_profiles)
        if n == 1:
            fc = f"[0:v]scale=-2:{encode_profiles[0]['height']}[v0]"
        else:
            splits = "".join(f"[s{i}]" for i in range(n))
            scales = ";".join(f"[s{i}]scale=-2:{p['height']}[v{i}]" for i, p in enumerate(encode_profiles))
            fc = f"[0:v]split={n}{splits};{scales}"

        cmd = [FFMPEG_BIN, "-y"]
        if encoder in ("h264_qsv", "h264_nvenc", "h264_amf"):
            cmd.extend(["-hwaccel", "auto"])
        cmd.extend(["-i", filepath, "-filter_complex", fc])

        for i, prof in enumerate(encode_profiles):
            out_file = os.path.join(out_dir, f"{prof['height']}p.mp4")
            cmd.extend(["-map", f"[v{i}]", "-map", "0:a?"])
            cmd.extend(self._build_encoder_args(prof, encoder))
            cmd.extend(["-movflags", "+faststart", "-c:a", "aac", "-b:a", prof["abitrate"], out_file])

        cmd.extend(["-progress", "pipe:1", "-nostats"])

        self.active_proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", startupinfo=_hidden_startupinfo()
        )

        labels = ", ".join(f"{p['height']}p" for p in encode_profiles)
        for line in self.active_proc.stdout:
            if self.stop_requested:
                break
            if line.startswith("out_time_us=") and self.source_duration > 0:
                try:
                    us = int(line.split("=", 1)[1].strip())
                    pct = min(99, max(0, int((us / 1_000_000.0 / self.source_duration) * 100)))
                    self.msg_queue.put(("progress", pct))
                    self.msg_queue.put(("status", f"Encoding [{labels}] together ({encoder}) — {pct}%"))
                except ValueError:
                    pass

        rc = self.active_proc.wait()
        self.active_proc = None
        return rc

    def _encode_worker(self, filepath, profiles):
        base_name = sanitize_folder_name(os.path.splitext(os.path.basename(filepath))[0])
        out_dir = os.path.join(ENCODED_DIR, base_name)
        counter = 1
        while os.path.exists(out_dir):
            out_dir = os.path.join(ENCODED_DIR, f"{base_name}_{counter}")
            counter += 1
        os.makedirs(out_dir, exist_ok=True)
        self.last_output_dir = out_dir

        self._log(f"\n[OUTPUT FOLDER] {out_dir}", BLUE)

        # 1. Extract thumbnail
        thumb_path = os.path.join(out_dir, "thumbnail.jpg")
        seek_sec = str(min(3, int(self.source_duration * 0.1))) if self.source_duration > 5 else "0"
        subprocess.run(
            [FFMPEG_BIN, "-y", "-ss", seek_sec, "-i", filepath, "-vframes", "1", "-vf", "scale=640:-2", "-q:v", "2", thumb_path],
            capture_output=True, startupinfo=_hidden_startupinfo()
        )
        if os.path.isfile(thumb_path):
            self._log("[THUMB] Saved thumbnail.jpg", GREEN)

        # 2. Separate matching source quality (instant stream copy!) vs lower qualities
        copy_profiles = []
        encode_profiles = []
        can_stream_copy = filepath.lower().endswith(".mp4") and self.source_codec in (
            "h264", "avc", "avc1", "av1", "av01", "vp9", "hevc", "h265"
        )

        for p in profiles:
            if can_stream_copy and p["height"] == self.source_height:
                copy_profiles.append(p)
            else:
                encode_profiles.append(p)

        all_ok = True

        for p in copy_profiles:
            if self.stop_requested:
                all_ok = False
                break
            out_file = os.path.join(out_dir, f"{p['height']}p.mp4")
            self.msg_queue.put(("status", f"Fast-copying {p['label']} (no re-encode needed)..."))
            self._log(f"[FAST COPY] {p['height']}p.mp4 matches source — copying in seconds...", YELLOW)
            res = subprocess.run(
                [FFMPEG_BIN, "-y", "-i", filepath, "-c", "copy", "-movflags", "+faststart", out_file],
                capture_output=True, startupinfo=_hidden_startupinfo()
            )
            if res.returncode == 0 and os.path.isfile(out_file):
                size_mb = os.path.getsize(out_file) / (1024 * 1024)
                self._log(f"[DONE] {p['height']}p.mp4 ({size_mb:.1f} MB) — Instant copy!", GREEN)
            else:
                encode_profiles.insert(0, p)

        # 3. Single-pass multi-output encode for all remaining qualities
        if encode_profiles and not self.stop_requested:
            labels = ", ".join(f"{p['height']}p" for p in encode_profiles)
            self._log(f"[ENCODING] Single-pass {labels} using {self.hw_encoder} ...", YELLOW)
            rc = self._run_multi_pass(filepath, encode_profiles, out_dir, self.hw_encoder)

            # Fallback to CPU libx264 veryfast if hardware encoder fails on unusual input
            if rc != 0 and not self.stop_requested and self.hw_encoder != "libx264":
                self._log(f"[FALLBACK] {self.hw_encoder} failed, retrying with CPU libx264 (veryfast)...", YELLOW)
                rc = self._run_multi_pass(filepath, encode_profiles, out_dir, "libx264")

            if rc == 0:
                for p in encode_profiles:
                    out_file = os.path.join(out_dir, f"{p['height']}p.mp4")
                    if os.path.isfile(out_file):
                        size_mb = os.path.getsize(out_file) / (1024 * 1024)
                        self._log(f"[DONE] {p['height']}p.mp4 ({size_mb:.1f} MB)", GREEN)
            elif not self.stop_requested:
                all_ok = False
                self._log(f"[FAILED] FFmpeg exited with code {rc}", RED)

        if not self.stop_requested:
            self.msg_queue.put(("progress", 100))
            self.msg_queue.put(("status", "Completed! Ready for next video."))
            self._log("[FINISHED] All selected qualities are ready!", GREEN)
            self.msg_queue.put(("done", all_ok))
        else:
            self.msg_queue.put(("status", "Cancelled."))
            self.msg_queue.put(("done", False))

    def _open_output_folder(self):
        target = self.last_output_dir if os.path.isdir(self.last_output_dir) else ENCODED_DIR
        os.startfile(target)


if __name__ == "__main__":
    app = VideoStudioApp()
    app.mainloop()
