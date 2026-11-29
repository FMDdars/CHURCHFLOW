; Install the official NDI Runtime interactively after ChurchFlow files are installed.
; The official NDI setup displays its own licence terms for the user to accept.
!macro customInstall
  IfFileExists "$PROGRAMFILES64\NDI\NDI 6 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_present 0
  IfFileExists "$PROGRAMFILES\NDI\NDI 6 Runtime\Processing.NDI.Lib.x64.dll" ndi_runtime_present 0
  IfFileExists "$INSTDIR\resources\NDI 6 Runtime.exe" 0 ndi_runtime_missing
  DetailPrint "Starting the official NDI 6 Runtime installer..."
  ExecWait '"$INSTDIR\resources\NDI 6 Runtime.exe" /NORESTART' $0
  IntCmp $0 0 ndi_runtime_done ndi_runtime_failed ndi_runtime_failed
ndi_runtime_present:
  DetailPrint "NDI 6 Runtime is already installed."
  Goto ndi_runtime_done
ndi_runtime_missing:
  MessageBox MB_ICONEXCLAMATION|MB_OK "The NDI 6 Runtime installer was not found. ChurchFlow is installed, but NDI output will need the official runtime installed separately."
  Goto ndi_runtime_done
ndi_runtime_failed:
  MessageBox MB_ICONEXCLAMATION|MB_OK "NDI Runtime setup did not complete. ChurchFlow is installed, but NDI output may remain unavailable until the official NDI 6 Runtime is installed."
ndi_runtime_done:
!macroend
