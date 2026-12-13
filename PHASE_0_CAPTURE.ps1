<#
.SYNOPSIS
  Phase 0 read-only evidence capture for Context Intelligence.
  Evidence goals: D4 (closed dependency), D8 (parent / Epic), Jira issue-link
  direction and type literals, Confluence page status/subtype.
.DESCRIPTION
  Run in YOUR terminal, from the repository root. Never run in an agent session.

  Exact command (replace the example keys/ids with your own):
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\PHASE_0_CAPTURE.ps1 -IssueKey PROJ-1,PROJ-2 -PageId 12345,67890

  Requirements:
  - Windows PowerShell 5.1 (powershell.exe). Only PS 5.1 APIs are used.
  - Your own Atlassian API token, set in THIS session only:
      $env:ATLASSIAN_EMAIL = "you@example.com"
      $env:ATLASSIAN_API_TOKEN = "<your api token>"
    Never paste the token into chat, docs or files. The script holds it in
    memory only, to build one Basic auth header. It removes it at the end.
  - Optional (section 1 only): a Forge login in the same terminal
    (`forge login`). Without it, section 1 records only "not_logged_in".

  What it does:
  - GET only against Jira and Confluence REST. It never creates, updates or
    deletes anything. It never deploys, installs or runs `forge lint`.
  - Writes ONLY to .\phase0-evidence\ (created if missing). Review that
    folder before you share anything. Do not commit its raw files.

  Allow-list projection (never a redacted dump of the full object):
  - Every output object is built field by field from the allow-lists in
    ConvertTo-IssueEvidence / ConvertTo-RemoteLinksEvidence /
    ConvertTo-PageEvidence. Unknown properties are never copied.
  - Jira issue (+ each link target): key/id, self host only (never the full
    URL), status name + statusCategory key, issuetype name/id, created,
    updated, labels. Summary and description become present/length/sha256
    triples only (ADF hashed as JSON). Custom fields are inventoried as
    field id + value TYPE + present only (finds the site Epic Link field
    id for D8; no custom field VALUE is ever read).
  - Parent: id/key/self host/issuetype name only.
  - Issue links: id, type id/name/inward label/outward label, direction,
    target key/id/self host, and ONLY if the target carries fields: its
    status name, statusCategory key, updated. This is the D4 evidence.
  - Remote links: id, linkType, deleted, application name/type, and
    relationshipPresent (boolean only - the relationship text is remote
    app free text and is never copied). Never URL, title or summary.
  - Confluence page: id (+ id type), status, subtype, spaceId, parentId,
    parentType, position, createdAt, version number/createdAt/minorEdit.
    Title and body.storage.value become present/length/sha256 triples
    (representation recorded). Never the body or title text.
  - HTTP errors: only the numeric status (or "unavailable"), a general
    category, and the request path. Never the server body or headers.
  - Forge section: only forgeVersion string (first line), loggedIn
    (true/false), and for install/deploy lists only: line count, whether
    key substrings were found, and per-line first-token class. No full
    output, no account/email text is ever saved.

  Integrity rule: if projection fails for a response, NO file for that
  response is written. The log records "projection_failed" instead.
  The written JSON is also self-checked: if it contains a known private
  marker string it is deleted and logged as "integrity_check_failed".

  Query log: capture-log.txt lists every query made and every query
  skipped (invalid key, missing env, missing forge), with no private data.

  What it does NOT prove:
  - Link literals appear only for link types your sample issues have.
    Pick one issue per link kind, both directions if possible.
  - It cannot prove event delivery. Make one normal edit and ask for the
    signal/audit rows afterwards.
  - Absent custom field may mean "no permission", not "does not exist".
  - `forge whoami` proves CLI identity only; it yields no product payloads.

  Limits: at most 50 issues and 50 pages per run (first N kept, logged).
  -SkipForge skips section 1. -OutDir changes the output folder.
  Self-test (offline, synthetic private data, writes to a temp folder):
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\PHASE_0_CAPTURE.ps1 -SelfTest
.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\PHASE_0_CAPTURE.ps1 -IssueKey PROJ-1 -PageId 12345
#>
[CmdletBinding()]
param(
  [string]$Site = "https://one-atlas-xdza.atlassian.net",
  [string[]]$IssueKey = @(),
  [string[]]$PageId = @(),
  [string]$OutDir = "phase0-evidence",
  [switch]$SkipForge,
  [switch]$SelfTest,
  [int]$MaxItems = 50
)
$ErrorActionPreference = "Continue"
$script:Log = New-Object System.Collections.Generic.List[string]
$script:Queries = New-Object System.Collections.Generic.List[string]

