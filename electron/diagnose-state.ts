// Suite-Diagnose v1 for VD-Link (id "vd"): what goes into diagnose/vd.json.
// The writer is the shared one in suite/diagnose-writer.ts; SPEC.md in the Suite-Launcher
// (design/diagnose/) lists what must never go in. This file has no Electron imports, so the
// tests run with plain Node.
//
// On purpose NOT included: project and file names, venue names, NDI source names (they carry
// the computer name), screen names, DMX source names (free text on consoles), the VR access
// code and addresses, public IP addresses. DMX sender addresses only from the show network.

import os from 'node:os';

/** What the renderer reports (checked field by field in sanitizeRenderer). */
export interface RendererDiag {
  backend: string;
  fps: number;
  fixtures: number;
  types: number;
  universes: number;
  walls: { kind: 'test' | 'capture' | 'ndi' | 'remote'; live: boolean; w: number; h: number }[];
}

export interface DiagInput {
  renderer: (RendererDiag & { at: number }) | null;
  now: number;
  net: { artnet: boolean; sacn: boolean; universes: number };
  dmxSources: { proto: 'artnet' | 'sacn'; address: string; vdUniverse: number; fps: number }[];
  dmxErrors: string[];
  ndi: { started: boolean; ok?: boolean; version?: string; error?: string };
  vr: { running: boolean; clients: number; error?: string } | null;
  virtualDisplays: number;
  displays: number;
  screenCapture: string;
  rosetta: boolean;
}

