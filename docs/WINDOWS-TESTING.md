# Testing Ferret on Windows

Ferret's target is a locked-down, airgapped Windows 11 workstation with Windows PowerShell 5.1. There are three ways to test on Windows, from least to most effort.

| Option | Good for | You need |
|---|---|---|
| **A. GitHub Actions** | Automatic test of every change on real Windows (PowerShell 5.1 and 7), plus macOS and Linux | The `ferret-stig` GitHub repo. Nothing to install |
| **B. Windows Sandbox** | A clean, throwaway Windows with the network off, like an airgapped box | A Windows 10/11 **Pro or Enterprise** PC |
| **C. Windows VM on your Mac** | Clicking through the app and scripts yourself on a Mac | A Mac with ~64 GB free disk, about 45 minutes once |

Whichever you use, the test runner is the same:

- **Double-click `cli\tests\Run-Tests.bat`.** It runs `Test-Ferret.ps1` on Windows PowerShell 5.1, and on PowerShell 7 too if it is installed. About 40 checks; each line says PASS or FAIL.
- Results are saved to `cli\tests\Test-Ferret-results-ps51.txt` (and `-ps7.txt`). Send that file if anything fails.
- From a prompt: `powershell -NoProfile -ExecutionPolicy Bypass -File .\cli\tests\Test-Ferret.ps1`, or `pwsh ./cli/tests/Test-Ferret.ps1` on macOS/Linux.

Then, for the app, open `Ferret.html`, click **Try it with sample files**, and walk through steps 1 to 3.

---

## A. GitHub Actions (automatic)

`.github/workflows/ferret-tests.yml` runs on every push:

- `Test-Ferret.ps1` on **Windows PowerShell 5.1**, **PowerShell 7 on Windows**, **PowerShell 7 on macOS** and **PowerShell 7 on Linux**
- the `Ferret.html` engine tests, a check that `Ferret.html` matches its source, and the headless browser tests

Open the repo's **Actions** tab to see results. Each run keeps the `results.txt` logs as downloadable artifacts. Run it by hand with **Run workflow**.

## B. Windows Sandbox (Windows Pro/Enterprise)

Windows Sandbox is a built-in, disposable copy of Windows. Ferret's launcher starts it with **networking disabled** and your Ferret folder mapped **read-only**, so it behaves like an airgapped workstation and can't change your files.

1. Turn it on once: **Start > "Turn Windows features on or off" > tick Windows Sandbox > OK**, then restart. (Needs virtualization enabled in the BIOS; most PCs have it on.)
2. Double-click **`cli\tests\Start-FerretSandbox.bat`**.
3. The sandbox opens, copies Ferret to `C:\Ferret`, runs the self-test in a console window and opens `Ferret.html` in Edge.
4. Close the sandbox window when done. Everything inside is thrown away.

Tip: the sandbox has no network, which is a good way to prove Ferret makes no network calls.

## C. Windows 11 VM on a Mac (UTM, free)

Apple Silicon Macs (M1 to M4) run **Windows 11 on Arm**, which includes Windows PowerShell 5.1 just like Intel Windows. Intel Macs run normal Windows 11.

1. **Get UTM** (free) from <https://mac.getutm.app> and install it.
2. **Get Windows 11.** Apple Silicon: download the *Windows 11 Arm64* ISO from Microsoft (<https://www.microsoft.com/software-download/windows11arm64>). Intel Mac: the regular Windows 11 ISO (<https://www.microsoft.com/software-download/windows11>).
3. In UTM: **Create a New Virtual Machine > Virtualize > Windows**. Tick *Install drivers and SPICE tools*, choose the ISO, give it **8 GB RAM, 4 cores, 64 GB disk**, and finish.
4. Start the VM and install Windows. With no product key, choose *I don't have a product key*; an unactivated Windows is fine for testing.
   If setup insists on a Microsoft account, press **Shift+F10**, type `start ms-cxh:localonly` and press Enter to make a local account.
5. Inside Windows, run the **SPICE guest tools** installer UTM mounted (from the CD drive) and restart. This enables copy/paste and folder sharing.
6. **Share the Ferret folder:** VM settings > **Sharing** > choose your `STIG Merge/Ferret` folder. In Windows it appears under *This PC* as a network drive. Copy the `Ferret` folder to the Windows Desktop (scripts run more reliably from a local disk).
7. Run `cli\tests\Run-Tests.bat` and open `Ferret.html` in Edge.

**To simulate airgapped:** VM settings > **Network** > set *Network Mode* to *Host Only* (or remove the network device) after Windows is installed.

**Snapshot it.** UTM has no built-in snapshots in the GUI; instead, right-click the VM > **Clone** once Windows is set up, and test on the clone. Delete and re-clone for a clean slate.

Alternatives: Parallels Desktop (paid, smoother, has snapshots) or VMware Fusion (free for personal use) work the same way.

---

## What the self-test covers

| Area | Checks |
|---|---|
| Scripts | Parse with no syntax errors on the running PowerShell version |
| Pull the opens | Keeps 4 Open + 1 Not Reviewed, keeps comments, CAT / status filters, CSV, STIG Viewer-style XML header, source untouched |
| Merge back (`-Partial`) | All 12 rules kept, re-checked status and comments applied, blank fields keep old values, delta CSV counts |
| Full scan merge | New status wins, comments and severity overrides carried, removed and new rules, Fixed / Regressed / Newly Open, renumbered rule matched by STIG ID, revised rule flagged, HTML report |
| New release (`-NewRelease`) | Old statuses carried into a blank checklist, Not Reviewed stays, revised rules marked re-verify |
| Safety | Host name mismatch warning, friendly error for `.cklb` input, missing-file error |
