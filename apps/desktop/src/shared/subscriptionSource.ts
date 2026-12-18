/** 订阅地址解析：支持直接清单 URL、Gitee / GitHub 仓库（及 tree/blob/raw 链接）与基础地址 */
export interface FetchResult {
  status: number;
  ok: boolean;
  text: string;
}

export type FetchText = (url: string) => Promise<FetchResult>;

export interface ResolvedSubscriptionSource {
  /** 最终确认可用的清单地址（插件文件相对该地址同目录下载） */
  url: string;
  text: string;
}

export interface ResolveSourceOptions {
  fetchText?: FetchText;
  timeoutMs?: number;
}

type RepoHost = "gitee" | "github";

type SourcePlan =
  | { kind: "direct"; url: string }
  | { kind: "base"; urls: string[] }
  | {
      kind: "repo";
      host: RepoHost;
      owner: string;
      repo: string;
      branch: string | null;
      paths: string[];
      branches: string[];
      apiUrl: string;
    };

const REPO_HOSTS: Record<string, RepoHost> = {
  "gitee.com": "gitee",
  "www.gitee.com": "gitee",
  "github.com": "github",
  "www.github.com": "github",
};

/** 订阅供应链校验：只允许 https://；仅本地测试地址（localhost / 127.0.0.1 / [::1]）允许 http:// */
export function isLoopbackHost(hostname: string): boolean {
  const h = String(hostname ?? "").toLowerCase().replace(/\.+$/, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

export function isAllowedSourceUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (!u.hostname) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return isLoopbackHost(u.hostname);
  return false;
}

const MAX_SOURCE_REDIRECTS = 3;

/** 重定向落点校验：默认必须同源（协议+主机+端口一致）；唯一例外是 Gitee 仓库 raw 链接 302 到官方 CDN */
export function isAllowedSubscriptionRedirect(fromUrl: string, toUrl: string): boolean {
  let from: URL;
  let to: URL;
  try {
    from = new URL(fromUrl);
    to = new URL(toUrl);
  } catch {
    return false;
  }
  if (!isAllowedSourceUrl(to.toString())) return false;
  if (to.origin === from.origin) return true;
  const fromHost = from.hostname.toLowerCase();
  if (
    from.protocol === "https:" &&
    (fromHost === "gitee.com" || fromHost === "www.gitee.com") &&
    to.protocol === "https:" &&
    to.hostname.toLowerCase() === "raw.giteeusercontent.com"
  ) {
    return true;
  }
  return false;
}

function exactOriginUrl(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return "(无法解析)";
  }
}

function normalizeInputUrl(input: string): URL {
  let raw = String(input ?? "").trim();
  if (!raw) throw new Error("请输入订阅地址");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(raw)) raw = `https://${raw}`;
    else throw new Error("订阅地址需要以 https:// 开头（本地测试可用 http://localhost 或 http://127.0.0.1）");
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("订阅地址格式不正确");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new Error("订阅地址仅支持 https://（本地测试可用 http://localhost 或 http://127.0.0.1）");
  }
  if (!u.hostname) throw new Error("订阅地址格式不正确");
  if (u.protocol === "http:" && !isLoopbackHost(u.hostname)) {
    throw new Error("订阅地址必须使用 https://（仅本地测试地址允许 http://localhost、http://127.0.0.1 或 http://[::1]）");
  }
  return u;
}

function safeDecode(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function validRepoSeg(v: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(v) && v !== "." && v !== "..";
}

function cleanPathLike(v: string): string | null {
  const cleaned = v.replace(/^\/+|\/+$/g, "");
  if (!cleaned) return null;
  const parts = cleaned.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) return null;
  return parts.join("/");
}

