import type { StatsSummary } from "../../shared/types";
import { fmtMinutes } from "../../shared/format";

const W = 720;
const H = 1000;
const PAD = 48;
const FONT = '"MiSans", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif';

function ellipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(24, 36, 32, 0.10)";
  ctx.stroke();
}

/** 把听歌报告绘成 2x 分享图（PNG dataURL），配色跟随晨雾默认皮肤 */
export function renderReportPng(data: StatsSummary, rangeLabel: string): string {
  const scale = 2;
  const cv = document.createElement("canvas");
  cv.width = W * scale;
  cv.height = H * scale;
  const ctx = cv.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  ctx.scale(scale, scale);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = "#f6f8f7";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#2f8f7f";
  ctx.fillRect(PAD, 44, 28, 4);

  ctx.fillStyle = "#1e2a27";
  ctx.font = `600 30px ${FONT}`;
  ctx.fillText("FreeTune 听歌报告", PAD, 84);

  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  ctx.fillStyle = "#5c6b67";
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText(`${rangeLabel || "听歌报告"} · ${ymd}`, PAD, 112);

  ctx.fillStyle = "#5c6b67";
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText(ellipsis(ctx, data.hint, W - PAD * 2), PAD, 144);

  // 四格总览
  const tileGap = 12;
  const tileW = (W - PAD * 2 - tileGap) / 2;
  const tileH = 96;
  const tiles: [string, string][] = [
    [String(data.plays), "播放次数"],
    [fmtMinutes(data.seconds), "听歌时长"],
    [String(data.activeDays), "活跃天数"],
    [data.topSlot || "—", "最常听的时段"],
  ];
  tiles.forEach(([value, label], i) => {
    const x = PAD + (i % 2) * (tileW + tileGap);
    const y = 170 + Math.floor(i / 2) * (tileH + tileGap);
    card(ctx, x, y, tileW, tileH);
    ctx.fillStyle = "#1e2a27";
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(ellipsis(ctx, value, tileW - 32), x + 18, y + 48);
    ctx.fillStyle = "#5c6b67";
    ctx.font = `400 14px ${FONT}`;
    ctx.fillText(label, x + 18, y + 74);
  });

  // 常听歌曲
  const songCardY = 392;
  const songCardH = 250;
  card(ctx, PAD, songCardY, W - PAD * 2, songCardH);
  ctx.fillStyle = "#1e2a27";
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText("常听歌曲", PAD + 20, songCardY + 36);
  ctx.strokeStyle = "rgba(24, 36, 32, 0.08)";
  ctx.beginPath();
  ctx.moveTo(PAD + 20, songCardY + 52);
  ctx.lineTo(W - PAD - 20, songCardY + 52);
  ctx.stroke();
  data.topSongs.slice(0, 5).forEach((s, i) => {
    const y = songCardY + 86 + i * 38;
    ctx.fillStyle = "#2f8f7f";
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(String(i + 1), PAD + 20, y);
    const countText = `${s.count} 次`;
    ctx.fillStyle = "#5c6b67";
    ctx.font = `400 14px ${FONT}`;
    const countW = ctx.measureText(countText).width;
    ctx.fillText(countText, W - PAD - 20 - countW, y);
    ctx.fillStyle = "#1e2a27";
    ctx.font = `500 15px ${FONT}`;
    const titleMax = W - PAD * 2 - 40 - 36 - countW - 16;
    ctx.fillText(ellipsis(ctx, `${s.title} — ${s.artist}`, titleMax), PAD + 46, y);
  });

  // 常听歌手
  const artistCardY = 660;
  const artistCardH = 180;
  card(ctx, PAD, artistCardY, W - PAD * 2, artistCardH);
  ctx.fillStyle = "#1e2a27";
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText("常听歌手", PAD + 20, artistCardY + 36);
  ctx.strokeStyle = "rgba(24, 36, 32, 0.08)";
  ctx.beginPath();
  ctx.moveTo(PAD + 20, artistCardY + 52);
  ctx.lineTo(W - PAD - 20, artistCardY + 52);
  ctx.stroke();
  data.topArtists.slice(0, 3).forEach((a, i) => {
    const y = artistCardY + 84 + i * 36;
    ctx.fillStyle = "#2f8f7f";
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(String(i + 1), PAD + 20, y);
    const countText = `${a.count} 次`;
    ctx.fillStyle = "#5c6b67";
    ctx.font = `400 14px ${FONT}`;
    const countW = ctx.measureText(countText).width;
    ctx.fillText(countText, W - PAD - 20 - countW, y);
    ctx.fillStyle = "#1e2a27";
    ctx.font = `500 15px ${FONT}`;
    const nameMax = W - PAD * 2 - 40 - 36 - countW - 16;
    ctx.fillText(ellipsis(ctx, a.name, nameMax), PAD + 46, y);
  });

  ctx.fillStyle = "#8d9a96";
  ctx.font = `400 13px ${FONT}`;
  ctx.fillText(
    ellipsis(ctx, `累计 ${data.totalPlays} 次播放 · 约 ${fmtMinutes(data.totalSeconds)} · 记录只存在这台电脑上`, W - PAD * 2),
    PAD,
    H - 52
  );
  ctx.textAlign = "right";
  ctx.fillText("FreeTune 桌面端", W - PAD, H - 52);
  ctx.textAlign = "left";

  return cv.toDataURL("image/png");
}
