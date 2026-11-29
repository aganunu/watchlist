param(
    [Parameter(Mandatory)][string]$StagingCheckout,
    [switch]$Publish
)

$ErrorActionPreference = 'Stop'
$source = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stage = (Resolve-Path -LiteralPath $StagingCheckout).Path
function Invoke-Git([string]$Directory, [string[]]$Arguments) {
    $result = & git -C $Directory @Arguments
    if ($LASTEXITCODE) { throw "Git operation failed in the selected checkout." }
    $result
}

if ($stage -eq $source -or $stage.StartsWith($source + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Use a separate checkout of aganunu/watchlist-staging.'
}
$expected = 'https://github.com/aganunu/watchlist-staging.git'
if ((Invoke-Git $stage @('remote','get-url','--push','origin')) -ne $expected) { throw 'Unexpected staging push remote.' }
if ((Invoke-Git $stage @('branch','--show-current')) -ne 'main') { throw 'Select main in the staging checkout.' }
if ((Invoke-Git $source @('status','--porcelain')) -or (Invoke-Git $stage @('status','--porcelain'))) {
    throw 'Both checkouts must be clean to build or publish.'
}
$head = Invoke-Git $source @('rev-parse','HEAD')
if (-not (Test-Path -LiteralPath (Join-Path $stage 'staging-base.js') -PathType Leaf)) { throw 'Missing staging-only base fixture.' }
$out = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString('N') + '-watchlist-staging')
$env:WATCHLIST_STAGING_SOURCE_REF = $head
& node (Join-Path $PSScriptRoot 'build_staging.cjs') $out
if ($LASTEXITCODE) { throw 'Staging build failed.' }
Write-Host "Built staging from $head in $out"
if (-not $Publish) { return }

Invoke-Git $stage @('fetch','origin','main')
if ((Invoke-Git $stage @('rev-parse','HEAD')) -ne (Invoke-Git $stage @('rev-parse','origin/main'))) {
    throw 'The staging checkout is not synchronized with its remote.'
}
$files = @('index.html','sw.js','manifest.webmanifest','icon-180.png','icon-512.png','qrcode-generator-1.4.4.js','v6-beta15.html')
foreach ($file in $files) {
    Copy-Item -LiteralPath (Join-Path $out $file) -Destination (Join-Path $stage $file)
}
Invoke-Git $stage (@('add','--') + $files)
Invoke-Git $stage @('diff','--cached','--check')
if (-not (Invoke-Git $stage @('diff','--cached','--name-only'))) {
    Write-Host 'Staging already contains this build.'
    return
}
$authorName = Invoke-Git $source @('show','-s','--format=%an',$head)
$authorEmail = Invoke-Git $source @('show','-s','--format=%ae',$head)
Invoke-Git $stage @('-c',"user.name=$authorName",'-c',"user.email=$authorEmail",'commit','-m',"deploy staging from $head")
Invoke-Git $stage @('push','origin','refs/heads/main:refs/heads/main')
