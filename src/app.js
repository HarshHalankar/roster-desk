/* Roster Desk UI. Vanilla JS, no build step. State lives in `S` (see data.js), persisted to localStorage. */
(function () {
  'use strict';
  const E = window.Engine;
  const KEY = 'rosterdesk.state.v2';
  const UIKEY = 'rosterdesk.ui.v2';
  const DOW = E.DOW;
  const MAXVIEW = { company: 'Company', pod: 'Pod', brand: 'Brand', process: 'Process', employee: 'Employee' };

  /* ---------- state ---------- */
  let S, V, RO, M;
  let ui = { tab: 'overview', ym: '2026-12', view: 'company', pod: 'pod1', brand: 'b01', proc: '', emp: 'a01', setup: 'employees', sevFilter: 'all', modal: null, sugg: {}, preview: null, override: false, assignBrand: '' };
  const memory = {};
  const store = {
    get(k) { try { const v = localStorage.getItem(k); if (v) return v; } catch (e) { /* storage blocked */ } return memory[k] || null; },
    set(k, v) { memory[k] = v; try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };
  function load() {
    try { const raw = store.get(KEY); if (raw) { S = JSON.parse(raw); if (S && S.employees) return; } } catch (e) { /* fall through */ }
    S = window.SampleData.makeSample();
    E.generate(S, ui.ym);
  }
  function loadUI() { try { const u = JSON.parse(store.get(UIKEY) || 'null'); if (u) Object.assign(ui, u, { modal: null, sugg: {}, preview: null }); } catch (e) { /* ignore */ } }
  const save = () => { store.set(KEY, JSON.stringify(S)); store.set(UIKEY, JSON.stringify({ tab: ui.tab, ym: ui.ym, view: ui.view, pod: ui.pod, brand: ui.brand, proc: ui.proc, emp: ui.emp, setup: ui.setup })); };

  /* ---------- helpers ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthLabel = (ym) => new Date(ym + '-01T00:00:00Z').toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
  const sd = E.shortDate;
  const ename = (id) => (M.emp[id] ? M.emp[id].name : '?');
  const plabel = (pid) => (M.proc[pid] ? `${M.brand[M.proc[pid].brandId].name} · ${M.proc[pid].name}` : '?');
  const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
  let toastT;
  function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600); }

  function index() {
    M = { emp: {}, proc: {}, brand: {}, pod: {} };
    S.employees.forEach((x) => (M.emp[x.id] = x)); S.processes.forEach((x) => (M.proc[x.id] = x));
    S.brands.forEach((x) => (M.brand[x.id] = x)); S.pods.forEach((x) => (M.pod[x.id] = x));
  }
  function touch() { Object.values(S.rosters).forEach((r) => (r.stale = true)); }
  function logChange(msg, empIds) {
    if (!RO) return;
    RO.log.push({ t: Date.now(), msg, empIds: empIds || [] });
    if (RO.status === 'published') {
      const to = new Set();
      (empIds || []).forEach((id) => { if (M.emp[id]) { to.add(M.emp[id].name); const lead = M.pod[M.emp[id].podId]; if (lead && lead.leadId && M.emp[lead.leadId]) to.add(M.emp[lead.leadId].name + ' (pod lead)'); } });
      RO.notes = (RO.notes || []).concat({ t: Date.now(), msg: `Published roster changed: ${msg}`, to: [...to] });
    }
  }
  function mutate(fn, msg, empIds, opts) {
    fn();
    if (!opts || !opts.keepFresh) touch();
    index(); V = E.validate(S, ui.ym); RO = S.rosters[ui.ym];
    if (msg) logChange(msg, empIds);
    save(); render();
  }

  /* ---------- render root ---------- */
  function render() {
    index(); RO = S.rosters[ui.ym]; V = E.validate(S, ui.ym);
    const keep = Array.from(document.querySelectorAll('.gridwrap')).map((n) => [n.scrollLeft, n.scrollTop]);
    const y = window.scrollY;
    $('#app').innerHTML = header() + tabs() + `<main class="stack">${page()}</main>` + modalHtml();
    document.querySelectorAll('.gridwrap').forEach((n, i) => { if (keep[i]) { n.scrollLeft = keep[i][0]; n.scrollTop = keep[i][1]; } });
    window.scrollTo(0, y);
  }

  function header() {
    const st = RO ? RO.status : null;
    const pill = !RO ? '<span class="pill">No roster</span>' : st === 'published' ? '<span class="pill ok">Published</span>' : st === 'review' ? '<span class="pill warn">In pod review</span>' : '<span class="pill acc">Draft</span>';
    return `<header class="top"><div class="brand"><b>Roster Desk</b><small>monthly rosters, coverage and conflicts</small></div>
      <div class="top-actions">
        <div class="monthnav"><button class="btn ghost sm" data-act="month" data-n="-1" aria-label="Previous month">◀</button><b>${monthLabel(ui.ym)}</b><button class="btn ghost sm" data-act="month" data-n="1" aria-label="Next month">▶</button></div>
        ${pill}
        ${RO ? `<button class="btn" data-act="replan">Re-plan (keep stable)</button>` : `<button class="btn primary" data-act="generate">Generate roster</button>`}
        ${RO ? `<button class="btn" data-act="csv">Export CSV</button>` : ''}
      </div></header>`;
  }
  function tabs() {
    const errs = RO ? V.summary.errors : 0;
    const t = [['overview', 'Overview'], ['roster', 'Roster'], ['coverage', 'Coverage'], ['conflicts', 'Conflicts'], ['changes', 'Changes'], ['setup', 'Setup'], ['guide', 'How it works']];
    return `<nav class="tabs" role="tablist">${t.map(([k, l]) => `<button class="tab" role="tab" aria-selected="${ui.tab === k}" data-act="tab" data-k="${k}">${l}${k === 'conflicts' && errs ? `<span class="badge">${errs}</span>` : ''}</button>`).join('')}</nav>`;
  }
  function page() {
    const needRoster = ['overview', 'roster', 'coverage', 'conflicts'].includes(ui.tab);
    if (needRoster && !RO) return emptyState();
    return { overview, roster, coverage, conflicts, changes, setup, guide }[ui.tab]();
  }
  function emptyState() {
    return `<div class="panel empty"><h2>No roster for ${monthLabel(ui.ym)} yet</h2>
      <p>The generator reads each process's operating calendar, minimum coverage, holidays, leaves and employee availability, then places weekly offs so coverage holds. Anything it cannot satisfy is listed as a conflict.</p>
      <button class="btn primary" data-act="generate">Generate ${monthLabel(ui.ym)} roster</button></div>`;
  }
  const staleBanner = () => (RO && RO.stale ? `<div class="banner"><span>Setup or leave data changed after this roster was planned. Coverage below is already re-checked; re-plan to let the generator rearrange weekly offs.</span><button class="btn sm" data-act="replan">Re-plan (keep stable)</button></div>` : '');

  /* ---------- overview ---------- */
  function overview() {
    const s = V.summary; const days = V.ctx.days;
    const perDay = days.map((d) => { let n = 0, bad = 0; for (const pid in V.cov[d]) { n++; if (V.cov[d][pid].have < V.cov[d][pid].req) bad++; } return { d, n, bad }; });
    const groups = groupCoverage(V.issues.filter((i) => i.cat === 'coverage'));
    const approvals = RO.approvals || {};
    const allApproved = S.pods.every((p) => approvals[p.id]);
    const wf = RO.status === 'draft'
      ? `<p class="muted">Draft. Review conflicts, then send the roster to pod leads for approval.</p><button class="btn primary" data-act="review">Send to pod leads</button>`
      : RO.status === 'review'
        ? `<div class="bar">${S.pods.map((p) => `<button class="pill ${approvals[p.id] ? 'ok' : ''}" data-act="approve" data-id="${p.id}" aria-pressed="${!!approvals[p.id]}">${approvals[p.id] ? '✓' : '○'} ${esc(p.name)}${M.emp[p.leadId] ? ' · ' + esc(M.emp[p.leadId].name.split(' ')[0]) : ''}</button>`).join('')}</div>
           ${s.errors ? `<label class="bar"><input type="checkbox" id="override" ${ui.override ? 'checked' : ''} data-act="override"> Publish with ${s.errors} open mandatory conflicts (operations manager override)</label>` : ''}
           <div class="bar"><button class="btn primary" data-act="publish" ${allApproved && (!s.errors || ui.override) ? '' : 'disabled'}>Publish roster</button><button class="btn" data-act="draft">Back to draft</button></div>`
        : `<p class="muted">Published. Edits after this point notify the affected employees and pod leads.</p><button class="btn" data-act="draft">Reopen as draft</button>`;
    const logs = (RO.log || []).slice(-6).reverse();
    const notes = (RO.notes || []).slice(-4).reverse();
    return `${staleBanner()}
      <div class="kpis">
        <div class="kpi ${s.coveragePct >= 99.9 ? 'ok' : 'warn'}"><small>Coverage slots met</small><b>${s.coveragePct}%</b><small>${s.covered} of ${s.slots} process-days</small></div>
        <div class="kpi ${s.errors ? 'err' : 'ok'}"><small>Mandatory conflicts</small><b>${s.errors}</b><small>block publishing</small></div>
        <div class="kpi ${s.warns ? 'warn' : ''}"><small>Warnings</small><b>${s.warns}</b><small>risks and config</small></div>
        <div class="kpi"><small>Preference misses</small><b>${s.prefs}</b><small>soft, never block</small></div>
        <div class="kpi"><small>Team</small><b>${S.employees.length}</b><small>${S.brands.length} brands · ${S.processes.length} processes · ${S.pods.length} pods</small></div>
      </div>
      <div class="cols">
        <section class="panel"><div class="hd"><h2>Daily coverage</h2><span class="legend"><span><i style="background:var(--ok)"></i>all met</span><span><i style="background:var(--err)"></i>gaps</span></span></div>
          <div class="strip" role="img" aria-label="Share of process coverage met per day">${perDay.map((x) => `<div class="${x.bad ? 'bad' : ''}" style="height:${x.n ? Math.max(8, ((x.n - x.bad) / x.n) * 100) : 8}%" title="${sd(x.d)}: ${x.n - x.bad}/${x.n} processes covered"></div>`).join('')}</div>
          <div class="strip-lab">${days.map((d) => `<span>${Number(d.slice(8)) % 5 === 1 || Number(d.slice(8)) === days.length ? Number(d.slice(8)) : ''}</span>`).join('')}</div>
        </section>
        <section class="panel"><div class="hd"><h2>Approval</h2></div><div class="stack">${wf}</div></section>
      </div>
      <div class="cols">
        <section class="panel"><div class="hd"><h2>Needs attention</h2><button class="btn sm" data-act="tab" data-k="conflicts">Open conflicts</button></div>
          <div class="stack">${groups.length ? groups.slice(0, 6).map((g) => `<div class="issue error"><div class="row"><b>${esc(plabel(g.pid))}</b><span class="pill err">${g.items.length} day${g.items.length > 1 ? 's' : ''} short</span></div><small>${g.items.slice(0, 4).map((i) => sd(i.date)).join(', ')}${g.items.length > 4 ? '…' : ''}. ${esc(g.items[0].detail)}</small></div>`).join('') : '<div class="banner ok">No coverage gaps. Every operating process is staffed on every required day.</div>'}
          ${V.issues.filter((i) => i.sev === 'error' && i.cat !== 'coverage').slice(0, 3).map((i) => `<div class="issue error"><b>${esc(i.msg)}</b><small>${esc(i.detail || '')}</small></div>`).join('')}</div></section>
        <section class="panel"><div class="hd"><h2>Activity${RO.status === 'published' ? ' and notifications' : ''}</h2></div>
          <ul class="log" style="margin:0;padding-left:18px">${notes.map((n) => `<li><b>${esc(n.msg)}</b><br><small>Notified: ${esc(n.to.join(', ') || 'nobody')}</small></li>`).join('')}${logs.map((l) => `<li>${esc(l.msg)}<br><small>${new Date(l.t).toLocaleString()}</small></li>`).join('')}</ul></section>
      </div>`;
  }

  /* ---------- grids ---------- */
  function dayHeads() {
    return V.ctx.days.map((d) => { const w = E.dow(d); const h = V.ctx.hol.has(d); return `<th class="dh ${w === 0 || w === 6 ? 'we' : ''} ${h ? 'ph' : ''}" title="${sd(d)}${h ? ' · ' + esc((S.holidays.find((x) => x.date === d) || {}).name) : ''}">${Number(d.slice(8))}<small>${DOW[w].slice(0, 2)}</small></th>`; }).join('');
  }
  function empSub(e, mode) {
    if (mode && mode.role) return mode.role(e);
    const bs = [...new Set(V.ctx.empPrim[e.id].map((p) => M.brand[M.proc[p].brandId].name))];
    const b = bs.length ? bs.slice(0, 2).join(', ') + (bs.length > 2 ? '…' : '') : V.ctx.empBack[e.id].length ? 'Floater / backup' : e.role;
    return `${(M.pod[e.podId] || {}).name || ''} · ${b}`;
  }
  function grid(groups, o) {
    o = o || {};
    const days = V.ctx.days;
    const rows = groups.map((g) => (g.label ? `<tr class="grp"><td colspan="${days.length + 1}">${esc(g.label)}</td></tr>` : '') + g.ids.map((id) => {
      const e = M.emp[id];
      const cells = days.map((d) => {
        const c = E.cellOf(V.ctx, RO, id, d);
        const gap = V.gapCause[id] && V.gapCause[id][d];
        const wh = c.s === 'W' && V.ctx.hol.has(d);
        return `<td class="cell c-${c.s}${wh ? ' wh' : ''}${c.m ? ' man' : ''}${gap ? ' gap' : ''}" data-act="cell" data-e="${id}" data-d="${d}" title="${esc(e.name)} · ${sd(d)}: ${E.REASON[c.s] || 'working'}${wh ? ' (public holiday, comp-off due)' : ''}${c.m ? ' · manual' : ''}${gap ? ' · absence leaves a coverage gap' : ''}">${c.s === 'W' ? 'W' : c.s}</td>`;
      }).join('');
      return `<tr><th class="sl emp"><b>${esc(e.name)}</b><small>${esc(empSub(e, o))}</small></th>${cells}</tr>`;
    }).join('')).join('');
    const ids = groups.flatMap((g) => g.ids);
    const foot = `<tfoot><tr><th class="sl">Working</th>${days.map((d) => `<td>${ids.filter((id) => E.cellOf(V.ctx, RO, id, d).s === 'W').length}</td>`).join('')}</tr>
      ${o.procs ? `<tr><th class="sl">Gaps</th>${days.map((d) => { const n = o.procs.filter((p) => V.cov[d][p] && V.cov[d][p].have < V.cov[d][p].req).length; return `<td style="${n ? 'color:var(--err);font-weight:700' : ''}">${n || '·'}</td>`; }).join('')}</tr>` : ''}</tfoot>`;
    return `<div class="gridwrap"><table class="g"><thead><tr><th class="sl">Employee</th>${dayHeads()}</tr></thead><tbody>${rows}</tbody>${foot}</table></div>${legend()}`;
  }
  function legend() {
    return `<div class="legend"><span><i style="background:var(--c-w)"></i>W working</span><span><i style="background:var(--c-wo)"></i>WO weekly off</span><span><i style="background:var(--c-ph)"></i>PH holiday off</span><span><i style="background:var(--c-l)"></i>L leave</span><span><i style="background:var(--c-co)"></i>CO comp-off</span><span><i style="box-shadow:inset 0 0 0 2px var(--warn)"></i>works a holiday</span><span><i style="background:var(--err)"></i>absence causes a gap</span><span><i style="background:var(--accent)"></i>manual edit</span><span>Click any cell to edit and see the impact first.</span></div>`;
  }
  function covMatrix(pids, o) {
    o = o || {};
    const days = V.ctx.days;
    const rows = pids.map((pid) => {
      const p = M.proc[pid];
      const cells = days.map((d) => { const x = V.cov[d][pid]; if (!x) return `<td class="mx closed" title="${esc(plabel(pid))} closed on ${sd(d)}">–</td>`; const short = x.have < x.req; return `<td class="mx ${short ? 'short' : 'ok'}" ${short ? `data-act="fix" data-p="${pid}" data-d="${d}"` : ''} title="${esc(plabel(pid))} · ${sd(d)}: ${x.have} of ${x.req}${x.deployed.length ? ' (backup deployed: ' + x.deployed.map(ename).join(', ') + ')' : ''}${short ? ' · click to resolve' : ''}">${x.have}/${x.req}</td>`; }).join('');
      return `<tr><th class="sl emp"><b>${esc(o.short ? p.name : plabel(pid))}</b><small>${esc(E.CALENDARS[p.calendar] ? E.CALENDARS[p.calendar].label : 'Custom')} · ${esc((E.SHIFTS[p.shift] || E.SHIFTS.GEN).label)}</small></th>${cells}</tr>`;
    }).join('');
    return `<div class="gridwrap"><table class="g"><thead><tr><th class="sl">Process · have/required</th>${dayHeads()}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  /* ---------- roster views ---------- */
  function roster() {
    const v = ui.view;
    const procs = S.processes;
    let sel = '', body = '';
    if (v === 'company') {
      const groups = S.pods.map((p) => ({ label: `${p.name} · lead ${ename(p.leadId)}`, ids: [p.leadId, ...S.employees.filter((e) => e.podId === p.id && e.id !== p.leadId).map((e) => e.id)].filter((x) => M.emp[x]) }));
      const orphan = S.employees.filter((e) => !M.pod[e.podId]).map((e) => e.id); if (orphan.length) groups.push({ label: 'No pod', ids: orphan });
      body = grid(groups, { procs: procs.map((p) => p.id) });
    } else if (v === 'pod') {
      const pod = M.pod[ui.pod] || S.pods[0];
      sel = `<select data-bind="pod" aria-label="Pod">${S.pods.map((p) => opt(p.id, p.name, pod && pod.id)).join('')}</select>`;
      const ids = S.employees.filter((e) => e.podId === pod.id).sort((a, b) => (b.id === pod.leadId) - (a.id === pod.leadId)).map((e) => e.id);
      const pids = [...new Set(ids.flatMap((id) => V.ctx.empPrim[id]))];
      body = `<p class="muted" style="margin:0">Lead: <b>${esc(ename(pod.leadId))}</b>. ${ids.length} employees, ${pids.length} processes owned.</p>${grid([{ ids }], { procs: pids })}<h3>Coverage of processes owned by this pod</h3>${covMatrix(pids)}`;
    } else if (v === 'brand') {
      const b = M.brand[ui.brand] || S.brands[0];
      sel = `<select data-bind="brand" aria-label="Brand">${S.brands.map((x) => opt(x.id, x.name, b.id)).join('')}</select>`;
      const pids = S.processes.filter((p) => p.brandId === b.id).map((p) => p.id);
      const ids = [...new Set(pids.flatMap((p) => V.ctx.prim[p].concat(V.ctx.back[p])))];
      const staffing = ids.length === 1 ? 'single-resource brand' : `${ids.length} employees`;
      body = `<p class="muted" style="margin:0"><b>${esc(b.name)}</b>: ${staffing}, ${pids.length} process${pids.length > 1 ? 'es' : ''}.</p>${covMatrix(pids, { short: true })}<h3>Assigned employees</h3>${grid([{ ids }], { procs: pids, role: (e) => pids.filter((p) => V.ctx.prim[p].includes(e.id) || V.ctx.back[p].includes(e.id)).map((p) => (V.ctx.prim[p].includes(e.id) ? 'owns ' : 'backup ') + M.proc[p].name).join(', ') })}`;
    } else if (v === 'process') {
      if (!M.proc[ui.proc]) ui.proc = S.processes[0].id;
      sel = `<select data-bind="proc" aria-label="Process">${S.processes.map((p) => opt(p.id, plabel(p.id), ui.proc)).join('')}</select>`;
      const p = M.proc[ui.proc];
      const ids = V.ctx.prim[p.id].concat(V.ctx.back[p.id]);
      body = `<p class="muted" style="margin:0">${esc(plabel(p.id))}: ${esc((E.CALENDARS[p.calendar] || {}).label || 'Custom')}, minimum ${p.minCoverage}${Object.keys(p.dayMin || {}).length ? ' (' + Object.entries(p.dayMin).map(([k, n]) => DOW[k] + '=' + n).join(', ') + ')' : ''}. ${V.ctx.prim[p.id].length} owner${V.ctx.prim[p.id].length === 1 ? '' : 's'}, ${V.ctx.back[p.id].length} backup${V.ctx.back[p.id].length === 1 ? '' : 's'}.</p>${covMatrix([p.id], { short: true })}${grid([{ ids }], { procs: [p.id], role: (e) => (V.ctx.prim[p.id].includes(e.id) ? 'Owner' : 'Backup') + ' · ' + ((M.pod[e.podId] || {}).name || '') })}`;
    } else {
      if (!M.emp[ui.emp]) ui.emp = S.employees[0].id;
      sel = `<select data-bind="emp" aria-label="Employee">${S.employees.map((e) => opt(e.id, e.name, ui.emp)).join('')}</select>`;
      body = employeeView(ui.emp);
    }
    return `${staleBanner()}<section class="panel"><div class="hd"><h2>Roster · ${monthLabel(ui.ym)}</h2>
      <div class="bar"><div class="seg" role="group" aria-label="View">${Object.entries(MAXVIEW).map(([k, l]) => `<button data-act="view" data-k="${k}" aria-pressed="${v === k}">${l}</button>`).join('')}</div>${sel}</div></div>
      <div class="stack">${body}</div></section>`;
  }
  function employeeView(id) {
    const e = M.emp[id]; const st = E.empStats(S, ui.ym, id, V);
    const days = V.ctx.days; const first = (E.dow(days[0]) + 6) % 7;
    const mine = V.issues.filter((i) => i.empId === id && i.sev !== 'info');
    const cals = [];
    for (let i = 0; i < first; i++) cals.push('<div class="day blank"></div>');
    days.forEach((d) => {
      const c = E.cellOf(V.ctx, RO, id, d); const wh = c.s === 'W' && V.ctx.hol.has(d);
      const cover = Object.keys(V.cov[d]).filter((p) => V.cov[d][p].deployed.includes(id)).map((p) => M.proc[p].name);
      cals.push(`<div class="day cell c-${c.s}${wh ? ' wh' : ''}${c.m ? ' man' : ''}" style="width:auto;height:auto;font-family:var(--sans)" data-act="cell" data-e="${id}" data-d="${d}"><b>${Number(d.slice(8))} ${DOW[E.dow(d)]}</b><span>${{ W: 'Working', WO: 'Weekly off', PH: 'Holiday off', L: 'Leave', CO: 'Comp-off' }[c.s]}${wh ? ' (holiday)' : ''}</span>${cover.length ? `<small>covers ${esc(cover.join(', '))}</small>` : ''}</div>`);
    });
    const assigned = [...V.ctx.empPrim[id].map((p) => `${plabel(p)} (owner)`), ...V.ctx.empBack[id].map((p) => `${plabel(p)} (backup)`)];
    return `<div class="statrow"><div class="stat"><small>Pod</small><b style="font-size:14px;font-family:var(--sans)">${esc((M.pod[e.podId] || {}).name || '-')}</b></div>
      <div class="stat"><small>Working</small><b>${st.W}</b></div><div class="stat"><small>Weekly offs</small><b>${st.WO}</b></div><div class="stat"><small>Holidays off</small><b>${st.PH}</b></div><div class="stat"><small>Leave</small><b>${st.L}</b></div><div class="stat"><small>Comp-off</small><b>${st.CO}</b></div><div class="stat"><small>Comp-offs earned</small><b>${st.phWorked}</b></div><div class="stat"><small>Longest run</small><b>${st.maxRun}</b></div></div>
      <div><b>Assignments</b><br><small>${assigned.length ? assigned.map(esc).join(' · ') : 'None (floater with no assignments)'}</small><br><small>Prefers off: ${(e.prefOff || []).map((x) => DOW[x]).join(', ') || 'no preference'} · Unavailable: ${(e.unavailDow || []).map((x) => DOW[x]).join(', ') || 'none'}</small></div>
      <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dn">${d}</div>`).join('')}${cals.join('')}</div>
      ${mine.length ? `<div class="stack">${mine.map(issueHtml).join('')}</div>` : '<div class="banner ok">No open issues for this employee.</div>'}`;
  }

  /* ---------- coverage ---------- */
  function coverage() {
    const only = ui.onlyProblems;
    const brands = S.brands.filter((b) => !ui.covBrand || b.id === ui.covBrand);
    const rows = brands.map((b) => {
      const pids = S.processes.filter((p) => p.brandId === b.id).map((p) => p.id).filter((p) => !only || V.ctx.days.some((d) => V.cov[d][p] && V.cov[d][p].have < V.cov[d][p].req));
      return pids.length ? `<h3>${esc(b.name)} <small>· ${V.ctx.empPrim && new Set(pids.flatMap((p) => V.ctx.prim[p])).size} owner${new Set(pids.flatMap((p) => V.ctx.prim[p])).size === 1 ? '' : 's'}</small></h3>${covMatrix(pids, { short: true })}` : '';
    }).join('');
    return `${staleBanner()}<section class="panel"><div class="hd"><h2>Coverage · ${monthLabel(ui.ym)}</h2>
      <div class="bar"><select data-bind="covBrand" aria-label="Brand filter"><option value="">All brands</option>${S.brands.map((b) => opt(b.id, b.name, ui.covBrand)).join('')}</select>
      <label class="bar"><input type="checkbox" data-act="onlyProblems" ${only ? 'checked' : ''}> Only processes with gaps</label></div></div>
      <p class="muted" style="margin:0 0 8px">Each cell shows employees available against the requirement. Grey means the process is closed that day. Red cells open the resolver.</p>
      <div class="stack">${rows || '<div class="banner ok">No processes with gaps in this month.</div>'}</div></section>`;
  }

  /* ---------- conflicts ---------- */
  function groupCoverage(list) { const m = {}; list.forEach((i) => (m[i.processId] = m[i.processId] || { pid: i.processId, items: [] }).items.push(i)); return Object.values(m).sort((a, b) => b.items.length - a.items.length); }
  function issueHtml(i) {
    const sg = ui.sugg[i.id];
    const can = i.cat === 'coverage';
    return `<div class="issue ${i.sev}"><div class="row"><span>${esc(i.msg)}</span>${can ? `<button class="btn sm" data-act="suggest" data-id="${esc(i.id)}">Find a fix</button>` : ''}</div>${i.detail ? `<small>${esc(i.detail)}</small>` : ''}${sg ? suggHtml(i, sg) : ''}</div>`;
  }
  function suggHtml(i, sg) {
    if (!sg.length) return `<div class="sugg"><small>No single change resolves this without creating other conflicts. Options: add a backup in Setup › Assignments, lower the requirement for the day, or approve fewer leaves.</small></div>`;
    return `<div class="sugg">${sg.map((s, k) => `<div class="sg"><div class="t">${esc(s.text)}<br><small>${s.type === 'cover' ? 'No weekly off disturbed' : s.type === 'swap' ? 'Weekly off preserved, moved within the week' : 'Weekly off sacrificed, comp-off owed'} · mandatory conflicts after: ${s.errorsAfter}</small></div><button class="btn sm primary" data-act="applySugg" data-id="${esc(i.id)}" data-k="${k}">Apply</button></div>`).join('')}</div>`;
  }
  function conflicts() {
    const f = ui.sevFilter; const c = { error: 0, warn: 0, pref: 0, info: 0 };
    V.issues.forEach((i) => c[i.sev]++);
    const list = V.issues.filter((i) => f === 'all' ? i.sev !== 'info' : i.sev === f);
    const cov = groupCoverage(list.filter((i) => i.cat === 'coverage'));
    const rest = list.filter((i) => i.cat !== 'coverage');
    const chip = (k, l, n) => `<button class="pill ${k === 'error' ? 'err' : k === 'warn' ? 'warn' : k === 'pref' ? 'pref' : ''}" data-act="sev" data-k="${k}" aria-pressed="${f === k}" style="${f === k ? 'outline:2px solid var(--accent)' : 'cursor:pointer'}">${l} ${n}</button>`;
    return `${staleBanner()}<section class="panel"><div class="hd"><h2>Conflicts and validation</h2>
      <div class="bar">${chip('all', 'Mandatory + warnings', c.error + c.warn + c.pref)}${chip('error', 'Mandatory', c.error)}${chip('warn', 'Warnings', c.warn)}${chip('pref', 'Preferences', c.pref)}${chip('info', 'Info', c.info)}</div></div>
      <p class="muted" style="margin:0 0 10px"><b>Mandatory</b> rules (client coverage, weekly off, max consecutive days, availability) always outrank <b>preferences</b> such as a preferred weekly-off day. Preferences never block publishing.</p>
      <div class="stack">${cov.map((g) => `<details class="grp" ${cov.length <= 3 ? 'open' : ''}><summary><span>${esc(plabel(g.pid))}</span><span class="pill err">${g.items.length} day${g.items.length > 1 ? 's' : ''}</span></summary><div class="stack"><div class="bar"><button class="btn sm primary" data-act="autoFix" data-p="${g.pid}">Apply best fix to all ${g.items.length} day${g.items.length > 1 ? 's' : ''}</button><small>Picks the top-ranked cover or weekly-off swap for each day and re-checks after every step.</small></div>${g.items.map(issueHtml).join('')}</div></details>`).join('')}
      ${rest.map(issueHtml).join('')}
      ${!cov.length && !rest.length ? '<div class="banner ok">Nothing to show for this filter.</div>' : ''}</div></section>`;
  }

  /* ---------- changes ---------- */
  function changeFromForm() {
    const g = (id) => { const n = $('#' + id); return n ? n.value : ''; };
    const kind = ui.chKind || 'leave';
    if (kind === 'leave' || kind === 'compoff') return { kind: 'leave', empId: g('ch-emp'), from: g('ch-from'), to: g('ch-to') || g('ch-from'), type: kind === 'compoff' ? 'COMPOFF' : 'LEAVE', note: 'Change request' };
    if (kind === 'datemin') { const dm = Object.assign({}, M.proc[g('ch-proc')].dateMin || {}); dm[g('ch-from')] = Number(g('ch-min')); return { kind: 'process', processId: g('ch-proc'), patch: { dateMin: dm } }; }
    return { kind: 'process', processId: g('ch-proc'), patch: { calendar: g('ch-cal') } };
  }
  function changes() {
    const kind = ui.chKind || 'leave';
    const d0 = V.ctx.days[6] || V.ctx.days[0];
    const p = ui.preview;
    const pvHtml = p ? previewHtml(p) : '<p class="muted">Pick a change and press Preview. Nothing is saved until you apply it.</p>';
    return `${staleBanner()}<section class="panel"><div class="hd"><h2>Change request</h2>
      <div class="bar"><span class="muted">Try:</span>
        <button class="btn sm" data-act="scenario" data-k="solo">Single-resource brand owner out</button>
        <button class="btn sm" data-act="scenario" data-k="oneofthree">One of three out</button>
        <button class="btn sm" data-act="scenario" data-k="sale">Brand adds a coverage day</button></div></div>
      <div class="formrow">
        <label class="f">Change<select id="ch-kind" data-bind="chKind"><option value="leave" ${kind === 'leave' ? 'selected' : ''}>Employee leave</option><option value="compoff" ${kind === 'compoff' ? 'selected' : ''}>Approved comp-off</option><option value="datemin" ${kind === 'datemin' ? 'selected' : ''}>Minimum staffing on a date</option><option value="calendar" ${kind === 'calendar' ? 'selected' : ''}>Change operating calendar</option></select></label>
        ${kind === 'leave' || kind === 'compoff' ? `<label class="f">Employee<select id="ch-emp">${S.employees.map((e) => opt(e.id, e.name, ui.chEmp)).join('')}</select></label>
          <label class="f">From<input type="date" id="ch-from" value="${ui.chFrom || d0}"></label><label class="f">To<input type="date" id="ch-to" value="${ui.chTo || ui.chFrom || d0}"></label>` : `<label class="f">Process<select id="ch-proc">${S.processes.map((x) => opt(x.id, plabel(x.id), ui.chProc)).join('')}</select></label>
          ${kind === 'datemin' ? `<label class="f">Date<input type="date" id="ch-from" value="${ui.chFrom || d0}"></label><label class="f">Required staff<input type="number" id="ch-min" min="0" max="9" value="${ui.chMin || 2}" style="width:70px"></label>` : `<label class="f">New calendar<select id="ch-cal">${Object.entries(E.CALENDARS).map(([k, c]) => opt(k, c.label, ui.chCal)).join('')}</select></label>`}`}
        <button class="btn primary" data-act="preview">Preview impact</button></div></section>
      <section class="panel"><div class="hd"><h2>Impact</h2></div>${pvHtml}</section>`;
  }
  function previewHtml(p) {
    const col = (title, s, extra, list, btn) => `<div class="panel" style="background:var(--panel2)"><h3>${title}</h3><div class="statrow" style="margin:8px 0"><div class="stat"><small>Mandatory conflicts</small><b>${s.errors}</b></div><div class="stat"><small>Coverage met</small><b>${s.coveragePct}%</b></div>${extra || ''}</div>
      ${list}${btn}</div>`;
    const lst = (arr, cls) => (arr.length ? `<div class="stack" style="max-height:220px;overflow:auto">${arr.slice(0, 40).map((i) => `<div class="issue ${cls}"><small>${esc(i.msg)}</small></div>`).join('')}${arr.length > 40 ? `<small>+${arr.length - 40} more</small>` : ''}</div>` : `<p class="muted">None.</p>`);
    return `<div class="cols">
      ${col('Current roster', p.before, '', '<p class="muted">Before the change.</p>', '')}
      ${col('Apply, keep roster as is', p.flag.after, '', `<small class="tag-err">New conflicts: ${p.flag.added.length}</small>${lst(p.flag.added, 'error')}`, `<button class="btn" data-act="applyChange" data-mode="flag">Apply and flag gaps</button>`)}
      ${col('Apply and re-plan (stable)', p.replan.after, `<div class="stat"><small>Cells changed</small><b>${p.replan.cellChanges}</b></div>`, `<small class="${p.replan.added.length ? 'tag-err' : 'tag-ok'}">New conflicts: ${p.replan.added.length} · resolved: ${p.replan.resolved.length}</small>${lst(p.replan.added, 'error')}`, `<button class="btn primary" data-act="applyChange" data-mode="replan">Apply and re-plan</button>`)}
    </div><p class="muted" style="margin:8px 0 0">Re-planning keeps every employee's existing weekly off where coverage still holds and only moves what the change forces, so a single leave does not rebuild the month.</p>`;
  }

  /* ---------- setup ---------- */
  const dayBtns = (coll, id, field, arr) => `<span class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" data-act="toggleDay" data-coll="${coll}" data-id="${id}" data-field="${field}" data-day="${d}" aria-pressed="${(arr || []).includes(d)}" title="${DOW[d]}">${DOW[d].slice(0, 2)}</button>`).join('')}</span>`;
  function setup() {
    const sub = ui.setup;
    const tabsH = [['employees', 'Employees'], ['pods', 'Pods'], ['brands', 'Brands & processes'], ['assign', 'Assignments'], ['holidays', 'Holidays'], ['leaves', 'Leaves & covers'], ['data', 'Data']];
    const bar = `<div class="seg" role="group" aria-label="Setup section">${tabsH.map(([k, l]) => `<button data-act="setupTab" data-k="${k}" aria-pressed="${sub === k}">${l}</button>`).join('')}</div>`;
    const body = { employees: setupEmployees, pods: setupPods, brands: setupBrands, assign: setupAssign, holidays: setupHolidays, leaves: setupLeaves, data: setupData }[sub]();
    return `${staleBanner()}<section class="panel"><div class="hd"><h2>Setup</h2>${bar}</div>${body}</section>`;
  }
  const podOpts = (cur) => S.pods.map((p) => opt(p.id, p.name, cur)).join('');
  function setupEmployees() {
    return `<p class="muted" style="margin-top:0">${S.employees.length} employees. Preferred off days are soft; unavailable days are hard (the employee never works them).</p><div class="tbl-wrap"><table class="t"><thead><tr><th>Name</th><th>Pod</th><th>Role</th><th>Prefers off</th><th>Unavailable</th><th></th></tr></thead><tbody>
      ${S.employees.map((e) => `<tr><td><input type="text" data-field="name" data-coll="employees" data-id="${e.id}" value="${esc(e.name)}"></td>
      <td><select data-field="podId" data-coll="employees" data-id="${e.id}">${podOpts(e.podId)}</select></td>
      <td><select data-field="role" data-coll="employees" data-id="${e.id}">${['Agent', 'Floater', 'Pod Lead'].map((r) => opt(r, r, e.role)).join('')}</select></td>
      <td>${dayBtns('employees', e.id, 'prefOff', e.prefOff)}</td><td>${dayBtns('employees', e.id, 'unavailDow', e.unavailDow)}</td>
      <td><button class="btn sm danger" data-act="del" data-coll="employees" data-id="${e.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>
      <div class="formrow" style="margin-top:12px"><label class="f">New employee<input type="text" id="new-emp" placeholder="Full name"></label><label class="f">Pod<select id="new-emp-pod">${podOpts('')}</select></label><button class="btn primary" data-act="addEmp">Add employee</button></div>`;
  }
  function setupPods() {
    return `<div class="tbl-wrap"><table class="t"><thead><tr><th>Pod</th><th>Pod lead</th><th>Members</th><th></th></tr></thead><tbody>${S.pods.map((p) => `<tr><td><input type="text" data-field="name" data-coll="pods" data-id="${p.id}" value="${esc(p.name)}"></td>
      <td><select data-field="leadId" data-coll="pods" data-id="${p.id}">${S.employees.map((e) => opt(e.id, e.name, p.leadId)).join('')}</select></td><td>${S.employees.filter((e) => e.podId === p.id).length}</td><td><button class="btn sm danger" data-act="del" data-coll="pods" data-id="${p.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>
      <div class="formrow" style="margin-top:12px"><label class="f">New pod<input type="text" id="new-pod" placeholder="Pod name"></label><label class="f">Lead<select id="new-pod-lead">${S.employees.map((e) => opt(e.id, e.name, '')).join('')}</select></label><button class="btn primary" data-act="addPod">Add pod</button></div>`;
  }
  const dmText = (o) => Object.entries(o || {}).map(([k, v]) => `${DOW[k]}=${v}`).join(', ');
  const dtText = (o) => Object.entries(o || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  function setupBrands() {
    return `<p class="muted" style="margin-top:0">A brand owns processes. Each process has its own operating calendar, shift and minimum staffing. "Day minimums" raise the requirement on a weekday (Fri=2, Sat=2). "Date minimums" set it for one date (2026-12-24=3).</p>
      ${S.brands.map((b) => `<div class="brandblock"><div class="hd"><input type="text" data-field="name" data-coll="brands" data-id="${b.id}" value="${esc(b.name)}" aria-label="Brand name"><button class="btn sm" data-act="addProc" data-id="${b.id}">+ Process</button><button class="btn sm danger" data-act="del" data-coll="brands" data-id="${b.id}">Remove brand</button></div>
        <div class="tbl-wrap"><table class="t"><thead><tr><th>Process</th><th>Operating calendar</th><th>Shift</th><th>Min</th><th>Day minimums</th><th>Date minimums</th><th></th></tr></thead><tbody>${S.processes.filter((p) => p.brandId === b.id).map((p) => `<tr>
          <td><input type="text" data-field="name" data-coll="processes" data-id="${p.id}" value="${esc(p.name)}"></td>
          <td><select data-field="calendar" data-coll="processes" data-id="${p.id}">${Object.entries(E.CALENDARS).map(([k, c]) => opt(k, c.label, p.calendar)).join('')}</select></td>
          <td><select data-field="shift" data-coll="processes" data-id="${p.id}">${Object.entries(E.SHIFTS).map(([k, c]) => opt(k, c.label, p.shift)).join('')}</select></td>
          <td><input type="number" min="0" max="9" data-field="minCoverage" data-type="num" data-coll="processes" data-id="${p.id}" value="${p.minCoverage}"></td>
          <td><input type="text" data-field="dayMin" data-type="daymin" data-coll="processes" data-id="${p.id}" value="${esc(dmText(p.dayMin))}" placeholder="Fri=2, Sat=2" style="min-width:110px"></td>
          <td><input type="text" data-field="dateMin" data-type="datemin" data-coll="processes" data-id="${p.id}" value="${esc(dtText(p.dateMin))}" placeholder="2026-12-24=3" style="min-width:140px"></td>
          <td><button class="btn sm danger" data-act="del" data-coll="processes" data-id="${p.id}">Remove</button></td></tr>`).join('')}</tbody></table></div></div>`).join('')}
      <div class="formrow"><label class="f">New brand<input type="text" id="new-brand" placeholder="Brand name"></label><button class="btn primary" data-act="addBrand">Add brand</button></div>`;
  }
  function setupAssign() {
    const fb = ui.assignBrand;
    const list = S.assignments.filter((a) => M.proc[a.processId] && M.emp[a.empId] && (!fb || M.proc[a.processId].brandId === fb));
    list.sort((a, b) => plabel(a.processId).localeCompare(plabel(b.processId)) || (a.role < b.role ? -1 : 1));
    return `<p class="muted" style="margin-top:0">Owners (primary) work the process every day it operates. Backups are deployed only when owners are off; a backup serves one brand per day. One employee can hold several assignments.</p>
      <div class="bar" style="margin-bottom:8px"><select data-bind="assignBrand"><option value="">All brands</option>${S.brands.map((b) => opt(b.id, b.name, fb)).join('')}</select><span class="muted">${list.length} assignments</span></div>
      <div class="tbl-wrap"><table class="t"><thead><tr><th>Brand · process</th><th>Employee</th><th>Role</th><th></th></tr></thead><tbody>${list.map((a) => `<tr><td>${esc(plabel(a.processId))}</td>
      <td><select data-field="empId" data-coll="assignments" data-id="${a.id}">${S.employees.map((e) => opt(e.id, e.name, a.empId)).join('')}</select></td>
      <td><select data-field="role" data-coll="assignments" data-id="${a.id}">${opt('primary', 'Owner (primary)', a.role)}${opt('backup', 'Backup', a.role)}</select></td>
      <td><button class="btn sm danger" data-act="del" data-coll="assignments" data-id="${a.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>
      <div class="formrow" style="margin-top:12px"><label class="f">Process<select id="new-as-proc">${S.processes.filter((p) => !fb || p.brandId === fb).map((p) => opt(p.id, plabel(p.id), '')).join('')}</select></label>
      <label class="f">Employee<select id="new-as-emp">${S.employees.map((e) => opt(e.id, e.name, '')).join('')}</select></label><label class="f">Role<select id="new-as-role"><option value="primary">Owner (primary)</option><option value="backup">Backup</option></select></label><button class="btn primary" data-act="addAssign">Add assignment</button></div>`;
  }
  function setupHolidays() {
    return `<div class="tbl-wrap"><table class="t"><thead><tr><th>Date</th><th>Name</th><th></th></tr></thead><tbody>${S.holidays.slice().sort((a, b) => a.date.localeCompare(b.date)).map((h) => `<tr><td class="mono">${h.date} <small>${DOW[E.dow(h.date)]}</small></td><td>${esc(h.name)}</td><td><button class="btn sm danger" data-act="delHoliday" data-d="${h.date}">Remove</button></td></tr>`).join('')}</tbody></table></div>
      <div class="formrow" style="margin-top:12px"><label class="f">Date<input type="date" id="new-h-date"></label><label class="f">Name<input type="text" id="new-h-name" placeholder="Holiday name"></label><button class="btn primary" data-act="addHoliday">Add holiday</button></div>`;
  }
  function setupLeaves() {
    const lv = S.leaves.filter((l) => l.date.startsWith(ui.ym)).sort((a, b) => a.date.localeCompare(b.date) || ename(a.empId).localeCompare(ename(b.empId)));
    const cv = (S.covers || []).filter((c) => c.date.startsWith(ui.ym));
    return `<h3>Leaves and comp-offs in ${monthLabel(ui.ym)}</h3><div class="tbl-wrap"><table class="t"><thead><tr><th>Employee</th><th>Date</th><th>Type</th><th>Note</th><th></th></tr></thead><tbody>${lv.map((l) => `<tr><td>${esc(ename(l.empId))}</td><td class="mono">${sd(l.date)}</td><td>${l.type === 'COMPOFF' ? 'Comp-off' : 'Leave'}</td><td>${esc(l.note || '')}</td><td><button class="btn sm danger" data-act="delLeave" data-id="${l.id}">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">None this month.</td></tr>'}</tbody></table></div>
      <p class="muted">Add leave from the Changes tab to see its impact first.</p>
      <h3>Manual cover assignments</h3><div class="tbl-wrap"><table class="t"><thead><tr><th>Date</th><th>Employee</th><th>Covers</th><th></th></tr></thead><tbody>${cv.map((c, i) => `<tr><td class="mono">${sd(c.date)}</td><td>${esc(ename(c.empId))}</td><td>${esc(plabel(c.processId))}</td><td><button class="btn sm danger" data-act="delCover" data-i="${S.covers.indexOf(c)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">None. Covers are created from the conflict resolver.</td></tr>'}</tbody></table></div>`;
  }
  function setupData() {
    return `<div class="stack"><p class="muted" style="margin:0">All data is stored in this browser. Export it, import a saved copy, or reset to the sample dataset.</p>
      <div class="bar"><button class="btn" data-act="exportJson">Show JSON</button><button class="btn" data-act="importJson">Import pasted JSON</button><button class="btn danger" data-act="reset">Reset to sample data</button></div>
      <textarea id="json" rows="12" placeholder="Press 'Show JSON' to export, or paste JSON here and press Import."></textarea></div>`;
  }

  /* ---------- guide ---------- */
  function guide() {
    return `<section class="panel prose"><h2>How Roster Desk works</h2>
      <h3>The model</h3><ul><li><b>Pod</b> has a lead and members. <b>Brand</b> owns one or more <b>processes</b> (CS, ACC, NDR, retention…).</li>
      <li>An <b>assignment</b> links an employee to a process as <b>owner</b> or <b>backup</b>. A single-resource brand is simply one employee owning every process of the brand; a multi-employee brand spreads processes across people or shares a process between them.</li>
      <li>Each process has an <b>operating calendar</b> (365 days, daily except holidays, Mon–Sat with Sundays and holidays off, …), a <b>shift</b>, a <b>minimum headcount</b>, and optional minimums for weekdays or specific dates.</li>
      <li>An employee's <b>own schedule</b> is separate from the brand calendar: weekly off, holiday off, leave, comp-off, unavailable weekdays, preferred off days.</li></ul>
      <h3>How a roster is generated</h3><ul><li>Days when none of an employee's processes operate become automatic offs (Sunday for Mon–Sat processes, holidays for holiday-closed ones). Leave and comp-off are fixed.</li>
      <li>Each full week needs one weekly off. Employees are scheduled most-constrained first: for every candidate day the engine recomputes coverage for the whole company with that person off, and only accepts days that create no new shortfall and keep runs of working days within the limit (6).</li>
      <li>Among safe days it prefers preferred off days, days with spare cover, last month's pattern (stability), regular weekdays, and a fair share of weekend offs.</li>
      <li>If no safe day exists, the weekly off is still placed where it hurts least and the gap is reported. Coverage beats preference; the roster is never silently invalid.</li>
      <li>A repair pass swaps weekly offs inside a week to remove remaining shortfalls.</li></ul>
      <h3>How validation works</h3><ul><li>Coverage per process and day: owners working, plus manual covers, plus backups deployed. A backup can serve several processes of <i>one</i> brand but never two brands on the same day, and not while their own owned process on another brand has an overlapping shift.</li>
      <li><b>Mandatory:</b> coverage shortfalls, no weekly off in a full week, more than 6 working days in a row, working on an unavailable weekday, a process with no owner. <b>Warnings:</b> overlapping shifts, 7-day processes without enough headcount for weekly offs, one absence causing gaps in several brands, manual work on closed days. <b>Preferences:</b> weekly off not on a preferred day. <b>Info:</b> holiday work (comp-off owed).</li></ul>
      <h3>Handling changes</h3><ul><li>The Changes tab previews a leave, comp-off, a date-specific staffing need or a calendar change. It shows new conflicts if you only flag the gaps, and the result of a stable re-plan (how many cells move).</li>
      <li>The conflict resolver ranks fixes: add an already-working person as cover, swap a weekly off inside the week, or call someone in on their off day. Each option is simulated first and only fixes that clear the gap are offered.</li></ul>
      <h3>Assumptions</h3><ul><li>One weekly off per Monday–Sunday week; weeks with fewer than 5 days in the month (month edges) need none, but the 6-day run limit still applies. A week with two or more leave/holiday days needs no separate weekly off.</li>
      <li>Working on a public holiday earns a comp-off (shown as info). Leaves and comp-offs are approved inputs.</li>
      <li>Employees with no owned process follow the processes they back up; if they back none, Mon–Sat with holidays off.</li>
      <li>Previous-month carry-over is not modelled; each month starts a fresh run count.</li>
      <li>In the sample, Lumen Lighting and Tulsi Teas have single owners with no backup. Their December leave and comp-off create real gaps so you can see detection and resolution.</li></ul></section>`;
  }

  /* ---------- modals ---------- */
  function modalHtml() {
    const m = ui.modal; if (!m) return '';
    const close = '<button class="btn sm" data-act="closeModal">Close</button>';
    if (m.type === 'csv') return `<div class="scrim" data-act="closeModal"><div class="modal wide" data-stop><div class="bar" style="justify-content:space-between"><h2>Roster CSV · ${monthLabel(ui.ym)}</h2><div class="bar"><button class="btn primary sm" data-act="copyCsv">Copy</button>${close}</div></div><textarea id="csv" rows="16" readonly>${esc(m.text)}</textarea><small>Paste into Excel or Google Sheets. Codes: W working, WH worked a holiday, WO weekly off, PH holiday off, L leave, CO comp-off.</small></div></div>`;
    if (m.type === 'cell') {
      const e = M.emp[m.e]; const cur = E.cellOf(V.ctx, RO, m.e, m.d);
      const defs = [['W', 'Working', 'Mark as working'], ['WO', 'Weekly off', 'Give a weekly off'], ['L', 'Leave', 'Approved leave'], ['CO', 'Comp-off', 'Approved comp-off'], ['AUTO', 'Reset', 'Back to automatic']];
      return `<div class="scrim" data-act="closeModal"><div class="modal" data-stop><div class="bar" style="justify-content:space-between"><div><h2>${esc(e.name)}</h2><small>${sd(m.d)} · currently ${E.REASON[cur.s] || 'working'}${V.ctx.hol.has(m.d) ? ' · public holiday' : ''}</small></div>${close}</div>
        <div class="opts">${defs.map(([k, l, d], i) => { const pv = m.previews[k]; return `<button class="opt ${cur.s === k ? 'cur' : ''}" data-act="setCell" data-s="${k}"><b>${l}</b><small>${d}</small><small class="${pv.delta > 0 ? 'tag-err' : pv.delta < 0 ? 'tag-ok' : ''}">${pv.delta > 0 ? '+' + pv.delta + ' mandatory conflict' + (pv.delta > 1 ? 's' : '') : pv.delta < 0 ? pv.delta + ' conflicts (improves)' : 'no new conflicts'}</small>${pv.first ? `<small>${esc(pv.first)}</small>` : ''}</button>`; }).join('')}</div>
        <small>Changes are marked as manual edits and are kept when the roster is re-planned. Leave and comp-off are saved to the leaves table.</small></div></div>`;
    }
    if (m.type === 'fix') {
      const iss = m.issue;
      return `<div class="scrim" data-act="closeModal"><div class="modal wide" data-stop><div class="bar" style="justify-content:space-between"><h2>Resolve coverage gap</h2>${close}</div>
        <div class="issue error"><span>${esc(iss.msg)}</span><small>${esc(iss.detail)}</small></div>${suggHtml(iss, m.sugg)}</div></div>`;
    }
    return '';
  }

  /* ---------- actions ---------- */
  function parseDayMin(t) { const o = {}; String(t).split(',').forEach((x) => { const [k, v] = x.split('=').map((s) => s.trim()); const di = DOW.findIndex((d) => d.toLowerCase() === (k || '').slice(0, 3).toLowerCase()); if (di >= 0 && v !== '' && !isNaN(v)) o[di] = Number(v); }); return o; }
  function parseDateMin(t) { const o = {}; String(t).split(',').forEach((x) => { const [k, v] = x.split('=').map((s) => s.trim()); if (/^\d{4}-\d{2}-\d{2}$/.test(k || '') && v !== '' && !isNaN(v)) o[k] = Number(v); }); return o; }
  function removeEmp(id) {
    S.employees = S.employees.filter((e) => e.id !== id); S.assignments = S.assignments.filter((a) => a.empId !== id);
    S.leaves = S.leaves.filter((l) => l.empId !== id); S.covers = (S.covers || []).filter((c) => c.empId !== id);
    S.pods.forEach((p) => { if (p.leadId === id) p.leadId = ''; });
    Object.values(S.rosters).forEach((r) => delete r.cells[id]);
  }
  function removeProc(id) { S.processes = S.processes.filter((p) => p.id !== id); S.assignments = S.assignments.filter((a) => a.processId !== id); S.covers = (S.covers || []).filter((c) => c.processId !== id); }
  const acts = {
    tab: (t) => { ui.tab = t.dataset.k; save(); render(); },
    month: (t) => { ui.ym = shiftMonth(ui.ym, Number(t.dataset.n)); ui.preview = null; save(); render(); },
    generate: () => { E.generate(S, ui.ym); index(); save(); render(); toast('Roster generated'); },
    replan: () => { const before = JSON.stringify(RO.cells); E.generate(S, ui.ym, { keepManual: true, stability: true }); save(); render(); toast('Roster re-planned. Existing weekly offs kept where coverage allows.'); },
    csv: () => { ui.modal = { type: 'csv', text: E.toCSV(S, ui.ym) }; render(); },
    copyCsv: () => { const t = $('#csv'); t.select(); const done = () => toast('Copied'); try { navigator.clipboard.writeText(t.value).then(done, () => { document.execCommand('copy'); done(); }); } catch (e) { try { document.execCommand('copy'); done(); } catch (e2) { /* selected for manual copy */ } } },
    closeModal: (t, ev) => { if (ev.target.closest('[data-stop]') && !ev.target.closest('[data-act="closeModal"]')) return false; ui.modal = null; render(); },
    view: (t) => { ui.view = t.dataset.k; save(); render(); },
    sev: (t) => { ui.sevFilter = t.dataset.k; render(); },
    onlyProblems: (t) => { ui.onlyProblems = t.checked; render(); },
    override: (t) => { ui.override = t.checked; render(); },
    setupTab: (t) => { ui.setup = t.dataset.k; save(); render(); },
    review: () => mutate(() => { RO.status = 'review'; RO.approvals = {}; }, 'Sent to pod leads for review', [], { keepFresh: true }),
    approve: (t) => mutate(() => { RO.approvals = RO.approvals || {}; RO.approvals[t.dataset.id] = !RO.approvals[t.dataset.id]; }, `${M.pod[t.dataset.id].name} ${RO.approvals && RO.approvals[t.dataset.id] ? 'approval withdrawn' : 'approved'} by ${ename(M.pod[t.dataset.id].leadId)}`, [], { keepFresh: true }),
    publish: () => mutate(() => { RO.status = 'published'; }, `Roster published${V.summary.errors ? ' with ' + V.summary.errors + ' open conflicts (override)' : ''}`, [], { keepFresh: true }),
    draft: () => mutate(() => { RO.status = 'draft'; RO.approvals = {}; }, 'Reopened as draft', [], { keepFresh: true }),
    cell: (t) => {
      const e = t.dataset.e, d = t.dataset.d; const previews = {};
      const base = V.summary.errors;
      for (const k of ['W', 'WO', 'L', 'CO', 'AUTO']) {
        const s2 = E.clone(S); E.setCell(s2, ui.ym, e, d, k); const v2 = E.validate(s2, ui.ym);
        const added = v2.issues.filter((i) => i.sev === 'error' && !V.issues.some((x) => x.id === i.id));
        previews[k] = { delta: v2.summary.errors - base, first: added[0] ? added[0].msg : '' };
      }
      ui.modal = { type: 'cell', e, d, previews }; render();
    },
    setCell: (t) => { const { e, d } = ui.modal; const s = t.dataset.s; ui.modal = null; mutate(() => E.setCell(S, ui.ym, e, d, s), `${ename(e)} · ${sd(d)} set to ${s === 'AUTO' ? 'automatic' : s}`, [e], { keepFresh: true }); },
    fix: (t) => { const iss = V.issues.find((i) => i.cat === 'coverage' && i.processId === t.dataset.p && i.date === t.dataset.d); if (!iss) return; ui.modal = { type: 'fix', issue: iss, sugg: E.suggest(S, ui.ym, iss) }; ui.sugg[iss.id] = ui.modal.sugg; render(); },
    autoFix: (t) => {
      const pid = t.dataset.p; let fixed = 0, guard = 0; const log = [];
      const s2 = S; // operate on live state, then persist once
      while (guard++ < 40) {
        const v = E.validate(s2, ui.ym);
        const iss = v.issues.find((i) => i.cat === 'coverage' && i.processId === pid);
        if (!iss) break;
        const sg = E.suggest(s2, ui.ym, iss, 1)[0];
        if (!sg) break;
        E.applyAction(s2, ui.ym, Object.assign({}, sg, { log: null })); fixed++; log.push(sg.text);
      }
      ui.sugg = {};
      mutate(() => {}, fixed ? `Auto-resolved ${fixed} gap day${fixed > 1 ? 's' : ''} on ${plabel(pid)}: ${log.slice(0, 3).join(' ')}${log.length > 3 ? ' …' : ''}` : null, [], { keepFresh: true });
      toast(fixed ? `Resolved ${fixed} day${fixed > 1 ? 's' : ''}` : 'No automatic fix found. Add a backup in Setup › Assignments.');
    },
    suggest: (t) => { const iss = V.issues.find((i) => i.id === t.dataset.id); ui.sugg[iss.id] = E.suggest(S, ui.ym, iss); render(); },
    applySugg: (t) => { const sg = ui.sugg[t.dataset.id][Number(t.dataset.k)]; ui.sugg = {}; ui.modal = null; mutate(() => E.applyAction(S, ui.ym, Object.assign({}, sg, { log: null })), sg.log, sg.empIds, { keepFresh: true }); toast('Applied. Conflicts re-checked.'); },
    preview: () => {
      const ch = changeFromForm(); ui.chEmp = $('#ch-emp') && $('#ch-emp').value; ui.chFrom = $('#ch-from') && $('#ch-from').value; ui.chTo = $('#ch-to') && $('#ch-to').value; ui.chProc = $('#ch-proc') && $('#ch-proc').value; ui.chMin = $('#ch-min') && $('#ch-min').value; ui.chCal = $('#ch-cal') && $('#ch-cal').value;
      if (ch.kind === 'leave' && (!ch.from || !ch.empId)) { toast('Choose an employee and date'); return; }
      const flag = E.previewChange(S, ui.ym, ch, false); const replan = E.previewChange(S, ui.ym, ch, true);
      ui.preview = { ch, before: flag.before, flag: { after: flag.after, added: flag.added, resolved: flag.resolved }, replan: { after: replan.after, added: replan.added, resolved: replan.resolved, cellChanges: replan.cellChanges } };
      render();
    },
    applyChange: (t) => {
      const { ch } = ui.preview; const mode = t.dataset.mode;
      const desc = ch.kind === 'leave' ? `${ename(ch.empId)} ${ch.type === 'COMPOFF' ? 'comp-off' : 'leave'} ${sd(ch.from)}${ch.to !== ch.from ? ' to ' + sd(ch.to) : ''}` : `${plabel(ch.processId)} requirement changed`;
      ui.preview = null;
      mutate(() => { E.applyChange(S, ui.ym, ch); if (mode === 'replan') E.generate(S, ui.ym, { keepManual: true, stability: true }); }, desc + (mode === 'replan' ? ' (re-planned)' : ' (gaps flagged)'), ch.empId ? [ch.empId] : [], { keepFresh: mode === 'replan' });
      toast('Change applied');
    },
    scenario: (t) => {
      const k = t.dataset.k; const days = V.ctx.days;
      const byName = (n) => S.employees.find((e) => e.name === n);
      ui.preview = null;
      if (k === 'solo') { ui.chKind = 'leave'; ui.chEmp = (byName('Rohan Desai') || S.employees[0]).id; ui.chFrom = days[6]; ui.chTo = days[7]; }
      if (k === 'oneofthree') { ui.chKind = 'leave'; ui.chEmp = (byName('Kavya Reddy') || S.employees[0]).id; ui.chFrom = days[9]; ui.chTo = days[11]; }
      if (k === 'sale') { ui.chKind = 'datemin'; const p = S.processes.find((x) => x.name === 'Customer Support' && M.brand[x.brandId].name === 'Cobalt Footwear'); ui.chProc = p ? p.id : S.processes[0].id; ui.chFrom = days.find((d) => E.dow(d) === 0 && d > days[8]); ui.chMin = 2; }
      save(); render(); acts.preview();
    },
    del: (t) => { const { coll, id } = t.dataset; mutate(() => { if (coll === 'employees') removeEmp(id); else if (coll === 'processes') removeProc(id); else if (coll === 'brands') { S.processes.filter((p) => p.brandId === id).forEach((p) => removeProc(p.id)); S.brands = S.brands.filter((b) => b.id !== id); } else S[coll] = S[coll].filter((x) => x.id !== id); }); },
    toggleDay: (t) => { const { coll, id, field, day } = t.dataset; mutate(() => { const it = S[coll].find((x) => x.id === id); const a = it[field] || []; const n = Number(day); it[field] = a.includes(n) ? a.filter((x) => x !== n) : a.concat(n); }); },
    addEmp: () => { const n = $('#new-emp').value.trim(); if (!n) return toast('Enter a name'); mutate(() => S.employees.push({ id: E.uid('e'), name: n, podId: $('#new-emp-pod').value, prefOff: [], unavailDow: [], role: 'Agent' })); },
    addPod: () => { const n = $('#new-pod').value.trim(); if (!n) return toast('Enter a name'); mutate(() => S.pods.push({ id: E.uid('pod'), name: n, leadId: $('#new-pod-lead').value })); },
    addBrand: () => { const n = $('#new-brand').value.trim(); if (!n) return toast('Enter a name'); mutate(() => { const id = E.uid('b'); S.brands.push({ id, name: n }); S.processes.push({ id: E.uid('p'), brandId: id, name: 'Customer Support', calendar: 'NO_SUN_PH', shift: 'GEN', minCoverage: 1, dayMin: {}, dateMin: {} }); }); },
    addProc: (t) => mutate(() => S.processes.push({ id: E.uid('p'), brandId: t.dataset.id, name: 'New process', calendar: 'NO_SUN_PH', shift: 'GEN', minCoverage: 1, dayMin: {}, dateMin: {} })),
    addAssign: () => mutate(() => S.assignments.push({ id: E.uid('as'), empId: $('#new-as-emp').value, processId: $('#new-as-proc').value, role: $('#new-as-role').value })),
    addHoliday: () => { const d = $('#new-h-date').value; if (!d) return toast('Pick a date'); mutate(() => { S.holidays = S.holidays.filter((h) => h.date !== d).concat({ date: d, name: $('#new-h-name').value.trim() || 'Holiday' }); }); },
    delHoliday: (t) => mutate(() => { S.holidays = S.holidays.filter((h) => h.date !== t.dataset.d); }),
    delLeave: (t) => mutate(() => { S.leaves = S.leaves.filter((l) => l.id !== t.dataset.id); }),
    delCover: (t) => mutate(() => { S.covers.splice(Number(t.dataset.i), 1); }),
    exportJson: () => { $('#json').value = JSON.stringify(S, null, 1); },
    importJson: () => { try { const o = JSON.parse($('#json').value); if (!o.employees || !o.processes) throw new Error('missing data'); S = o; S.covers = S.covers || []; S.rosters = S.rosters || {}; save(); render(); toast('Imported'); } catch (e) { toast('Could not import: ' + e.message); } },
    reset: () => { S = window.SampleData.makeSample(); E.generate(S, '2026-12'); ui.ym = '2026-12'; ui.preview = null; save(); render(); toast('Sample data restored'); },
  };

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-act]');
    if (!t) return;
    const fn = acts[t.dataset.act];
    if (!fn) return;
    if (t.dataset.act === 'closeModal') { if (ev.target.closest('[data-stop]') && !ev.target.closest('button[data-act="closeModal"]')) return; }
    if (t.tagName === 'INPUT' && t.type === 'checkbox') return; // handled on change
    fn(t, ev);
  });
  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.matches('input[type=checkbox][data-act]')) { acts[t.dataset.act](t); return; }
    if (t.dataset.bind) {
      const k = t.dataset.bind; ui[k] = t.value; if (k === 'chKind') ui.preview = null; save(); render(); return;
    }
    if (t.dataset.field && t.dataset.coll) {
      const { coll, id, field, type } = t.dataset;
      const it = S[coll].find((x) => x.id === id); if (!it) return;
      let v = t.value;
      if (type === 'num') v = Number(v); else if (type === 'daymin') v = parseDayMin(v); else if (type === 'datemin') v = parseDateMin(v);
      mutate(() => { it[field] = v; });
    }
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && ui.modal) { ui.modal = null; render(); } });

  /* ---------- boot ---------- */
  function boot() {
    loadUI(); load(); index();
    if (!S.rosters[ui.ym] && ui.ym === '2026-12') E.generate(S, ui.ym);
    render();
  }
  boot();
})();
