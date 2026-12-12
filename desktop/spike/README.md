# Phase 0 spike: drag-out and copy in Electron

Phase 0 of `docs/standalone-plan.md`. The current Song Sections dialog runs unchanged in an Electron window,
served from a private `song://` scheme with no localhost port. It shows the canned Structure payload over a
generated 3-minute test song (a different chord per section), so it needs neither Live nor the models.

A panel at the bottom right lists the sections:

- **Drag a row** into another program: one WAV, cut sample-accurately (stereo, 44.1 kHz).
- **Drag "All sections"**: all ten WAVs at once, in time order.
- **Copy** puts the row's file(s) on the system clipboard as files.
- **Show files** opens the folder: `~/Music/Song Sections Spike/` (Windows: your Music folder).

The real app puts these handles on the bands and stem lanes instead of a panel.

## Run (macOS or Windows, Node 22+)

```bash
cd desktop/spike
```

```bash
npm install
```

```bash
npm start
```

`SPIKE_SELFTEST=1 npm start` runs the checks that need no person and quits. It checks that the page mounts, that the
panel is there, and that Copy writes the WAVs and a file list on the clipboard. It passed on Linux under Xvfb.

## What to try, on both macOS and Windows

Note for each: does it work, where do the files land, and in what order?

- [ ] Live 12, Arrangement: drag one row; drag All sections (back to back on one track?); All sections with Cmd/Ctrl
- [ ] Live 12, Session: drag All sections (one clip slot each, down a track?)
- [ ] Live 12: drag a row onto an empty MIDI track (a Simpler?), and All sections onto a Drum Rack (consecutive pads?)
- [ ] Logic Pro (macOS), Cubase, FL Studio, REAPER, Bitwig, Studio One, Pro Tools: one row and All sections
- [ ] Finder or Explorer and the desktop: drag; then Copy and paste
- [ ] Paste (Cmd/Ctrl+V) after Copy in each DAW above: which accept pasted files?
- [ ] The dialog itself: playback on click, sliders, renaming. Apply and Cancel are logged in the terminal
      (`dialog result: …`) instead of closing anything.
