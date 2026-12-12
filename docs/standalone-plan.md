# Song Sections as a standalone Windows and macOS app: plan and three options

Status: proposal, no code changed yet. Written 12 Dec 2026 against Song Sections 1.0.7 (commit `1beb43c`).

Goal: a standalone app for Windows and macOS that keeps every feature of the Live extension, and adds native drag-out
(and copy to the system clipboard) of any part of the audio once it is analyzed, to drop into another program.

---

## 1. Where the code is today

Song Sections is an Ableton Live extension. Live renders the clip; the extension analyzes it (Cue: DSP novelty;
Structure: HT Demucs stems + allin1 on ONNX Runtime for Node); a Svelte dialog in Live's modal web view (WKWebView on
macOS, WebView2 on Windows), served from a localhost server, lets you edit the sections; Apply and the send menu then
write into the Live Set through Ableton's Extensions SDK.

What that means for a standalone app:

- **Most of the code is already host-independent.** Only 7 source files (and 3 tests) import the SDK:
  `src/extension.ts`, `src/flow.ts`, `src/live/{acquire,execute,send,sessionOps}.ts`, `src/structure/devCommand.ts`.
  The analysis engines, patterns, grouping, keys, audio I/O and the whole dialog UI (about 19,000 lines, with about
  26,000 lines of tests) never touch Live.
- **Drag-out was left out only because of Live.** `src/live/send.ts`: "Drag-out from the dialog is impossible (macOS
  WKWebView), so the dialog closes with a 'send' result". A standalone app owns its window and can start a real OS drag.
- **Five things Live provides must be replaced:**
  1. *Getting the audio.* Live renders any clip to AIFF, and `src/audio/pcmFile.ts` reads only WAV and AIFF. The app
     must also open MP3, AAC/M4A, FLAC, Ogg and so on.
  2. *Tempo and the bar grid.* Snap, nudges and bar lengths come from Live's tempo and warp markers
     (`src/core/beatGrid.ts`). In the app they come from the Structure analysis (allin1 already returns beats,
     downbeats and BPM, and the Cue view already falls back to them through `structureGrid`), or from a manual BPM.
  3. *Windows and dialogs:* `showModalDialog`, `withinProgressDialog`, and the storage and temp folders.
  4. *Writing results into a Set* (split clips, locators, scenes, Simpler, Drum Rack, new tracks). These become
     drag-out, copy and export (section 2).
  5. *Keeping your edits.* In Live the edited sections live on in the Set. The app must save them per song, or
     closing the window loses them.
- **Build gotcha:** `npm install` needs Ableton's SDK tarballs in `vendor/`, which are not in the repo. The desktop
  build must not depend on them.

## 2. Keeping every feature: what each Live action becomes

| In the Live extension | In the standalone app |
|---|---|
| Find Sections… on a clip | Open…, drop an audio file on the window, or Open Recent |
| Cue points, Structure, stems, pattern lanes, keys, renaming, colors, sliders, snap, nudge, background Structure, model download consent, caches, settings | Unchanged: the same code |
| Apply, Split clip (Arrangement) | Drag all sections into the DAW: they land back to back on one track (Live does this for a multi-file drop, to verify in Live 12), or Export the slices |
| Apply, Locators | Export markers: a MIDI file with tempo and marker events (many DAWs import these), an Audacity label track, a CUE sheet, CSV or JSON. Live does not seem to import MIDI markers as locators, so for Live: keep the extension (section 4), or the optional Live Set export below |
| Apply in Session (a scene per section) | Drag all sections into Live's Session view: one clip slot each, down a track |
| Send to Simpler | Drag the section onto a MIDI track or a sampler (Live makes a Simpler) |
| Send to new audio track | Drag the section into any DAW |
| Send all `<stem>` sections or patterns to Drum Rack | Drag them onto a Drum Rack (consecutive pads), or Export kit: one WAV per pad from C1 up, a MIDI clip that plays them in order (the existing `padPlan` and `padNotes`), and an SFZ file for other samplers |
| Send all `<stem>` to new audio track | Drag the whole stem, or all of its slices |
| Send all stems to new tracks | Drag the four stems at once (in Live a modifier puts each on its own track), or Export stems and markers |
| Key in names | The same toggle, applied to file names |
| Undo in Live | The app never edits another program's project; every export is a new file. Edits are saved per song, with Revert to analysis |
| (optional) | Export an Ableton Live Set (`.als`): the clip split and named and colored per section, locators, scenes. Gzipped XML with no public spec, so a stretch goal, tested against Live 12 |

