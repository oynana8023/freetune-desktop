import { useEffect, useState } from "react";
import { ImageDown } from "lucide-react";
import type { StatsRange, StatsSummary } from "../../../shared/types";
import { unwrap } from "../api";
import { friendlyError } from "../format";
import { fmtMinutes } from "../format";
import { renderReportPng } from "../reportImage";

const RANGES: { id: StatsRange; label: string }[] = [
  { id: "week", label: "近 7 天" },
  { id: "month", label: "近 30 天" },
  { id: "all", label: "全部" },
];

/** 听歌报告：只读本机统计，按 近 7 天 / 近 30 天 / 全部 汇总，可导出 PNG 分享图 */
export function ReportPanel() {
  const [range, setRange] = useState<StatsRange>("week");
  const [data, setData] = useState<StatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.stats.summary(range));
        if (!cancelled) setData(res);
      } catch (e) {
        if (!cancelled) setError(friendlyError(e, "听歌报告加载失败，请稍后重试"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [range, reloadKey]);

  const maxDay = data ? Math.max(1, ...data.days.map((d) => d.count)) : 1;
  const maxSlot = data ? Math.max(1, ...data.slots.map((s) => s.count)) : 1;
  const showBarLabel = (i: number, total: number) => total <= 7 || i === 0 || i === total - 1 || (i + 1) % 5 === 0;

  const exportImage = async () => {
    if (!data || exporting) return;
    setExporting(true);
    setExportNote(null);
    try {
      const label = RANGES.find((r) => r.id === data.range)?.label ?? "";
      const dataUrl = renderReportPng(data, label);
      const res = unwrap(await window.freetune.stats.exportImage(dataUrl, label.replace(/\s+/g, "")));
      if (res.saved) setExportNote(res.path ? `分享图已保存：${res.path}` : "分享图已保存");
    } catch (e) {
      setExportNote(`导出分享图失败：${friendlyError(e)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="report">
      <div className="report-tools">
        <div className="lib-tabs report-ranges" role="tablist" aria-label="统计范围">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              className={`lib-tab${range === r.id ? " is-active" : ""}`}
              onClick={() => {
                setRange(r.id);
                setExportNote(null);
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
        {data && data.plays > 0 && (
          <button type="button" className="btn-quiet report-export" disabled={exporting} onClick={() => void exportImage()}>
            <ImageDown size={14} strokeWidth={1.5} aria-hidden />
            {exporting ? "正在生成…" : "导出分享图"}
          </button>
        )}
      </div>
      {exportNote && (
        <p className="report-export-note" role="status">
          {exportNote}
        </p>
      )}

      {error ? (
        <div className="search-state is-error" role="alert">
          <p>听歌报告没取到：{error}</p>
          <div className="state-actions">
            <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
              重试
            </button>
          </div>
        </div>
      ) : !data ? (
        <div className="search-state" role="status">
          <p>正在整理听歌记录…</p>
        </div>
      ) : data.plays === 0 ? (
        <div className="search-state">
          <p>{data.hint}</p>
        </div>
      ) : (
        <div className={`report-body${loading ? " is-refreshing" : ""}`} aria-busy={loading}>
          <p className="report-hint">{data.hint}</p>

          <div className="report-tiles">
            <div className="report-tile">
              <span className="report-tile-value num">{data.plays}</span>
              <span className="report-tile-label">播放次数</span>
            </div>
            <div className="report-tile">
              <span className="report-tile-value num">{fmtMinutes(data.seconds)}</span>
              <span className="report-tile-label">听歌时长</span>
            </div>
            <div className="report-tile">
              <span className="report-tile-value num">{data.activeDays}</span>
              <span className="report-tile-label">活跃天数</span>
            </div>
            <div className="report-tile">
              <span className="report-tile-value">{data.topSlot || "—"}</span>
              <span className="report-tile-label">最常听的时段</span>
            </div>
          </div>

          <section className="report-card" aria-label="每日播放">
            <h3 className="report-card-title">每天听了多少</h3>
            <div className="report-chart" role="img" aria-label={`最近 ${data.days.length} 天每日播放次数`}>
              {data.days.map((d, i) => (
                <div className="report-col" key={d.date} title={`${d.date} · ${d.count} 次`}>
                  <div className="report-bar-wrap">
                    <span
                      className={`report-bar${d.count === 0 ? " is-zero" : ""}`}
                      style={{ height: `${Math.max(d.count > 0 ? 6 : 2, Math.round((d.count / maxDay) * 100))}%` }}
                    />
                  </div>
                  <span className="report-bar-label num">{showBarLabel(i, data.days.length) ? d.label : ""}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="report-grid">
            <section className="report-card" aria-label="常听歌曲">
              <h3 className="report-card-title">常听歌曲</h3>
              <ol className="report-list">
                {data.topSongs.map((s, i) => (
                  <li key={s.key} className="report-row">
                    <span className="report-rank num">{i + 1}</span>
                    <span className="report-row-main">
                      <span className="report-row-title">{s.title}</span>
                      <span className="report-row-sub">{s.artist}</span>
                    </span>
                    <span className="report-row-count num">{s.count} 次</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="report-card" aria-label="常听歌手">
              <h3 className="report-card-title">常听歌手</h3>
              <ol className="report-list">
                {data.topArtists.map((a, i) => (
                  <li key={a.name} className="report-row">
                    <span className="report-rank num">{i + 1}</span>
                    <span className="report-row-main">
                      <span className="report-row-title">{a.name}</span>
                    </span>
                    <span className="report-row-count num">{a.count} 次</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="report-card" aria-label="时段分布">
              <h3 className="report-card-title">什么时候听得多</h3>
              <ul className="report-slots">
                {data.slots.map((s) => (
                  <li key={s.slot} className="report-slot">
                    <span className="report-slot-label">{s.label}</span>
                    <span className="report-slot-track" aria-hidden>
                      <span
                        className="report-slot-bar"
                        style={{ width: `${Math.round((s.count / maxSlot) * 100)}%` }}
                      />
                    </span>
                    <span className="report-slot-count num">{s.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <p className="report-foot num">
            累计 {data.totalPlays} 次播放 · 约 {fmtMinutes(data.totalSeconds)} · 记录只存在这台电脑上
          </p>
        </div>
      )}
    </div>
  );
}
