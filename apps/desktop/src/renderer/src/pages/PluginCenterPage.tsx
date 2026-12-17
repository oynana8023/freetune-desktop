import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, LogIn, LogOut, RefreshCw, User } from "lucide-react";
import type { AccountInfo, AuthStatus, CheckInResult, PluginMeta } from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { CAPABILITY_LABELS } from "../normalize";
import { coverSrc } from "../media";

interface Props {
  plugins: PluginMeta[];
  manifestVersion: string;
  refreshing: boolean;
  authVersion: number;
  onRefresh: () => void;
  onOpenLogin: (platform: string) => void;
  onLogout: (platform: string) => void;
}

interface AuthEntry {
  status?: AuthStatus;
  account?: AccountInfo | null;
  loading: boolean;
  error?: string;
}

interface CheckInEntry {
  busy?: boolean;
  result?: CheckInResult;
  error?: string;
}

function vipText(account: AccountInfo | null | undefined, status: AuthStatus | undefined): string {
  const name = account?.nickname || status?.nickname || status?.userName || "";
  const vip = account?.vipType && account.vipType > 0;
  if (vip) {
    const end = account?.vipEndTime ? new Date(account.vipEndTime < 1e12 ? account.vipEndTime * 1000 : account.vipEndTime) : null;
    const endText = end && !Number.isNaN(end.getTime()) ? ` · 到期 ${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}` : "";
    return `${name || "已登录"} · 会员${endText}`;
  }
  return name || "已登录";
}

