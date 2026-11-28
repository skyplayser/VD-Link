// Tests for the Suite-Diagnose of VD-Link (diagnose/vd.json). No dependencies:
//   node --test --experimental-strip-types electron/diagnose.test.ts
// Covers what SPEC.md asks of every program: file on start, running:false after quit,
// at most 16 KB, nothing from the "never" list, write errors do not disturb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDiag, diagText, sanitizeRenderer, showNet, type DiagInput } from './diagnose-state.ts';
import { startDiagnose } from './suite/diagnose-writer.ts';

const ENV = { home: '/Users/maxmuster', tmp: '/var/folders/ab/xyz123/T', host: 'MAXMUSTERS-MBP.local' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('diagText: user folder, temp, volumes, shares and file URLs are hidden', () => {
  const cases: [string, string][] = [
    ['ENOENT: /Users/maxmuster/Shows/Kunde X/a.vdlink', '/Users/maxmuster'],
    ['open /users/MAXMUSTER/x', 'MAXMUSTER'],
    ['tmp /private/var/folders/ab/xyz123/T/vd-1/x.png', 'xyz123'],
    ['load file:///Users/maxmuster/Gig%20Berlin/a.png failed', 'Gig'],
    ['load file:///Users/other%20person/a.png', 'other'],
    ['read /Volumes/MAX STICK/show.vdlink', 'STICK'],
    ['open /Users/other person/Kunde/a.png', 'person'],
    ['C:\\Users\\PHILIP~1\\AppData\\Local\\Temp\\x', 'PHILIP~1'],
    ['\\\\nas\\Kunden\\show.vdlink', 'Kunden'],
  ];
  for (const [input, secret] of cases) {
    const out = diagText(input, ENV);
    assert.ok(!out.includes(secret), `${input} → ${out}`);
  }
  assert.equal(diagText("ENOENT: no such file, open '/Users/maxmuster/Shows/Kunde X/a.vdlink'", ENV), "ENOENT: no such file, open '~/….vdlink'");
  assert.equal(diagText('at /Applications/VD-Link.app/Contents/Resources/app.asar/dist/main.js:544', ENV), 'at /Applications/VD-Link.app/Contents/Resources/app.asar/dist/main.js:544');
});

test('diagText: e-mail, MAC, IPv6, public IPv4, computer name and keys are hidden; show network stays', () => {
  const out = diagText(
    'mail max@example.com mac a4:83:e7:12:34:56 v6 fe80::1c2b:3a4d and 2001:db8:85a3:0:0:8a2e:370:7334 ' +
      'pub 8.8.8.8 art 2.0.0.1 lan 192.168.1.20 ndi MAXMUSTERS-MBP (VJ-Link) key testtoken0123456789abcdefghijklmnopqrstuv at 14:03:12',
    ENV,
  );
  for (const secret of ['max@example.com', 'a4:83:e7', 'fe80', '2001:db8', '8.8.8.8', 'MAXMUSTERS', 'testtoken']) assert.ok(!out.includes(secret), `${secret} in ${out}`);
  for (const kept of ['2.0.0.1', '192.168.1.20', '(VJ-Link)', '14:03:12']) assert.ok(out.includes(kept), `${kept} missing in ${out}`);
});

test('diagText: IPv4 not inside longer version numbers (Suite template v1.2)', () => {
  assert.equal(diagText('Electron 21.0.13.0.3 and Chrome 140.0.7339.41 from 8.8.8.8', ENV), 'Electron 21.0.13.0.3 and Chrome 140.0.7339.41 from <ip>');
});

test('diagText: only the first line (no stacks), at most 300 characters', () => {
  const e = new Error('boom');
  assert.equal(diagText(e.stack, ENV), 'Error: boom');
  assert.ok(diagText('x'.repeat(1000), ENV).length <= 300);
});

test('showNet: private, Art-Net and link-local yes, public no', () => {
  for (const ip of ['10.0.0.1', '2.0.0.1', '172.16.5.5', '192.168.0.10', '169.254.1.1', '127.0.0.1']) assert.ok(showNet(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '193.168.0.1', 'host.local', '']) assert.ok(!showNet(ip), ip);
});

test('sanitizeRenderer: only known fields, numbers and fixed words', () => {
  const r = sanitizeRenderer({
    backend: 'WebGPU <script>',
    fps: 1e9,
    fixtures: -5,
    project: 'Kunde X Hochzeit',
    walls: [{ kind: 'ndi', live: 'yes', w: 1280, h: 720, name: 'MAXMUSTERS-MBP (Cam)' }, { kind: 'evil' }],
  });
  assert.ok(r);
  assert.equal(r.backend, 'unbekannt');
  assert.equal(r.fps, 1000);
  assert.equal(r.fixtures, 0);
  assert.deepEqual(r.walls, [
    { kind: 'ndi', live: false, w: 1280, h: 720 },
    { kind: 'test', live: false, w: 0, h: 0 },
  ]);
  assert.ok(!JSON.stringify(r).includes('Kunde') && !JSON.stringify(r).includes('MAXMUSTERS'));
  assert.equal(sanitizeRenderer('x'), null);
});

function input(over: Partial<DiagInput> = {}): DiagInput {
  const now = Date.now();
  return {
    renderer: { backend: 'WebGPU', fps: 60, fixtures: 50, types: 1, universes: 2, walls: [{ kind: 'ndi', live: true, w: 1280, h: 720 }, { kind: 'test', live: false, w: 0, h: 0 }], at: now },
    now,
    net: { artnet: true, sacn: true, universes: 8 },
    // merger.info() also carries the console's free-text name – it must not reach the file.
    dmxSources: [
      { proto: 'artnet', address: '2.0.0.1', vdUniverse: 1, fps: 44, name: 'Max Mustermanns grandMA' } as DiagInput['dmxSources'][number],
      { proto: 'sacn', address: '84.12.3.4', vdUniverse: 2, fps: 30 },
    ],
    dmxErrors: [],
    ndi: { started: true, ok: true, version: 'NDI 6.3.2.0' },
    vr: { running: true, clients: 1 },
    virtualDisplays: 1,
    displays: 3,
    screenCapture: 'granted',
    rosetta: false,
    ...over,
  };
}

test('buildDiag: useful summary and checks, no names, no public addresses', () => {
  const d = buildDiag(input());
  assert.equal(d.summary['3D-Ansicht'], 'WebGPU, 60 fps');
  assert.equal(d.summary['Videowände'], '2: NDI live 1280×720, Testbild');
  assert.match(d.summary['DMX-Quellen']!, /Art-Net von 2\.0\.0\.1 → U1 \(44\/s\)/);
  assert.match(d.summary['DMX-Quellen']!, /sACN → U2/);
  assert.equal(d.summary['NDI'], 'Laufzeit NDI 6.3.2');
  assert.equal(d.summary['VR-Brillen'], 'Server an, 1 verbunden');
  const text = JSON.stringify(d);
  for (const secret of ['Mustermann', '84.12.3.4']) assert.ok(!text.includes(secret), secret);
  assert.ok(Object.keys(d.summary).length <= 20 && d.checks.length <= 20);
  assert.ok(d.checks.find((c) => c.name === 'Videowand 1')?.ok);
});

test('buildDiag: problems show up as failed checks', () => {
  const d = buildDiag(
    input({
      renderer: { backend: 'WebGL2', fps: 9, fixtures: 0, types: 0, universes: 0, walls: [{ kind: 'capture', live: false, w: 0, h: 0 }], at: Date.now() },
      dmxSources: [],
      dmxErrors: ['Error: bind EADDRINUSE 0.0.0.0:6454'],
      ndi: { started: true, ok: false, error: 'runtime-missing' },
      screenCapture: 'denied',
    }),
  );
  const failed = d.checks.filter((c) => !c.ok).map((c) => c.name);
  for (const n of ['3D-Ansicht', 'DMX-Empfang', 'DMX-Signal', 'NDI-Laufzeit', 'Videowand 1']) assert.ok(failed.includes(n), n);
  assert.equal(d.summary['NDI'], 'Laufzeit nicht installiert');
  assert.equal(d.summary['Projekt'], 'kein Projekt offen');
});

test('buildDiag: NDI not used and renderer silent', () => {
  const d = buildDiag(input({ ndi: { started: false }, renderer: null, vr: null }));
  assert.equal(d.summary['NDI'], 'nicht benutzt seit Start');
  assert.equal(d.summary['3D-Ansicht'], 'noch keine Meldung');
  assert.ok(!d.checks.some((c) => c.name === 'NDI-Laufzeit'));
  assert.ok(!('VR-Brillen' in d.summary));
});

test('writer: file on start, running:false after stop, at most 16 KB', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-diag-'));
  const file = path.join(dir, 'diagnose', 'vd.json');
  const w = startDiagnose({ id: 'vd', app: 'VD-Link', version: '0.0.0-test', dir });
  await sleep(1200);
  const first = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(first.suite, 'diagnose');
  assert.equal(first.v, 1);
  assert.equal(first.id, 'vd');
  assert.equal(first.running, true);
  w.report(buildDiag(input()));
  for (let i = 0; i < 100; i++) w.error(diagText(`Fenster: ${'langer Fehlertext '.repeat(30)} ${i}`));
  w.stop();
  const last = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(last.running, false);
  assert.ok(fs.statSync(file).size <= 16 * 1024);
  assert.ok(last.errors.length <= 20);
  assert.equal(last.summary['3D-Ansicht'], 'WebGPU, 60 fps');
  assert.ok(!fs.existsSync(file + '.tmp'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('writer: without a Link-Suite folder nothing is created (Suite template v1.2)', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-diag-'));
  const dir = path.join(parent, 'Link-Suite');
  const w = startDiagnose({ id: 'vd', app: 'VD-Link', version: '0.0.0-test', dir });
  w.report(buildDiag(input()));
  await sleep(1200);
  w.stop();
  assert.ok(!fs.existsSync(dir));
  fs.rmSync(parent, { recursive: true, force: true });
});

test('writer: summary survives its filter (NDI version is no IP)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-diag-'));
  const w = startDiagnose({ id: 'vd', app: 'VD-Link', version: '0.0.0-test', dir });
  w.report(buildDiag(input()));
  w.stop();
  const d = JSON.parse(fs.readFileSync(path.join(dir, 'diagnose', 'vd.json'), 'utf8'));
  assert.equal(d.summary['NDI'], 'Laufzeit NDI 6.3.2');
  assert.match(d.summary['DMX-Quellen'], /Art-Net von 2\.0\.0\.1/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('writer: an unwritable folder does not disturb', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-diag-'));
  fs.writeFileSync(path.join(dir, 'diagnose'), 'a file where the folder should be');
  const w = startDiagnose({ id: 'vd', app: 'VD-Link', version: '0.0.0-test', dir });
  w.report({ summary: { a: 'b' } });
  w.error('x');
  await sleep(1200);
  assert.doesNotThrow(() => w.stop());
  fs.rmSync(dir, { recursive: true, force: true });
});
