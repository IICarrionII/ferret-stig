<#
.SYNOPSIS
    Ferret: merges a new STIG checklist (.ckl) into an old one and reports what changed.

.DESCRIPTION
    Command-line half of Ferret (the point-and-click half is Ferret.html).
    Runs on Windows PowerShell 5.1 (in-box on Windows 10/11) and on
    PowerShell 7+ on Windows, macOS and Linux. No modules, no internet.
    Handles STIG Viewer 2 .ckl files; for STIG Viewer 3 .cklb use Ferret.html.

    Merge policy ("new status wins, old annotations carry forward"):
      STATUS                 -> from NEW
      FINDING_DETAILS        -> NEW if non-empty, else OLD
      COMMENTS               -> NEW if non-empty, else OLD
      SEVERITY_OVERRIDE      -> NEW if non-empty, else OLD
      SEVERITY_JUSTIFICATION -> NEW if non-empty, else OLD

    Rules are matched across files by, in order:
      1. Vuln_Num  (V-253254)
      2. Rule_Ver  (WN11-AC-000005)  <- survives V-number renumbering
      3. Rule_ID   with the revision suffix stripped (SV-253254r991589_rule -> SV-253254)

.PARAMETER Old
    Last month's checklist. Source of carried-forward comments/justifications.

.PARAMETER New
    This month's checklist / fresh scan. Source of authoritative statuses.

.PARAMETER Out
    Path to write the merged .ckl. Defaults to <New>_merged.ckl.

.PARAMETER Report
    Path to write a self-contained HTML delta report. Defaults to <Out>_delta.html.

.PARAMETER Csv
    Optional path to also write the delta as CSV.

.PARAMETER NoReport
    Skip the HTML report.

.PARAMETER ChangesOnly
    Limit the HTML report table to rules that actually changed.

.PARAMETER NewRelease
    New STIG release with a blank checklist: when NEW says Not_Reviewed, keep
    OLD's status instead. Rules whose text was revised are flagged to re-verify.

.PARAMETER Partial
    Use when NEW is a subset checklist (e.g. the Opens-only file produced by
    Ferret-Opens.ps1 after you worked it). The merged output is built on the
    OLD checklist so every rule survives; only rules present in NEW are updated.

.EXAMPLE
    .\Ferret-Merge.ps1 -Old .\WIN11_2026-06.ckl -New .\WIN11_2026-07.ckl

.EXAMPLE
    .\Ferret-Merge.ps1 -Old .\WIN11_V2R1.ckl -New .\WIN11_V2R2_blank.ckl -NewRelease

.EXAMPLE
    .\Ferret-Merge.ps1 -Old .\old.ckl -New .\new.ckl -Out .\merged.ckl -Report .\delta.html -Csv .\delta.csv
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)][string]$Old,
    [Parameter(Mandatory = $true, Position = 1)][string]$New,
    [string]$Out,
    [string]$Report,
    [string]$Csv,
    [switch]$NoReport,
    [switch]$ChangesOnly,
    [switch]$Partial,
    [switch]$NewRelease
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------- helpers ---

function Resolve-InputPath {
    param([string]$Path, [string]$Label)
    if (-not (Test-Path -LiteralPath $Path)) { throw "$Label not found: $Path" }
    (Resolve-Path -LiteralPath $Path).ProviderPath
}

function Read-Ckl {
    param([string]$Path)
    $doc = New-Object System.Xml.XmlDocument
    $doc.PreserveWhitespace = $true
    $head = [System.IO.File]::ReadAllText($Path).TrimStart([char]0xFEFF, ' ', "`t", "`r", "`n")
    if ($head.StartsWith('{')) {
        throw "This is a STIG Viewer 3 .cklb file: $Path`r`nOpen Ferret.html to merge it, or use its Convert page to make a .ckl."
    }
    try { $doc.Load($Path) } catch { throw "Not a readable XML/CKL file: $Path`r`n$($_.Exception.Message)" }
    if ($null -eq $doc.DocumentElement -or $doc.DocumentElement.Name -ne 'CHECKLIST') {
        throw "File is not a STIG Viewer checklist (root element is not <CHECKLIST>): $Path"
    }
    $doc
}

function Save-Ckl {
    param([System.Xml.XmlDocument]$Doc, [string]$Path)
    $settings = New-Object System.Xml.XmlWriterSettings
    $settings.Encoding = New-Object System.Text.UTF8Encoding($false)   # UTF-8, no BOM
    $settings.Indent = $false                                          # whitespace preserved from source
    $writer = [System.Xml.XmlWriter]::Create($Path, $settings)
    try { $Doc.Save($writer) } finally { $writer.Close() }

    # XmlWriter emits encoding="utf-8"; DISA tooling writes it uppercase. Match it.
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $text = [System.IO.File]::ReadAllText($Path, $utf8)
    if ($text -match '^<\?xml[^>]*\?>') {
        $decl = $Matches[0] -replace 'encoding="utf-8"', 'encoding="UTF-8"'
        $text = $decl + $text.Substring($Matches[0].Length)
        [System.IO.File]::WriteAllText($Path, $text, $utf8)
    }
}

