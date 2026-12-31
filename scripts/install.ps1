param([switch]$NoStartup,[switch]$NoStart,[switch]$FromPackage,[string]$BundledNodeRoot,[string]$SystemNode)
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'install-support.ps1')

function Install-CodiRegistration([string]$Root,[string]$Node) {
    $market=$context.Market
    $marketPath=$context.MarketPath
    $registration=$context.StableRoot
    $relative='./plugins/codex-quota-widget'
    if ($Root -ine $registration) {
        # A local marketplace source must live beneath the profile, even when
        # CODEX_HOME (and the active release) is on a different volume.
        $existing=@($market.plugins | Where-Object name -eq 'codex-quota-widget')
        if ($existing.Count -and $existing[0].source.path -ne $relative) {
            $candidate=Join-Path $env:USERPROFILE $existing[0].source.path.Substring(2)
            if (Test-CodiInstallCopy $Root $candidate) {
                $relative=$existing[0].source.path
                $registration=$candidate
            }
        }
        if ($registration -ieq $context.StableRoot) {
            $relative='./plugins/codex-quota-widget-managed/'+[guid]::NewGuid().ToString('N')
            $registration=Join-Path $env:USERPROFILE $relative.Substring(2)
            Copy-CodiInstallTree $Root $registration
        }
    }
    $entry=[pscustomobject]@{name='codex-quota-widget';source=@{source='local';path=$relative};policy=@{installation='AVAILABLE';authentication='ON_INSTALL'};category='Productivity'}
    $market.plugins=@($market.plugins | Where-Object name -ne 'codex-quota-widget')+@($entry)
    $previous=$null
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($marketPath)) | Out-Null
    if ([IO.File]::Exists($marketPath) -ne ($null -ne $context.MarketText) -or
        ($null -ne $context.MarketText -and [IO.File]::ReadAllText($marketPath) -cne $context.MarketText)) {
        throw 'The Codex marketplace changed. Rerun setup to preserve the latest changes.'
    }
    if ([IO.File]::Exists($marketPath)) {
        $previous=[IO.File]::ReadAllBytes($marketPath)
        [IO.File]::WriteAllBytes((Join-Path $DataRoot ('marketplace-backup-'+[guid]::NewGuid().ToString('N')+'.json')),$previous)
    }
    $mcp=Join-Path $registration '.mcp.json'
    $originalMcp=[IO.File]::ReadAllBytes($mcp)
    $temporaryMcp=@{mcpServers=@{'codex-quota-widget'=@{command=$Node;cwd=$registration;args=@('runtime/mcp.cjs');startup_timeout_sec=10}}} | ConvertTo-Json -Depth 10
    $originalPath=$env:PATH
    $marketJson=($market | ConvertTo-Json -Depth 100)
    $registered=$false
    $pendingText=$null
    Write-CodiBytesAtomic $marketPath $Utf8.GetBytes($marketJson)
    try {
        # A successful plugin add must remain removable even if later steps
        # fail. Publish a first receipt without replacing a concurrent one.
        if (-not $context.Receipt) {
            $pending=[pscustomobject]@{sourceRoot=$context.StableRoot;marketplace=$market.name;installedAt=[DateTime]::UtcNow.ToString('o');setupIncomplete=$true}
            if ($Root -ine $context.StableRoot) { $pending | Add-Member -NotePropertyName activeRoot -NotePropertyValue $Root }
            $pendingFile=Join-Path $stage 'registration.json'
            $json=$pending | ConvertTo-Json
            [IO.File]::WriteAllText($pendingFile,$json,$Utf8)
            [IO.File]::Move($pendingFile,$context.ReceiptPath)
            $pendingText=$json
            $context.ReceiptText=$json
        }
        try {
            # Codex validates MCP while registering. Keep local absolute paths
            # out of the shareable source template, including on CLI failure.
            Write-CodiBytesAtomic $mcp $Utf8.GetBytes($temporaryMcp)
            $env:PATH=[IO.Path]::GetDirectoryName($Node)+';'+$originalPath
            & $codex plugin add ('codex-quota-widget@'+$market.name) --json
            if ($LASTEXITCODE) { throw 'Codex plugin installation failed. Close Codex fully and rerun setup.' }
            $registered=$true
        } finally {
            $env:PATH=$originalPath
            if ([IO.File]::Exists($mcp) -and [IO.File]::ReadAllText($mcp) -ceq $temporaryMcp) {
                Write-CodiBytesAtomic $mcp $originalMcp
            }
        }
    } catch {
        if ($registered) { throw }
        # Do not undo parallel changes made by Codex or another installer.
        if ($pendingText -and [IO.File]::Exists($context.ReceiptPath) -and [IO.File]::ReadAllText($context.ReceiptPath) -ceq $pendingText) {
            [IO.File]::Move($context.ReceiptPath,$pendingFile)
        }
        if ([IO.File]::Exists($marketPath) -and [IO.File]::ReadAllText($marketPath) -ceq $marketJson) {
            if ($null -ne $previous) { Write-CodiBytesAtomic $marketPath $previous }
            else { [IO.File]::Delete($marketPath) }
        }
        throw
    }
    $cacheRoot=$context.CacheRoot
    Assert-CodiInstallTree $cacheRoot
    if (-not [IO.Directory]::Exists($cacheRoot)) { throw 'Codex plugin cache was not created.' }
    Write-JsonAtomic (Join-Path $cacheRoot '.mcp.json') @{mcpServers=@{'codex-quota-widget'=@{command=$Node;cwd=$cacheRoot;args=@('runtime/mcp.cjs');startup_timeout_sec=10}}}
}