function Add-Log([string]$Msg) {
  $line = "{0} {1}" -f (Get-Date -Format o), $Msg
  [void]$script:Log.Add($line)
  Write-Host $Msg
}
function Add-Query([string]$Entry) { [void]$script:Queries.Add($Entry) }

function Get-Sha256Hex([string]$Text) {
  # PS 5.1 safe. Convert.ToHexString and SHA256.HashData are PS7-only.
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { $digest = $sha.ComputeHash($bytes) }
  finally { $sha.Dispose() }
  return (($digest | ForEach-Object { $_.ToString("x2") }) -join "")
}

function Get-TextTriple($Value) {
  # present/length/sha256 only. Never returns the text itself.
  if ($null -eq $Value) { return [pscustomobject]@{ present = $false; length = 0; sha256 = $null } }
  if ($Value -is [string]) {
    return [pscustomobject]@{ present = ($Value.Length -gt 0); length = $Value.Length; sha256 = (Get-Sha256Hex $Value) }
  }
  $json = $Value | ConvertTo-Json -Depth 40 -Compress
  return [pscustomobject]@{ present = $true; length = $json.Length; sha256 = (Get-Sha256Hex $json); nodeType = [string]$Value.type }
}

function Get-Prop($Obj, [string]$Name) {
  if ($null -eq $Obj) { return $null }
  $p = $Obj.PSObject.Properties[$Name]
  if ($null -eq $p) { return $null }
  return $p.Value
}

function Get-HostOf($Url) {
  if ($Url -isnot [string] -or $Url.Length -eq 0) { return $null }
  try { return ([System.Uri]$Url).Host } catch { return $null }
}

function Get-StatusInfo($Status) {
  if ($null -eq $Status) { return $null }
  return [pscustomobject]@{
    name           = Get-Prop $Status "name"
    statusCategory = Get-Prop (Get-Prop $Status "statusCategory") "key"
  }
}

function Get-CustomFieldInventory($Fields) {
  # Field id + value TYPE + present only. Values are never read: D8 needs
  # the site Epic Link field id, never its value.
  $items = @()
  if ($null -eq $Fields) { return $items }
  foreach ($prop in $Fields.PSObject.Properties) {
    if ($prop.Name -like "customfield_*") {
      $v = $prop.Value
      $type = "null"
      if ($null -ne $v) {
        if ($v -is [string]) { $type = "string" }
        elseif ($v -is [System.Array]) { $type = "array" }
        elseif ($v -is [pscustomobject]) { $type = "object" }
        else { $type = $v.GetType().Name }
      }
      $items += [pscustomobject]@{ field = $prop.Name; valueType = $type; present = ($null -ne $v) }
    }
  }
  return $items
}

