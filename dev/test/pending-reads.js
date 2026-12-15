// Control completion order without relying on the speed of local disk reads.
module.exports = async function pendingReads() {
  const original = window.FileReader;
  const reads = [];
  const results = [];
  const $ = s => document.querySelector(s);
  const check = (condition, label) => results.push([!!condition, label]);
  const { slots } = Ferret;
  function start(id, name) {
    slots[id].load([new File([FERRET_SAMPLES[name] || 'invalid'], name)]);
    return reads.shift();
  }
  window.FileReader = class {
    readAsText(file) {
      reads.push(async () => {
        this.result = await file.text();
        this.onload();
        await new Promise(resolve => setTimeout(resolve, 0));
      });
    }
  };
  try {
    $('#tour-skip').click();
    $('.hero [data-demo]').click();
    Ferret.go('merge');
    $('#run-merge').click();
    const slow = start('slot-m-new', 'blank_new.ckl');
    check(!$('#res-merge button'), 'Pending replacement removes previous downloads immediately');
    $('#run-merge').click();
    check(!$('#res-merge button'), 'Cannot rebuild from outdated input during read');
    await start('slot-m-new', 'new.ckl')();
    await slow();
    check(slots['slot-m-new'].value.fileName === 'new.ckl' && !$('#m-carry').checked,
      'Late blank cannot overwrite newer scan or mode');
    $('#run-merge').click();
    check($('#res-merge [data-a=ckl]'), 'Can rebuild after newest read finishes');
    await start('slot-m-new', 'broken.ckl')();
    check(!$('#res-merge button') && $('#toast').textContent, 'Rejected input leaves no stale downloads');
    const left = start('slot-m-old', 'old.ckl');
    const right = start('slot-m-new', 'new.ckl');
    await left();
    check($('#run-merge').disabled, 'Merge waits for both slots to finish');
    await right();
    check(!$('#run-merge').disabled, 'Merge enabled after both slots finish');
    const pending = start('slot-m-old', 'new.ckl');
    $('#slot-m-old .x').click();
    await pending();
    check(!slots['slot-m-old'].value, 'Remove cancels pending replacement');
    Ferret.go('convert');
    $('#run-conv').click();
    const add = start('slot-conv', 'new.ckl');
    $('#slot-conv .x').click();
    await add();
    check(!slots['slot-conv'].files.length && !$('#res-conv button'), 'Clear cancels pending additions');
    const first = start('slot-conv', 'old.ckl');
    const second = start('slot-conv', 'new.ckl');
    await second();
    $('#run-conv').click();
    check(!$('#res-conv button'), 'Conversion waits for all additions');
    await first();
    $('#run-conv').click();
    check(slots['slot-conv'].files.length === 2 && $('#res-conv [data-a=zip]'),
      'Concurrent additions both survive and enable ZIP');
    Ferret.go('batch');
    const extra = start('slot-b-new', 'new.ckl');
    $('#slot-b-old .x').click();
    await extra();
    check($('#run-batch').disabled, 'Late batch read cannot enable merge without pairs');
    const sample = start('slot-opens-src', 'new.ckl');
    $('.hero [data-demo]').click();
    await sample();
    check(slots['slot-opens-src'].value.fileName === 'sample_old.ckl', 'Demo supersedes pending reads');
  } finally {
    window.FileReader = original;
  }
  return results;
};
