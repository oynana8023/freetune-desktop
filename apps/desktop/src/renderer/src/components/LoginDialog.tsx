import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { RefreshCw, X } from "lucide-react";
import type { PluginMeta } from "../../../shared/types";
import { unwrap } from "../api";
import { friendlyError } from "../format";
import { useFocusTrap } from "../useFocusTrap";

type Mode = "qr" | "wx" | "cookie";

interface Props {
  plugin: PluginMeta;
  onClose: () => void;
  onSuccess: (text?: string) => void;
}

const QR_HINTS: Record<string, string> = {
  "kg-lite": "打开酷狗概念版 App，扫一扫并确认登录。",
  "ne-source": "打开网易云音乐 App，扫一扫并确认登录。",
};

const COOKIE_HINTS: Record<string, string> = {
  "kg-lite": "粘贴酷狗概念版凭据串（token=…; userid=…; dfid=…; mid=…）或 JSON。",
  "ne-source": "粘贴网页版 Cookie（需包含 MUSIC_U）。",
  "qq-source": "粘贴 y.qq.com 登录后的整段 Cookie（至少包含 uin、qm_keystream）。",
};

/** L4 登录：扫码 / 微信扫码 / 网页登录凭证粘贴；凭据由主进程保存并经插件发往官方接口 */
export function LoginDialog({ plugin, onClose, onSuccess }: Props) {
  const methods = useMemo(() => {
    const list: { id: Mode; label: string }[] = [];
    if (plugin.supportsQr) list.push({ id: "qr", label: "扫码登录" });
    if (plugin.supportsWx) list.push({ id: "wx", label: "微信扫码" });
    list.push({ id: "cookie", label: "登录凭证（Cookie）" });
    return list;
  }, [plugin.supportsQr, plugin.supportsWx]);

  const [mode, setMode] = useState<Mode>(plugin.supportsQr ? "qr" : plugin.supportsWx ? "wx" : "cookie");

  /* 扫码登录 */
  const [qrNonce, setQrNonce] = useState(0);
  const [qrInfo, setQrInfo] = useState<{ key: string; image: string } | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrMsg, setQrMsg] = useState("");
  const [qrExpired, setQrExpired] = useState(false);

  /* 微信扫码 */
  const [wxNonce, setWxNonce] = useState(0);
  const [wxInfo, setWxInfo] = useState<{ uuid: string; image: string } | null>(null);
  const [wxError, setWxError] = useState<string | null>(null);
  const [wxMsg, setWxMsg] = useState("");
  const [wxExpired, setWxExpired] = useState(false);

  /* Cookie */
  const [cookie, setCookie] = useState("");
  const [saving, setSaving] = useState(false);
  const [cookieError, setCookieError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(rootRef, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  /* ---- 生成二维码 ---- */
  useEffect(() => {
    if (mode !== "qr") return;
    let cancelled = false;
    setQrInfo(null);
    setQrError(null);
    setQrExpired(false);
    setQrMsg("正在生成二维码…");
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.loginQrCreate(plugin.platform));
        if (cancelled) return;
        let image = typeof res?.qrImage === "string" ? res.qrImage : "";
        if (!image && res?.qrUrl) {
          image = await QRCode.toDataURL(res.qrUrl, {
            width: 420,
            margin: 1,
            color: { dark: "#1e2a27", light: "#ffffff" },
          });
        }
        if (cancelled) return;
        if (!image) throw new Error("没有拿到二维码");
        setQrInfo({ key: String(res?.key ?? ""), image });
        setQrMsg("等待扫码");
      } catch (e) {
        if (!cancelled) setQrError(friendlyError(e, "登录失败，请稍后重试"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, plugin.platform, qrNonce]);

  /* ---- 轮询扫码状态 ---- */
  useEffect(() => {
    if (mode !== "qr" || !qrInfo) return;
    let cancelled = false;
    let timer = 0;
    let fails = 0;
    const poll = async () => {
      try {
        const res = unwrap(await window.freetune.plugins.loginQrPoll(plugin.platform, qrInfo.key));
        if (cancelled) return;
        fails = 0;
        const s = res?.status;
        if (s === "scanned") {
          setQrMsg("已扫码，请在手机上确认登录");
        } else if (s === "success") {
          onSuccess("已登录");
          return;
        } else if (s === "expired") {
          setQrExpired(true);
          setQrMsg("二维码已过期，点下面刷新");
          return;
        } else if (s === "failed") {
          setQrExpired(true);
          setQrMsg(friendlyError(res?.message || "", "登录没有完成，刷新二维码再试一次"));
          return;
        } else {
          setQrMsg("等待扫码");
        }
      } catch (e) {
        if (cancelled) return;
        fails += 1;
        if (fails >= 5) {
          setQrExpired(true);
          setQrMsg(friendlyError(e, "登录失败，请稍后重试"));
          return;
        }
      }
      if (!cancelled) timer = window.setTimeout(() => void poll(), 1800);
    };
    timer = window.setTimeout(() => void poll(), 1400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, qrInfo, plugin.platform, onSuccess]);

  /* ---- 生成微信二维码 ---- */
  useEffect(() => {
    if (mode !== "wx") return;
    let cancelled = false;
    setWxInfo(null);
    setWxError(null);
    setWxExpired(false);
    setWxMsg("正在生成微信二维码…");
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.loginWxCreate(plugin.platform));
        if (cancelled) return;
        if (!res?.uuid || !res?.content) throw new Error("没有拿到微信二维码");
        const image = await QRCode.toDataURL(res.content, {
          width: 420,
          margin: 1,
          color: { dark: "#1e2a27", light: "#ffffff" },
        });
        if (cancelled) return;
        setWxInfo({ uuid: res.uuid, image });
        setWxMsg("请用微信扫码");
      } catch (e) {
        if (!cancelled) setWxError(friendlyError(e, "登录失败，请稍后重试"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, plugin.platform, wxNonce]);

  /* ---- 微信长轮询 ---- */
  useEffect(() => {
    if (mode !== "wx" || !wxInfo) return;
    let cancelled = false;
    let timer = 0;
    let fails = 0;
    const poll = async () => {
      try {
        const res = unwrap(await window.freetune.plugins.loginWxPoll(plugin.platform, wxInfo.uuid));
        if (cancelled) return;
        fails = 0;
        const code = Number(res?.code) || 0;
        if (code === 404) {
          setWxMsg("已扫码，请在微信里点确认");
        } else if (code === 405) {
          const wxCode = String(res?.wxCode ?? "");
          if (!wxCode) {
            setWxExpired(true);
            setWxMsg("微信没有返回授权码，刷新二维码再试一次");
            return;
          }
          setWxMsg("已确认，正在完成登录…");
          try {
            const done = unwrap(await window.freetune.plugins.loginWxFinish(plugin.platform, wxCode));
            if (cancelled) return;
            if (done) {
              onSuccess("已登录");
              return;
            }
            setWxExpired(true);
            setWxMsg("登录没有完成，刷新二维码再试一次");
          } catch (e) {
            if (!cancelled) {
              setWxExpired(true);
              setWxMsg(friendlyError(e, "登录失败，请稍后重试"));
            }
          }
          return;
        } else if (code === 402) {
          setWxExpired(true);
          setWxMsg("二维码已过期，点下面刷新");
          return;
        } else {
          setWxMsg("请用微信扫码");
        }
      } catch (e) {
        if (cancelled) return;
        fails += 1;
        if (fails >= 3) {
          setWxExpired(true);
          setWxMsg(friendlyError(e, "登录失败，请稍后重试"));
          return;
        }
      }
      if (!cancelled) timer = window.setTimeout(() => void poll(), 400);
    };
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, wxInfo, plugin.platform, onSuccess]);

  const saveCookie = async (e: FormEvent) => {
    e.preventDefault();
    const value = cookie.trim();
    if (!value) {
      setCookieError("先粘贴登录后的 Cookie");
      return;
    }
    setSaving(true);
    setCookieError(null);
    try {
      unwrap(await window.freetune.plugins.setCredential(plugin.platform, value));
      const status = unwrap(await window.freetune.plugins.authStatus(plugin.platform));
      if (status?.loggedIn) {
        onSuccess("已登录");
      } else {
        setCookieError("已保存，但没通过校验：确认复制的是完整 Cookie（当前登录状态），没有过期。");
      }
    } catch (err) {
      setCookieError(friendlyError(err, "登录失败，请稍后重试"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal-login" role="dialog" aria-modal="true" aria-label={`登录 ${plugin.name}`} ref={rootRef}>
        <header className="modal-head">
          <h2>登录 {plugin.name}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭登录">
            <X size={16} strokeWidth={1.5} />
          </button>
        </header>

        {methods.length > 1 && (
          <div className="lib-tabs login-tabs" role="tablist" aria-label="登录方式">
            {methods.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                className={`lib-tab${mode === m.id ? " is-active" : ""}`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}

        {mode === "qr" && (
          <div className="login-panel">
            {qrError ? (
              <div className="login-state is-error" role="alert">
                <p>{qrError}</p>
              </div>
            ) : !qrInfo ? (
              <p className="login-state" role="status">
                正在生成二维码…
              </p>
            ) : (
              <>
                <div className={`qr-box${qrExpired ? " is-expired" : ""}`}>
                  <img src={qrInfo.image} alt={`${plugin.name} 登录二维码`} width={196} height={196} />
                </div>
                <p className="login-status" role="status">
                  {qrMsg}
                </p>
              </>
            )}
            {(qrError || qrExpired) && (
              <button type="button" className="btn-quiet" onClick={() => setQrNonce((n) => n + 1)}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                刷新二维码
              </button>
            )}
            <p className="login-hint">{QR_HINTS[plugin.platform] ?? "用对应 App 扫码并确认登录。"}</p>
          </div>
        )}

        {mode === "wx" && (
          <div className="login-panel">
            {wxError ? (
              <div className="login-state is-error" role="alert">
                <p>{wxError}</p>
              </div>
            ) : !wxInfo ? (
              <p className="login-state" role="status">
                正在生成微信二维码…
              </p>
            ) : (
              <>
                <div className={`qr-box${wxExpired ? " is-expired" : ""}`}>
                  <img src={wxInfo.image} alt="微信登录二维码" width={196} height={196} />
                </div>
                <p className="login-status" role="status">
                  {wxMsg}
                </p>
              </>
            )}
            {(wxError || wxExpired) && (
              <button type="button" className="btn-quiet" onClick={() => setWxNonce((n) => n + 1)}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                刷新二维码
              </button>
            )}
            <p className="login-hint">打开微信扫一扫并确认；过期后刷新即可。</p>
          </div>
        )}

        {mode === "cookie" && (
          <form className="login-panel login-cookie" onSubmit={(e) => void saveCookie(e)}>
            <label className="login-label" htmlFor="login-cookie-input">
              登录凭证（Cookie）
            </label>
            <textarea
              id="login-cookie-input"
              className="login-textarea"
              value={cookie}
              onChange={(e) => setCookie(e.target.value)}
              placeholder="粘贴登录后的网页 Cookie…"
              rows={4}
              spellCheck={false}
              autoComplete="off"
            />
            {cookieError && (
              <p className="login-error" role="alert">
                {cookieError}
              </p>
            )}
            <p className="login-hint">{COOKIE_HINTS[plugin.platform] ?? "粘贴登录后的 Cookie。"}</p>
            <div className="modal-actions">
              <button type="button" className="btn-quiet" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="btn-primary" disabled={saving || !cookie.trim()}>
                {saving ? "校验中…" : "保存并登录"}
              </button>
            </div>
          </form>
        )}

        {mode !== "cookie" && (
          <div className="modal-actions">
            <button type="button" className="btn-quiet" onClick={onClose}>
              取消
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
