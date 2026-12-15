<#
.SYNOPSIS
    Ferret: produces a small "work only these" checklist containing just the Open and
    Not Reviewed items from a full .ckl.

.DESCRIPTION
    This is the time-saver for the monthly cycle: instead of re-walking 300+
    rules, you open the filtered .ckl in STIG Viewer, work only the items that
    were failing, then fold the answers back into the full checklist with:

        .\Ferret-Merge.ps1 -Old full.ckl -New opens_worked.ckl -Out next_month.ckl -Partial

    The filtered file keeps the ASSET block and STIG_INFO intact, so STIG Viewer
    opens it normally. It is a working file, NOT a deliverable - never submit it
    as the checklist of record.

.PARAMETER Path
    Source checklist (.ckl).

.PARAMETER Out
    Output path. Defaults to <Path>_opens.ckl.

.PARAMETER Status
    Which statuses to keep. Default: Open, Not_Reviewed.
    Valid: Open, Not_Reviewed, NotAFinding, Not_Applicable.

.PARAMETER Cat
    Optional severity filter, e.g. -Cat I,II to work only CAT I and CAT II.

.PARAMETER Csv
    Optional path for a CSV worklist of the same items (for tracking in Excel).

.EXAMPLE
    .\Ferret-Opens.ps1 -Path .\WIN11_2026-06.ckl

.EXAMPLE
    .\Ferret-Opens.ps1 -Path .\WIN11.ckl -Status Open -Cat I,II -Csv .\worklist.csv
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)][string]$Path,
    [string]$Out,
    [ValidateSet('Open', 'Not_Reviewed', 'NotAFinding', 'Not_Applicable')]
    [string[]]$Status = @('Open', 'Not_Reviewed'),
    [ValidateSet('I', 'II', 'III')]
    [string[]]$Cat,
    [string]$Csv
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $Path)) { throw "Checklist not found: $Path" }
$Path = (Resolve-Path -LiteralPath $Path).ProviderPath

if ([string]::IsNullOrWhiteSpace($Out)) {
    $dir = Split-Path -Parent $Path
    $base = [System.IO.Path]::GetFileNameWithoutExtension($Path)
    $Out = Join-Path $dir "$base`_opens.ckl"
}

function Get-StigData {
    param([System.Xml.XmlElement]$Vuln, [string]$Attribute)
    foreach ($sd in $Vuln.SelectNodes('STIG_DATA')) {
        $a = $sd.SelectSingleNode('VULN_ATTRIBUTE')
        if ($null -ne $a -and $a.InnerText -eq $Attribute) {
            $d = $sd.SelectSingleNode('ATTRIBUTE_DATA')
            if ($null -ne $d) { return $d.InnerText }
            return ''
        }
    }
    ''
}

function Get-ChildText {
    param([System.Xml.XmlElement]$Vuln, [string]$Name)
    $n = $Vuln.SelectSingleNode($Name)
    if ($null -eq $n) { return '' }
    $n.InnerText
}

function Get-CatLabel {
    param([string]$Severity, [string]$Override)
    $sev = $Severity
    if (-not [string]::IsNullOrWhiteSpace($Override)) { $sev = $Override }
    switch ($sev.ToLowerInvariant()) {
        'high'   { 'I' }
        'medium' { 'II' }
        'low'    { 'III' }
        default  { '?' }
    }
}

$head = [System.IO.File]::ReadAllText($Path).TrimStart([char]0xFEFF, ' ', "`t", "`r", "`n")
if ($head.StartsWith('{')) {
    throw "This is a STIG Viewer 3 .cklb file: $Path`r`nOpen Ferret.html to pull its opens, or use its Convert page to make a .ckl."
}

$doc = New-Object System.Xml.XmlDocument
$doc.PreserveWhitespace = $true
$doc.Load($Path)
if ($null -eq $doc.DocumentElement -or $doc.DocumentElement.Name -ne 'CHECKLIST') {
    throw "File is not a STIG Viewer checklist: $Path"
}

$kept = New-Object System.Collections.ArrayList
$removed = 0

