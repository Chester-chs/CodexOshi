param([Parameter(Mandatory=$true)][string]$PayloadRoot,[switch]$VerifyOnly)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$payload=[IO.Path]::GetFullPath($PayloadRoot)
$app=Join-Path $payload 'app'
$nodeZip=Join-Path $payload 'node-v24.19.0-win-x64.zip'
$expectedNodeHash='57f71ab3652e797d84acddc79c81cc9ff1c6ddb2a1974cdb83f00fee9bff4c73'
foreach($file in @((Join-Path $app 'package.json'),(Join-Path $app 'scripts\install.ps1'),(Join-Path $app 'scripts\install-support.ps1'),(Join-Path $app 'scripts\common.ps1'),(Join-Path $app '.codex-plugin\plugin.json'),$nodeZip)) {
    if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Installation package is incomplete: $file"}
}
$stream=[IO.File]::OpenRead($nodeZip)
try {
    $sha=[Security.Cryptography.SHA256]::Create()
    try { $nodeHash=([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
} finally { $stream.Dispose() }
if($nodeHash -ne $expectedNodeHash){throw 'Bundled Node.js archive failed SHA-256 verification.'}
. (Join-Path $PSScriptRoot 'install-support.ps1')
$version=Get-CodiInstallVersion $app
if($VerifyOnly){Write-Output ('Package verified: CodexOshi '+$version+'; official Node.js v24.19.0 checksum matches.');return}
if([Environment]::Is64BitOperatingSystem -ne $true){throw 'CodexOshi requires 64-bit Windows.'}
$extract=Join-Path $payload ('codi-node-'+[guid]::NewGuid().ToString('N').Substring(0,12))
try {
    [IO.Compression.ZipFile]::ExtractToDirectory($nodeZip,$extract)
    $extractedRoot=Join-Path $extract 'node-v24.19.0-win-x64'
    $node=Join-Path $extractedRoot 'node.exe'
    $npm=Join-Path $extractedRoot 'node_modules\npm\bin\npm-cli.js'
    if(-not(Test-Path -LiteralPath $node -PathType Leaf) -or -not(Test-Path -LiteralPath $npm -PathType Leaf)){throw 'Bundled Node.js archive is incomplete.'}
    if((& $node --version) -ne 'v24.19.0' -or $LASTEXITCODE){throw 'Bundled Node.js cannot run on this computer.'}
    Write-Output 'Installing CodexOshi. Electron will be downloaded; this can take several minutes.'
    & (Join-Path $app 'scripts\install.ps1') -FromPackage -BundledNodeRoot $extractedRoot
    Write-Output 'CodexOshi installed. Fully quit and reopen Codex, then start a new chat.'
} finally { Remove-CodiInstallStage $extract $payload }
