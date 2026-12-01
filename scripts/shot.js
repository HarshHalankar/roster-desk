const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await p.goto('file:///home/claude/roster-desk/dist/index.html');
  await p.waitForSelector('.kpis');
  const out = '/tmp/claude-0/-home-claude/ee324a9f-9eaa-586e-9e0c-13e406fc87f5/scratchpad/';
  await p.screenshot({ path: out + 'overview.png' });
  for (const [k, n] of [['roster', 'roster'], ['coverage', 'coverage'], ['conflicts', 'conflicts'], ['changes', 'changes'], ['setup', 'setup']]) {
    await p.click(`[data-act=tab][data-k=${k}]`); await p.screenshot({ path: out + n + '.png' });
  }
  console.log(errs.join('\n') || 'no errors');
  await b.close();
})();