function ConvertTo-IssueEvidence($Issue) {
  # ALLOW-LIST. Only the properties below can reach the output (D4/D8/links).
  $fields = Get-Prop $Issue "fields"
  if ($null -eq $fields) { throw "issue has no fields object" }
  $parent = Get-Prop $fields "parent"
  $parentInfo = $null
  if ($null -ne $parent) {
    $pf = Get-Prop $parent "fields"
    $parentInfo = [pscustomobject]@{
      id        = Get-Prop $parent "id"
      key       = Get-Prop $parent "key"
      selfHost  = Get-HostOf (Get-Prop $parent "self")
      issueType = Get-Prop (Get-Prop $pf "issuetype") "name"
    }
  }
  $links = @()
  foreach ($raw in @(Get-Prop $fields "issuelinks")) {
    if ($null -eq $raw) { continue }
    $type = Get-Prop $raw "type"
    $outward = Get-Prop $raw "outwardIssue"
    $inward = Get-Prop $raw "inwardIssue"
    $target = $null; $direction = $null
    if ($null -ne $outward) { $target = $outward; $direction = "outward" }
    elseif ($null -ne $inward) { $target = $inward; $direction = "inward" }
    $tFields = Get-Prop $target "fields"
    $links += [pscustomobject]@{
      id                  = Get-Prop $raw "id"
      typeId              = Get-Prop $type "id"
      typeName            = Get-Prop $type "name"
      typeInwardLabel     = Get-Prop $type "inward"
      typeOutwardLabel    = Get-Prop $type "outward"
      direction           = $direction
      targetKey           = Get-Prop $target "key"
      targetId            = Get-Prop $target "id"
      targetSelfHost      = Get-HostOf (Get-Prop $target "self")
      targetFieldsPresent = ($null -ne $tFields)
      targetStatus        = Get-StatusInfo (Get-Prop $tFields "status")
      targetUpdated       = Get-Prop $tFields "updated"
    }
  }
  return [pscustomobject]@{
    key            = Get-Prop $Issue "key"
    id             = Get-Prop $Issue "id"
    selfHost       = Get-HostOf (Get-Prop $Issue "self")
    status         = Get-StatusInfo (Get-Prop $fields "status")
    issueType      = Get-Prop (Get-Prop $fields "issuetype") "name"
    issueTypeId    = Get-Prop (Get-Prop $fields "issuetype") "id"
    created        = Get-Prop $fields "created"
    updated        = Get-Prop $fields "updated"
    labels         = @(Get-Prop $fields "labels")
    summary        = Get-TextTriple (Get-Prop $fields "summary")
    descriptionAdf = Get-TextTriple (Get-Prop $fields "description")
    parent         = $parentInfo
    customFields   = @(Get-CustomFieldInventory $fields)
    issuelinks     = $links
  }
}

function ConvertTo-RemoteLinksEvidence($RemoteLinks) {
  # ALLOW-LIST: id/linkType/deleted + application name/type.
  # relationship is free text from the remote app: presence only, no copy.
  $items = @()
  foreach ($raw in @($RemoteLinks)) {
    if ($null -eq $raw) { continue }
    $app = Get-Prop $raw "application"
    $rel = Get-Prop $raw "relationship"
    $items += [pscustomobject]@{
      id                  = Get-Prop $raw "id"
      linkType            = Get-Prop $raw "linkType"
      relationshipPresent = ($null -ne $rel -and [string]$rel -ne "")
      deleted             = Get-Prop $raw "deleted"
      appName             = Get-Prop $app "name"
      appType             = Get-Prop $app "type"
    }
  }
  return $items
}

function ConvertTo-PageEvidence($Page) {
  # ALLOW-LIST: structural page fields + text triples. No body/title text.
  $version = Get-Prop $Page "version"
  $storage = Get-Prop (Get-Prop $Page "body") "storage"
  $rawId = Get-Prop $Page "id"
  $idType = "null"
  if ($rawId -is [string]) { $idType = "string" }
  elseif ($null -ne $rawId) { $idType = "number" }
  return [pscustomobject]@{
    id               = $rawId
    pageIdType       = $idType
    status           = Get-Prop $Page "status"
    subtype          = Get-Prop $Page "subtype"
    spaceId          = Get-Prop $Page "spaceId"
    parentId         = Get-Prop $Page "parentId"
    parentType       = Get-Prop $Page "parentType"
    position         = Get-Prop $Page "position"
    createdAt        = Get-Prop $Page "createdAt"
    versionNumber    = Get-Prop $version "number"
    versionCreatedAt = Get-Prop $version "createdAt"
    versionMinorEdit = Get-Prop $version "minorEdit"
    title            = Get-TextTriple (Get-Prop $Page "title")
    bodyStorage      = [pscustomobject]@{
      present        = ($null -ne $storage)
      representation = Get-Prop $storage "representation"
      value          = Get-TextTriple (Get-Prop $storage "value")
    }
  }
}

