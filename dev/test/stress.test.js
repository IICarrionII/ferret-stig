// node --test dev/test/stress.test.js (built-in Node modules only)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const F = require('../src/core');
const sample = JSON.parse(readFileSync(join(__dirname, '../../samples/old.cklb'), 'utf8'));

function makeChecklist(groups, copies, scan = false) {
  const stigs = Array.from({ length: groups }, (_, g) => {
    const source = sample.stigs[0], uuid = randomUUID();
    const rules = [];
    for (let i = 0; i < copies; i++) {
      for (const r of source.rules) {
        const id = r.group_id + '-' + i;
        const ruleId = r.rule_id.replace('253', String(1000 + i));
        rules.push({ ...r, uuid: randomUUID(), stig_uuid: uuid, group_id: id,
          rule_version: r.rule_version + '-' + i, rule_id: ruleId, rule_id_src: ruleId,
          comments: scan ? '' : 'QA ' + g + ' / ' + id, overrides: scan ? {} : r.overrides,
          status: scan ? 'not_reviewed' : r.status });
      }
    }
    return { ...source, stig_id: 'QA_' + g, stig_name: 'QA ' + g, uuid, size: rules.length, rules };
  });
  if (scan) stigs.reverse();
  return F.parseChecklist(JSON.stringify({ ...sample, stigs }), scan ? 'scan.cklb' : 'full.cklb');
}

for (const [groups, copies] of [[1, 2000], [40, 25]]) {
  test(groups + (groups === 1 ? ' STIG, ' : ' STIGs, ') + groups * copies * 12 + ' rules, reordered scan and partial merge', () => {
    const old = makeChecklist(groups, copies), scan = makeChecklist(groups, copies, true);
    const n = groups * copies * 12;
    const result = F.merge(old, scan, { carryStatus: true });
    assert.equal(result.rows.length, n);
    assert.equal(result.stats.statuses, groups * copies * 11);
    assert.equal(result.warnings.length, 0);
    for (const [i, s] of result.output.stigs.entries()) {
      const source = old.stigs[groups - 1 - i];
      assert.equal(s.id, source.id);
      for (const [j, r] of s.rules.entries()) {
        const o = source.rules[j];
        assert.equal(r.comments, o.comments);
        assert.equal(r.status, o.status);
        assert.equal(r.sevOverride, o.sevOverride);
        assert.equal(r.sevJustification, o.sevJustification);
      }
    }
    const work = F.exportOpens(old);
    assert.equal(work.kept.length, groups * copies * 5);
    const loaded = F.parseChecklist(work.output.serialize(), 'worked.cklb');
    for (const s of loaded.stigs) {
      assert.equal(s.raw.size, s.rules.length);
      assert.equal(s.rules.length, copies * 5);
      s.rules[0].comments = 'Worked ' + s.id;
    }
    const merged = F.merge(old, loaded, { partial: true });
    assert.equal(merged.rows.filter(r => r.change === 'Not Re-checked').length, groups * copies * 7);
    for (const [i, s] of merged.output.stigs.entries()) {
      assert.equal(s.rules[0].comments, 'Worked ' + s.id);
      assert.equal(s.rules.length, copies * 12);
      for (let j = 1; j < s.rules.length; j++) assert.equal(s.rules[j].comments, old.stigs[i].rules[j].comments);
    }
    assert.equal(old.rules.length, n);
    assert.equal(scan.rules[0].comments, '');
  });
}

test('Missing, empty and reordered STIGs with reused rule identifiers', () => {
  const old = makeChecklist(3, 1), scan = makeChecklist(3, 1, true);
  scan.json.stigs[1].stig_id = 'unmatched';
  const changed = F.parseChecklist(scan.serialize(), 'changed.cklb');
  const full = F.merge(old, changed);
  assert.equal(full.warnings.length, 2);
  const table = F.buildReport(full).split('<tbody>').pop();
  assert.equal((table.match(/QA 2  V/g) || []).length, 12);
  assert.equal((table.match(/QA 0  V/g) || []).length, 12);
  assert.equal(full.rows.filter(r => r.change === 'New Rule').length, 12);
  assert.ok(full.output.stigs[1].rules.every(r => r.comments === ''));
  old.stigs[1].rules.forEach(r => { r.status = 'NotAFinding'; });
  const work = F.exportOpens(old).output;
  assert.equal(work.stigs[1].rules.length, 0);
  assert.equal(work.stigs[1].raw.size, 0);
  const back = F.merge(old, work, { partial: true });
  assert.ok(back.output.stigs[1].rules.every(r => r.status === 'NotAFinding'));
});
