import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarCheck, ChevronRight, FolderOpen, Link2, LogIn, LogOut, Plus, RefreshCw, Trash2, User, X } from "lucide-react";
import type {
  AccountInfo,
  AuthStatus,
  CheckInResult,
  InstalledPlugin,
  PluginMeta,
  PluginSync,
  SubscriptionParsed,
} from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { CAPABILITY_LABELS } from "../normalize";
import { coverSrc } from "../media";
import { useFocusTrap } from "../useFocusTrap";

interface Props {
  plugins: PluginMeta[];
  installed: InstalledPlugin[];
  manifestVersion: string;
  refreshing: boolean;
  authVersion: number;
  onRefresh: () => void;
  onSync: (sync: PluginSync) => void;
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

type InstallPhase = "download" | "verify" | "load" | "done" | "error";

interface InstallProgress {
  phase: InstallPhase;
  platform: string;
  name?: string;
  index: number;
  total: number;
  message?: string;
}

function progressLabel(p: InstallProgress): string {
  const name = p.name || p.platform || "插件";
  if (p.phase === "done") return "安装完成，正在刷新插件…";
  if (p.phase === "error") return p.message || `安装 ${name} 失败`;
  const step = p.phase === "download" ? "下载中" : p.phase === "verify" ? "校验中" : "加载中";
  return `正在安装 ${p.index}/${p.total} · ${name}（${step}）…`;
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

const RECOMMENDED_SUB_URL = "https://gitee.com/star_en/freetune-music-sources";

function vipText(account: AccountInfo | null | undefined, status: AuthStatus | undefined): string {
  const name = account?.nickname || status?.nickname || status?.userName || "";
  const vip = account?.vipType && account.vipType > 0;
  if (vip) {
    const end = account?.vipEndTime ? new Date(account.vipEndTime < 1e12 ? account.vipEndTime * 1000 : account.vipEndTime) : null;
    const endText =
      end && !Number.isNaN(end.getTime())
        ? ` · 到期 ${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`
        : "";
    return `${name || "已登录"} · 会员${endText}`;
  }
  return name || "已登录";
}

/** 插件中心：空壳默认无插件；粘贴订阅地址 → 选择音源导入；已安装列表管理启停/更新/卸载 + 账号登录/签到 */
export function PluginCenterPage({
  plugins,
  installed,
  manifestVersion,
  refreshing,
  authVersion,
  onRefresh,
  onSync,
  onOpenLogin,
  onLogout,
}: Props) {
  const [auth, setAuth] = useState<Record<string, AuthEntry>>({});
  const [checkins, setCheckins] = useState<Record<string, CheckInEntry>>({});

  const [subOpen, setSubOpen] = useState(installed.length === 0);
  const [subUrl, setSubUrl] = useState("");
  const [parsing, setParsing] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<SubscriptionParsed | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [installing, setInstalling] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmRow, setConfirmRow] = useState<string | null>(null);
  const confirmRowTimer = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, Boolean(parsed));

  useEffect(() => {
    return () => {
      if (confirmRowTimer.current) window.clearTimeout(confirmRowTimer.current);
    };
  }, []);

  const askRowConfirm = (key: string, run: () => void) => {
    if (confirmRow === key) {
      if (confirmRowTimer.current) window.clearTimeout(confirmRowTimer.current);
      setConfirmRow(null);
      run();
      return;
    }
    setConfirmRow(key);
    if (confirmRowTimer.current) window.clearTimeout(confirmRowTimer.current);
    confirmRowTimer.current = window.setTimeout(() => setConfirmRow(null), 4000);
  };

  useEffect(() => {
    if (installed.length === 0) setSubOpen(true);
  }, [installed.length]);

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

  const parseSubUrl = async (raw: string) => {
    const url = raw.trim();
    if (!url || parsing) return;
    setParsing(true);
    setSubError(null);
    setInstallError(null);
    setConfirming(false);
    setProgress(null);
    try {
      const res = unwrap(await window.freetune.plugins.parseSubscription(url));
      setParsed(res);
      setSelected(
        new Set(res.packages.filter((p) => !p.installed || p.installedVersion !== p.version).map((p) => p.platform))
      );
    } catch (err) {
      setSubError(errMessage(err));
    } finally {
      setParsing(false);
    }
  };

  const parseSub = (e: FormEvent) => {
    e.preventDefault();
    void parseSubUrl(subUrl);
  };

  const applyRecommended = () => {
    setSubUrl(RECOMMENDED_SUB_URL);
    void parseSubUrl(RECOMMENDED_SUB_URL);
  };

  const closeDialog = () => {
    if (installing) return;
    setParsed(null);
    setConfirming(false);
    setProgress(null);
    setInstallError(null);
  };