function Test-EvidenceIntegrity([string]$Json, [string[]]$ForbiddenMarkers) {
  # Fail-closed self-check on the serialized output before it hits disk.
  foreach ($m in $ForbiddenMarkers) {
    if ([string]::IsNullOrEmpty($m)) { continue }
    if ($Json.Contains($m)) { return $false }
  }
  return $true
}

function Save-EvidenceJson([string]$Name, $Object, [string]$Dir, [string[]]$ForbiddenMarkers) {
  # Returns $true only if a file was written and integrity-checked.
  $json = $Object | ConvertTo-Json -Depth 30
  if (-not (Test-EvidenceIntegrity $json $ForbiddenMarkers)) {
    Add-Log "INTEGRITY_FAILED $Name (file NOT written)"
    Add-Query "skipped $Name reason=integrity_check_failed"
    return $false
  }
  $path = Join-Path $Dir $Name
  $json | Set-Content -Encoding UTF8 -LiteralPath $path
  Add-Log "OK  $Name"
  return $true
}

function Get-HttpCategory([int]$Code) {
  if ($Code -eq 0) { return "unavailable" }
  if ($Code -eq 401 -or $Code -eq 403) { return "forbidden" }
  if ($Code -eq 404 -or $Code -eq 410) { return "not_found" }
  if ($Code -ge 400 -and $Code -lt 500) { return "client_error" }
  if ($Code -ge 500) { return "server_error" }
  return "other"
}

function Invoke-CaptureGet([string]$Url, [string]$UrlPath, [hashtable]$Headers, [string]$Dir, [string]$Name, [scriptblock]$Project, [string[]]$ForbiddenMarkers) {
  # One GET. Projection or integrity failure writes NO file (fail closed).
  try {
    $resp = Invoke-RestMethod -Uri $Url -Headers $Headers -Method Get -TimeoutSec 60
  } catch {
    $code = 0
    try { if ($null -ne $_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode } } catch { $code = 0 }
    $cat = Get-HttpCategory $code
    Add-Log "HTTP $code ($cat) for $Name"
    Add-Query "GET $UrlPath result=http_error status=$code category=$cat"
    $errObj = [pscustomobject]@{
      error      = "http_error"
      httpStatus = if ($code -eq 0) { $null } else { $code }
      category   = $cat
      path       = $UrlPath
      note       = "Status and category only. No server body or headers saved."
      at         = (Get-Date -Format o)
    }
    [void](Save-EvidenceJson $Name $errObj $Dir $ForbiddenMarkers)
    return
  }
  $projected = $null
  try {
    $projected = & $Project $resp
  } catch {
    Add-Log "PROJECTION_FAILED $Name (file NOT written): $($_.Exception.GetType().Name)"
    Add-Query "skipped $Name reason=projection_failed"
    return
  }
  Add-Query "GET $UrlPath result=ok file=$Name"
  [void](Save-EvidenceJson $Name $projected $Dir $ForbiddenMarkers)
}

function Resolve-RepoRoot {
  # Walk up from the script folder (then cwd) to a folder holding manifest.yml
  # under context-intelligence\ OR manifest.yml at the root. Never assume.
  $candidates = @()
  try { $candidates += $PSScriptRoot } catch { }
  $candidates += (Get-Location).Path
  foreach ($start in $candidates) {
    if ([string]::IsNullOrWhiteSpace($start)) { continue }
    $dir = $start
    for ($i = 0; $i -lt 6; $i++) {
      if ((Test-Path -LiteralPath (Join-Path $dir "context-intelligence\manifest.yml")) -or
          (Test-Path -LiteralPath (Join-Path $dir "manifest.yml"))) {
        return $dir
      }
      $parent = Split-Path -Parent $dir
      if ($parent -eq $dir -or [string]::IsNullOrEmpty($parent)) { break }
      $dir = $parent
    }
  }
  return $null
}

