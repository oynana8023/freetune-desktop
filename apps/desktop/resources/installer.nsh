; FreeTune NSIS 安装向导文案与外观定制（electron-builder assisted installer）
; 品牌图资源为真正的 24 位 BMP：header 150x57、sidebar 164x314

!ifndef BUILD_UNINSTALLER
  !define MUI_DIRECTORYPAGE_TEXT_TOP "选择 FreeTune 的安装位置，点击「下一步」开始安装。"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "安装到："

  !define MUI_FINISHPAGE_TITLE "FreeTune 已就绪"
  !define MUI_FINISHPAGE_TEXT "安装完成，感谢使用 FreeTune。$\r$\n$\r$\n本地优先的音乐空间，凭据只保存在你的电脑上。"
  !define MUI_FINISHPAGE_RUN_TEXT "立即启动 FreeTune"
!endif