# Value of a <STIG_DATA> pair, e.g. Get-StigData $vuln 'Vuln_Num'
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

# STIG identity + version info from an <iSTIG>
function Get-StigInfo {
    param([System.Xml.XmlElement]$IStig)
    $info = @{}
    $si = $IStig.SelectSingleNode('STIG_INFO')
    if ($null -ne $si) {
        foreach ($d in $si.SelectNodes('SI_DATA')) {
            $n = $d.SelectSingleNode('SID_NAME')
            $v = $d.SelectSingleNode('SID_DATA')
            if ($null -ne $n) {
                $key = $n.InnerText
                $val = ''
                if ($null -ne $v) { $val = $v.InnerText }
                $info[$key] = $val
            }
        }
    }
    [pscustomobject]@{
        StigId      = $(if ($info.ContainsKey('stigid')) { $info['stigid'] } else { '' })
        Title       = $(if ($info.ContainsKey('title')) { $info['title'] } else { '' })
        Version     = $(if ($info.ContainsKey('version')) { $info['version'] } else { '' })
        ReleaseInfo = $(if ($info.ContainsKey('releaseinfo')) { $info['releaseinfo'] } else { '' })
    }
}

function Get-StigLabel {
    param($StigInfo)
    $label = $StigInfo.Title
    if ([string]::IsNullOrWhiteSpace($label)) { $label = $StigInfo.StigId }
    if ([string]::IsNullOrWhiteSpace($label)) { $label = '(unnamed STIG)' }
    $rel = $StigInfo.ReleaseInfo
    if (-not [string]::IsNullOrWhiteSpace($StigInfo.Version)) { $label = "$label  V$($StigInfo.Version)" }
    if (-not [string]::IsNullOrWhiteSpace($rel)) { $label = "$label  [$rel]" }
    $label
}

# SV-253254r991589_rule -> SV-253254 (revision suffix is unstable across releases)
function Get-RuleIdBase {
    param([string]$RuleId)
    if ([string]::IsNullOrWhiteSpace($RuleId)) { return '' }
    ($RuleId -replace 'r\d+_rule$', '') -replace '_rule$', ''
}

function Get-ChildText {
    param([System.Xml.XmlElement]$Vuln, [string]$Name)
    $n = $Vuln.SelectSingleNode($Name)
    if ($null -eq $n) { return '' }
    $n.InnerText
}

function Set-ChildText {
    param([System.Xml.XmlElement]$Vuln, [string]$Name, [string]$Value)
    $n = $Vuln.SelectSingleNode($Name)
    if ($null -eq $n) {
        $n = $Vuln.OwnerDocument.CreateElement($Name)
        [void]$Vuln.AppendChild($n)
    }
    $n.InnerText = $Value
}

function Test-Blank { param([string]$s) [string]::IsNullOrWhiteSpace($s) }

function Get-HostName {
    param([System.Xml.XmlDocument]$Doc)
    $n = $Doc.SelectSingleNode('/CHECKLIST/ASSET/HOST_NAME')
    if ($null -eq $n) { return '' }
    $n.InnerText
}

# SV-253254r991589_rule -> 991589
function Get-RuleRevision {
    param([string]$RuleId)
    if ($RuleId -match 'r(\d+)_rule$') { return $Matches[1] }
    ''
}

function Get-Cat {
    param([string]$Severity, [string]$Override)
    $sev = $Severity
    if (-not (Test-Blank $Override)) { $sev = $Override }
    switch ($sev.ToLowerInvariant()) {
        'high'   { 'CAT I' }
        'medium' { 'CAT II' }
        'low'    { 'CAT III' }
        default  { 'CAT ?' }
    }
}

function Format-Status {
    param([string]$s)
    switch ($s) {
        'NotAFinding'    { 'Not a Finding' }
        'Not_Applicable' { 'Not Applicable' }
        'Not_Reviewed'   { 'Not Reviewed' }
        'Open'           { 'Open' }
        ''               { '(none)' }
        default          { $s }
    }
}

