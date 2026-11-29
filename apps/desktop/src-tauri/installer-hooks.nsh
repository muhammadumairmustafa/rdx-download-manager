!macro NSIS_HOOK_PREINSTALL
    ; Stop running RDX processes before replacing executables during upgrade/reinstall
    nsExec::Exec 'taskkill /F /IM rdx-desktop.exe'
    nsExec::Exec 'taskkill /F /IM rdx-browser-bridge.exe'
    Sleep 800
!macroend

!macro NSIS_HOOK_POSTINSTALL
    ; Register RDX to start minimized in the system tray at Windows login
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "RDX" '"$INSTDIR\rdx-desktop.exe" --minimized'

    ; Launch RDX silently in the tray so it immediately initializes native host registration & IPC
    Exec '"$INSTDIR\rdx-desktop.exe" --minimized'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
    nsExec::Exec 'taskkill /F /IM rdx-desktop.exe'
    nsExec::Exec 'taskkill /F /IM rdx-browser-bridge.exe'
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "RDX"
    DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.rdx.bridge"
    DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\com.rdx.bridge"
    DeleteRegKey HKCU "Software\Chromium\NativeMessagingHosts\com.rdx.bridge"
    DeleteRegKey HKCU "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.rdx.bridge"
!macroend