function Install-CodiRuntime([string]$Root,[string]$Node,[string]$Runtime) {
    $npmCli=Join-Path ([IO.Path]::GetDirectoryName($Node)) 'node_modules\npm\bin\npm-cli.js'
    if (-not [IO.File]::Exists($npmCli)) { throw 'npm was not found beside Node.js.' }
    $nodeVersion=& $Node --version
    if ($LASTEXITCODE -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) { throw 'CodexOshi requires Node.js 24 or later.' }
    [IO.Directory]::CreateDirectory($Runtime) | Out-Null
    Copy-Item -LiteralPath (Join-Path $Root 'package.json'),(Join-Path $Root 'package-lock.json') -Destination $Runtime
    Push-Location -LiteralPath $Runtime
    try {
        & $Node $npmCli --prefix $Runtime --cache (Join-Path $DataRoot 'npm-cache') ci --ignore-scripts --include=dev --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'Runtime dependency installation failed. Rerun setup to retry.' }
        & $Node (Join-Path $Runtime 'node_modules\electron\install.js')
        if ($LASTEXITCODE -or -not [IO.File]::Exists((Join-Path $Runtime 'node_modules\electron\dist\electron.exe'))) { throw 'Electron download failed. Rerun setup to retry.' }
    } finally { Pop-Location }
    Assert-CodiInstallTree $Runtime
}