function Get-ForgeStateSummary([string]$RepoRoot) {
  # Saves NO full CLI output. Only: version first line, loggedIn flag,
  # line counts and coarse classes for install/deploy lists.
  $summary = [pscustomobject]@{
    forgeFound    = $false
    forgeVersion  = $null
    loggedIn      = $false
    loginState    = "unknown"
    installLines  = 0
    deployLines   = 0
    installsFound = $false
    deployFound   = $false
    note          = "Counts and presence flags only. No account, email or full CLI output saved."
  }
  $cmd = Get-Command forge -ErrorAction SilentlyContinue
  if ($null -eq $cmd) { $summary.loginState = "forge_not_found"; return $summary }
  $summary.forgeFound = $true
  try {
    $ver = & forge --version 2>&1
    if ($ver) { $summary.forgeVersion = [string]($ver | Select-Object -First 1) }
  } catch { }
  try {
    $who = & forge whoami 2>&1
    $whoText = ($who -join "`n")
    if ($whoText -match "Not logged in") { $summary.loginState = "not_logged_in" }
    elseif ($whoText.Trim().Length -gt 0) { $summary.loggedIn = $true; $summary.loginState = "logged_in" }
    else { $summary.loginState = "unknown" }
  } catch { $summary.loginState = "whoami_error" }

  $appDir = $null
  if ($null -ne $RepoRoot -and (Test-Path -LiteralPath (Join-Path $RepoRoot "context-intelligence"))) {
    $appDir = Join-Path $RepoRoot "context-intelligence"
  } elseif ($null -ne $RepoRoot -and (Test-Path -LiteralPath (Join-Path $RepoRoot "manifest.yml"))) {
    $appDir = $RepoRoot
  }
  if ($summary.loggedIn -and $null -ne $appDir) {
    Push-Location -LiteralPath $appDir
    try {
      try {
        $il = @(& forge install list 2>&1)
        $summary.installLines = $il.Count
        $summary.installsFound = (($il -join "`n") -match "install")
      } catch { $summary.installLines = -1 }
      try {
        $dl = @(& forge deploy list --environment development 2>&1)
        $summary.deployLines = $dl.Count
        $summary.deployFound = (($dl -join "`n") -match "deploy|version")
      } catch { $summary.deployLines = -1 }
    } finally { Pop-Location }
  }
  return $summary
}

function Invoke-SelfTest([string]$OutPath) {
  # Offline tests with synthetic private data in known/unknown props, arrays
  # and nested objects. Asserts no private marker reaches any written file.
  Add-Log "SELFTEST start (offline, synthetic data only)"
  $fail = 0
  $markers = @(
    "PRIVATE-SUMMARY-7f3a", "PRIVATE-DESC-9c1e", "PRIVATE-BODY-4d2b",
    "PRIVATE-TITLE-8a11", "PRIVATE-ACCOUNT-55aa", "PRIVATE-EPICVALUE-31bb",
    "PRIVATE-COMMENT-62cc", "PRIVATE-UNKNOWNDEEP-77dd", "a@private.example",
    "Private Person", "PRIVATE-REMOTE-URL-19ee"
  )
  $issueJson = @'
{"id":"10001","key":"ZZPRIV-1","self":"https://one-atlas-xdza.atlassian.net/rest/api/3/issue/10001",
 "fields":{"summary":"PRIVATE-SUMMARY-7f3a","description":{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"text","text":"PRIVATE-DESC-9c1e"}]}]},
  "status":{"name":"In Progress","statusCategory":{"key":"indeterminate"}},
  "issuetype":{"id":"10000","name":"Story"},"created":"2026-01-01T00:00:00.000+0000","updated":"2026-01-02T00:00:00.000+0000",
  "labels":["ci:needs-spec"],
  "assignee":{"accountId":"PRIVATE-ACCOUNT-55aa","displayName":"Private Person","emailAddress":"a@private.example"},
  "reporter":{"accountId":"PRIVATE-ACCOUNT-55aa"},
  "priority":{"name":"High"},"comment":{"comments":[{"body":"PRIVATE-COMMENT-62cc"}]},
  "customfield_10042":"PRIVATE-EPICVALUE-31bb","customfield_10099":{"value":"PRIVATE-EPICVALUE-31bb","nested":[{"deep":"PRIVATE-UNKNOWNDEEP-77dd"}]},
  "parent":{"id":"10000","key":"ZZPRIV-0","self":"https://one-atlas-xdza.atlassian.net/rest/api/3/issue/10000","fields":{"issuetype":{"name":"Epic"}}},
  "issuelinks":[{"id":"5001","type":{"id":"10000","name":"Blocks","inward":"is blocked by","outward":"blocks"},
    "outwardIssue":{"id":"10002","key":"ZZPRIV-2","self":"https://one-atlas-xdza.atlassian.net/rest/api/3/issue/10002",
      "fields":{"summary":"PRIVATE-SUMMARY-7f3a","status":{"name":"Done","statusCategory":{"key":"done"}},"updated":"2026-01-03T00:00:00.000+0000"}}}],
  "unknownDeepProp":{"arr":[{"x":"PRIVATE-UNKNOWNDEEP-77dd"}]}}}
