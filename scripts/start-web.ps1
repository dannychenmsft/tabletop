[CmdletBinding()]
param([switch]$Controllers)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    $toolsRoot = Join-Path $projectRoot '.tools'
    $portableNode = if (Test-Path -LiteralPath $toolsRoot) {
        Get-ChildItem -LiteralPath $toolsRoot -Directory -Filter 'node-*-win-x64' |
            Where-Object {
                (Test-Path -LiteralPath (Join-Path $_.FullName 'node.exe')) -and
                (Test-Path -LiteralPath (Join-Path $_.FullName 'npm.cmd'))
            } |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1
    }
    if (-not $portableNode) { throw 'Node.js 22 or later is required. Install Node.js, then rerun this launcher.' }
    $env:PATH = "$($portableNode.FullName);$env:PATH"
}

Push-Location (Join-Path $projectRoot 'proto-web')
try {
    if (-not (Test-Path -LiteralPath 'node_modules')) {
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
    }
    $viteArgs = @('--host', '127.0.0.1', '--port', '5173', '--strictPort')
    if ($Controllers) { $viteArgs += @('--open', '/?controllers=4') }
    & npm.cmd run dev -- @viteArgs
    if ($LASTEXITCODE -ne 0) { throw 'Web server exited with an error' }
} finally { Pop-Location }
