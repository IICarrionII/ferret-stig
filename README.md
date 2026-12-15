<p align="center"><img src="brand/png/ferret-logo.png" width="520" alt="Ferret"></p>

<p align="center">Free, offline STIG checklist merging and review for Windows, macOS and Linux.</p>

<p align="center">
<a href="https://github.com/IICarrionII/ferret-stig/releases/latest"><b>Download</b></a> ·
<a href="docs/Ferret-Quick-Start.pdf">Quick Start Guide (PDF)</a> ·
<a href="CHANGELOG.md">What's new</a> ·
<a href="SECURITY.md">Security</a>
</p>

<p align="center"><img src="docs/images/home.png" width="860" alt="Ferret home page"></p>

# Ferret

I work with DISA STIG checklists, and every month went the same way: open last month's checklist, walk through a few hundred rules that mostly hadn't changed, retype the same justifications into a new scan, and try to remember what was actually different. Ferret is the tool I wrote to stop doing that.

The idea is to only re-check what was failing. Ferret pulls the Open and Not Reviewed rules out of last month's checklist, you work those, and it merges your answers back into the full checklist with a report of what changed. It also merges fresh SCAP / Evaluate-STIG scans, carries answers into a new STIG release, batch-merges a stack of hosts, and converts between `.ckl` (STIG Viewer 2) and `.cklb` (STIG Viewer 3).

A lot of STIG work happens on airgapped networks, so Ferret is a single HTML file. There's nothing to install, it doesn't need admin rights or internet, and it runs in any browser on Windows, macOS or Linux. The page blocks all network access, so checklists never leave the machine. There are PowerShell scripts too if you want to automate it.

### Getting started

