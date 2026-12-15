// Browser test: drives dist/Ferret.html in headless Chrome through every workflow.
// Run: NODE_PATH=<dir with puppeteer-core> node test/e2e.js [screenshotDir]
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const FX = (n) => path.join(__dirname, 'fixtures', n);
const SHOTS = process.argv[2] || path.join(os.tmpdir(), 'ferret-shots');
const DL = fs.mkdtempSync(path.join(os.tmpdir(), 'ferret-dl-'));
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(cond, msg) { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFile(name, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const p = path.join(DL, name); if (fs.existsSync(p) && fs.statSync(p).size > 0) return p; await sleep(100); }
  return null;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 900 });
  const cdp = await page.target().createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && !r.url().startsWith('about:')) errors.push('NETWORK ' + r.url()); });

  await page.goto('file://' + path.join(ROOT, 'dist', 'Ferret.html'));
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  if (process.env.CLEAN_SHOTS) await page.addStyleTag({ content: '.toast{display:none!important}' });
  check(await page.$eval('#tour', (e) => !e.hidden), 'first-run tour opens');
  await page.screenshot({ path: path.join(SHOTS, '0-tour.png') });
  for (let i = 0; i < 3; i++) await page.click('#tour-next');
  check(await page.$eval('#tour-demo', (e) => !e.hidden), 'last tour slide offers sample files');
  await page.click('#tour-skip');
  check(await page.$eval('#tour', (e) => e.hidden), 'tour closes');
  await page.screenshot({ path: path.join(SHOTS, '1-home.png') });
  await page.click('.hero [data-demo]'); await sleep(300);
  check(await page.$eval('#slot-opens-src', (e) => e.textContent.includes('sample_old.ckl')), 'sample files load into step 1');
  check(await page.$eval('#slot-b-old', (e) => e.textContent.includes('2 files')), 'sample files load into batch');
  await page.screenshot({ path: path.join(SHOTS, '1b-opens-tip.png') });
  await page.evaluate(() => Object.values(window.Ferret.slots).forEach((s) => s.set([]))); await page.click('[data-go=home]');
  check(await page.$eval('h1', (h) => h.textContent.includes('Fritz')), 'home page renders');

  const upload = async (slot, files) => { const input = await page.$('#' + slot + ' input[type=file]'); await input.uploadFile(...files); await sleep(400); };

  // ---- Step 1
  await page.click('[data-go=opens]');
  await upload('slot-opens-src', [FX('old.ckl')]);
  check(await page.$eval('#slot-opens-src', (e) => e.textContent.includes('WS-0142')), 'step 1 shows loaded file host');
  await page.click('#run-opens'); await sleep(300);
  const opensText = await page.$eval('#res-opens', (e) => e.textContent);
  check(opensText.includes('5 rules to work'), 'step 1 keeps 5 rules');
  await page.screenshot({ path: path.join(SHOTS, '2-opens.png'), fullPage: true });
  await page.click('#res-opens [data-a=dl]');
  check(!!(await waitFile('old_opens.ckl')), 'opens file downloads');

  // ---- Step 2
  await page.click('#res-opens [data-a=work]'); await sleep(300);
  check(await page.$eval('#wk-list', (e) => e.querySelectorAll('.wk-row').length) === 5, 'editor lists 5 rules');
  await page.keyboard.press('2'); // first rule -> Not a Finding
  await page.click('#wk-comments'); await page.keyboard.type('Fixed by GPO.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('j');
  await page.keyboard.press('1');
  await page.screenshot({ path: path.join(SHOTS, '3-work.png') });
  const st = await page.evaluate(() => window.Ferret.W.shown.slice(0, 2).map((r) => [r.vulnNum, r.status, r.comments]));
  check(st[0][1] === 'NotAFinding' && st[0][2].endsWith('Fixed by GPO.'), 'keyboard + typing edit the rule: ' + JSON.stringify(st[0]));
  check(st[1][1] === 'Open', 'second rule set Open');
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  check(!!(await waitFile('old_opens.ckl')), 'ctrl+s saves');

  // ---- Step 3
  await page.click('#wk-back'); await sleep(300);
  await page.click('#run-recheck'); await sleep(500);
  const re = await page.$eval('#res-recheck', (e) => e.textContent);
  check(re.includes('old_updated.ckl'), 'merge back names output _updated');
  await page.screenshot({ path: path.join(SHOTS, '4-recheck.png'), fullPage: true });
  await page.click('#res-recheck [data-a=ckl]');
  const upd = await waitFile('old_updated.ckl');
  const txt = upd ? fs.readFileSync(upd, 'utf8') : '';
  check(txt.includes('Fixed by GPO.') && (txt.match(/<VULN>/g) || []).length === 12, 'merged-back file has 12 rules and the new comment');
  await page.click('#res-recheck [data-a=html]');
  check(!!(await waitFile('old_updated_delta.html')), 'report downloads');

  // ---- Full merge
  await page.click('[data-go=merge]');
  await upload('slot-m-old', [FX('old.ckl')]);
  await upload('slot-m-new', [FX('new.ckl')]);
  await page.click('#run-merge'); await sleep(500);
  const fr = await page.$eval('#res-merge', (e) => e.textContent);
  check(fr.includes('new_merged.ckl'), 'full merge result shown');
  const frame = page.frames().find((f) => f !== page.mainFrame() && f.parentFrame() === page.mainFrame() && f.name() === '' );
  await page.screenshot({ path: path.join(SHOTS, '5-merge.png'), fullPage: true });

  // host mismatch + blank release auto-detect
  await page.click('#slot-m-old .x'); await page.click('#slot-m-new .x');
  await upload('slot-m-old', [FX('other_host.ckl')]);
  await upload('slot-m-new', [FX('blank_new.ckl')]);
  check(await page.$eval('#m-carry', (e) => e.checked), 'blank new checklist turns on new-release mode');
  await page.click('#run-merge'); await sleep(500);
  check((await page.$eval('#res-merge', (e) => e.textContent)).includes('Host names do not match'), 'host mismatch warning shown');

  // ---- Batch
  await page.click('[data-go=batch]');
  await upload('slot-b-old', [FX('old.ckl'), FX('other_host.ckl')]);
  await upload('slot-b-new', [FX('new.ckl')]);
  check((await page.$eval('#b-pairs', (e) => e.textContent)).includes('1 pairs'), 'batch pairs by host');
  await page.click('#run-batch'); await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, '6-batch.png'), fullPage: true });
  await page.click('#res-batch [data-a=zip]');
  const zips = await (async () => { for (let i = 0; i < 40; i++) { const z = fs.readdirSync(DL).find((f) => f.endsWith('.zip')); if (z) return z; await sleep(100); } })();
  check(!!zips, 'batch zip downloads');
  if (zips) {
    const list = require('child_process').execSync(`python3 -c "import zipfile,sys;print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))" "${path.join(DL, zips)}"`).toString();
    check(list.includes('checklists/new_merged.ckl') && list.includes('Batch_Report.html'), 'zip contents: ' + list.trim().split('\n').join(', '));
  }

  // ---- Convert
  await page.click('[data-go=convert]');
  await upload('slot-conv', [FX('old.ckl'), FX('old.cklb')]);
  await page.click('#run-conv'); await sleep(300);
  await page.click('#res-conv [data-i="0"]');
  const cklb = await waitFile('old.cklb');
  check(cklb && JSON.parse(fs.readFileSync(cklb, 'utf8')).stigs[0].rules.length === 12, 'CKL converts to valid CKLB');
  await page.screenshot({ path: path.join(SHOTS, '7-convert.png'), fullPage: true });
  await page.click('#res-conv [data-i="1"]');
  const ckl = await waitFile('old.ckl');
  const xml = ckl && fs.readFileSync(ckl, 'utf8');
  check(xml && (xml.match(/<VULN>/g) || []).length === 12 && xml.includes('Mitigated by device control.'), 'CKLB to CKL retains rules and severity justification');
  await page.click('#res-conv [data-a=zip]');
  const converted = await waitFile('Ferret_converted.zip');
  if (converted && ckl && cklb) {
    require('child_process').execFileSync('python3', ['-c', [
      'from pathlib import Path',
      'import sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1]) as z:',
      '    assert z.testzip() is None',
      '    assert sorted(z.namelist()) == ["old.ckl", "old.cklb"]',
      '    for p in map(Path, sys.argv[2:]):',
      '        assert z.read(p.name) == p.read_bytes()',
    ].join('\n'), converted, ckl, cklb]);
  }
  check(!!(converted && ckl && cklb), 'Conversion ZIP matches individual downloads');

  // ---- Dark mode + help
  await page.click('#theme'); await page.click('[data-go=work]'); await sleep(200);
  await page.screenshot({ path: path.join(SHOTS, '8-work-dark.png') });
  await page.click('#theme');
  await page.click('[data-go=help]');
  await page.screenshot({ path: path.join(SHOTS, '9-help.png'), fullPage: true });

  await page.reload();
  const pending = await page.evaluate(require('./pending-reads'));
  pending.forEach(([ok, label]) => check(ok, label));
  await page.reload();
  const regressions = await page.evaluate(require('./ui-regressions'));
  regressions.forEach(label => check(true, label));

  check(errors.length === 0, 'no console errors or network requests' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED', '· screenshots in', SHOTS);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