And the Live extension keeps building from the same core, so Live users lose nothing.

## 3. Drag-out and clipboard (the same design in every option)

What you can drag:

- a section band (the mix), a stem lane cell (that section of that stem), or a pattern cell (that slice);
- a multi-selection (Shift-click), as several files;
- a lane's "all" handle: every section or slice of that source, in time order;
- the four whole stems;
- a free range: Shift-drag on the waveform, snapped to beats or bars when Snap is on.

How it works:

1. Each draggable shows a grip handle on hover; plain clicks keep today's gestures (play, rename, move cut points).
   The right-click menu's Send items become Copy, Export… and Reveal in Finder/Explorer.
2. On pointerdown on a handle, the host cuts the WAV with the existing `writeSlices` (`src/audio/slice.ts`:
   sample-accurate, the source's own rate and channels, 24-bit for deeper sources), so the file exists before the
   pointer has moved far enough to start a drag. Whole stems are hard-linked (or copied) from the stem cache.
3. The host then starts a native OS drag with the file paths and a small waveform-and-label image.
4. The files go to a persistent, visible folder (default `~/Music/Song Sections/<song>/`, configurable), never to temp
   and never pruned automatically: most DAWs reference a dropped file where it is until the project is saved with
   collect or consolidate. The extension's `sent/` folder follows the same rule today.
5. Names reuse the extension's helpers (`safeFileName`, `withHash`, `sliceBase`, key in names), for example
   `Song - B - chorus - vocals - Dm [abc123].wav`. The content hash keeps names unique and lets a second drag of the
   same audio reuse the file.
6. Copy (Cmd/Ctrl+C, or the menu) puts the same files on the system clipboard as file references (`CF_HDROP` on
   Windows, file URLs on macOS), for pasting into Finder, Explorer and apps that accept pasted files. Most DAWs take
   dropped files rather than pasted ones, so drag is the main route into a DAW. Optional setting: also copy to the
   clipboard on every drag.
7. The page sends only descriptors (source, section index or time range, and the sections); the host validates them
   (`assertValidSections` and `assertValidPieces` exist) and builds every path itself. The page can never name a
   file, as the About links already work today.

To check in a spike (phase 0), on both systems: Live 12 (Arrangement, Session, Simpler, Drum Rack), Logic Pro,
Cubase, FL Studio, REAPER, Bitwig, Studio One, Pro Tools, Finder and Explorer: single and multi-file drops, the order
of a multi-file drop, and the receiving program's modifier keys.

## 4. Shared architecture (all options)

One repository, one core, two hosts (the Live extension and the app):

```
src/
  analysis/ audio/ core/ grouping/ key/ patterns/ structure/   the engines, unchanged
  dialog/     the Svelte UI; bridge.ts gains a desktop host adapter
  session/    NEW: the host-free half of flow.ts: prepare, caches, Cue and Structure, the background
              analysis, consent, harmony, patterns, payloads; plus a HostUi interface
              (progress, message, consent) that Live and the app each implement
  export/     NEW: names (moved from live/send.ts), slice files, MIDI (tempo, markers, pad clip),
              marker files, SFZ, the optional .als
  live/, extension.ts, flow.ts    the Live host, now a thin loop over session/
  desktop/    NEW: the standalone host (its shape depends on the option)
```

- The SDK moves to its own workspace package (or an optional dependency), so the app builds and tests without
  Ableton's tarballs.
- Decoding: a compressed file is decoded once to a WAV in the app's temp folder; `prepareAudio`, `decodeForDemucs`,
  the harmony and `writeSlices` then run unchanged. WAV and AIFF skip the decode.
- Storage: the app's user-data folder (models, caches, kept stems, settings). Temp: the system's temp folder.
- Grid: Structure's beats, downbeats and BPM by default; a manual BPM and first downbeat for Cue before Structure has
  run.
- Playback: the preview is mono at 22 kHz today, fine for a quick audition inside Live. As a standalone tool the app
  should offer a full-quality stereo preview for songs under about 10 minutes.

## 5. Option 1: Electron (recommended)

An Electron app. The Svelte UI runs in a `BrowserWindow`; the session controller and the engines run in Node inside
Electron, with ONNX Runtime in a `utilityProcess`, so the window never stalls and a crash there does not take it down.

- **Reuse: highest.** Everything stays TypeScript on Node. Electron 44 and later bundle Node 24 (Electron 45: Node
  24.23, Chromium 156), which meets the repo's `engines` requirement. onnxruntime-node uses N-API, so its prebuilt
  binaries load without a rebuild, and Microsoft documents running it in a `utilityProcess`. `runtime.ts` already
  loads ONNX Runtime from a real folder, which is what a packaged app needs.
- **Serving the page:** the same routes (the page, `audio.wav`, `stems/*.wav`, `ready`, `alive`, `structure`) through
  `protocol.handle` on a private scheme instead of a localhost port; the page's code does not change.
- **Bridge:** `closeWith` and `deliver` post to a preload API instead of `webkit.messageHandlers` or `chrome.webview`.
  A mode switch reloads the window with the new payload, as the Live loop reopens its dialog today, so the UI needs no
  rewrite at first.
- **Drag-out:** `webContents.startDrag({ files: [...], icon })`, built in, with several files at once.
- **Clipboard:** `clipboard.write([new ClipboardItem({ "text/uri-list": … })])`. From Electron 44 this maps to
  `CF_HDROP` on Windows and `NSFilenamesPboardType` on macOS. Electron warns against building one from renderer data,
  which point 7 of section 3 already rules out.
- **Decoding:** Chromium's own decoders (MP3, AAC/M4A, FLAC, Ogg Vorbis and Opus, WAV) through `decodeAudioData` at
  the file's own rate, in a hidden window; or an LGPL ffmpeg build if more formats or a streaming decode are needed.
- **Packaging:** electron-builder or Electron Forge: a signed and notarized DMG (Developer ID, hardened runtime), a
  signed installer on Windows, auto-update from GitHub Releases.
- **For:** the fastest way to full parity; one language; mature drag, clipboard, update and signing tooling; the UI
  already runs in Chromium (WebView2 inside Live on Windows, and the `*.chrome.test.ts` layout tests); Playwright can
  drive Electron for end-to-end tests.
- **Against:** the biggest download (roughly 100 to 130 MB, plus the 95 MB model download on first Structure use);
  more memory at idle; Chromium security fixes mean regular releases.
- **Effort (rough, one developer):** 2 to 3 months to full parity, drag-out, copy and signed installers.

## 6. Option 2: Tauri 2 shell with a Node engine sidecar

A Rust (Tauri 2) shell using the system web view: WKWebView on macOS and WebView2 on Windows, the same engines the
dialog runs in inside Live today. The TypeScript engine runs as a bundled Node sidecar process that the shell talks to
over stdio (JSON-RPC).

- **Reuse:** high for the engine and the UI; new Rust code for the shell (windows, menus, the sidecar's lifecycle,
  drag, clipboard, decoding).
- **Engine:** the Node binary, the bundled JavaScript and the ONNX Runtime files as a Tauri `externalBin` sidecar.
  Node's single-executable mode cannot load native addons from inside the executable, so ONNX Runtime ships beside it
  (fine: `runtime.ts` loads it from disk). On macOS every binary is signed with the hardened runtime, and Node needs
  the JIT entitlements.
- **Drag-out:** `tauri-plugin-drag` (CrabNebula's drag-rs): a file list and a preview icon on macOS and Windows. A
  third-party plugin.
- **Clipboard:** Tauri's official clipboard plugin does not write files, so about 100 lines of Rust (`CF_HDROP` through
  `clipboard-win`, NSPasteboard through `objc2`), or the community CrossCopy plugin.
- **Decoding:** Symphonia (pure Rust: MP3, AAC, ALAC, FLAC, Vorbis, WAV, AIFF).
- **For:** a smaller download (roughly 60 to 80 MB with Node) and less memory; native web views that render exactly as
  Live's dialog does today; a strict security model; a built-in updater.
- **Against:** two languages and two processes to build, sign and keep in step; sidecar crashes and orphaned processes
  to handle; drag-out depends on a third-party plugin; WKWebView quirks on macOS (already handled for Live).
- **Effort (rough):** 3 to 4 months.

## 7. Option 3: native C++ app (JUCE 8), engine ported to C++

A JUCE app with a native audio engine. The Svelte UI is reused in JUCE 8's `WebBrowserComponent` (or rebuilt in
JUCE), and the whole analysis engine is ported to C++ on ONNX Runtime's C++ API.