1. Grab the zip from the [latest release](https://github.com/IICarrionII/ferret-stig/releases/latest) and unzip it anywhere.
2. Open `Ferret.html`. The first time, it walks you through a short tour.
3. Click **Try it with sample files** to play with a demo host before using real checklists.

The [Quick Start Guide (PDF)](docs/Ferret-Quick-Start.pdf) has screenshots of every step.

<table><tr>
<td width="50%"><img src="docs/images/editor.png" alt="Checklist editor"><br><sub>Working findings in the built-in editor</sub></td>
<td width="50%"><img src="docs/images/merge-back-report.png" alt="Delta report"><br><sub>The merge result and delta report</sub></td>
</tr></table>

### The monthly workflow

1. **Pull the opens.** Drop last month's completed checklist in and click Build worklist. You get a small checklist with just the Open / Not Reviewed rules (you can filter by CAT too).
2. **Work the findings.** Use the built-in editor, or download the file and work it in STIG Viewer. In the editor, `J`/`K` move between rules, `1`-`4` set the status, `/` searches and `Ctrl+S` saves.
3. **Merge back.** Ferret folds your answers into the full checklist. Rules you didn't touch keep last month's status and comments. Download the merged checklist and the report.

The other pages cover full scan / new release merges, batch merging, and CKL/CKLB conversion. Everything is also explained on the Help page inside the app.

## Merge rules

**New status wins, old annotations carry forward.**

| Field | Full scan merge | Monthly merge back |
|---|---|---|
| Status | New (or old, in new-release mode, when new is Not Reviewed) | Re-checked file, for the rules in it |
| Finding details, comments | New if not blank, else old | Re-checked if not blank, else kept |
| Severity override + justification | New if not blank, else old | Re-checked if not blank, else kept |

Rules are matched by Vuln ID (`V-253254`), then STIG ID (`WN11-AC-000005`, survives renumbering), then Rule ID without its revision (`SV-253254r991589_rule` → `SV-253254`). Fallback matches are noted in the report.

| Change | Meaning |
|---|---|
| Fixed | Open → Not a Finding / Not Applicable |
| Regressed | Was closed, now Open |
| Newly Open | Not Reviewed (or new) → Open |
| Still Open | Open both times |
| New Rule / Removed Rule | Added / dropped by the newer release (removed rules are reported, not carried) |
| Not Re-checked | Merge back only: carried forward untouched |

## Command line (scripting)

The `cli` folder keeps the PowerShell tools for scripted runs. They handle `.ckl` files (use `Ferret.html` for `.cklb`).

```powershell
# Windows PowerShell 5.1
.\cli\Ferret-Opens.ps1 -Path .\WIN11_2026-06.ckl                       # -> WIN11_2026-06_opens.ckl
.\cli\Ferret-Merge.ps1 -Old .\WIN11_2026-06.ckl -New .\WIN11_2026-06_opens.ckl -Partial
.\cli\Ferret-Merge.ps1 -Old .\WIN11_2026-06.ckl -New .\scan_2026-07.ckl
.\cli\Ferret-Merge.ps1 -Old .\WIN11_V2R1.ckl -New .\WIN11_V2R2_blank.ckl -NewRelease
```

On macOS or Linux, install PowerShell 7 and run the same scripts with `pwsh ./cli/Ferret-Merge.ps1 ...`. `cli\Ferret-Console.bat` is a text menu for Windows.

`Ferret-Merge.ps1` options: `-Old`, `-New`, `-Out`, `-Report`, `-Csv`, `-Partial`, `-NewRelease`, `-ChangesOnly`, `-NoReport`.
`Ferret-Opens.ps1` options: `-Path`, `-Out`, `-Status Open,Not_Reviewed`, `-Cat I,II`, `-Csv`.

If Windows blocks the scripts, launch through the `.bat` (it passes `-ExecutionPolicy Bypass` for that one process only), or run `Get-ChildItem .\cli\*.ps1 | Unblock-File`.

## Sample files

`samples/` has a made-up Windows 11 host: `old.ckl` (last month), `new.ckl` (this month's scan, newer release, with a renumbered, a removed and a new rule), `blank_new.ckl` (a blank new release), `old.cklb` and `other_host.ckl` (to see the host warning).

## Testing

On Windows, double-click `cli\tests\Run-Tests.bat` to run the PowerShell self-test (48 checks) on Windows PowerShell 5.1, and on PowerShell 7 if it's installed. On macOS/Linux run `pwsh ./cli/tests/Test-Ferret.ps1`. `cli\tests\Start-FerretSandbox.bat` runs the same tests inside Windows Sandbox with networking turned off.

`node --test dev/test/stress.test.js` runs the large and multi-STIG engine tests (no extra packages needed).

GitHub Actions runs the self-test on Windows PowerShell 5.1 and PowerShell 7 (Windows, macOS, Linux), plus the browser tests, on every push. [docs/WINDOWS-TESTING.md](docs/WINDOWS-TESTING.md) covers setting up a Windows VM on a Mac.

## Notes and cautions

- The `_opens` file is a working file, not a deliverable. Always merge it back and submit the full checklist.
- Ferret never modifies your input files. Every result is a new download.
- Saved `.ckl` files keep STIG Viewer's layout (UTF-8, `<TAG></TAG>` for empty fields), so diffs stay small.
- Files save to your browser's Downloads folder. To pick the folder each time, turn on "Ask where to save each file" in the browser's settings.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Please don't attach real checklists to issues; reproduce with the sample files instead.

## Building from source

`dev/` holds the source. `Ferret.html` is built from it:

```
dev/src/core.js     merge engine (CKL + CKLB), reports, CSV, zip
dev/src/app.*       the user interface
brand/              artwork, also inlined by the build
python3 dev/build/build.py          -> dev/dist/Ferret.html (copy it up to replace Ferret.html)
python3 dev/test/make_fixtures.py   sample checklists the tests use
python3 dev/build/quickstart.py <shots>   rebuild docs/Ferret-Quick-Start.pdf (shots from CLEAN_SHOTS=1 node dev/test/e2e.js <shots>)
node --test dev/test/core.test.js   engine tests (needs @xmldom/xmldom)
node dev/test/e2e.js                browser tests (needs puppeteer-core + Chrome)
```

## License and disclaimer

MIT License, see [LICENSE](LICENSE). Copyright (c) 2026 Yan Carrion.

Ferret is a personal project. It isn't affiliated with or endorsed by DISA, the DoD or any government agency, and "STIG Viewer" is a DISA product. Review merged checklists before you submit them; you're still responsible for your assessments.
