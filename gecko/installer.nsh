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
