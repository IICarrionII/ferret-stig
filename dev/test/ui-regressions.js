// Run in a fresh Ferret page via page.evaluate. Uses the build's embedded samples.
module.exports = function uiRegressions() {
  const $ = selector => document.querySelector(selector);
  const click = selector => $(selector).click();
  const select = (selector, value) => {
    $(selector).value = value;
    $(selector).dispatchEvent(new Event('change', { bubbles: true }));
  };
  const load = (id, ...names) => Ferret.slots[id].set(names.map(name =>
    FerretCore.parseChecklist(FERRET_SAMPLES[name], name)));
  const passed = [];
  function check(ok, label) {
    if (!ok) throw new Error(label);
    passed.push(label);
  }
  function rebuildThenChange(page, action, change, label) {
    click('#run-' + page);
    const out = $('#res-' + page);
    if (!out.querySelector(action + ':enabled')) throw new Error('Missing result before ' + label);
    change();
    check(!out.hasChildNodes(), label);
  }

  click('#tour-skip');
  Ferret.go('opens');
  click('#run-opens');
  check($('#res-opens .err'), 'Pull Opens validates missing input');
  click('#p-opens [data-demo]');
  check(!$('#res-opens').hasChildNodes(), 'Sample clears missing-input error');
  const opens = (change, label) => rebuildThenChange('opens', '[data-a=dl]', change, label);
  opens(() => click('[name=op-cat]'), 'Severity filter clears worklist');
  opens(() => click('[name=op-st][value=Not_Reviewed]'), 'Status filter clears worklist');
  click('[name=op-st][value=Open]');
  click('#run-opens');
  check($('#res-opens .err'), 'Missing status shows error');
  click('[name=op-st][value=Open]');
  check(!$('#res-opens .err'), 'Restoring status clears error');
  click('[name=op-cat]');
  opens(() => load('slot-opens-src', 'new.ckl'), 'Replacement clears worklist');
  opens(() => click('#slot-opens-src .x'), 'Removal clears worklist');

  Ferret.go('merge');
  const merge = (change, label) => rebuildThenChange('merge', '[data-a=ckl]', change, label);
  const carry = $('#m-carry');
  merge(() => select('#m-fmt', 'cklb'), 'Format clears merge');
  merge(() => click('#m-changes'), 'Report option clears merge');
  merge(() => load('slot-m-new', 'blank_new.ckl'), 'Replacement clears merge');
  check(carry.checked, 'Blank enables release mode');
  merge(() => load('slot-m-new', 'new.ckl'), 'Scan replaces blank result');
  check(!carry.checked, 'Scan resets automatic mode');
  load('slot-m-new', 'blank_new.ckl');
  merge(() => click('#slot-m-old .x'), 'Removing old clears merge');
  check(!carry.checked, 'Incomplete pair resets automatic mode');
  load('slot-m-old', 'old.ckl');
  check(carry.checked, 'Blank loaded first also works');
  merge(() => click('#slot-m-new .x'), 'Removing new clears merge');
  check(!carry.checked, 'Removing blank resets automatic mode');
  load('slot-m-new', 'new.ckl');
  merge(() => click('#m-carry'), 'Release option clears merge');
  load('slot-m-new', 'new.ckl');
  check(carry.checked, 'Manual on survives scan replacement');
  click('#m-carry');
  load('slot-m-new', 'blank_new.ckl');
  check(!carry.checked, 'Manual off survives blank replacement');

  Ferret.go('convert');
  const convert = (change, label) => rebuildThenChange('conv', '[data-i="0"]', change, label);
  convert(() => select('#conv-fmt', 'cklb'), 'Format clears conversion');
  convert(() => load('slot-conv', 'old.ckl', 'new.ckl'), 'File list change clears conversion');
  rebuildThenChange('conv', '[data-a=zip]', () => click('#slot-conv .x'), 'Clear removes individual and ZIP downloads');

  Ferret.go('batch');
  rebuildThenChange('batch', '[data-a=zip]', () => select('#b-mode', 'carry'), 'Batch mode clears ZIP');
  Ferret.go('opens');
  load('slot-opens-src', 'old.ckl');
  click('#run-opens');
  click('#res-opens [data-a=work]');
  const original = $('.wk-ids .tag').textContent;
  for (const [value, cat, style] of [['low', 'III', 'mute'], ['high', 'I', 'bad'], ['medium', 'II', 'warn']]) {
    select('#wk-sev', value);
    const badge = $('.wk-ids .tag');
    check(badge.textContent === 'CAT ' + cat && badge.classList.contains(style) &&
      $('.wk-row.sel > div:nth-child(2)').textContent === cat, 'Immediate CAT ' + cat + ' badge and row');
  }
  select('#wk-sev', '');
  check($('.wk-ids .tag').textContent === original, 'Removing override restores original CAT');
  click('#wk-back');
  rebuildThenChange('recheck', '[data-a=ckl]', () => select('#re-fmt', 'cklb'), 'Merge back format clears result');
  const cklb = FerretCore.toCklb(FerretCore.parseChecklist(FERRET_SAMPLES['old.ckl'], 'old.ckl'));
  cklb.fileName = 'QA---2026--export.cklb';
  const converted = FerretCore.toCkl(cklb);
  check(converted.rules.length === 12 && converted.fileName === 'QA---2026--export.ckl',
    'Consecutive hyphens in the filename produce valid XML without renaming the output');
  return passed;
};
