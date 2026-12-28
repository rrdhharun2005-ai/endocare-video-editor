# Endocare Video Editor

A desktop video editor for endoscopy procedures, opened from the **Video
Editor** button in the Endocare reporting app. Its purpose is to let the
report be written while the procedure is happening.

Built on a fork of [LosslessCut](https://github.com/mifi/lossless-cut)
(Electron + React + ffmpeg), with an Endocare layer added on top.

---

## Licensing — read before shipping

LosslessCut is **GPL-2.0-only**, so this fork is a derivative work. Private,
organisation-internal use is not distribution, so nothing is required today.

**If this code is ever shipped outside the organisation** — to another
hospital, a vendor, or a customer — the whole application's source must be
published under GPL-2.0. Tell whoever maintains the parent app before they
merge this in.

---

## How the pieces fit

```
Endocare reporting app (browser, opened through HIS)
  │  report toolbar: Save draft │ … │ Video Editor
  │
  │  endocare-editor://procedure?orderId=…&patientId=…
  ▼
Endocare Video Editor (this app, Electron)
  │  HTTP
  ▼
Backend (FastAPI)  ──►  Postgres
  │
  └──►  media root/<patient>/<procedure>/{ugi,colonoscopy,biopsy,channel-4}/
```

The parent app is a **web** app and cannot start an executable, so the handoff
is a registered URL protocol. The editor is linked to the parent app's report
by `his_order_id`; neither side holds a foreign key into the other's tables,
which is deliberate while the parent app is still being built.

### Repository layout

| Path | What |
|---|---|
| `src/common/endocare/` | Types and the channel definitions, shared by main and renderer |
| `src/main/endocare/` | Protocol registration and launch-URL parsing |
| `src/renderer/src/endocare/` | API client, session rules, the procedure bar |
| `backend/` | FastAPI service: procedures, recordings, captures, cuts |

Everything else is upstream LosslessCut. New code lives in `endocare/`
directories so merges from upstream stay clean. The only upstream files
touched are `src/main/index.ts` (42 lines) and `src/renderer/src/App.tsx`
(8 lines).

---

## Running it

### Backend

```bash
cd backend
py -3.11 -m venv .venv
./.venv/Scripts/python.exe -m pip install -e ".[dev]"
cp .env.example .env          # then edit ENDOCARE_MEDIA_ROOT
./.venv/Scripts/python.exe -m uvicorn app.main:app --port 4100
```

Defaults to a local SQLite file so it starts without a database server. Point
`ENDOCARE_DATABASE_URL` at Postgres for real use.

### Editor

Day to day, in PowerShell:

```powershell
cd d:\Claude\Endocare
npx electron-vite dev
```

The window opens in about 20 seconds. Keep the terminal open; closing it closes
the app, and Ctrl+C stops it. Edits to the source reload the window live.

#### First time on a machine

`yarn install` alone is not enough. Two things it does not reliably do, and
both fail in ways that are easy to misread:

```powershell
yarn install

# 1. The Electron binary. Without it the app cannot start at all:
#    "Error: Electron uninstall"
node node_modules/electron/install.js

# 2. FFmpeg. Without it the window opens but nothing works -- no playback
#    conversion, no black detection, no export.
node script/downloadFfmpeg.ts win32-x64
```

The FFmpeg script shells out to `7z`. If 7-Zip is not installed it downloads
the archive and then fails at extraction, leaving a zip in `ffmpeg/win32-x64/`.
Extract it with PowerShell instead:

```powershell
cd ffmpeg\win32-x64
Expand-Archive -Path ffmpeg-*.zip -DestinationPath . -Force
New-Item -ItemType Directory -Force -Path lib
Get-ChildItem ffmpeg-*\bin |
  Where-Object { $_.Name -match '^(ffmpeg\.exe|ffprobe\.exe|.*\.dll)$' } |
  ForEach-Object { Move-Item $_.FullName lib\ -Force }
Remove-Item -Recurse -Force ffmpeg-*
```

Verify with `.\ffmpeg\win32-x64\lib\ffmpeg.exe -version`.

Note `yarn` may not be on PATH even where it is installed; `npx` is used above
for that reason.

### A clickable app, for testing

Builds an unpacked app and leaves it in `dist/win-unpacked/`. There is no
installer and nothing to uninstall.

```powershell
npx electron-vite build
npx electron-builder --win --dir --x64
```

Or `npm run pack-local`, which does both.

**Updating it: just run that again.** It overwrites `dist/win-unpacked/` in
place, so a desktop shortcut to
`dist\win-unpacked\ENDOCARE Video Editor.exe` keeps working and always
points at the newest build. Close the app first, or Windows will refuse to
overwrite the running exe.

It takes about a minute and the folder is ~1 GB, which is normal: it contains
its own copy of Chromium and FFmpeg. `dist/` is gitignored.

Not signed, so Windows SmartScreen may warn on first run. Fine for testing
inside the organisation; a real handover needs a signed installer.

### Checks

```bash
npx tsc --build
npx oxlint --type-aware --deny-warnings --ignore-pattern 'website/**'
npx vitest run
cd backend && ./.venv/Scripts/python.exe -m pytest tests -q
```

---

## For the parent app team

One button in `src/App.jsx`, in the `.toolbar-right` div next to *Save draft*:

```jsx
<button
  className="secondary-btn"
  onClick={() => {
    const p = new URLSearchParams({
      orderId: report.orderId,
      patientId: report.patientId,
      patientName: report.patientName || '',
      procedureType: report.procedure || '',
    });
    window.location.href = `endocare-editor://procedure?${p}`;
  }}
