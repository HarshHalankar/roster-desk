const { chromium } = require('playwright');
const out = '/tmp/claude-0/-home-claude/ee324a9f-9eaa-586e-9e0c-13e406fc87f5/scratchpad/';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
  await p.goto('file:///home/claude/roster-desk/dist/index.html'); await p.waitForSelector('.kpis');
  // scenario 1: single resource owner out
  await p.click('[data-act=tab][data-k=changes]'); await p.click('[data-act=scenario][data-k=solo]');
  await p.waitForSelector('[data-act=applyChange]'); await p.screenshot({ path: out + 'change-solo.png' });
  await p.click('[data-act=applyChange][data-mode=flag]');
  await p.click('[data-act=tab][data-k=conflicts]'); 
  const btn = await p.$('[data-act=suggest]'); await btn.click();
  await p.screenshot({ path: out + 'conflict-fix.png' });
  const ap = await p.$('[data-act=applySugg]'); if (ap) await ap.click();
  console.log('errors after apply:', await p.textContent('.badge').catch(() => 'none'));
  // scenario 3 sale
  await p.click('[data-act=tab][data-k=changes]'); await p.click('[data-act=scenario][data-k=sale]');
  await p.waitForSelector('[data-act=applyChange]'); await p.screenshot({ path: out + 'change-sale.png' });
  // cell modal
  await p.click('[data-act=tab][data-k=roster]'); await p.click('.cell[data-e=a12][data-d="2026-12-10"]'); await p.screenshot({ path: out + 'cell-modal.png' });
  await p.keyboard.press('Escape');
  for (const v of ['pod', 'brand', 'process', 'employee']) { await p.click(`[data-act=view][data-k=${v}]`); await p.screenshot({ path: out + 'view-' + v + '.png' }); }
  await p.click('[data-act=csv]'); await p.screenshot({ path: out + 'csv.png' });
  console.log(errs.join('\n') || 'no page errors');
  const m = await b.newPage({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
  await m.goto('file:///home/claude/roster-desk/dist/index.html'); await m.waitForSelector('.kpis'); await m.screenshot({ path: out + 'mobile.png' });
  console.log('mobile overflow', await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1));
  await b.close();
})();