function encodePath(value: string): string {
  return value
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function repoRawUrl(host: RepoHost, owner: string, repo: string, branch: string, manifestPath: string): string {
  if (host === "gitee") {
    return `https://gitee.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/raw/${encodePath(branch)}/${encodePath(manifestPath)}`;
  }
  return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(branch)}/${encodePath(manifestPath)}`;
}

function manifestPathsFor(subdir: string): string[] {
  const dir = subdir.replace(/^\/+|\/+$/g, "");
  if (!dir) return ["plugins/manifest.json", "manifest.json"];
  if (/(^|\/)plugins$/i.test(dir)) return [`${dir}/manifest.json`];
  return [`${dir}/manifest.json`, `${dir}/plugins/manifest.json`];
}

function repoPlan(host: RepoHost, owner: string, repo: string, branch: string | null, subdir: string): SourcePlan {
  const branches = branch ? [branch] : host === "gitee" ? ["master", "main"] : ["main", "master"];
  return {
    kind: "repo",
    host,
    owner,
    repo,
    branch,
    paths: manifestPathsFor(subdir),
    branches,
    apiUrl:
      host === "gitee"
        ? `https://gitee.com/api/v5/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
        : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  };
}

function planFor(u: URL): SourcePlan {
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split("/").filter(Boolean).map(safeDecode);

  if (host === "raw.githubusercontent.com" && segs.length >= 4) {
    const owner = segs[0];
    const repo = segs[1].replace(/\.git$/i, "");
    const branch = cleanPathLike(segs[2]);
    const filePath = cleanPathLike(segs.slice(3).join("/"));
    if (validRepoSeg(owner) && validRepoSeg(repo) && branch && filePath) {
      if (/\.json$/i.test(filePath)) return { kind: "direct", url: repoRawUrl("github", owner, repo, branch, filePath) };
      return repoPlan("github", owner, repo, branch, filePath);
    }
  }

  const repoHost = REPO_HOSTS[host];
  if (repoHost && segs.length >= 2) {
    const owner = segs[0];
    const repo = segs[1].replace(/\.git$/i, "");
    if (validRepoSeg(owner) && validRepoSeg(repo)) {
      const mode = (segs[2] ?? "").toLowerCase();
      let rest = segs.slice(3);
      if (
        (mode === "blob" || mode === "raw" || mode === "tree") &&
        rest[0] === "refs" &&
        (rest[1] === "heads" || rest[1] === "tags") &&
        rest.length >= 3
      ) {
        rest = rest.slice(2);
      }
      const branch = rest.length ? cleanPathLike(rest[0]) : null;
      const sub = rest.length > 1 ? cleanPathLike(rest.slice(1).join("/")) : null;
      if ((mode === "blob" || mode === "raw") && branch) {
        if (sub && /\.json$/i.test(sub)) return { kind: "direct", url: repoRawUrl(repoHost, owner, repo, branch, sub) };
        if (sub) {
          const dir = sub.includes("/") ? sub.slice(0, sub.lastIndexOf("/")) : "";
          return repoPlan(repoHost, owner, repo, branch, dir);
        }
      }
      if (mode === "tree" && branch) return repoPlan(repoHost, owner, repo, branch, sub ?? "");
      return repoPlan(repoHost, owner, repo, null, "");
    }
  }

  if (u.pathname.toLowerCase().endsWith(".json")) return { kind: "direct", url: u.toString() };
  const base = u.toString().replace(/[?#].*$/, "").replace(/\/+$/, "");
  return { kind: "base", urls: [`${base}/manifest.json`, `${base}/plugins/manifest.json`] };
}

function defaultFetch(timeoutMs: number): FetchText {
  return async (url) => {
    const deadline = Date.now() + timeoutMs;
    let current = url;
    for (let hop = 0; ; hop += 1) {
      if (!isAllowedSourceUrl(current)) throw new Error("订阅地址必须使用 https://（仅本地测试地址允许 http://）");
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("请求超时");
      const res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(remaining),
        headers: { "User-Agent": "FreeTune-Desktop/0.4" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        try {
          await res.body?.cancel();
        } catch {
          // 忽略释放失败
        }
        if (!loc) return { status: res.status, ok: false, text: "" };
        if (hop >= MAX_SOURCE_REDIRECTS) throw new Error("订阅地址重定向次数过多");
        let next: string;
        try {
          next = new URL(loc, current).toString();
        } catch {
          throw new Error("订阅地址重定向格式不正确");
        }
        if (!isAllowedSubscriptionRedirect(current, next)) {
          throw new Error(`订阅地址重定向到不允许的来源（${exactOriginUrl(next)}），已拒绝`);
        }
        current = next;
        continue;
      }
      const text = await res.text();
      return { status: res.status, ok: res.ok, text };
    }
  };
}

function looksLikeManifest(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as { packages?: unknown } | null;
    return Boolean(parsed && typeof parsed === "object" && Array.isArray(parsed.packages));
  } catch {
    return false;
  }
}

function networkError(e: unknown): Error {
  return new Error(`无法访问订阅地址：${e instanceof Error ? e.message : String(e)}`);
}

async function fetchDirect(fetcher: FetchText, url: string): Promise<string> {
  let res: FetchResult;
  try {
    res = await fetcher(url);
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) {
    if (res.status === 404 || res.status === 410) throw new Error(`订阅清单不存在（HTTP ${res.status}）`);
    throw new Error(`订阅地址请求失败（HTTP ${res.status}）`);
  }
  return res.text;
}

async function probe(fetcher: FetchText, url: string): Promise<string | null> {
  let res: FetchResult;
  try {
    res = await fetcher(url);
  } catch (e) {
    throw networkError(e);
  }
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(`无法访问仓库（HTTP ${res.status}），请确认仓库公开可访问且链接正确`);
    }
    throw new Error(`订阅地址请求失败（HTTP ${res.status}）`);
  }
  const head = res.text.trimStart();
  if (!head || head.startsWith("<")) return null;
  if (!looksLikeManifest(res.text)) return null;
  return res.text;
}

