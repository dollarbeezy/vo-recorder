# VO Recorder

A simple web app for recording game voice-over lines against a cue sheet, then exporting them as a labeled ZIP of correctly named WAV files. It's hosted at **https://dollarbeezy.github.io/vo-recorder/** — no install needed for anyone using it.

There are two ways to use it:
- **As the project owner** — import a cue sheet, configure GitHub, and generate a one-off **Actor Link** for a specific actor and batch of lines (see below). This is the normal day-to-day flow.
- **Locally** — run it on your own machine via `start.bat` if you want to test changes before sending a link out.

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

## Sending work to a voice actor (Actor Link)

This is the simplest path when one actor needs to record one group of lines, with no setup on their end and no account/token for them to manage.

**One-time setup (you, the owner):**
1. Open the app, click **⚙ GitHub Settings**, and connect your private recordings repo (see below if you haven't done this yet).
2. Load the cue sheet for this batch (**Load Cue Sheet**) and type a label (e.g. the actor's name or the batch name) in the label field.
3. Click **Copy Actor Link**. This copies a single URL to your clipboard that has the cue list and your GitHub connection baked into it.
4. Send that link to the actor (email, DM, whatever). **Treat it like a password** — anyone with the link can push files to that one repo.

**What the actor sees:** just the recording screen, pre-loaded with their lines — no file to import, no settings, no GitHub anything. They:
1. Open the link.
2. Click a line, **Record**, **Stop**, **Play** to check it, **Re-record** if needed, **Next** to move on.
3. Each finished take silently syncs to your GitHub repo in the background (a small ☁ shows next to the line once it's synced; ⚠ with a **Retry Sync** button if it fails, e.g. no internet at that moment).
4. When they're done with every line, they click **Submit My Lines** — this is their "I'm finished" signal to you.

**When you need a new actor or a new batch:** load the new cue sheet, update the label, and click **Copy Actor Link** again to generate a fresh link. The old link still works until you change the token, so rotate the GitHub token (generate a new one, update GitHub Settings) if you want to be sure a previous actor's link stops working.

### Seeing progress

Because each line syncs to GitHub as soon as it's recorded — not just at the end — you can open your private repo in a browser at any time and see exactly what's been done so far:
- `exports/<label>/<filename>.wav` — one file per line, appearing as the actor records them. Re-takes overwrite the same file (check the commit history on that file if you want to see take history).
- `exports/<label>/_SUBMITTED.txt` — appears once the actor clicks **Submit My Lines**, with a timestamp and how many of the lines were recorded at that point.

No need to wait for the final ZIP or ask the actor for a status update.

## Resuming a session

Every time you load a sheet or finish a take, progress (cue list + recorded audio) is saved to the browser's local storage (IndexedDB) automatically — this includes an actor's in-progress session. If the tab is closed or reloaded, the next time it's opened the app shows a banner offering to **Resume** (restores everything) or **Discard** (starts clean, re-loading fresh from the Actor Link if one was used). This only persists on that one browser/device — it doesn't sync anywhere by itself.

## Setting up GitHub (one-time, for the owner)

1. Create a **private** GitHub repo to hold recordings (separate from wherever this app itself is hosted).
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) scoped to **only that repo**, with **Contents: Read and write** permission and nothing else.
3. In the app, open **⚙ GitHub Settings** and enter your username, the repo name, and the token. Click Save.

The token is stored only in your browser's `localStorage` — never written to any file in this project or committed anywhere. When you click **Copy Actor Link**, that same token gets embedded in the generated link so the actor's browser can push without ever seeing a settings panel — which is why the link itself needs to be treated as sensitive.

## Notes / limitations

- Only one take is kept per line; re-recording overwrites the previous take (both locally and in GitHub).
- Output is always mono/stereo 16-bit PCM WAV at the microphone's native sample rate.
- Everything runs in the browser — no server, no install. The only network calls are to GitHub's API, and only if GitHub is configured.
- An Actor Link bakes the cue list and token into the URL itself (after the `#`, so it's never sent to any server) — very long cue sheets (many hundreds of lines) could make for an unwieldy link in some chat apps, though this hasn't been an issue at normal batch sizes.
