; FreeTune NSIS 安装向导文案与外观定制（electron-builder assisted installer）
; 品牌图资源为真正的 24 位 BMP：header 150x57、sidebar 164x314

!ifndef BUILD_UNINSTALLER
  !define MUI_DIRECTORYPAGE_TEXT_TOP "选择 FreeTune 的安装位置，点击「下一步」开始安装。"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "安装到："

  !define MUI_FINISHPAGE_TITLE "FreeTune 已就绪"
  !define MUI_FINISHPAGE_TEXT "安装完成，感谢使用 FreeTune。$\r$\n$\r$\n本地优先的音乐空间，凭据只保存在你的电脑上。"
  !define MUI_FINISHPAGE_RUN_TEXT "立即启动 FreeTune"

  Var FTKeepDir

  ; 覆盖更新 / 重装时继承原有用户数据（主题、设置、登录、插件、曲库、本地封面、字体、统计等）。
  ; electron-builder 的旧卸载器会清空整个安装目录（包括 FreeTuneData），
  ; 因此在旧卸载器运行前先把持久数据复制到安装目录外的兄弟目录，安装完成后再还原。
  !macro FT_FAIL_COPY
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "无法备份现有用户数据，安装已取消。请关闭 FreeTune 后重试。" /SD IDOK
      SetErrorLevel 1
      Quit
    ${EndIf}
  !macroend

  !macro FT_BACKUP_FILE NAME
    ${If} ${FileExists} "$INSTDIR\FreeTuneData\${NAME}"
      nsExec::ExecToLog `"$SYSDIR\xcopy.exe" "$INSTDIR\FreeTuneData\${NAME}" "$FTKeepDir\" /H /Y /Q /R`
      !insertmacro FT_FAIL_COPY
    ${EndIf}
  !macroend

  !macro FT_BACKUP_DIR NAME
    ${If} ${FileExists} "$INSTDIR\FreeTuneData\${NAME}\*.*"
      nsExec::ExecToLog `"$SYSDIR\xcopy.exe" "$INSTDIR\FreeTuneData\${NAME}" "$FTKeepDir\${NAME}\" /E /I /H /Y /Q /R`
      !insertmacro FT_FAIL_COPY
    ${EndIf}
  !macroend

  !macro customInit
    StrCpy $FTKeepDir "$INSTDIR.ftbackup"

    ; 上次更新中断导致数据只在备份里：先还原回原位，再继续本次安装
    ${IfNot} ${FileExists} "$INSTDIR\FreeTuneData\*.*"
      ${AndIf} ${FileExists} "$FTKeepDir\*.*"
      ClearErrors
      Rename "$FTKeepDir" "$INSTDIR\FreeTuneData"
      ${If} ${Errors}
        CreateDirectory "$INSTDIR\FreeTuneData"
        nsExec::ExecToLog `"$SYSDIR\xcopy.exe" "$FTKeepDir\*" "$INSTDIR\FreeTuneData\" /E /I /H /Y /Q /R`
        Pop $0
        RMDir /r "$FTKeepDir"
      ${EndIf}
    ${EndIf}

    ${If} ${FileExists} "$INSTDIR\FreeTuneData\*.*"
      ; 清理残留备份后重新做一份最新备份
      RMDir /r "$FTKeepDir"
      CreateDirectory "$FTKeepDir"

      !insertmacro FT_BACKUP_FILE settings.json
      !insertmacro FT_BACKUP_FILE credentials.json
      !insertmacro FT_BACKUP_FILE library.json
      !insertmacro FT_BACKUP_FILE stats.json
      !insertmacro FT_BACKUP_FILE weather-cache.json

      !insertmacro FT_BACKUP_DIR plugins
      !insertmacro FT_BACKUP_DIR fonts
      !insertmacro FT_BACKUP_DIR local-covers
      !insertmacro FT_BACKUP_DIR skins
      !insertmacro FT_BACKUP_DIR backgrounds

      ; 渲染层偏好（搜索历史、音质、曲库排序等）存在 Chromium Local Storage，尽力复制
      ${If} ${FileExists} "$INSTDIR\FreeTuneData\Local Storage\*.*"
        nsExec::ExecToLog `"$SYSDIR\xcopy.exe" "$INSTDIR\FreeTuneData\Local Storage" "$FTKeepDir\Local Storage\" /E /I /H /Y /Q /R`
        Pop $0
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customInstall
    ${If} ${FileExists} "$FTKeepDir\*.*"
      ${IfNot} ${FileExists} "$INSTDIR\FreeTuneData\*.*"
        ClearErrors
        Rename "$FTKeepDir" "$INSTDIR\FreeTuneData"
        ${If} ${Errors}
          nsExec::ExecToLog `"$SYSDIR\xcopy.exe" "$FTKeepDir\*" "$INSTDIR\FreeTuneData\" /E /I /H /Y /Q /R`
          Pop $0
          ${If} $0 == 0
            RMDir /r "$FTKeepDir"
          ${Else}
            MessageBox MB_ICONSTOP "旧版本数据备份在 $FTKeepDir，未能自动还原。请手动把它复制为 $INSTDIR\FreeTuneData。" /SD IDOK
          ${EndIf}
        ${EndIf}
      ${Else}
        ; 原数据目录仍在（未经过旧卸载器清理），原目录为准，丢弃备份
        RMDir /r "$FTKeepDir"
      ${EndIf}
    ${EndIf}
    StrCpy $FTKeepDir ""
  !macroend
!endif
