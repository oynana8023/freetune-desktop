import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, MessageCircle, User, X } from "lucide-react";
import type { MusicComment, MusicItem } from "../../../shared/types";
import { ApiError, unwrap } from "../api";
import { friendlyError } from "../format";
import { fmtCount, fmtCommentDate } from "../format";
import { coverSrc } from "../media";
import type { SourceOption } from "../capSource";
import { SourceSwitch } from "./SourceSwitch";
import { useFocusTrap } from "../useFocusTrap";

interface Props {
  open: boolean;
  elevated?: boolean;
  item: MusicItem | null;
  /** 评论实际取数的源与曲目（换源后为匹配到的曲目） */
  sourcePlatform?: string;
  sourceItem?: MusicItem | null;
  sourceName: string;
  overrideActive?: boolean;
  options?: SourceOption[];
  switching?: boolean;
  onSwitch?: (platform: string) => void;
  authVersion: number;
  onClose: () => void;
  onNeedLogin: (platform: string) => void;
}

function mergeComments(prev: MusicComment[], next: MusicComment[]): MusicComment[] {
  const seen = new Set(prev.map((c) => String(c.id)));
  return [...prev, ...next.filter((c) => !seen.has(String(c.id)))];
}

/** L3 侧抽屉：歌曲评论（分页加载，AUTH_REQUIRED 引导登录；可逐能力换源） */
export function CommentsDrawer({
  open,
  elevated = false,
  item,
  sourcePlatform,
  sourceItem,
  sourceName,
  overrideActive = false,
  options = [],
  switching = false,
  onSwitch,
  authVersion,
  onClose,
  onNeedLogin,
}: Props) {
  const [comments, setComments] = useState<MusicComment[]>([]);
  const [isEnd, setIsEnd] = useState(true);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const seqRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  useFocusTrap(rootRef, open, "root");

  const fetchItem = sourceItem ?? item;
  const fetchPlatform = sourcePlatform || item?.platform || "";
  const canFetch = Boolean(fetchItem && fetchPlatform && fetchPlatform !== "local");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const loadFirst = useCallback(
    async (token: number) => {
      if (!canFetch || !fetchItem) return;
      try {
        const res = unwrap(await window.freetune.plugins.comments(fetchPlatform, fetchItem, 1));
        if (token !== seqRef.current) return;
        setComments(Array.isArray(res?.data) ? res.data : []);
        setIsEnd(res?.isEnd !== false);
      } catch (e) {
        if (token !== seqRef.current) return;
        setError(friendlyError(e, "评论加载失败，请稍后重试"));
        setErrorCode(e instanceof ApiError ? e.code : null);
      } finally {
        if (token === seqRef.current) setLoading(false);
      }
    },
    [canFetch, fetchPlatform, fetchItem]
  );

  useEffect(() => {
    if (!open) return;
    const token = ++seqRef.current;
    setComments([]);
    setPage(1);
    setIsEnd(true);
    setError(null);
    setErrorCode(null);
    if (!canFetch) {
      setLoading(false);
      return;
    }
    setLoading(true);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    void loadFirst(token);
  }, [open, fetchItem, fetchPlatform, canFetch, authVersion, loadFirst]);

  const loadMore = useCallback(async () => {
    if (!canFetch || !fetchItem || loading || loadingMore || isEnd) return;
    const token = seqRef.current;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = unwrap(await window.freetune.plugins.comments(fetchPlatform, fetchItem, next));
      if (token !== seqRef.current) return;
      const more = Array.isArray(res?.data) ? res.data : [];
      setComments((prev) => mergeComments(prev, more));
      setPage(next);
      setIsEnd(res?.isEnd !== false || more.length === 0);
    } catch (e) {
      if (token !== seqRef.current) return;
      setError(friendlyError(e, "评论加载失败，请稍后重试"));
      setErrorCode(e instanceof ApiError ? e.code : null);
    } finally {
      setLoadingMore(false);
    }
  }, [canFetch, fetchItem, fetchPlatform, loading, loadingMore, isEnd, page]);

  const needsLogin = Boolean(errorCode && errorCode.startsWith("AUTH_"));
  const retry = () => {
    if (!canFetch || !fetchItem) return;
    const token = ++seqRef.current;
    setError(null);
    setErrorCode(null);
    setLoading(true);
    void loadFirst(token);
  };

  return (
    <aside
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      className={`drawer drawer-comments${elevated ? " is-elevated" : ""}${open ? " is-open" : ""}`}
      aria-label="评论"
      aria-hidden={!open}
    >
      <header className="drawer-head">
        <span className="drawer-title">
          评论{comments.length > 0 ? ` · ${comments.length}` : ""}
          {item ? <span className="drawer-sub"> · {item.title}</span> : null}
        </span>
        <span className="drawer-head-actions">
          {overrideActive && sourceName && <span className="cap-source-tag">来自 {sourceName} 源</span>}
          {item && canFetch && onSwitch && (
            <SourceSwitch options={options} onPick={onSwitch} busy={switching} />
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭评论">
            <X size={16} strokeWidth={1.5} />
          </button>
        </span>
      </header>
      <div className="drawer-body" ref={bodyRef}>
        {!item ? (
          <p className="drawer-state">播放一首歌后，这里会显示它的评论。</p>
        ) : !canFetch ? (
          <div className="drawer-state">
            <MessageCircle size={18} strokeWidth={1.5} aria-hidden />
            <p>当前音源不提供评论，可换源后查看。</p>
            {onSwitch && <SourceSwitch options={options} onPick={onSwitch} busy={switching} align="left" />}
          </div>
        ) : loading ? (
          <p className="drawer-state" role="status">
            正在取评论…
          </p>
        ) : error && comments.length === 0 ? (
          <div className="drawer-state is-error" role="alert">
            <p>获取失败：{error}</p>
            <div className="state-actions">
              {needsLogin ? (
                <button type="button" className="btn-quiet" onClick={() => onNeedLogin(fetchPlatform)}>
                  去登录
                </button>
              ) : (
                <button type="button" className="btn-quiet" onClick={retry}>
                  重试
                </button>
              )}
              {onSwitch && <SourceSwitch options={options} onPick={onSwitch} busy={switching} align="left" />}
            </div>
          </div>
        ) : comments.length === 0 ? (
          <div className="drawer-state">
            <MessageCircle size={18} strokeWidth={1.5} aria-hidden />
            <p>还没有评论</p>
            {overrideActive && sourceName && <p className="cap-source-note">来自 {sourceName} 源</p>}
          </div>
        ) : (
          <>
            <div className="comment-list">
              {comments.map((c) => (
                <CommentBlock key={String(c.id)} comment={c} />
              ))}
            </div>
            {!isEnd && (
              <div className="sec-more">
                <button type="button" className="btn-quiet" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? "加载中…" : "加载更多评论"}
                </button>
              </div>
            )}
            {error && (
              <p className="comment-end" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function CommentBlock({ comment, reply = false }: { comment: MusicComment; reply?: boolean }) {
  const avatar = typeof comment.avatar === "string" ? comment.avatar : "";
  const [avatarFailed, setAvatarFailed] = useState(false);
  const name = comment.nickName || "匿名听友";
  const time = fmtCommentDate(comment.createdAt);
  const like = fmtCount(comment.like);
  return (
    <article className={`comment${reply ? " is-reply" : ""}`}>
      <span className="comment-avatar" aria-hidden>
        {avatar && !avatarFailed ? (
          <img src={coverSrc(avatar)} alt="" loading="lazy" onError={() => setAvatarFailed(true)} />
        ) : (
          <User size={15} strokeWidth={1.5} />
        )}
      </span>
      <div className="comment-body">
        <p className="comment-head">
          <span className="comment-name">{name}</span>
          {time && <span className="comment-time num">{time}</span>}
        </p>
        <p className="comment-text">{comment.comment}</p>
        {(typeof comment.like === "number" && comment.like > 0) || comment.location ? (
          <p className="comment-foot">
            {typeof comment.like === "number" && comment.like > 0 && (
              <span className="comment-like num">
                <Heart size={12} strokeWidth={1.5} aria-hidden />
                {like}
              </span>
            )}
            {comment.location && <span className="comment-loc">{comment.location}</span>}
          </p>
        ) : null}
        {Array.isArray(comment.replies) && comment.replies.length > 0 && (
          <div className="comment-replies">
            {comment.replies.slice(0, 3).map((r, i) => (
              <CommentBlock key={`${String(r.id)}-${i}`} comment={r} reply />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
