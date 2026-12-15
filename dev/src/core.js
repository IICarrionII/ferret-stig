/*
 * Ferret core engine.
 * Reads, merges, filters and converts DISA STIG checklists in both formats:
 *   .ckl   STIG Viewer 2.x  (XML)
 *   .cklb  STIG Viewer 3.x  (JSON)
 * No dependencies. Runs in any modern browser, and in Node for tests
 * (call FerretCore.useXml(DOMParser, XMLSerializer) first).
 */
(function (root) {
  'use strict';

  var XmlParser = typeof DOMParser !== 'undefined' ? DOMParser : null;
  var XmlSerializer = typeof XMLSerializer !== 'undefined' ? XMLSerializer : null;
  function useXml(parser, serializer) { XmlParser = parser; XmlSerializer = serializer; }

  // ------------------------------------------------------------ constants --

  var STATUSES = ['Open', 'NotAFinding', 'Not_Applicable', 'Not_Reviewed'];
  var STATUS_LABEL = {
    Open: 'Open', NotAFinding: 'Not a Finding', Not_Applicable: 'Not Applicable',
    Not_Reviewed: 'Not Reviewed', '': '(none)'
  };
  var CKLB_TO_STATUS = { open: 'Open', not_a_finding: 'NotAFinding', not_applicable: 'Not_Applicable', not_reviewed: 'Not_Reviewed' };
  var STATUS_TO_CKLB = { Open: 'open', NotAFinding: 'not_a_finding', Not_Applicable: 'not_applicable', Not_Reviewed: 'not_reviewed' };

  // CKL <STIG_DATA> attribute name  <->  CKLB rule key
  var FIELD_MAP = [
    ['Vuln_Num', 'group_id'], ['Severity', 'severity'], ['Group_Title', 'group_title'],
    ['Rule_ID', 'rule_id'], ['Rule_Ver', 'rule_version'], ['Rule_Title', 'rule_title'],
    ['Vuln_Discuss', 'discussion'], ['IA_Controls', 'ia_controls'], ['Check_Content', 'check_content'],
    ['Fix_Text', 'fix_text'], ['False_Positives', 'false_positives'], ['False_Negatives', 'false_negatives'],
    ['Documentable', 'documentable'], ['Mitigations', 'mitigations'], ['Potential_Impact', 'potential_impacts'],
    ['Third_Party_Tools', 'third_party_tools'], ['Mitigation_Control', 'mitigation_control'],
    ['Responsibility', 'responsibility'], ['Security_Override_Guidance', 'security_override_guidance'],
    ['Check_Content_Ref', null], ['Weight', 'weight'], ['Class', 'classification'],
    ['STIGRef', 'stig_ref'], ['TargetKey', 'target_key'], ['STIG_UUID', 'stig_uuid']
  ];
  var CKL_TO_CKLB = {}; var CKLB_TO_CKL = {};
  FIELD_MAP.forEach(function (p) { if (p[1]) { CKL_TO_CKLB[p[0]] = p[1]; CKLB_TO_CKL[p[1]] = p[0]; } });

  var ASSET_FIELDS = ['ROLE', 'ASSET_TYPE', 'MARKING', 'HOST_NAME', 'HOST_IP', 'HOST_MAC', 'HOST_FQDN',
    'TARGET_COMMENT', 'TECH_AREA', 'TARGET_KEY', 'WEB_OR_DATABASE', 'WEB_DB_SITE', 'WEB_DB_INSTANCE'];
  var ASSET_TO_CKLB = {
    ROLE: 'role', ASSET_TYPE: 'target_type', HOST_NAME: 'host_name', HOST_IP: 'ip_address',
    HOST_MAC: 'mac_address', HOST_FQDN: 'fqdn', TARGET_COMMENT: 'comments', TECH_AREA: 'technology_area',
    WEB_OR_DATABASE: 'is_web_database', WEB_DB_SITE: 'web_db_site', WEB_DB_INSTANCE: 'web_db_instance'
  };
  var SI_FIELDS = ['version', 'classification', 'customname', 'stigid', 'description', 'filename',
    'releaseinfo', 'title', 'uuid', 'notice', 'source'];

  // ------------------------------------------------------------- helpers --

  function blank(s) { return s === null || s === undefined || String(s).trim() === ''; }
  function str(s) { return s === null || s === undefined ? '' : String(s); }

  function normStatus(s) {
    if (blank(s)) return '';
    var k = String(s).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (k === 'open') return 'Open';
    if (k === 'notafinding' || k === 'not_a_finding' || k === 'naf' || k === 'pass') return 'NotAFinding';
    if (k === 'not_applicable' || k === 'na' || k === 'n/a') return 'Not_Applicable';
    if (k === 'not_reviewed' || k === 'notreviewed' || k === 'nr') return 'Not_Reviewed';
    return String(s).trim();
  }

  function catOf(severity, override) {
    var s = str(blank(override) ? severity : override).toLowerCase();
    if (s === 'high' || s === 'cat i' || s === 'i') return 'CAT I';
    if (s === 'medium' || s === 'cat ii' || s === 'ii') return 'CAT II';
    if (s === 'low' || s === 'cat iii' || s === 'iii') return 'CAT III';
    return 'CAT ?';
  }

  // SV-253254r991589_rule -> SV-253254
  function ruleIdBase(id) {
    if (blank(id)) return '';
    return String(id).replace(/r\d+_rule$/, '').replace(/_rule$/, '');
  }
  function ruleRevision(id) {
    var m = /r(\d+)_rule$/.exec(str(id));
    return m ? m[1] : '';
  }

  function uuid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function elKids(el, name) {
    var out = [];
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && (!name || n.nodeName === name)) out.push(n);
    }
    return out;
  }
  function elKid(el, name) {
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.nodeName === name) return n;
    return null;
  }
  function elText(el) { return el ? str(el.textContent) : ''; }
  function setElText(el, v) {
    while (el.firstChild) el.removeChild(el.firstChild);
    if (str(v) !== '') el.appendChild(el.ownerDocument.createTextNode(str(v)));
  }

  function xmlEsc(s) {
    return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function htmlEsc(s) {
    return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function baseName(name) { return str(name).replace(/^.*[\\/]/, '').replace(/\.(ckl|cklb|xml|json)$/i, ''); }

  // ---------------------------------------------------------- CKL rules --

  function CklRule(el, stig) { this.el = el; this.stig = stig; }
  CklRule.prototype = {
    get: function (attr) {
      var sds = elKids(this.el, 'STIG_DATA');
      for (var i = 0; i < sds.length; i++) {
        if (elText(elKid(sds[i], 'VULN_ATTRIBUTE')) === attr) return elText(elKid(sds[i], 'ATTRIBUTE_DATA'));
      }
      return '';
    },
    getAll: function (attr) {
      var out = [];
      elKids(this.el, 'STIG_DATA').forEach(function (sd) {
        if (elText(elKid(sd, 'VULN_ATTRIBUTE')) === attr) out.push(elText(elKid(sd, 'ATTRIBUTE_DATA')));
      });
      return out;
    },
    child: function (name) { return elText(elKid(this.el, name)); },
    setChild: function (name, value) {
      var n = elKid(this.el, name);
      if (!n) {
        n = this.el.ownerDocument.createElement(name);
        this.el.appendChild(n);
      }
      setElText(n, value);
    },
    get status() { return normStatus(this.child('STATUS')); },
    set status(v) { this.setChild('STATUS', normStatus(v)); },
    get details() { return this.child('FINDING_DETAILS'); },
    set details(v) { this.setChild('FINDING_DETAILS', v); },
    get comments() { return this.child('COMMENTS'); },
    set comments(v) { this.setChild('COMMENTS', v); },
    get sevOverride() { return this.child('SEVERITY_OVERRIDE').toLowerCase(); },
    set sevOverride(v) { this.setChild('SEVERITY_OVERRIDE', str(v).toLowerCase()); },
    get sevJustification() { return this.child('SEVERITY_JUSTIFICATION'); },
    set sevJustification(v) { this.setChild('SEVERITY_JUSTIFICATION', v); },
    // All rule metadata, keyed by CKL attribute names. Multi-valued ones are arrays.
    data: function () {
      var d = { LEGACY_ID: [], CCI_REF: [] };
      elKids(this.el, 'STIG_DATA').forEach(function (sd) {
        var k = elText(elKid(sd, 'VULN_ATTRIBUTE')), v = elText(elKid(sd, 'ATTRIBUTE_DATA'));
        if (k === 'LEGACY_ID' || k === 'CCI_REF') d[k].push(v); else if (!(k in d)) d[k] = v;
      });
      return d;
    },
    remove: function () { if (this.el.parentNode) this.el.parentNode.removeChild(this.el); }
  };

  // --------------------------------------------------------- CKLB rules --

  function CklbRule(obj, stig) { this.obj = obj; this.stig = stig; }
  CklbRule.prototype = {
    get: function (attr) {
      var o = this.obj;
      if (attr === 'Check_Content_Ref') return o.check_content_ref && o.check_content_ref.name ? str(o.check_content_ref.name) : '';
      var k = CKL_TO_CKLB[attr];
      return k ? str(o[k]) : '';
    },
    getAll: function (attr) {
      if (attr === 'CCI_REF') return (this.obj.ccis || []).map(str);
      if (attr === 'LEGACY_ID') return (this.obj.legacy_ids || []).map(str);
      var v = this.get(attr); return v ? [v] : [];
    },
    get status() { return CKLB_TO_STATUS[str(this.obj.status).toLowerCase()] || normStatus(this.obj.status); },
    set status(v) { this.obj.status = STATUS_TO_CKLB[normStatus(v)] || 'not_reviewed'; },
    get details() { return str(this.obj.finding_details); },
    set details(v) { this.obj.finding_details = str(v); },
    get comments() { return str(this.obj.comments); },
    set comments(v) { this.obj.comments = str(v); },
    get sevOverride() {
      var ov = this.obj.overrides && this.obj.overrides.severity;
      return ov ? str(ov.severity).toLowerCase() : '';
    },
    set sevOverride(v) {
      v = str(v).toLowerCase();
      if (!this.obj.overrides || typeof this.obj.overrides !== 'object') this.obj.overrides = {};
      if (blank(v)) { delete this.obj.overrides.severity; return; }
      var ov = this.obj.overrides.severity || (this.obj.overrides.severity = { severity: v, reason: '' });
      ov.severity = v;
    },
    get sevJustification() {
      var ov = this.obj.overrides && this.obj.overrides.severity;
      return ov ? str(ov.reason) : '';
    },
    set sevJustification(v) {
      if (!this.obj.overrides || !this.obj.overrides.severity) { if (blank(v)) return; this.sevOverride = this.get('Severity') || 'medium'; }
      this.obj.overrides.severity.reason = str(v);
    },
    data: function () {
      var o = this.obj, d = {};
      FIELD_MAP.forEach(function (p) { if (p[1]) d[p[0]] = str(o[p[1]]); });
      d.Check_Content_Ref = o.check_content_ref && o.check_content_ref.name ? str(o.check_content_ref.name) : '';
      d.LEGACY_ID = (o.legacy_ids || []).map(str);
      d.CCI_REF = (o.ccis || []).map(str);
      return d;
    },
    remove: function () {
      var arr = this.stig.raw.rules, i = arr.indexOf(this.obj);
      if (i >= 0) { arr.splice(i, 1); this.stig.raw.size = arr.length; }
    }
  };

  // Shared rule accessors
  [CklRule, CklbRule].forEach(function (C) {
    Object.defineProperties(C.prototype, {
      vulnNum: { get: function () { return this.get('Vuln_Num'); } },
      ruleVer: { get: function () { return this.get('Rule_Ver'); } },
      ruleId: { get: function () { return this.get('Rule_ID'); } },
      title: { get: function () { return this.get('Rule_Title'); } },
      severity: { get: function () { return this.get('Severity').toLowerCase(); } },
      cat: { get: function () { return catOf(this.get('Severity'), this.sevOverride); } }
    });
  });

  // -------------------------------------------------------------- parse --

  function ParseError(msg) { this.name = 'ParseError'; this.message = msg; }
  ParseError.prototype = Object.create(Error.prototype);

  function parseChecklist(text, fileName) {
    text = str(text).replace(/^﻿/, '');
    var t = text.replace(/^\s+/, '');
    if (t.charAt(0) === '{') return parseCklb(text, fileName);
    if (t.charAt(0) === '<') return parseCkl(text, fileName);
    throw new ParseError((fileName || 'File') + ' is not a STIG checklist (.ckl or .cklb).');
  }

  function parseCkl(text, fileName) {
    if (!XmlParser) throw new ParseError('No XML parser available.');
    var doc = new XmlParser().parseFromString(text, 'application/xml');
    var perr = doc.getElementsByTagName('parsererror');
    if (perr.length) throw new ParseError((fileName || 'File') + ' is not valid XML: ' + elText(perr[0]).slice(0, 200));
    var rootEl = doc.documentElement;
    if (!rootEl || rootEl.nodeName !== 'CHECKLIST') {
      throw new ParseError((fileName || 'File') + ' is not a STIG Viewer checklist (no <CHECKLIST> root).');
    }
    var cl = new Checklist('ckl', fileName, text);
    cl.doc = doc;
    cl._load();
    return cl;
  }

  function parseCklb(text, fileName) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) {
      throw new ParseError((fileName || 'File') + ' is not valid JSON: ' + e.message);
    }
    if (!obj || !Array.isArray(obj.stigs)) {
      throw new ParseError((fileName || 'File') + ' is not a STIG Viewer 3 checklist (no "stigs" list).');
    }
    var cl = new Checklist('cklb', fileName, text);
    cl.json = obj;
    cl._load();
    return cl;
  }

  // ---------------------------------------------------------- Checklist --

  function Checklist(format, fileName, text) {
    this.format = format;
    this.fileName = fileName || ('checklist.' + format);
    this.text = text;
    this.stigs = [];
  }
  Checklist.prototype = {
    _load: function () {
      var self = this;
      this.stigs = [];
      if (this.format === 'ckl') {
        var stigsEl = elKid(this.doc.documentElement, 'STIGS');
        var iStigs = stigsEl ? elKids(stigsEl, 'iSTIG') : [];
        iStigs.forEach(function (is) {
          var info = {};
          var si = elKid(is, 'STIG_INFO');
          if (si) elKids(si, 'SI_DATA').forEach(function (d) { info[elText(elKid(d, 'SID_NAME'))] = elText(elKid(d, 'SID_DATA')); });
          var stig = { raw: is, info: info, id: str(info.stigid), title: str(info.title), version: str(info.version), release: str(info.releaseinfo), rules: [] };
          stig.rules = elKids(is, 'VULN').map(function (v) { return new CklRule(v, stig); });
          self.stigs.push(stig);
        });
      } else {
        this.json.stigs.forEach(function (s) {
          if (!Array.isArray(s.rules)) s.rules = [];
          var info = {
            stigid: str(s.stig_id), title: str(s.stig_name || s.display_name), version: str(s.version),
            releaseinfo: str(s.release_info), uuid: str(s.uuid), classification: '', description: '',
            filename: '', customname: '', notice: '', source: ''
          };
          var stig = { raw: s, info: info, id: info.stigid, title: info.title, version: info.version, release: info.releaseinfo, rules: [] };
          stig.rules = s.rules.map(function (r) { return new CklbRule(r, stig); });
          self.stigs.push(stig);
        });
      }
      this.stigs.forEach(function (s) { s.label = stigLabel(s); });
    },
    get asset() {
      var a = {};
      if (this.format === 'ckl') {
        var el = elKid(this.doc.documentElement, 'ASSET');
        ASSET_FIELDS.forEach(function (f) { a[f] = el ? elText(elKid(el, f)) : ''; });
      } else {
        var t = this.json.target_data || {};
        ASSET_FIELDS.forEach(function (f) { a[f] = ASSET_TO_CKLB[f] ? str(t[ASSET_TO_CKLB[f]]) : ''; });
        a.MARKING = str(t.marking || '');
      }
      return a;
    },
    get host() { var a = this.asset; return a.HOST_NAME || a.HOST_FQDN || a.HOST_IP || ''; },
    get rules() { var out = []; this.stigs.forEach(function (s) { s.rules.forEach(function (r) { out.push(r); }); }); return out; },
    clone: function () {
      return this.format === 'ckl' ? parseCkl(this.serialize(), this.fileName) : parseCklb(this.serialize(), this.fileName);
    },
    // Remove every rule for which keep(rule) is false.
    filterRules: function (keep) {
      var removed = 0;
      if (this.format === 'cklb') {
        // Compact once per STIG instead of searching and splicing for every removal.
        this.stigs.forEach(function (s) {
          var kept = s.rules.filter(function (r) { return keep(r); });
          removed += s.rules.length - kept.length;
          s.raw.rules = kept.map(function (r) { return r.obj; });
          s.raw.size = kept.length;
        });
      } else {
        this.rules.forEach(function (r) { if (!keep(r)) { r.remove(); removed++; } });
      }
      this._load();
      return removed;
    },
    serialize: function () {
      if (this.format === 'cklb') return JSON.stringify(this.json);
      var body = new XmlSerializer().serializeToString(this.doc);
      body = body.replace(/^<\?xml[^>]*\?>\s*/, '');
      // Keep <TAG></TAG> instead of <TAG/>: matches STIG Viewer output and keeps diffs small.
      body = body.replace(/<([A-Za-z_][\w.\-]*)(\s[^<>]*?)?\s*\/>/g, function (m, tag, attrs) { return '<' + tag + (attrs || '') + '></' + tag + '>'; });
      body = body.replace(/-->\s*<CHECKLIST/, '-->\n<CHECKLIST');
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + body;
    },
    summary: function () {
      var cats = ['CAT I', 'CAT II', 'CAT III', 'CAT ?'];
      var s = { total: 0, byStatus: {}, byCat: {} };
      STATUSES.forEach(function (st) { s.byStatus[st] = 0; });
      cats.forEach(function (c) { s.byCat[c] = {}; STATUSES.forEach(function (st) { s.byCat[c][st] = 0; }); });
      this.rules.forEach(function (r) {
        var st = r.status || 'Not_Reviewed', c = r.cat;
        s.total++;
        s.byStatus[st] = (s.byStatus[st] || 0) + 1;
        s.byCat[c][st] = (s.byCat[c][st] || 0) + 1;
      });
      var done = s.byStatus.NotAFinding + s.byStatus.Not_Applicable + s.byStatus.Open;
      s.reviewedPct = s.total ? Math.round(done * 100 / s.total) : 0;
      s.compliantPct = s.total ? Math.round((s.byStatus.NotAFinding + s.byStatus.Not_Applicable) * 100 / s.total) : 0;
      return s;
    }
  };

  function stigLabel(s) {
    var l = s.title || s.id || '(unnamed STIG)';
    if (!blank(s.version)) l += '  V' + s.version;
    if (!blank(s.release)) l += '  [' + s.release + ']';
    return l;
  }

  // ------------------------------------------------------------ matching --

  function indexRules(stig) {
    var ix = { vuln: {}, ver: {}, base: {} };
    if (!stig) return ix;
    stig.rules.forEach(function (r) {
      var vn = r.vulnNum, rv = r.ruleVer, rb = ruleIdBase(r.ruleId);
      if (!blank(vn) && !ix.vuln[vn]) ix.vuln[vn] = r;
      if (!blank(rv) && !ix.ver[rv]) ix.ver[rv] = r;
      if (!blank(rb) && !ix.base[rb]) ix.base[rb] = r;
    });
    return ix;
  }
  function findMatch(ix, r) {
    var vn = r.vulnNum, rv = r.ruleVer, rb = ruleIdBase(r.ruleId);
    if (!blank(vn) && ix.vuln[vn]) return { rule: ix.vuln[vn], by: 'Vuln_Num' };
    if (!blank(rv) && ix.ver[rv]) return { rule: ix.ver[rv], by: 'Rule_Ver' };
    if (!blank(rb) && ix.base[rb]) return { rule: ix.base[rb], by: 'Rule_ID' };
    return null;
  }

  function pairStigs(baseStigs, otherStigs) {
    var byId = {};
    otherStigs.forEach(function (s) { if (!blank(s.id) && !byId[s.id]) byId[s.id] = s; });
    return baseStigs.map(function (s) {
      if (!blank(s.id) && byId[s.id]) return byId[s.id];
      if (baseStigs.length === 1 && otherStigs.length === 1) return otherStigs[0];
      return null;
    });
  }

  var CLOSED = ['NotAFinding', 'Not_Applicable'];
  function changeOf(oldS, newS) {
    if (oldS === newS) {
      if (newS === 'Open') return 'Still Open';
      if (newS === 'Not_Reviewed') return 'Still Not Reviewed';
      return 'Unchanged';
    }
    if (oldS === 'Open' && CLOSED.indexOf(newS) >= 0) return 'Fixed';
    if (CLOSED.indexOf(oldS) >= 0 && newS === 'Open') return 'Regressed';
    if (newS === 'Open') return 'Newly Open';
    if (newS === 'Not_Reviewed') return 'Reset to Not Reviewed';
    return 'Status Changed';
  }

  var CHANGE_ORDER = ['Regressed', 'Newly Open', 'Fixed', 'Status Changed', 'Reset to Not Reviewed', 'New Rule',
    'Still Open', 'Still Not Reviewed', 'Removed Rule', 'Unchanged', 'Not Re-checked'];
  var CHANGE_CLASS = {
    'Fixed': 'ok', 'Regressed': 'bad', 'Newly Open': 'bad', 'Still Open': 'warn', 'Status Changed': 'info',
    'Reset to Not Reviewed': 'warn', 'Still Not Reviewed': 'warn', 'Unchanged': 'mute', 'New Rule': 'info',
    'Removed Rule': 'mute', 'Not Re-checked': 'mute'
  };
  var ANNOTATIONS = ['details', 'comments', 'sevOverride', 'sevJustification'];

  /*
   * merge(oldCl, newCl, opts)
   *   opts.partial      NEW is a subset (worked Opens file); output is built on OLD.
   *   opts.carryStatus  New STIG release mode: when NEW says Not Reviewed, keep OLD's status.
   *   opts.format       'same' (default) | 'ckl' | 'cklb' for the output file.
   */
  function merge(oldCl, newCl, opts) {
    opts = opts || {};
    var partial = !!opts.partial, carryStatus = !!opts.carryStatus && !partial;
    var out = (partial ? oldCl : newCl).clone();
    var src = partial ? newCl : oldCl;
    var rows = [], stigs = [], warnings = [];
    var stats = { details: 0, comments: 0, statuses: 0, revised: 0 };

    var oh = str(oldCl.host).toLowerCase(), nh = str(newCl.host).toLowerCase();
    if (oh && nh && oh !== nh) {
      warnings.push('Host names do not match: OLD is "' + oldCl.host + '", NEW is "' + newCl.host + '". Make sure these checklists are for the same system.');
    }

    var paired = pairStigs(out.stigs, src.stigs);
    var usedSrc = new Set();

    out.stigs.forEach(function (stig, i) {
      var other = paired[i];
      if (other) usedSrc.add(other);
      var label = stig.label;
      var bench = false;
      if (!other) {
        warnings.push(partial
          ? 'No re-checked rules for "' + label + '"; it was passed through unchanged.'
          : 'No matching STIG in the OLD checklist for "' + label + '"; every rule is reported as a New Rule.');
      } else if (!partial) {
        bench = other.release !== stig.release || other.version !== stig.version;
      }
      stigs.push({ label: label, oldLabel: other ? other.label : '', benchmarkChanged: bench });

      var ix = indexRules(other);
      var matched = new Set();

      stig.rules.forEach(function (r) {
        var m = other ? findMatch(ix, r) : null;
        var row = {
          stig: label, vulnNum: r.vulnNum, ruleVer: r.ruleVer, title: r.title,
          oldStatus: '', newStatus: '', change: '', matchedBy: '', note: '', carried: false, cat: ''
        };

        if (!m) {
          if (partial) {
            row.oldStatus = row.newStatus = r.status;
            row.change = 'Not Re-checked';
            row.note = 'Carried forward untouched from the previous checklist';
          } else {
            row.newStatus = r.status;
            row.change = 'New Rule';
            row.note = 'Not present in the previous checklist';
          }
          row.cat = r.cat;
          rows.push(row);
          return;
        }

        var o = m.rule;
        matched.add(o);

        if (partial) {
          // r = OLD (in output), o = re-checked NEW
          row.oldStatus = r.status;
          if (!blank(o.status)) r.status = o.status;
          ANNOTATIONS.forEach(function (f) {
            if (!blank(o[f])) { r[f] = o[f]; if (f === 'details') stats.details++; if (f === 'comments') stats.comments++; }
          });
          row.newStatus = r.status;
        } else {
          // r = NEW (in output), o = OLD
          row.oldStatus = o.status;
          if (carryStatus && (r.status === 'Not_Reviewed' || blank(r.status)) && !blank(o.status) && o.status !== 'Not_Reviewed') {
            r.status = o.status;
            row.carried = true;
            stats.statuses++;
          }
          ANNOTATIONS.forEach(function (f) {
            if (blank(r[f]) && !blank(o[f])) { r[f] = o[f]; if (f === 'details') stats.details++; if (f === 'comments') stats.comments++; }
          });
          row.newStatus = r.status;

          var notes = [];
          if (m.by !== 'Vuln_Num') {
            notes.push(o.vulnNum && o.vulnNum !== r.vulnNum
              ? 'Renumbered: was ' + o.vulnNum + ' (matched on ' + m.by + ')'
              : 'Matched on ' + m.by);
          }
          var ro = ruleRevision(o.ruleId), rn = ruleRevision(r.ruleId);
          if (ro && rn && ro !== rn) {
            stats.revised++;
            notes.push('Rule text revised (r' + ro + ' → r' + rn + ')' + (row.carried ? ': status carried, re-verify' : ''));
          } else if (row.carried) {
            notes.push('Status carried from previous checklist');
          }
          row.note = notes.join('; ');
        }
        row.matchedBy = m.by;
        row.cat = r.cat;
        row.change = changeOf(row.oldStatus, row.newStatus);
        rows.push(row);
      });

      if (!partial && other) {
        other.rules.forEach(function (o) {
          if (matched.has(o)) return;
          rows.push({
            stig: label, vulnNum: o.vulnNum, ruleVer: o.ruleVer, title: o.title, cat: o.cat,
            oldStatus: o.status, newStatus: '', change: 'Removed Rule', matchedBy: '', carried: false,
            note: 'Dropped from the newer STIG release; not carried into the merged file'
          });
        });
      }
    });

    if (partial) {
      src.stigs.forEach(function (s) {
        if (!usedSrc.has(s)) warnings.push('Re-checked STIG "' + s.label + '" is not in the full checklist and was ignored.');
      });
    } else {
      src.stigs.forEach(function (s) {
        if (!usedSrc.has(s)) warnings.push('"' + s.label + '" is in the OLD checklist but not the NEW one; it is not in the merged file.');
      });
    }

    var output = out;
    if (opts.format === 'ckl' && out.format !== 'ckl') output = toCkl(out);
    if (opts.format === 'cklb' && out.format !== 'cklb') output = toCklb(out);

    return {
      output: output, rows: rows, stigs: stigs, warnings: warnings, stats: stats,
      counts: countRows(rows), partial: partial, carryStatus: carryStatus,
      oldName: oldCl.fileName, newName: newCl.fileName, host: newCl.host || oldCl.host
    };
  }

  function countRows(rows) {
    var c = {};
    CHANGE_ORDER.forEach(function (k) { c[k] = 0; });
    rows.forEach(function (r) { c[r.change] = (c[r.change] || 0) + 1; });
    c.openNow = rows.filter(function (r) { return r.newStatus === 'Open'; }).length;
    c.notReviewedNow = rows.filter(function (r) { return r.newStatus === 'Not_Reviewed'; }).length;
    c.total = rows.length;
    return c;
  }

  function defaultMergeName(oldCl, newCl, opts) {
    var src = opts && opts.partial ? oldCl : newCl;
    var ext = opts && opts.format && opts.format !== 'same' ? opts.format : src.format;
    return baseName(src.fileName) + (opts && opts.partial ? '_updated.' : '_merged.') + ext;
  }

  // ------------------------------------------------------- export opens --

  /* exportOpens(cl, { statuses: ['Open','Not_Reviewed'], cats: ['CAT I', ...] }) */
  function exportOpens(cl, opts) {
    opts = opts || {};
    var statuses = opts.statuses && opts.statuses.length ? opts.statuses : ['Open', 'Not_Reviewed'];
    var cats = opts.cats && opts.cats.length ? opts.cats : null;
    var out = cl.clone();
    var kept = [];
    var removed = out.filterRules(function (r) {
      var keep = statuses.indexOf(r.status || 'Not_Reviewed') >= 0 && (!cats || cats.indexOf(r.cat) >= 0);
      if (keep) kept.push({ stig: r.stig.label, vulnNum: r.vulnNum, ruleVer: r.ruleVer, cat: r.cat, status: r.status, title: r.title, details: r.details, comments: r.comments });
      return keep;
    });
    return { output: out, kept: kept, removed: removed, name: baseName(cl.fileName) + '_opens.' + cl.format };
  }

  // ---------------------------------------------------------- converting --

  function toCkl(cl) {
    if (cl.format === 'ckl') return cl.clone();
    var a = cl.asset, L = [];
    L.push('<?xml version="1.0" encoding="UTF-8"?>');
    // XML comments cannot contain two consecutive hyphens.
    var source = xmlEsc(baseName(cl.fileName)).replace(/-(?=-)/g, '- ');
    L.push('<!--Converted by Ferret from ' + source + '.cklb-->');
    L.push('<CHECKLIST>', '\t<ASSET>');
    ASSET_FIELDS.forEach(function (f) {
      var v = a[f];
      if (f === 'ROLE' && blank(v)) v = 'None';
      if (f === 'ASSET_TYPE' && blank(v)) v = 'Computing';
      if (f === 'WEB_OR_DATABASE') v = String(v) === 'true' ? 'true' : 'false';
      L.push('\t\t<' + f + '>' + xmlEsc(v) + '</' + f + '>');
    });
    L.push('\t</ASSET>', '\t<STIGS>');
    cl.stigs.forEach(function (s) {
      L.push('\t\t<iSTIG>', '\t\t\t<STIG_INFO>');
      SI_FIELDS.forEach(function (f) {
        var v = str(s.info[f]);
        L.push('\t\t\t\t<SI_DATA>', '\t\t\t\t\t<SID_NAME>' + f + '</SID_NAME>');
        if (v !== '') L.push('\t\t\t\t\t<SID_DATA>' + xmlEsc(v) + '</SID_DATA>');
        L.push('\t\t\t\t</SI_DATA>');
      });
      L.push('\t\t\t</STIG_INFO>');
      s.rules.forEach(function (r) {
        var d = r.data();
        L.push('\t\t\t<VULN>');
        FIELD_MAP.forEach(function (p) {
          L.push('\t\t\t\t<STIG_DATA>', '\t\t\t\t\t<VULN_ATTRIBUTE>' + p[0] + '</VULN_ATTRIBUTE>',
            '\t\t\t\t\t<ATTRIBUTE_DATA>' + xmlEsc(d[p[0]]) + '</ATTRIBUTE_DATA>', '\t\t\t\t</STIG_DATA>');
        });
        ['LEGACY_ID', 'CCI_REF'].forEach(function (k) {
          (d[k] || []).forEach(function (v) {
            L.push('\t\t\t\t<STIG_DATA>', '\t\t\t\t\t<VULN_ATTRIBUTE>' + k + '</VULN_ATTRIBUTE>',
              '\t\t\t\t\t<ATTRIBUTE_DATA>' + xmlEsc(v) + '</ATTRIBUTE_DATA>', '\t\t\t\t</STIG_DATA>');
          });
        });
        L.push('\t\t\t\t<STATUS>' + xmlEsc(r.status || 'Not_Reviewed') + '</STATUS>');
        L.push('\t\t\t\t<FINDING_DETAILS>' + xmlEsc(r.details) + '</FINDING_DETAILS>');
        L.push('\t\t\t\t<COMMENTS>' + xmlEsc(r.comments) + '</COMMENTS>');
        L.push('\t\t\t\t<SEVERITY_OVERRIDE>' + xmlEsc(r.sevOverride) + '</SEVERITY_OVERRIDE>');
        L.push('\t\t\t\t<SEVERITY_JUSTIFICATION>' + xmlEsc(r.sevJustification) + '</SEVERITY_JUSTIFICATION>');
        L.push('\t\t\t</VULN>');
      });
      L.push('\t\t</iSTIG>');
    });
    L.push('\t</STIGS>', '</CHECKLIST>');
    return parseCkl(L.join('\n'), baseName(cl.fileName) + '.ckl');
  }

  function toCklb(cl) {
    if (cl.format === 'cklb') return cl.clone();
    var a = cl.asset;
    var td = { target_type: a.ASSET_TYPE || 'Computing', host_name: a.HOST_NAME, ip_address: a.HOST_IP,
      mac_address: a.HOST_MAC, fqdn: a.HOST_FQDN, comments: a.TARGET_COMMENT, role: a.ROLE || 'None',
      is_web_database: String(a.WEB_OR_DATABASE) === 'true', technology_area: a.TECH_AREA,
      web_db_site: a.WEB_DB_SITE, web_db_instance: a.WEB_DB_INSTANCE };
    var obj = {
      title: a.HOST_NAME ? a.HOST_NAME : baseName(cl.fileName),
      id: uuid(), active: false, mode: 1, has_path: true, target_data: td, stigs: [], cklb_version: '1.0'
    };
    cl.stigs.forEach(function (s) {
      var su = s.info.uuid || uuid();
      var st = {
        stig_name: s.title, display_name: s.title.replace(/ Security Technical Implementation Guide$/, ''),
        stig_id: s.id, release_info: s.release, version: s.version, uuid: su,
        reference_identifier: '', size: s.rules.length, rules: []
      };
      s.rules.forEach(function (r) {
        var d = r.data(), rule = { uuid: uuid(), stig_uuid: su };
        FIELD_MAP.forEach(function (p) { if (p[1]) rule[p[1]] = str(d[p[0]]); });
        rule.stig_uuid = su;
        rule.rule_id_src = rule.rule_id;
        rule.check_content_ref = { href: '', name: d.Check_Content_Ref || 'M' };
        rule.legacy_ids = d.LEGACY_ID || [];
        rule.ccis = d.CCI_REF || [];
        rule.group_tree = [{ id: rule.group_id, title: rule.group_title, description: '<GroupDescription></GroupDescription>' }];
        rule.status = STATUS_TO_CKLB[r.status] || 'not_reviewed';
        rule.overrides = {};
        if (!blank(r.sevOverride)) rule.overrides.severity = { severity: r.sevOverride, reason: r.sevJustification };
        rule.comments = r.comments;
        rule.finding_details = r.details;
        st.rules.push(rule);
      });
      obj.stigs.push(st);
    });
    return parseCklb(JSON.stringify(obj), baseName(cl.fileName) + '.cklb');
  }

  // -------------------------------------------------------------- batch --

  // Pair OLD and NEW checklists by host name + STIG ids, then by file name.
  function pairBatch(olds, news) {
    function stigKey(cl) { return cl.stigs.map(function (s) { return s.id; }).sort().join('|'); }
    function key(cl) { return str(cl.host).toLowerCase() + '#' + stigKey(cl); }
    function fileKey(cl) {
      return baseName(cl.fileName).toLowerCase()
        .replace(/_(opens|merged|updated)$/g, '')
        .replace(/\d{4}[-_.]?\d{2}([-_.]?\d{2})?/g, '')
        .replace(/[^a-z0-9]+/g, '');
    }
    var pairs = [], left = olds.slice();
    var unmatchedNew = [];
    news.forEach(function (n) {
      var i = -1, how = '';
      if (n.host) { i = left.findIndex(function (o) { return key(o) === key(n); }); how = 'host + STIG'; }
      if (i < 0) { i = left.findIndex(function (o) { return o.host && n.host && o.host.toLowerCase() === n.host.toLowerCase(); }); how = 'host'; }
      if (i < 0) { i = left.findIndex(function (o) { return fileKey(o) === fileKey(n) && fileKey(n) !== ''; }); how = 'file name'; }
      if (i < 0) { unmatchedNew.push(n); return; }
      pairs.push({ old: left[i], new: n, how: how });
      left.splice(i, 1);
    });
    return { pairs: pairs, unmatchedOld: left, unmatchedNew: unmatchedNew };
  }

  // ---------------------------------------------------------------- CSV --

  function toCsv(rows, cols) {
    function q(v) { v = str(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var lines = [cols.map(function (c) { return q(c[0]); }).join(',')];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return q(typeof c[1] === 'function' ? c[1](r) : r[c[1]]); }).join(',')); });
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
  var DELTA_COLS = [['STIG', 'stig'], ['Vuln ID', 'vulnNum'], ['STIG ID', 'ruleVer'], ['CAT', 'cat'], ['Change', 'change'],
    ['Old Status', function (r) { return STATUS_LABEL[r.oldStatus] || r.oldStatus; }],
    ['New Status', function (r) { return STATUS_LABEL[r.newStatus] || r.newStatus; }],
    ['Rule Title', 'title'], ['Note', 'note']];
  var WORKLIST_COLS = [['STIG', 'stig'], ['Vuln ID', 'vulnNum'], ['STIG ID', 'ruleVer'], ['CAT', 'cat'],
    ['Status', function (r) { return STATUS_LABEL[r.status] || r.status; }], ['Rule Title', 'title'],
    ['Finding Details', 'details'], ['Comments', 'comments']];

  // POA&M-style worklist of every open finding in a checklist
  function poamRows(cl) {
    return cl.rules.filter(function (r) { return r.status === 'Open'; }).map(function (r) {
      var d = r.data();
      return { host: cl.host, stig: r.stig.label, vulnNum: r.vulnNum, ruleVer: r.ruleVer, cat: r.cat,
        title: r.title, ccis: (d.CCI_REF || []).join(' '), details: r.details, comments: r.comments,
        fix: d.Fix_Text, override: r.sevOverride, justification: r.sevJustification };
    });
  }
  var POAM_COLS = [['Host', 'host'], ['STIG', 'stig'], ['Vuln ID', 'vulnNum'], ['STIG ID', 'ruleVer'], ['CAT', 'cat'],
    ['Rule Title', 'title'], ['CCI', 'ccis'], ['Finding Details', 'details'], ['Comments', 'comments'],
    ['Severity Override', 'override'], ['Override Justification', 'justification'], ['Fix Text', 'fix']];

  // ---------------------------------------------------------------- ZIP --

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function utf8(s) { return new TextEncoder().encode(s); }

  // Store-only ZIP (no compression): tiny, dependency-free, opens everywhere.
  function makeZip(files) {
    var parts = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach(function (f) {
      var name = utf8(f.name), data = typeof f.data === 'string' ? utf8(f.data) : f.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (n, p) { return n + p.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    var all = parts.concat(central, [new Uint8Array(e.buffer)]);
    var total = all.reduce(function (n, p) { return n + p.length; }, 0), out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  // ------------------------------------------------------------- report --

  var REPORT_CSS = [
    ':root{--ink:#1B2A41;--amber:#E8A33D;--cream:#FFF6E6;--line:#E3E6EB;--mut:#5C6573}',
    '*{box-sizing:border-box}body{font-family:"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;margin:0;color:#1b1b1b;background:#fff;font-size:13px}',
    '.hdr{display:flex;align-items:center;gap:14px;background:var(--ink);color:#fff;padding:14px 24px}',
    '.hdr svg{width:44px;height:44px;flex:none}.hdr h1{font-size:19px;margin:0}.hdr .sub{font-size:12px;opacity:.8}',
    '.wrap{padding:18px 24px 40px}',
    'h2{font-size:14px;margin:22px 0 8px;border-bottom:2px solid var(--amber);padding-bottom:4px;color:var(--ink)}',
    '.meta{color:var(--mut);font-size:12px;line-height:1.6;word-break:break-all}',
    '.cards{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 6px}',
    '.card{border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-width:112px;background:#fff}',
    '.card .n{font-size:24px;font-weight:700;color:var(--ink)}.card .l{font-size:10.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.5px}',
    '.card.ok{border-color:#1e7a35;background:#f1faf3}.card.bad{border-color:#b3261e;background:#fdf2f1}.card.warn{border-color:#b7791f;background:#fffaf0}',
    'table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid var(--line);padding:5px 7px;text-align:left;vertical-align:top}',
    'th{background:#F4F5F7;position:sticky;top:0;cursor:pointer;user-select:none}tr:nth-child(even) td{background:#FAFAFB}',
    '.tag{display:inline-block;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap}',
    '.tag.ok{background:#d7f2de;color:#14532d}.tag.bad{background:#fbdad7;color:#7f1d1d}.tag.warn{background:#fdefc8;color:#713f12}',
    '.tag.info{background:#dbe8fb;color:#1e3a8a}.tag.mute{background:#eceef1;color:#4b5563}',
    '.nw{white-space:nowrap}.note{color:#6b7280;font-size:11px}',
    '.banner{border-radius:8px;padding:9px 13px;margin:8px 0;font-size:12px}',
    '.banner.rev{background:#fffaf0;border:1px solid #b7791f}.banner.err{background:#fdf2f1;border:1px solid #b3261e}',
    '.tools{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap}',
    '#filter{padding:7px 10px;width:340px;max-width:100%;font-size:13px;border:1px solid #c9ced6;border-radius:6px}',
    '.chip{border:1px solid #c9ced6;background:#fff;border-radius:14px;padding:4px 10px;font-size:11.5px;cursor:pointer}',
    '.chip.on{background:var(--ink);color:#fff;border-color:var(--ink)}',
    '.foot{color:var(--mut);font-size:11px;margin-top:24px}',
    '@media print{.tools{display:none}th{position:static}.hdr{-webkit-print-color-adjust:exact;print-color-adjust:exact}}'
  ].join('\n');

  var REPORT_JS = [
    'function flt(){var q=document.getElementById("filter").value.toLowerCase();',
    'var on=[].map.call(document.querySelectorAll(".chip.on"),function(c){return c.getAttribute("data-c")});',
    'var rs=document.querySelectorAll("#t tbody tr");for(var i=0;i<rs.length;i++){var r=rs[i];',
    'var okq=r.textContent.toLowerCase().indexOf(q)>-1;var okc=!on.length||on.indexOf(r.getAttribute("data-c"))>-1;',
    'r.style.display=okq&&okc?"":"none";}}',
    'function chip(el){el.classList.toggle("on");flt();}',
    'var dir={};function srt(n){var tb=document.querySelector("#t tbody");var rs=[].slice.call(tb.rows);dir[n]=!dir[n];',
    'rs.sort(function(a,b){var x=a.cells[n].textContent.trim(),y=b.cells[n].textContent.trim();return (x>y?1:x<y?-1:0)*(dir[n]?1:-1);});',
    'rs.forEach(function(r){tb.appendChild(r)});}'
  ].join('\n');

  function cardsHtml(c) {
    var cards = [
      [c['Fixed'], 'Fixed', 'ok'], [c['Regressed'], 'Regressed', 'bad'], [c['Newly Open'], 'Newly Open', 'bad'],
      [c['Still Open'], 'Still Open', 'warn'], [c.openNow, 'Open Now', 'warn'], [c.notReviewedNow, 'Not Reviewed', 'warn'],
      [c['New Rule'], 'New Rules', ''], [c['Removed Rule'], 'Removed', ''], [c.total, 'Total Rules', '']
    ];
    return '<div class="cards">' + cards.map(function (k) {
      return '<div class="card ' + k[2] + '"><div class="n">' + (k[0] || 0) + '</div><div class="l">' + k[1] + '</div></div>';
    }).join('') + '</div>';
  }

  function catTableHtml(rows) {
    var h = '<table style="max-width:520px"><tr><th>Severity</th><th>Open now</th><th>Not Reviewed</th><th>Fixed this cycle</th></tr>';
    ['CAT I', 'CAT II', 'CAT III', 'CAT ?'].forEach(function (cat) {
      var o = 0, nr = 0, f = 0;
      rows.forEach(function (r) {
        if (r.cat !== cat) return;
        if (r.newStatus === 'Open') o++;
        if (r.newStatus === 'Not_Reviewed') nr++;
        if (r.change === 'Fixed') f++;
      });
      if (cat === 'CAT ?' && !o && !nr && !f) return;
      h += '<tr><td>' + cat + '</td><td>' + o + '</td><td>' + nr + '</td><td>' + f + '</td></tr>';
    });
    return h + '</table>';
  }

  function sortRows(rows) {
    return rows.slice().sort(function (a, b) {
      var d = CHANGE_ORDER.indexOf(a.change) - CHANGE_ORDER.indexOf(b.change);
      if (d) return d;
      if (a.cat !== b.cat) return a.cat < b.cat ? -1 : 1;
      return a.vulnNum < b.vulnNum ? -1 : a.vulnNum > b.vulnNum ? 1 : 0;
    });
  }

  function ruleTableHtml(rows, showStig) {
    var present = CHANGE_ORDER.filter(function (k) { return rows.some(function (r) { return r.change === k; }); });
    var h = '<div class="tools"><input id="filter" placeholder="Filter: V-2532, CAT I, password..." oninput="flt()">' +
      present.map(function (k) { return '<button class="chip" data-c="' + htmlEsc(k) + '" onclick="chip(this)">' + htmlEsc(k) + '</button>'; }).join('') + '</div>';
    h += '<table id="t"><thead><tr><th onclick="srt(0)">Change</th><th onclick="srt(1)">Vuln ID</th><th onclick="srt(2)">STIG ID</th><th onclick="srt(3)">CAT</th><th onclick="srt(4)">Old</th><th onclick="srt(5)">New</th><th onclick="srt(6)">Rule Title</th></tr></thead><tbody>';
    sortRows(rows).forEach(function (r) {
      h += '<tr data-c="' + htmlEsc(r.change) + '"><td class="nw"><span class="tag ' + (CHANGE_CLASS[r.change] || 'info') + '">' + htmlEsc(r.change) + '</span></td>' +
        '<td class="nw">' + htmlEsc(r.vulnNum) + '</td><td class="nw">' + htmlEsc(r.ruleVer) + '</td><td class="nw">' + htmlEsc(r.cat) + '</td>' +
        '<td class="nw">' + htmlEsc(STATUS_LABEL[r.oldStatus] || r.oldStatus) + '</td><td class="nw">' + htmlEsc(STATUS_LABEL[r.newStatus] || r.newStatus) + '</td>' +
        '<td>' + htmlEsc(r.title) + (showStig ? '<br><span class="note">' + htmlEsc(r.stig) + '</span>' : '') + (r.note ? '<br><span class="note">' + htmlEsc(r.note) + '</span>' : '') + '</td></tr>';
    });
    return h + '</tbody></table>';
  }

  function reportShell(title, sub, body, logoSvg) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + htmlEsc(title) + '</title><style>' + REPORT_CSS + '</style></head><body>' +
      '<div class="hdr">' + (logoSvg || '') + '<div><h1>' + htmlEsc(title) + '</h1><div class="sub">' + htmlEsc(sub) + '</div></div></div>' +
      '<div class="wrap">' + body + '<div class="foot">Generated by Ferret, the offline STIG checklist tool.</div></div>' +
      '<script>' + REPORT_JS + '</script></body></html>';
  }

  /* buildReport(mergeResult, { outName, changesOnly, logoSvg, generated }) */
  function buildReport(res, o) {
    o = o || {};
    var when = o.generated || new Date().toLocaleString();
    var body = '<div class="meta">Generated ' + htmlEsc(when) +
      (res.host ? '<br>Host: <b>' + htmlEsc(res.host) + '</b>' : '') +
      '<br>' + (res.partial ? 'Full checklist' : 'OLD') + ': ' + htmlEsc(res.oldName) +
      '<br>' + (res.partial ? 'Re-checked' : 'NEW') + ': ' + htmlEsc(res.newName) +
      (o.outName ? '<br>Merged: ' + htmlEsc(o.outName) : '') +
      '<br>Mode: ' + (res.partial ? 'Monthly re-check (partial)' : res.carryStatus ? 'New STIG release (answers carried forward)' : 'Full scan merge') + '</div>';
    res.warnings.forEach(function (w) { body += '<div class="banner err"><b>Check this:</b> ' + htmlEsc(w) + '</div>'; });
    res.stigs.forEach(function (s) {
      if (s.benchmarkChanged) {
        body += '<div class="banner rev"><b>STIG release changed.</b><br>Was: ' + htmlEsc(s.oldLabel) + '<br>Now: ' + htmlEsc(s.label) +
          '<br>Rules were matched by STIG ID / Rule ID where V-numbers moved. Review the New Rule and Removed Rule entries.</div>';
      }
    });
    body += cardsHtml(res.counts);
    body += '<div class="meta">Carried forward from the previous checklist: ' + res.stats.details + ' finding details, ' + res.stats.comments + ' comments' +
      (res.carryStatus ? ', ' + res.stats.statuses + ' statuses' : '') + (res.stats.revised ? '. Rules with revised text: ' + res.stats.revised : '') + '.</div>';
    body += '<h2>Open items by severity</h2>' + catTableHtml(res.rows);
    var rows = o.changesOnly ? res.rows.filter(function (r) { return ['Unchanged', 'Not Re-checked', 'Still Not Reviewed', 'Still Open'].indexOf(r.change) < 0; }) : res.rows;
    body += '<h2>' + (o.changesOnly ? 'Changed rules' : 'All rules') + ' (' + rows.length + ')</h2>' + ruleTableHtml(rows, res.stigs.length > 1);
    return reportShell('STIG Delta Report', res.host ? res.host : (res.newName || ''), body, o.logoSvg);
  }

  /* Combined report for a batch run: one summary row per host plus every rule. */
  function buildBatchReport(results, o) {
    o = o || {};
    var body = '<div class="meta">Generated ' + htmlEsc(o.generated || new Date().toLocaleString()) + '<br>' + results.length + ' checklists merged</div>';
    var tot = countRows([].concat.apply([], results.map(function (r) { return r.res.rows; })));
    body += cardsHtml(tot);
    body += '<h2>Per checklist</h2><table><tr><th>Host</th><th>Merged file</th><th>Fixed</th><th>Regressed</th><th>Newly Open</th><th>Open now</th><th>Not Reviewed</th><th>Warnings</th></tr>';
    results.forEach(function (r) {
      var c = r.res.counts;
      body += '<tr><td>' + htmlEsc(r.res.host || '-') + '</td><td>' + htmlEsc(r.name) + '</td><td>' + c['Fixed'] + '</td><td>' + c['Regressed'] + '</td><td>' +
        c['Newly Open'] + '</td><td>' + c.openNow + '</td><td>' + c.notReviewedNow + '</td><td>' + htmlEsc(r.res.warnings.join(' ')) + '</td></tr>';
    });
    body += '</table>';
    var all = [];
    results.forEach(function (r) { r.res.rows.forEach(function (x) { var y = Object.assign({}, x); y.title = '[' + (r.res.host || r.name) + '] ' + x.title; all.push(y); }); });
    var changed = all.filter(function (r) { return ['Unchanged', 'Not Re-checked', 'Still Not Reviewed'].indexOf(r.change) < 0; });
    body += '<h2>Changed and open rules across all checklists (' + changed.length + ')</h2>' + ruleTableHtml(changed, results.some(function (r) { return r.res.stigs.length > 1; }));
    return reportShell('STIG Batch Merge Report', results.length + ' checklists', body, o.logoSvg);
  }

  // -------------------------------------------------------------- export --

  root.FerretCore = {
    useXml: useXml, parseChecklist: parseChecklist, merge: merge, exportOpens: exportOpens,
    toCkl: toCkl, toCklb: toCklb, pairBatch: pairBatch, toCsv: toCsv, makeZip: makeZip,
    buildReport: buildReport, buildBatchReport: buildBatchReport, defaultMergeName: defaultMergeName,
    poamRows: poamRows, baseName: baseName, catOf: catOf, normStatus: normStatus, changeOf: changeOf,
    ruleIdBase: ruleIdBase, htmlEsc: htmlEsc, crc32: crc32,
    STATUSES: STATUSES, STATUS_LABEL: STATUS_LABEL, CHANGE_ORDER: CHANGE_ORDER, CHANGE_CLASS: CHANGE_CLASS,
    DELTA_COLS: DELTA_COLS, WORKLIST_COLS: WORKLIST_COLS, POAM_COLS: POAM_COLS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FerretCore;
})(typeof window !== 'undefined' ? window : globalThis);
