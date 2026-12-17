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

function normalizeInputUrl(input: string): URL {
  let raw = String(input ?? "").trim();
  if (!raw) throw new Error("请输入订阅地址");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(raw)) raw = `https://${raw}`;
    else throw new Error("订阅地址需要以 http:// 或 https:// 开头");
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("订阅地址格式不正确");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("订阅地址需要以 http:// 或 https:// 开头");
  if (!u.hostname) throw new Error("订阅地址格式不正确");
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
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "FreeTune-Desktop/0.4" },
    });
    const text = await res.text();
    return { status: res.status, ok: res.ok, text };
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
