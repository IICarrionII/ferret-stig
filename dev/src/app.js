/* Ferret UI. Plain JavaScript, no frameworks, no network. */
(function () {
  'use strict';
  var F = window.FerretCore;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };
  var esc = F.htmlEsc;
  var SL = F.STATUS_LABEL;

  // ------------------------------------------------------------ helpers --

  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }

  function download(name, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function mimeFor(cl) { return cl.format === 'cklb' ? 'application/json' : 'application/xml'; }
  function saveChecklist(cl, name) { download(name, cl.serialize(), mimeFor(cl)); toast('Saved ' + name); }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        try { resolve(F.parseChecklist(r.result, file.name)); } catch (e) { reject(e); }
      };
      r.onerror = function () { reject(new Error('Could not read ' + file.name)); };
      r.readAsText(file);
    });
  }

  function describe(cl) {
    var s = cl.summary();
    return [
      cl.host ? 'Host <b>' + esc(cl.host) + '</b>' : 'No host name',
      cl.stigs.map(function (x) { return esc(x.title || x.id) + (x.version ? ' V' + esc(x.version) : '') + (x.release ? ' · ' + esc(x.release.replace(/Benchmark Date:.*/, '').trim()) : ''); }).join('<br>'),
      s.total + ' rules · <span class="tag st-Open">' + s.byStatus.Open + ' open</span> <span class="tag st-Not_Reviewed">' + s.byStatus.Not_Reviewed + ' not reviewed</span>'
    ].join('<br>');
  }

  function errHtml(e) { return '<div class="msg err"><b>That didn\'t work.</b> ' + esc(e && e.message || e) + '</div>'; }

  // --------------------------------------------------------- file slots --

  var slots = {};
  // A drop target that holds one checklist (or many with multi:true).
  function Slot(id, label, hint, multi, onChange) {
    var el = document.getElementById(id);
    var self = this;
    this.el = el; this.files = []; this.multi = !!multi; this.label = label; this.hint = hint; this.onChange = onChange;
    this.generation = 0; this.pending = 0;
    el.classList.add('slot');
    el.addEventListener('click', function (e) {
      if (e.target.closest('.x')) return;
      self.input.click();
    });
    el.addEventListener('dragover', function (e) { e.preventDefault(); e.stopPropagation(); el.classList.add('drag'); });
    el.addEventListener('dragleave', function () { el.classList.remove('drag'); });
    el.addEventListener('drop', function (e) {
      e.preventDefault(); e.stopPropagation(); el.classList.remove('drag');
      self.load(e.dataTransfer.files);
    });
    this.render();
    slots[id] = this;
  }
  Slot.prototype.render = function () {
    var self = this, el = this.el, h;
    el.classList.toggle('full', this.files.length > 0);
    if (!this.files.length) {
      h = '<div class="lbl">' + esc(this.label) + '</div><div class="hint">' + esc(this.hint) + '</div>' +
        '<div class="hint" style="margin-top:8px">Drop ' + (this.multi ? 'files' : 'a file') + ' here or click to browse (.ckl or .cklb)</div>';
    } else if (!this.multi) {
      var cl = this.files[0];
      h = '<div class="lbl">' + esc(this.label) + '</div><button class="x" title="Remove">&times;</button>' +
        '<div class="file"><span class="fmt ' + cl.format + '">' + cl.format.toUpperCase() + '</span><div><div class="fname">' + esc(cl.fileName) + '</div><div class="fmeta">' + describe(cl) + '</div></div></div>';
    } else {
      h = '<div class="lbl">' + esc(this.label) + ' · ' + this.files.length + ' files</div><button class="x" title="Clear">&times;</button><div class="list">' +
        this.files.map(function (cl) { return '<div><span class="fmt ' + cl.format + '" style="font-size:9px;padding:1px 4px;border-radius:3px;color:#fff;background:' + (cl.format === 'ckl' ? '#1B2A41' : '#B9772F') + '">' + cl.format.toUpperCase() + '</span> ' + esc(cl.fileName) + (cl.host ? ' · <b>' + esc(cl.host) + '</b>' : '') + '</div>'; }).join('') +
        '</div><div class="hint" style="margin-top:6px">Drop more to add</div>';
    }
    el.innerHTML = h + '<input type="file" accept=".ckl,.cklb,.xml,.json"' + (this.multi ? ' multiple' : '') + '>';
    this.input = el.querySelector('input');
    this.input.addEventListener('change', function () { self.load(self.input.files); });
    var x = el.querySelector('.x');
    if (x) x.addEventListener('click', function (e) { e.stopPropagation(); self.set([]); });
  };
  Slot.prototype.load = function (fileList) {
    var self = this, files = [].slice.call(fileList || []);
    if (!files.length) return;
    // A replacement supersedes older reads. Multi-file drops are additive until cleared.
    if (!this.multi) { files = files.slice(0, 1); this.generation++; this.pending = 0; }
    var generation = this.generation;
    this.pending++;
    clearResult(this.el);
    this.updateBusy();
    Promise.all(files.map(function (f) { return readFile(f).catch(function (e) { return e; }); })).then(function (res) {
      if (generation !== self.generation) return;
      self.pending--;
      var good = res.filter(function (r) { return !(r instanceof Error); });
      var bad = res.filter(function (r) { return r instanceof Error; });
      if (bad.length) toast(bad.map(function (b) { return b.message; }).join(' '));
      if (good.length) self.applyFiles(self.multi ? self.files.concat(good) : good);
      else { self.input.value = ''; self.updateBusy(); }
    });
  };
  // Downloads close over the generated output. Remove them with the report.
  function clearResult(control) {
    var out = $('.result', control.closest('.page'));
    if (!out) return;
    out.textContent = '';
    if (out.id === 'res-opens') lastOpens = null;
  }
  $$('.page .opts').forEach(function (opts) {
    opts.addEventListener('change', function () { clearResult(opts); });
  });

  Slot.prototype.updateBusy = function () {
    var page = this.el.closest('.page'), run = $('button[id^="run-"]', page);
    this.el.setAttribute('aria-busy', this.pending ? 'true' : 'false');
    run.disabled = !!$('.slot[aria-busy="true"]', page) ||
      (run.id === 'run-batch' && (!batchPairs || !batchPairs.pairs.length));
  };
  Slot.prototype.set = function (list) {
    this.generation++; this.pending = 0;
    this.applyFiles(list);
  };
  Slot.prototype.applyFiles = function (list) {
    clearResult(this.el);
    this.files = list; this.render();
    if (this.onChange) this.onChange(this);
    this.updateBusy();
  };
  Object.defineProperty(Slot.prototype, 'value', { get: function () { return this.files[0] || null; } });

  // ------------------------------------------------------------- routing --

  function go(page) {
    $$('.page').forEach(function (p) { p.classList.toggle('on', p.id === 'p-' + page); });
    $$('.nav button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-go') === page); });
    $('.main').scrollTop = 0;
    location.hash = page;
  }
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g) go(g.getAttribute('data-go'));
  });

  // Dropping a file anywhere outside a slot opens it in the editor.
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    var f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f).then(function (cl) { openWork(cl); go('work'); }, function (err) { toast(err.message); });
  });

  // ------------------------------------------------------------- theme --

  function setTheme(t) { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('ferret-theme', t); } catch (e) { /* private mode */ } }
  var saved = null; try { saved = localStorage.getItem('ferret-theme'); } catch (e) { /* ignore */ }
  setTheme(saved || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('#theme').addEventListener('click', function () { setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); });

  // ------------------------------------------------------- report panel --

  function showMerge(target, res, outName, changesOnly) {
    var report = F.buildReport(res, { outName: outName, changesOnly: changesOnly, logoSvg: FERRET_LOGO });
    var base = F.baseName(outName);
    var h = '';
    res.warnings.forEach(function (w) { h += '<div class="msg warn"><b>Check this:</b> ' + esc(w) + '</div>'; });
    h += '<div class="panel"><h3 style="margin-top:0">Merged: ' + esc(outName) + '</h3>' +
      '<div style="font-size:13.5px;margin-bottom:6px"><span class="tag ok">' + res.counts['Fixed'] + ' fixed</span> <span class="tag bad">' + (res.counts['Regressed'] + res.counts['Newly Open']) + ' newly open or regressed</span> <span class="tag warn">' + res.counts.openNow + ' open now</span></div>' +
      '<div style="color:var(--mut);font-size:12.5px">Carried forward: ' + res.stats.details + ' finding details, ' + res.stats.comments + ' comments' +
      (res.carryStatus ? ', ' + res.stats.statuses + ' statuses' : '') + (res.stats.revised ? ' · ' + res.stats.revised + ' rules have revised text' : '') + '</div>' +
      '<div class="actions"><button class="btn primary" data-a="ckl">Download merged checklist</button><button class="btn" data-a="html">Download report</button>' +
      '<button class="btn" data-a="csv">Delta CSV</button><button class="btn" data-a="poam">POA&amp;M CSV</button><button class="btn" data-a="work">Open merged in editor</button></div></div>' +
      '<iframe class="report" sandbox="allow-scripts"></iframe>';
    target.innerHTML = h;
    target.querySelector('iframe').srcdoc = report;
    target.querySelector('[data-a=ckl]').onclick = function () { saveChecklist(res.output, outName); };
    target.querySelector('[data-a=html]').onclick = function () { download(base + '_delta.html', report, 'text/html'); };
    target.querySelector('[data-a=csv]').onclick = function () { download(base + '_delta.csv', F.toCsv(res.rows, F.DELTA_COLS), 'text/csv'); };
    target.querySelector('[data-a=poam]').onclick = function () { download(base + '_poam.csv', F.toCsv(F.poamRows(res.output), F.POAM_COLS), 'text/csv'); };
    target.querySelector('[data-a=work]').onclick = function () {
      var cl = F.parseChecklist(res.output.serialize(), outName); openWork(cl); go('work');
    };
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ------------------------------------------------------- step 1: opens --

  new Slot('slot-opens-src', 'Last month\'s full checklist', 'The complete, submitted checklist of record.');
  var lastOpens = null;
  $('#run-opens').onclick = function () {
    var out = $('#res-opens'), cl = slots['slot-opens-src'].value;
    if (!cl) { out.innerHTML = errHtml('Add a checklist first.'); return; }
    var sts = $$('input[name=op-st]:checked').map(function (i) { return i.value; });
    var cats = $$('input[name=op-cat]:checked').map(function (i) { return i.value; });
    if (!sts.length || !cats.length) { out.innerHTML = errHtml('Pick at least one status and one severity.'); return; }
    try {
      var res = F.exportOpens(cl, { statuses: sts, cats: cats.length === 3 ? null : cats });
      if (!res.kept.length) { out.innerHTML = '<div class="msg ok"><b>Nothing to work.</b> No rules match those filters. Nice.</div>'; return; }
      lastOpens = { source: cl, res: res };
      var byCat = {};
      res.kept.forEach(function (k) { byCat[k.cat] = (byCat[k.cat] || 0) + 1; });
      var h = '<div class="panel"><h3 style="margin-top:0">' + res.kept.length + ' rules to work (' + res.removed + ' dropped)</h3><div class="cards">' +
        ['CAT I', 'CAT II', 'CAT III', 'CAT ?'].filter(function (c) { return byCat[c]; }).map(function (c) { return '<div class="card ' + (c === 'CAT I' ? 'bad' : 'warn') + '"><div class="n">' + byCat[c] + '</div><div class="l">' + c + '</div></div>'; }).join('') +
        '</div><div class="actions"><button class="btn primary" data-a="work">Work them here &rarr;</button><button class="btn" data-a="dl">Download ' + esc(res.name) + '</button><button class="btn" data-a="csv">Worklist CSV</button></div>' +
        '<p style="color:var(--mut);font-size:12.5px;margin:12px 0 0">Prefer STIG Viewer? Download the file, work it there, then use Step 3. The full checklist is already loaded into Step 3 for you.</p></div>' +
        '<div class="panel"><table class="t"><tr><th>Vuln ID</th><th>CAT</th><th>Status</th><th>Rule</th></tr>' +
        res.kept.map(function (k) { return '<tr><td>' + esc(k.vulnNum) + '</td><td>' + esc(k.cat) + '</td><td><span class="tag st-' + esc(k.status) + '">' + esc(SL[k.status] || k.status) + '</span></td><td>' + esc(k.title) + (cl.stigs.length > 1 ? '<br><small>' + esc(k.stig) + '</small>' : '') + '</td></tr>'; }).join('') + '</table></div>';
      out.innerHTML = h;
      out.querySelector('[data-a=dl]').onclick = function () { saveChecklist(res.output, res.name); };
      out.querySelector('[data-a=csv]').onclick = function () { download(F.baseName(res.name) + '.csv', F.toCsv(res.kept, F.WORKLIST_COLS), 'text/csv'); };
      out.querySelector('[data-a=work]').onclick = function () {
        openWork(F.parseChecklist(res.output.serialize(), res.name), cl); go('work');
      };
      slots['slot-re-old'].set([cl]);
    } catch (e) { out.innerHTML = errHtml(e); }
  };

  // ------------------------------------------------------- step 2: work --

  var W = { cl: null, parent: null, rules: [], shown: [], sel: -1, edited: new Set(), dirty: false };

  function openWork(cl, parent) {
    if (W.dirty && !window.confirm('You have unsaved changes in ' + W.cl.fileName + '. Discard them?')) return;
    W.cl = cl; W.parent = parent || (lastOpens && lastOpens.res.name === cl.fileName ? lastOpens.source : null);
    W.rules = cl.rules; W.edited = new Set(); W.dirty = false; W.sel = -1;
    $('#wk-file').innerHTML = '<span class="tag ' + (cl.format === 'ckl' ? 'info' : 'warn') + '">' + cl.format.toUpperCase() + '</span> <b>' + esc(cl.fileName) + '</b>' + (cl.host ? ' · ' + esc(cl.host) : '') + ' · ' + W.rules.length + ' rules';
    $('#wk-bar').hidden = false; $('#wk-list').hidden = false;
    ['#wk-save', '#wk-csv', '#wk-poam', '#wk-back'].forEach(function (s) { $(s).disabled = false; });
    $('#wk-q').value = ''; $('#wk-st').value = ''; $('#wk-cat').value = '';
    renderList(); select(0);
  }

  function filterRules() {
    var q = $('#wk-q').value.trim().toLowerCase(), st = $('#wk-st').value, cat = $('#wk-cat').value;
    W.shown = W.rules.filter(function (r) {
      if (st === 'edited' ? !W.edited.has(r) : st && (r.status || 'Not_Reviewed') !== st) return false;
      if (cat && r.cat !== cat) return false;
      if (q) {
        var hay = (r.stig.id + ' ' + r.stig.title + ' ' + r.vulnNum + ' ' + r.ruleVer + ' ' + r.ruleId + ' ' + r.title + ' ' + r.comments + ' ' + r.details).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderSummary() {
    var s = W.cl.summary();
    $('#wk-sum').innerHTML = F.STATUSES.map(function (st) {
      return '<span class="tag st-' + st + '" data-st="' + st + '">' + s.byStatus[st] + ' ' + SL[st] + '</span>';
    }).join('') + '<span class="tag mute">' + s.reviewedPct + '% reviewed</span>';
  }

  function rowHtml(r, i) {
    return '<div class="wk-row' + (i === W.sel ? ' sel' : '') + '" data-i="' + i + '"><div class="v">' + esc(r.vulnNum) + (W.edited.has(r) ? '<span class="dot" title="Edited"></span>' : '') +
      '</div><div>' + esc(r.cat.replace('CAT ', '')) + '</div><div class="t">' + esc(r.title) + (W.cl.stigs.length > 1 ? '<br><small>' + esc(r.stig.id || r.stig.title) + '</small>' : '') + '</div>' +
      '<div class="s"><span class="tag st-' + esc(r.status || 'Not_Reviewed') + '">' + esc(SL[r.status || 'Not_Reviewed']) + '</span></div></div>';
  }

  function renderList() {
    filterRules();
    $('#wk-n').textContent = W.shown.length;
    $('#wk-list').innerHTML = W.shown.length ? W.shown.map(rowHtml).join('') : '<div class="empty">No rules match.</div>';
    renderSummary();
  }

  function refreshRow(i) {
    var el = $('#wk-list .wk-row[data-i="' + i + '"]');
    if (el) { var tmp = document.createElement('div'); tmp.innerHTML = rowHtml(W.shown[i], i); el.replaceWith(tmp.firstChild); }
    renderSummary();
  }

  function markEdited(r) {
    W.edited.add(r); W.dirty = true;
    $('#wk-save').textContent = 'Save checklist •';
  }

  function select(i) {
    if (!W.shown.length) { $('#wk-detail').innerHTML = '<div class="empty">No rules match the filters.</div>'; return; }
    i = Math.max(0, Math.min(i, W.shown.length - 1));
    var prev = W.sel; W.sel = i;
    if (prev >= 0) { var p = $('#wk-list .wk-row[data-i="' + prev + '"]'); if (p) p.classList.remove('sel'); }
    var cur = $('#wk-list .wk-row[data-i="' + i + '"]');
    if (cur) { cur.classList.add('sel'); cur.scrollIntoView({ block: 'nearest' }); }
    renderDetail(W.shown[i]);
  }

  function renderDetail(r) {
    var d = r.data();
    function ref(title, text, open) { return text ? '<details class="ref"' + (open ? ' open' : '') + '><summary>' + title + '</summary><div class="body">' + esc(text) + '</div></details>' : ''; }
    var st = r.status || 'Not_Reviewed';
    function updateCat() {
      var badge = $('#wk-detail .wk-ids .tag');
      badge.textContent = r.cat;
      badge.className = 'tag ' + (r.cat === 'CAT I' ? 'bad' : r.cat === 'CAT II' ? 'warn' : 'mute');
    }
    var h = '<div class="wk-ids"><span class="tag"></span><b>' + esc(r.vulnNum) + '</b><span>' + esc(r.ruleVer) + '</span><span>' + esc(r.ruleId) + '</span>' +
      (W.cl.stigs.length > 1 ? '<span>· ' + esc(r.stig.title) + '</span>' : '') + '</div>' +
      '<h2>' + esc(r.title) + '</h2>' +
      '<div class="seg" id="wk-seg">' + F.STATUSES.map(function (s, k) {
        return '<button class="s-' + s + (s === st ? ' on' : '') + '" data-s="' + s + '">' + SL[s] + '<kbd>' + (k + 1) + '</kbd></button>';
      }).join('') + '</div>' +
      '<div class="fld"><label for="wk-details">Finding details</label><textarea id="wk-details" rows="4">' + esc(r.details) + '</textarea></div>' +
      '<div class="fld"><label for="wk-comments">Comments</label><textarea id="wk-comments" rows="3">' + esc(r.comments) + '</textarea></div>' +
      '<div class="fld"><label>Severity override</label><div class="sub"><select id="wk-sev"><option value="">None (' + esc(r.severity || '?') + ')</option><option value="high">High (CAT I)</option><option value="medium">Medium (CAT II)</option><option value="low">Low (CAT III)</option></select>' +
      '<input type="text" id="wk-just" style="flex:1" placeholder="Justification" value="' + esc(r.sevJustification) + '"></div></div>' +
      ref('Discussion', d.Vuln_Discuss) + ref('Check', d.Check_Content, true) + ref('Fix', d.Fix_Text) +
      ref('References', ['Group: ' + (d.Group_Title || ''), (d.CCI_REF || []).length ? 'CCI: ' + d.CCI_REF.join(', ') : '', (d.LEGACY_ID || []).length ? 'Legacy: ' + d.LEGACY_ID.join(', ') : ''].filter(Boolean).join('\n'));
    var det = $('#wk-detail'); det.innerHTML = h; det.scrollTop = 0;
    updateCat();
    $('#wk-sev').value = r.sevOverride || '';
    $$('#wk-seg button').forEach(function (b) { b.onclick = function () { setStatus(b.getAttribute('data-s')); }; });
    $('#wk-details').oninput = function () { r.details = this.value; markEdited(r); };
    $('#wk-comments').oninput = function () { r.comments = this.value; markEdited(r); };
    $('#wk-sev').onchange = function () {
      r.sevOverride = this.value;
      if (!this.value) { r.sevJustification = ''; $('#wk-just').value = ''; }
      markEdited(r); updateCat(); refreshRow(W.sel);
    };
    $('#wk-just').oninput = function () { r.sevJustification = this.value; markEdited(r); };
    $$('#wk-detail textarea, #wk-detail input').forEach(function (t) { t.addEventListener('change', function () { refreshRow(W.sel); }); });
  }

  function setStatus(s) {
    var r = W.shown[W.sel]; if (!r) return;
    r.status = s; markEdited(r);
    $$('#wk-seg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-s') === s); });
    refreshRow(W.sel);
  }

  $('#wk-list').addEventListener('click', function (e) {
    var row = e.target.closest('.wk-row'); if (row) select(+row.getAttribute('data-i'));
  });
  ['#wk-q', '#wk-st', '#wk-cat'].forEach(function (s) {
    $(s).addEventListener('input', function () { renderList(); select(0); });
  });
  $('#wk-sum').addEventListener('click', function (e) {
    var t = e.target.closest('[data-st]'); if (!t) return;
    $('#wk-st').value = $('#wk-st').value === t.getAttribute('data-st') ? '' : t.getAttribute('data-st'); renderList(); select(0);
  });
  var bulkArmed = false;
  $('#wk-bulk').onclick = function () {
    var s = $('#wk-bulk-st').value;
    if (!s || !W.shown.length) { toast('Pick a status to apply.'); return; }
    if (!bulkArmed) { bulkArmed = true; this.textContent = 'Click again to set ' + W.shown.length; var b = this; setTimeout(function () { bulkArmed = false; b.textContent = 'Apply'; }, 4000); return; }
    bulkArmed = false; this.textContent = 'Apply';
    W.shown.forEach(function (r) { r.status = s; markEdited(r); });
    toast('Set ' + W.shown.length + ' rules to ' + SL[s]);
    var keep = W.sel; renderList(); select(keep);
  };

  $('#wk-open').onclick = function () { $('#wk-input').click(); };
  $('#wk-input').onchange = function () {
    var f = this.files[0]; if (!f) return;
    readFile(f).then(function (cl) { openWork(cl); }, function (e) { toast(e.message); });
    this.value = '';
  };
  function saveWork() {
    if (!W.cl) return;
    saveChecklist(W.cl, W.cl.fileName.replace(/^.*[\\/]/, ''));
    W.dirty = false; $('#wk-save').textContent = 'Save checklist';
  }
  $('#wk-save').onclick = saveWork;
  $('#wk-csv').onclick = function () {
    var rows = W.shown.map(function (r) { return { stig: r.stig.label, vulnNum: r.vulnNum, ruleVer: r.ruleVer, cat: r.cat, status: r.status, title: r.title, details: r.details, comments: r.comments }; });
    download(F.baseName(W.cl.fileName) + '_worklist.csv', F.toCsv(rows, F.WORKLIST_COLS), 'text/csv');
  };
  $('#wk-poam').onclick = function () { download(F.baseName(W.cl.fileName) + '_poam.csv', F.toCsv(F.poamRows(W.cl), F.POAM_COLS), 'text/csv'); };
  $('#wk-back').onclick = function () {
    slots['slot-re-new'].set([F.parseChecklist(W.cl.serialize(), W.cl.fileName)]);
    if (W.parent) slots['slot-re-old'].set([W.parent]);
    go('recheck');
    toast(W.parent ? 'Both checklists are loaded. Click Merge back.' : 'Now add the full checklist on the left.');
  };

  document.addEventListener('keydown', function (e) {
    if (!$('#p-work').classList.contains('on') || !W.cl) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveWork(); return; }
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'textarea' || tag === 'input' || tag === 'select') { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); select(W.sel + 1); }
    else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); select(W.sel - 1); }
    else if (e.key === '/') { e.preventDefault(); $('#wk-q').focus(); }
    else if (/^[1-4]$/.test(e.key)) { setStatus(F.STATUSES[+e.key - 1]); }
  });
  window.addEventListener('beforeunload', function (e) { if (W.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // --------------------------------------------------- step 3: recheck --

  new Slot('slot-re-old', 'Full checklist (last month)', 'The complete checklist the opens were pulled from.');
  new Slot('slot-re-new', 'Worked opens checklist', 'The small file you re-checked in step 2 or in STIG Viewer.');
  $('#run-recheck').onclick = function () {
    var out = $('#res-recheck'), o = slots['slot-re-old'].value, n = slots['slot-re-new'].value;
    if (!o || !n) { out.innerHTML = errHtml('Add both checklists first.'); return; }
    if (n.rules.length > o.rules.length) {
      out.innerHTML = errHtml('The worked checklist has more rules than the full one. Did you swap them? The full checklist goes on the left.'); return;
    }
    try {
      var opts = { partial: true, format: $('#re-fmt').value };
      var res = F.merge(o, n, opts);
      showMerge(out, res, F.defaultMergeName(o, n, opts), false);
    } catch (e) { out.innerHTML = errHtml(e); }
  };

  // -------------------------------------------------------- full merge --

  var carry = $('#m-carry'), carryManual = false;
  carry.addEventListener('change', function () { carryManual = true; });
  function updateReleaseMode() {
    if (carryManual) return;
    var cl = slots['slot-m-new'].value;
    var blank = !!(slots['slot-m-old'].value && cl && cl.summary().byStatus.Not_Reviewed === cl.rules.length);
    if (blank && !carry.checked) toast('The new checklist is blank, so "new STIG release" mode is on.');
    carry.checked = blank;
  }
  new Slot('slot-m-old', 'OLD checklist (last month)', 'Source of your comments, details and justifications.', false, updateReleaseMode);
  new Slot('slot-m-new', 'NEW checklist (scan or new release)', 'Source of the current statuses.', false, updateReleaseMode);
  $('#run-merge').onclick = function () {
    var out = $('#res-merge'), o = slots['slot-m-old'].value, n = slots['slot-m-new'].value;
    if (!o || !n) { out.innerHTML = errHtml('Add both checklists first.'); return; }
    try {
      var opts = { carryStatus: $('#m-carry').checked, format: $('#m-fmt').value };
      var res = F.merge(o, n, opts);
      showMerge(out, res, F.defaultMergeName(o, n, opts), $('#m-changes').checked);
    } catch (e) { out.innerHTML = errHtml(e); }
  };

  // -------------------------------------------------------------- batch --

  var batchPairs = null;
  function updatePairs() {
    var olds = slots['slot-b-old'] ? slots['slot-b-old'].files : [], news = slots['slot-b-new'] ? slots['slot-b-new'].files : [];
    var box = $('#b-pairs');
    if (!olds.length || !news.length) { box.innerHTML = ''; batchPairs = null; return; }
    batchPairs = F.pairBatch(olds, news);
    var h = '<h3>' + batchPairs.pairs.length + ' pairs</h3><table class="t"><tr><th>Old</th><th>New</th><th>Matched by</th></tr>' +
      batchPairs.pairs.map(function (p) { return '<tr><td>' + esc(p.old.fileName) + '</td><td>' + esc(p.new.fileName) + '</td><td>' + esc(p.how) + '</td></tr>'; }).join('') + '</table>';
    if (batchPairs.unmatchedNew.length) h += '<div class="msg warn">No partner for: ' + batchPairs.unmatchedNew.map(function (c) { return esc(c.fileName); }).join(', ') + '. They will be skipped.</div>';
    if (batchPairs.unmatchedOld.length) h += '<div class="msg info">Old checklists with no new partner (skipped): ' + batchPairs.unmatchedOld.map(function (c) { return esc(c.fileName); }).join(', ') + '</div>';
    box.innerHTML = h;
  }
  new Slot('slot-b-old', 'OLD checklists', 'Last month, one per host.', true, updatePairs);
  new Slot('slot-b-new', 'NEW checklists', 'This month\'s scans or worked opens.', true, updatePairs);
  $('#run-batch').onclick = function () {
    var out = $('#res-batch');
    if (!batchPairs || !batchPairs.pairs.length) return;
    var mode = $('#b-mode').value, fmt = $('#b-fmt').value;
    var files = [], results = [], errors = [];
    batchPairs.pairs.forEach(function (p) {
      try {
        var opts = { partial: mode === 'partial', carryStatus: mode === 'carry', format: fmt };
        var res = F.merge(p.old, p.new, opts);
        var name = F.defaultMergeName(p.old, p.new, opts);
        while (files.some(function (f) { return f.name === 'checklists/' + name; })) name = name.replace(/(\.\w+)$/, '_2$1');
        files.push({ name: 'checklists/' + name, data: res.output.serialize() });
        files.push({ name: 'reports/' + F.baseName(name) + '_delta.html', data: F.buildReport(res, { outName: name, logoSvg: FERRET_LOGO }) });
        results.push({ name: name, res: res });
      } catch (e) { errors.push(p.new.fileName + ': ' + e.message); }
    });
    var combined = F.buildBatchReport(results, { logoSvg: FERRET_LOGO });
    files.unshift({ name: 'Batch_Report.html', data: combined });
    var allRows = [];
    results.forEach(function (r) { r.res.rows.forEach(function (x) { var y = Object.assign({ host: r.res.host, file: r.name }, x); allRows.push(y); }); });
    files.push({ name: 'batch_delta.csv', data: F.toCsv(allRows, [['Host', 'host'], ['File', 'file']].concat(F.DELTA_COLS)) });
    var poam = [];
    results.forEach(function (r) { poam = poam.concat(F.poamRows(r.res.output)); });
    files.push({ name: 'batch_poam.csv', data: F.toCsv(poam, F.POAM_COLS) });
    var stamp = new Date().toISOString().slice(0, 10);
    var zip = F.makeZip(files);
    var h = errors.map(function (e) { return '<div class="msg err">' + esc(e) + '</div>'; }).join('');
    h += '<div class="panel"><h3 style="margin-top:0">' + results.length + ' checklists merged</h3><div class="actions"><button class="btn primary" data-a="zip">Download all (zip)</button><button class="btn" data-a="html">Download combined report</button></div></div><iframe class="report" sandbox="allow-scripts"></iframe>';
    out.innerHTML = h;
    out.querySelector('iframe').srcdoc = combined;
    out.querySelector('[data-a=zip]').onclick = function () { download('Ferret_batch_' + stamp + '.zip', new Blob([zip], { type: 'application/zip' })); };
    out.querySelector('[data-a=html]').onclick = function () { download('Ferret_batch_report_' + stamp + '.html', combined, 'text/html'); };
  };

  // ------------------------------------------------------------ convert --

  new Slot('slot-conv', 'Checklists to convert', 'One or many .ckl / .cklb files.', true);
  $('#run-conv').onclick = function () {
    var out = $('#res-conv'), list = slots['slot-conv'].files, to = $('#conv-fmt').value;
    if (!list.length) { out.innerHTML = errHtml('Add at least one checklist.'); return; }
    var done = [], errs = [];
    list.forEach(function (cl) {
      try {
        var target = to === 'auto' ? (cl.format === 'ckl' ? 'cklb' : 'ckl') : to;
        var conv = target === 'ckl' ? F.toCkl(cl) : F.toCklb(cl);
        done.push({ name: F.baseName(cl.fileName) + '.' + target, cl: conv, from: cl });
      } catch (e) { errs.push(cl.fileName + ': ' + e.message); }
    });
    var h = errs.map(function (e) { return '<div class="msg err">' + esc(e) + '</div>'; }).join('');
    h += '<div class="panel"><table class="t"><tr><th>From</th><th>To</th><th>Rules</th><th></th></tr>' + done.map(function (d, i) {
      return '<tr><td>' + esc(d.from.fileName) + '</td><td>' + esc(d.name) + '</td><td>' + d.cl.rules.length + '</td><td><button class="btn sm" data-i="' + i + '">Download</button></td></tr>';
    }).join('') + '</table>' + (done.length > 1 ? '<div class="actions"><button class="btn primary" data-a="zip">Download all (zip)</button></div>' : '') + '</div>';
    out.innerHTML = h;
    $$('[data-i]', out).forEach(function (b) { b.onclick = function () { var d = done[+b.getAttribute('data-i')]; saveChecklist(d.cl, d.name); }; });
    var z = out.querySelector('[data-a=zip]');
    if (z) z.onclick = function () { download('Ferret_converted.zip', new Blob([F.makeZip(done.map(function (d) { return { name: d.name, data: d.cl.serialize() }; }))], { type: 'application/zip' })); };
  };

  // ------------------------------------------------- samples, tips, tour --

  function sample(name) {
    var text = FERRET_SAMPLES[name.replace('other_host', 'old')];
    if (name === 'other_host.ckl') text = text.replace(/WS-0142/g, 'WS-9999');
    return F.parseChecklist(text, 'sample_' + name);
  }
  function loadDemo() {
    slots['slot-opens-src'].set([sample('old.ckl')]);
    slots['slot-re-old'].set([sample('old.ckl')]);
    slots['slot-m-old'].set([sample('old.ckl')]);
    slots['slot-m-new'].set([sample('new.ckl')]);
    slots['slot-b-old'].set([sample('old.ckl'), sample('other_host.ckl')]);
    slots['slot-b-new'].set([sample('new.ckl')]);
    slots['slot-conv'].set([sample('old.ckl')]);
    closeTour();
    var here = (location.hash || '').replace('#', '');
    if (['opens', 'merge', 'batch', 'convert'].indexOf(here) < 0) go('opens');
    toast('Sample files loaded on every page. Host WS-0142, Windows 11 STIG.');
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-demo]')) { e.preventDefault(); loadDemo(); }
    if (e.target.closest('[data-demo-work]')) {
      e.preventDefault();
      var full = sample('old.ckl'), ex = F.exportOpens(full);
      lastOpens = { source: full, res: ex };
      openWork(F.parseChecklist(ex.output.serialize(), ex.name), full);
    }
    if (e.target.closest('.tip-x')) { document.body.classList.add('no-tips'); store('ferret-tips', 'off'); toast('Tips hidden. Turn them back on in Help.'); }
  });
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function recall(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  if (recall('ferret-tips') === 'off') document.body.classList.add('no-tips');

  var slide = 0, slidesEl = $$('#tour .tour-slide');
  function showSlide(i) {
    slide = i;
    slidesEl.forEach(function (el, k) { el.hidden = k !== i; });
    $('#tour-dots').innerHTML = slidesEl.map(function (_, k) { return '<span class="d' + (k === i ? ' on' : '') + '"></span>'; }).join('');
    var last = i === slidesEl.length - 1;
    $('#tour-next').textContent = last ? 'Let\'s go' : 'Next';
    $('#tour-demo').hidden = !last;
  }
  function openTour() { showSlide(0); $('#tour').hidden = false; }
  function closeTour() { $('#tour').hidden = true; store('ferret-toured', 'yes'); }
  $('#tour-next').onclick = function () { if (slide < slidesEl.length - 1) showSlide(slide + 1); else closeTour(); };
  $('#tour-skip').onclick = closeTour;
  $('#tour-open').onclick = openTour;
  $('#tour-help').onclick = function (e) { e.preventDefault(); document.body.classList.remove('no-tips'); store('ferret-tips', 'on'); openTour(); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#tour').hidden) closeTour(); });
  if (!recall('ferret-toured')) openTour();

  // --------------------------------------------------------------- init --

  var start = (location.hash || '').replace('#', '');
  if (start && document.getElementById('p-' + start)) go(start);
  window.Ferret = { openWork: openWork, go: go, slots: slots, W: W }; // for tests and power users
})();