- **Reuse:** the UI and the models. The roughly 11,000 lines of engine TypeScript (Demucs DSP, allin1 features, the
  DBN beat tracker, patterns, grouping, keys, Cue) are rewritten. The repo's golden fixtures (`fixtures/structure/*.npy`,
  made from the Python reference) and tests become the port's acceptance suite. To lower the risk, ship first with
  Option 2's Node sidecar and port one module at a time.
- **Drag-out:** `DragAndDropContainer::performExternalDragDropOfFiles`, built into JUCE. Copying files to the
  clipboard needs about 60 lines of platform code.
- **Decoding:** JUCE's `AudioFormatManager` (Core Audio and Media Foundation, plus FLAC, Ogg and MP3).
- **For:** native speed and memory; real audio output (device choice, low-latency audition); and the strategic one:
  the same code can become a VST3 or AU plug-in and, with ARA 2, analyze clips inside Logic, Cubase, Studio One, REAPER
  and Pro Tools: the real equivalent of the Live extension for other DAWs.
- **Against:** by far the most work and risk (results must stay the same, for the caches and the goldens); a C++
  build and CI; JUCE licensing: AGPLv3 (which would relicense the app from MIT) or a JUCE licence (a free Starter tier
  under a revenue cap; check the current EULA).
- **Effort (rough):** 6 to 9 months or more.

