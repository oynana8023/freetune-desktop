import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, MessageCircle, User, X } from "lucide-react";
import type { MusicComment, MusicItem } from "../../../shared/types";
import { ApiError, errMessage, unwrap } from "../api";
import { fmtCount, fmtCommentDate } from "../format";
import { coverSrc } from "../media";

interface Props {
  open: boolean;
  elevated?: boolean;
  item: MusicItem | null;
  platformName: string;
  authVersion: number;
  onClose: () => void;
  onNeedLogin: (platform: string) => void;
}

function mergeComments(prev: MusicComment[], next: MusicComment[]): MusicComment[] {
  const seen = new Set(prev.map((c) => String(c.id)));
  return [...prev, ...next.filter((c) => !seen.has(String(c.id)))];
}

/** L3 侧抽屉：歌曲评论（分页加载，AUTH_REQUIRED 引导登录） */
export function CommentsDrawer({ open, elevated = false, item, platformName, authVersion, onClose, onNeedLogin }: Props) {
  const [comments, setComments] = useState<MusicComment[]>([]);
  const [isEnd, setIsEnd] = useState(true);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const seqRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !item) return;
    const token = ++seqRef.current;
    setComments([]);
    setPage(1);
    setIsEnd(true);
    setError(null);
    setErrorCode(null);
    setLoading(true);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.comments(item.platform, item, 1));
        if (token !== seqRef.current) return;
        setComments(Array.isArray(res?.data) ? res.data : []);
        setIsEnd(res?.isEnd !== false);
      } catch (e) {
        if (token !== seqRef.current) return;
        setError(errMessage(e));
        setErrorCode(e instanceof ApiError ? e.code : null);
      } finally {
        if (token === seqRef.current) setLoading(false);
      }
    })();
  }, [open, item, authVersion]);

  const loadMore = useCallback(async () => {
    if (!item || loading || loadingMore || isEnd) return;
    const token = seqRef.current;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = unwrap(await window.freetune.plugins.comments(item.platform, item, next));
      if (token !== seqRef.current) return;
      const more = Array.isArray(res?.data) ? res.data : [];
      setComments((prev) => mergeComments(prev, more));
      setPage(next);
      setIsEnd(res?.isEnd !== false || more.length === 0);
    } catch (e) {
      if (token !== seqRef.current) return;
      setError(errMessage(e));
      setErrorCode(e instanceof ApiError ? e.code : null);
    } finally {
      setLoadingMore(false);
    }
  }, [item, loading, loadingMore, isEnd, page]);

  const needsLogin = Boolean(errorCode && errorCode.startsWith("AUTH_"));
  const retry = () => {
    if (!item) return;
    const token = ++seqRef.current;
    setError(null);
    setErrorCode(null);
    setLoading(true);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.comments(item.platform, item, 1));
        if (token !== seqRef.current) return;
        setComments(mergeComments(comments, Array.isArray(res?.data) ? res.data : []));
        setPage(1);
        setIsEnd(res?.isEnd !== false);
      } catch (e) {
        if (token !== seqRef.current) return;
        setError(errMessage(e));
        setErrorCode(e instanceof ApiError ? e.code : null);
      } finally {
        if (token === seqRef.current) setLoading(false);
      }
    })();
  };

  return (
    <aside
      className={`drawer drawer-comments${elevated ? " is-elevated" : ""}${open ? " is-open" : ""}`}
      aria-label="评论"
      aria-hidden={!open}
    >
      <header className="drawer-head">
        <span className="drawer-title">
          评论{comments.length > 0 ? ` · ${comments.length}` : ""}
          {item ? <span className="drawer-sub"> · {item.title}</span> : null}
        </span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭评论">
          <X size={16} strokeWidth={1.5} />
        </button>
      </header>
      <div className="drawer-body" ref={bodyRef}>
        {!item ? (
          <p className="drawer-state">播放一首歌后，这里会显示它的评论。</p>
        ) : loading ? (
          <p className="drawer-state" role="status">
            正在取评论…
          </p>
        ) : error && comments.length === 0 ? (
          <div className="drawer-state is-error" role="alert">
            <p>{error}</p>
            <div className="state-actions">
              {needsLogin ? (
                <button type="button" className="btn-quiet" onClick={() => onNeedLogin(item.platform)}>
                  去登录
                </button>
              ) : (
                <button type="button" className="btn-quiet" onClick={retry}>
                  重试
                </button>
              )}
            </div>
          </div>
        ) : comments.length === 0 ? (
          <div className="drawer-state">
            <MessageCircle size={18} strokeWidth={1.5} aria-hidden />
            <p>{platformName} 的这首歌还没有评论。</p>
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