/** Show network: private, loopback, link-local and Art-Net 2.x / 10.x. Everything else counts as public. */
export function showNet(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 10 || a === 2 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Error and status text for the diagnosis: first line only, and everything SPEC.md forbids
 * replaced – user folder (any case, also as file: URL), temp folder, other volumes and shares,
 * computer name, e-mail, MAC, IPv6, public IPv4, long keys.
 */
export function diagText(s: unknown, env = { home: os.homedir(), tmp: os.tmpdir(), host: os.hostname() }): string {
  let t = String(s ?? '').split(/\r?\n/)[0] ?? '';
  try {
    t = t.replace(/file:\/\/\/?[^\s'")]+/gi, (u) => {
      try {
        return decodeURIComponent(u);
      } catch {
        return u;
      }
    });
  } catch {
    /* keep */
  }
  for (const [p, r] of [
    [env.tmp, '<temp>'],
    [env.home, '~'],
  ] as const)
    if (p && p.length > 1) {
      t = t.replace(new RegExp(esc(p), 'gi'), r);
      // macOS: /var/folders/… is also reachable as /private/var/folders/…
      if (p.startsWith('/var/')) t = t.replace(new RegExp(esc('/private' + p), 'gi'), r);
    }
  t = t
    .replace(/file:\/\/\/?(?=[A-Za-z]:)|file:\/\//gi, '')
    // Other users, volumes (stick names) and shares; names may contain spaces.
    .replace(/\/(Users|home)\/[^/'"`)]+/g, '/$1/…')
    .replace(/[A-Za-z]:\\Users\\[^\\'"`)]+/g, 'C:\\Users\\…')
    .replace(/\/Volumes\/[^/'"`)]+/g, '/Volumes/…')
    .replace(/\\\\[^\\\s]+\\[^\\'"`)]+/g, '\\\\…')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<e-mail>')
    .replace(/\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '<mac>')
    // IPv6, full (4+ groups, so clock times like 14:03:12 stay) or compressed (fe80::1).
    .replace(/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?(?![\w:])/gi, '<ipv6>')
    // Same rule as the Suite template v1.2: not inside longer version numbers like 21.0.13.0.3.
    .replace(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\.?\d)/g, (ip) => (showNet(ip) ? ip : '<ip>'))
    .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '<key>')
    // Folder and file names below these roots often carry customer or event names: keep only
    // the file type. Paths in error texts are usually quoted; an unquoted one runs to the line end.
    .replace(/(~|<temp>|\/Users\/…|\/home\/…|\/Volumes\/…|C:\\Users\\…|\\\\…)([/\\][^'"`)\]]*)/g, (_m, root: string, rest: string) => {
      const ext = /\.([a-z0-9]{1,8})\s*$/i.exec(rest)?.[1];
      return `${root}/…${ext ? `.${ext}` : ''}`;
    });
  const host = env.host?.replace(/\.local$/i, '');
  if (host && host.length > 2) t = t.replace(new RegExp(esc(host), 'gi'), '<rechner>');
  return t.replace(/[\t ]+/g, ' ').trim().slice(0, 300);
}

/** Renderer data comes over IPC: only known fields, plain numbers and fixed words. */
export function sanitizeRenderer(x: unknown): RendererDiag | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const num = (v: unknown, max: number) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);
  const kinds = ['test', 'capture', 'ndi', 'remote'] as const;
  const walls = Array.isArray(o.walls)
    ? o.walls.slice(0, 16).map((w) => {
        const r = (w ?? {}) as Record<string, unknown>;
        const kind = kinds.includes(r.kind as (typeof kinds)[number]) ? (r.kind as (typeof kinds)[number]) : 'test';
        return { kind, live: r.live === true, w: num(r.w, 16384), h: num(r.h, 16384) };
      })
    : [];
  return {
    backend: o.backend === 'WebGPU' || o.backend === 'WebGL2' ? o.backend : 'unbekannt',
    fps: num(o.fps, 1000),
    fixtures: num(o.fixtures, 100000),
    types: num(o.types, 1000),
    universes: num(o.universes, 10000),
    walls,
  };
}

const WALL_KIND: Record<RendererDiag['walls'][number]['kind'], string> = {
  test: 'Testbild',
  capture: 'Bildschirm',
  ndi: 'NDI',
  remote: 'Bild von VD-Link',
};

function wallText(w: RendererDiag['walls'][number]): string {
  if (w.kind === 'test' || w.kind === 'remote') return WALL_KIND[w.kind];
  return `${WALL_KIND[w.kind]} ${w.live ? `live${w.w && w.h ? ` ${w.w}×${w.h}` : ''}` : 'ohne Bild'}`;
}

/** "NDI 6.3.2.0" → "NDI 6.3.2": four number parts would look like an IPv4 address to the IP filter. */
const ndiVersion = (v?: string) => v?.replace(/(\d+\.\d+\.\d+)\.\d+\s*$/, '$1');

/** Renderer reports count as current for this long. */
export const RENDERER_STALE_MS = 30_000;

export function buildDiag(i: DiagInput) {
  const summary: Record<string, string> = {};
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const r = i.renderer && i.now - i.renderer.at <= RENDERER_STALE_MS ? i.renderer : null;

  if (r) {
    summary['3D-Ansicht'] = `${r.backend}, ${r.fps ? `${r.fps} fps` : 'pausiert'}`;
    summary['Projekt'] = r.fixtures ? `${r.fixtures} Geräte, ${r.types} Typ${r.types === 1 ? '' : 'en'}, ${r.universes} Universen` : 'kein Projekt offen';
    summary['Videowände'] = r.walls.length ? `${r.walls.length}: ${r.walls.map(wallText).join(', ')}` : 'keine';
  } else summary['3D-Ansicht'] = i.renderer ? `meldet sich seit ${Math.round((i.now - i.renderer.at) / 1000)} s nicht` : 'noch keine Meldung';

  summary['DMX-Eingang'] = `Art-Net ${i.net.artnet ? 'an' : 'aus'}, sACN ${i.net.sacn ? 'an' : 'aus'}, Universen 1–${i.net.universes}`;
  const src = i.dmxSources.slice(0, 8).map((s) => `${s.proto === 'artnet' ? 'Art-Net' : 'sACN'}${showNet(s.address) ? ` von ${s.address}` : ''} → U${s.vdUniverse} (${Math.round(s.fps)}/s)`);
  summary['DMX-Quellen'] = i.dmxSources.length ? `${i.dmxSources.length}: ${src.join(', ')}${i.dmxSources.length > 8 ? ', …' : ''}` : 'keine';
  summary['NDI'] = !i.ndi.started
    ? 'nicht benutzt seit Start'
    : i.ndi.ok
      ? `Laufzeit ${ndiVersion(i.ndi.version) ?? 'da'}`
      : i.ndi.error === 'runtime-missing'
        ? 'Laufzeit nicht installiert'
        : `Fehler: ${diagText(i.ndi.error ?? 'unbekannt')}`;
  if (i.vr) summary['VR-Brillen'] = i.vr.running ? `Server an, ${i.vr.clients} verbunden` : 'Server aus';
  summary['Bildschirme'] = `${i.displays}${i.virtualDisplays ? `, davon ${i.virtualDisplays} virtuell` : ''}`;
  if (i.screenCapture !== 'granted') summary['Bildschirmaufnahme'] = i.screenCapture;
  if (i.rosetta) summary['Rosetta'] = 'Intel-Version auf Apple-Chip (langsamer Start)';

  checks.push(
    r
      ? { name: '3D-Ansicht', ok: r.fps >= 20 || r.fps === 0, detail: r.fps === 0 ? 'pausiert (anderer Reiter oder Fenster verdeckt)' : `${r.fps} fps mit ${r.backend}` }
      : { name: '3D-Ansicht', ok: false, detail: 'keine Meldung vom Fenster in den letzten 30 s' },
  );
  checks.push(
    i.dmxErrors.length
      ? { name: 'DMX-Empfang', ok: false, detail: diagText(i.dmxErrors[i.dmxErrors.length - 1]) }
      : { name: 'DMX-Empfang', ok: true, detail: `${[i.net.artnet && 'Art-Net', i.net.sacn && 'sACN'].filter(Boolean).join(' und ') || 'nichts'} empfangsbereit` },
  );
  checks.push({ name: 'DMX-Signal', ok: i.dmxSources.length > 0, detail: i.dmxSources.length ? `${i.dmxSources.length} Quelle(n) aktiv` : 'gerade keine DMX-Daten' });
  if (i.ndi.started) checks.push({ name: 'NDI-Laufzeit', ok: !!i.ndi.ok, detail: i.ndi.ok ? (ndiVersion(i.ndi.version) ?? 'geladen') : i.ndi.error === 'runtime-missing' ? 'nicht installiert' : diagText(i.ndi.error ?? 'Fehler') });
  for (const [n, w] of (r?.walls ?? []).entries())
    if (w.kind === 'ndi' || w.kind === 'capture') checks.push({ name: `Videowand ${n + 1}`, ok: w.live, detail: wallText(w) });
  if (process.platform === 'darwin') checks.push({ name: 'Bildschirmaufnahme', ok: i.screenCapture === 'granted', detail: i.screenCapture === 'granted' ? 'erlaubt' : `macOS: ${i.screenCapture}` });
  if (i.vr?.error) checks.push({ name: 'VR-Server', ok: false, detail: diagText(i.vr.error) });

  return { summary, checks: checks.slice(0, 20) };
}
