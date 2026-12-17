# FreeTune Desktop

插件驱动音源的桌面音乐播放器（Electron + React 19 + TypeScript）。
音源能力来自 [freetune-music-sources](https://gitee.com/star_en/freetune-music-sources) 插件订阅（协议 v2）。

## 结构

```
apps/desktop/        Electron 应用（main / preload / renderer）
packages/hub/        @freetune/hub 共享契约核心（错误码/身份/能力/合并/取流决策）
```

## 开发

```bash
npm install
npm run dev        # electron-vite dev
npm run build      # electron-vite build
npm run typecheck
npm test           # hub 单测
```

## 设计原则

- 默认主题「晨雾」：干净清爽治愈，浅色中性面 + 单一强调色（`#2F8F7F`）
- 去 AI 感红线：无渐变文字 / 彩光 / emoji 图标 / 粒子，4px 网格，强调色每屏 ≤3 处
- 天气：Open-Meteo（免 key），首启定位授权弹窗，拒绝默认城市 = 重庆，可手动改
- 合约优先：错误分类按 `error.type`，文案正则仅作无 code 老插件的兜底
- 合规：只接公开免费接口，不破解 VIP，不收集用户数据