# Index every VULN in an iSTIG under all three match keys.
function New-VulnIndex {
    param([System.Xml.XmlElement]$IStig)
    $byVuln = @{}; $byRuleVer = @{}; $byRuleBase = @{}
    foreach ($v in $IStig.SelectNodes('VULN')) {
        $vn = Get-StigData $v 'Vuln_Num'
        $rv = Get-StigData $v 'Rule_Ver'
        $rb = Get-RuleIdBase (Get-StigData $v 'Rule_ID')
        if (-not (Test-Blank $vn) -and -not $byVuln.ContainsKey($vn))    { $byVuln[$vn] = $v }
        if (-not (Test-Blank $rv) -and -not $byRuleVer.ContainsKey($rv)) { $byRuleVer[$rv] = $v }
        if (-not (Test-Blank $rb) -and -not $byRuleBase.ContainsKey($rb)) { $byRuleBase[$rb] = $v }
    }
    [pscustomobject]@{ ByVulnNum = $byVuln; ByRuleVer = $byRuleVer; ByRuleBase = $byRuleBase }
}

function Find-MatchingVuln {
    param($Index, [System.Xml.XmlElement]$Vuln)
    $vn = Get-StigData $Vuln 'Vuln_Num'
    if (-not (Test-Blank $vn) -and $Index.ByVulnNum.ContainsKey($vn)) {
        return [pscustomobject]@{ Node = $Index.ByVulnNum[$vn]; MatchedBy = 'Vuln_Num' }
    }
    $rv = Get-StigData $Vuln 'Rule_Ver'
    if (-not (Test-Blank $rv) -and $Index.ByRuleVer.ContainsKey($rv)) {
        return [pscustomobject]@{ Node = $Index.ByRuleVer[$rv]; MatchedBy = 'Rule_Ver' }
    }
    $rb = Get-RuleIdBase (Get-StigData $Vuln 'Rule_ID')
    if (-not (Test-Blank $rb) -and $Index.ByRuleBase.ContainsKey($rb)) {
        return [pscustomobject]@{ Node = $Index.ByRuleBase[$rb]; MatchedBy = 'Rule_ID' }
    }
    $null
}

function Get-Change {
    param([string]$OldStatus, [string]$NewStatus)
    $closed = @('NotAFinding', 'Not_Applicable')
    if ($OldStatus -eq $NewStatus) {
        if ($NewStatus -eq 'Open') { return 'Still Open' }
        if ($NewStatus -eq 'Not_Reviewed') { return 'Still Not Reviewed' }
        return 'Unchanged'
    }
    if ($OldStatus -eq 'Open' -and $closed -contains $NewStatus) { return 'Fixed' }
    if ($closed -contains $OldStatus -and $NewStatus -eq 'Open') { return 'Regressed' }
    if ($OldStatus -eq 'Not_Reviewed' -and $NewStatus -eq 'Open') { return 'Newly Open' }
    if ($NewStatus -eq 'Not_Reviewed') { return 'Reset to Not Reviewed' }
    if ($NewStatus -eq 'Open') { return 'Newly Open' }
    'Status Changed'
}

function ConvertTo-HtmlText {
    param([string]$s)
    if ($null -eq $s) { return '' }
    $s = $s -replace '&', '&amp;' -replace '<', '&lt;' -replace '>', '&gt;' -replace '"', '&quot;'
    $s -replace "`r`n", "`n" -replace "`n", '<br>'
}

# ------------------------------------------------------------------- main ---

$Old = Resolve-InputPath $Old 'Old checklist'
$New = Resolve-InputPath $New 'New checklist'

if ([string]::IsNullOrWhiteSpace($Out)) {
    # In -Partial mode the output is the full baseline brought up to date, so
    # name it after OLD; otherwise it is the new scan plus history, so use NEW.
    $nameSource = $New
    $suffix = '_merged'
    if ($Partial) { $nameSource = $Old; $suffix = '_updated' }
    $dir = Split-Path -Parent $nameSource
    $base = [System.IO.Path]::GetFileNameWithoutExtension($nameSource)
    $Out = Join-Path $dir "$base$suffix.ckl"
}
if ([string]::IsNullOrWhiteSpace($Report)) {
    $dir = Split-Path -Parent $Out
    $base = [System.IO.Path]::GetFileNameWithoutExtension($Out)
    $Report = Join-Path $dir "$base`_delta.html"
}

Write-Host ''
Write-Host 'Ferret - STIG checklist merge' -ForegroundColor Cyan
Write-Host ('-' * 60)
Write-Host ("  OLD : {0}" -f $Old)
Write-Host ("  NEW : {0}" -f $New)
Write-Host ("  OUT : {0}" -f $Out)
Write-Host ''

$oldDoc = Read-Ckl $Old
$newDoc = Read-Ckl $New   # merged output is built on top of the NEW document

if ($Partial -and $NewRelease) { Write-Warning '-NewRelease does not apply with -Partial and is ignored.'; $NewRelease = $false }

$hostWarning = ''
$oldHost = Get-HostName $oldDoc
$newHost = Get-HostName $newDoc
if (-not (Test-Blank $oldHost) -and -not (Test-Blank $newHost) -and $oldHost -ne $newHost) {
    $hostWarning = "Host names do not match: OLD is '$oldHost', NEW is '$newHost'. Make sure these checklists are for the same system."
    Write-Warning $hostWarning
}

