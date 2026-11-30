export interface GitHubRepoInfo {
  full_name: string;
  name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  stargazers_count: number;
  language: string | null;
  topics?: string[];
  default_branch: string;
  pushed_at: string;
  updated_at: string;
  owner: {
    login: string;
    avatar_url?: string;
    html_url?: string;
  };
  license: {
    spdx_id: string | null;
    name: string;
  } | null;
}

export interface GitHubTreeEntry {
  path: string;
  type: "blob" | "tree";
  size?: number;
}

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  content_type?: string;
  size?: number;
}

export interface GitHubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  assets: GitHubReleaseAsset[];
}

export interface GitHubRepoSnapshot {
  repo: GitHubRepoInfo;
  tree: GitHubTreeEntry[];
  releases: GitHubRelease[];
  files: Record<string, string>;
}

const USER_AGENT = "MotionCopy-Ingest-Bot/0.1";

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: buildHeaders() });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub API 请求失败 (${res.status}) ${url}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/**
 * 解析用户输入的 GitHub URL 或 owner/repo 字符串
 */
export function parseRepoInput(input: string): { owner: string; repo: string } {
  const trimmed = input.trim().replace(/\/+$/, "");
  const urlMatch = trimmed.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  if (urlMatch) {
    return {
      owner: urlMatch[1],
      repo: urlMatch[2].replace(/\.git$/i, ""),
    };
  }
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    return {
      owner: shortMatch[1],
      repo: shortMatch[2].replace(/\.git$/i, ""),
    };
  }
  throw new Error(`无法解析 GitHub 仓库地址：${input}`);
}

/**
 * 拉取仓库原始文本文件
 */
export async function fetchRawFile(
  fullName: string,
  branch: string,
  filePath: string
): Promise<string | null> {
  const encodedPath = filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${encodedPath}`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!res.ok) {
    return null;
  }
  return await res.text();
}

/**
 * 获取目标仓库完整快照（元数据、目录树、Releases、关键文本文件内容）
 */
export async function fetchRepoSnapshot(input: string): Promise<GitHubRepoSnapshot> {
  const { owner, repo: repoName } = parseRepoInput(input);
  const fullName = `${owner}/${repoName}`;

  const repo = await fetchJson<GitHubRepoInfo>(
    `https://api.github.com/repos/${fullName}`
  );

  const [treeRes, releases] = await Promise.all([
    fetchJson<{ tree?: GitHubTreeEntry[] }>(
      `https://api.github.com/repos/${fullName}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`
    ).catch(() => ({ tree: [] as GitHubTreeEntry[] })),
    fetchJson<GitHubRelease[]>(
      `https://api.github.com/repos/${fullName}/releases?per_page=5`
    ).catch(() => [] as GitHubRelease[]),
  ]);

  const tree = treeRes.tree ?? [];
  const fileSet = new Set(tree.filter((e) => e.type === "blob").map((e) => e.path));

  // 按优先级挑选需要读取的关键配置文件与入口文件，避免过度消耗请求
  const candidateFiles = new Set<string>();
  const priorityPaths = [
    "README.md",
    "readme.md",
    "BRIEF.md",
    "hyperframes.json",
    "meta.json",
    "package.json",
    "index.html",
    "remotion.config.ts",
    "remotion.config.js",
    "src/Root.tsx",
    "src/Video.tsx",
    "src/index.ts",
    "src/index.tsx",
    "src/remotion/Root.tsx",
    "remotion/Root.tsx",
  ];

  for (const p of priorityPaths) {
    if (fileSet.has(p)) {
      candidateFiles.add(p);
    }
  }

  // 补充发现可能存在的 Root.tsx 或 Compositions 注册文件（最多 2 个）
  let extraCount = 0;
  for (const p of fileSet) {
    if (extraCount >= 2) break;
    if (/(^|\/)(Root|Video)\.(tsx|jsx|ts|js)$/.test(p) && !candidateFiles.has(p)) {
      candidateFiles.add(p);
      extraCount++;
    }
  }

  const files: Record<string, string> = {};
  await Promise.all(
    Array.from(candidateFiles).map(async (filePath) => {
      const content = await fetchRawFile(fullName, repo.default_branch, filePath);
      if (content !== null) {
        files[filePath] = content;
      }
    })
  );

  return { repo, tree, releases, files };
}

/**
 * 定时发现用：按关键词调用 GitHub Search Repositories API
 */
export async function searchMotionRepos(
  query: string,
  perPage = 10
): Promise<GitHubRepoInfo[]> {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=${perPage}`;
  const data = await fetchJson<{ items?: GitHubRepoInfo[] }>(url);
  return data.items ?? [];
}
