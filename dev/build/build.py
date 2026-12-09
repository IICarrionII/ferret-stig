"""Build dist/Ferret.html: one self-contained file with CSS, JS and artwork inlined."""
import base64, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = '2.1.0'

def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as fh:
        return fh.read()

BRAND = next(p for p in (os.path.join(ROOT, 'brand'), os.path.join(ROOT, '..', 'brand')) if os.path.isdir(p))

def svg_inline(name):
    with open(os.path.join(BRAND, name), encoding='utf-8') as fh:
        s = fh.read()
    s = re.sub(r'<title>.*?</title>\s*', '', s, flags=re.S)
    return s.strip()

def script_safe(js):
    # never let inlined code close its own <script> tag
    return js.replace('</script', '<\\/script')

def samples():
    for d in (os.path.join(ROOT, '..', 'samples'), os.path.join(ROOT, 'test', 'fixtures')):
        if os.path.isfile(os.path.join(d, 'old.ckl')):
            out = {}
            for n in ('old.ckl', 'new.ckl', 'blank_new.ckl'):
                with open(os.path.join(d, n), encoding='utf-8') as fh:
                    out[n] = fh.read()
            return out
    raise SystemExit('sample checklists not found (run dev/test/make_fixtures.py)')

icon = svg_inline('ferret-icon.svg')
html = read('src', 'app.html')
subs = {
    '{{CSS}}': read('src', 'app.css'),
    '{{CORE}}': script_safe(read('src', 'core.js')),
    '{{APP}}': script_safe(read('src', 'app.js')),
    '{{MASCOT}}': svg_inline('ferret-mascot.svg'),
    '{{ICON}}': icon,
    '{{FAVICON}}': 'data:image/svg+xml;base64,' + base64.b64encode(icon.encode()).decode(),
    '{{LOGO_JSON}}': script_safe(json.dumps(icon)),
    '{{VERSION}}': VERSION,
    '{{SAMPLES_JSON}}': script_safe(json.dumps(samples())),
}
for k, v in subs.items():
    html = html.replace(k, v)
assert '{{' not in html, re.findall(r'{{\w+}}', html)
os.makedirs(os.path.join(ROOT, 'dist'), exist_ok=True)
out = os.path.join(ROOT, 'dist', 'Ferret.html')
with open(out, 'w', encoding='utf-8', newline='\n') as fh:
    fh.write(html)
print(out, len(html), 'bytes')
