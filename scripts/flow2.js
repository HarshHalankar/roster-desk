const { chromium } = require('playwright');
const out = '/tmp/claude-0/-home-claude/ee324a9f-9eaa-586e-9e0c-13e406fc87f5/scratchpad/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
  await p.goto('file:///home/claude/roster-desk/dist/index.html'); await p.waitForSelector('.kpis');
  await p.click('[data-act=tab][data-k=roster]'); await p.click('.cell[data-e=a12][data-d="2026-12-10"]'); await p.screenshot({ path: out + 'cell-modal.png' });
  await p.keyboard.press('Escape');
  await p.click('[data-act=view][data-k=brand]'); await p.selectOption('[data-bind=brand]', 'b02'); await p.screenshot({ path: out + 'view-brand.png' });
  await p.click('[data-act=view][data-k=employee]'); await p.screenshot({ path: out + 'view-employee.png' });
  // Conflicts: autoFix
  await p.click('[data-act=tab][data-k=conflicts]'); await p.click('[data-act=autoFix]');
  console.log('badge after autofix:', await p.textContent('.badge').catch(() => 'none (0 errors)'));
  // click red cell in coverage tab if any
  await p.click('[data-act=tab][data-k=coverage]');
  const red = await p.$('.mx.short'); if (red) { await red.click(); await p.screenshot({ path: out + 'fix-modal.png' }); }
  console.log(errs.join('\n') || 'no page errors');
  await b.close();
})();