'@
  $remoteJson = @'
[{"id":"9001","linkType":null,"relationship":"PRIVATE-REMOTE-URL-19ee","deleted":false,
  "application":{"name":"Confluence","type":"com.atlassian.confluence"},
  "object":{"url":"https://one-atlas-xdza.atlassian.net/wiki/PRIVATE-REMOTE-URL-19ee","title":"PRIVATE-TITLE-8a11","summary":"PRIVATE-SUMMARY-7f3a"}}]
'@
  $pageJson = @'
{"id":"424242","status":"current","subtype":"live","title":"PRIVATE-TITLE-8a11","spaceId":"777",
 "parentId":"888","parentType":"space","position":3,"createdAt":"2026-01-01T00:00:00.000Z",
 "authorId":"PRIVATE-ACCOUNT-55aa","ownerId":"PRIVATE-ACCOUNT-55aa",
 "version":{"number":4,"createdAt":"2026-01-02T00:00:00.000Z","minorEdit":false,"message":"PRIVATE-DESC-9c1e"},
 "body":{"storage":{"value":"<p>PRIVATE-BODY-4d2b</p>","representation":"storage"}},
 "_links":{"webui":"/wiki/PRIVATE-REMOTE-URL-19ee"}}
'@
  $issue = $issueJson | ConvertFrom-Json
  $remote = $remoteJson | ConvertFrom-Json
  $page = $pageJson | ConvertFrom-Json

  $cases = @(
    @{ name = "jira-selftest.json"; obj = (ConvertTo-IssueEvidence $issue) },
    @{ name = "jira-selftest-remotelinks.json"; obj = (ConvertTo-RemoteLinksEvidence $remote) },
    @{ name = "confluence-selftest.json"; obj = (ConvertTo-PageEvidence $page) }
  )
  foreach ($c in $cases) {
    $ok = Save-EvidenceJson $c.name $c.obj $OutPath $markers
    if (-not $ok) { Add-Log "SELFTEST FAIL $c.name (not written)"; $fail++ ; continue }
    $content = Get-Content -Raw -LiteralPath (Join-Path $OutPath $c.name)
    $leaked = @()
    foreach ($m in $markers) { if ($content.Contains($m)) { $leaked += $m } }
    if ($leaked.Count -gt 0) { Add-Log "SELFTEST FAIL $c.name leaked: $($leaked -join ',')"; $fail++ }
    else { Add-Log "SELFTEST PASS $c.name (no private marker in file)" }
  }
  # Structural assertions on the projected issue (D4/D8 evidence present).
  $proj = ConvertTo-IssueEvidence $issue
  $checks = @(
    @{ label = "link type literal Blocks"; ok = ($proj.issuelinks[0].typeName -eq "Blocks") },
    @{ label = "link labels inward/outward"; ok = ($proj.issuelinks[0].typeInwardLabel -eq "is blocked by" -and $proj.issuelinks[0].typeOutwardLabel -eq "blocks") },
    @{ label = "link direction outward"; ok = ($proj.issuelinks[0].direction -eq "outward") },
    @{ label = "target statusCategory done"; ok = ($proj.issuelinks[0].targetStatus.statusCategory -eq "done") },
    @{ label = "parent key captured"; ok = ($proj.parent.key -eq "ZZPRIV-0") },
    @{ label = "epic field id inventoried, value absent"; ok = (@($proj.customFields | Where-Object { $_.field -eq "customfield_10042" }).Count -eq 1) },
    @{ label = "summary is triple only"; ok = ($null -ne $proj.summary.sha256 -and $proj.summary.length -gt 0) }
  )
  foreach ($ch in $checks) {
    if ($ch.ok) { Add-Log "SELFTEST PASS check: $($ch.label)" }
    else { Add-Log "SELFTEST FAIL check: $($ch.label)"; $fail++ }
  }
  # Integrity gate: a poisoned object must be refused.
  $poison = [pscustomobject]@{ note = "PRIVATE-SUMMARY-7f3a" }
  $refused = -not (Save-EvidenceJson "poison.json" $poison $OutPath $markers)
  if ($refused -and -not (Test-Path -LiteralPath (Join-Path $OutPath "poison.json"))) {
    Add-Log "SELFTEST PASS integrity gate refuses poisoned JSON"
  } else { Add-Log "SELFTEST FAIL integrity gate"; $fail++ }
  # PS7-only API guard.
  $selfText = Get-Content -Raw -LiteralPath $PSCommandPath
  if ($selfText -match "ToHexString" -or $selfText -match "HashData\(") {
    # (mentions in comments are fine; only code calls count - recheck loosely)
    if ($selfText -match "\[Convert\]::ToHexString|\.HashData\(") { Add-Log "SELFTEST FAIL PS7-only API present"; $fail++ }
  }
  if ($fail -eq 0) { Add-Log "SELFTEST RESULT: PASS (all checks)"; return 0 }
  Add-Log "SELFTEST RESULT: FAIL ($fail failure(s))"
  return 1
}

