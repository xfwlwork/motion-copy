from __future__ import annotations

import html
import json
import math
import re
import struct
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx

from ..config import settings

USER_AGENT = "MotionCopy-FastAPI-Crawler/1.0"
MAX_MEDIA_BYTES = 10 * 1024 * 1024

BADGE_RE = re.compile(
    r"(shields\.io|badge|img\.shields|travis-ci|codecov|coveralls|favicon|logo-small|"
    r"avatar|star-history|buymeacoffee|vercel\.com/button|remotion-dev/logo|"
    r"animated-logo-banner|brand-?logo|wordmark)",
    re.I,
)


def _gh_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": USER_AGENT,
    }
    if settings.GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {settings.GITHUB_TOKEN}"
    return headers


def parse_repo_input(raw: str) -> tuple[str, str]:
    cleaned = raw.strip().rstrip("/")
    m = re.search(r"github\.com/([^/\s]+)/([^/\s#?]+)", cleaned, re.I)
    if m:
        return m.group(1), re.sub(r"\.git$", "", m.group(2), flags=re.I)
    m2 = re.match(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", cleaned)
    if m2:
        return m2.group(1), re.sub(r"\.git$", "", m2.group(2), flags=re.I)
    raise ValueError(f"无法解析 GitHub 仓库地址：{raw}")


def to_slug(full_name: str) -> str:
    s = re.sub(r"[^a-z0-9/._-]+", "-", full_name.lower())
    return s.replace("/", "--")


def compute_aspect_ratio(width: int | None, height: int | None) -> str | None:
    if not width or not height:
        return None
    g = math.gcd(width, height)
    return f"{width // g}:{height // g}"


def _probe_image_dimensions(buf: bytes, ext: str) -> tuple[int, int] | None:
    try:
        if ext == ".png" and len(buf) >= 24 and buf[1:4] == b"PNG":
            return struct.unpack(">II", buf[16:24])
        if ext == ".gif" and len(buf) >= 10 and buf[0:3] == b"GIF":
            return struct.unpack("<HH", buf[6:10])
        if ext == ".webp" and len(buf) >= 30 and buf[0:4] == b"RIFF" and buf[8:12] == b"WEBP":
            chunk = buf[12:16]
            if chunk == b"VP8X":
                w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16))
                h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
                return (w, h)
    except Exception:
        return None
    return None


def _detect_framework(paths: set[str], pkg_text: str) -> str:
    pkg_l = pkg_text.lower()
    if "hyperframes.json" in paths or "hyperframes@" in pkg_l or '"hyperframes"' in pkg_l:
        return "hyperframes"
    if (
        "remotion.config.ts" in paths
        or "remotion.config.js" in paths
        or '"remotion"' in pkg_l
        or '"@remotion/' in pkg_l
    ):
        return "remotion"
    if '"@motion-canvas/core"' in pkg_l or '"@motion-canvas/2d"' in pkg_l:
        return "motion-canvas"
    if '"three"' in pkg_l:
        return "threejs"
    return "web-animation"


def _infer_categories(full_name: str, desc: str, readme: str) -> tuple[list[str], list[str]]:
    head = f"{full_name} {desc}".lower()
    corpus = f"{head} {readme[:1400].lower()}"
    cats: list[str] = []
    tags: list[str] = []

    if re.search(r"pop-?up|立体书|story|叙事|试片|短片|stop-?motion|定格|惊鸿", head):
        cats.append("场景叙事")
    if re.search(r"code-?hike|terminal|editor|saas|ui|interface|product|showcase|demo|app|界面|代码", head):
        cats.append("界面演示")
    if re.search(r"tiktok|caption|subtitle|srt|audiogram|typography|kinetic|字幕|文字|排版|播客", head):
        cats.append("文字排版")
    if re.search(r"chart|graph|data|bar|pie|metric|diagram|infographic|可视化|图表", head):
        cats.append("信息图解")
    if re.search(r"shader|particle|glsl|background|effect|webgl|粒子|特效", corpus):
        cats.append("背景特效")

    if not cats:
        cats.append("界面演示" if "demo" in corpus else "场景叙事")

    if re.search(r"stop-?motion|定格|paper|纸艺", corpus):
        tags.append("定格纸艺")
    if re.search(r"three\.?js|3d", corpus):
        tags.append("立体 3D")
    if re.search(r"caption|subtitle", corpus):
        tags.append("字幕烧录")
    return cats[:2], tags[:4]


