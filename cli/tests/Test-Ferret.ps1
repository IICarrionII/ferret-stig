<#
.SYNOPSIS
    Self-test for the Ferret PowerShell scripts. No modules (no Pester), no internet.

.DESCRIPTION
    Runs Ferret-Opens.ps1 and Ferret-Merge.ps1 against the sample checklists in
    ..\..\samples and checks the results. Works on Windows PowerShell 5.1 and on
    PowerShell 7+ (Windows, macOS, Linux).

        powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\cli\tests\Test-Ferret.ps1
        pwsh -NoProfile -File ./cli/tests/Test-Ferret.ps1

    Exit code 0 = all passed. A text log is written next to this script
    (Test-Ferret-results.txt) so you can send it to whoever maintains Ferret.
#>
[CmdletBinding()]
param(
    [string]$Samples,
    [string]$ResultFile,
    [switch]$KeepOutput
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cli = Split-Path -Parent $here
if (-not $Samples) { $Samples = Join-Path (Split-Path -Parent $cli) 'samples' }
if (-not $ResultFile) { $ResultFile = Join-Path $here 'Test-Ferret-results.txt' }
$MergeScript = Join-Path $cli 'Ferret-Merge.ps1'
$OpensScript = Join-Path $cli 'Ferret-Opens.ps1'

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('ferret-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $tmp)

$log = New-Object System.Collections.ArrayList
$script:pass = 0
$script:fail = 0

function Log([string]$line, [string]$color = 'Gray') {
    [void]$log.Add($line)
    Write-Host $line -ForegroundColor $color
}
function Check([bool]$cond, [string]$name) {
    if ($cond) { $script:pass++; Log ("  PASS  $name") 'Green' }
    else { $script:fail++; Log ("  FAIL  $name") 'Red' }
}
function Section([string]$name) { Log ''; Log "== $name" 'Cyan' }

function S([string]$name) { Join-Path $Samples $name }
function T([string]$name) { Join-Path $tmp $name }

function Load-Xml([string]$path) {
    $d = New-Object System.Xml.XmlDocument
    $d.PreserveWhitespace = $true
    $d.Load($path)
    $d
}
function Get-Vuln($doc, [string]$v) {
    $doc.SelectSingleNode("//VULN[STIG_DATA[VULN_ATTRIBUTE='Vuln_Num' and ATTRIBUTE_DATA='$v']]")
}
function Vuln-Field($doc, [string]$v, [string]$field) {
    $n = Get-Vuln $doc $v
    if ($null -eq $n) { return $null }
    $f = $n.SelectSingleNode($field)
    if ($null -eq $f) { return '' }
    $f.InnerText
}
function Count-Vulns($doc) { $doc.SelectNodes('//VULN').Count }

# Run a Ferret script in-process, hiding its console output; returns warnings.
function Invoke-Ferret([string]$script, [hashtable]$params) {
    $wv = $null
    & $script @params -WarningVariable wv -WarningAction SilentlyContinue 6>$null | Out-Null
    , @($wv | ForEach-Object { "$_" })
}

Log ('Ferret self-test  ' + (Get-Date -Format 'yyyy-MM-dd HH:mm'))
Log ('PowerShell ' + $PSVersionTable.PSVersion + ' (' + $PSVersionTable.PSEdition + ')  on ' + [System.Environment]::OSVersion.VersionString)
Log ('Samples: ' + $Samples)

try {
    # ------------------------------------------------------------------
    Section 'Scripts parse cleanly'
    foreach ($s in @($MergeScript, $OpensScript, $MyInvocation.MyCommand.Path)) {
        $errs = $null; $tokens = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($s, [ref]$tokens, [ref]$errs)
        Check (@($errs).Count -eq 0) ("parse " + (Split-Path -Leaf $s) + $(if (@($errs).Count) { ': ' + ($errs | ForEach-Object { $_.Message }) -join '; ' } else { '' }))
    }
    foreach ($f in @('old.ckl', 'new.ckl', 'blank_new.ckl', 'other_host.ckl', 'old.cklb')) {
        Check (Test-Path -LiteralPath (S $f)) "sample present: $f"
    }

    # ------------------------------------------------------------------
    Section 'Step 1: pull the opens'
    [void](Invoke-Ferret $OpensScript @{ Path = (S 'old.ckl'); Out = (T 'opens.ckl'); Csv = (T 'worklist.csv') })
    $opens = Load-Xml (T 'opens.ckl')
    Check ((Count-Vulns $opens) -eq 5) 'opens file keeps 5 rules (4 Open + 1 Not Reviewed)'
    Check ((Vuln-Field $opens 'V-253001' 'COMMENTS') -eq 'POAM-0042 opened.') 'opens file keeps existing comments'
    Check ($null -eq (Get-Vuln $opens 'V-253006')) 'Not a Finding rules are dropped'
    Check (@(Import-Csv (T 'worklist.csv')).Count -eq 5) 'worklist CSV has 5 rows'
    $raw = [System.IO.File]::ReadAllText((T 'opens.ckl'))
    Check ($raw.StartsWith('<?xml version="1.0" encoding="UTF-8"?>')) 'XML declaration matches STIG Viewer (UTF-8 uppercase)'
    Check ((Count-Vulns (Load-Xml (S 'old.ckl'))) -eq 12) 'source checklist untouched'

    [void](Invoke-Ferret $OpensScript @{ Path = (S 'old.ckl'); Out = (T 'opens_cat.ckl'); Status = @('Open'); Cat = @('I', 'II') })
    Check ((Count-Vulns (Load-Xml (T 'opens_cat.ckl'))) -eq 4) '-Status Open -Cat I,II keeps 4 rules'

    # ------------------------------------------------------------------
    Section 'Step 3: merge back (-Partial)'
    $worked = Load-Xml (T 'opens.ckl')
    $v1 = Get-Vuln $worked 'V-253001'
    $v1.SelectSingleNode('STATUS').InnerText = 'NotAFinding'
    $v1.SelectSingleNode('COMMENTS').InnerText = 'Fixed by GPO 2026-07-03.'
    (Get-Vuln $worked 'V-253005').SelectSingleNode('STATUS').InnerText = 'Open'
    $worked.Save((T 'opens_worked.ckl'))

    [void](Invoke-Ferret $MergeScript @{ Old = (S 'old.ckl'); New = (T 'opens_worked.ckl'); Out = (T 'updated.ckl'); Report = (T 'updated.html'); Csv = (T 'updated.csv'); Partial = $true })
    $up = Load-Xml (T 'updated.ckl')
    Check ((Count-Vulns $up) -eq 12) 'merged-back checklist has all 12 rules'
    Check ((Vuln-Field $up 'V-253001' 'STATUS') -eq 'NotAFinding') 're-checked status applied'
    Check ((Vuln-Field $up 'V-253001' 'COMMENTS') -eq 'Fixed by GPO 2026-07-03.') 're-checked comment applied'
    Check ((Vuln-Field $up 'V-253001' 'FINDING_DETAILS') -eq 'Threshold is 10.') 'blank re-checked details keep the old value'
    Check ((Vuln-Field $up 'V-253010' 'COMMENTS') -eq 'Checked 2026-06-02 by JD.') 'rules not re-checked keep last month'
    $csv = @(Import-Csv (T 'updated.csv'))
    Check ((@($csv | Where-Object { $_.Change -eq 'Fixed' })).Count -eq 1) 'delta CSV: 1 Fixed'
    Check ((@($csv | Where-Object { $_.Change -eq 'Not Re-checked' })).Count -eq 7) 'delta CSV: 7 Not Re-checked'

    # ------------------------------------------------------------------
    Section 'Full scan merge'
    $w = Invoke-Ferret $MergeScript @{ Old = (S 'old.ckl'); New = (S 'new.ckl'); Out = (T 'merged.ckl'); Report = (T 'merged.html'); Csv = (T 'merged.csv') }
    $m = Load-Xml (T 'merged.ckl')
    Check ((Count-Vulns $m) -eq 12) 'merged checklist has 12 rules (1 removed, 1 added)'
    Check ((Vuln-Field $m 'V-253002' 'COMMENTS') -eq 'Waiting on GPO change ticket 5513.') 'old comment carried forward'
    Check ((Vuln-Field $m 'V-253007' 'SEVERITY_OVERRIDE') -eq 'low') 'severity override carried forward'
    Check ((Vuln-Field $m 'V-253001' 'STATUS') -eq 'NotAFinding') 'new status wins'
    Check ($null -eq (Get-Vuln $m 'V-253011')) 'removed rule left out'
    Check ($null -ne (Get-Vuln $m 'V-253013')) 'new rule present'
    $csv = @(Import-Csv (T 'merged.csv'))
    $chg = @{}; foreach ($r in $csv) { $chg[$r.VulnNum] = $r.Change }
    Check ($chg['V-253001'] -eq 'Fixed') 'V-253001 Fixed'
    Check ($chg['V-253003'] -eq 'Regressed') 'V-253003 Regressed'
    Check ($chg['V-253005'] -eq 'Newly Open') 'V-253005 Newly Open'
    Check ($chg['V-253011'] -eq 'Removed Rule') 'V-253011 Removed Rule'
    Check ($chg['V-253013'] -eq 'New Rule') 'V-253013 New Rule'
    $note = ($csv | Where-Object { $_.VulnNum -eq 'V-253999' }).Note
    Check ($note -like 'Renumbered: was V-253008*') 'renumbered rule matched on STIG ID'
    $note4 = ($csv | Where-Object { $_.VulnNum -eq 'V-253004' }).Note
    Check ($note4 -like '*revised*') 'revised rule text flagged'
    $html = [System.IO.File]::ReadAllText((T 'merged.html'))
    Check ($html -like '*Ferret*' -and $html -like '*STIG revision changed*') 'HTML report written with release-change banner'
    Check (@($w).Count -eq 0) 'no warnings for a matching host'

    # ------------------------------------------------------------------
    Section 'New STIG release (-NewRelease)'
    [void](Invoke-Ferret $MergeScript @{ Old = (S 'old.ckl'); New = (S 'blank_new.ckl'); Out = (T 'plain.ckl'); NoReport = $true })
    Check ((Vuln-Field (Load-Xml (T 'plain.ckl')) 'V-253006' 'STATUS') -eq 'Not_Reviewed') 'without -NewRelease the blank status wins'
    [void](Invoke-Ferret $MergeScript @{ Old = (S 'old.ckl'); New = (S 'blank_new.ckl'); Out = (T 'release.ckl'); Csv = (T 'release.csv'); NoReport = $true; NewRelease = $true })
    $r = Load-Xml (T 'release.ckl')
    Check ((Vuln-Field $r 'V-253006' 'STATUS') -eq 'NotAFinding') 'old Not a Finding carried into blank release'
    Check ((Vuln-Field $r 'V-253001' 'STATUS') -eq 'Open') 'old Open carried into blank release'
    Check ((Vuln-Field $r 'V-253005' 'STATUS') -eq 'Not_Reviewed') 'old Not Reviewed stays Not Reviewed'
    $n2 = (Import-Csv (T 'release.csv') | Where-Object { $_.VulnNum -eq 'V-253002' }).Note
    Check ($n2 -like '*revised*re-verify*') 'revised rule asks to re-verify'

    # ------------------------------------------------------------------
    Section 'Multiple STIGs with the same rule identifiers'
    $multi = Load-Xml (S 'old.ckl')
    $second = $multi.SelectSingleNode('//iSTIG').CloneNode($true)
    $second.SelectSingleNode("STIG_INFO/SI_DATA[SID_NAME='stigid']/SID_DATA").InnerText = 'QA_Second'
    $second.SelectSingleNode("STIG_INFO/SI_DATA[SID_NAME='title']/SID_DATA").InnerText = 'Second & QA'
    [void]$multi.SelectSingleNode('//STIGS').AppendChild($second)
    $multi.Save((T 'multi.ckl'))
    [void](Invoke-Ferret $OpensScript @{ Path = (T 'multi.ckl'); Out = (T 'multi_opens.ckl'); Csv = (T 'multi.csv') })
    $workRows = @(Import-Csv (T 'multi.csv'))
    Check ($workRows.Count -eq 10 -and @($workRows | Where-Object { $_.Stig -eq 'QA_Second' }).Count -eq 5) 'multi-STIG CSV identifies the source STIG'
    $subset = Load-Xml (T 'multi_opens.ckl')
    $sections = $subset.SelectSingleNode('//STIGS')
    $edited = $sections.SelectSingleNode('iSTIG[2]')
    $edited.SelectSingleNode('VULN[1]/COMMENTS').InnerText = 'Second only'
    [void]$sections.PrependChild($edited)
    $subset.Save((T 'multi_worked.ckl'))
    [void](Invoke-Ferret $MergeScript @{ Old = (T 'multi.ckl'); New = (T 'multi_worked.ckl'); Partial = $true; Out = (T 'multi_back.ckl'); Report = (T 'multi.html') })
    $back = Load-Xml (T 'multi_back.ckl')
    Check ($back.SelectSingleNode('//iSTIG[1]/VULN[1]/COMMENTS').InnerText -eq 'POAM-0042 opened.' -and
        $back.SelectSingleNode('//iSTIG[2]/VULN[1]/COMMENTS').InnerText -eq 'Second only') 'reordered edits stay in the right STIG'
    $reportText = [System.IO.File]::ReadAllText((T 'multi.html'))
    Check (([regex]::Matches($reportText, 'Second &amp; QA')).Count -ge 12) 'report identifies the STIG on each rule'

    Section 'Safety checks'
    $w = Invoke-Ferret $MergeScript @{ Old = (S 'other_host.ckl'); New = (S 'new.ckl'); Out = (T 'mismatch.ckl'); NoReport = $true }
    Check (@($w | Where-Object { $_ -like '*Host names do not match*' }).Count -eq 1) 'host name mismatch warns'
    $msg = ''
    try { [void](Invoke-Ferret $MergeScript @{ Old = (S 'old.cklb'); New = (S 'new.ckl'); Out = (T 'x.ckl'); NoReport = $true }) } catch { $msg = "$_" }
    Check ($msg -like '*cklb*Ferret.html*') '.cklb input gives a helpful message'
    $msg = ''
    try { [void](Invoke-Ferret $MergeScript @{ Old = (T 'nope.ckl'); New = (S 'new.ckl') }) } catch { $msg = "$_" }
    Check ($msg -like '*not found*') 'missing file gives a clear error'
}
catch {
    $script:fail++
    Log ('  ERROR ' + $_.Exception.Message + '  at ' + $_.InvocationInfo.PositionMessage) 'Red'
}
finally {
    if (-not $KeepOutput) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    else { Log ''; Log "Output kept in $tmp" }
}

Log ''
if ($script:fail -eq 0) { Log ("ALL $($script:pass) CHECKS PASSED") 'Green' }
else { Log ("$($script:fail) FAILED, $($script:pass) passed") 'Red' }
[System.IO.File]::WriteAllLines($ResultFile, [string[]]$log)
Write-Host "Results saved to $ResultFile"
exit $script:fail
