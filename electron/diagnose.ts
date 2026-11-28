// Suite-Diagnose v1 in the main process: keeps diagnose/vd.json in the Link-Suite data folder
// current (writer: suite/diagnose-writer.ts, content: diagnose-state.ts). Only the Link-Suite
// launcher reads it, and sends it along only when the user ticks the box in its help assistant.
// No port, no network service. If the folder cannot be written, VD-Link carries on without.

import { app, ipcMain } from 'electron';
import { startDiagnose } from './suite/diagnose-writer.ts';
import { buildDiag, diagText, sanitizeRenderer, type DiagInput, type RendererDiag } from './diagnose-state.ts';

/** Writes on start, on quit, when something important changes, otherwise at most every 30 s. */
const PERIOD_MS = 30_000;

export function startVdDiagnose(input: () => Omit<DiagInput, 'renderer' | 'now'>) {
  const diag = startDiagnose({ id: 'vd', app: 'VD-Link', version: app.getVersion(), dir: process.env.VD_DIAG_DIR || undefined });
  let renderer: (RendererDiag & { at: number }) | null = null;
  let lastKey = '';
  let lastReport = 0;
  let lastError = { text: '', at: 0 };

  function update(force = false) {
    const s = buildDiag({ ...input(), renderer, now: Date.now() });
    // "Important" = which checks pass and the summary without live numbers (fps, packets/s).
    const key = JSON.stringify([s.checks.map((c) => [c.name, c.ok]), Object.entries(s.summary).map(([k, v]) => [k, v.replace(/\d+ fps|\(\d+\/s\)/g, '')])]);
    if (force || key !== lastKey || Date.now() - lastReport >= PERIOD_MS) {
      lastKey = key;
      lastReport = Date.now();
      diag.report(s);
    }
  }

  ipcMain.on('diag:state', (_e, x: unknown) => {
    const r = sanitizeRenderer(x);
    if (!r) return;
    renderer = { ...r, at: Date.now() };
    update();
  });
  const tick = setInterval(update, 5000);
  tick.unref?.();
  update(true);

  return {
    /** An error or warning (first line, cleaned); the same text again within 10 s is skipped. */
    error(where: string, text: unknown) {
      const t = diagText(`${where}: ${text instanceof Error ? `${text.name}: ${text.message}` : String(text)}`);
      if (t === lastError.text && Date.now() - lastError.at < 10_000) return;
      lastError = { text: t, at: Date.now() };
      diag.error(t);
    },
    update: () => update(),
    stop() {
      clearInterval(tick);
      diag.report(buildDiag({ ...input(), renderer, now: Date.now() }));
      diag.stop();
    },
  };
}