def _extract_hyperframes(files: dict[str, str], tree_paths: list[str]) -> dict[str, Any]:
    index_html = files.get("index.html", "")
    brief_md = files.get("BRIEF.md", "")
    variables: list[dict[str, Any]] = []
    compositions: list[dict[str, Any]] = []

    m_vars = re.search(r'data-composition-variables="([\s\S]*?)"', index_html)
    if m_vars:
        try:
            parsed = json.loads(html.unescape(m_vars.group(1)))
            if isinstance(parsed, list):
                for item in parsed:
                    if isinstance(item, dict) and "id" in item:
                        variables.append(
                            {
                                "id": str(item["id"]),
                                "type": item.get("type", "unknown"),
                                "label": str(item.get("label", item["id"])),
                                "defaultValue": item.get("default"),
                                "min": item.get("min"),
                                "max": item.get("max"),
                                "step": item.get("step"),
                                "options": item.get("options"),
                            }
                        )
        except Exception:
            pass

    for m in re.finditer(r'<div\b[^>]*data-composition-id="([^"]+)"[^>]*>', index_html, re.I):
        tag = m.group(0)
        cid = m.group(1)
        dur = re.search(r'data-duration="([\d.]+)"', tag, re.I)
        w = re.search(r'data-width="(\d+)"', tag, re.I)
        h = re.search(r'data-height="(\d+)"', tag, re.I)
        src = re.search(r'data-composition-src="([^"]+)"', tag, re.I)
        kind = re.search(r'data-track-kind="([^"]+)"', tag, re.I)
        compositions.append(
            {
                "id": cid,
                "name": cid,
                "durationSec": float(dur.group(1)) if dur else None,
                "width": int(w.group(1)) if w else None,
                "height": int(h.group(1)) if h else None,
                "sourceFile": src.group(1) if src else None,
                "trackKind": kind.group(1) if kind else None,
            }
        )

    main_comp = next((c for c in compositions if c["id"] == "main"), compositions[0] if compositions else None)
    intent_m = re.search(r"##\s*Intent\s*\r?\n([\s\S]*?)(?=\r?\n##\s|$)", brief_md, re.I)
    creative_intent = re.sub(r"\s+", " ", intent_m.group(1)).strip()[:320] if intent_m else None

    audio_files = [p for p in tree_paths if re.search(r"\.(wav|mp3|ogg|m4a)$", p, re.I)]
    custom_fonts = [p for p in tree_paths if re.search(r"\.(woff2?|ttf|otf)$", p, re.I)]
    tech = ["HyperFrames"]
    if re.search(r"three", index_html, re.I):
        tech.append("Three.js")
    if re.search(r"gsap", index_html, re.I):
        tech.append("GSAP")

    return {
        "width": main_comp["width"] if main_comp else None,
        "height": main_comp["height"] if main_comp else None,
        "durationSec": main_comp["durationSec"] if main_comp else None,
        "fps": 12 if any(v["id"] == "fps" for v in variables) else None,
        "creativeIntent": creative_intent,
        "variables": variables,
        "compositions": compositions,
        "techStack": tech,
        "hasCaptions": any(c.get("trackKind") == "captions" for c in compositions),
        "hasAudio": len(audio_files) > 0,
        "audioFiles": audio_files,
        "customFonts": custom_fonts,
        "devCommand": "npm run dev",
        "renderCommand": "npm run render",
    }