  const cancelConfirm = () => {
    if (installing) return;
    setConfirming(false);
    setProgress(null);
    setInstallError(null);
  };

  const beginConfirm = () => {
    if (installing || selected.size === 0) return;
    setInstallError(null);
    setProgress(null);
    setConfirming(true);
  };

  const togglePick = (platform: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(platform)) next.delete(platform);
      else next.add(platform);
      return next;
    });
  };

  const allSelected = Boolean(parsed && parsed.packages.length > 0 && parsed.packages.every((p) => selected.has(p.platform)));
  const selectedPkgs = parsed ? parsed.packages.filter((p) => selected.has(p.platform)) : [];

  const installSelected = async () => {
    if (!parsed || selected.size === 0 || installing) return;
    setInstalling(true);
    setInstallError(null);
    setProgress(null);
    const pluginsApi = window.freetune.plugins as typeof window.freetune.plugins & {
      onInstallProgress?: (cb: (p: InstallProgress) => void) => () => void;
    };
    let offProgress: (() => void) | undefined;
    try {
      offProgress = pluginsApi.onInstallProgress?.((p) => {
        if (p && typeof p === "object") setProgress(p);
      });
      const sync = unwrap(await window.freetune.plugins.installSubscription(parsed.url, [...selected]));
      onSync(sync);
      setParsed(null);
      setConfirming(false);
      setProgress(null);
      setSubUrl("");
      setSubOpen(false);
    } catch (err) {
      setInstallError(errMessage(err));
    } finally {
      offProgress?.();
      setProgress(null);
      setInstalling(false);
    }
  };

  const importLocal = async () => {
    if (importingLocal) return;
    setImportingLocal(true);
    setSubError(null);
    setInstallError(null);
    try {
      const sync = unwrap(await window.freetune.plugins.importLocal());
      if (sync) {
        onSync(sync);
        setSubOpen(false);
      }
    } catch (err) {
      setSubError(errMessage(err));
    } finally {
      setImportingLocal(false);
    }
  };

  const toggleEnabled = async (p: InstalledPlugin) => {
    setRowBusy(p.platform);
    setRowError(null);
    try {
      const sync = unwrap(await window.freetune.plugins.setEnabled(p.platform, !p.enabled));
      onSync(sync);
    } catch (e) {
      setRowError(errMessage(e));
    } finally {
      setRowBusy(null);
    }
  };

  const removePlugin = async (p: InstalledPlugin) => {
    setRowBusy(p.platform);
    setRowError(null);
    try {
      const sync = unwrap(await window.freetune.plugins.uninstall(p.platform));
      onSync(sync);
    } catch (e) {
      setRowError(errMessage(e));
    } finally {
      setRowBusy(null);
    }
  };

  const updateOne = async () => {
    setRowError(null);
    onRefresh();
  };

  const subCard = (
    <form className="pc-sub-card" onSubmit={(e) => void parseSub(e)} aria-label="添加订阅源">
      <div className="pc-sub-card-head">
        <h2 className="section-title">添加订阅源</h2>
        {installed.length > 0 && (
          <button type="button" className="icon-btn" aria-label="收起订阅输入" onClick={() => setSubOpen(false)}>
            <X size={15} strokeWidth={1.5} />
          </button>
        )}
      </div>
      <div className="pc-sub-recommend">
        <span>推荐订阅：FreeTune 公开音源（Gitee）</span>
        <button type="button" className="btn-quiet" onClick={applyRecommended} disabled={parsing}>
          <Link2 size={14} strokeWidth={1.5} aria-hidden />
          {parsing ? "解析中…" : "一键使用推荐订阅"}
        </button>
      </div>
      <div className="pc-sub-row">
        <input
          type="text"
          inputMode="url"
          className="pc-sub-input"
          value={subUrl}
          onChange={(e) => setSubUrl(e.target.value)}
          placeholder="粘贴 Gitee / GitHub 仓库或订阅清单地址"
          aria-label="订阅地址"
          spellCheck={false}
        />
        <button type="submit" className="btn-primary" disabled={parsing || !subUrl.trim()}>
          {parsing ? "解析中…" : "解析并导入"}
        </button>
        <button
          type="button"
          className="btn-quiet pc-sub-local"
          onClick={() => void importLocal()}
          disabled={importingLocal}
        >
          <FolderOpen size={15} strokeWidth={1.5} aria-hidden />
          {importingLocal ? "导入中…" : "导入本地插件"}
        </button>
      </div>
      {subError && (
        <p className="pc-error" role="alert">
          {subError}
        </p>
      )}
    </form>
  );

  return (
    <div className="page plugin-center">
      <header className="lib-head pc-head">
        <div className="pc-head-main">
          <h1 className="lib-title">插件中心</h1>
        </div>
        <div className="pc-sub">
          <span className="pc-sub-meta num">
            {installed.length > 0
              ? `已安装 ${installed.length} 个 · 订阅清单 ${manifestVersion ? `v${manifestVersion}` : "—"}`
              : "未安装音源"}
          </span>
          {installed.length > 0 && (
            <button type="button" className="btn-quiet" onClick={() => setSubOpen((v) => !v)}>
              <Plus size={15} strokeWidth={1.5} aria-hidden />
              添加订阅
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={15} strokeWidth={1.5} aria-hidden className={refreshing ? "spin" : undefined} />
            {refreshing ? "检查中…" : "检查更新"}
          </button>
        </div>
      </header>

      {installed.length === 0 && (
        <div className="pc-guide" aria-label="接入音源指引">
          <h2 className="section-title">三步接入音源</h2>
          <ol className="pc-guide-steps">
            <li>
              <span className="pc-guide-num num">1</span>
              <div>
                <strong>粘贴订阅地址</strong>
                <p>点「一键使用推荐订阅」，或在下方粘贴 Gitee / GitHub 仓库或订阅清单地址。</p>
              </div>
            </li>
            <li>
              <span className="pc-guide-num num">2</span>
              <div>
                <strong>选择并导入</strong>
                <p>勾选需要的音源后导入；离线包可以点「导入本地插件」安装。</p>
              </div>
            </li>
            <li>
              <span className="pc-guide-num num">3</span>
              <div>
                <strong>开始播放</strong>
                <p>回到发现、搜索或音乐库即可播放；需要账号的音源可在下方卡片登录。</p>
              </div>
            </li>
          </ol>
          <p className="pc-guide-note">FreeTune 本体不内置音源；凭据只存本机，不会上传。</p>
        </div>
      )}

      {(subOpen || installed.length === 0) && subCard}

      {rowError && (
        <p className="pc-error" role="alert">
          {rowError}
        </p>
      )}

      {installed.length > 0 && (
        <ul className="pc-list">
          {installed.map((p) => {
            const meta = plugins.find((m) => m.platform === p.platform);
            const a = auth[p.platform];
            const ck = checkins[p.platform];
            const loggedIn = Boolean(a?.status?.loggedIn);
            const account = a?.account ?? null;
            const avatar = account?.avatar || a?.status?.avatar || "";
            const hasAccount = meta?.capabilities.includes("account");
            const caps = meta?.capabilities ?? [];
            const busy = rowBusy === p.platform;
            return (
              <li key={p.platform} className={`pc-card${meta?.failed ? " is-failed" : ""}${p.enabled ? "" : " is-off"}`}>
                <div className="pc-card-head">
                  <div className="pc-title-row">
                    <span className="pc-name">{p.name}</span>
                    {p.enabled && meta?.failed && <span className="pc-tag is-error">加载失败</span>}
                  </div>
                  <span className="pc-row-actions">
                    {p.hasUpdate && (
                      <button type="button" className="btn-quiet pc-update-btn" onClick={updateOne} disabled={refreshing || busy}>
                        {p.latestVersion ? `更新到 v${p.latestVersion}` : "更新"}
                      </button>
                    )}
                    <span className={`pc-switch-group${p.enabled ? " is-on" : ""}`}>
                      <span className="pc-switch-state" aria-hidden="true">
                        {p.enabled ? "已启用" : "已停用"}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={p.enabled}
                        aria-label={`${p.name} 启用开关`}
                        className={`switch${p.enabled ? " is-on" : ""}`}
                        disabled={busy}
                        onClick={() => void toggleEnabled(p)}
                      >
                        <span className="switch-thumb" />
                      </button>
                    </span>
                    <button
                      type="button"
                      className={`pc-act is-quiet settings-danger${confirmRow === `uninstall:${p.platform}` ? " is-confirming" : ""}`}
                      onClick={() => askRowConfirm(`uninstall:${p.platform}`, () => void removePlugin(p))}
                      disabled={busy}
                      aria-label={`卸载 ${p.name}`}
                    >
                      <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                      {confirmRow === `uninstall:${p.platform}` ? "再点一次确认" : "卸载"}
                    </button>
                  </span>
                </div>
                {meta?.failed && <p className="pc-desc">{meta.error || "插件未能加载。"}</p>}
                {!meta?.failed && p.desc && <p className="pc-desc">{p.desc}</p>}

                <details className="pc-details">
                  <summary className="pc-details-summary">
                    <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
                    详情
                  </summary>
                  <div className="pc-details-body">
                    <span className="pc-meta-item">
                      版本 <span className="pc-ver num">v{p.version}</span>
                    </span>
                    <span className="pc-meta-item">
                      标识 <span className="pc-platform">{p.platform}</span>
                    </span>
                    {p.enabled && meta && !meta.failed && (
                      <span className="pc-meta-item pc-meta-caps">
                        能力
                        <span className="pc-caps" aria-label={`${p.name} 能力`}>
                          {caps.map((c) => (
                            <span className="pc-cap" key={c}>
                              {CAPABILITY_LABELS[c] ?? c}
                            </span>
                          ))}
                        </span>
                      </span>
                    )}
                  </div>
                </details>

                {p.enabled && meta && !meta.failed && meta.capabilities.includes("login") && (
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
                          <button
                            type="button"
                            className={`pc-act is-quiet settings-danger${confirmRow === `logout:${p.platform}` ? " is-confirming" : ""}`}
                            onClick={() => askRowConfirm(`logout:${p.platform}`, () => onLogout(p.platform))}
                          >
                            <LogOut size={14} strokeWidth={1.5} aria-hidden />
                            {confirmRow === `logout:${p.platform}` ? "再点一次确认" : "退出登录"}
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
                                : meta.supportsQr
                                  ? meta.supportsWx
                                    ? "支持扫码 / 微信扫码 / 网页凭证"
                                    : "支持扫码或网页凭证"
                                  : "需要粘贴网页凭证"}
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
      )}

      {parsed && (
        <div
          className="pc-dialog-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDialog();
          }}
        >
          <div className="pc-dialog" role="dialog" aria-modal="true" aria-label="选择要导入的音源" ref={dialogRef} tabIndex={-1}>
            <header className="pc-dialog-head">
              <div className="pc-dialog-title-row">
                <h2 className="section-title">选择要导入的音源</h2>
                {parsed.version && <span className="pc-dialog-ver num">清单 v{parsed.version}</span>}
              </div>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={closeDialog}>
                <X size={16} strokeWidth={1.5} />
              </button>
            </header>
            {confirming ? (
              <>
                <div className="pc-dialog-tools">
                  <span className="pc-desc">来源 {hostOf(parsed.url)} · 将从该订阅源安装以下音源</span>
                </div>
                <ul className="pc-pick-list">
                  {selectedPkgs.map((p) => (
                    <li key={p.platform}>
                      <div className="pc-pick-row">
                        <span className="pc-pick-main">
                          <span className="pc-title-row">
                            <span className="pc-name">{p.name}</span>
                            <span className="pc-platform">{p.platform}</span>
                            <span className="pc-ver num">v{p.version}</span>
                          </span>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                {installing && (
                  <p className="pc-desc" role="status">
                    {progress ? progressLabel(progress) : "正在安装…"}
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="pc-dialog-tools">
                  <button
                    type="button"
                    className="btn-quiet"
                    onClick={() =>
                      setSelected(
                        allSelected ? new Set() : new Set(parsed.packages.map((p) => p.platform))
                      )
                    }
                  >
                    {allSelected ? "取消全选" : "全选"}
                  </button>
                </div>
                <ul className="pc-pick-list">
                  {parsed.packages.map((p) => (
                    <li key={p.platform}>
                      <label className="pc-pick-row">
                        <input
                          type="checkbox"
                          checked={selected.has(p.platform)}
                          onChange={() => togglePick(p.platform)}
                          aria-label={`选择 ${p.name}`}
                        />
                        <span className="pc-pick-main">
                          <span className="pc-title-row">
                            <span className="pc-name">{p.name}</span>
                            <span className="pc-platform">{p.platform}</span>
                            <span className="pc-ver num">v{p.version}</span>
                            {p.installed && (
                              <span className="pc-tag">
                                {p.installedVersion === p.version ? "已安装" : `已安装 v${p.installedVersion}`}
                              </span>
                            )}
                          </span>
                          {p.abilities && p.abilities.length > 0 && (
                            <span className="pc-caps">
                              {p.abilities.map((c) => (
                                <span className="pc-cap" key={c}>
                                  {CAPABILITY_LABELS[c] ?? c}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {installError && (
              <p className="pc-error" role="alert">
                {installError}
              </p>
            )}
            <footer className="pc-dialog-foot">
              <span className="pc-dialog-count num">已选 {selected.size} 个</span>
              {confirming && !installing && (
                <button type="button" className="btn-quiet" onClick={cancelConfirm}>
                  取消
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                disabled={installing || selected.size === 0}
                onClick={() => (confirming ? void installSelected() : beginConfirm())}
              >
                {installing ? "导入中…" : confirming ? "确认安装" : "导入所选"}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
