// Run: node --test test/   (needs @xmldom/xmldom on NODE_PATH)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const F = require('../src/core.js');
F.useXml(DOMParser, XMLSerializer);

const fx = (n) => F.parseChecklist(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'), n);
const byVuln = (cl, v) => cl.rules.find((r) => r.vulnNum === v);
const row = (res, v) => res.rows.find((r) => r.vulnNum === v);

test('parses CKL and CKLB into the same model', () => {
  const a = fx('old.ckl'), b = fx('old.cklb');
  assert.equal(a.format, 'ckl'); assert.equal(b.format, 'cklb');
  assert.equal(a.host, 'WS-0142'); assert.equal(b.host, 'WS-0142');
  assert.equal(a.rules.length, 12); assert.equal(b.rules.length, 12);
  for (const r of a.rules) {
    const o = byVuln(b, r.vulnNum);
    assert.ok(o, r.vulnNum);
    assert.equal(o.status, r.status); assert.equal(o.comments, r.comments); assert.equal(o.details, r.details);
    assert.equal(o.cat, r.cat); assert.equal(o.ruleVer, r.ruleVer); assert.equal(o.sevOverride, r.sevOverride);
    assert.equal(o.sevJustification, r.sevJustification);
  }
  assert.equal(byVuln(a, 'V-253007').cat, 'CAT III'); // high overridden to low
});

test('rejects files that are not checklists', () => {
  assert.throws(() => F.parseChecklist('hello', 'x.txt'));
  assert.throws(() => F.parseChecklist('<html></html>', 'x.html'), /CHECKLIST/);
  assert.throws(() => F.parseChecklist('{"a":1}', 'x.json'), /stigs/);
});

test('full scan merge: new status wins, old annotations carry forward', () => {
  const res = F.merge(fx('old.ckl'), fx('new.ckl'));
  const out = res.output;
  assert.equal(row(res, 'V-253001').change, 'Fixed');
  assert.equal(row(res, 'V-253002').change, 'Still Open');
  assert.equal(row(res, 'V-253003').change, 'Regressed');
  assert.equal(row(res, 'V-253005').change, 'Newly Open');
  assert.equal(row(res, 'V-253013').change, 'New Rule');
  assert.equal(row(res, 'V-253011').change, 'Removed Rule');
  assert.match(row(res, 'V-253999').note, /Renumbered: was V-253008/);
  assert.match(row(res, 'V-253004').note, /revised/);
  // annotations
  assert.equal(byVuln(out, 'V-253002').comments, 'Waiting on GPO change ticket 5513.');
  assert.equal(byVuln(out, 'V-253001').details, 'Threshold is 10.');
  assert.equal(byVuln(out, 'V-253001').status, 'NotAFinding');
  assert.equal(byVuln(out, 'V-253007').sevOverride, 'low');
  assert.equal(byVuln(out, 'V-253007').sevJustification, 'Mitigated by device control.');
  // removed rule is not in output, new rule is
  assert.equal(byVuln(out, 'V-253011'), undefined);
  assert.ok(byVuln(out, 'V-253013'));
  assert.equal(res.stigs[0].benchmarkChanged, true);
  assert.equal(res.warnings.length, 0);
  // inputs untouched
  assert.equal(byVuln(fx('new.ckl'), 'V-253002').comments, '');
});

test('merged CKL round-trips and keeps STIG Viewer formatting', () => {
  const res = F.merge(fx('old.ckl'), fx('new.ckl'));
  const text = res.output.serialize();
  assert.match(text, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<!--DISA STIG Viewer :: 2.17-->\n<CHECKLIST>/);
  assert.doesNotMatch(text, /<[A-Z_]+\/>/);
  assert.match(text, /<HOST_MAC><\/HOST_MAC>/);
  const again = F.parseChecklist(text, 'm.ckl');
  assert.equal(again.rules.length, 12);
  assert.equal(byVuln(again, 'V-253012').comments, 'Vendor app breaks with logging on; risk accepted.');
  // untouched file serializes to (nearly) the same bytes
  const orig = fs.readFileSync(path.join(__dirname, 'fixtures', 'old.ckl'), 'utf8');
  assert.equal(fx('old.ckl').serialize(), orig);
});

test('host mismatch produces a warning', () => {
  const res = F.merge(fx('other_host.ckl'), fx('new.ckl'));
  assert.ok(res.warnings.some((w) => /Host names do not match/.test(w)));
});

test('new release mode carries old statuses into a blank checklist', () => {
  const plain = F.merge(fx('old.ckl'), fx('blank_new.ckl'));
  assert.equal(byVuln(plain.output, 'V-253006').status, 'Not_Reviewed');
  const res = F.merge(fx('old.ckl'), fx('blank_new.ckl'), { carryStatus: true });
  const out = res.output;
  assert.equal(byVuln(out, 'V-253006').status, 'NotAFinding');
  assert.equal(byVuln(out, 'V-253001').status, 'Open');
  assert.equal(byVuln(out, 'V-253005').status, 'Not_Reviewed'); // was Not_Reviewed
  assert.equal(byVuln(out, 'V-253007').status, 'Not_Applicable');
  assert.equal(row(res, 'V-253006').change, 'Unchanged');
  assert.ok(row(res, 'V-253006').carried);
  assert.match(row(res, 'V-253002').note, /revised.*re-verify/);
  assert.equal(res.stats.statuses, 11);
});

test('monthly cycle: export opens, work them, merge back with partial', () => {
  const full = fx('old.ckl');
  const ex = F.exportOpens(full);
  assert.equal(ex.kept.length, 5); // 4 Open + 1 Not_Reviewed
  assert.equal(ex.output.rules.length, 5);
  assert.equal(ex.name, 'old_opens.ckl');
  assert.equal(full.rules.length, 12, 'source untouched');

  const worked = F.parseChecklist(ex.output.serialize(), 'old_opens.ckl');
  byVuln(worked, 'V-253001').status = 'NotAFinding';
  byVuln(worked, 'V-253001').comments = 'Fixed by GPO 2026-07-03.';
  byVuln(worked, 'V-253005').status = 'Open';

  const res = F.merge(full, worked, { partial: true });
  const out = res.output;
  assert.equal(out.rules.length, 12);
  assert.equal(byVuln(out, 'V-253001').status, 'NotAFinding');
  assert.equal(byVuln(out, 'V-253001').comments, 'Fixed by GPO 2026-07-03.');
  assert.equal(byVuln(out, 'V-253001').details, 'Threshold is 10.');
  assert.equal(byVuln(out, 'V-253010').comments, 'Checked 2026-06-02 by JD.');
  assert.equal(row(res, 'V-253001').change, 'Fixed');
  assert.equal(row(res, 'V-253005').change, 'Newly Open');
  assert.equal(row(res, 'V-253010').change, 'Not Re-checked');
  assert.equal(F.defaultMergeName(full, worked, { partial: true }), 'old_updated.ckl');
});

test('export opens with CAT filter', () => {
  const ex = F.exportOpens(fx('old.ckl'), { statuses: ['Open'], cats: ['CAT I', 'CAT II'] });
  assert.deepEqual(ex.kept.map((k) => k.vulnNum).sort(), ['V-253001', 'V-253002', 'V-253004', 'V-253012']);
  const exb = F.exportOpens(fx('old.cklb'), { statuses: ['Open'] });
  assert.equal(exb.output.rules.length, 4);
  assert.equal(JSON.parse(exb.output.serialize()).stigs[0].rules.length, 4);
});

test('cross-format merge: CKLB old + CKL new, output as CKLB', () => {
  const res = F.merge(fx('old.cklb'), fx('new.ckl'), { format: 'cklb' });
  assert.equal(res.output.format, 'cklb');
  const j = JSON.parse(res.output.serialize());
  const r2 = j.stigs[0].rules.find((r) => r.group_id === 'V-253002');
  assert.equal(r2.status, 'open');
  assert.equal(r2.comments, 'Waiting on GPO change ticket 5513.');
  const r7 = j.stigs[0].rules.find((r) => r.group_id === 'V-253007');
  assert.deepEqual(r7.overrides.severity, { severity: 'low', reason: 'Mitigated by device control.' });
});

test('CKL -> CKLB -> CKL conversion keeps every field', () => {
  const a = fx('old.ckl');
  const b = F.toCklb(a);
  const c = F.toCkl(b);
  assert.equal(c.rules.length, a.rules.length);
  assert.equal(c.host, 'WS-0142');
  assert.equal(c.stigs[0].id, 'MS_Windows_11_STIG');
  assert.equal(c.stigs[0].release, a.stigs[0].release);
  for (const r of a.rules) {
    const x = byVuln(c, r.vulnNum);
    const d1 = r.data(), d2 = x.data();
    for (const k of ['Rule_ID', 'Rule_Ver', 'Rule_Title', 'Vuln_Discuss', 'Check_Content', 'Fix_Text', 'Severity', 'CCI_REF']) {
      assert.deepEqual(d2[k], d1[k], k);
    }
    assert.equal(x.status, r.status); assert.equal(x.comments, r.comments); assert.equal(x.sevOverride, r.sevOverride);
  }
  assert.match(c.serialize(), /&lt;do things&gt; &amp; more/);
});

test('batch pairing by host and file name', () => {
  const o1 = fx('old.ckl'), o2 = fx('other_host.ckl'), n1 = fx('new.ckl');
  const p = F.pairBatch([o2, o1], [n1]);
  assert.equal(p.pairs.length, 1);
  assert.equal(p.pairs[0].old, o1);
  assert.equal(p.unmatchedOld.length, 1);
});

test('reports and CSV', () => {
  const res = F.merge(fx('old.ckl'), fx('new.ckl'));
  const html = F.buildReport(res, { outName: 'x.ckl' });
  assert.match(html, /STIG Delta Report/);
  assert.match(html, /Regressed/);
  assert.doesNotMatch(html, /<do things>/);
  const csv = F.toCsv(res.rows, F.DELTA_COLS);
  assert.ok(csv.startsWith('﻿STIG,Vuln ID'));
  assert.equal(csv.trim().split('\r\n').length, res.rows.length + 1);
  const poam = F.poamRows(res.output);
  assert.equal(poam.length, res.output.rules.filter((r) => r.status === 'Open').length);
  const b = F.buildBatchReport([{ name: 'a.ckl', res }]);
  assert.match(b, /Batch/);
});

test('zip writer produces a valid archive', () => {
  const z = F.makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'dir/b.txt', data: 'world' }]);
  const tmp = path.join(require('os').tmpdir(), 'ferret-test.zip');
  fs.writeFileSync(tmp, z);
  const out = require('child_process').execSync(`python3 -c "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.read('dir/b.txt').decode())" ${tmp}`).toString().trim();
  assert.equal(out, 'world');
});