def _extract_remotion(files: dict[str, str], tree_paths: list[str]) -> dict[str, Any]:
    compositions: list[dict[str, Any]] = []
    for path, content in files.items():
        if not re.search(r"(Root|Video)\.(tsx|jsx|ts|js)$", path, re.I):
            continue
        for m in re.finditer(r"<Composition\b([\s\S]*?)/>", content):
            attrs = m.group(1)
            cid = re.search(r'\bid\s*=\s*["\'`]([^"\'`]+)["\'`]', attrs)
            if not cid:
                continue
            fps_m = re.search(r"\bfps\s*=\s*\{(\d+)\}", attrs)
            w_m = re.search(r"\bwidth\s*=\s*\{(\d+)\}", attrs)
            h_m = re.search(r"\bheight\s*=\s*\{(\d+)\}", attrs)
            f_m = re.search(r"\bdurationInFrames\s*=\s*\{(\d+)\}", attrs)
            fps = int(fps_m.group(1)) if fps_m else None
            frames = int(f_m.group(1)) if f_m else None
            compositions.append(
                {
                    "id": cid.group(1),
                    "name": cid.group(1),
                    "fps": fps,
                    "width": int(w_m.group(1)) if w_m else None,
                    "height": int(h_m.group(1)) if h_m else None,
                    "durationSec": round(frames / fps, 1) if fps and frames else None,
                }
            )
    first = compositions[0] if compositions else None
    audio_files = [p for p in tree_paths if re.search(r"\.(wav|mp3|ogg|m4a)$", p, re.I)]
    custom_fonts = [p for p in tree_paths if re.search(r"\.(woff2?|ttf|otf)$", p, re.I)]
    return {
        "width": first["width"] if first else None,
        "height": first["height"] if first else None,
        "durationSec": first["durationSec"] if first else None,
        "fps": first["fps"] if first else None,
        "creativeIntent": None,
        "variables": [],
        "compositions": compositions,
        "techStack": ["Remotion", "React"],
        "hasCaptions": any("caption" in p.lower() for p in tree_paths),
        "hasAudio": len(audio_files) > 0,
        "audioFiles": audio_files,
        "customFonts": custom_fonts,
        "devCommand": "npm run dev",
        "renderCommand": "npx remotion render",
    }


def _resolve_media_url(raw_url: str, full_name: str, branch: str) -> str | None:
    u = raw_url.strip().strip("<>")
    if not u or u.startswith("data:") or u.startswith("#"):
        return None
    if re.match(r"^https?://", u, re.I):
        bm = re.match(r"^https?://github\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$", u, re.I)
        if bm:
            return f"https://raw.githubusercontent.com/{bm.group(1)}/{bm.group(2)}/{bm.group(3)}/{bm.group(4)}"
        return u
    rel = re.sub(r"^\.?/", "", u)
    return f"https://raw.githubusercontent.com/{full_name}/{branch}/{rel}"


