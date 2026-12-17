import { useEffect, useState } from "react";
import type { StatsRange, StatsSummary } from "../../../shared/types";
import { errMessage, unwrap } from "../api";

const RANGES: { id: StatsRange; label: string }[] = [
  { id: "week", label: "近 7 天" },
  { id: "month", label: "近 30 天" },
  { id: "all", label: "全部" },
];

function fmtMinutes(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return s > 0 ? `${s} 秒` : "0 分钟";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} 小时 ${rem} 分` : `${h} 小时`;
}

/** 听歌报告：只读本机统计，按 近 7 天 / 近 30 天 / 全部 汇总 */
export function ReportPanel() {
  const [range, setRange] = useState<StatsRange>("week");
  const [data, setData] = useState<StatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.stats.summary(range));
        if (!cancelled) setData(res);
      } catch (e) {
        if (!cancelled) setError(errMessage(e));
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

  return (
    <div className="report">
      <div className="lib-tabs report-ranges" role="tablist" aria-label="统计范围">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={range === r.id}
            className={`lib-tab${range === r.id ? " is-active" : ""}`}
            onClick={() => setRange(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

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