/** 插件中心：订阅源状态 + 各音源能力徽章 + 账号登录/签到 */
export function PluginCenterPage({ plugins, manifestVersion, refreshing, authVersion, onRefresh, onOpenLogin, onLogout }: Props) {
  const [auth, setAuth] = useState<Record<string, AuthEntry>>({});
  const [checkins, setCheckins] = useState<Record<string, CheckInEntry>>({});

  const loadAuth = useCallback(async () => {
    const targets = plugins.filter((p) => !p.failed && p.capabilities.includes("login"));
    await Promise.all(
      targets.map(async (p) => {
        setAuth((prev) => ({ ...prev, [p.platform]: { ...(prev[p.platform] ?? { loading: true }), loading: true, error: undefined } }));
        try {
          const status = unwrap(await window.freetune.plugins.authStatus(p.platform));
          let account: AccountInfo | null = null;
          if (status?.loggedIn && p.capabilities.includes("account")) {
            try {
              account = unwrap(await window.freetune.plugins.accountInfo(p.platform));
            } catch {
              account = null;
            }
          }
          setAuth((prev) => ({ ...prev, [p.platform]: { status, account, loading: false } }));
        } catch (e) {
          setAuth((prev) => ({
            ...prev,
            [p.platform]: { ...(prev[p.platform] ?? { loading: false }), loading: false, error: errMessage(e) },
          }));
        }
      })
    );
  }, [plugins]);

  useEffect(() => {
    void loadAuth();
  }, [loadAuth, authVersion]);

  const checkIn = async (platform: string) => {
    setCheckins((prev) => ({ ...prev, [platform]: { ...(prev[platform] ?? {}), busy: true, error: undefined } }));
    try {
      const result = unwrap(await window.freetune.plugins.checkIn(platform, false));
      setCheckins((prev) => ({ ...prev, [platform]: { busy: false, result: result ?? undefined } }));
    } catch (e) {
      setCheckins((prev) => ({ ...prev, [platform]: { busy: false, error: errMessage(e) } }));
    }
  };

  return (
    <div className="page plugin-center">
      <header className="lib-head pc-head">
        <div className="pc-head-main">
          <h1 className="lib-title">插件中心</h1>
          <p className="pc-lead">
            音源能力取「订阅清单声明」与「沙箱实测方法」的交集。登录凭据只存在本机，由插件直接发往对应官方接口。
          </p>
        </div>
        <div className="pc-sub">
          <span className="pc-sub-meta num">
            Gitee 订阅 · 清单 {manifestVersion ? `v${manifestVersion}` : "—"}
          </span>
          <button type="button" className="btn-quiet" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={15} strokeWidth={1.5} aria-hidden className={refreshing ? "spin" : undefined} />
            {refreshing ? "检查中…" : "检查更新"}
          </button>
        </div>
      </header>

      <ul className="pc-list">
        {plugins.map((p) => {
          const a = auth[p.platform];
          const ck = checkins[p.platform];
          const loggedIn = Boolean(a?.status?.loggedIn);
          const account = a?.account ?? null;
          const avatar = account?.avatar || a?.status?.avatar || "";
          const hasAccount = p.capabilities.includes("account");
          return (
            <li key={p.platform} className={`pc-card${p.failed ? " is-failed" : ""}`}>
              <div className="pc-card-head">
                <div className="pc-title-row">
                  <span className="pc-name">{p.name}</span>
                  <span className="pc-ver num">v{p.version}</span>
                  <span className="pc-platform">{p.platform}</span>
                </div>
                <span className={`pc-status${p.failed ? " is-error" : ""}`}>{p.failed ? "加载失败" : "已就绪"}</span>
              </div>
              <p className="pc-desc">{p.failed ? p.error || "插件未能加载。" : p.desc || "这个音源没有写说明。"}</p>

              {!p.failed && (
                <div className="pc-caps" aria-label={`${p.name} 能力`}>
                  {p.capabilities.map((c) => (
                    <span className="pc-cap" key={c}>
                      {CAPABILITY_LABELS[c] ?? c}
                    </span>
                  ))}
                </div>
              )}

              {!p.failed && p.capabilities.includes("login") && (
                <div className="pc-account">
                  {loggedIn ? (
                    <>
                      <span className="pc-avatar" aria-hidden>
                        {avatar ? <img src={coverSrc(avatar)} alt="" /> : <User size={16} strokeWidth={1.5} />}
                      </span>
                      <span className="pc-account-main">
                        <span className="pc-account-name">{vipText(account, a?.status)}</span>
                        <span className="pc-account-meta">已登录 · 凭据仅存本机</span>
                      </span>
                      <span className="pc-account-actions">
                        {hasAccount && (
                          <button
                            type="button"
                            className="pc-act"
                            onClick={() => void checkIn(p.platform)}
                            disabled={Boolean(ck?.busy)}
                          >
                            <CalendarCheck size={14} strokeWidth={1.5} aria-hidden />
                            {ck?.busy ? "签到中…" : "每日签到"}
                          </button>
                        )}
                        <button type="button" className="pc-act is-quiet" onClick={() => onLogout(p.platform)}>
                          <LogOut size={14} strokeWidth={1.5} aria-hidden />
                          退出登录
                        </button>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="pc-avatar" aria-hidden>
                        <User size={16} strokeWidth={1.5} />
                      </span>
                      <span className="pc-account-main">
                        <span className="pc-account-name">未登录</span>
                        <span className="pc-account-meta">
                          {a?.loading && !a?.status
                            ? "正在读取账号状态…"
                            : a?.error
                              ? `状态读取失败：${a.error}`
                              : p.supportsQr
                                ? p.supportsWx
                                  ? "支持扫码 / 微信扫码 / Cookie"
                                  : "支持扫码或 Cookie"
                                : "需要粘贴 Cookie"}
                        </span>
                      </span>
                      <span className="pc-account-actions">
                        <button type="button" className="pc-act" onClick={() => onOpenLogin(p.platform)}>
                          <LogIn size={14} strokeWidth={1.5} aria-hidden />
                          登录
                        </button>
                      </span>
                    </>
                  )}
                </div>
              )}

              {ck?.result && (
                <p className={`pc-checkin${ck.result.ok === false ? " is-error" : ""}`} role="status">
                  {ck.result.message || (ck.result.ok ? `已签到${ck.result.date ? ` · ${ck.result.date}` : ""}` : "签到没有成功")}
                </p>
              )}
              {ck?.error && (
                <p className="pc-checkin is-error" role="alert">
                  {ck.error}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {plugins.length === 0 && <p className="pc-lead">正在读取订阅清单与音源列表…</p>}
    </div>
  );
}