async def _capture_media(
    client: httpx.AsyncClient,
    slug: str,
    full_name: str,
    branch: str,
    readme: str,
    tree_paths: list[str],
    render_command: str | None,
) -> dict[str, Any]:
    candidates: list[tuple[int, str]] = []
    seen: set[str] = set()

    def push(raw_u: str, prio: int):
        resolved = _resolve_media_url(raw_u, full_name, branch)
        if not resolved or resolved in seen or BADGE_RE.search(resolved):
            return
        seen.add(resolved)
        candidates.append((prio, resolved))

    for m in re.finditer(r'<(?:video|source)\b[^>]*\bsrc=["\']([^"\']+)["\']', readme, re.I):
        push(m.group(1), 100)
    for m in re.finditer(r"https?://github\.com/user-attachments/assets/[A-Za-z0-9-]+", readme, re.I):
        push(m.group(0), 95)
    for m in re.finditer(r"!\[[^\]]*\]\(([^)\s]+)", readme):
        push(m.group(1), 70 if m.group(1).lower().endswith(".gif") else 45)
    for p in tree_paths:
        if re.search(r"\.(mp4|webm|gif)$", p, re.I):
            push(p, 85 if re.search(r"(demo|preview|example|render)", p, re.I) else 65)

    candidates.sort(key=lambda x: x[0], reverse=True)
    settings.PUBLIC_MEDIA_DIR.mkdir(parents=True, exist_ok=True)

    for _, url in candidates[:5]:
        try:
            resp = await client.get(url, follow_redirects=True, timeout=20.0)
            if resp.status_code != 200:
                continue
            ct = resp.headers.get("content-type", "").lower()
            ext_kind: tuple[str, str] | None = None
            if "video/mp4" in ct or url.lower().split("?")[0].endswith(".mp4"):
                ext_kind = (".mp4", "video")
            elif "video/webm" in ct or url.lower().split("?")[0].endswith(".webm"):
                ext_kind = (".webm", "video")
            elif "image/gif" in ct or url.lower().split("?")[0].endswith(".gif"):
                ext_kind = (".gif", "gif")
            elif "image/webp" in ct or url.lower().split("?")[0].endswith(".webp"):
                ext_kind = (".webp", "image")
            elif "image/png" in ct or url.lower().split("?")[0].endswith(".png"):
                ext_kind = (".png", "image")
            elif "image/jpeg" in ct or re.search(r"\.jpe?g$", url.lower().split("?")[0]):
                ext_kind = (".jpg", "image")

            if not ext_kind:
                continue
            buf = resp.content
            if len(buf) < 2048 or len(buf) > MAX_MEDIA_BYTES:
                continue

            ext, kind = ext_kind
            fname = f"{slug}{ext}"
            (settings.PUBLIC_MEDIA_DIR / fname).write_bytes(buf)
            dims = _probe_image_dimensions(buf, ext) if kind != "video" else None
            return {
                "status": "ready",
                "kind": kind,
                "localPath": f"/media/{fname}",
                "sourceUrl": url,
                "width": dims[0] if dims else None,
                "height": dims[1] if dims else None,
                "renderCommand": render_command,
                "note": "已由 FastAPI 采集器自动缓存至本地。",
            }
        except Exception:
            continue

    return {
        "status": "pending_render",
        "kind": "none",
        "renderCommand": render_command,
        "note": "源仓库未提供预渲染 MP4/GIF，已纳入渲染队列。",
    }


