# Contributing to Ferret

Bug reports, ideas and pull requests are all welcome.

## Reporting bugs

Open an issue with the **Bug report** template. **Never attach real checklists**: they can contain sensitive system details. Reproduce the problem with the files in `samples/`, or describe the shape of the data (e.g. "a .cklb with two STIGs where one rule has a severity override").

## Ground rules

Ferret runs on locked-down, airgapped machines, so every change has to keep it that way:

1. **No network access.** No CDNs, web fonts, analytics or update checks. The Content Security Policy in `dev/src/app.html` must stay as strict as it is.
2. **No dependencies.** The app is plain JavaScript; the CLI is plain PowerShell that works on Windows PowerShell 5.1 *and* PowerShell 7. No npm packages, no PowerShell modules at runtime.
3. **One file.** Users get a single `Ferret.html`.
4. **Never modify inputs.** Every result is a new file.
5. **Keep STIG Viewer happy.** Output `.ckl` / `.cklb` must open in STIG Viewer 2 / 3.

## Working on the code

```
dev/src/core.js      merge engine (CKL + CKLB), reports, CSV, zip
dev/src/app.*        user interface
brand/               artwork (inlined by the build)
cli/                 PowerShell scripts + self-test
```

```bash
python3 dev/test/make_fixtures.py                 # sample checklists for the tests
python3 dev/build/build.py && cp dev/dist/Ferret.html Ferret.html
npm install --no-save @xmldom/xmldom puppeteer-core
node --test dev/test/core.test.js                 # engine tests
node dev/test/e2e.js                              # browser tests (needs Chrome)
pwsh ./cli/tests/Test-Ferret.ps1                  # CLI self-test
```

Commit the rebuilt `Ferret.html` with your change; CI fails if it doesn't match the source.

## Pull requests

- Keep them focused: one fix or feature per PR.
- Add or update a test for any change to merge behavior.
- Update `README.md`, the in-app Help page and `CHANGELOG.md` when behavior changes.
- CI must be green (PowerShell 5.1 and 7, engine and browser tests).

By contributing you agree that your contribution is licensed under the MIT License.