$oldIStigs = @($oldDoc.SelectNodes('/CHECKLIST/STIGS/iSTIG'))
$newIStigs = @($newDoc.SelectNodes('/CHECKLIST/STIGS/iSTIG'))
if ($newIStigs.Count -eq 0) { throw "No <iSTIG> sections found in NEW checklist: $New" }
if ($oldIStigs.Count -eq 0) { throw "No <iSTIG> sections found in OLD checklist: $Old" }

# Pair up iSTIG sections by stigid; fall back to positional when there is one of each.
$oldByStigId = @{}
foreach ($s in $oldIStigs) {
    $id = (Get-StigInfo $s).StigId
    if (-not (Test-Blank $id) -and -not $oldByStigId.ContainsKey($id)) { $oldByStigId[$id] = $s }
}

$rows = New-Object System.Collections.ArrayList
$stigSummaries = New-Object System.Collections.ArrayList
$carriedDetails = 0
$carriedComments = 0
$carriedStatus = 0

if ($Partial) {
    # --- Partial mode -----------------------------------------------------
    # NEW is a subset (the re-checked Opens). Build the output on OLD so that
    # rules you did not re-check this month keep last month's answers.
    $newByStigId = @{}
    foreach ($s in $newIStigs) {
        $id = (Get-StigInfo $s).StigId
        if (-not (Test-Blank $id) -and -not $newByStigId.ContainsKey($id)) { $newByStigId[$id] = $s }
    }

    foreach ($oldStig in $oldIStigs) {
        $oldInfo = Get-StigInfo $oldStig
        $partialStig = $null

        if (-not (Test-Blank $oldInfo.StigId) -and $newByStigId.ContainsKey($oldInfo.StigId)) {
            $partialStig = $newByStigId[$oldInfo.StigId]
        }
        elseif ($newIStigs.Count -eq 1 -and $oldIStigs.Count -eq 1) {
            $partialStig = $newIStigs[0]
        }

        if ($null -eq $partialStig) {
            Write-Warning ("No re-check data for '{0}' - it is passed through unchanged." -f (Get-StigLabel $oldInfo))
            $newIndex = [pscustomobject]@{ ByVulnNum = @{}; ByRuleVer = @{}; ByRuleBase = @{} }
        }
        else {
            $newIndex = New-VulnIndex $partialStig
        }

        foreach ($oldVuln in $oldStig.SelectNodes('VULN')) {
            $vulnNum  = Get-StigData $oldVuln 'Vuln_Num'
            $ruleVer  = Get-StigData $oldVuln 'Rule_Ver'
            $title    = Get-StigData $oldVuln 'Rule_Title'
            $severity = Get-StigData $oldVuln 'Severity'
            $oldStatus = Get-ChildText $oldVuln 'STATUS'

            $match = Find-MatchingVuln $newIndex $oldVuln

            if ($null -eq $match) {
                [void]$rows.Add([pscustomobject]@{
                    Stig      = Get-StigLabel $oldInfo
                    VulnNum   = $vulnNum
                    RuleVer   = $ruleVer
                    Cat       = Get-Cat $severity (Get-ChildText $oldVuln 'SEVERITY_OVERRIDE')
                    Title     = $title
                    OldStatus = $oldStatus
                    NewStatus = $oldStatus
                    Change    = 'Not Re-checked'
                    MatchedBy = ''
                    Note      = 'Carried forward untouched from the previous checklist'
                })
                continue
            }

            $reVuln = $match.Node
            $newStatus = Get-ChildText $reVuln 'STATUS'

            Set-ChildText $oldVuln 'STATUS' $newStatus
            foreach ($field in @('FINDING_DETAILS', 'COMMENTS', 'SEVERITY_OVERRIDE', 'SEVERITY_JUSTIFICATION')) {
                $reVal = Get-ChildText $reVuln $field
                if (-not (Test-Blank $reVal)) {
                    Set-ChildText $oldVuln $field $reVal
                    if ($field -eq 'FINDING_DETAILS') { $carriedDetails++ }
                    if ($field -eq 'COMMENTS') { $carriedComments++ }
                }
            }

            [void]$rows.Add([pscustomobject]@{
                Stig      = Get-StigLabel $oldInfo
                VulnNum   = $vulnNum
                RuleVer   = $ruleVer
                Cat       = Get-Cat $severity (Get-ChildText $oldVuln 'SEVERITY_OVERRIDE')
                Title     = $title
                OldStatus = $oldStatus
                NewStatus = $newStatus
                Change    = Get-Change $oldStatus $newStatus
                MatchedBy = $match.MatchedBy
                Note      = ''
            })
        }

        [void]$stigSummaries.Add([pscustomobject]@{
            Label            = Get-StigLabel $oldInfo
            OldLabel         = Get-StigLabel $oldInfo
            BenchmarkChanged = $false
            RowStart         = 0
        })
    }
}
else {
foreach ($newStig in $newIStigs) {
    $newInfo = Get-StigInfo $newStig
    $oldStig = $null

    if (-not (Test-Blank $newInfo.StigId) -and $oldByStigId.ContainsKey($newInfo.StigId)) {
        $oldStig = $oldByStigId[$newInfo.StigId]
    }
    elseif ($newIStigs.Count -eq 1 -and $oldIStigs.Count -eq 1) {
        $oldStig = $oldIStigs[0]
    }

    if ($null -eq $oldStig) {
        Write-Warning ("No matching STIG in OLD checklist for '{0}' - every rule will be reported as NEW RULE." -f (Get-StigLabel $newInfo))
        $oldInfo = [pscustomobject]@{ StigId = ''; Title = '(not present in old checklist)'; Version = ''; ReleaseInfo = '' }
        $oldIndex = [pscustomobject]@{ ByVulnNum = @{}; ByRuleVer = @{}; ByRuleBase = @{} }
    }
    else {
        $oldInfo = Get-StigInfo $oldStig
        $oldIndex = New-VulnIndex $oldStig
    }

    $benchmarkChanged = ($oldInfo.ReleaseInfo -ne $newInfo.ReleaseInfo) -or ($oldInfo.Version -ne $newInfo.Version)
    if ($benchmarkChanged -and $null -ne $oldStig) {
        Write-Host ("  STIG revision changed: '{0}' -> '{1}'" -f (Get-StigLabel $oldInfo), (Get-StigLabel $newInfo)) -ForegroundColor Yellow
    }

    $matchedOldNodes = @{}
    $stigRowStart = $rows.Count

    foreach ($newVuln in $newStig.SelectNodes('VULN')) {
        $vulnNum  = Get-StigData $newVuln 'Vuln_Num'
        $ruleVer  = Get-StigData $newVuln 'Rule_Ver'
        $ruleId   = Get-StigData $newVuln 'Rule_ID'
        $title    = Get-StigData $newVuln 'Rule_Title'
        $severity = Get-StigData $newVuln 'Severity'

        $newStatus = Get-ChildText $newVuln 'STATUS'
        $match = Find-MatchingVuln $oldIndex $newVuln

        if ($null -eq $match) {
            [void]$rows.Add([pscustomobject]@{
                Stig       = Get-StigLabel $newInfo
                VulnNum    = $vulnNum
                RuleVer    = $ruleVer
                Cat        = Get-Cat $severity (Get-ChildText $newVuln 'SEVERITY_OVERRIDE')
                Title      = $title
                OldStatus  = ''
                NewStatus  = $newStatus
                Change     = 'New Rule'
                MatchedBy  = ''
                Note       = 'Not present in previous checklist'
            })
            continue
        }

        $oldVuln = $match.Node
        [void]($matchedOldNodes[$oldVuln] = $true)

        $oldStatus = Get-ChildText $oldVuln 'STATUS'

        # --- new release mode: a blank (Not_Reviewed) rule keeps last month's answer ---
        $carried = $false
        if ($NewRelease -and ($newStatus -eq 'Not_Reviewed' -or (Test-Blank $newStatus)) -and
            -not (Test-Blank $oldStatus) -and $oldStatus -ne 'Not_Reviewed') {
            Set-ChildText $newVuln 'STATUS' $oldStatus
            $newStatus = $oldStatus
            $carried = $true
            $carriedStatus++
        }

        # --- merge policy: new status wins, old annotations carry forward ---
        $note = ''
        foreach ($field in @('FINDING_DETAILS', 'COMMENTS', 'SEVERITY_OVERRIDE', 'SEVERITY_JUSTIFICATION')) {
            $newVal = Get-ChildText $newVuln $field
            $oldVal = Get-ChildText $oldVuln $field
            if ((Test-Blank $newVal) -and -not (Test-Blank $oldVal)) {
                Set-ChildText $newVuln $field $oldVal
                if ($field -eq 'FINDING_DETAILS') { $carriedDetails++ }
                if ($field -eq 'COMMENTS') { $carriedComments++ }
            }
        }

        $change = Get-Change $oldStatus $newStatus

        $oldVulnNum = Get-StigData $oldVuln 'Vuln_Num'
        if ($match.MatchedBy -ne 'Vuln_Num' -and $oldVulnNum -ne $vulnNum) {
            $note = "Renumbered: was $oldVulnNum (matched on $($match.MatchedBy))"
        }
        elseif ($match.MatchedBy -ne 'Vuln_Num') {
            $note = "Matched on $($match.MatchedBy)"
        }
        $revOld = Get-RuleRevision (Get-StigData $oldVuln 'Rule_ID')
        $revNew = Get-RuleRevision $ruleId
        $extra = ''
        if ($revOld -and $revNew -and $revOld -ne $revNew) {
            $extra = "Rule text revised (r$revOld -> r$revNew)"
            if ($carried) { $extra += ': status carried, re-verify' }
        }
        elseif ($carried) { $extra = 'Status carried from previous checklist' }
        if ($extra) { if ($note) { $note = "$note; $extra" } else { $note = $extra } }

        [void]$rows.Add([pscustomobject]@{
            Stig       = Get-StigLabel $newInfo
            VulnNum    = $vulnNum
            RuleVer    = $ruleVer
            Cat        = Get-Cat $severity (Get-ChildText $newVuln 'SEVERITY_OVERRIDE')
            Title      = $title
            OldStatus  = $oldStatus
            NewStatus  = $newStatus
            Change     = $change
            MatchedBy  = $match.MatchedBy
            Note       = $note
        })
    }

    # Rules that existed last month but are gone from the new benchmark.
    if ($null -ne $oldStig) {
        foreach ($oldVuln in $oldStig.SelectNodes('VULN')) {
            if ($matchedOldNodes.ContainsKey($oldVuln)) { continue }
            [void]$rows.Add([pscustomobject]@{
                Stig       = Get-StigLabel $newInfo
                VulnNum    = Get-StigData $oldVuln 'Vuln_Num'
                RuleVer    = Get-StigData $oldVuln 'Rule_Ver'
                Cat        = Get-Cat (Get-StigData $oldVuln 'Severity') (Get-ChildText $oldVuln 'SEVERITY_OVERRIDE')
                Title      = Get-StigData $oldVuln 'Rule_Title'
                OldStatus  = Get-ChildText $oldVuln 'STATUS'
                NewStatus  = ''
                Change     = 'Removed Rule'
                MatchedBy  = ''
                Note       = 'Dropped in the newer STIG revision - not carried into the merged file'
            })
        }
    }

    [void]$stigSummaries.Add([pscustomobject]@{
        Label            = Get-StigLabel $newInfo
        OldLabel         = Get-StigLabel $oldInfo
        BenchmarkChanged = $benchmarkChanged
        RowStart         = $stigRowStart
    })
}
}