## 8. Comparison

| | 1. Electron | 2. Tauri + Node sidecar | 3. JUCE, C++ port |
|---|---|---|---|
| Code reused | about 95% | about 85%, plus a Rust shell | the UI; the engine is rewritten |
| Time to parity (rough, one developer) | 2 to 3 months | 3 to 4 months | 6 to 9+ months |
| Download, without the models (rough) | 100 to 130 MB | 60 to 80 MB | 30 to 50 MB |
| Drag-out | built in, several files | third-party plugin | built in |
| Copy files to clipboard | built in (Electron 44+) | custom Rust | custom C++ |
| UI engine | Chromium on both | WKWebView and WebView2 (as in Live) | WKWebView and WebView2, or native |
| Languages | TypeScript | TypeScript and Rust | C++ (and TypeScript for the UI) |
| Plug-in or ARA later | no | no | yes |
| Main risk | size and memory | packaging and signing the sidecar | the port, and licensing |

Intel Macs: Cue only in Options 1 and 2, as in the extension today, because onnxruntime-node ships no Intel-Mac
binary. Option 3 could run Structure there only with an Intel build of ONNX Runtime that is fast enough.

## 9. Recommended path (Option 1), in phases

0. **Spike (1 week):** an Electron window with the current dialog and a canned payload; drag 1 and several WAVs into
   each DAW on both systems; copy into Finder and Explorer; ONNX Runtime running one fold in a `utilityProcess` of a
   signed build. Go or no-go.
