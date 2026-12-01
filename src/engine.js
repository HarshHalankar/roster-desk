/* Roster Desk scheduling engine.
 * Pure JS, no DOM. Works in the browser (window.Engine) and in Node (require).
 *
 * Concepts
 *  - A process (e.g. "Aurora · CS") has an OPERATING CALENDAR and a required headcount per day.
 *  - An employee is assigned to processes as PRIMARY (dedicated owner) or BACKUP (cover only).
 *  - A roster cell is the employee's own day: W (working), WO (weekly off), PH (holiday off).
 *    Leave (L) and comp-off (CO) are overlays taken from the leaves table.
 *  - Coverage for a process on a day = primary owners working + backups deployed.
 *    A backup can be deployed to only one brand per day (see evalDay).
 */
(function (root) {
  'use strict';

  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const SHIFTS = {
    MOR: { label: 'Morning 06–14', s: 6, e: 14 },
    GEN: { label: 'General 09–18', s: 9, e: 18 },
    EVE: { label: 'Evening 14–22', s: 14, e: 22 },
    NIGHT: { label: 'Night 22–06', s: 22, e: 30 },
  };
  const CALENDARS = {
    ALL365: { label: '365 days (Sundays & holidays included)', closedDow: [], phClosed: false },
    DAILY_NO_PH: { label: 'Every day except public holidays', closedDow: [], phClosed: true },
    NO_SUN_PH: { label: 'Mon–Sat, Sundays & holidays off', closedDow: [0], phClosed: true },
    NO_SUN: { label: 'Mon–Sat incl. holidays, Sundays off', closedDow: [0], phClosed: false },
    WEEKDAYS: { label: 'Mon–Fri, holidays off', closedDow: [0, 6], phClosed: true },
  };
  const REASON = { WO: 'weekly off', PH: 'public holiday off', L: 'on leave', CO: 'comp-off' };
  const DEFAULT_SETTINGS = { maxConsecutive: 6, restExemption: 2 };

  /* ---------- dates ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fmt = (dt) => dt.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
  const dow = (s) => parse(s).getUTCDay();
  function monthDays(ym) {
    const [y, m] = ym.split('-').map(Number);
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`);
  }
  function weekChunks(days) {
    const out = []; let cur = [];
    for (const d of days) { if (dow(d) === 1 && cur.length) { out.push(cur); cur = []; } cur.push(d); }
    if (cur.length) out.push(cur);
    return out;
  }
  function rangeDates(from, to) {
    const out = []; let d = from; let guard = 0;
    while (d <= to && guard++ < 400) { out.push(d); d = addDays(d, 1); }
    return out;
  }
  const shortDate = (s) => `${DOW[dow(s)]} ${Number(s.slice(8))} ${parse(s).toLocaleString('en', { month: 'short', timeZone: 'UTC' })}`;
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  let uidN = 0;
  const uid = (p) => `${p}${Date.now().toString(36)}${(uidN++).toString(36)}`;
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ---------- process rules ---------- */
  function calOf(p) {
    if (p.calendar === 'CUSTOM') return { closedDow: p.closedDow || [], phClosed: !!p.phClosed };
    return CALENDARS[p.calendar] || CALENDARS.NO_SUN_PH;
  }
  function operates(p, d, hol) {
    const c = calOf(p);
    if (c.closedDow.includes(dow(d))) return false;
    if (c.phClosed && hol.has(d)) return false;
    return true;
  }
  /** Required headcount for a process on a date (0 when the process is closed). */
  function required(p, d, hol) {
    if (p.dateMin && p.dateMin[d] != null) return Number(p.dateMin[d]);
    if (!operates(p, d, hol)) return 0;
    const w = dow(d);
    if (p.dayMin && p.dayMin[w] != null) return Number(p.dayMin[w]);
    return p.minCoverage == null ? 1 : Number(p.minCoverage);
  }
  function shiftsOverlap(a, b) {
    const A = SHIFTS[a] || SHIFTS.GEN, B = SHIFTS[b] || SHIFTS.GEN;
    for (const off of [-24, 0, 24]) if (A.s < B.e + off && B.s + off < A.e) return true;
    return false;
  }

  /* ---------- context ---------- */
  function buildCtx(state, ym) {
    const days = monthDays(ym);
    const hol = new Set(state.holidays.map((h) => h.date));
    const emp = {}, proc = {}, brand = {}, pod = {};
    state.employees.forEach((e) => (emp[e.id] = e));
    state.processes.forEach((p) => (proc[p.id] = p));
    state.brands.forEach((b) => (brand[b.id] = b));
    state.pods.forEach((p) => (pod[p.id] = p));
    const prim = {}, back = {}, empPrim = {}, empBack = {};
    state.processes.forEach((p) => { prim[p.id] = []; back[p.id] = []; });
    state.employees.forEach((e) => { empPrim[e.id] = []; empBack[e.id] = []; });
    state.assignments.forEach((a) => {
      if (!emp[a.empId] || !proc[a.processId]) return;
      const [pl, el] = a.role === 'backup' ? [back, empBack] : [prim, empPrim];
      if (!pl[a.processId].includes(a.empId)) pl[a.processId].push(a.empId);
      if (!el[a.empId].includes(a.processId)) el[a.empId].push(a.processId);
    });
    const req = {};
    state.processes.forEach((p) => { req[p.id] = {}; days.forEach((d) => (req[p.id][d] = required(p, d, hol))); });
    const leave = {};
    state.leaves.forEach((l) => { (leave[l.empId] = leave[l.empId] || {})[l.date] = l.type; });
    const covers = {};
    (state.covers || []).forEach((c) => { if (c.date.startsWith(ym)) (covers[c.date] = covers[c.date] || []).push(c); });
    return {
      ym, days, hol, emp, proc, brand, pod, prim, back, empPrim, empBack, req, leave, covers,
      emps: state.employees, procs: state.processes, chunks: weekChunks(days),
      settings: Object.assign({}, DEFAULT_SETTINGS, state.settings || {}),
    };
  }
  /** Does any process owned by this employee operate that day? Employees with no primary process follow Mon–Sat, holidays off. */
  function empOps(ctx, e, d) {
    let ps = ctx.empPrim[e.id];
    if (!ps.length) ps = ctx.empBack[e.id]; // floaters follow the processes they back up
    if (!ps.length) return dow(d) !== 0 && !ctx.hol.has(d); // pure office role: Mon–Sat, holidays off
    return ps.some((pid) => ctx.req[pid][d] > 0);
  }
  /** Automatic (non-editable) off day: PH when the day is a holiday, otherwise WO. null when the employee should work. */
  function baseOff(ctx, e, d) {
    if (!empOps(ctx, e, d) || (e.unavailDow || []).includes(dow(d))) return ctx.hol.has(d) ? 'PH' : 'WO';
    return null;
  }
  function cellOf(ctx, ro, eid, d) {
    const lv = ctx.leave[eid] && ctx.leave[eid][d];
    if (lv) return { s: lv === 'COMPOFF' ? 'CO' : 'L' };
    const c = ro && ro.cells && ro.cells[eid] && ro.cells[eid][d];
    if (c) return c;
    const b = baseOff(ctx, ctx.emp[eid], d);
    return { s: b || 'W', a: !!b, u: true };
  }

  /* ---------- coverage on one day ---------- */
  function backupEligible(ctx, eid, pid, d, isW) {
    const p = ctx.proc[pid];
    for (const q of ctx.empPrim[eid]) {
      const qp = ctx.proc[q];
      if (qp.brandId === p.brandId) continue;
      if (ctx.req[q][d] > 0 && shiftsOverlap(qp.shift, p.shift)) return false;
    }
    return true;
  }
  /**
   * Resolve coverage for every process on date d.
   * Primary owners count directly. Manual covers count next. Remaining gaps are filled from working backups,
   * most-constrained process first; a backup may serve several processes of ONE brand but never two brands in a day.
   */
  function evalDay(ctx, d, isW) {
    const res = {}; const dep = {};
    for (const p of ctx.procs) {
      const r = ctx.req[p.id][d];
      if (!r) continue;
      const primary = ctx.prim[p.id].filter(isW);
      res[p.id] = { req: r, primary, deployed: [], cover: [], have: primary.length, busy: [] };
    }
    for (const c of ctx.covers[d] || []) {
      const x = res[c.processId];
      if (!x || !isW(c.empId) || x.primary.includes(c.empId) || x.deployed.includes(c.empId)) continue;
      x.deployed.push(c.empId); x.cover.push(c.empId); x.have++; dep[c.empId] = ctx.proc[c.processId].brandId;
    }
    const needy = Object.keys(res).filter((id) => res[id].have < res[id].req);
    const cands = {};
    for (const id of needy) {
      cands[id] = ctx.back[id].filter((e) => isW(e) && !res[id].primary.includes(e) && !res[id].deployed.includes(e) && backupEligible(ctx, e, id, d, isW));
    }
    needy.sort((a, b) => cands[a].length - cands[b].length || (a < b ? -1 : 1));
    for (const id of needy) {
      const x = res[id]; const b = ctx.proc[id].brandId;
      while (x.have < x.req) {
        const free = cands[id].filter((e) => !x.deployed.includes(e) && (dep[e] === undefined || dep[e] === b));
        if (!free.length) break;
        free.sort((p, q) => (dep[p] === b ? -1 : 0) - (dep[q] === b ? -1 : 0) || ctx.empBack[p].length - ctx.empBack[q].length || (p < q ? -1 : 1));
        x.deployed.push(free[0]); x.have++; dep[free[0]] = b;
      }
      x.busy = cands[id].filter((e) => !x.deployed.includes(e));
    }
    let shortage = 0;
    for (const id in res) shortage += Math.max(0, res[id].req - res[id].have);
    return { res, shortage };
  }
  /** Coverage for the whole month: byDate[date][processId] = {req, primary, deployed, have, off:[{id,s}]} */
  function computeCoverage(ctx, ro) {
    const byDate = {};
    for (const d of ctx.days) {
      const isW = (eid) => cellOf(ctx, ro, eid, d).s === 'W';
      const { res } = evalDay(ctx, d, isW);
      for (const pid in res) {
        const off = [];
        for (const eid of ctx.prim[pid].concat(ctx.back[pid])) {
          const c = cellOf(ctx, ro, eid, d);
          if (c.s !== 'W') off.push({ id: eid, s: c.s, role: ctx.prim[pid].includes(eid) ? 'primary' : 'backup' });
        }
        res[pid].off = off;
      }
      byDate[d] = res;
    }
    return byDate;
  }

  /* ---------- generator ---------- */
  function generate(state, ym, opts) {
    opts = Object.assign({ keepManual: true, stability: true }, opts || {});
    const ctx = buildCtx(state, ym);
    const prev = state.rosters[ym];
    const maxRun = ctx.settings.maxConsecutive;
    const grid = {};
    for (const e of ctx.emps) {
      grid[e.id] = {};
      for (const d of ctx.days) {
        const old = prev && prev.cells && prev.cells[e.id] && prev.cells[e.id][d];
        if (opts.keepManual && old && old.m) { grid[e.id][d] = { s: old.s, m: true }; continue; }
        const b = baseOff(ctx, e, d);
        grid[e.id][d] = { s: b || 'W', a: !!b };
      }
    }
    const ro = { cells: grid };
    const leaveOn = (eid, d) => !!(ctx.leave[eid] && ctx.leave[eid][d]);
    const isWd = (eid, d) => cellOf(ctx, ro, eid, d).s === 'W';
    const dayEval = (d, offEmp) => evalDay(ctx, d, (eid) => (eid === offEmp ? false : isWd(eid, d))).shortage;
    const baseCache = {};
    const baseShort = (d) => (baseCache[d] === undefined ? (baseCache[d] = dayEval(d)) : baseCache[d]);
    const runBefore = (eid, d) => { let r = 0; for (let i = ctx.days.indexOf(d) - 1; i >= 0 && isWd(eid, ctx.days[i]); i--) r++; return r; };
    const weekendTally = {}; ctx.emps.forEach((e) => (weekendTally[e.id] = 0));
    const podOff = {};
    const lastDow = {};

    const needsWO = (e, chunk) => {
      if (chunk.length < 5) return false;
      let wo = 0, rest = 0;
      for (const d of chunk) { const c = cellOf(ctx, ro, e.id, d); if (c.s === 'WO') wo++; if (c.s !== 'W') rest++; }
      return wo === 0 && rest < ctx.settings.restExemption;
    };
    const spare = (e, d) => {
      let m = 3;
      for (const pid of ctx.empPrim[e.id].concat(ctx.empBack[e.id])) {
        const r = ctx.req[pid][d]; if (!r) continue;
        let n = 0; for (const x of ctx.prim[pid].concat(ctx.back[pid])) if (x !== e.id && isWd(x, d)) n++;
        m = Math.min(m, n - r);
      }
      return Math.max(-3, m);
    };
    const candidatesFor = (e, chunk) => {
      const out = [];
      for (const d of chunk) {
        const c = grid[e.id][d];
        if (c.s !== 'W' || c.m || leaveOn(e.id, d)) continue;
        const delta = dayEval(d, e.id) - baseShort(d);
        const runOk = runBefore(e.id, d) <= maxRun;
        let score = (delta <= 0 ? 100 : -delta * 100) + (runOk ? 0 : -60);
        score += spare(e, d) * 5;
        if ((e.prefOff || []).includes(dow(d))) score += 30;
        if (opts.stability && prev && prev.cells && prev.cells[e.id] && prev.cells[e.id][d] && prev.cells[e.id][d].s === 'WO' && !prev.cells[e.id][d].a) score += 25;
        if (lastDow[e.id] === dow(d)) score += 4;
        if (dow(d) === 0 || dow(d) === 6) score -= 3 * weekendTally[e.id];
        score -= 2 * ((podOff[d] && podOff[d][e.podId]) || 0);
        score += hash(e.id + d) * 0.5;
        out.push({ d, delta, runOk, ok: delta <= 0 && runOk, score });
      }
      return out;
    };
    const assignWO = (e, d, forced) => {
      grid[e.id][d] = { s: 'WO', a: false, f: forced || undefined };
      delete baseCache[d];
      if (dow(d) === 0 || dow(d) === 6) weekendTally[e.id]++;
      (podOff[d] = podOff[d] || {})[e.podId] = ((podOff[d] || {})[e.podId] || 0) + 1;
      lastDow[e.id] = dow(d);
    };

    for (const chunk of ctx.chunks) {
      const needy = ctx.emps.filter((e) => needsWO(e, chunk));
      if (opts.stability && prev && prev.cells) {
        for (const e of needy.slice()) {
          const old = chunk.find((d) => prev.cells[e.id] && prev.cells[e.id][d] && prev.cells[e.id][d].s === 'WO' && !prev.cells[e.id][d].a);
          if (!old) continue;
          const c = candidatesFor(e, chunk).find((x) => x.d === old);
          if (c && c.ok) { assignWO(e, old); needy.splice(needy.indexOf(e), 1); }
        }
      }
      while (needy.length) {
        let pick = null;
        for (const e of needy) {
          const cands = candidatesFor(e, chunk);
          const feas = cands.filter((c) => c.ok);
          const key = cands.length === 0 ? 2000 : feas.length === 0 ? 1000 : feas.length;
          if (!pick || key < pick.key || (key === pick.key && e.id < pick.e.id)) pick = { e, cands, feas, key };
        }
        needy.splice(needy.indexOf(pick.e), 1);
        if (!pick.cands.length) continue; // nothing assignable this week (all leave / manual)
        const pool = pick.feas.length ? pick.feas : pick.cands.slice().sort((a, b) => a.delta - b.delta || b.score - a.score);
        const best = pick.feas.length ? pool.sort((a, b) => b.score - a.score)[0] : pool[0];
        assignWO(pick.e, best.d, !pick.feas.length);
      }
    }

    // enforce the consecutive-working-days limit (month tails and leave-driven runs)
    for (const e of ctx.emps) {
      let run = 0;
      for (let i = 0; i < ctx.days.length; i++) {
        run = isWd(e.id, ctx.days[i]) ? run + 1 : 0;
        if (run > maxRun) {
          const cands = candidatesFor(e, ctx.days.slice(Math.max(0, i - maxRun), i + 1)).filter((c) => c.runOk || true);
          if (!cands.length) continue;
          cands.sort((a, b) => a.delta - b.delta || b.score - a.score);
          assignWO(e, cands[0].d, cands[0].delta > 0);
          run = i - ctx.days.indexOf(cands[0].d);
        }
      }
    }

    // repair: swap automatic weekly offs to remove remaining shortages
    const runsOk = (eid) => { let r = 0; for (const d of ctx.days) { r = isWd(eid, d) ? r + 1 : 0; if (r > maxRun) return false; } return true; };
    for (let iter = 0; iter < 4; iter++) {
      let changed = false;
      for (const d of ctx.days) {
        const ev = evalDay(ctx, d, (eid) => isWd(eid, d));
        for (const pid in ev.res) {
          if (ev.res[pid].have >= ev.res[pid].req) continue;
          const chunk = ctx.chunks.find((c) => c.includes(d));
          const pool = ctx.prim[pid].concat(ctx.back[pid]);
          let done = false;
          for (const eid of pool) {
            const c = grid[eid][d];
            if (c.s !== 'WO' || c.m || c.a || leaveOn(eid, d)) continue;
            const e = ctx.emp[eid];
            for (const d2 of chunk) {
              if (d2 === d) continue;
              const c2 = grid[eid][d2];
              if (c2.s !== 'W' || c2.m || leaveOn(eid, d2)) continue;
              const before = baseShort(d) + baseShort(d2);
              grid[eid][d] = { s: 'W', a: false }; grid[eid][d2] = { s: 'WO', a: false };
              delete baseCache[d]; delete baseCache[d2];
              const after = baseShort(d) + baseShort(d2);
              if (after < before && runsOk(eid)) { done = true; changed = true; break; }
              grid[eid][d] = c; grid[eid][d2] = c2; delete baseCache[d]; delete baseCache[d2];
            }
            if (done) break;
          }
        }
      }
      if (!changed) break;
    }

    const status = prev ? prev.status : 'draft';
    state.rosters[ym] = Object.assign({}, prev || {}, {
      cells: grid, generatedAt: Date.now(), status: status === 'published' ? 'published' : 'draft',
      approvals: status === 'published' ? (prev.approvals || {}) : {}, log: (prev && prev.log) || [],
      stale: false,
    });
    state.rosters[ym].log.push({ t: Date.now(), msg: prev ? `Roster re-planned (${opts.stability ? 'stable' : 'fresh'}, manual edits ${opts.keepManual ? 'kept' : 'discarded'})` : 'Roster generated' });
    return validate(state, ym).summary;
  }

  /* ---------- validation ---------- */
  function validate(state, ym) {
    const ctx = buildCtx(state, ym);
    const ro = state.rosters[ym] || null;
    const issues = [];
    const add = (i) => { i.id = [i.code, i.date || '', i.processId || '', i.empId || '', i.brandId || ''].join('|'); issues.push(i); };
    const name = (id) => (ctx.emp[id] ? ctx.emp[id].name : id);
    const label = (pid) => `${ctx.brand[ctx.proc[pid].brandId].name} · ${ctx.proc[pid].name}`;
    const cov = computeCoverage(ctx, ro);
    const gapCause = {}; // empId -> date -> [brandIds]

    for (const d of ctx.days) {
      for (const pid in cov[d]) {
        const x = cov[d][pid];
        if (x.have >= x.req) continue;
        const absent = x.off.filter((o) => ['WO', 'L', 'CO', 'PH'].includes(o.s));
        const who = absent.map((o) => `${name(o.id)} (${REASON[o.s]})`).join(', ');
        const p = ctx.proc[pid];
        let detail;
        if (!ctx.prim[pid].length && !ctx.back[pid].length) detail = 'Nobody is assigned to this process.';
        else if (x.busy.length) detail = `${x.busy.map(name).join(', ')} could cover but ${x.busy.length > 1 ? 'are' : 'is'} already deployed to another brand that day.`;
        else detail = who ? `Unavailable: ${who}.` : 'All assigned employees are working but headcount is below the requirement.';
        add({
          sev: 'error', cat: 'coverage', code: x.have === 0 ? 'NO_COVER' : 'LOW_COVER', date: d, processId: pid, brandId: p.brandId,
          msg: `${label(pid)} on ${shortDate(d)}: ${x.have} of ${x.req} required.`, detail,
          absent: absent.map((o) => o.id),
        });
        for (const o of absent) if (o.s !== 'PH') { ((gapCause[o.id] = gapCause[o.id] || {})[d] = gapCause[o.id][d] || new Set()).add(p.brandId); }
      }
    }
    for (const eid in gapCause) for (const d in gapCause[eid]) {
      const bs = gapCause[eid][d];
      if (bs.size >= 2) add({ sev: 'warn', cat: 'ripple', code: 'RIPPLE', date: d, empId: eid, msg: `${name(eid)}'s absence on ${shortDate(d)} leaves gaps in ${bs.size} brands.`, detail: [...bs].map((b) => ctx.brand[b].name).join(', ') });
    }

    const mx = ctx.settings.maxConsecutive;
    for (const e of ctx.emps) {
      if (ro && !(ro.cells && ro.cells[e.id])) add({ sev: 'warn', cat: 'plan', code: 'NOT_PLANNED', empId: e.id, msg: `${e.name} is not in this roster yet.`, detail: 'Re-plan the roster to include newly added employees.' });
      let run = 0;
      for (const d of ctx.days) {
        const c = cellOf(ctx, ro, e.id, d);
        run = c.s === 'W' ? run + 1 : 0;
        if (run === mx + 1) add({ sev: 'error', cat: 'rules', code: 'MAX_CONSEC', date: d, empId: e.id, msg: `${e.name} works more than ${mx} days in a row (reaches day ${mx + 1} on ${shortDate(d)}).`, detail: 'Insert a weekly off earlier in the run.' });
        if (c.s === 'W' && (e.unavailDow || []).includes(dow(d))) add({ sev: 'error', cat: 'rules', code: 'UNAVAIL', date: d, empId: e.id, msg: `${e.name} is scheduled on ${shortDate(d)} but is marked unavailable on ${DOW[dow(d)]}s.`, detail: 'Change the cell or update availability.' });
        else if (c.s === 'W' && c.m !== undefined && baseOff(ctx, e, d) && !(ctx.covers[d] || []).some((v) => v.empId === e.id)) add({ sev: 'warn', cat: 'rules', code: 'WORK_CLOSED', date: d, empId: e.id, msg: `${e.name} is working on ${shortDate(d)} although none of their processes operate that day.`, detail: 'Manual override. Make sure this is intended.' });
        if (c.s === 'W' && ctx.hol.has(d)) add({ sev: 'info', cat: 'comp', code: 'PH_WORKED', date: d, empId: e.id, msg: `${e.name} works on public holiday ${shortDate(d)}.`, detail: 'A comp-off is owed.' });
      }
      for (const chunk of ctx.chunks) {
        if (chunk.length < 5) continue;
        let wo = 0, rest = 0; const woDays = [];
        for (const d of chunk) { const c = cellOf(ctx, ro, e.id, d); if (c.s === 'WO') { wo++; woDays.push(d); } if (c.s !== 'W') rest++; }
        if (wo === 0 && rest < ctx.settings.restExemption) add({ sev: 'error', cat: 'rules', code: 'NO_WEEKLY_OFF', date: chunk[0], empId: e.id, msg: `${e.name} has no weekly off in the week of ${shortDate(chunk[0])}.`, detail: 'Every full week needs a weekly off.' });
        const prefs = e.prefOff || [];
        if (prefs.length && wo > 0 && !woDays.some((d) => prefs.includes(dow(d)) || (ro && ro.cells && ro.cells[e.id] && ro.cells[e.id][d] && ro.cells[e.id][d].a))) {
          add({ sev: 'pref', cat: 'pref', code: 'PREF_OFF', date: woDays[0], empId: e.id, msg: `${e.name}'s weekly off is ${DOW[dow(woDays[0])]} ${Number(woDays[0].slice(8))}; they prefer ${prefs.map((x) => DOW[x]).join('/')}.`, detail: 'Preference only. Coverage takes priority.' });
        }
      }
      const ps = ctx.empPrim[e.id];
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = ctx.proc[ps[i]], b = ctx.proc[ps[j]];
        if (a.brandId !== b.brandId && shiftsOverlap(a.shift, b.shift)) add({ sev: 'warn', cat: 'config', code: 'SHIFT_OVERLAP', empId: e.id, processId: ps[i], msg: `${e.name} owns ${label(a.id)} and ${label(b.id)} with overlapping shifts.`, detail: 'One person cannot work two brands at the same time. Move one process to a different shift.' });
      }
    }
    for (const p of ctx.procs) {
      if (!ctx.prim[p.id].length) { add({ sev: 'error', cat: 'config', code: 'NO_ASSIGNEE', processId: p.id, brandId: p.brandId, msg: `${label(p.id)} has no assigned owner.`, detail: 'Assign at least one primary employee in Setup.' }); continue; }
      const c = calOf(p);
      const maxReq = Math.max(1, ...ctx.days.map((d) => ctx.req[p.id][d]));
      const headcount = ctx.prim[p.id].length + ctx.back[p.id].length;
      if (!c.closedDow.length && headcount < maxReq + 1) add({ sev: 'warn', cat: 'config', code: 'HEADCOUNT', processId: p.id, brandId: p.brandId, msg: `${label(p.id)} runs 7 days a week with ${headcount} assigned (needs ${maxReq + 1}+ for weekly offs).`, detail: 'Add a backup or a second owner so weekly offs do not break coverage.' });
    }

    const rank = { error: 0, warn: 1, pref: 2, info: 3 };
    issues.sort((a, b) => rank[a.sev] - rank[b.sev] || (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id));
    const summary = { errors: 0, warns: 0, prefs: 0, infos: 0, slots: 0, covered: 0 };
    issues.forEach((i) => { summary[{ error: 'errors', warn: 'warns', pref: 'prefs', info: 'infos' }[i.sev]]++; });
    for (const d of ctx.days) for (const pid in cov[d]) { summary.slots++; if (cov[d][pid].have >= cov[d][pid].req) summary.covered++; }
    summary.coveragePct = summary.slots ? Math.round((summary.covered / summary.slots) * 1000) / 10 : 100;
    return { issues, cov, summary, ctx, gapCause };
  }
  const countErrors = (v) => v.issues.filter((i) => i.sev === 'error').length;

  /* ---------- editing ---------- */
  function setCell(state, ym, eid, d, s) {
    const ro = state.rosters[ym]; if (!ro) return;
    if (s === 'L' || s === 'CO') {
      state.leaves = state.leaves.filter((l) => !(l.empId === eid && l.date === d));
      state.leaves.push({ id: uid('lv'), empId: eid, date: d, type: s === 'CO' ? 'COMPOFF' : 'LEAVE', note: 'Set from roster' });
      return;
    }
    state.leaves = state.leaves.filter((l) => !(l.empId === eid && l.date === d));
    ro.cells[eid] = ro.cells[eid] || {};
    if (s === 'AUTO') { const ctx = buildCtx(state, ym); const b = baseOff(ctx, ctx.emp[eid], d); ro.cells[eid][d] = { s: b || 'W', a: !!b }; }
    else ro.cells[eid][d] = { s, m: true };
  }
  function addLeave(state, empId, from, to, type, note) {
    rangeDates(from, to < from ? from : to).forEach((d) => {
      state.leaves = state.leaves.filter((l) => !(l.empId === empId && l.date === d));
      state.leaves.push({ id: uid('lv'), empId, date: d, type: type || 'LEAVE', note: note || '' });
    });
  }
  function applyAction(state, ym, action) {
    const ro = state.rosters[ym];
    (action.cells || []).forEach((c) => { ro.cells[c.empId] = ro.cells[c.empId] || {}; ro.cells[c.empId][c.date] = { s: c.s, m: true }; });
    state.covers = state.covers || [];
    (action.covers || []).forEach((c) => { if (!state.covers.some((x) => x.date === c.date && x.processId === c.processId && x.empId === c.empId)) state.covers.push({ date: c.date, processId: c.processId, empId: c.empId }); });
    if (action.log) ro.log.push({ t: Date.now(), msg: action.log, empIds: action.empIds || [] });
  }

  /* ---------- suggestions ---------- */
  function suggest(state, ym, issue, limit) {
    if (!issue || (issue.code !== 'NO_COVER' && issue.code !== 'LOW_COVER')) return [];
    limit = limit || 5;
    const ctx = buildCtx(state, ym); const ro = state.rosters[ym];
    const pid = issue.processId, d = issue.date, p = ctx.proc[pid];
    const chunk = ctx.chunks.find((c) => c.includes(d));
    const isWAt = (day) => (eid) => cellOf(ctx, ro, eid, day).s === 'W';
    const baseVal = countErrors(validate(state, ym));
    const raw = [];
    for (const e of ctx.emps) {
      const c = cellOf(ctx, ro, e.id, d);
      if (c.s === 'L' || c.s === 'CO') continue;
      if ((e.unavailDow || []).includes(dow(d))) continue;
      const assigned = ctx.prim[pid].includes(e.id) || ctx.back[pid].includes(e.id);
      if (c.s === 'W' && assigned) continue;
      let score = 0;
      const sameBrand = ctx.empPrim[e.id].some((q) => ctx.proc[q].brandId === p.brandId);
      if (assigned) score += 30;
      if (ctx.back[pid].includes(e.id)) score += 10;
      if (sameBrand) score += 20;
      if (e.podId === (ctx.emp[ctx.prim[pid][0]] || {}).podId) score += 12;
      const needCover = !ctx.prim[pid].includes(e.id) ? [{ date: d, processId: pid, empId: e.id }] : [];
      if (c.s === 'W') {
        if (!backupEligible(ctx, e.id, pid, d, isWAt(d))) continue;
        raw.push({ empId: e.id, type: 'cover', score: score + 15 - ctx.empPrim[e.id].length * 2, cells: [], covers: needCover, text: `${e.name} is already working on ${shortDate(d)}. Add as cover for ${p.name}.` });
        continue;
      }
      if (c.s === 'WO' && !c.a) {
        let best = null;
        for (const d2 of chunk) {
          if (d2 === d) continue;
          const c2 = cellOf(ctx, ro, e.id, d2);
          if (c2.s !== 'W') continue;
          const before = evalDay(ctx, d2, isWAt(d2)).shortage;
          const after = evalDay(ctx, d2, (eid) => (eid === e.id ? false : cellOf(ctx, ro, eid, d2).s === 'W')).shortage;
          if (after > before) continue;
          const sc = -after + (((e.prefOff || []).includes(dow(d2))) ? 3 : 0);
          if (!best || sc > best.sc) best = { d2, sc };
        }
        if (best) {
          raw.push({ empId: e.id, type: 'swap', score: score + 18, cells: [{ empId: e.id, date: d, s: 'W' }, { empId: e.id, date: best.d2, s: 'WO' }], covers: needCover, text: `Move ${e.name}'s weekly off from ${shortDate(d)} to ${shortDate(best.d2)}${assigned ? '' : ' and add as cover'}.` });
          continue;
        }
      }
      if (c.s === 'WO' || (c.s === 'PH' && !c.a) || c.a) {
        if (!backupEligible(ctx, e.id, pid, d, isWAt(d))) continue;
        raw.push({ empId: e.id, type: 'recall', score: score - 10, cells: [{ empId: e.id, date: d, s: 'W' }], covers: needCover, text: `Call in ${e.name} on ${shortDate(d)} (${REASON[c.s] || 'off'}); comp-off owed.` });
      }
    }
    raw.sort((a, b) => b.score - a.score);
    const out = [];
    for (const r of raw.slice(0, 14)) {
      const s2 = clone(state);
      applyAction(s2, ym, Object.assign({ log: '' }, r));
      const v = validate(s2, ym);
      const fixed = !v.issues.some((i) => i.id === issue.id);
      if (!fixed) continue;
      const delta = countErrors(v) - baseVal;
      r.errorsAfter = countErrors(v); r.delta = delta;
      r.score += (delta <= -1 ? 20 : 0) - Math.max(0, delta) * 25;
      r.log = `${r.type === 'swap' ? 'Weekly off swap' : r.type === 'recall' ? 'Called in on off day' : 'Cover added'}: ${r.text}`;
      r.empIds = [r.empId];
      out.push(r);
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  }

  /* ---------- change impact ---------- */
  function applyChange(state, ym, ch) {
    if (ch.kind === 'leave') addLeave(state, ch.empId, ch.from, ch.to, ch.type, ch.note);
    else if (ch.kind === 'process') { const p = state.processes.find((x) => x.id === ch.processId); Object.assign(p, ch.patch); }
    else if (ch.kind === 'unavail') { const e = state.employees.find((x) => x.id === ch.empId); e.unavailDow = ch.dow; }
  }
  function previewChange(state, ym, ch, replan) {
    const before = validate(state, ym);
    const s2 = clone(state);
    applyChange(s2, ym, ch);
    let cellChanges = 0;
    if (replan) {
      const old = s2.rosters[ym] ? clone(s2.rosters[ym].cells) : {};
      generate(s2, ym, { keepManual: true, stability: true });
      for (const e in s2.rosters[ym].cells) for (const d in s2.rosters[ym].cells[e]) {
        const a = old[e] && old[e][d]; if (!a || a.s !== s2.rosters[ym].cells[e][d].s) cellChanges++;
      }
    }
    const after = validate(s2, ym);
    const A = new Map(before.issues.filter((i) => i.sev === 'error' || i.sev === 'warn').map((i) => [i.id, i]));
    const B = new Map(after.issues.filter((i) => i.sev === 'error' || i.sev === 'warn').map((i) => [i.id, i]));
    const added = [...B.values()].filter((i) => !A.has(i.id));
    const resolved = [...A.values()].filter((i) => !B.has(i.id));
    return { before: before.summary, after: after.summary, added, resolved, cellChanges, state: s2 };
  }

  /* ---------- stats & export ---------- */
  function empStats(state, ym, eid, v) {
    v = v || validate(state, ym);
    const out = { W: 0, WO: 0, PH: 0, L: 0, CO: 0, phWorked: 0, maxRun: 0 };
    let run = 0;
    for (const d of v.ctx.days) {
      const c = cellOf(v.ctx, state.rosters[ym], eid, d);
      out[c.s]++;
      if (c.s === 'W') { run++; out.maxRun = Math.max(out.maxRun, run); if (v.ctx.hol.has(d)) out.phWorked++; } else run = 0;
    }
    return out;
  }
  function toCSV(state, ym) {
    const v = validate(state, ym); const ro = state.rosters[ym];
    const pod = {}; state.pods.forEach((p) => (pod[p.id] = p.name));
    const head = ['Employee', 'Pod', 'Brands/Processes', ...v.ctx.days.map((d) => `${DOW[dow(d)]} ${d.slice(8)}`)];
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [head.map(q).join(',')];
    for (const e of state.employees) {
      const procs = v.ctx.empPrim[e.id].map((pid) => `${v.ctx.brand[v.ctx.proc[pid].brandId].name}/${v.ctx.proc[pid].name}`).join('; ');
      const cells = v.ctx.days.map((d) => { const c = cellOf(v.ctx, ro, e.id, d); return c.s === 'W' && v.ctx.hol.has(d) ? 'WH' : c.s; });
      rows.push([e.name, pod[e.podId] || '', procs, ...cells].map(q).join(','));
    }
    return rows.join('\n');
  }

  const Engine = {
    DOW, SHIFTS, CALENDARS, REASON, DEFAULT_SETTINGS,
    addDays, dow, monthDays, weekChunks, rangeDates, shortDate, uid, clone, calOf, operates, required, shiftsOverlap,
    buildCtx, cellOf, baseOff, evalDay, computeCoverage, generate, validate, setCell, addLeave, applyAction, suggest,
    applyChange, previewChange, empStats, toCSV, countErrors,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
