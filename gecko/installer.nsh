; Windows won't start programs from a new folder directly in %LOCALAPPDATA% on this setup, so it lives in Programs.
; Drift keeps everything in one folder: %LOCALAPPDATA%\Programs\Drift (App, Profile, Updates).
!macro preInit
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\Drift\App"
  ClearErrors
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\Drift\App"
  SetRegView 32
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\Drift\App"
  ClearErrors
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\Drift\App"
  ClearErrors
!macroend

; Drift registers itself as a browser on each start; remove that when it's uninstalled.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Drift"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Drift"
    DeleteRegKey HKCU "Software\Classes\DriftURL"
    DeleteRegKey HKCU "Software\Classes\DriftHTML"
    DeleteRegKey HKCU "Software\Classes\DriftXHTML"
    DeleteRegKey HKCU "Software\Classes\DriftSVG"
    DeleteRegKey HKCU "Software\Classes\DriftPDF"
    DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "DriftHTML"
    DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "DriftHTML"
    DeleteRegValue HKCU "Software\Classes\.xhtml\OpenWithProgids" "DriftXHTML"
    DeleteRegValue HKCU "Software\Classes\.svg\OpenWithProgids" "DriftSVG"
    DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "DriftPDF"
  ${endIf}
!macroend
