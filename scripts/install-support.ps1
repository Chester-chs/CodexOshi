# Used by both installers and by uninstall. All paths below are local to this
# installation. A receipt may identify a release, never a script to run.
function Assert-CodiInstallPath([string]$Path) {
    $full=[IO.Path]::GetFullPath($Path)
    $parent=[IO.Path]::GetDirectoryName($full)
    if ($parent) { Assert-CodiInstallPath $parent }
    try { $attributes=[IO.File]::GetAttributes($full) }
    catch [IO.FileNotFoundException] { return }
    catch [IO.DirectoryNotFoundException] { return }
    if ($attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Installation paths cannot contain links or junctions.' }
}
function Assert-CodiInstallTree([string]$Root) {
    Assert-CodiInstallPath $Root
    if (-not [IO.Directory]::Exists($Root)) {
        if ([IO.File]::Exists($Root)) { throw 'Expected an installation directory, found a file.' }
        return
    }
    # PowerShell 5.1 can follow directory junctions with Get-ChildItem -Recurse.
    $pending=New-Object 'Collections.Generic.Stack[IO.DirectoryInfo]'
    $pending.Push([IO.DirectoryInfo]$Root)
    while ($pending.Count) {
        foreach ($item in $pending.Pop().EnumerateFileSystemInfos()) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Installation trees cannot contain links or junctions.' }
            if ($item -is [IO.DirectoryInfo]) { $pending.Push($item) }
        }
    }
}
function Get-CodiInstallVersion([string]$Root) {
    Assert-CodiInstallPath $Root
    foreach ($file in @('package.json','package-lock.json','.codex-plugin\plugin.json','.mcp.json','desktop\supervisor.ps1','runtime\mcp.cjs','scripts\install.ps1','scripts\common.ps1','scripts\stop.ps1')) {
        $path=Join-Path $Root $file
        Assert-CodiInstallPath $path
        if (-not [IO.File]::Exists($path)) { throw 'Existing directory is not a complete CodexOshi source. It was left untouched.' }
    }
    $package=Get-Content -LiteralPath (Join-Path $Root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $plugin=Get-Content -LiteralPath (Join-Path $Root '.codex-plugin\plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($package.name -isnot [string] -or $package.name -cne 'codex-quota-widget' -or $package.version -isnot [string] -or
        $package.version -notmatch '^\d+\.\d+\.\d+\z' -or $plugin.name -isnot [string] -or $plugin.name -cne 'codex-quota-widget' -or
        $plugin.version -isnot [string] -or $plugin.version -cne '0.1.0') { throw 'Unrecognized CodexOshi source. It was left untouched.' }
    return [version]$package.version
}
function Get-CodiManagedVersion([string]$Root) {
    # Only a verified package can replace a damaged, installer-owned release.
    # The checkout and arbitrary directories are never inferred from a name.
    try { return Get-CodiInstallVersion $Root } catch {
        if ([IO.Path]::GetDirectoryName($Root) -ine (Join-Path $DataRoot 'releases') -or
            [IO.Path]::GetFileName($Root) -notmatch '^(\d+\.\d+\.\d+)-(?:[a-f0-9]{12}|setup-[a-f0-9]{32})\z') { throw }
        $managedVersion=[version]$Matches[1]
        Assert-CodiInstallTree $Root
        if (-not [IO.Directory]::Exists($Root) -or -not [IO.Directory]::GetFileSystemEntries($Root).Length) { return $managedVersion }
        $identified=$false
        foreach ($name in @('package.json','.codex-plugin\plugin.json')) {
            $file=Join-Path $Root $name
            if (-not [IO.File]::Exists($file)) { continue }
            $meta=Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
            $expected=if ($name -eq 'package.json') { $managedVersion.ToString() } else { '0.1.0' }
            if ($meta.name -isnot [string] -or $meta.name -cne 'codex-quota-widget' -or
                $meta.version -isnot [string] -or $meta.version -cne $expected) { throw 'Unrecognized managed release identity.' }
            $identified=$true
        }
        if (-not $identified) { throw }
        return $managedVersion
    }
}
function Get-CodiInstallTask([string]$StableRoot,[string]$CacheRoot,[string]$ActiveRoot) {
    $task=Get-ScheduledTask -TaskName 'Codex Quota Widget' -TaskPath '\' -ErrorAction SilentlyContinue
    if (-not $task) { return }
    $actions=@($task.Actions)
    $native=Join-Path $DataRoot 'native'
    if (@($task).Count -ne 1 -or $actions.Count -ne 1 -or -not $actions[0].Execute -or
        [IO.Path]::GetDirectoryName($actions[0].Execute) -ine $native -or
        [IO.Path]::GetFileName($actions[0].Execute) -notmatch '^QuotaLauncher-[a-f0-9]{16}\.exe\z' -or
        $actions[0].Arguments -notmatch '^--script "([^"]+)" --data "([^"]+)"\z' -or $Matches[2] -ine $DataRoot) {
        throw 'The existing startup task does not belong to this installation.'
    }
    $scriptFile=$Matches[1]
    $taskRoot=[IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($scriptFile))
    if (-not $taskRoot -or $scriptFile -ine (Join-Path $taskRoot 'desktop\supervisor.ps1')) { throw 'The startup task points at an unrelated supervisor.' }
    if ($taskRoot -notin @($StableRoot,$CacheRoot,$ActiveRoot)) {
        # A failure after writing the receipt can leave the previous release's
        # launcher registered. Accept only releases created for this data root.
        $name=[IO.Path]::GetFileName($taskRoot)
        if ([IO.Path]::GetDirectoryName($taskRoot) -ine (Join-Path $DataRoot 'releases') -or
            $name -notmatch '^\d+\.\d+\.\d+-(?:[a-f0-9]{12}|setup-[a-f0-9]{32})\z' -or
            -not $name.StartsWith((Get-CodiInstallVersion $taskRoot).ToString()+'-')) { throw 'The startup task points at an unrelated supervisor.' }
    }
    return $task
}
function Get-CodiInstallContext([switch]$Removing) {
    $stableRoot=Join-Path $env:USERPROFILE 'plugins\codex-quota-widget'
    $receiptPath=Join-Path $DataRoot 'installation.json'
    $marketPath=Join-Path $env:USERPROFILE '.agents\plugins\marketplace.json'
    if ($stableRoot -eq $DataRoot -or $DataRoot.StartsWith($stableRoot+'\',[StringComparison]::OrdinalIgnoreCase) -or
        $stableRoot.StartsWith($DataRoot+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Source and user data directories must be separate.' }
    foreach ($path in @($stableRoot,$receiptPath,$marketPath)) { Assert-CodiInstallPath $path }
    foreach ($file in @('enabled.json','launcher-state.json','stop.request','update.lock','native')) { Assert-CodiInstallPath (Join-Path $DataRoot $file) }
    $receipt=$null
    $receiptText=$null
    $marketText=$null
    $activeRoot=$null
    if (Test-Path -LiteralPath $receiptPath) {
        $receiptText=Get-Content -LiteralPath $receiptPath -Raw -Encoding UTF8
        $receipt=$receiptText | ConvertFrom-Json
        if ($receipt.sourceRoot -isnot [string] -or $receipt.sourceRoot -ine $stableRoot -or
            $receipt.marketplace -isnot [string] -or $receipt.marketplace -notmatch '^[A-Za-z0-9_-]{1,100}\z') {
            throw 'Invalid installation receipt. No plugin or startup task was changed.'
        }
        if ($receipt.activeRoot) {
            $releases=Join-Path $DataRoot 'releases'
            if ($receipt.activeRoot -isnot [string] -or [IO.Path]::GetDirectoryName($receipt.activeRoot) -ine $releases -or
                [IO.Path]::GetFileName($receipt.activeRoot) -notmatch '^[a-z0-9][a-z0-9._+-]*\z' -or
                [IO.Path]::GetFullPath($receipt.activeRoot) -ine $receipt.activeRoot) { throw 'Invalid active release in installation receipt.' }
            $activeRoot=$receipt.activeRoot
            Assert-CodiInstallPath $activeRoot
        }
    } elseif ($Removing) { throw 'Installation receipt missing. No plugin or startup task was changed.' }
    if (Test-Path -LiteralPath $marketPath) {
        $marketText=Get-Content -LiteralPath $marketPath -Raw -Encoding UTF8
        $market=$marketText | ConvertFrom-Json
    } elseif ($Removing) { throw 'The registered marketplace is missing.' }
    else { $market=[pscustomobject]@{name='personal';plugins=@()} }
    if ($market.name -isnot [string] -or $market.name -notmatch '^[A-Za-z0-9_-]{1,100}\z' -or
        $market.plugins -isnot [array] -or ($receipt -and $market.name -cne $receipt.marketplace)) { throw 'Unsupported or mismatched Codex marketplace. It was left untouched.' }
    $entries=@($market.plugins | Where-Object name -eq 'codex-quota-widget')
    if ($entries.Count -gt 1 -or ($Removing -and -not $entries.Count) -or ($entries.Count -and (
        $entries[0].source.source -isnot [string] -or $entries[0].source.source -cne 'local' -or $entries[0].source.path -isnot [string] -or
        $entries[0].source.path -notmatch '^\./plugins/codex-quota-widget(?:-managed/[a-f0-9]{32})?\z'))) {
        throw 'The marketplace does not identify this local CodexOshi installation.'
    }
    if ($entries.Count) { Assert-CodiInstallPath (Join-Path $env:USERPROFILE $entries[0].source.path.Substring(2)) }
    if ($Removing -and [IO.Directory]::Exists($stableRoot)) { Get-CodiInstallVersion $stableRoot | Out-Null }
    if ($Removing -and $activeRoot -and [IO.Directory]::Exists($activeRoot)) { Get-CodiInstallVersion $activeRoot | Out-Null }
    $cacheRoot=Join-Path $CodexRoot ('plugins\cache\'+$market.name+'\codex-quota-widget\0.1.0')
    Assert-CodiInstallTree $cacheRoot
    $task=Get-CodiInstallTask $stableRoot $cacheRoot $activeRoot
    return [pscustomobject]@{StableRoot=$stableRoot;ActiveRoot=$activeRoot;Receipt=$receipt;ReceiptPath=$receiptPath;ReceiptText=$receiptText
        Market=$market;MarketPath=$marketPath;MarketText=$marketText;CacheRoot=$cacheRoot;Task=$task}
}
function Get-CodiCurrentContext($Previous) {
    # Downloads and Codex CLI calls can take minutes. Merge our entry into
    # the latest marketplace rather than restoring a stale list of plugins.
    $latest=Get-CodiInstallContext
    if ($latest.ReceiptText -cne $Previous.ReceiptText -or $latest.Market.name -cne $Previous.Market.name) {
        throw 'The installation changed during setup. Rerun the command.'
    }
    return $latest
}
function Enter-CodiInstallLock {
    [IO.Directory]::CreateDirectory($DataRoot) | Out-Null
    return [IO.File]::Open((Join-Path $DataRoot 'update.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
}
function Get-CodiInstallRecovery($Context,[version]$PackageVersion) {
    # Must run under update.lock. Never replay scripts, commands, or file lists
    # from the failed job. Retain the entire job and every existing backup.
    $pending=Join-Path $DataRoot 'update-pending.json'
    $stateFile=Join-Path $DataRoot 'update-state.json'
    $request=Join-Path $DataRoot 'update-request.json'
    foreach ($path in @($pending,$stateFile,$request)) { Assert-CodiInstallPath $path }
    $blocked='An update is pending or active. Let it finish before installing or uninstalling.'
    if (Test-Path -LiteralPath $request) { throw $blocked }
    $stateText=if (Test-Path -LiteralPath $stateFile) { [IO.File]::ReadAllText($stateFile) }
    $state=if ($stateText) { $stateText | ConvertFrom-Json }
    if ($state.status -in @('preparing','downloading','ready','installing','restarting') -and
        $state.ownerPid -and (Get-Process -Id $state.ownerPid -ErrorAction SilentlyContinue)) { throw $blocked }
    if (-not (Test-Path -LiteralPath $pending)) { return }
    if (-not $PackageVersion -or -not $Context.Receipt -or $state.status -isnot [string] -or $state.status -cne 'failed' -or
        $state.error -isnot [string] -or $state.error -cne 'rollback_failed' -or
        ($state.ownerPid -isnot [int] -and $state.ownerPid -isnot [long]) -or $state.ownerPid -le 0 -or
        (Get-Process -Id $state.ownerPid -ErrorAction SilentlyContinue)) { throw $blocked }
    $pendingText=[IO.File]::ReadAllText($pending)
    $job=($pendingText | ConvertFrom-Json).jobDir
    if ($job -isnot [string] -or [IO.Path]::GetDirectoryName($job) -ine (Join-Path $DataRoot 'updates') -or
        [IO.Path]::GetFileName($job) -notmatch '^[a-z0-9_-]{1,100}\z' -or [IO.Path]::GetFullPath($job) -ine $job) { throw $blocked }
    $planFile=Join-Path $job 'plan.json'
    $journalFile=Join-Path $job 'journal.json'
    foreach ($path in @($planFile,$journalFile)) { Assert-CodiInstallPath $path }
    $planText=[IO.File]::ReadAllText($planFile)
    $plan=$planText | ConvertFrom-Json
    if ($plan.version -isnot [string] -or $plan.version -notmatch '^\d+\.\d+\.\d+\z' -or
        $state.version -isnot [string] -or $plan.version -cne $state.version -or [version]$plan.version -gt $PackageVersion -or
        $plan.commit -isnot [string] -or $plan.commit -notmatch '^[a-f0-9]{40}\z' -or
        $plan.appRoot -isnot [string] -or $plan.appRoot -ine (Join-Path $job 'app') -or
        ($plan.runtimeRoot -and $plan.runtimeRoot -ine (Join-Path $job 'runtime')) -or
        ($plan.cacheRoot -and $plan.cacheRoot -ine $Context.CacheRoot)) { throw $blocked }
    $previous=@($Context.StableRoot,$Context.ActiveRoot,$Context.CacheRoot)
    $journalText=$null
    if (Test-Path -LiteralPath $journalFile) {
        $journalText=[IO.File]::ReadAllText($journalFile)
        $journal=$journalText | ConvertFrom-Json
        $backup=Join-Path $job 'backup\installation.json'
        Assert-CodiInstallPath $backup
        $old=[IO.File]::ReadAllText($backup) | ConvertFrom-Json
        $release=Join-Path $DataRoot ('releases\'+$plan.version+'-'+$plan.commit.Substring(0,12))
        $destinations=@($release)
        $jobId=[guid]::Empty
        if ([guid]::TryParseExact([IO.Path]::GetFileName($job),'D',[ref]$jobId)) {
            $destinations+=Join-Path $DataRoot ('releases\'+$plan.version+'-setup-'+$jobId.ToString('N'))
        }
        if ($old.sourceRoot -ine $Context.StableRoot -or $old.marketplace -cne $Context.Receipt.marketplace -or
            $journal.version -cne $plan.version -or $journal.commit -ine $plan.commit -or $journal.cacheRoot -ine $plan.cacheRoot -or
            $journal.releaseRoot -isnot [string] -or $journal.releaseRoot -notin $destinations -or $journal.phase -notin @('prepared','restarting') -or
            ($plan.previousAppRoot -and $plan.previousAppRoot -ine $journal.oldRoot)) { throw $blocked }
        if ($old.activeRoot) {
            if ([IO.Path]::GetDirectoryName($old.activeRoot) -ine (Join-Path $DataRoot 'releases') -or
                [IO.Path]::GetFullPath($old.activeRoot) -ine $old.activeRoot) { throw $blocked }
            Assert-CodiInstallPath $old.activeRoot
            $previous+=$old.activeRoot
        }
        if ($journal.oldRoot -isnot [string] -or $journal.oldRoot -notin $previous) { throw $blocked }
    } elseif (-not $plan.previousAppRoot) { throw $blocked }
    if ($plan.previousAppRoot -and ($plan.previousAppRoot -isnot [string] -or $plan.previousAppRoot -notin $previous)) { throw $blocked }
    return [pscustomobject]@{Job=$job;Files=@($pending,$stateFile);Identity=(@($pendingText,$stateText,$planText,$journalText) -join [char]0)}
}
function Get-CodiRunningMonitor($Context) {
    $file=Join-Path $DataRoot 'launcher-state.json'
    if (-not $Context.Receipt -or -not [IO.File]::Exists($file) -or [IO.File]::Exists((Join-Path $DataRoot 'stop.request'))) { return }
    $state=[IO.File]::ReadAllText($file) | ConvertFrom-Json
    if (-not $state.pid) { return }
    $process=Get-Process -Id $state.pid -ErrorAction SilentlyContinue
    if (-not $process) { return }
    $root=[IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($state.script))
    if (-not $root -or $root -notin @($Context.StableRoot,$Context.ActiveRoot,$Context.CacheRoot) -or
        $state.script -ine (Join-Path $root 'desktop\supervisor.ps1') -or $state.executable -ine $process.Path -or
        [IO.Path]::GetDirectoryName($process.Path) -ine (Join-Path $DataRoot 'native') -or
        [IO.Path]::GetFileName($process.Path) -notmatch '^QuotaLauncher-[a-f0-9]{16}\.exe\z') { throw 'Unrecognized running monitor.' }
    Assert-CodiInstallPath $state.script
    Assert-CodiInstallPath $state.executable
    return [pscustomobject]@{Launcher=$process.Path;Script=$state.script;ScriptHash=(Get-CodiSourceHash $state.script)}
}
function Restart-CodiPreviousMonitor($Context,$Monitor) {
    if (-not $Monitor) { return }
    Assert-CodiInstallPath $Monitor.Script
    Assert-CodiInstallPath $Monitor.Launcher
    if ((Get-CodiSourceHash $Monitor.Script) -cne $Monitor.ScriptHash) { throw 'Previous monitor script changed during setup.' }
    $arguments='--script "'+$Monitor.Script+'" --data "'+$DataRoot+'"'
    $task=Get-CodiInstallTask $Context.StableRoot $Context.CacheRoot $Context.ActiveRoot
    if ($task -and $task.State -ne 'Disabled' -and $task.Actions[0].Execute -ieq $Monitor.Launcher -and $task.Actions[0].Arguments -ieq $arguments) {
        Start-ScheduledTask -TaskName 'Codex Quota Widget' -TaskPath '\' -ErrorAction Stop
    } else {
        Start-Process -FilePath $Monitor.Launcher -ArgumentList $arguments -WindowStyle Hidden
    }
}
function Test-CodiInstallCopy([string]$Expected,[string]$Existing) {
    if (-not [IO.Directory]::Exists($Existing)) { return $false }
    Assert-CodiInstallTree $Existing
    $Expected=[IO.Path]::GetFullPath($Expected).TrimEnd('\','/')
    $files=[IO.Directory]::GetFiles($Expected,'*',[IO.SearchOption]::AllDirectories)
    if ($files.Length -ne [IO.Directory]::GetFiles($Existing,'*',[IO.SearchOption]::AllDirectories).Length) { return $false }
    $sha=[Security.Cryptography.SHA256]::Create()
    try {
        foreach ($file in $files) {
            if (-not $file.StartsWith($Expected+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected installation file path.' }
            $other=[IO.Path]::Combine($Existing,$file.Substring($Expected.Length+1))
            if (-not [IO.File]::Exists($other) -or ([IO.FileInfo]$file).Length -ne ([IO.FileInfo]$other).Length) { return $false }
            $source=[IO.File]::OpenRead($file)
            try { $hash=[BitConverter]::ToString($sha.ComputeHash($source)) } finally { $source.Dispose() }
            $copy=[IO.File]::OpenRead($other)
            try { if ($hash -cne [BitConverter]::ToString($sha.ComputeHash($copy))) { return $false } } finally { $copy.Dispose() }
        }
    } finally { $sha.Dispose() }
    return $true
}
function Copy-CodiInstallTree([string]$Source,[string]$Target) {
    # Build the copy on its destination volume. A killed setup can never leave
    # a partial source or node-runtime at the final path.
    $parent=[IO.Path]::GetDirectoryName($Target)
    Assert-CodiInstallPath $Target
    [IO.Directory]::CreateDirectory($parent) | Out-Null
    $temp=Join-Path $parent ('codi-copy-'+[guid]::NewGuid().ToString('N'))
    try {
        Copy-Item -LiteralPath $Source -Destination $temp -Force -Recurse
        [IO.Directory]::Move($temp,$Target)
    } finally { Remove-CodiInstallStage $temp $parent }
}
function Remove-CodiInstallStage([string]$Stage,[string]$Parent) {
    $full=[IO.Path]::GetFullPath($Stage)
    if ([IO.Path]::GetDirectoryName($full) -ine [IO.Path]::GetFullPath($Parent).TrimEnd('\') -or
        [IO.Path]::GetFileName($full) -notmatch '^codi-((copy|install)-[a-f0-9]{32}|node-[a-f0-9]{12})\z') { throw 'Invalid installation staging directory.' }
    if ([IO.Directory]::Exists($full)) {
        Assert-CodiInstallTree $full
        Remove-Item -LiteralPath $full -Recurse -Force
    }
}