$sections = $doc.SelectNodes('/CHECKLIST/STIGS/iSTIG')
foreach ($iStig in $sections) {
    $stigId = Get-ChildText $iStig "STIG_INFO/SI_DATA[SID_NAME='stigid']/SID_DATA"
    if (-not $stigId) { $stigId = Get-ChildText $iStig "STIG_INFO/SI_DATA[SID_NAME='title']/SID_DATA" }
    foreach ($vuln in @($iStig.SelectNodes('VULN'))) {
        $st = Get-ChildText $vuln 'STATUS'
        $catLabel = Get-CatLabel (Get-StigData $vuln 'Severity') (Get-ChildText $vuln 'SEVERITY_OVERRIDE')

        $keep = ($Status -contains $st)
        if ($keep -and $Cat) { $keep = ($Cat -contains $catLabel) }

        if ($keep) {
            [void]$kept.Add([pscustomobject]@{
                Stig      = $stigId
                VulnNum   = Get-StigData $vuln 'Vuln_Num'
                RuleVer   = Get-StigData $vuln 'Rule_Ver'
                Cat       = "CAT $catLabel"
                Status    = $st
                RuleTitle = Get-StigData $vuln 'Rule_Title'
                Details   = Get-ChildText $vuln 'FINDING_DETAILS'
                Comments  = Get-ChildText $vuln 'COMMENTS'
            })
        }
        else {
            [void]$vuln.ParentNode.RemoveChild($vuln)
            $removed++
        }
    }
}

if ($kept.Count -eq 0) {
    Write-Host ''
    Write-Host 'Nothing to work - no rules matched the filter. No file written.' -ForegroundColor Green
    Write-Host ''
    return
}

$settings = New-Object System.Xml.XmlWriterSettings
$settings.Encoding = New-Object System.Text.UTF8Encoding($false)
$settings.Indent = $false
$writer = [System.Xml.XmlWriter]::Create($Out, $settings)
try { $doc.Save($writer) } finally { $writer.Close() }

# XmlWriter emits encoding="utf-8"; DISA tooling writes it uppercase. Match it.
$utf8 = New-Object System.Text.UTF8Encoding($false)
$text = [System.IO.File]::ReadAllText($Out, $utf8)
if ($text -match '^<\?xml[^>]*\?>') {
    $decl = $Matches[0] -replace 'encoding="utf-8"', 'encoding="UTF-8"'
    [System.IO.File]::WriteAllText($Out, $decl + $text.Substring($Matches[0].Length), $utf8)
}

Write-Host ''
Write-Host 'Ferret - pull the opens' -ForegroundColor Cyan
Write-Host ('-' * 60)
Write-Host ("  Source     : {0}" -f $Path)
Write-Host ("  Keeping    : {0}" -f ($Status -join ', '))
if ($Cat) { Write-Host ("  Severity   : CAT {0}" -f ($Cat -join ', CAT ')) }
Write-Host ''
foreach ($c in @('I', 'II', 'III', '?')) {
    $n = @($kept | Where-Object { $_.Cat -eq "CAT $c" }).Count
    if ($n -gt 0) { Write-Host ("  CAT {0,-4}: {1}" -f $c, $n) }
}
Write-Host ''
Write-Host ("  Kept       : {0} rules to work" -f $kept.Count) -ForegroundColor Yellow
Write-Host ("  Dropped    : {0} rules" -f $removed)
Write-Host ("  Worklist   -> {0}" -f $Out) -ForegroundColor Green

if ($Csv) {
    $columns = @('VulnNum', 'RuleVer', 'Cat', 'Status', 'RuleTitle', 'Details', 'Comments')
    if ($sections.Count -gt 1) { $columns += 'Stig' }
    $kept | Select-Object -Property $columns |
        Export-Csv -LiteralPath $Csv -NoTypeInformation -Encoding UTF8
    Write-Host ("  CSV        -> {0}" -f $Csv) -ForegroundColor Green
}

Write-Host ''
Write-Host 'Next: work this file in STIG Viewer, then run' -ForegroundColor Cyan
Write-Host ("  ./Ferret-Merge.ps1 -Old `"{0}`" -New `"{1}`" -Partial" -f (Split-Path -Leaf $Path), (Split-Path -Leaf $Out))
Write-Host ''
