# Security notes

What this app talks to, what was taken out of it, and what is still open.
Written on 30 December 2026, after a line-by-line pass over everything the
fork inherited from LosslessCut.

## What the app contacts

**Nothing on the internet.** Verified two ways on the packaged build: no
external hostname survives in the shipped JavaScript, and a running instance
holds no outbound TCP connection.

The only network traffic it can produce is to `127.0.0.1:4100`, its own
backend, on the same machine.

ffmpeg and ffprobe are run as local programs, against local files.

## Taken out

Each of these came from upstream LosslessCut. None was a defect in
LosslessCut for its own purpose; all of them are wrong for a machine that
holds patient recordings.

| What | Why it went |
|---|---|
| Start-screen banner | Fetched a config from an outside server on every launch and showed whatever URL it returned, in an iframe, clickable. A third party decided what a clinician saw, and could change it without a new build. |
| Analytics beacon | Sent the install path, base64-encoded, to an analytics host. Its address was split across string fragments, so searching the source for the hostname found nothing. Off for this build type, but one merge from being live. |
| Update checker | Offered clinicians a download of a different program. |
| Crash-report dialog | Invited the user to post the report publicly. The report carries folder paths, and those are named after the MRN. |
| HTTP remote-control API | `--http-api` started a server that let anything reaching the port drive the editor. Off by default and bound to localhost, but unused here. |
| Open media from URL | Fetched any URL the user typed, through ffmpeg, onto the machine. |
| GPS map | Fetched map tiles from openstreetmap.org, which would disclose the workstation's address and the location in a recording. Endoscopy video has no GPS track. |
| React DevTools installer | Downloaded a browser extension from Google into the app on dev runs. |
| Outside contact points | Discord invite, upstream's support email, donation and feedback links. |
| Upstream release automation | Workflows and scripts that published to upstream's stores and GitHub. |

Dependencies dropped with them: `express`, `morgan`, `electron-devtools-installer`,
`semver`, `leaflet`, `react-leaflet`. The renderer bundle lost about 790 KB.

## Added

**Navigation lockdown** (`src/main/endocare/hardening.ts`). The renderer runs
with Node available to it, inherited from upstream; turning that off is a
rewrite of the renderer rather than a setting. Instead the renderer is pinned
to our own page: it may not navigate anywhere else, may not open a second
window, and may not embed a `<webview>`. Those are the ways a hostile page
would get loaded in the first place, so with them shut the Node access has no
route in.

**An allowlist for outside links.** Opening an external URL is refused unless
its host is on a short list, so a link added by a future merge from upstream
cannot quietly send a clinician somewhere nobody here chose. Only the licence
page is on the list, because the GPL obliges us to offer the licence text.

Thirteen tests cover both, including the tricks that defeat a naive check:
`https://github.com@evil.example/`, `https://github.com.evil.example/`,
`javascript:`, `data:` and `file:` URLs.

## Still open

These are real and not yet fixed. They are listed here so nobody assumes
otherwise.

1. **The backend has no authentication.** The `x-his-employee-id` header is
   accepted and ignored. It is bound to `127.0.0.1` with no CORS, so only this
   machine can reach it. **It must not be moved to a LAN address until this is
   built**, or anything on the hospital network could read patient records.
2. **The renderer runs with `nodeIntegration` on and `contextIsolation` off.**
   Mitigated as described above, but the settings themselves are still wrong,
   and fixing them properly means reworking how the renderer reaches the
   filesystem.
3. **No Content-Security-Policy** on the renderer page.
4. **The build is not code-signed**, so Windows warns about an unknown
   publisher and nobody can tell a genuine copy from a tampered one.
5. **Postgres has never been run.** Every test so far used SQLite.
6. **No database migrations.** The schema comes from `create_all`.
7. **Patient folder names are derived from the MRN**, so the identifier is
   visible to anyone who can list the directory.

## If you merge from upstream

Upstream is a general-purpose video editor with a donation model and app-store
builds. Things in the table above can come back in a merge, quietly. After any
merge, re-run the checks in this repository and search the built bundle for
outside hostnames before shipping it to a clinician.
