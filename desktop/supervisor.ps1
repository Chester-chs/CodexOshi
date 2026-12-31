param([Parameter(Mandatory=$true)][string]$DataDir)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../scripts/common.ps1')
Import-CodiWindowApi -Root (Split-Path -Parent $PSScriptRoot) -DataDirectory $DataDir
. (Join-Path $PSScriptRoot 'bridge-cleanup.ps1')
[QuotaWindows]::DetachConsole()
$composerObserver=$false
try { Import-CodiComposerObserver -Root (Split-Path -Parent $PSScriptRoot) -DataDirectory $DataDir; $composerObserver=$true }
catch { [IO.File]::WriteAllText((Join-Path $DataDir 'composer-observer-error.log'),$_.Exception.Message) }
$utf8 = New-Object Text.UTF8Encoding($false)
$process = $null
$attached = ''
$lastAttachAttempt=[DateTime]::MinValue
$errorTask = $null
$pipe = $null
$writer = $null
$bridge = $null
$overlay = 0L
$lastStart = [DateTime]::MinValue
$lastState = ''
$heartbeat = [DateTime]::MinValue
$stopFile = Join-Path $DataDir 'stop.request'
if (Test-Path -LiteralPath $stopFile) { Remove-Item -LiteralPath $stopFile }
try {
    while (-not (Test-Path -LiteralPath $stopFile)) {
        $enabledFile = Join-Path $DataDir 'enabled.json'
        $enabled = (Test-Path -LiteralPath $enabledFile) -and ((Get-Content -LiteralPath $enabledFile -Raw | ConvertFrom-Json).enabled -eq $true)
        $hostState = [QuotaWindows]::Probe()
        if ($composerObserver -and $hostState.visible) {
            $b=$hostState.bounds
            $hostState['composer']=[CodiComposerObserver]::Poll([long]$hostState.window,$b.x,$b.y,$b.width,$b.height)
        }
        $hostState['nativeInput']=[QuotaWindows]::FollowMetrics()
        if ($process -and $process.HasExited) {
            [QuotaWindows]::StopFollowing()
            Close-CodiBridge -Writer $writer -Pipe $pipe
            $writer=$null; $pipe=$null
            if ($errorTask.IsCompleted) { [IO.File]::WriteAllText((Join-Path $DataDir 'desktop-error.log'),$errorTask.Result,$utf8) }
            $process.Dispose(); $process=$null; $overlay=0L; $attached=''
        }
        if ($enabled -and $hostState.hostAlive -and -not $process -and ([DateTime]::UtcNow-$lastStart).TotalSeconds -ge 4) {
            $lastStart=[DateTime]::UtcNow
            $start=New-Object Diagnostics.ProcessStartInfo
            $start.FileName=Join-Path $DataDir 'desktop-runtime\node_modules\electron\dist\electron.exe'
            $start.Arguments='"'+(Join-Path $PSScriptRoot 'main.cjs')+'" --data "'+$DataDir+'"'
            $start.UseShellExecute=$false; $start.CreateNoWindow=$true
            $start.RedirectStandardOutput=$true; $start.RedirectStandardError=$true
            $start.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
            $process=New-Object Diagnostics.Process
            $process.StartInfo=$start
            if (-not $process.Start()) { throw 'Electron did not start.' }
            $errorTask=$process.StandardError.ReadToEndAsync()
            $lastState=''
        }
        if ($process -and -not $process.HasExited) {
            if (-not $enabled -or -not $hostState.hostAlive) {
                if ($writer -and -not (Send-CodiBridge -Writer $writer -Message (@{token=$bridge.token;state=@{stop=$true}} | ConvertTo-Json -Compress))) {
                    [QuotaWindows]::StopFollowing()
                    Close-CodiBridge -Writer $writer -Pipe $pipe
                    $writer=$null; $pipe=$null; $overlay=0L; $attached=''
                }
            } else {
                if (-not $pipe) {
                    $candidate=Read-CodiBridgeCandidate -Path (Join-Path $DataDir 'bridge.json')
                    if ($candidate -and $candidate.pid -eq $process.Id) {
                        $bridge=$candidate
                        try {
                            $pipe=New-Object IO.Pipes.NamedPipeClientStream('.', $bridge.pipe, [IO.Pipes.PipeDirection]::Out)
                            $pipe.Connect(1000)
                            $writer=New-Object IO.StreamWriter($pipe,$utf8)
                            $writer.AutoFlush=$true
                            $overlay=[long]$bridge.hwnd
                            [QuotaWindows]::ConfigureOverlay($overlay) | Out-Null
                        } catch {
                            Close-CodiBridge -Writer $writer -Pipe $pipe
                            $writer=$null; $pipe=$null; $overlay=0L; $attached=''
                        }
                    }
                }
                $attachment=Update-CodiAttachment -Overlay $overlay -HostWindow $hostState.window -Attached $attached -LastAttempt $lastAttachAttempt
                $attached=$attachment.window; $lastAttachAttempt=$attachment.lastAttempt
                $hostState['attached']=($attached -eq $hostState.window -and [QuotaWindows]::IsFollowing())
                $hostState['revision']=[QuotaWindows]::VisibilityRevision()
                $hostState['nativeWheel']=[QuotaWindows]::DrainWheels()
                $hostState['outsideClick']=[QuotaWindows]::DrainOutsideClick()
                $hostState['gapClick']=[QuotaWindows]::DrainGapClick()
                $hostState.Remove('mouseButtons') | Out-Null; $hostState.Remove('mouseSampleAt') | Out-Null
                # Ordinary location changes stay native; Chromium only needs dimensions / DPI.
                $hostState.bounds = @{width=$hostState.bounds.width;height=$hostState.bounds.height}
                $serialized=$hostState | ConvertTo-Json -Depth 6 -Compress
                if ($writer -and ($serialized -ne $lastState -or ([DateTime]::UtcNow-$heartbeat).TotalSeconds -ge 1)) {
                    if (Send-CodiBridge -Writer $writer -Message (@{token=$bridge.token;state=$hostState} | ConvertTo-Json -Depth 8 -Compress)) {
                        $lastState=$serialized; $heartbeat=[DateTime]::UtcNow
                    } else {
                        [QuotaWindows]::StopFollowing()
                        Close-CodiBridge -Writer $writer -Pipe $pipe
                        $writer=$null; $pipe=$null; $overlay=0L; $attached=''
                    }
                }
            }
        }
        Start-Sleep -Milliseconds 100
    }
} finally {
    [QuotaWindows]::StopFollowing()
    if ($process -and -not $process.HasExited) {
        try { if ($writer) { $writer.WriteLine((@{token=$bridge.token;state=@{stop=$true}} | ConvertTo-Json -Compress)) } } catch {}
        if (-not $process.WaitForExit(3000)) { $process.Kill() }
    }
    if ($process) { $process.Dispose() }
    Close-CodiBridge -Writer $writer -Pipe $pipe
}
