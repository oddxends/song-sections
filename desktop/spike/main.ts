// Phase 0 spike (docs/standalone-plan.md): the Song Sections dialog in an Electron window, with the questions the
// spike must answer:
//   1. Does native drag-out of one and of several WAVs work into each DAW, on macOS and Windows?
//   2. Does copying files to the clipboard paste in Finder, Explorer and the DAWs?
//   3. Does the dialog page run unchanged when served from a private scheme instead of a localhost port?
// It uses the canned Structure payload and a generated test song, so it needs no Live and no models.
import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, nativeImage, protocol, shell } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeSlices } from "../../src/audio/slice.js";
import type { Section } from "../../src/core/types.js";
import { cannedHarmony, cannedStructurePayload } from "../../src/dialog/fixture.js";
import { injectPayload, parseResult, type StructurePayload } from "../../src/dialog/protocol.js";

const SCHEME = "song";
const RATE = 44100;
const PREVIEW_RATE = 22050;

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const payload: StructurePayload = { ...cannedStructurePayload({ harmony: cannedHarmony("stems") }), clipName: "Spike Song", stemUrls: null };
const sections: Section[] = payload.analysis.segments.map((s, i) => ({ start: s.start, end: s.end, label: `${String.fromCharCode(65 + i)} - ${s.label}`, color: 0 }));

let sourcePath = "";
let previewPath = "";
let exportDir = "";

function wavHeader(rate: number, channels: number, frames: number): Buffer {
  const data = frames * channels * 2;
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + data, 4);
  h.write("WAVEfmt ", 8, "ascii");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii");
  h.writeUInt32LE(data, 40);
  return h;
}

/** A test song: one chord per section (so each dragged file sounds different) over a kick on every beat at 120 BPM. */
function testSong(rate: number, channels: number): Buffer {
  const frames = Math.round(payload.durationSec * rate);
  const out = Buffer.alloc(44 + frames * channels * 2);
  wavHeader(rate, channels, frames).copy(out, 0);
  const roots = [220, 261.63, 196, 293.66, 246.94, 174.61];
  let k = 0;
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    while (k < sections.length - 1 && t >= sections[k].end) k++;
    const f = roots[k % roots.length];
    const beat = t % 0.5;
    let v = 0.12 * (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.26 * t) + Math.sin(2 * Math.PI * f * 1.5 * t));
    v += 0.5 * Math.exp(-beat * 30) * Math.sin(2 * Math.PI * 60 * beat);
    const s = Math.max(-32768, Math.min(32767, Math.round(v * 20000)));
    for (let c = 0; c < channels; c++) out.writeInt16LE(s, 44 + (i * channels + c) * 2);
  }
  return out;
}

/** The preview, or a slice of it as a complete WAV (`?start=&end=`, as dialogServer.ts serves it). */
async function previewResponse(url: URL): Promise<Response> {
  const bytes = await readFile(previewPath);
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  if (start === null && end === null) return new Response(bytes, { headers: { "Content-Type": "audio/wav" } });
  const frames = (bytes.length - 44) / 2;
  const f0 = Math.min(frames, Math.max(0, Math.round(Number(start) * PREVIEW_RATE)));
  const f1 = Math.min(frames, Math.max(f0, Math.round(Number(end) * PREVIEW_RATE)));
  const body = Buffer.concat([wavHeader(PREVIEW_RATE, 1, f1 - f0), bytes.subarray(44 + 2 * f0, 44 + 2 * f1)]);
  return new Response(body, { headers: { "Content-Type": "audio/wav" } });
}

/**
 * The WAVs for sections `indices` of the source, cut sample-accurately and named `<song> - <label> [hash].wav` in the
 * export folder. The page sends only indices; every path is made here. A file already there is reused.
 */
