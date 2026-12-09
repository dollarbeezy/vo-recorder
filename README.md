# VO Recorder

A simple local web app for recording game voice-over lines against a cue sheet, then exporting them as a labeled ZIP of correctly named WAV files.

## Running it

Microphone access requires a "secure context," so you can't just double-click `index.html` — Chrome blocks mic access on `file://` pages. Run the included local server instead:

1. Double-click [start.bat](start.bat) (uses Python or Node if you have either installed).
2. Open **http://localhost:8000** in Chrome or Edge.
3. When you're done, close the browser tab and press Ctrl+C in the console window to stop the server.

## Workflow

1. **Prepare a cue sheet** — a CSV or Excel file with these columns (header names are flexible, case-insensitive):
   - `Filename` — the exact output filename for that line, e.g. `npc_shopkeeper_hello.wav` (`.wav` is added automatically if missing)
   - `Text` — the line to read / sound to perform
   - `Character` (optional) — who's speaking
   - `Notes` (optional) — direction, tone, etc.
   - `Min Time (s)` / `Max Time (s)` (optional) — a target duration range for the take, in seconds. Either can be left blank. If a recorded take falls outside the range, the app flags it with a warning (amber dot) but still lets you keep and export it.

   Click **Download Template** in the app for a starter CSV, or use [template/sample_cue_sheet.csv](template/sample_cue_sheet.csv).

2. **Load it** — click "Load Cue Sheet" and pick your file. Every row becomes a line in the list on the left.

3. **Record** — click a line, then **Record**. Click **Stop** when done, **Play** to review, **Re-record** if you need another take. Use **Next/Previous** to move through the list. A green dot marks lines that have been recorded; an amber dot means it's recorded but outside that line's Min/Max Time range.

4. **Set a label** — type a project/batch name in the label field (e.g. `Level1_VO`). This becomes the ZIP filename and the folder name inside it.

5. **Export** — click **Create ZIP File**. You'll get `<label>.zip` containing a `<label>/` folder with every recorded line, named exactly as specified in the cue sheet, as uncompressed 16-bit WAV files.

## Resuming a session

Every time you load a sheet or finish a take, your progress (cue list + recorded audio) is saved to your browser's local storage (IndexedDB) automatically. If you close the tab or reload, the next time you open the app it shows a banner offering to **Resume** (restores everything) or **Discard** (starts clean). Use **Clear Saved Session** in the header if you want to wipe it manually. This only persists on the same browser/device — it doesn't sync anywhere.

## Auto-pushing exports to GitHub

Click **⚙ GitHub Settings** to connect a GitHub repo. Once set, every time you click **Create ZIP File**, the zip is both downloaded locally *and* pushed automatically to `exports/<label>-<timestamp>.zip` in that repo — no extra step.

Setup:
1. Create a **private** GitHub repo to hold your recordings (separate from wherever this app itself is hosted).
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) scoped to **only that repo**, with **Contents: Read and write** permission and nothing else.
3. In the app, open GitHub Settings and enter your username, the repo name, and the token. Click Save.

The token is stored only in your browser's `localStorage` — it's never written to any file in this project or committed anywhere. Because of that, it also doesn't carry over to a different browser/device; you'd re-enter it there.

## Notes / limitations (v1)

- Only one take is kept per line; re-recording overwrites the previous take.
- Output is always mono/stereo 16-bit PCM WAV at your microphone's native sample rate.
- Besides the optional GitHub push you configure, everything runs locally in your browser — no files are uploaded anywhere else.
