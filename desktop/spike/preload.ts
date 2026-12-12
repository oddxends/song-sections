// Phase 0 spike preload. Two jobs, without changing the dialog's own code:
// 1. The dialog posts its result (Apply, Cancel, a send) to `webkit.messageHandlers.live`, as in Live on macOS
//    (src/dialog/bridge.ts closeWith). That object is provided here and forwards to the main process.
// 2. A small panel lists the sections; each row is a native drag source (one file), "All sections" drags every
//    section at once, and Copy puts the file(s) on the system clipboard. The real app puts these handles on the bands.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("webkit", {
  messageHandlers: {
    live: {
      postMessage: (m: { method?: string; params?: unknown[] }) => {
        if (m?.method === "close_and_send") ipcRenderer.send("spike:result", String(m.params?.[0] ?? ""));
      },
    },
  },
});

type Row = { label: string; start: number; end: number };

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

window.addEventListener("DOMContentLoaded", async () => {
  const rows = (await ipcRenderer.invoke("spike:sections")) as Row[];
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;right:12px;bottom:12px;z-index:99999;width:300px;max-height:45vh;overflow:auto;background:#1e1e1e;" +
    "color:#ddd;font:12px system-ui,sans-serif;border:1px solid #555;border-radius:6px;padding:8px;box-shadow:0 4px 16px #0008";
  panel.innerHTML = `<div style="font-weight:600;margin-bottom:6px">Spike: drag a row into your DAW</div>`;

  const addRow = (text: string, indices: number[]) => {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:6px;padding:4px;border-radius:4px;cursor:grab";
    row.draggable = true;
    row.innerHTML = `<span style="opacity:.6">⠿</span><span style="flex:1"></span>`;
    (row.children[1] as HTMLElement).textContent = text;
    const copy = document.createElement("button");
    copy.textContent = "Copy";
    copy.onclick = async () => {
      const n = await ipcRenderer.invoke("spike:copy", indices);
      copy.textContent = `Copied ${n}`;
      setTimeout(() => (copy.textContent = "Copy"), 1500);
    };
    row.append(copy);
    row.onmouseenter = () => void ipcRenderer.invoke("spike:prepare", indices).catch(() => undefined); // cut ahead of the drag
    row.ondragstart = (e) => {
      e.preventDefault();
      ipcRenderer.send("spike:drag", indices);
    };
    panel.append(row);
  };
  rows.forEach((r, i) => addRow(`${r.label} (${fmt(r.start)}–${fmt(r.end)})`, [i]));
  addRow(`All sections (${rows.length} files)`, rows.map((_, i) => i));
  const reveal = document.createElement("button");
  reveal.textContent = "Show files";
  reveal.style.marginTop = "6px";
  reveal.onclick = () => void ipcRenderer.invoke("spike:reveal");
  panel.append(reveal);
  document.body.append(panel);
});