>
  <Video size={15} />
  Video Editor
</button>
```

`buildLaunchUrl()` in `src/main/endocare/launchUrl.ts` builds the same string
and a test round-trips it, so an encoding disagreement fails a test here
rather than a button in a procedure room.

### One thing to change in the parent app

Report images are stored as base64 `data:` URIs inside the `report_content`
JSONB column, capped at 6 (`src/App.jsx`, the `addImages` function). Six
full-resolution endoscopy stills is roughly 10–15 MB **in one database row**,
and autosave rewrites that row on every edit during a procedure. Captures
should be files on disk with the database holding paths, which is what this
service does. Cheap to change now; expensive once there is data.

---

## Storage layout

```
<media root>/
  mrn-000123__doe-john/                    MRN keys identity; the name is a hint
    2026-12-28T103000Z__a1b2c3d4/          UTC, timestamp first so ls is chronological
      ugi/  colonoscopy/  biopsy/  channel-4/
```

- All four channel directories are created at procedure start, used or not, so
  an unused channel and a missing one are the same thing to the report builder.
- Keyed on MRN, so correcting a patient's name does not orphan recorded media.
- Creation is idempotent and safe to run from two rooms at once.
- Every path decision is in `backend/app/storage.py`.

---

## API

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/health` | Also reports whether the media root is writable |
| `POST` | `/api/procedures` | Start or re-open. Idempotent on `his_order_id`; `created` says which |
| `GET` | `/api/procedures/by-order?his_order_id=` | Query param, not a path segment: real ids look like `ORD/2026/001` |
| `POST` | `/api/procedures/{id}/recordings` | Idempotent on (channel, file name) |
| `GET` | `/api/procedures/{id}/recordings` | |
| `POST` | `/api/procedures/{id}/captures` | Not capped at 6 |
| `GET` | `/api/procedures/{id}/captures` | |
| `PATCH` | `/api/captures/{id}` | Only fields present in the body change |
| `PUT` | `/api/recordings/{id}/cuts` | Replaces one `kind` only (`black` or `manual`) |
| `GET` | `/api/recordings/{id}/cuts` | |

Re-running black detection replaces its own findings and never discards manual
cuts. The reverse holds too.

---

## State of the work

**Done and verified:** channel definitions, storage layout, the full launch
path from protocol URL to channel directories on disk, and the procedure,
recording, capture and cut endpoints. 208 frontend tests, 86 backend tests.
`electron-vite build` succeeds.

**Not verified:**

- **No Postgres has ever been used.** Everything ran on SQLite. The `psycopg`
  driver, `TIMESTAMPTZ` and the `CHECK` constraints are untested against a
  real server.
- **The protocol handoff has not been exercised from a browser.** It needs a
  packaged build to register the protocol with Windows.
- `useProcedureLaunch.ts` and `ProcedureBar.tsx` have no tests. This project
  has no DOM test tooling and adding one means a new dependency in upstream's
  manifest, so the logic worth testing was kept out of them.

**Not built yet:**

- Live capture from the endoscopy tower. The design intent is ffmpeg
  `-f segment` writing into the channel directory, rotated when a procedure
  starts, but nothing is written.
- Wiring upstream's existing black detection and frame capture to the channel
  directories. Upstream already has `blackDetect()` in `src/main/ffmpeg.ts`
  and `useFrameCapture.ts`; they currently write next to the input file.
- Alembic migrations. The schema is created with `create_all` on startup.

**Open question:** what the fourth channel is for. Its directory name
`channel-4` is already baked into paths, so renaming it after recordings exist
is a storage migration, not a code change.
