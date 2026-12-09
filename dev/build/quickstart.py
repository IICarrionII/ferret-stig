"""Build docs/Ferret-Quick-Start.html (and the PDF via Chrome) from screenshots.

python3 dev/build/quickstart.py <screenshot dir>   (screens come from: CLEAN_SHOTS=1 node dev/test/e2e.js <dir>)
"""
import base64, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else '/tmp/clean'
BRAND = next(p for p in (os.path.join(ROOT, 'brand'), os.path.join(ROOT, '..', 'brand')) if os.path.isdir(p))
DOCS = next(p for p in (os.path.join(ROOT, 'docs'), os.path.join(ROOT, '..', 'docs')) if os.path.isdir(p))

def svg(name):
    s = open(os.path.join(BRAND, name), encoding='utf-8').read()
    return re.sub(r'<title>.*?</title>\s*', '', s, flags=re.S)

def img(name, cap, h=''):
    b = base64.b64encode(open(os.path.join(SHOTS, name), 'rb').read()).decode()
    st = f' style="max-height:{h}"' if h else ''
    return f'<figure><img{st} src="data:image/png;base64,{b}"><figcaption>{cap}</figcaption></figure>'

html = f'''<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ferret Quick Start</title><style>
@page {{ size: Letter; margin: 0.6in 0.65in; }}
body {{ font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; color: #1C2230; font-size: 10.5pt; line-height: 1.5; margin: 0; }}
.cover {{ height: 9.6in; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; }}
.cover .logo svg {{ width: 5.4in; height: auto; }}
.cover .m svg {{ width: 2.6in; height: 2.6in; margin-top: .3in; }}
.cover h2 {{ font-size: 20pt; color: #1B2A41; margin: .3in 0 0; border: 0; }}
.cover p {{ color: #5C6573; font-size: 11pt; max-width: 5in; }}
h1 {{ color: #1B2A41; font-size: 18pt; margin: 0 0 6pt; }}
h2 {{ color: #1B2A41; font-size: 13.5pt; margin: 16pt 0 6pt; border-bottom: 2px solid #E8A33D; padding-bottom: 3pt; }}
h3 {{ font-size: 11pt; margin: 12pt 0 4pt; }}
.page {{ page-break-after: always; }}
.page:last-child {{ page-break-after: auto; }}
figure {{ margin: 8pt 0 10pt; page-break-inside: avoid; }}
figure img {{ max-width: 100%; max-height: 3.5in; display: block; margin: 0 auto; border: 1px solid #E1E4EA; border-radius: 6px; }}
figcaption {{ color: #5C6573; font-size: 9pt; margin-top: 3pt; }}
.steps {{ counter-reset: s; padding: 0; list-style: none; }}
.steps li {{ counter-increment: s; position: relative; padding-left: 30pt; margin: 7pt 0; }}
.steps li::before {{ content: counter(s); position: absolute; left: 0; top: 0; width: 20pt; height: 20pt; border-radius: 50%; background: #1B2A41; color: #fff; text-align: center; line-height: 20pt; font-weight: 700; font-size: 10pt; }}
.tip {{ display: flex; gap: 10pt; align-items: center; background: #FFF6E6; border: 1px solid #F1D9AE; border-radius: 8pt; padding: 8pt 11pt; margin: 9pt 0; page-break-inside: avoid; }}
.tip svg {{ width: 34pt; height: 34pt; flex: none; }}
table {{ border-collapse: collapse; width: 100%; font-size: 9.5pt; margin: 6pt 0; }}
th, td {{ border: 1px solid #E1E4EA; padding: 4pt 6pt; text-align: left; vertical-align: top; }}
th {{ background: #F4F5F7; }}
kbd {{ border: 1px solid #C9CED6; border-bottom-width: 2px; border-radius: 3px; padding: 0 4px; font-family: inherit; font-size: 9pt; }}
code {{ background: #ECEEF1; padding: 0 3px; border-radius: 3px; font-size: 9.5pt; }}
.two {{ display: flex; gap: 14pt; }} .two > div {{ flex: 1; }}
</style></head><body>

<div class="cover">
  <div class="logo">{svg('ferret-logo.svg')}</div>
  <div class="m">{svg('ferret-mascot.svg')}</div>
  <h2>Quick Start Guide</h2>
  <p>Re-check only what was failing. Merge, review and convert DISA STIG checklists offline, on Windows, macOS or Linux.</p>
</div>

<div class="page">
<h1>Meet Ferret</h1>
<p>Ferret (formerly STIG Merge) takes the grind out of the monthly STIG assessment. Instead of walking every rule of every checklist each month, you pull out only the rules that were Open or Not Reviewed, work those, and let Ferret fold your answers back into the full checklist, with a report of exactly what changed.</p>
<div class="tip">{svg('ferret-mascot.svg')}<div><b>Fritz says:</b> I'm one file, <code>Ferret.html</code>. I run in your web browser with no install, no admin rights and no internet. Your checklists never leave the computer, and I never change your original files.</div></div>

<h2>Open Ferret</h2>
<table>
<tr><th>Windows</th><td>Double-click <code>Ferret.html</code>. It opens in Edge (or your default browser).</td></tr>
<tr><th>macOS</th><td>Double-click <code>Ferret.html</code> (Safari), or drag it onto Chrome / Firefox.</td></tr>
<tr><th>Linux</th><td>Open <code>Ferret.html</code> with Firefox or Chrome.</td></tr>
</table>
<p>Copy the file anywhere: a network share, a USB stick, an airgapped workstation. The first time, Fritz gives you a one-minute tour. Click <b>Try it with sample files</b> to practice on a demo host before using real checklists.</p>
<h2>File types</h2>
<p>Ferret reads and writes both STIG Viewer formats, in any mix: <b>.ckl</b> (STIG Viewer 2, XML) and <b>.cklb</b> (STIG Viewer 3, JSON). Drag files onto any box, or click the box to browse.</p>
{img('1-home.png', 'The home page. The left sidebar takes you to every job.', '2.7in')}
</div>

<div class="page">
<h1>The monthly cycle</h1>
<p>Three steps. Each one hands off to the next, so you rarely have to load a file twice.</p>
<h2>Step 1 · Pull the opens</h2>
<ol class="steps">
<li>Click <b>1 Pull the opens</b> in the sidebar.</li>
<li>Drop <b>last month's completed checklist</b> on the box.</li>
<li>Leave <i>Open</i> and <i>Not Reviewed</i> selected (narrow by CAT if you like) and click <b>Build worklist</b>.</li>
<li>Click <b>Work them here</b> to go to step 2. Prefer STIG Viewer? Click <b>Download</b> instead and work the file there.</li>
</ol>
{img('2-opens.png', 'Step 1: 5 rules to work instead of 12. On a real Windows 11 checklist that is often 20 instead of 300.')}
</div>

<div class="page">
<h2>Step 2 · Work the findings</h2>
<p>A built-in checklist editor. Pick a rule on the left; set its status and write your notes on the right. The Check and Fix text are right there.</p>
{img('3-work.png', 'Step 2: the editor. The amber dot marks rules you changed this session.')}
<table>
<tr><th>Key</th><th>Does</th><th>Key</th><th>Does</th></tr>
<tr><td><kbd>J</kbd> / <kbd>&darr;</kbd></td><td>Next rule</td><td><kbd>1</kbd></td><td>Open</td></tr>
<tr><td><kbd>K</kbd> / <kbd>&uarr;</kbd></td><td>Previous rule</td><td><kbd>2</kbd></td><td>Not a Finding</td></tr>
<tr><td><kbd>/</kbd></td><td>Search</td><td><kbd>3</kbd></td><td>Not Applicable</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Save</td><td><kbd>4</kbd></td><td>Not Reviewed</td></tr>
</table>
<p>Also here: filter by status or CAT, <b>Set all shown to…</b> for bulk changes (click twice to confirm), <b>Worklist CSV</b> and <b>POA&amp;M CSV</b> exports. When you're done, click <b>Merge back &rarr;</b>.</p>
</div>

<div class="page">
<h2>Step 3 · Merge back</h2>
<ol class="steps">
<li>Coming from step 2, both boxes are already filled: the full checklist on the <b>left</b>, your worked file on the <b>right</b>. (From STIG Viewer, drop them in yourself.)</li>
<li>Click <b>Merge back</b>.</li>
<li>Click <b>Download merged checklist</b>. This is the complete, submittable checklist: rules you didn't touch keep last month's status, details and comments.</li>
<li>Click <b>Download report</b> for the delta report to attach to your monthly write-up.</li>
</ol>
{img('4-recheck.png', 'Step 3: the result and the delta report. The report works offline and prints cleanly.')}
<div class="tip">{svg('ferret-mascot.svg')}<div><b>Fritz says:</b> the small "opens" file is a working file, not a deliverable. Always submit the merged checklist from step 3.</div></div>
</div>

<div class="page">
<h1>Other jobs</h1>
<h2>Full scan or new STIG release</h2>
<p>Ran a fresh SCAP or Evaluate-STIG scan? Drop last month's checklist on the left (OLD) and the scan on the right (NEW), then click <b>Merge</b>. The scan's statuses win; your finding details, comments, severity overrides and justifications carry forward so you don't retype a year of POA&amp;M notes.</p>
<p><b>New STIG release?</b> If the new checklist is blank (all Not Reviewed), Ferret turns on <i>new STIG release</i> mode: your old answers carry into the new release, and any rule whose text DISA revised is flagged <i>re-verify</i>. Renumbered rules are matched by STIG ID.</p>
{img('5-merge.png', 'Full scan merge: the report calls out the release change, Fixed, Regressed, Newly Open, New and Removed rules.')}
<div class="two"><div>
<h2 style="margin-top:6pt">Batch merge</h2>
<p>Many hosts? Drop all of last month's checklists on the left and all of this month's on the right. Ferret pairs them by host name and STIG, merges each pair and gives you one zip with every merged checklist, a report per host, a combined report, and combined delta and POA&amp;M CSVs.</p>
</div><div>
<h2 style="margin-top:6pt">Convert CKL &harr; CKLB</h2>
<p>Moving to STIG Viewer 3, or need a .ckl for an older tool? Drop one or many files and click <b>Convert</b>. Statuses, comments, finding details, overrides and all rule text are kept.</p>
</div></div>
</div>

<div class="page">
<h1>Good to know</h1>
<h2>Safety checks</h2>
<ul>
<li><b>Different hosts:</b> Ferret warns when the two checklists have different host names.</li>
<li><b>Swapped files:</b> in step 3, Ferret stops you if the "worked" file is bigger than the full checklist.</li>
<li><b>Release changes:</b> the report shows old and new release, renumbered rules and revised rule text.</li>
<li><b>Your originals:</b> never modified. Every result is a new download.</li>
</ul>
<h2>Change categories in the report</h2>
<table>
<tr><th>Fixed</th><td>Open &rarr; Not a Finding / Not Applicable</td></tr>
<tr><th>Regressed</th><td>Was closed, now Open</td></tr>
<tr><th>Newly Open</th><td>Not Reviewed (or new) &rarr; Open</td></tr>
<tr><th>Still Open</th><td>Open both times</td></tr>
<tr><th>New / Removed Rule</th><td>Added or dropped by the newer STIG release</td></tr>
<tr><th>Not Re-checked</th><td>Step 3 only: carried forward untouched</td></tr>
</table>
<h2>Troubleshooting</h2>
<table>
<tr><th>Where did my file go?</th><td>Your browser's Downloads folder. To choose a folder each time, turn on "Ask where to save each file" in the browser's download settings.</td></tr>
<tr><th>"Not a STIG checklist"</th><td>The file isn't a .ckl or .cklb (for example an XCCDF results file). Import it into STIG Viewer first and save a checklist.</td></tr>
<tr><th>Tips disappeared</th><td>Help &gt; "replay the tour" turns them back on.</td></tr>
<tr><th>Scripting / automation</th><td>Use the PowerShell scripts in the <code>cli</code> folder (Windows PowerShell 5.1 or PowerShell 7 on any OS). See <code>README.md</code>.</td></tr>
</table>
<div class="tip">{svg('ferret-mascot.svg')}<div><b>Fritz says:</b> stuck? Open <b>Help</b> in the sidebar, or load the sample files and practice. Nothing you do with the samples can affect real checklists.</div></div>
</div>
</body></html>'''

out = os.path.join(DOCS, 'Ferret-Quick-Start.html')
open(out, 'w', encoding='utf-8').write(html)
pdf = os.path.join(DOCS, 'Ferret-Quick-Start.pdf')
chrome = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
subprocess.run([chrome, '--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer',
                '--print-to-pdf=' + pdf, 'file://' + out], check=True, capture_output=True)
print(out); print(pdf)
