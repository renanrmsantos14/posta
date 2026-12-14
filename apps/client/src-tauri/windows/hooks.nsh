; Migração Posta -> RenanMail no Windows. O instalador do Tauri guarda a pasta, a entrada em
; "Programas e Recursos" e os atalhos pelo nome do produto; com o nome novo, a atualização
; instalaria ao lado da antiga. Aqui a antiga sai (sem apagar os dados: ficam na pasta do
; identificador br.com.renan.posta, a mesma do RenanMail) e o "iniciar com o Windows" é levado junto.
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Posta" "UninstallString"
  ${If} $R0 != ""
    ExecWait '$R0 /S'
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Posta"
  ${EndIf}
  Delete "$SMPROGRAMS\Posta.lnk"
  Delete "$DESKTOP\Posta.lnk"
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Posta"
  ${If} $R1 != ""
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Posta"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "RenanMail" '"$INSTDIR\${MAINBINARYNAME}.exe" --minimized'
  ${EndIf}
  ; O Tauri não cria o atalho do Menu Iniciar quando o instalador roda pelo atualizador (/UPDATE).
  ; Quem migrou de Posta pelo atualizador perdeu o Posta.lnk (apagado acima) e ficou sem atalho, e
  ; sem ele o Windows não identifica o app (AUMID br.com.renan.posta) no Menu Iniciar. Recria se faltar.
  ${If} $NoShortcutMode <> 1
  ${AndIfNot} ${FileExists} "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  ${AndIfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend

; Chaves do programa de email (gravadas pelo app a cada início, ver src/default_mail.rs).
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\Classes\RenanMail.mailto"
    DeleteRegKey HKCU "Software\Clients\Mail\RenanMail"
    DeleteRegValue HKCU "Software\RegisteredApplications" "RenanMail"
  ${EndIf}
!macroend