async function tryRepoBranch(
  fetcher: FetchText,
  plan: Extract<SourcePlan, { kind: "repo" }>,
  branch: string
): Promise<ResolvedSubscriptionSource | null> {
  for (const manifestPath of plan.paths) {
    const url = repoRawUrl(plan.host, plan.owner, plan.repo, branch, manifestPath);
    const text = await probe(fetcher, url);
    if (text !== null) return { url, text };
  }
  return null;
}

async function apiDefaultBranch(fetcher: FetchText, plan: Extract<SourcePlan, { kind: "repo" }>): Promise<string | null> {
  try {
    const res = await fetcher(plan.apiUrl);
    if (!res.ok) return null;
    const data = JSON.parse(res.text) as { default_branch?: unknown };
    if (typeof data.default_branch !== "string") return null;
    return cleanPathLike(data.default_branch);
  } catch {
    return null;
  }
}

export async function resolveSubscriptionSource(
  input: string,
  options: ResolveSourceOptions = {}
): Promise<ResolvedSubscriptionSource> {
  const fetcher = options.fetchText ?? defaultFetch(options.timeoutMs ?? 12000);
  const plan = planFor(normalizeInputUrl(input));

  if (plan.kind === "direct") {
    const text = await fetchDirect(fetcher, plan.url);
    return { url: plan.url, text };
  }

  if (plan.kind === "base") {
    for (const url of plan.urls) {
      const text = await probe(fetcher, url);
      if (text !== null) return { url, text };
    }
    throw new Error("订阅地址下没有找到订阅清单（manifest.json）");
  }

  const tried = new Set<string>();
  for (const branch of plan.branches) {
    tried.add(branch);
    const hit = await tryRepoBranch(fetcher, plan, branch);
    if (hit) return hit;
  }
  if (!plan.branch) {
    const def = await apiDefaultBranch(fetcher, plan);
    if (def && !tried.has(def)) {
      const hit = await tryRepoBranch(fetcher, plan, def);
      if (hit) return hit;
    }
  }
  const hostLabel = plan.host === "gitee" ? "Gitee" : "GitHub";
  throw new Error(`未找到订阅清单：请确认 ${hostLabel} 仓库公开可访问，且包含 ${plan.paths.join(" 或 ")}`);
}