# --- Main ---
$OutPath = $OutDir
if (-not [System.IO.Path]::IsPathRooted($OutPath)) { $OutPath = Join-Path (Get-Location).Path $OutDir }
New-Item -ItemType Directory -Force -Path $OutPath | Out-Null
Add-Log "Phase 0 capture. Output folder: $OutPath"
Add-Log "Read-only: GET requests only. No deploy, no install, no forge lint."

$exitCode = 0
if ($SelfTest) {
  $exitCode = Invoke-SelfTest $OutPath
  $script:Log | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $OutPath "capture-log.txt")
  exit $exitCode
}

if ($IssueKey.Count -gt $MaxItems) {
  Add-Log "NOTE: only first $MaxItems issue keys read."
  Add-Query "skipped issue_keys beyond_max_items count=$($IssueKey.Count - $MaxItems)"
  $IssueKey = $IssueKey[0..($MaxItems - 1)]
}
if ($PageId.Count -gt $MaxItems) {
  Add-Log "NOTE: only first $MaxItems page ids read."
  Add-Query "skipped page_ids beyond_max_items count=$($PageId.Count - $MaxItems)"
  $PageId = $PageId[0..($MaxItems - 1)]
}

$repoRoot = Resolve-RepoRoot
if ($null -eq $repoRoot) {
  Add-Log "NOTE: repo root not detected (no manifest.yml found upward). Forge section will use cwd only."
  Add-Query "skipped repo_root_detection reason=manifest_not_found"
} else {
  Add-Log "Repo root: $repoRoot"
}

