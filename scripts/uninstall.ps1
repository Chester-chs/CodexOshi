. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'install-support.ps1')
$context=Get-CodiInstallContext -Removing
$codex=Get-CodexExecutable
$lock=Enter-CodiInstallLock
try {
    Get-CodiInstallRecovery
    # A locked Codex MCP cache can make plugin removal fail. Leave startup
    # and the marketplace intact until the CLI confirms removal.
    & $codex plugin remove ('codex-quota-widget@'+$context.Receipt.marketplace)
    if ($LASTEXITCODE) { throw 'Codex plugin removal failed. Close Codex fully and rerun uninstall.' }
    $context=Get-CodiCurrentContext $context
    & (Join-Path $PSScriptRoot 'stop.ps1')
    if ($context.Task -and (Get-CodiInstallTask $context.StableRoot $context.CacheRoot $context.ActiveRoot)) {
        Unregister-ScheduledTask -TaskName 'Codex Quota Widget' -TaskPath '\' -Confirm:$false
    }
    $market=(Get-CodiCurrentContext $context).Market
    if (@($market.plugins | Where-Object name -eq 'codex-quota-widget').Count) {
        $market.plugins=@($market.plugins | Where-Object name -ne 'codex-quota-widget')
        Write-JsonAtomic $context.MarketPath $market
    }
    Write-Output 'Plugin removed. User data has been retained.'
} finally { $lock.Dispose() }
