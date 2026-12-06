; Install the official NDI Runtime silently as part of ChurchFlow setup.
; This hook runs on every setup/update, but skips installation when the runtime
; DLL is already present on the machine.

!macro customInstall
  DetailPrint "Checking for the NDI Runtime..."

  IfFileExists "$PROGRAMFILES64\NDI\NDI 6 Runtime\v6\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES64\NDI\NDI 6 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES\NDI\NDI 6 Runtime\v6\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES\NDI\NDI 6 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES64\NDI\NDI 5 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES64\NDI\NDI 5 Runtime\v5\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$PROGRAMFILES\NDI\NDI 5 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed
  IfFileExists "$SYSDIR\Processing.NDI.Lib.x64.dll" ndi_runtime_already_installed

  DetailPrint "Installing the NDI Runtime..."
  IfFileExists "$INSTDIR\resources\NDI 6 Runtime.exe" 0 ndi_runtime_installer_missing
  ExecWait '"$INSTDIR\resources\NDI 6 Runtime.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-' $0
  IntCmp $0 0 ndi_runtime_install_complete ndi_runtime_install_failed ndi_runtime_install_failed

ndi_runtime_already_installed:
  DetailPrint "A compatible NDI Runtime was found. Skipping runtime installation."
  Goto ndi_runtime_install_complete

ndi_runtime_installer_missing:
  MessageBox MB_ICONSTOP|MB_OK "ChurchFlow could not find its bundled NDI Runtime installer. Setup cannot complete."
  Abort

ndi_runtime_install_failed:
  MessageBox MB_ICONSTOP|MB_OK "ChurchFlow could not install the NDI Runtime. Please restart setup and try again."
  Abort

ndi_runtime_install_complete:
!macroend
