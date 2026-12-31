param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
if ([IO.Path]::GetFileName($Root) -notmatch '^codexoshi-setup-[a-z0-9]+$' -or $env:TEMP -ne $Root -or
    [IO.Path]::GetDirectoryName($env:USERPROFILE) -ne $Root -or [IO.Path]::GetDirectoryName($env:CODEX_HOME) -ne $Root) { throw 'Unsafe fixture root' }
$repo=Split-Path -Parent $PSScriptRoot
$app=Join-Path $Root 'app'
$source=Join-Path $env:USERPROFILE 'plugins\codex-quota-widget'
# Model the absolute paths the launcher writes into recovery manifests even
# when Node passed an abbreviated TEMP. Keep the original environment for setup.
$homePath=Join-Path ([IO.Path]::GetFullPath($Root)) ([IO.Path]::GetFileName($env:CODEX_HOME))
$data=Join-Path $homePath 'codex-quota-widget'
$receipt=Join-Path $data 'installation.json'
$market=Join-Path $env:USERPROFILE '.agents\plugins\marketplace.json'
$cache=Join-Path $homePath 'plugins\cache\personal\codex-quota-widget\0.1.0'
$setup=Join-Path $app 'scripts\install-package.ps1'
$utf8=New-Object Text.UTF8Encoding($false)
function Write-Fixture($Path,$Text) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path)) | Out-Null
    [IO.File]::WriteAllText($Path,$Text,$utf8)
}
function Read-Fixture($Path) { return [IO.File]::ReadAllText($Path) | ConvertFrom-Json }
function Assert-Fixture($Condition,$Message) { if (-not $Condition) { throw $Message } }
function Test-FixtureFailure([scriptblock]$Run,[string]$Pattern) {
    try { & $Run } catch { if ($_.Exception.Message -notmatch $Pattern) { throw }; return }
    throw ('Expected failure: '+$Pattern)
}
# No Codex process, network request, native launcher, or scheduled task is used.
$global:fixtureTask=$null
$global:fixtureStops=0
$global:fixtureRemovals=0
$global:fixtureRestarts=0
$global:fixtureLive=$null
function Get-Process {
    param($Id)
    if ($Id -eq $PID) { return [pscustomobject]@{Id=$Id} }
    if ($Id -eq 123456789) { return $global:fixtureLive }
}
function Start-ScheduledTask { $global:fixtureRestarts++ }
function Start-Process { throw 'Unexpected manual start' }
function Get-ScheduledTask { return $global:fixtureTask }
function New-ScheduledTaskAction { param($Execute,$Argument); return @{Execute=$Execute;Arguments=$Argument} }
function New-ScheduledTaskTrigger { return @{} }
function New-ScheduledTaskPrincipal { return @{} }
function New-ScheduledTaskSettingsSet { return @{} }
function Register-ScheduledTask {
    param($Action)
    if ($env:CODI_FIXTURE_FAILURE -eq 'task') { throw 'Task registration interrupted' }
    $global:fixtureTask=[pscustomobject]@{Actions=@($Action)}
}
function Unregister-ScheduledTask { $global:fixtureTask=$null }
function Add-FixturePlugin($Name) {
    $latest=Read-Fixture $global:fixtureMarketFile
    $latest.plugins+=@([pscustomobject]@{name=$Name})
    Write-Fixture $global:fixtureMarketFile ($latest | ConvertTo-Json -Depth 10)
}
function Invoke-FixtureCodex {
    if ($args[0] -ne 'plugin' -or $args[2] -ne 'codex-quota-widget@personal') { throw 'Unexpected Codex call' }
    $global:LASTEXITCODE=0
    if ($args[1] -eq 'remove') {
        $global:fixtureRemovals++
        if ($env:CODI_FIXTURE_FAILURE -eq 'remove') { $global:LASTEXITCODE=1 }
        else { Add-FixturePlugin 'during-remove' }
        return
    }
    if ($env:CODI_FIXTURE_FAILURE -eq 'add') { $global:LASTEXITCODE=1; return }
    if ($env:CODI_FIXTURE_FAILURE -eq 'cache') { return }
    $entry=(Read-Fixture $marketPath).plugins | Where-Object name -eq 'codex-quota-widget'
    $plugin=Join-Path $env:USERPROFILE $entry.source.path.Substring(2)
    if ([IO.File]::ReadAllText((Join-Path $plugin 'runtime\mcp.cjs')) -ne 'trusted') { throw 'Untrusted MCP registration' }
    Write-Fixture (Join-Path $cache 'package.json') ([IO.File]::ReadAllText((Join-Path $plugin 'package.json')))
}
$marketPath=$market
$global:fixtureMarketFile=$market
$scripts=Join-Path $app 'scripts'
[IO.Directory]::CreateDirectory($scripts) | Out-Null
foreach ($file in @('install.ps1','install-package.ps1','uninstall.ps1','common.ps1','install-support.ps1')) {
    Copy-Item -LiteralPath (Join-Path $repo ('scripts\'+$file)) -Destination $scripts
}
$common=Join-Path $scripts 'common.ps1'
[IO.File]::AppendAllText($common,@'

function Get-CodexExecutable { return 'Invoke-FixtureCodex' }
function Build-Launcher {
    if ($env:CODI_FIXTURE_FAILURE -eq 'parallel') { Add-FixturePlugin 'during-setup' }
    return (Join-Path $DataRoot 'native\QuotaLauncher-AABBCCDDAABBCCDD.exe')
}
function Start-CodiMonitor { param($Root,$DataDirectory); $global:fixtureStart=$Root }
'@,$utf8)
Write-Fixture (Join-Path $scripts 'stop.ps1') @'
$global:fixtureStops++
if ($env:CODI_FIXTURE_FAILURE -eq 'stop') { throw 'Interrupted while stopping' }
Write-Fixture (Join-Path $DataRoot 'enabled.json') '{"enabled":false}'
'@
Write-Fixture (Join-Path $app 'package.json') '{"name":"codex-quota-widget","version":"1.2.3"}'
Write-Fixture (Join-Path $app 'package-lock.json') '{}'
Write-Fixture (Join-Path $app '.codex-plugin\plugin.json') '{"name":"codex-quota-widget","version":"0.1.0"}'
Write-Fixture (Join-Path $app '.mcp.json') '{"template":true}'
Write-Fixture (Join-Path $app 'runtime\mcp.cjs') 'trusted'
Write-Fixture (Join-Path $app 'desktop\supervisor.ps1') 'throw "unexpected native supervisor"'
$portable=Join-Path $Root 'fake\node-v24.19.0-win-x64'
Write-Fixture (Join-Path $portable 'node_modules\npm\bin\npm-cli.js') 'fixture'
Add-Type -Language CSharp -OutputType ConsoleApplication -OutputAssembly (Join-Path $portable 'node.exe') -TypeDefinition @'
using System;
using System.IO;
class FixtureNode {
    static int Main(string[] args) {
        if (Path.GetFileName(Environment.GetCommandLineArgs()[0]).ToLowerInvariant()=="git.exe") {
            string dir=Environment.GetEnvironmentVariable("TEMP");
            if (args[0]=="--version") { Console.WriteLine("git fixture"); return 0; }
            if (args[0]=="clone") {
                if (args[5]!="v1.2.3" || args[6]!="--no-checkout") return 1;
                Directory.CreateDirectory(args[args.Length-1]);
                return 0;
            }
            if (args[2]=="rev-parse") { Console.WriteLine(new string('a',40)); return 0; }
            if (args[2]=="archive") {
                if (args[5]!=new string('a',40)) return 1;
                File.Copy(Path.Combine(dir,"app.zip"),args[4].Substring(9));
                return 0;
            }
            return 1;
        }
        if (args[0]=="--version") { Console.WriteLine("v24.19.0"); return 0; }
        string fail=Environment.GetEnvironmentVariable("CODI_FIXTURE_FAILURE");
        if (args[0].EndsWith("npm-cli.js")) return fail=="npm" ? 1 : 0;
        if (!args[0].EndsWith("install.js") || fail=="electron") return 1;
        if (fail!="missing") {
            string dist=Path.Combine(Path.GetDirectoryName(args[0]),"dist");
            Directory.CreateDirectory(dist);
            File.WriteAllText(Path.Combine(dist,"electron.exe"),"fixture");
        }
        return 0;
    }
}
'@
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path $Root 'node-v24.19.0-win-x64.zip'
[IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $Root 'fake'),$archive)
$sha=[Security.Cryptography.SHA256]::Create()
try { $expected=[BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($archive))).Replace('-','') } finally { $sha.Dispose() }
Write-Fixture $setup ([IO.File]::ReadAllText($setup) -replace '[a-fA-F0-9]{64}',$expected)
$label=([string][char]0x5916)+([char]0x90e8)
$original='{"name":"personal","plugins":[{"name":"other","label":"'+$label+'"}]}'
Write-Fixture $market $original
foreach ($failure in @('npm','electron','missing','add')) {
    $env:CODI_FIXTURE_FAILURE=$failure
    Test-FixtureFailure { & $setup -PayloadRoot $Root } 'dependency installation failed|Electron download failed|plugin installation failed'
    Assert-Fixture (-not $global:fixtureTask -and $global:fixtureStops -eq 0 -and -not [IO.File]::Exists($receipt)) 'Failure changed task, monitor or receipt'
    Assert-Fixture ([IO.File]::ReadAllText($market) -ceq $original) 'Failed registration changed the marketplace'
}
$env:CODI_FIXTURE_FAILURE='parallel'
& $setup -PayloadRoot $Root
$env:CODI_FIXTURE_FAILURE=''
Assert-Fixture ($global:fixtureTask -and $global:fixtureStart -eq $source -and (Read-Fixture $receipt).sourceRoot -eq $source) 'Fresh install failed'
Assert-Fixture ((Read-Fixture $market).plugins[0].label -ceq $label) 'Marketplace UTF-8 corruption'
Assert-Fixture ((Read-Fixture $market).plugins.name -contains 'during-setup') 'Setup lost a concurrent plugin'
Assert-Fixture ([IO.File]::ReadAllText((Join-Path $source '.mcp.json')) -ceq '{"template":true}') 'MCP template changed'
$uninstall=Join-Path $source 'scripts\uninstall.ps1'
$goodReceipt=[IO.File]::ReadAllText($receipt)
$goodMarket=[IO.File]::ReadAllText($market)
$task=$global:fixtureTask
$before=$global:fixtureStops
[IO.File]::Move($receipt,$receipt+'.saved')
Test-FixtureFailure { & $uninstall } 'receipt missing'
Write-Fixture $receipt '{"sourceRoot":"other","marketplace":"personal"}'
Test-FixtureFailure { & $uninstall } 'invalid installation receipt'
Write-Fixture $receipt $goodReceipt
Write-Fixture $market ($goodMarket.Replace('personal','unrelated'))
Test-FixtureFailure { & $uninstall } 'mismatched'
Write-Fixture $market $goodMarket
$global:fixtureTask=[pscustomobject]@{Actions=@(@{Execute='unrelated.exe'})}
Test-FixtureFailure { & $uninstall } 'startup task'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'startup task'
$global:fixtureTask=$task
Assert-Fixture ($global:fixtureRemovals -eq 0 -and $global:fixtureStops -eq $before) 'Invalid removal changed monitor or CLI'
$env:CODI_FIXTURE_FAILURE='remove'
Test-FixtureFailure { & $uninstall } 'plugin removal failed'
Assert-Fixture ($global:fixtureTask -and [IO.File]::ReadAllText($market) -ceq $goodMarket -and $global:fixtureStops -eq $before) 'CLI failure changed registration'
$env:CODI_FIXTURE_FAILURE=''
& $uninstall
Assert-Fixture (-not $global:fixtureTask -and (Read-Fixture $market).plugins.Count -eq 3 -and (Read-Fixture $market).plugins.name -contains 'during-remove') 'Uninstall left startup or removed other plugins'
Write-Fixture (Join-Path $source '.git\HEAD') 'keep branch'
Write-Fixture (Join-Path $source 'scripts\install.ps1') 'throw "executed old setup"'
Write-Fixture (Join-Path $source 'scripts\stop.ps1') 'throw "executed old stop"'
Write-Fixture (Join-Path $source 'runtime\mcp.cjs') 'user code'
Write-Fixture (Join-Path $source 'package.json') '{"name":"codex-quota-widget","version":"1.0.0"}'
Write-Fixture (Join-Path $data 'characters\avatar.png') 'keep portrait'
& $setup -PayloadRoot $Root
$active=(Read-Fixture $receipt).activeRoot
Assert-Fixture ($active -and $global:fixtureStart -eq $active -and $global:fixtureTask.Actions[0].Arguments.Contains($active)) 'Reinstall did not activate the trusted release'
Assert-Fixture ([IO.File]::ReadAllText((Join-Path $source 'runtime\mcp.cjs')) -eq 'user code' -and [IO.File]::ReadAllText((Join-Path $source '.git\HEAD')) -eq 'keep branch') 'Existing checkout overwritten'
Assert-Fixture ([IO.File]::ReadAllText((Join-Path $data 'characters\avatar.png')) -eq 'keep portrait') 'Reinstall changed user data'
$lite=Join-Path $Root 'Install-CodexOshi.ps1'
Copy-Item -LiteralPath (Join-Path $repo 'packaging\nodegit\Install-CodexOshi.ps1') -Destination $lite
Copy-Item -LiteralPath (Join-Path $scripts 'install-support.ps1') -Destination $Root
[IO.Compression.ZipFile]::CreateFromDirectory($app,(Join-Path $Root 'app.zip'))
Copy-Item -LiteralPath (Join-Path $portable 'node.exe') -Destination (Join-Path $portable 'git.exe')
$env:PATH=$portable+';'+$env:PATH
Assert-Fixture ((Get-Command git.exe).Source -eq (Join-Path $portable 'git.exe')) 'Git fixture was not selected'
Write-Fixture (Join-Path $Root 'release.json') ('{"version":"1.2.3","commit":"'+('b'*40)+'"}')
Test-FixtureFailure { & $lite } 'commit does not match'
Write-Fixture (Join-Path $Root 'release.json') ('{"version":"1.2.3","commit":"'+('a'*40)+'"}')
$env:CODI_FIXTURE_FAILURE='electron'
Test-FixtureFailure { & $lite } 'Electron download failed'
$env:CODI_FIXTURE_FAILURE=''
& $lite
Assert-Fixture ((Read-Fixture $receipt).activeRoot -eq $active -and [IO.File]::ReadAllText((Join-Path $source 'runtime\mcp.cjs')) -eq 'user code') 'Lightweight setup changed the checkout or lost the release'
Write-Fixture (Join-Path $active 'local.txt') 'modified release'
$prior=[IO.File]::ReadAllText($receipt)
$marker=Join-Path $data 'desktop-runtime\working.txt'
Write-Fixture $marker 'old working runtime'
$env:CODI_FIXTURE_FAILURE='task'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Task registration interrupted'
Assert-Fixture ($global:fixtureRestarts -eq 0 -and [IO.File]::ReadAllText($receipt) -ceq $prior -and [IO.File]::Exists($marker)) 'Failed setup started a stopped monitor or replaced the receipt/runtime'
$previousLauncher=$global:fixtureTask.Actions[0].Execute
$global:fixtureLive=[pscustomobject]@{Path=$previousLauncher}
Write-Fixture (Join-Path $data 'launcher-state.json') (@{pid=123456789;script=(Join-Path $active 'desktop\supervisor.ps1');executable=$previousLauncher} | ConvertTo-Json)
Write-Fixture (Join-Path $data 'enabled.json') '{"enabled":true}'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Task registration interrupted'
Assert-Fixture ($global:fixtureRestarts -eq 1 -and [IO.File]::ReadAllText($receipt) -ceq $prior -and [IO.File]::Exists($marker) -and (Read-Fixture (Join-Path $data 'enabled.json')).enabled) 'Failed task registration did not restore the running installation'
$env:CODI_FIXTURE_FAILURE=''
$held=[IO.File]::Open($receipt,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
try { Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Replace' } finally { $held.Dispose() }
Assert-Fixture ($global:fixtureRestarts -eq 2 -and [IO.File]::ReadAllText($receipt) -ceq $prior -and [IO.File]::Exists($marker)) 'Failed receipt write did not restart the previous monitor'
$global:fixtureLive=$null
& $setup -PayloadRoot $Root
$active=(Read-Fixture $receipt).activeRoot
Assert-Fixture ($global:fixtureTask.Actions[0].Arguments.Contains($active)) 'Task registration retry failed'
# Model the updater's durable plan, receipt backup and journal. The failed
# release can disappear during rollback while the pointer still references it.
$pending=Join-Path $data 'update-pending.json'
$stateFile=Join-Path $data 'update-state.json'
$job=Join-Path $data ('updates\'+[guid]::NewGuid().ToString())
$release=Join-Path $data 'releases\1.2.4-aaaaaaaaaaaa'
$plan=@{version='1.2.4';commit=('a'*40);appRoot=(Join-Path $job 'app');cacheRoot=$cache;previousAppRoot=$active;previousVersion='1.2.3'}
$journal=@{version='1.2.4';commit=('a'*40);oldRoot=$active;releaseRoot=$release;cacheRoot=$cache;phase='restarting'}
$failed=@{status='failed';error='rollback_failed';ownerPid=$PID;version='1.2.4'}
$prior=[IO.File]::ReadAllText($receipt)
$backupReceipt=Join-Path $job 'backup\installation.json'
Write-Fixture $backupReceipt $prior
Write-Fixture (Join-Path $job 'plan.json') ($plan | ConvertTo-Json)
Write-Fixture (Join-Path $job 'journal.json') ($journal | ConvertTo-Json)
Write-Fixture $pending (@{jobDir=$job} | ConvertTo-Json)
Write-Fixture $stateFile ($failed | ConvertTo-Json)
Write-Fixture (Join-Path $app 'package.json') '{"name":"codex-quota-widget","version":"1.2.4"}'
$damaged=Read-Fixture $receipt
$damaged.activeRoot=$release
Write-Fixture $receipt ($damaged | ConvertTo-Json)
$before=$global:fixtureStops
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'pending or active'
$failed.ownerPid=2147483647
Write-Fixture $stateFile ($failed | ConvertTo-Json)
Test-FixtureFailure { & $uninstall } 'pending or active'
$request=Join-Path $data 'update-request.json'
Write-Fixture $request '{}'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'pending or active'
[IO.File]::Move($request,(Join-Path $Root 'request.saved'))
$held=[IO.File]::Open((Join-Path $data 'update.lock'),[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try { Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Open' } finally { $held.Dispose() }
Write-Fixture $pending (@{jobDir=$Root} | ConvertTo-Json)
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'pending or active'
Write-Fixture $pending (@{jobDir=$job} | ConvertTo-Json)
Write-Fixture (Join-Path $job 'journal.json') (($journal | ConvertTo-Json).Replace(('a'*40),('b'*40)))
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'pending or active'
Write-Fixture (Join-Path $job 'journal.json') ($journal | ConvertTo-Json)
$savedPointer=[IO.File]::ReadAllText($pending)
$env:CODI_FIXTURE_FAILURE='electron'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Electron download failed'
Assert-Fixture ($global:fixtureStops -eq $before -and [IO.File]::ReadAllText($pending) -ceq $savedPointer -and [IO.Directory]::GetDirectories($job,'setup-recovery-*').Length -eq 0) 'Invalid or unprepared setup moved the pending job'
$env:CODI_FIXTURE_FAILURE='task'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Task registration interrupted'
Assert-Fixture ([IO.File]::ReadAllText($pending) -ceq $savedPointer -and (Read-Fixture $stateFile).error -eq 'rollback_failed' -and (Read-Fixture $receipt).activeRoot -eq $release) 'Failed repair lost the old recovery state'
$env:CODI_FIXTURE_FAILURE=''
& $setup -PayloadRoot $Root
$active=(Read-Fixture $receipt).activeRoot
$archives=[IO.Directory]::GetDirectories($job,'setup-recovery-*')
Assert-Fixture (-not [IO.File]::Exists($pending) -and -not [IO.File]::Exists($stateFile) -and $archives.Length -eq 2 -and [IO.File]::ReadAllText($backupReceipt) -ceq $prior) 'Repair did not preserve earlier backups'
foreach ($dir in $archives) { Assert-Fixture ([IO.File]::ReadAllText((Join-Path $dir 'update-pending.json')) -ceq $savedPointer) 'Archived pointer changed' }
Assert-Fixture ($active -ne $release -and $global:fixtureStart -eq $active -and [IO.File]::Exists((Join-Path $active 'desktop\supervisor.ps1'))) 'Missing release was not repaired'
[IO.File]::Move((Join-Path $active 'desktop\supervisor.ps1'),(Join-Path $Root 'missing-supervisor.ps1'))
& $setup -PayloadRoot $Root
Assert-Fixture ((Read-Fixture $receipt).activeRoot -ne $active) 'Partial managed release was not replaced'
$active=(Read-Fixture $receipt).activeRoot
Write-Fixture (Join-Path $active 'package.json') '{"name":"codex-quota-widget","version":"2.0.0"}'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'active release is newer'
Copy-Item -LiteralPath (Join-Path $scripts 'install.ps1'),(Join-Path $scripts 'stop.ps1') -Destination (Join-Path $source 'scripts') -Force
& (Join-Path $source 'scripts\install.ps1')
Assert-Fixture ((Read-Fixture $receipt).activeRoot -eq $active -and (Read-Fixture (Join-Path $cache 'package.json')).version -eq '2.0.0' -and (Read-Fixture (Join-Path $data 'desktop-runtime\package.json')).version -eq '2.0.0') 'Source reinstall reverted updated cache or runtime'
Write-Fixture (Join-Path $source 'package.json') '{"name":"unrelated","version":"1.0.0"}'
Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Unrecognized'
$foreign=Join-Path $Root 'foreign'
[IO.Directory]::Move($source,$foreign)
New-Item -ItemType Junction -Path $source -Target $foreign | Out-Null
try { Test-FixtureFailure { & $setup -PayloadRoot $Root } 'links or junctions' }
finally { [IO.Directory]::Delete($source) }
Assert-Fixture ([IO.File]::ReadAllText((Join-Path $foreign 'runtime\mcp.cjs')) -eq 'user code') 'Followed unrelated source link'
# A first installation has no previous receipt to restore after plugin add.
# Give every failure its own clean home and keep all CLI/task calls mocked.
foreach ($failure in @('task','cache','stop')) {
    $env:USERPROFILE=Join-Path $Root ('fresh-user-'+$failure)
    $env:CODEX_HOME=Join-Path $Root ('fresh-data-'+$failure)
    $source=Join-Path $env:USERPROFILE 'plugins\codex-quota-widget'
    $data=Join-Path $env:CODEX_HOME 'codex-quota-widget'
    $receipt=Join-Path $data 'installation.json'
    $cache=Join-Path $env:CODEX_HOME 'plugins\cache\personal\codex-quota-widget\0.1.0'
    $market=Join-Path $env:USERPROFILE '.agents\plugins\marketplace.json'
    $global:fixtureMarketFile=$market
    $global:fixtureTask=$null
    $global:fixtureStart=$null
    $env:CODI_FIXTURE_FAILURE=$failure
    Write-Fixture $market $original
    Test-FixtureFailure { & $setup -PayloadRoot $Root } 'Task registration interrupted|cache was not created|Interrupted while stopping'
    Assert-Fixture ([IO.File]::Exists($receipt) -and -not $global:fixtureTask -and -not $global:fixtureStart) ('No recovery receipt after '+$failure)
    $incomplete=Read-Fixture $receipt
    Assert-Fixture ($incomplete.setupIncomplete -eq $true -and $incomplete.sourceRoot -eq $source -and $incomplete.marketplace -ceq 'personal') 'Invalid incomplete receipt'
    Assert-Fixture ((Read-Fixture $market).plugins.name -contains 'codex-quota-widget') 'Registered plugin missing from marketplace'
    $env:CODI_FIXTURE_FAILURE=''
    if ($failure -eq 'stop') {
        & $setup -PayloadRoot $Root
        Assert-Fixture ($global:fixtureTask -and $global:fixtureStart -eq $source -and -not (Read-Fixture $receipt).setupIncomplete) 'Retry did not complete installation'
    }
    $removals=$global:fixtureRemovals
    & (Join-Path $source 'scripts\uninstall.ps1')
    $names=(Read-Fixture $market).plugins.name
    Assert-Fixture ($global:fixtureRemovals -eq ($removals+1) -and -not $global:fixtureTask -and $names -notcontains 'codex-quota-widget' -and $names -contains 'other') 'Could not uninstall a partial registration'
}
# Exercise the real stop reader with a mock process and a BOMless UTF-8 path.
# A single Chinese character before a separator can swallow a JSON escape in CP936.
$stopReader=Join-Path $scripts 'fixture-stop-reader.ps1'
Copy-Item -LiteralPath (Join-Path $repo 'scripts\stop.ps1') -Destination $stopReader
$statePath=Join-Path $data 'launcher-state.json'
$expectedScript=Join-Path (Join-Path $Root ([string][char]0x4e2d)) 'plugins\codex-quota-widget\desktop\supervisor.ps1'
Write-Fixture $statePath (@{pid=2147483647;script=$expectedScript} | ConvertTo-Json)
& {
    . $stopReader
    Assert-Fixture ($state.script -ceq $expectedScript -and -not [IO.File]::Exists($statePath)) 'Stop misread the UTF-8 launcher state'
}
Write-Output 'isolated install tests passed'