1. **Core extraction (2 weeks):** `session/`, `export/` names, the SDK isolated. The Live extension still builds and
   its tests pass.
2. **Desktop shell (2 weeks):** open, drop and recent files; decoding; progress, consent and message UIs; serving on a
   private scheme; the bridge adapter; settings and storage; menus.
3. **Drag, copy, export (2 weeks):** grip handles, multi-selection, range selection, cutting ahead of the drag, the
   export folder, the MIDI, marker, kit and SFZ writers, the Export… sheet.
4. **Standalone fit (1 to 2 weeks):** Apply becomes Export…, the send menu becomes Copy, Export… and Reveal; the grid
   from the analysis or a manual BPM; edits saved and restored per song; the full-quality preview.
5. **Ship (1 week):** signing, notarization, installers, auto-update, CI on macOS (Apple Silicon) and Windows (x64).
6. **QA (1 week, then ongoing):** the DAW matrix, long files (30 minutes), low disk space, an interrupted model
   download, Windows Defender file locks (the existing `renameRetrying` handles these).

## 10. Open points

- Whether Live 12 imports markers from a MIDI file, the order of a multi-file drop on Windows, and whether a drag
  should also copy to the clipboard.
- Name and branding: the About panel and README point at Surreal Machines' pages and feedback form. A standalone
  build should carry its own name and links (keeping the MIT notice and the credits) and must not suggest that Ableton
  made it.
- The optional `.als` export: high value for Live users, but the format has no public spec.
- Stems are kept as 16-bit, 44.1 kHz files for audition. For export, 24-bit may be wanted (1.5 times the disk space).

## Sources

- Electron `webContents.startDrag` (multi-file `files`): https://github.com/electron/electron/blob/main/docs/api/web-contents.md
- Electron `ClipboardItem` and `text/uri-list`: https://github.com/electron/electron/blob/main/docs/api/clipboard-item.md
- Electron 45's Node and Chromium versions: https://github.com/electron/electron/blob/45-x-y/DEPS
- Electron native file drag and drop: https://www.electronjs.org/docs/latest/tutorial/native-file-drag-drop
- Older Electron drag limits (2019): https://www.fileside.app/blog/2019-04-22_fixing-drag-and-drop
- ONNX Runtime in an Electron utility process (Microsoft): https://learn.microsoft.com/en-gb/windows/apps/dev-tools/winapp-cli/guides/electron-js-winml
- onnxruntime-node: https://npmjs.com/package/onnxruntime-node
- drag-rs and tauri-plugin-drag: https://github.com/spacedriveapp/drag-rs and https://docs.crabnebula.dev/plugins/drag-rs/
- Tauri clipboard plugin: https://v2.tauri.app/it/plugin/clipboard
- CrossCopy clipboard plugin: https://jsr.io/@crosscopy/tauri-plugin-clipboard-api
- Node single-executable applications: https://nodejs.org/api/single-executable-applications.md
- JUCE 8 licensing: https://forum.juce.com/t/revenue-limits-for-juce-tiers/61058 and https://forum.juce.com/t/juce8-license-and-open-source-projects/60987
- Live, dropping several files: https://forum.ableton.com/viewtopic.php?p=869240 and https://forum.ableton.com/viewtopic.php?p=911794
- Live and MIDI files: https://help.ableton.com/hc/en-us/articles/209068169-Working-with-MIDI-files