async function prepare(indices: unknown): Promise<string[]> {
  if (!Array.isArray(indices) || indices.length === 0 || !indices.every((i) => Number.isInteger(i) && i >= 0 && i < sections.length)) {
    throw new Error("invalid sections");
  }
  const tmp = indices.map((i) => join(exportDir, `.part-${process.pid}-${i}.wav`));
  const cut = await writeSlices(
    sourcePath,
    indices.map((i: number, k) => ({ startSec: sections[i].start, endSec: sections[i].end, toEnd: i === sections.length - 1, path: tmp[k] })),
  );
  const paths: string[] = [];
  for (let k = 0; k < indices.length; k++) {
    const safe = `${payload.clipName} - ${sections[indices[k]].label}`.replace(/[\\/:*?"<>|]/g, "_");
    const final = join(exportDir, `${safe} [${cut.slices[k].sha256.slice(0, 6)}].wav`);
    await rename(tmp[k], final);
    paths.push(final);
  }
  return paths;
}

/** A plain 32×32 drag image (macOS refuses an empty one). */
function dragIcon() {
  const size = 32;
  const px = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) px.writeUInt32LE(0xff4a90d9, i * 4); // BGRA
  return nativeImage.createFromBitmap(px, { width: size, height: size });
}

app.whenReady().then(async () => {
  const dir = join(app.getPath("userData"), "spike");
  await mkdir(dir, { recursive: true });
  sourcePath = join(dir, "source.wav");
  previewPath = join(dir, "preview.wav");
  if (!existsSync(sourcePath)) await writeFile(sourcePath, testSong(RATE, 2));
  if (!existsSync(previewPath)) await writeFile(previewPath, testSong(PREVIEW_RATE, 1));
  exportDir = join(app.getPath("music"), "Song Sections Spike");
  await mkdir(exportDir, { recursive: true });

  const page = injectPayload(await readFile(join(__dirname, "dialog.html"), "utf8"), payload);
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/":
        return new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      case "/audio.wav":
        return previewResponse(url);
      case "/ready":
      case "/alive":
        return new Response(null, { status: 204 });
      case "/structure":
        return Response.json({ state: "none", percent: 0 });
      default:
        return new Response(null, { status: 404 });
    }
  });

  ipcMain.handle("spike:sections", () => sections.map((s) => ({ label: s.label, start: s.start, end: s.end })));
  ipcMain.handle("spike:prepare", (_e, indices) => prepare(indices).then(() => undefined));
  ipcMain.on("spike:drag", (e, indices) => {
    void prepare(indices).then(
      (files) => e.sender.startDrag({ file: files[0], files, icon: dragIcon() }),
      (error) => console.error("drag failed:", error),
    );
  });
  ipcMain.handle("spike:copy", async (_e, indices) => {
    const files = await prepare(indices);
    clipboard.write([new ClipboardItem({ "text/uri-list": files.map((f) => pathToFileURL(f).href).join("\r\n") })]);
    return files.length;
  });
  ipcMain.handle("spike:reveal", () => shell.openPath(exportDir));
  // The dialog's own Apply, Cancel and sends: logged, so the spike shows the bridge works.
  ipcMain.on("spike:result", (_e, raw) => console.log("dialog result:", JSON.stringify(parseResult(String(raw))).slice(0, 300)));

  const win = new BrowserWindow({
    width: 1000,
    height: 800,
    title: "Song Sections spike",
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: false },
  });
  await win.loadURL(`${SCHEME}://spike/`);
  if (process.env.SPIKE_SELFTEST) await selfTest(win);
});

/**
 * SPIKE_SELFTEST=1: checks what can be checked without a person (the page mounts from the private scheme, the panel is
 * there, Copy cuts the files and puts them on the clipboard), prints the result and quits. Drag-out needs a person.
 */
async function selfTest(win: BrowserWindow) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  const page = await win.webContents.executeJavaScript(`({
    mounted: document.getElementById("app").children.length > 0,
    text: document.getElementById("app").innerText.slice(0, 80),
    rows: [...document.querySelectorAll("[draggable=true]")].length,
  })`);
  await win.webContents.executeJavaScript(`[...document.querySelectorAll("[draggable=true]")].at(-1).querySelector("button").click()`);
  await wait(2500);
  const [item] = await clipboard.read();
  const pasted = item?.types.includes("text/uri-list") ? await (await item.getType("text/uri-list")).text() : "(no file list)";
  const files = (await import("node:fs")).readdirSync(exportDir).filter((f) => f.endsWith(".wav"));
  console.log("SELFTEST", JSON.stringify({ page, files: files.length, sample: files[0], clipboard: pasted.slice(0, 120) }));
  app.quit();
}

app.on("window-all-closed", () => app.quit());
