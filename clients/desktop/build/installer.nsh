; Xernerx Pulse NSIS Installer Hooks
; Cleanly stops the Pre-Login Boot Service (and its cmd.exe / boot-agent / cloudflared children)
; before upgrading or uninstalling, and restarts it automatically after an upgrade.

!macro _pulseStopBootAgent
  nsExec::ExecToLog `schtasks.exe /End /TN "XernerxPulseBootAgent"`
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.CommandLine -and ($$_.CommandLine -like '*boot-agent.js*' -or $$_.CommandLine -like '*run-boot-agent.cmd*' -or ($$_.Name -like 'cloudflared*' -and $$_.CommandLine -like '*Xernerx Pulse*')) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
  Sleep 500
!macroend

!macro customInit
  !insertmacro _pulseStopBootAgent
!macroend

!macro customUnInit
  !insertmacro _pulseStopBootAgent
!macroend

!macro customInstall
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "if (Test-Path (Join-Path $$env:ProgramData 'Xernerx Pulse\state\installed.json')) { Start-ScheduledTask -TaskName 'XernerxPulseBootAgent' -ErrorAction SilentlyContinue }"`
!macroend

!macro customUnInstall
  !insertmacro _pulseStopBootAgent
  ${ifNot} ${isUpdated}
    nsExec::ExecToLog `schtasks.exe /Delete /TN "XernerxPulseBootAgent" /F`
    nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $$env:ProgramData 'Xernerx Pulse\state\installed.json'), (Join-Path $$env:ProgramData 'Xernerx Pulse\state\status.json')"`
  ${endIf}
!macroend