async def crawl_github_repo(repo_input: str) -> dict[str, Any]:
    owner, name = parse_repo_input(repo_input)
    full_name = f"{owner}/{name}"

    async with httpx.AsyncClient(headers=_gh_headers(), timeout=20.0) as client:
        repo_res = await client.get(f"https://api.github.com/repos/{full_name}")
        if repo_res.status_code != 200:
            raise ValueError(f"GitHub API 返回 {repo_res.status_code}：{full_name}")
        repo = repo_res.json()
        branch = repo.get("default_branch", "main")

        tree_res = await client.get(
            f"https://api.github.com/repos/{full_name}/git/trees/{quote(branch)}?recursive=1"
        )
        tree_items = tree_res.json().get("tree", []) if tree_res.status_code == 200 else []
        tree_paths = [e["path"] for e in tree_items if e.get("type") == "blob"]
        path_set_lower = {p.lower() for p in tree_paths}

        wanted = [
            "README.md",
            "readme.md",
            "BRIEF.md",
            "hyperframes.json",
            "package.json",
            "index.html",
            "src/Root.tsx",
            "src/Video.tsx",
        ]
        files: dict[str, str] = {}
        for fp in wanted:
            if fp in tree_paths:
                r = await client.get(
                    f"https://raw.githubusercontent.com/{full_name}/{quote(branch)}/{fp}"
                )
                if r.status_code == 200:
                    files[fp] = r.text

        framework = _detect_framework(path_set_lower, files.get("package.json", ""))
        if framework == "hyperframes":
            ext_data = _extract_hyperframes(files, tree_paths)
        elif framework == "remotion":
            ext_data = _extract_remotion(files, tree_paths)
        else:
            ext_data = {
                "width": None,
                "height": None,
                "durationSec": None,
                "fps": None,
                "creativeIntent": None,
                "variables": [],
                "compositions": [],
                "techStack": [repo.get("language")] if repo.get("language") else [],
                "hasCaptions": False,
                "hasAudio": False,
                "audioFiles": [],
                "customFonts": [],
                "devCommand": "npm run dev",
                "renderCommand": None,
            }

        slug = to_slug(full_name)
        readme = files.get("README.md") or files.get("readme.md") or ""
        categories, style_tags = _infer_categories(full_name, repo.get("description") or "", readme)
        media = await _capture_media(
            client, slug, full_name, branch, readme, tree_paths, ext_data.get("renderCommand")
        )

        h1 = re.search(r"^#\s+(.+)$", readme, re.M)
        raw_title = h1.group(1).strip() if h1 else repo["name"]
        if re.match(r"^remotion video$", raw_title, re.I):
            raw_title = repo["name"].replace("-", " ").title()

        summary = ext_data.get("creativeIntent") or repo.get("description") or f"基于 {framework} 的开源动效模板。"
        lic = (repo.get("license") or {}).get("spdx_id")
        if lic == "NOASSERTION":
            lic = None

        now_iso = datetime.now(timezone.utc).isoformat()
        return {
            "slug": slug,
            "repoFullName": repo["full_name"],
            "repoUrl": repo["html_url"],
            "homepage": repo.get("homepage"),
            "author": {
                "login": repo["owner"]["login"],
                "avatarUrl": repo["owner"].get("avatar_url"),
                "profileUrl": repo["owner"].get("html_url"),
            },
            "title": raw_title[:160],
            "originalName": repo["name"],
            "summary": summary[:220],
            "creativeIntent": ext_data.get("creativeIntent"),
            "framework": framework,
            "techStack": ext_data.get("techStack", []),
            "categories": categories,
            "styleTags": style_tags,
            "aspectRatio": compute_aspect_ratio(ext_data.get("width"), ext_data.get("height")),
            "width": ext_data.get("width"),
            "height": ext_data.get("height"),
            "durationSec": ext_data.get("durationSec"),
            "fps": ext_data.get("fps"),
            "language": repo.get("language"),
            "license": lic,
            "stars": int(repo.get("stargazers_count", 0)),
            "defaultBranch": branch,
            "entryFiles": [p for p in wanted if p in tree_paths][:6],
            "variables": ext_data.get("variables", []),
            "compositions": ext_data.get("compositions", []),
            "tracks": {
                "hasCaptions": ext_data.get("hasCaptions", False),
                "hasAudio": ext_data.get("hasAudio", False),
                "audioFiles": ext_data.get("audioFiles", []),
                "customFonts": ext_data.get("customFonts", []),
            },
            "media": media,
            "remixPrompt": f"请使用开源动效模板「{raw_title}」（{repo['html_url']}），克隆并验证本地可运行后，将文案与主色抽离为顶部配置常量以方便直接替换。",
            "commands": {
                "install": "npm install",
                "dev": ext_data.get("devCommand"),
                "render": ext_data.get("renderCommand"),
            },
            "summarizedBy": "rule",
            "repoUpdatedAt": repo.get("pushed_at") or repo.get("updated_at") or now_iso,
            "ingestedAt": now_iso,
        }


async def search_github_repos(query: str, per_page: int = 5) -> list[str]:
    async with httpx.AsyncClient(headers=_gh_headers(), timeout=20.0) as client:
        res = await client.get(
            "https://api.github.com/search/repositories",
            params={"q": query, "sort": "updated", "order": "desc", "per_page": per_page},
        )
        if res.status_code != 200:
            return []
        return [item["full_name"] for item in res.json().get("items", [])]
