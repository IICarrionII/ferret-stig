"""Generate sample STIG checklists (.ckl and .cklb) for tests and demos.

Scenario (one Windows 11 host, 12 rules):
  old.ckl      last month's full checklist, with comments/justifications
  new.ckl      fresh scan: statuses only, blank comments, one rule renumbered,
               one rule removed, one rule added, newer release
  blank_new.ckl  new release where everything is Not_Reviewed (upgrade mode)
  old.cklb     same as old.ckl, in STIG Viewer 3 JSON format
  other_host.ckl  same STIG, different host (host-mismatch warning)
"""
import json, os, sys, uuid
from xml.sax.saxutils import escape

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'fixtures')
os.makedirs(OUT, exist_ok=True)

FIELDS = ['Vuln_Num', 'Severity', 'Group_Title', 'Rule_ID', 'Rule_Ver', 'Rule_Title', 'Vuln_Discuss',
          'IA_Controls', 'Check_Content', 'Fix_Text', 'False_Positives', 'False_Negatives', 'Documentable',
          'Mitigations', 'Potential_Impact', 'Third_Party_Tools', 'Mitigation_Control', 'Responsibility',
          'Security_Override_Guidance', 'Check_Content_Ref', 'Weight', 'Class', 'STIGRef', 'TargetKey', 'STIG_UUID']

def rule(n, sev, title, status, details='', comments='', rev='1001', vnum=None, sover='', sjust=''):
    v = vnum or f'V-2530{n:02d}'
    return dict(Vuln_Num=v, Severity=sev, Group_Title=f'SRG-OS-0000{n:02d}-GPOS-000{n:02d}',
                Rule_ID=f'SV-2530{n:02d}r{rev}_rule', Rule_Ver=f'WN11-XX-0000{n:02d}', Rule_Title=title,
                Vuln_Discuss=f'Discussion for rule {n}. Weak settings let an attacker <do things> & more.',
                Check_Content=f'Verify setting {n} is configured.', Fix_Text=f'Configure setting {n}.',
                Documentable='false', Check_Content_Ref='M', Weight='10.0', Class='Unclass',
                STIGRef='Microsoft Windows 11 STIG :: Version 2, Release: 1', TargetKey='5180',
                CCI=[f'CCI-0003{n:02d}'], STATUS=status, FINDING_DETAILS=details, COMMENTS=comments,
                SEVERITY_OVERRIDE=sover, SEVERITY_JUSTIFICATION=sjust)

TITLES = ['Account lockout threshold must be 3 or less', 'Passwords must be 14 characters',
          'Guest account must be disabled', 'SMBv1 must be disabled', 'Audit logon events',
          'BitLocker must be enabled', 'Autoplay must be disabled', 'Firewall must be on for all profiles',
          'Credential Guard must be running', 'Remote Desktop must require NLA',
          'Windows Update must be configured', 'PowerShell script block logging must be on']
SEV = ['medium', 'medium', 'high', 'medium', 'low', 'high', 'high', 'medium', 'medium', 'medium', 'low', 'medium']

def base_rules():
    return [rule(i + 1, SEV[i], TITLES[i], 'NotAFinding') for i in range(12)]

def write_ckl(path, host, rules, release='Release: 1 Benchmark Date: 24 Jul 2024', version='2'):
    L = ['<?xml version="1.0" encoding="UTF-8"?>', '<!--DISA STIG Viewer :: 2.17-->', '<CHECKLIST>', '\t<ASSET>']
    asset = dict(ROLE='None', ASSET_TYPE='Computing', MARKING='', HOST_NAME=host, HOST_IP='10.0.0.42',
                 HOST_MAC='', HOST_FQDN=f'{host.lower()}.example.com', TARGET_COMMENT='', TECH_AREA='', TARGET_KEY='5180',
                 WEB_OR_DATABASE='false', WEB_DB_SITE='', WEB_DB_INSTANCE='')
    for k, v in asset.items():
        L.append(f'\t\t<{k}>{escape(v)}</{k}>')
    L += ['\t</ASSET>', '\t<STIGS>', '\t\t<iSTIG>', '\t\t\t<STIG_INFO>']
    info = dict(version=version, classification='UNCLASSIFIED', customname='', stigid='MS_Windows_11_STIG',
                description='Sample STIG for testing', filename='U_MS_Windows_11_STIG_V2R1_Manual-xccdf.xml',
                releaseinfo=release, title='Microsoft Windows 11 Security Technical Implementation Guide',
                uuid='5d3c1c24-6f0e-4b6c-9c3e-1c2b2f7d0a11', notice='terms-of-use', source='STIG.DOD.MIL')
    for k, v in info.items():
        L.append('\t\t\t\t<SI_DATA>')
        L.append(f'\t\t\t\t\t<SID_NAME>{k}</SID_NAME>')
        if v:
            L.append(f'\t\t\t\t\t<SID_DATA>{escape(v)}</SID_DATA>')
        L.append('\t\t\t\t</SI_DATA>')
    L.append('\t\t\t</STIG_INFO>')
    for r in rules:
        L.append('\t\t\t<VULN>')
        for f in FIELDS:
            L += ['\t\t\t\t<STIG_DATA>', f'\t\t\t\t\t<VULN_ATTRIBUTE>{f}</VULN_ATTRIBUTE>',
                  f'\t\t\t\t\t<ATTRIBUTE_DATA>{escape(r.get(f, ""))}</ATTRIBUTE_DATA>', '\t\t\t\t</STIG_DATA>']
        for c in r['CCI']:
            L += ['\t\t\t\t<STIG_DATA>', '\t\t\t\t\t<VULN_ATTRIBUTE>CCI_REF</VULN_ATTRIBUTE>',
                  f'\t\t\t\t\t<ATTRIBUTE_DATA>{c}</ATTRIBUTE_DATA>', '\t\t\t\t</STIG_DATA>']
        for f in ['STATUS', 'FINDING_DETAILS', 'COMMENTS', 'SEVERITY_OVERRIDE', 'SEVERITY_JUSTIFICATION']:
            L.append(f'\t\t\t\t<{f}>{escape(r[f])}</{f}>')
        L.append('\t\t\t</VULN>')
    L += ['\t\t</iSTIG>', '\t</STIGS>', '</CHECKLIST>']
    with open(os.path.join(OUT, path), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(L))

