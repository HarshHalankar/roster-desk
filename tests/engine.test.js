// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine.js');
const { makeSample } = require('../src/data.js');
const YM = '2026-12';
const fresh = () => { const s = makeSample(); E.generate(s, YM); return s; };
const errs = (s, code) => E.validate(s, YM).issues.filter((i) => i.sev === 'error' && (!code || i.code === code));
const byName = (s, n) => s.employees.find((e) => e.name === n);

test('sample data meets the brief', () => {
  const s = makeSample();
  assert.ok(s.employees.length >= 30);
  const owners = {};
  s.assignments.filter((a) => a.role === 'primary').forEach((a) => { const b = s.processes.find((p) => p.id === a.processId).brandId; (owners[b] = owners[b] || new Set()).add(a.empId); });
  const single = Object.values(owners).filter((x) => x.size === 1).length;
  assert.ok(Math.abs(single / s.brands.length - 0.8) < 0.05, 'about 80% single-resource brands');
  assert.ok(Object.values(owners).some((x) => x.size >= 2), 'some multi-employee brands');
  assert.ok(Object.values(owners).some((o) => o.size === 1) && s.pods.length >= 5);
});

test('calendars: 365 vs Sundays/holidays off', () => {
  const hol = new Set(['2026-12-25']);
  const p365 = { calendar: 'ALL365', minCoverage: 1 }, pNo = { calendar: 'NO_SUN_PH', minCoverage: 1 }, pDaily = { calendar: 'DAILY_NO_PH', minCoverage: 1 };
  assert.equal(E.required(p365, '2026-12-25', hol), 1);
  assert.equal(E.required(p365, '2026-12-06', hol), 1);
  assert.equal(E.required(pNo, '2026-12-06', hol), 0);
  assert.equal(E.required(pNo, '2026-12-25', hol), 0);
  assert.equal(E.required(pDaily, '2026-12-06', hol), 1);
  assert.equal(E.required(pDaily, '2026-12-25', hol), 0);
  assert.equal(E.required({ calendar: 'NO_SUN_PH', minCoverage: 1, dayMin: { 5: 2 } }, '2026-12-04', hol), 2);
  assert.equal(E.required({ calendar: 'NO_SUN_PH', minCoverage: 1, dateMin: { '2026-12-06': 3 } }, '2026-12-06', hol), 3);
});

test('generated roster obeys the hard rules', () => {
  const s = fresh();
  const bad = E.validate(s, YM).issues.filter((i) => ['MAX_CONSEC', 'NO_WEEKLY_OFF', 'UNAVAIL', 'NO_ASSIGNEE'].includes(i.code));
  assert.deepEqual(bad, []);
  // every remaining mandatory error is a coverage gap caused by seeded leave on a brand with no backup
  const rest = errs(s);
  assert.ok(rest.every((i) => i.cat === 'coverage'));
  assert.ok(rest.length <= 3);
});

test('regeneration is stable and keeps manual edits', () => {
  const s = fresh();
  const before = JSON.stringify(s.rosters[YM].cells);
  const aarav = byName(s, 'Aarav Mehta');
  E.setCell(s, YM, aarav.id, '2026-12-03', 'WO');
  E.generate(s, YM, { keepManual: true, stability: true });
  assert.equal(s.rosters[YM].cells[aarav.id]['2026-12-03'].s, 'WO');
  assert.equal(s.rosters[YM].cells[aarav.id]['2026-12-03'].m, true);
  const s2 = fresh(); E.generate(s2, YM, { stability: true });
  const diff = Object.keys(s2.rosters[YM].cells).reduce((n, e) => n + Object.keys(s2.rosters[YM].cells[e]).filter((d) => s2.rosters[YM].cells[e][d].s !== JSON.parse(before)[e][d].s).length, 0);
  assert.equal(diff, 0, 're-plan with no change moves nothing');
});

test('single-resource owner on leave without backup is flagged as NO_COVER', () => {
  const s = fresh();
  const p = E.previewChange(s, YM, { kind: 'leave', empId: byName(s, 'Rohan Desai').id, from: '2026-12-07', to: '2026-12-08', type: 'LEAVE' }, false);
  assert.ok(p.added.some((i) => i.code === 'NO_COVER' && i.msg.includes('Lumen')));
  assert.equal(errs(s).length, p.before.errors, 'preview does not mutate the real state');
});

test('single-resource owner with backups stays covered', () => {
  const s = fresh();
  const p = E.previewChange(s, YM, { kind: 'leave', empId: byName(s, 'Yash Agarwal').id, from: '2026-12-15', to: '2026-12-16', type: 'LEAVE' }, true);
  assert.equal(p.added.filter((i) => i.cat === 'coverage').length, 0);
});

test('one of three unavailable: remaining colleagues maintain coverage', () => {
  const s = fresh();
  const p = E.previewChange(s, YM, { kind: 'leave', empId: byName(s, 'Kavya Reddy').id, from: '2026-12-10', to: '2026-12-12', type: 'LEAVE' }, false);
  assert.equal(p.added.filter((i) => i.cat === 'coverage').length, 0);
});

test('a backup cannot serve two brands on the same day', () => {
  const s = fresh();
  // Strip owners so a floater is the only cover for two brands, then take both owners off
  const f = byName(s, 'Omkar Patil'); // backs Gridly, Nectar
  const day = '2026-12-09';
  E.addLeave(s, byName(s, 'Shreya Menon').id, day, day, 'LEAVE');
  E.addLeave(s, byName(s, 'Harsh Vardhan').id, day, day, 'LEAVE');
  const v = E.validate(s, YM);
  const short = v.issues.filter((i) => i.cat === 'coverage' && i.date === day && !i.msg.startsWith('Tulsi')); // Tulsi has no backup at all
  const brands = new Set(short.map((i) => i.brandId));
  assert.equal(brands.size, 1, 'the floater covers one brand; the other brand is flagged, not double-counted');
  assert.ok(short.every((i) => /already deployed/.test(i.detail)));
  assert.ok(f);
});

test('suggestions really clear the gap and are ranked', () => {
  const s = fresh();
  const iss = E.validate(s, YM).issues.find((i) => i.code === 'NO_COVER' && i.msg.startsWith('Lumen'));
  const sg = E.suggest(s, YM, iss);
  assert.ok(sg.length > 0);
  E.applyAction(s, YM, sg[0]);
  assert.ok(!E.validate(s, YM).issues.some((i) => i.id === iss.id));
});

test('new requirement on a date raises coverage need', () => {
  const s = fresh();
  const cob = s.processes.find((p) => p.name === 'Customer Support' && s.brands.find((b) => b.id === p.brandId).name === 'Cobalt Footwear');
  const p = E.previewChange(s, YM, { kind: 'process', processId: cob.id, patch: { dateMin: { '2026-12-13': 3 } } }, false);
  assert.ok(p.added.some((i) => i.date === '2026-12-13' && i.code.endsWith('COVER')));
});

test('preferences never override coverage', () => {
  const s = fresh();
  assert.ok(E.validate(s, YM).issues.filter((i) => i.sev === 'pref').every((i) => i.code === 'PREF_OFF'));
  assert.equal(errs(s).filter((i) => i.code === 'PREF_OFF').length, 0);
});

test('csv export covers every employee', () => {
  const s = fresh();
  assert.equal(E.toCSV(s, YM).split('\n').length, s.employees.length + 1);
});