$outDoc = $newDoc
if ($Partial) { $outDoc = $oldDoc }
Save-Ckl $outDoc $Out

# ---------------------------------------------------------------- summary ---

$counts = [ordered]@{}
foreach ($c in @('Fixed','Regressed','Newly Open','Still Open','Status Changed','Reset to Not Reviewed','Still Not Reviewed','Unchanged','New Rule','Removed Rule','Not Re-checked')) {
    $counts[$c] = @($rows | Where-Object { $_.Change -eq $c }).Count
}
$openNow = @($rows | Where-Object { $_.NewStatus -eq 'Open' }).Count
$nrNow   = @($rows | Where-Object { $_.NewStatus -eq 'Not_Reviewed' }).Count
$changed = @($rows | Where-Object { $_.Change -ne 'Unchanged' -and $_.Change -ne 'Still Open' -and $_.Change -ne 'Still Not Reviewed' }).Count

Write-Host ''
Write-Host ("  Rules compared        : {0}" -f $rows.Count)
Write-Host ("  Fixed (Open -> closed): {0}" -f $counts['Fixed'])          -ForegroundColor Green
Write-Host ("  Regressed             : {0}" -f $counts['Regressed'])      -ForegroundColor Red
Write-Host ("  Newly Open            : {0}" -f $counts['Newly Open'])     -ForegroundColor Red
Write-Host ("  Still Open            : {0}" -f $counts['Still Open'])     -ForegroundColor Yellow
Write-Host ("  New rules in benchmark: {0}" -f $counts['New Rule'])
Write-Host ("  Removed from benchmark: {0}" -f $counts['Removed Rule'])
Write-Host ''
Write-Host ("  Open right now        : {0}" -f $openNow)
Write-Host ("  Not Reviewed right now: {0}" -f $nrNow)
Write-Host ''
Write-Host ("  Carried forward from OLD: {0} finding details, {1} comments" -f $carriedDetails, $carriedComments)
if ($NewRelease) { Write-Host ("  Statuses carried (new release mode): {0}" -f $carriedStatus) }
Write-Host ''
Write-Host ("  Merged CKL -> {0}" -f $Out) -ForegroundColor Green