# --- 1. Forge state summary (counts/flags only; no lint) ---
if (-not $SkipForge) {
  Add-Query "forge_state requested=yes"
  try {
    $forgeSummary = Get-ForgeStateSummary $repoRoot
    [void](Save-EvidenceJson "forge-state.json" $forgeSummary $OutPath @())
    Add-Query "forge_state result=ok loginState=$($forgeSummary.loginState)"
  } catch {
    Add-Log "Forge section skipped (error category only): $($_.Exception.GetType().Name)"
    Add-Query "skipped forge_state reason=error"
  }
} else {
  Add-Log "SKIP Forge section (-SkipForge)."
  Add-Query "skipped forge_state reason=skip_flag"
}

# --- 2. Jira + Confluence reads (GET only) ---
if ([string]::IsNullOrWhiteSpace($env:ATLASSIAN_EMAIL) -or [string]::IsNullOrWhiteSpace($env:ATLASSIAN_API_TOKEN)) {
  Add-Log "SKIP REST reads: set ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN in this session first (see header)."
  Add-Query "skipped rest_reads reason=missing_env"
} else {
  $pair = "{0}:{1}" -f $env:ATLASSIAN_EMAIL, $env:ATLASSIAN_API_TOKEN
  $headers = @{
    Authorization = "Basic " + [Convert]::ToBase64String([System.Text.Encoding]::ASCII.GetBytes($pair))
    Accept = "application/json"
  }
  $pair = $null
  # Markers used only by the fail-closed integrity check (never written).
  $forbidden = @($env:ATLASSIAN_API_TOKEN)
  try {
    $siteBase = $Site.TrimEnd("/")
    $fields = "summary,description,status,issuetype,labels,issuelinks,parent,created,updated"
    $fieldsEnc = [System.Uri]::EscapeDataString($fields)
    foreach ($k in $IssueKey) {
      $key = ([string]$k).Trim().ToUpperInvariant()
      if ($key -notmatch "^[A-Z][A-Z0-9_]+-\d+$") {
        Add-Log "SKIP invalid issue key format (value not logged)"
        Add-Query "skipped issue reason=invalid_key_format"
        continue
      }
      $keyEnc = [System.Uri]::EscapeDataString($key)
      Add-Log "GET issue $key"
      $url = "{0}/rest/api/3/issue/{1}?fields={2}" -f $siteBase, $keyEnc, $fieldsEnc
      Invoke-CaptureGet $url "/rest/api/3/issue/$key" $headers $OutPath ("jira-{0}.json" -f $key) { param($resp) ConvertTo-IssueEvidence $resp } $forbidden
      Add-Log "GET remote links for $key"
      $rlUrl = "{0}/rest/api/3/issue/{1}/remotelinks" -f $siteBase, $keyEnc
      Invoke-CaptureGet $rlUrl "/rest/api/3/issue/$key/remotelinks" $headers $OutPath ("jira-{0}-remotelinks.json" -f $key) { param($resp) ConvertTo-RemoteLinksEvidence $resp } $forbidden
    }
    foreach ($rawId in $PageId) {
      $id = ([string]$rawId).Trim()
      if ($id -notmatch "^\d{1,20}$") {
        Add-Log "SKIP invalid page id format (value not logged)"
        Add-Query "skipped page reason=invalid_id_format"
        continue
      }
      $idEnc = [System.Uri]::EscapeDataString($id)
      Add-Log "GET page $id"
      $bodyFmt = [System.Uri]::EscapeDataString("storage")
      $url = "{0}/wiki/api/v2/pages/{1}?body-format={2}" -f $siteBase, $idEnc, $bodyFmt
      Invoke-CaptureGet $url "/wiki/api/v2/pages/$id" $headers $OutPath ("confluence-{0}.json" -f $id) { param($resp) ConvertTo-PageEvidence $resp } $forbidden
    }
  } finally {
    $headers = $null
    Remove-Item Env:ATLASSIAN_API_TOKEN -ErrorAction SilentlyContinue
    Add-Log "Credentials cleared from this session (ATLASSIAN_API_TOKEN removed). Re-set it for the next run."
  }
}

$script:Queries | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $OutPath "capture-queries.txt")
$script:Log | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $OutPath "capture-log.txt")
Add-Log "Done. Review $OutPath before sharing. Do not commit raw files from it."
exit 0
