[CmdletBinding()]
param(
    [switch]$SkipBrowser,
    [switch]$Android,
    [switch]$Postgrest,
    [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
$node = (Get-Command node.exe -ErrorAction Stop).Source

function Invoke-Check([string]$Tool, [string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Tool $($Arguments -join ' ') failed with exit code $LASTEXITCODE"
    }
}

Push-Location $root
try {
    if (-not $SkipInstall) {
        Invoke-Check $npm @('ci','--ignore-scripts','--no-audit','--no-fund')
    }
    foreach ($script in @('sw.js','tests/static-regression.test.cjs','tests/browser-regression.cjs')) {
        Invoke-Check $node @('--check',$script)
    }
    Invoke-Check $npm @('run','test:node')
    Invoke-Check $npm @('run','test:python')
    if (-not $SkipBrowser) { Invoke-Check $npm @('run','test:browser') }
    if ($Android) { Invoke-Check $npm @('run','test:android') }
    if ($Postgrest) { Invoke-Check $npm @('run','test:postgrest') }
    Write-Host 'All requested checks passed.'
}
finally {
    Pop-Location
}