if ($Csv) {
    $rows | Select-Object Stig, VulnNum, RuleVer, Cat, Change, OldStatus, NewStatus, Title, Note |
        Export-Csv -LiteralPath $Csv -NoTypeInformation -Encoding UTF8
    Write-Host ("  CSV        -> {0}" -f $Csv) -ForegroundColor Green
}

# ------------------------------------------------------------ HTML report ---

if (-not $NoReport) {
    $changeClass = @{
        'Fixed'                 = 'ok'
        'Regressed'             = 'bad'
        'Newly Open'            = 'bad'
        'Still Open'            = 'warn'
        'Status Changed'        = 'info'
        'Reset to Not Reviewed' = 'warn'
        'Still Not Reviewed'    = 'warn'
        'Unchanged'             = 'mute'
        'New Rule'              = 'info'
        'Removed Rule'          = 'mute'
        'Not Re-checked'        = 'mute'
    }

    $reportRows = $rows
    if ($ChangesOnly) {
        $reportRows = $rows | Where-Object { $_.Change -ne 'Unchanged' -and $_.Change -ne 'Not Re-checked' }
    }

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ferret - STIG Delta Report</title><style>')
    [void]$sb.AppendLine(@'
body{font-family:Segoe UI,Arial,sans-serif;margin:24px;color:#1b1b1b;background:#fff}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:15px;margin:24px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}
.meta{color:#555;font-size:12px;margin-bottom:16px}
.cards{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0 20px}
.card{border:1px solid #d9d9d9;border-radius:6px;padding:10px 14px;min-width:120px}
.card .n{font-size:22px;font-weight:600}
.card .l{font-size:11px;color:#555;text-transform:uppercase;letter-spacing:.4px}
.card.ok{border-color:#1e7a35;background:#f2fbf4}
.card.bad{border-color:#b3261e;background:#fdf3f2}
.card.warn{border-color:#9a6700;background:#fffbf0}
table{border-collapse:collapse;width:100%;font-size:12px}
th,td{border:1px solid #e0e0e0;padding:5px 7px;text-align:left;vertical-align:top}
th{background:#f3f4f6;position:sticky;top:0;cursor:pointer}
tr:nth-child(even) td{background:#fafafa}
.tag{display:inline-block;padding:1px 7px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap}
.tag.ok{background:#d7f2de;color:#14532d}
.tag.bad{background:#fbdad7;color:#7f1d1d}
.tag.warn{background:#fdf0cf;color:#713f12}
.tag.info{background:#dbe8fb;color:#1e3a8a}
.tag.mute{background:#eee;color:#555}
.nowrap{white-space:nowrap}
.note{color:#777;font-size:11px}
.rev{background:#fffbf0;border:1px solid #9a6700;border-radius:6px;padding:8px 12px;margin:8px 0;font-size:12px}
#filter{padding:6px 10px;width:340px;font-size:13px;margin-bottom:10px}
'@)
    [void]$sb.AppendLine('</style></head><body>')
    [void]$sb.AppendLine('<h1>Ferret &middot; STIG Checklist Delta Report</h1>')
    if ($hostWarning) {
        [void]$sb.AppendLine(('<div class="rev" style="border-color:#b3261e;background:#fdf3f2"><b>Check this:</b> {0}</div>' -f (ConvertTo-HtmlText $hostWarning)))
    }
    [void]$sb.AppendLine(('<div class="meta">Generated {0}<br>OLD: {1}<br>NEW: {2}<br>MERGED: {3}</div>' -f `
        (Get-Date -Format 'yyyy-MM-dd HH:mm'), (ConvertTo-HtmlText $Old), (ConvertTo-HtmlText $New), (ConvertTo-HtmlText $Out)))

    foreach ($s in $stigSummaries) {
        if ($s.BenchmarkChanged) {
            [void]$sb.AppendLine(('<div class="rev"><b>STIG revision changed.</b><br>Was: {0}<br>Now: {1}<br>Rules were matched by Rule_Ver / Rule_ID where V-numbers shifted; check the New Rule and Removed Rule entries below.</div>' -f `
                (ConvertTo-HtmlText $s.OldLabel), (ConvertTo-HtmlText $s.Label)))
        }
    }

    [void]$sb.AppendLine('<div class="cards">')
    $cards = @(
        @{ n = $counts['Fixed'];        l = 'Fixed';        c = 'ok' }
        @{ n = $counts['Regressed'];    l = 'Regressed';    c = 'bad' }
        @{ n = $counts['Newly Open'];   l = 'Newly Open';   c = 'bad' }
        @{ n = $counts['Still Open'];   l = 'Still Open';   c = 'warn' }
        @{ n = $openNow;                l = 'Open Now';     c = 'warn' }
        @{ n = $nrNow;                  l = 'Not Reviewed'; c = 'warn' }
        @{ n = $counts['New Rule'];     l = 'New Rules';    c = '' }
        @{ n = $counts['Removed Rule']; l = 'Removed';      c = '' }
        @{ n = $rows.Count;             l = 'Total Rules';  c = '' }
    )
    foreach ($c in $cards) {
        [void]$sb.AppendLine(('<div class="card {0}"><div class="n">{1}</div><div class="l">{2}</div></div>' -f $c.c, $c.n, $c.l))
    }
    [void]$sb.AppendLine('</div>')

    # Open items broken out by CAT
    [void]$sb.AppendLine('<h2>Open items by severity</h2><table><tr><th>Severity</th><th>Open now</th><th>Fixed this cycle</th></tr>')
    foreach ($cat in @('CAT I', 'CAT II', 'CAT III', 'CAT ?')) {
        $o = @($rows | Where-Object { $_.Cat -eq $cat -and $_.NewStatus -eq 'Open' }).Count
        $f = @($rows | Where-Object { $_.Cat -eq $cat -and $_.Change -eq 'Fixed' }).Count
        if ($o -eq 0 -and $f -eq 0 -and $cat -eq 'CAT ?') { continue }
        [void]$sb.AppendLine(('<tr><td>{0}</td><td>{1}</td><td>{2}</td></tr>' -f $cat, $o, $f))
    }
    [void]$sb.AppendLine('</table>')

    $tableTitle = 'All rules'
    if ($ChangesOnly) { $tableTitle = 'Changed rules' }
    [void]$sb.AppendLine(('<h2>{0} ({1})</h2>' -f $tableTitle, @($reportRows).Count))
    [void]$sb.AppendLine('<input id="filter" placeholder="Filter... (try: Fixed, Still Open, CAT I, V-2532)" onkeyup="flt()">')
    [void]$sb.AppendLine('<table id="t"><thead><tr><th onclick="srt(0)">Change</th><th onclick="srt(1)">Vuln ID</th><th onclick="srt(2)">STIG ID</th><th onclick="srt(3)">CAT</th><th onclick="srt(4)">Old</th><th onclick="srt(5)">New</th><th onclick="srt(6)">Rule Title</th></tr></thead><tbody>')

    $order = @{ 'Regressed' = 0; 'Newly Open' = 1; 'Fixed' = 2; 'Status Changed' = 3; 'Reset to Not Reviewed' = 4; 'New Rule' = 5; 'Still Open' = 6; 'Still Not Reviewed' = 7; 'Removed Rule' = 8; 'Unchanged' = 9; 'Not Re-checked' = 10 }
    $sorted = $reportRows | Sort-Object @{ Expression = { $order[$_.Change] } }, Cat, VulnNum

    foreach ($r in $sorted) {
        $cls = $changeClass[$r.Change]
        if (-not $cls) { $cls = 'info' }
        $noteHtml = ''
        if ($stigSummaries.Count -gt 1) { $noteHtml = '<br><span class="note">' + (ConvertTo-HtmlText $r.Stig) + '</span>' }
        if (-not (Test-Blank $r.Note)) { $noteHtml += '<br><span class="note">' + (ConvertTo-HtmlText $r.Note) + '</span>' }
        [void]$sb.AppendLine(('<tr><td class="nowrap"><span class="tag {0}">{1}</span></td><td class="nowrap">{2}</td><td class="nowrap">{3}</td><td class="nowrap">{4}</td><td class="nowrap">{5}</td><td class="nowrap">{6}</td><td>{7}{8}</td></tr>' -f `
            $cls,
            (ConvertTo-HtmlText $r.Change),
            (ConvertTo-HtmlText $r.VulnNum),
            (ConvertTo-HtmlText $r.RuleVer),
            (ConvertTo-HtmlText $r.Cat),
            (ConvertTo-HtmlText (Format-Status $r.OldStatus)),
            (ConvertTo-HtmlText (Format-Status $r.NewStatus)),
            (ConvertTo-HtmlText $r.Title),
            $noteHtml))
    }

    [void]$sb.AppendLine('</tbody></table>')
    [void]$sb.AppendLine(@'
<script>
function flt(){var q=document.getElementById('filter').value.toLowerCase();
var rs=document.querySelectorAll('#t tbody tr');
for(var i=0;i<rs.length;i++){rs[i].style.display=rs[i].innerText.toLowerCase().indexOf(q)>-1?'':'none';}}
var dir={};
function srt(n){var tb=document.querySelector('#t tbody');
var rs=Array.prototype.slice.call(tb.rows);dir[n]=!dir[n];
rs.sort(function(a,b){var x=a.cells[n].innerText.trim(),y=b.cells[n].innerText.trim();
return (x>y?1:x<y?-1:0)*(dir[n]?1:-1);});
for(var i=0;i<rs.length;i++)tb.appendChild(rs[i]);}
</script>
'@)
    [void]$sb.AppendLine('</body></html>')

    [System.IO.File]::WriteAllText($Report, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
    Write-Host ("  Report     -> {0}" -f $Report) -ForegroundColor Green
}

Write-Host ''
