# Security policy

Ferret is built to be safe to run on sensitive, airgapped systems.

## How Ferret handles your data

- **No network access.** `Ferret.html` sets a Content Security Policy that blocks every network connection (`connect-src 'none'`, no external scripts, styles, fonts or images). It has no analytics, no telemetry and no update checks.
- **Nothing leaves the computer.** Checklists are read with the browser's file APIs and processed in memory. Results are saved as normal browser downloads.
- **No storage of checklist content.** Ferret only stores two preferences in the browser's local storage: the theme and whether you have seen the tour.
- **Inputs are never modified.** Every result is a new file.
- **No dependencies.** The app and the PowerShell scripts use only what ships with the browser and with Windows PowerShell 5.1 / PowerShell 7. There is no package supply chain to trust.
- **Inspectable.** `Ferret.html` is plain, readable HTML and JavaScript. It is built from `dev/src` by `dev/build/build.py`, and CI checks that the committed file matches its source.

## Verifying a download

Each release lists the SHA-256 of its zip. Check it before copying Ferret to a secure system:

```powershell
Get-FileHash .\Ferret-v2.1.0.zip -Algorithm SHA256        # Windows
shasum -a 256 Ferret-v2.1.0.zip                             # macOS / Linux
```

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private reporting instead: the repository's **Security** tab > **Report a vulnerability**. Include the Ferret version, browser or PowerShell version, and steps to reproduce. Do not attach real checklists; the files in `samples/` are enough to reproduce almost anything.

You'll get a reply within a week. Fixes are released as a new version with a note in `CHANGELOG.md`.

## Supported versions

Only the latest release gets fixes.