ST = {'Open': 'open', 'NotAFinding': 'not_a_finding', 'Not_Applicable': 'not_applicable', 'Not_Reviewed': 'not_reviewed'}

def write_cklb(path, host, rules):
    su = str(uuid.uuid4())
    out = {'title': host, 'id': str(uuid.uuid4()), 'active': False, 'mode': 1, 'has_path': True,
           'target_data': {'target_type': 'Computing', 'host_name': host, 'ip_address': '10.0.0.42', 'mac_address': '',
                           'fqdn': f'{host.lower()}.example.com', 'comments': '', 'role': 'None', 'is_web_database': False,
                           'technology_area': '', 'web_db_site': '', 'web_db_instance': ''},
           'stigs': [{'stig_name': 'Microsoft Windows 11 Security Technical Implementation Guide',
                      'display_name': 'Microsoft Windows 11', 'stig_id': 'MS_Windows_11_STIG',
                      'release_info': 'Release: 1 Benchmark Date: 24 Jul 2024', 'version': '2', 'uuid': su,
                      'reference_identifier': '0000', 'size': len(rules), 'rules': []}],
           'cklb_version': '1.0'}
    for r in rules:
        o = {'uuid': str(uuid.uuid4()), 'stig_uuid': su, 'group_id': r['Vuln_Num'], 'rule_id': r['Rule_ID'],
             'rule_id_src': r['Rule_ID'], 'severity': r['Severity'], 'rule_version': r['Rule_Ver'],
             'group_title': r['Group_Title'], 'rule_title': r['Rule_Title'], 'discussion': r['Vuln_Discuss'],
             'check_content': r['Check_Content'], 'fix_text': r['Fix_Text'], 'ccis': r['CCI'], 'legacy_ids': [],
             'check_content_ref': {'href': 'x.xml', 'name': 'M'}, 'weight': '10.0', 'classification': 'Unclass',
             'status': ST[r['STATUS']], 'overrides': {}, 'comments': r['COMMENTS'], 'finding_details': r['FINDING_DETAILS']}
        if r['SEVERITY_OVERRIDE']:
            o['overrides'] = {'severity': {'severity': r['SEVERITY_OVERRIDE'], 'reason': r['SEVERITY_JUSTIFICATION']}}
        out['stigs'][0]['rules'].append(o)
    with open(os.path.join(OUT, path), 'w', encoding='utf-8') as fh:
        json.dump(out, fh)

# ---- last month ----
old = base_rules()
old[0].update(STATUS='Open', FINDING_DETAILS='Threshold is 10.', COMMENTS='POAM-0042 opened.')
old[1].update(STATUS='Open', COMMENTS='Waiting on GPO change ticket 5513.')
old[3].update(STATUS='Open', FINDING_DETAILS='SMB1 feature present.')
old[4].update(STATUS='Not_Reviewed')
old[5].update(COMMENTS='Verified via manage-bde.', FINDING_DETAILS='Protection On.')
old[6].update(STATUS='Not_Applicable', COMMENTS='No removable media allowed by policy (ISSM memo 2024-03).',
              SEVERITY_OVERRIDE='low', SEVERITY_JUSTIFICATION='Mitigated by device control.')
old[9].update(COMMENTS='Checked 2026-06-02 by JD.')
old[11].update(STATUS='Open', COMMENTS='Vendor app breaks with logging on; risk accepted.')
write_ckl('old.ckl', 'WS-0142', old)
write_cklb('old.cklb', 'WS-0142', old)
write_ckl('other_host.ckl', 'WS-9999', old)

# ---- this month's scan: blank comments, newer release ----
new = base_rules()
new[0].update(STATUS='NotAFinding')                       # Fixed
new[1].update(STATUS='Open')                              # Still Open
new[2].update(STATUS='Open')                              # Regressed
new[3].update(STATUS='NotAFinding', Rule_ID='SV-253004r2002_rule')           # Fixed + revised
new[4].update(STATUS='Open')                              # Newly Open
new[7].update(Vuln_Num='V-253999', Rule_ID='SV-253999r1001_rule')                            # Renumbered (matches on Rule_Ver)
new[11].update(STATUS='Open')
del new[10]                                               # Removed rule (V-253011)
new.append(rule(13, 'medium', 'Local admin accounts must be managed by LAPS', 'Open'))  # New rule
write_ckl('new.ckl', 'WS-0142', new, release='Release: 2 Benchmark Date: 23 Oct 2024')

# ---- blank new release (upgrade mode) ----
blank = base_rules()
for r in blank:
    r['STATUS'] = 'Not_Reviewed'
blank[1]['Rule_ID'] = 'SV-253002r3003_rule'
write_ckl('blank_new.ckl', 'WS-0142', blank, release='Release: 2 Benchmark Date: 23 Oct 2024')
print('fixtures ->', OUT)
