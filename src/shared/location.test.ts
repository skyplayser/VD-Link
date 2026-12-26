// Lamps on trusses: linked by truss id, repair of older locations (support case 12/2026:
// "lamps fall off another truss when I add lamps – only with duplicated trusses").
//   node --test --experimental-strip-types src/shared/location.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lampsOn, linkTrussLamps, normalizeLocation, trussDistance, uniqueName, type LocObject, type V3 } from './location.ts';

const truss = (id: string, name: string, pos: V3, extra: Partial<LocObject> = {}): LocObject => ({ id, type: 'truss', name, pos, rot: [0, 0, 0], size: [6, 0.3, 0.3], material: 'metal', ...extra });
const lamp = (id: string, group: string, pos: V3, extra: Partial<LocObject> = {}): LocObject => ({
  id,
  type: 'fixture',
  name: id,
  group,
  pos,
  rot: [0, 0, 0],
  size: [0.4, 0.5, 0.4],
  material: 'darkgrey',
  fixture: { id: 'x', mode: 0, mount: 'hang' },
  ...extra,
});

/** What the builder saved before the fix: the same truss duplicated twice → two "Truss 1 +". */
function oldDuplicatedFile() {
  return {
    format: 'vd-link-location',
    version: 1,
    name: 'Club',
    kind: 'indoor',
    objects: [
      truss('t1', 'Truss 1', [0, 5, 0]),
      truss('t2', 'Truss 1 +', [1, 5, 4]),
      truss('t3', 'Truss 1 +', [1, 5, 8]),
      lamp('a1', 'Truss 1 +', [-1, 5, 4]),
      lamp('a2', 'Truss 1 +', [2, 5, 4]),
      lamp('b1', 'Truss 1 +', [0, 5, 8]),
      lamp('b2', 'Truss 1 +', [3, 5, 8]),
      lamp('c1', 'Truss 1', [0, 5, 0]),
    ],
  };
}

test('old file: lamps of two same-named trusses get separated by position', () => {
  const loc = normalizeLocation(oldDuplicatedFile());
  const byId = (id: string) => loc.objects.find((o) => o.id === id)!;
  assert.equal(byId('t2').name, 'Truss 1 +');
  assert.equal(byId('t3').name, 'Truss 1 + 2');
  assert.deepEqual(lampsOn(loc.objects, byId('t2')).map((o) => o.id), ['a1', 'a2']);
  assert.deepEqual(lampsOn(loc.objects, byId('t3')).map((o) => o.id), ['b1', 'b2']);
  assert.deepEqual(lampsOn(loc.objects, byId('t1')).map((o) => o.id), ['c1']);
  // The patch list shows the (now unique) truss name.
  assert.equal(byId('b1').group, 'Truss 1 + 2');
});

test('spreading lamps on one copy keeps the other copy\'s lamps (the reported bug)', () => {
  const loc = normalizeLocation(oldDuplicatedFile());
  const t3 = loc.objects.find((o) => o.id === 't3')!;
  // Same as LocationBuilder.spreadLamps: drop this truss's lamps, add new ones.
  const old = new Set(lampsOn(loc.objects, t3));
  loc.objects = loc.objects.filter((o) => !old.has(o));
  loc.objects.push(lamp('n1', t3.name, [0, 5, 8], { on: t3.id }), lamp('n2', t3.name, [2, 5, 8], { on: t3.id }));
  const t2 = loc.objects.find((o) => o.id === 't2')!;
  assert.deepEqual(lampsOn(loc.objects, t2).map((o) => o.id), ['a1', 'a2']);
  assert.deepEqual(lampsOn(loc.objects, t3).map((o) => o.id), ['n1', 'n2']);
});

test('save and load keep the links (and a second load changes nothing)', () => {
  const loc = normalizeLocation(oldDuplicatedFile());
  const again = normalizeLocation(JSON.parse(JSON.stringify(loc)));
  assert.deepEqual(again.objects, loc.objects);
  assert.equal(linkTrussLamps(again.objects), false);
});

test('renaming a truss: its lamps follow, another truss is not affected', () => {
  const objects = [truss('t1', 'Front', [0, 5, 0]), truss('t2', 'Back', [0, 5, 6]), lamp('l1', 'Front', [0, 5, 0]), lamp('l2', 'Back', [0, 5, 6])];
  linkTrussLamps(objects);
  objects[0]!.name = 'Mitte';
  linkTrussLamps(objects);
  assert.equal(objects[2]!.group, 'Mitte');
  assert.equal(objects[3]!.group, 'Back');
  assert.equal(objects[2]!.on, 't1');
});

test('deleting a truss frees its lamps; standing lamps and plain groups stay as they are', () => {
  const objects = [truss('t1', 'Front', [0, 5, 0]), lamp('l1', 'Front', [0, 5, 0]), lamp('s1', 'Front', [0, 0, 2], { fixture: { id: 'x', mode: 0, mount: 'floor' } }), lamp('g1', 'Seiten', [5, 3, 0])];
  linkTrussLamps(objects);
  assert.equal(objects[1]!.on, 't1');
  assert.equal(objects[2]!.on, undefined);
  assert.equal(objects[3]!.on, undefined);
  const rest = objects.filter((o) => o.id !== 't1');
  linkTrussLamps(rest);
  assert.equal(rest[0]!.on, undefined);
  assert.equal(rest[0]!.group, 'Front');
});

test('duplicate object ids are repaired', () => {
  const objects = [truss('t1', 'A', [0, 5, 0]), truss('t1', 'B', [0, 5, 6])];
  assert.equal(linkTrussLamps(objects), true);
  assert.notEqual(objects[0]!.id, objects[1]!.id);
});

test('uniqueName and distance to straight and round trusses', () => {
  const objects = [truss('t1', 'Truss 1 +', [0, 5, 0]), truss('t2', 'Truss 1 + 2', [0, 5, 0])];
  assert.equal(uniqueName(objects, 'Truss 1 +'), 'Truss 1 + 3');
  assert.equal(uniqueName(objects, 'Truss 2'), 'Truss 2');
  assert.equal(uniqueName(objects, 'Truss 1 +', objects[0]), 'Truss 1 +');
  const straight = truss('s', 'S', [0, 5, 0], { rot: [0, 90, 0] });
  assert.ok(trussDistance(straight, [0, 5, 2.5]) < 1e-6);
  assert.ok(Math.abs(trussDistance(straight, [1, 5, 0]) - 1) < 1e-6);
  const ring = truss('r', 'R', [0, 5, 0], { size: [4, 0.3, 4], arc: { angle: 360, thickness: 0 } });
  assert.ok(trussDistance(ring, [2, 5, 0]) < 0.05);
  assert.ok(trussDistance(ring, [0, 5, 0]) > 1.9);
});
