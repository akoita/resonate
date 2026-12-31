; Installs for the current user without asking "for anyone or only for me".
; A copy installed for everyone needs the administrator prompt at every update.
; Copies already installed that way keep working as before.
!macro customInstallMode
  ${if} $hasPerMachineInstallation != "1"
    StrCpy $isForceCurrentInstall "1"
  ${endIf}
!macroend
