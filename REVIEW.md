# ENDOCARE Video Editor — review build

An early in-house build of the endoscopy video editor, for the team to try
and comment on. It is not ready for use on real patients: please test it on
recordings that are not part of a clinical record.

## Running it

1. Download `ENDOCARE-Video-Editor-windows-x64.zip` from the release page.
2. Unzip it anywhere. There is no installer.
3. Run `ENDOCARE Video Editor.exe`.

Windows will warn that the publisher is unknown, because the build is not
code-signed yet. Choose **More info → Run anyway**. Signing is on the list
before any real deployment.

Nothing is installed and nothing is written outside the folder you unzip,
except the editor's own settings.

## What is worth trying

**Open a video.** Drag one in, or File → Open.

**Autocut the black.** Click the wand in the bottom-left bar, or
Tools → Remove black sections. It scans for stretches where the scope was
left running on a black screen and leaves only the useful footage. Nothing
is written until you press **Export**.

**Review the cut before exporting.** The small play button next to Export
plays only the kept parts, so you can see what the exported file will be.

**Capture stills.** They appear down the right-hand side as you take them.
Clicking one jumps back to the moment it was taken.

**Move through the video.** The arrows seek three seconds. The keyboard
arrows seek one second, and the frame-step controls are for placing a cut
exactly.

## Known limits, so you do not have to report them

- **A cut can land up to a second or two from where the black actually
  ends**, so a brief flash of black may remain. Cuts have to start at a
  keyframe to avoid re-encoding the video. Making it exact is possible and
  costs processing time and some quality; we want your view on whether the
  flash matters.
- **Live capture from the capture card is not built.** Recordings have to
  be opened as files for now.
- **There is no case list.** The editor opens a case when the reporting app
  launches it, and otherwise has no way to browse patients.
- **Multiple channels per case are not shown yet.** The folders are created,
  but the editor does not display them side by side.
- The version number still reads 3.70.3, inherited from the open-source
  editor this is built on.

## What would be most useful to hear

- Does the autocut remove what you would have removed by hand, and does it
  ever remove something you wanted to keep? The second is far more serious
  than the first.
- Is the brief flash of black acceptable, or does it need to be exact?
- How far should the back and forward buttons jump? Three seconds is a
  guess.
- What do you do in VisualScopy that you cannot do here?

Please send feedback with the name of the file you were working on and what
you expected to happen.

## Is it safe?

This build makes no network calls of its own. Everything inherited from
LosslessCut that contacted an outside server has been removed, and that was
checked on the packaged build rather than only in the source. See
[SECURITY.md](SECURITY.md), which also lists what is still open — chief among
it, the backend has no authentication yet and must stay on this machine.

