# Recording High-Impact Demo GIFs for README.md

Short, looping screen recordings convert far better on GitHub, Product Hunt, Reddit, and Hacker News than static screenshots. Follow this quick 5-minute guide to record and add 4 crisp demo GIFs.

## 1. Record 4 Short Clips (`8–12 seconds` each at `1280 × 720` or `1440 × 900`)

Use built-in screen recording (**macOS**: `Cmd + Shift + 5`, **Windows**: `Win + Shift + S` / Snipping Tool Video, or free tools like **Kap** / **ScreenToGif** / **OBS**):

| Output GIF | What to Record (8–12s) |
| :--- | :--- |
| `docs/demos/zero-upload-airplane-mode.gif` | Open DevTools (`F12` → Network) or switch on Airplane Mode, drop a sample PDF into **Compress PDF**, hit an exact KB target, and highlight `0 B uploaded` + the Privacy Proof modal. |
| `docs/demos/true-pii-redact.gif` | Open `#redact-pdf`, click **Try with Sample**, run **Scan Text Layer for PII**, apply black redaction masks, and export the permanently flattened PDF. |
| `docs/demos/student-dark-slides.gif` | On the Homepage, click **For College Students → Invert dark lecture slides into printable 2-Up handouts**, load samples, and run the 1-click Batch Pipeline. |
| `docs/demos/command-palette-zip.gif` | Press `⌘K` / `Ctrl+K`, jump across two tools, click **Add to ZIP Batch** on each result, and export one clean `.zip` archive from the tray. |

## 2. Convert Screen Recordings (`.mp4` / `.mov`) to Crisp, Small GIFs

Run our included two-pass `ffmpeg` palette script so colors stay razor-sharp and file sizes stay under **4–6 MB** for instant GitHub auto-play:

```bash
chmod +x scripts/to-gif.sh
./scripts/to-gif.sh ~/Desktop/redact-recording.mp4 docs/demos/true-pii-redact.gif
```

> **GitHub Pro Tip**: You can also drag-and-drop raw `.mp4` clips directly into any GitHub Issue description to get a free hosted `https://github.com/user-attachments/assets/...` video URL—paste that URL directly into `README.md` for crisp 60fps auto-playing video with 5× smaller file sizes than GIF!

## 3. Enable the Gallery in `README.md`

Once your GIFs are saved in `docs/demos/`, open `README.md` and remove the `<!--` and `-->` comment markers around the **Watch PDFno in Action** table.
