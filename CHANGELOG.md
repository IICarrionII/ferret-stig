# Changelog

## Unreleased

- Correct per-STIG counts in filtered CKLB worklists and reduce repeated searches on large checklists.
- Identify the STIG alongside rules in multi-STIG worklists and reports. The PowerShell worklist CSV adds a Stig column for multi-STIG inputs.
- Handle consecutive hyphens in CKLB filenames during XML conversion.
- Wait for file reads before generating outputs and ignore late reads after replacement or removal.
- Clear outdated results, download buttons and validation messages when files or options change.
- Recheck automatic release mode when either checklist changes and respect manual choices.
- Refresh the editor’s CAT badge immediately when a severity override changes.

## 2.1.0 (2026-12-09)

First public release, and the first under the name **Ferret** (formerly STIG Merge).

### New
- `Ferret.html`: a single offline file that runs in any modern browser on Windows, macOS and Linux, replacing the Windows-only WinForms GUI.
- STIG Viewer 3 `.cklb` support: read, merge, write and convert, mixed freely with `.ckl`.
- Built-in checklist editor with keyboard shortcuts, filters and bulk status changes.
- New STIG release mode: carry answers into a blank checklist; revised rules are flagged to re-verify.
- Host name mismatch warning.
- Batch merge of many hosts into one zip with per-host and combined reports.
- CKL / CKLB converter.
- POA&M CSV export.
- First-run tour, Fritz tips on every page and built-in sample files.
- Dark mode.
- Quick Start Guide (PDF) and Windows testing guide.
- PowerShell CLI renamed (`Ferret-Merge.ps1`, `Ferret-Opens.ps1`), adds `-NewRelease` and host checks, and runs on PowerShell 7 on any OS.
- Self-test (`cli/tests/Test-Ferret.ps1`, 45 checks) and Windows Sandbox launcher.
- CI on Windows PowerShell 5.1 and PowerShell 7 (Windows, macOS, Linux).

## 1.x (STIG Merge)

Windows PowerShell scripts and WinForms GUI: export Open / Not Reviewed items, partial merge back, full scan merge, HTML delta report.
