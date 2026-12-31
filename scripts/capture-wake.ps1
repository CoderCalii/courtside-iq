param([switch]$Install,[switch]$Disable)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$python = Join-Path $root ".venv\Scripts\python.exe"
$worker = "NBA Intelligence Desk - Enzo"
$timer = "NBA Intelligence Desk - Pregame AC"
$refresh = "NBA Intelligence Desk - Refresh wake times"
$owner = "NBA Intelligence Desk capture schedule in $root"
foreach ($name in @($timer,$refresh)) {
    $existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($existing -and $existing.Description -ne $owner) { throw "Task name already used: $name" }
}
if ($Disable) {
    foreach ($name in @($refresh,$timer)) {
        if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $name -Confirm:$false
        }
    }
    return
}
$task = Get-ScheduledTask -TaskName $worker
if ($task.Actions.WorkingDirectory -ne $root -or $task.Actions.Arguments -ne "-m backend.worker" -or $task.Settings.MultipleInstances -ne "IgnoreNew") {
    throw "Unexpected Enzo task configuration"
}
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Push-Location $root
try {
    $times = @(& $python -m backend.wake)
    if ($LASTEXITCODE -ne 0) { throw "Could not read schedule" }
} finally { Pop-Location }
$triggers = @(foreach ($instant in $times) {
    $local = [DateTimeOffset]::Parse($instant).LocalDateTime
    if ($local -gt (Get-Date)) { New-ScheduledTaskTrigger -Once -At $local }
})
if ($triggers.Count) {
    $settings = New-ScheduledTaskSettingsSet -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
    if (!$settings.DisallowStartIfOnBatteries -or !$settings.StopIfGoingOnBatteries) { throw "AC power required" }
    $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\schtasks.exe" -Argument ('/Run /TN "' + $worker + '"') -WorkingDirectory $root
    Register-ScheduledTask -TaskName $timer -Description $owner -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Out-Null
} elseif (Get-ScheduledTask -TaskName $timer -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $timer -Confirm:$false
}
if ($Install) {
    $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -WorkingDirectory $root -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "' + $PSCommandPath + '"')
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddHours(1) -RepetitionInterval (New-TimeSpan -Hours 1)
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
    Register-ScheduledTask -TaskName $refresh -Description $owner -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
}
Write-Output "Scheduled $($triggers.Count) AC pregame windows."