$context=Get-CodiInstallContext
$stable=$context.StableRoot
if (-not $FromPackage -and (Get-CodiFullPath $SourceRoot) -ine (Get-CodiFullPath $stable)) { throw 'Install only from the stable source directory: ~/plugins/codex-quota-widget' }
$version=Get-CodiInstallVersion $SourceRoot
$packageVersion=if ($FromPackage -and $SourceRoot -ine $stable -and [IO.Path]::GetFileName($SourceRoot) -eq 'app' -and ($SystemNode -or $BundledNodeRoot)) { $version }
if ($FromPackage) {
    Assert-CodiInstallTree $SourceRoot
    if (Test-Path -LiteralPath $stable) {
        $existingVersion=Get-CodiInstallVersion $stable
        Assert-CodiInstallPath (Join-Path $stable '.git')
        foreach ($folder in @('scripts','desktop','runtime','.codex-plugin')) { Assert-CodiInstallTree (Join-Path $stable $folder) }
        if ($existingVersion -gt $version) { throw 'The existing source is newer. Use the latest CodexOshi installer.' }
    }
}
$effective=$SourceRoot
if ($context.ActiveRoot) {
    $activeVersion=if ($packageVersion) { Get-CodiManagedVersion $context.ActiveRoot } else { Get-CodiInstallVersion $context.ActiveRoot }
    if ($FromPackage -and $activeVersion -gt $version) { throw 'The active release is newer. Use the latest CodexOshi installer.' }
    if (-not $FromPackage -and $activeVersion -ge $version) {
        Assert-CodiInstallTree $context.ActiveRoot
        $effective=$context.ActiveRoot
    }
}
$portable=Join-Path $DataRoot 'node-runtime'
$runtime=Join-Path $DataRoot 'desktop-runtime'
foreach ($name in @('node-runtime','desktop-runtime','native','npm-cache')) { Assert-CodiInstallTree (Join-Path $DataRoot $name) }
if ([IO.Directory]::Exists($runtime) -and [IO.Directory]::GetFileSystemEntries($runtime).Length) {
    $currentPackage=Join-Path $runtime 'package.json'
    $metadata=if ([IO.File]::Exists($currentPackage)) { Get-Content -LiteralPath $currentPackage -Raw -Encoding UTF8 | ConvertFrom-Json }
    if ($metadata.name -isnot [string] -or $metadata.name -cne 'codex-quota-widget') {
        throw 'Unrecognized desktop-runtime directory. It was left untouched.'
    }
}
if ($BundledNodeRoot) {
    Assert-CodiInstallTree $BundledNodeRoot
    if ([IO.Directory]::Exists($portable) -and -not (Test-CodiInstallCopy $BundledNodeRoot $portable)) {
        throw 'Existing Node runtime differs from the verified package. It was left untouched.'
    }
    $node=Join-Path $BundledNodeRoot 'node.exe'
} elseif ($SystemNode) { $node=$SystemNode }
elseif ([IO.File]::Exists((Join-Path $portable 'node.exe'))) { $node=Join-Path $portable 'node.exe' }
else { $node=(Get-Command node.exe -ErrorAction Stop).Source }
$codex=Get-CodexExecutable
$lock=Enter-CodiInstallLock
$stage=Join-Path $DataRoot ('codi-install-'+[guid]::NewGuid().ToString('N'))
try {
    $repair=Get-CodiInstallRecovery $context $packageVersion
    # Do not touch working code, startup, or the installed runtime until the
    # slow, failure-prone network and dependency steps have succeeded.
    $prepared=Join-Path $stage 'runtime'
    Install-CodiRuntime $effective $node $prepared
    $launcher=Build-Launcher -Root $effective -DataDirectory $DataRoot
    if ($FromPackage) {
        if (-not [IO.Directory]::Exists($stable)) { Copy-CodiInstallTree $SourceRoot $stable }
        $effective=$stable
        if ($context.ActiveRoot -and (Test-CodiInstallCopy $SourceRoot $context.ActiveRoot)) {
            $effective=$context.ActiveRoot
        } elseif ($context.ActiveRoot -or [IO.Directory]::Exists((Join-Path $stable '.git')) -or -not (Test-CodiInstallCopy $SourceRoot $stable)) {
            # Never run or patch a previous checkout. An older or locally
            # modified tree stays available for the user and their Git tools.
            $effective=Join-Path $DataRoot ('releases\'+$version+'-setup-'+[guid]::NewGuid().ToString('N'))
            Copy-CodiInstallTree $SourceRoot $effective
        }
    }
    if ($BundledNodeRoot) {
        if (-not [IO.Directory]::Exists($portable)) {
            $extract=[IO.Path]::GetDirectoryName($BundledNodeRoot)
            if ($FromPackage -and [IO.Path]::GetDirectoryName($extract) -ieq [IO.Path]::GetDirectoryName($SourceRoot) -and
                [IO.Path]::GetFileName($extract) -match '^codi-node-[a-f0-9]{12}\z' -and
                [IO.Path]::GetFileName($BundledNodeRoot) -eq 'node-v24.19.0-win-x64' -and
                [IO.Path]::GetPathRoot($portable) -ieq [IO.Path]::GetPathRoot($BundledNodeRoot)) {
                Assert-CodiInstallPath $portable
                [IO.Directory]::Move($BundledNodeRoot,$portable)
            } else { Copy-CodiInstallTree $BundledNodeRoot $portable }
        }
        $node=Join-Path $portable 'node.exe'
    }
    $context=Get-CodiCurrentContext $context
    if ((Get-CodiInstallRecovery $context $packageVersion).Identity -cne $repair.Identity) { throw 'Update changed during setup.' }
    $monitor=Get-CodiRunningMonitor $context
    $previousReceipt=if ($context.Receipt) { [IO.File]::ReadAllBytes($context.ReceiptPath) }
    $enabledPath=Join-Path $DataRoot 'enabled.json'
    $previousEnabled=if ([IO.File]::Exists($enabledPath)) { [IO.File]::ReadAllBytes($enabledPath) }
    $replaceRuntime=-not (Test-CodiInstallCopy $prepared $runtime)
    Install-CodiRegistration $effective $node
    if (-not $previousReceipt) { $previousReceipt=$Utf8.GetBytes($context.ReceiptText) }
    $backup=Join-Path $DataRoot ('desktop-runtime-backup-'+[guid]::NewGuid().ToString('N'))
    $moved=@{};$stopped=$false;$swapped=$false;$written=$false
    try {
        & (Join-Path $PSScriptRoot 'stop.ps1')
        $stopped=$true
        $context=Get-CodiCurrentContext $context
        if ((Get-CodiInstallRecovery $context $packageVersion).Identity -cne $repair.Identity) { throw 'Update changed during setup.' }
        if ($replaceRuntime) {
            if ([IO.Directory]::Exists($runtime)) { [IO.Directory]::Move($runtime,$backup) }
            [IO.Directory]::Move($prepared,$runtime)
            $swapped=$true
        }
        if ($repair) {
            $archive=Join-Path $repair.Job ('setup-recovery-'+[guid]::NewGuid().ToString('N'))
            Assert-CodiInstallPath $archive
            [IO.Directory]::CreateDirectory($archive) | Out-Null
            foreach ($file in $repair.Files) {
                $saved=Join-Path $archive ([IO.Path]::GetFileName($file))
                [IO.File]::Move($file,$saved)
                $moved[$file]=$saved
            }
        }
        $receipt=$context.Receipt
        $receipt.PSObject.Properties.Remove('setupIncomplete')
        if ($effective -ine $stable) { $receipt | Add-Member -NotePropertyName activeRoot -NotePropertyValue $effective -Force }
        else { $receipt.PSObject.Properties.Remove('activeRoot') }
        Write-JsonAtomic $context.ReceiptPath $receipt
        $written=$true
        if (-not $NoStartup) {
            $action=New-ScheduledTaskAction -Execute $launcher -Argument ('--script "'+(Join-Path $effective 'desktop\supervisor.ps1')+'" --data "'+$DataRoot+'"')
            $trigger=New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
            $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
            $settings=New-CodiTaskSettings
            $ownedTask=Get-CodiInstallTask $stable $context.CacheRoot $context.ActiveRoot
            Register-ScheduledTask -TaskName 'Codex Quota Widget' -TaskPath '\' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force:([bool]$ownedTask) | Out-Null
        }
    } catch {
        $failure=$_
        foreach ($file in $moved.Keys) {
            try { [IO.File]::Copy($moved[$file],$file) }
            catch { Write-Warning 'Update recovery metadata could not be restored. The archived copy was retained.' }
        }
        try {
            if ($swapped) { [IO.Directory]::Move($runtime,$prepared) }
            if ([IO.Directory]::Exists($backup)) { [IO.Directory]::Move($backup,$runtime) }
            if ($written) { Write-CodiBytesAtomic $context.ReceiptPath $previousReceipt }
            if ($previousEnabled) { Write-CodiBytesAtomic $enabledPath $previousEnabled }
            if ($stopped) { Restart-CodiPreviousMonitor $context $monitor }
        } catch { Write-Warning 'Previous installation recovery did not finish. Existing backups have been retained.' }
        throw $failure
    }
    if (-not $NoStart) { Start-CodiMonitor -Root $effective -DataDirectory $DataRoot }
    Write-Output 'Local plugin installed. Restart Codex and open a new chat to load its MCP skeleton.'
} finally {
    $lock.Dispose()
    Remove-CodiInstallStage $stage $DataRoot
}
