param(
    [Parameter(Mandatory)][string]$Bundle,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256,
    [Parameter(Mandatory)][string]$HomeRepo,
    [string]$Worktree,
    [string]$ReportDirectory,
    [string]$Engine,
    [string]$Serial,
    [switch]$Offline,
    [switch]$Install
)

$ErrorActionPreference = 'Stop'
function Invoke-Checked([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable failed with exit code $LASTEXITCODE." }
}

$bundlePath = (Resolve-Path -LiteralPath $Bundle).Path
if ((Get-FileHash -LiteralPath $bundlePath -Algorithm SHA256).Hash -ne $Sha256) { throw 'Bundle SHA-256 mismatch.' }
$repo = Invoke-Checked git @('-C', (Resolve-Path -LiteralPath $HomeRepo).Path, 'rev-parse', '--show-toplevel')
$repo = [IO.Path]::GetFullPath($repo)
$head = Invoke-Checked git @('-C', $repo, 'rev-parse', 'HEAD')
Invoke-Checked git @('-C', $repo, 'bundle', 'verify', $bundlePath)
$source = 'refs/heads/codex/beta112-120-native-cinema'
$ref = 'refs/heads/import/beta131-140-cloud'
Invoke-Checked git @('-C', $repo, 'fetch', '--no-tags', $bundlePath, "${source}:$ref")
$candidate = Invoke-Checked git @('-C', $repo, 'rev-parse', $ref)
Invoke-Checked git @('-C', $repo, 'merge-base', '--is-ancestor', 'fc49365100d38dd289221197ea4c47de4ad03b90', $candidate)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
if (!$ReportDirectory) { $ReportDirectory = Join-Path (Split-Path $repo) "watchlist-report-$stamp" }
$ReportDirectory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ReportDirectory)
if (Test-Path -LiteralPath $ReportDirectory) { throw 'Choose a new report directory.' }
$null = New-Item -ItemType Directory -Path $ReportDirectory
$integration = Join-Path $ReportDirectory 'integration.txt'
@("Home HEAD $head", "Imported HEAD $candidate", "Bundle SHA-256 $Sha256", 'Home status:') | Set-Content -Encoding UTF8 $integration
Invoke-Checked git @('--no-optional-locks', '-C', $repo, 'status', '--short', '--branch') | Add-Content -Encoding UTF8 $integration
Invoke-Checked git @('-C', $repo, 'log', '--left-right', '--oneline', "$head...$candidate") | Add-Content -Encoding UTF8 $integration
$base = Invoke-Checked git @('-C', $repo, 'merge-base', $head, $candidate)
$incoming = @(Invoke-Checked git @('-C', $repo, 'diff', '--name-only', $base, $candidate))
$local = @(Invoke-Checked git @('-C', $repo, 'diff', '--name-only', 'HEAD')) +
    @(Invoke-Checked git @('-C', $repo, 'ls-files', '--others', '--exclude-standard'))
$overlap = @($local | Where-Object { $incoming -contains $_ } | Sort-Object -Unique)
@('Uncommitted paths overlapping incoming changes:', $overlap) | Add-Content -Encoding UTF8 $integration
if ($overlap.Count) { Write-Warning "Local uncommitted changes overlap incoming paths. See $integration." }
# Test committed history while preserving staged, unstaged and untracked changes.
& git -C $repo merge-tree --write-tree $head $candidate | Add-Content -Encoding UTF8 $integration
$mergeResult = $LASTEXITCODE
if ($mergeResult -gt 1) { throw "Git merge preview failed. See $integration. Git 2.38+ is required." }
"Committed merge preview exit code $mergeResult (1 means conflicts)" | Add-Content -Encoding UTF8 $integration
if ($mergeResult -eq 1) { Write-Warning "Committed history conflicts are listed in $integration. Acceptance uses the isolated imported commit." }
if (!$Worktree) { $Worktree = Join-Path (Split-Path $repo) "watchlist-beta131-140-$($candidate.Substring(0,7))" }
$tree = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Worktree)
if (Test-Path -LiteralPath $tree) {
    $treeHead = Invoke-Checked git @('-C', $tree, 'rev-parse', 'HEAD')
    $dirty = Invoke-Checked git @('-C', $tree, 'status', '--porcelain')
    if ($treeHead -ne $candidate -or $dirty -or $tree -eq $repo) { throw 'Choose a separate, clean worktree for the imported commit.' }
} else {
    Invoke-Checked git @('-C', $repo, 'worktree', 'add', '--detach', $tree, $candidate)
}
if (!$Engine) {
    Write-Output "Import ready at $tree. Integration report: $integration"
    return
}
$enginePath = (Resolve-Path -LiteralPath $Engine).Path
$sdk = $env:ANDROID_HOME
if (!$sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (!$sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (!$env:JAVA_HOME) { throw 'Set JAVA_HOME to JDK 17 or 21 for the SDK tools.' }
$env:PATH = (Join-Path $env:JAVA_HOME 'bin') + [IO.Path]::PathSeparator + $env:PATH
$sdkTools = Join-Path $sdk 'build-tools\35.0.0'
$adb = Join-Path $sdk 'platform-tools\adb.exe'
$buildArgs = @('-B', (Join-Path $tree 'android\build_native.py'), '--acceptance', '--torrserver', $enginePath)
if ($Offline) { $buildArgs += '--offline' }
Invoke-Checked python $buildArgs | Tee-Object -FilePath (Join-Path $ReportDirectory 'android-build.txt')
$apkDir = Join-Path $tree 'android\app\build\outputs\apk\acceptance'
$testArgs = @('-B', (Join-Path $tree 'tools\check_xiaomi_embedded.py'), '--adb', $adb,
    '--aapt', (Join-Path $sdkTools 'aapt.exe'), '--apksigner', (Join-Path $sdkTools 'apksigner.bat'),
    '--apk', (Join-Path $apkDir 'watchlist-acceptance.apk'), '--test-apk', (Join-Path $apkDir 'watchlist-acceptance-test.apk'),
    '--verify-upgrade', '--suite', 'full', '--report', (Join-Path $ReportDirectory 'xiaomi.txt'))
if ($Serial) { $testArgs += @('--serial', $Serial) }
if (!$Install) { $testArgs += '--preflight-only' }
Invoke-Checked python $testArgs
Write-Output "Reports: $ReportDirectory"
