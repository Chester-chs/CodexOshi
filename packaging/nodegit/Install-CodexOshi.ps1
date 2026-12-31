param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'

try {
    $manifestPath = Join-Path $PSScriptRoot 'release.json'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw 'Invalid release metadata: release.json is missing.' }
    $release = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($release.version -isnot [string] -or $release.version -notmatch '^\d+\.\d+\.\d+\z' -or
        $release.commit -isnot [string] -or $release.commit -notmatch '^[a-fA-F0-9]{40}\z') {
        throw 'Invalid release metadata: expected a version and pinned commit.'
    }
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'CodexOshi requires 64-bit Windows.' }

    $nodeCommand = Get-Command node.exe -ErrorAction Stop
    $nodePath = $nodeCommand.Source
    $nodeVersion = & $nodePath --version
    if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {
        throw 'CodexOshi requires Node.js 24 or later on PATH.'
    }
    $npmCli = Join-Path (Split-Path -Parent $nodePath) 'node_modules\npm\bin\npm-cli.js'
    if (-not (Test-Path -LiteralPath $npmCli -PathType Leaf)) {
        throw 'npm was not found beside Node.js. Install a complete Node.js 24 distribution.'
    }
    $gitPath = (Get-Command git.exe -ErrorAction Stop).Source
    & $gitPath --version | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Git could not start.' }
    Write-Output ('Ready: Node.js ' + $nodeVersion + ', Git, CodexOshi ' + $release.version)
    if ($VerifyOnly) { exit 0 }

    . (Join-Path $PSScriptRoot 'install-support.ps1')
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $parent = [IO.Path]::GetTempPath()
    $stage = Join-Path $parent ('codi-install-' + [guid]::NewGuid().ToString('N'))
    Assert-CodiInstallPath $stage
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    try {
        # Never run a script from an old checkout. Verify the object ID before
        # writing any working tree, then export only tracked release files.
        $clone = Join-Path $stage 'clone'
        $archive = Join-Path $stage 'release.zip'
        $app = Join-Path $stage 'app'
        $tag = 'v' + $release.version
        & $gitPath clone --depth 1 --single-branch --branch $tag --no-checkout 'https://github.com/Chester-chs/CodexOshi.git' $clone
        if ($LASTEXITCODE -ne 0) { throw 'Could not download the CodexOshi release with Git. Rerun setup to retry.' }
        $head = & $gitPath -C $clone rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $head -isnot [string] -or $head -ine $release.commit) { throw 'Downloaded release commit does not match this installer. Installation stopped.' }
        & $gitPath -C $clone archive --format=zip "--output=$archive" $release.commit
        if ($LASTEXITCODE -ne 0) { throw 'Could not export the verified CodexOshi release.' }
        [IO.Compression.ZipFile]::ExtractToDirectory($archive,$app)
        if ((Get-CodiInstallVersion $app).ToString() -ne $release.version) { throw 'Downloaded package version does not match this installer. Installation stopped.' }
        & (Join-Path $app 'scripts\install.ps1') -FromPackage -SystemNode $nodePath
        Write-Output 'CodexOshi installed. Fully quit and reopen Codex, then start a new chat.'
    } finally { Remove-CodiInstallStage $stage $parent }
} catch {
    Write-Error $_
    exit 1
}
