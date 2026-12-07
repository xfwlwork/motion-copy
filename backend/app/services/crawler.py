from __future__ import annotations

import asyncio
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
from .http_pool import http_pool
from .llm_client import chat_json, is_llm_configured
from .storage import storage_service

USER_AGENT = "MotionCopy-FastAPI-Crawler/1.1"
MAX_MEDIA_BYTES = 12 * 1024 * 1024

BADGE_RE = re.compile(
    r"(shields\.io|badge|img\.shields|travis-ci|codecov|coveralls|favicon|logo-small|"
    r"avatar|star-history|buymeacoffee|vercel\.com/button|remotion-dev/logo|"
    r"animated-logo-banner|brand-?logo|wordmark|contributors-img|opencollective|"
    r"ko-fi|patreon|discord\.com/api/guilds|twitter\.com|x\.com/)",
    re.I,
)

# 明确排除的引擎本体、非视觉工具、纯合集导航仓库
EXCLUDED_REPOS = {
    "heygen-com/hyperframes",
    "remotion-dev/remotion",
    "vibe-motion/sound",
    "vibe-motion/jumping-clawd",
    "pauloubirajara/motion-canvas-rs",
    "bbylw/hyperframes-cn",
}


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
        if ext in (".jpg", ".jpeg") and len(buf) >= 4:
            offset = 2
            while offset + 9 < len(buf):
                if buf[offset] != 0xFF:
                    break
                marker = buf[offset + 1]
                size = struct.unpack(">H", buf[offset + 2 : offset + 4])[0]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                    h, w = struct.unpack(">HH", buf[offset + 5 : offset + 9])
                    return (w, h)
                if size < 2:
                    break
                offset += 2 + size
    except Exception:
        return None
    return None


def _detect_framework(
    paths_lower: set[str], pkg_text: str, readme_text: str
) -> str:
    pkg_l = pkg_text.lower()
    readme_l = readme_text[:2500].lower()

    # 支持根目录与子目录中的 hyperframes.json 检测
    if (
        any(p == "hyperframes.json" or p.endswith("/hyperframes.json") for p in paths_lower)
        or "hyperframes@" in pkg_l
        or '"hyperframes"' in pkg_l
        or "hyperframes.heygen.com" in readme_l
    ):
        return "hyperframes"
    if (
        any(
            p.endswith("remotion.config.ts") or p.endswith("remotion.config.js")
            for p in paths_lower
        )
        or '"remotion"' in pkg_l
        or '"@remotion/' in pkg_l
    ):
        return "remotion"
    if (
        '"@motion-canvas/core"' in pkg_l
        or '"@motion-canvas/2d"' in pkg_l
        or any(p.endswith("motion-canvas") or "motion-canvas" in p for p in paths_lower)
    ):
        return "motion-canvas"
    if '"three"' in pkg_l or any(p.endswith("three.module.js") for p in paths_lower):
        return "threejs"
    return "web-animation"


def is_qualified_motion_repo(full_name: str, framework: str, language: str | None) -> bool:
    """批量自动采集时的质量准入过滤：剔除引擎本体、awesome 列表、个人主页与非动效仓库"""
    lower = full_name.lower()
    if lower in EXCLUDED_REPOS:
        return False
    if re.search(r"(^|/)(awesome-|dotfiles)", lower):
        return False
    parts = lower.split("/")
    if len(parts) == 2 and parts[0] == parts[1]:
        return False
    if language and language.lower() in {"rust", "go", "c", "c++", "java", "c#"}:
        return False
    return framework in {"hyperframes", "remotion", "motion-canvas", "threejs"}


def _infer_categories(
    full_name: str, desc: str, readme: str, framework: str
) -> tuple[list[str], list[str]]:
    head = f"{full_name} {desc}".lower()
    corpus = f"{head} {readme[:1600].lower()}"
    cats: list[str] = []
    tags: list[str] = []

    if re.search(
        r"pop-?up|立体书|story|叙事|试片|短片|stop-?motion|定格|惊鸿|pixel-?diary|explainer|launch-?video|hoverslam|film|videos",
        head,
    ):
        cats.append("场景叙事")
    if re.search(
        r"code-?hike|terminal|editor|saas|ui|interface|product|showcase|demo|website-to|card-to-video|shotcraft|talkcraft|remocn|界面|代码",
        head,
    ):
        cats.append("界面演示")
    if re.search(
        r"tiktok|caption|subtitle|srt|audiogram|podcast|typewriter|typography|kinetic|字幕|文字|排版|播客|口播",
        head,
    ):
        cats.append("文字排版")
    if re.search(
        r"chart|graph|graphing|data|bar|pie|metric|diagram|infographic|可视化|图表|stat",
        head,
    ):
        cats.append("信息图解")
    if re.search(
        r"shader|particle|glsl|background|effect|webgl|three|3d|physics|仿真|粒子|特效|氛围",
        head,
    ):
        cats.append("背景特效")

    if not cats:
        if re.search(r"caption|subtitle|typography", corpus):
            cats.append("文字排版")
        elif re.search(r"chart|graph|data", corpus):
            cats.append("信息图解")
        elif re.search(r"3d|three\.?js|shader|effect", corpus):
            cats.append("背景特效")
        elif re.search(r"demo|ui|saas|component", corpus):
            cats.append("界面演示")
        else:
            cats.append("场景叙事")

    if re.search(r"stop-?motion|定格|paper|纸艺", corpus):
        tags.append("定格纸艺")
    if re.search(r"three\.?js|3d|webgl", corpus):
        tags.append("立体 3D")
    if re.search(r"caption|subtitle|srt", corpus):
        tags.append("字幕烧录")
    if re.search(r"gsap|spring", corpus):
        tags.append("丝滑缓动")
    tags.append(framework)
    return cats[:2], list(dict.fromkeys(tags))[:4]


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
    if re.search(r"three", index_html, re.I) or any("three" in p.lower() for p in tree_paths):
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
    variables: list[dict[str, Any]] = []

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
        if not variables:
            pm = re.search(r"defaultProps\s*=\s*\{\{([\s\S]*?)\}\}", content)
            if pm:
                for line_m in re.finditer(r"^\s*([A-Za-z0-9_]+)\s*:\s*([^,\n]+)", pm.group(1), re.M):
                    k = line_m.group(1)
                    raw_v = line_m.group(2).strip()
                    vtype = "string"
                    dval: Any = raw_v.strip("\"'`")
                    if raw_v in ("true", "false"):
                        vtype = "boolean"
                        dval = raw_v == "true"
                    elif re.match(r"^-?\d+(\.\d+)?$", raw_v):
                        vtype = "number"
                        dval = float(raw_v) if "." in raw_v else int(raw_v)
                    elif re.match(r"^[\"'`]#[0-9a-fA-F]{3,8}[\"'`]$", raw_v):
                        vtype = "color"
                    variables.append({"id": k, "type": vtype, "label": k, "defaultValue": dval})

    first = compositions[0] if compositions else None
    audio_files = [p for p in tree_paths if re.search(r"\.(wav|mp3|ogg|m4a)$", p, re.I)]
    custom_fonts = [p for p in tree_paths if re.search(r"\.(woff2?|ttf|otf)$", p, re.I)]
    tech = ["Remotion", "React"]
    pkg_l = files.get("package.json", "").lower()
    if "tailwindcss" in pkg_l:
        tech.append("Tailwind CSS")
    if "three" in pkg_l:
        tech.append("Three.js")
    if "zod" in pkg_l:
        tech.append("Zod")

    return {
        "width": first["width"] if first else None,
        "height": first["height"] if first else None,
        "durationSec": first["durationSec"] if first else None,
        "fps": first["fps"] if first else None,
        "creativeIntent": None,
        "variables": variables[:16],
        "compositions": compositions[:12],
        "techStack": tech,
        "hasCaptions": any("caption" in p.lower() or "subtitle" in p.lower() for p in tree_paths),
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
    releases: list[dict[str, Any]],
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

    # 1. README 视频标签与 GitHub user-attachments 视频
    for m in re.finditer(r'<(?:video|source)\b[^>]*\bsrc=["\']([^"\']+)["\']', readme, re.I):
        push(m.group(1), 100)
    for m in re.finditer(r"https?://github\.com/user-attachments/assets/[A-Za-z0-9-]+", readme, re.I):
        push(m.group(0), 96)

    # 2. Releases 附件中的 mp4 / webm / gif
    for rel in releases:
        for asset in rel.get("assets", []) or []:
            aname = str(asset.get("name", ""))
            if re.search(r"\.(mp4|webm|gif)$", aname, re.I):
                push(str(asset.get("browser_download_url", "")), 92 if not aname.lower().endswith(".gif") else 84)

    # 3. 仓库文件树中的 demo/preview 视频或封面图
    for p in tree_paths:
        if re.search(r"\.(mp4|webm|gif)$", p, re.I):
            push(p, 88 if re.search(r"(demo|preview|example|render|output|showcase)", p, re.I) else 68)
        elif re.search(r"(demo|preview|promo|screenshot|cover|thumbnail).*\.(png|webp|jpg|jpeg)$", p, re.I):
            push(p, 60)

    # 4. README Markdown 图片与 HTML <img src="...">
    for m in re.finditer(r"!\[[^\]]*\]\(([^)\s]+)", readme):
        push(m.group(1), 76 if m.group(1).lower().endswith(".gif") else 52)
    for m in re.finditer(r'<img\b[^>]*\bsrc=["\']([^"\']+)["\']', readme, re.I):
        push(m.group(1), 74 if m.group(1).lower().endswith(".gif") else 48)

    candidates.sort(key=lambda x: x[0], reverse=True)

    gh_headers = _gh_headers()
    for _, url in candidates[:6]:
        try:
            async with client.stream(
                "GET", url, headers=gh_headers, follow_redirects=True, timeout=20.0
            ) as resp:
                if resp.status_code != 200:
                    continue
                ct = resp.headers.get("content-type", "").lower()
                ext_kind: tuple[str, str] | None = None
                clean_url = url.lower().split("?")[0]
                if "video/mp4" in ct or clean_url.endswith(".mp4"):
                    ext_kind = (".mp4", "video")
                elif "video/webm" in ct or clean_url.endswith(".webm"):
                    ext_kind = (".webm", "video")
                elif "image/gif" in ct or clean_url.endswith(".gif"):
                    ext_kind = (".gif", "gif")
                elif "image/webp" in ct or clean_url.endswith(".webp"):
                    ext_kind = (".webp", "image")
                elif "image/png" in ct or clean_url.endswith(".png"):
                    ext_kind = (".png", "image")
                elif "image/jpeg" in ct or re.search(r"\.jpe?g$", clean_url):
                    ext_kind = (".jpg", "image")

                if not ext_kind:
                    continue

                # 优先检查 Content-Length 短路，杜绝大文件 OOM
                cl_raw = resp.headers.get("content-length")
                if cl_raw and cl_raw.isdigit() and int(cl_raw) > MAX_MEDIA_BYTES:
                    return {
                        "status": "external_only",
                        "kind": ext_kind[1],
                        "sourceUrl": url,
                        "renderCommand": render_command,
                        "note": "源预览文件超过 12MB，保留远程直链播放。",
                    }

                chunks = bytearray()
                oversized = False
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    chunks.extend(chunk)
                    if len(chunks) > MAX_MEDIA_BYTES:
                        oversized = True
                        break

                if oversized:
                    return {
                        "status": "external_only",
                        "kind": ext_kind[1],
                        "sourceUrl": url,
                        "renderCommand": render_command,
                        "note": "源预览文件超过 12MB，保留远程直链播放。",
                    }

                buf = bytes(chunks)
                if len(buf) < 2048:
                    continue

            ext, kind = ext_kind
            fname = f"{slug}{ext}"
            stored = await storage_service.save_bytes_async(
                "media", fname, buf, content_type=ct or None
            )
            dims = _probe_image_dimensions(buf, ext) if kind != "video" else None
            storage_note = (
                "已由 FastAPI 采集器自动转存至对象存储（S3/OSS/MinIO）。"
                if stored.backend == "s3"
                else "已由 FastAPI 采集器自动缓存至本地。"
            )
            return {
                "status": "ready",
                "kind": kind,
                "localPath": stored.url,
                "sourceUrl": url,
                "width": dims[0] if dims else None,
                "height": dims[1] if dims else None,
                "renderCommand": render_command,
                "note": storage_note,
            }
        except Exception:
            continue

    return {
        "status": "pending_render",
        "kind": "none",
        "renderCommand": render_command,
        "note": "源仓库未提供预渲染 MP4/GIF，已纳入渲染队列。",
    }


async def crawl_github_repo(
    repo_input: str,
    *,
    require_qualified: bool = False,
    on_stage: Any = None,
) -> dict[str, Any] | None:
    def _emit(stage: str, msg: str, level: str = "INFO"):
        if on_stage:
            try:
                on_stage(stage, msg, level)
            except Exception:
                pass

    owner, name = parse_repo_input(repo_input)
    full_name = f"{owner}/{name}"
    gh_headers = _gh_headers()
    client = http_pool.get_client()

    _emit("fetch", f"正在拉取仓库元数据与文件树：{full_name}")
    repo_res = await client.get(
        f"https://api.github.com/repos/{full_name}", headers=gh_headers, timeout=20.0
    )
    if repo_res.status_code != 200:
        raise ValueError(f"GitHub API 返回 {repo_res.status_code}：{full_name}")
    repo = repo_res.json()
    branch = repo.get("default_branch", "main")

    tree_res = await client.get(
        f"https://api.github.com/repos/{full_name}/git/trees/{quote(branch)}?recursive=1",
        headers=gh_headers,
        timeout=20.0,
    )
    tree_items = tree_res.json().get("tree", []) if tree_res.status_code == 200 else []
    tree_paths = [e["path"] for e in tree_items if e.get("type") == "blob"]
    path_set = set(tree_paths)
    path_set_lower = {p.lower() for p in tree_paths}

    # 仅当仓库内未直接发现视频/封面文件时才查 releases，节省 GitHub 核心 API 限额
    has_local_media = any(
        re.search(r"\.(mp4|webm|gif)$", p, re.I) for p in tree_paths
    )
    releases: list[dict[str, Any]] = []
    if not has_local_media:
        rel_res = await client.get(
            f"https://api.github.com/repos/{full_name}/releases",
            headers=gh_headers,
            params={"per_page": 2},
            timeout=20.0,
        )
        if rel_res.status_code == 200 and isinstance(rel_res.json(), list):
            releases = rel_res.json()

    wanted = [
        "README.md",
        "readme.md",
        "BRIEF.md",
        "hyperframes.json",
        "package.json",
        "index.html",
        "src/Root.tsx",
        "src/Video.tsx",
        "remotion/Root.tsx",
        "src/remotion/Root.tsx",
    ]
    # 补充最多 1 个子目录中的 index.html 或 Root.tsx
    for p in tree_paths:
        if p not in wanted and re.search(r"(^|/)(Root|Video)\.(tsx|jsx)$", p):
            wanted.append(p)
            break

    present_wanted = [fp for fp in wanted if fp in path_set]

    async def _fetch_raw_file(fp: str) -> tuple[str, str | None]:
        try:
            r = await client.get(
                f"https://raw.githubusercontent.com/{full_name}/{quote(branch)}/{fp}",
                headers=gh_headers,
                timeout=15.0,
            )
            if r.status_code == 200:
                return fp, r.text
        except Exception:
            pass
        return fp, None

    files: dict[str, str] = {}
    if present_wanted:
        fetched = await asyncio.gather(*(_fetch_raw_file(fp) for fp in present_wanted))
        for fp, text_val in fetched:
            if text_val is not None:
                files[fp] = text_val

    readme = files.get("README.md") or files.get("readme.md") or ""
    framework = _detect_framework(path_set_lower, files.get("package.json", ""), readme)

    if require_qualified and not is_qualified_motion_repo(
        repo["full_name"], framework, repo.get("language")
    ):
        _emit("filter", f"命中质量过滤规则，跳过非动效模板/引擎本体：{repo['full_name']} ({framework})", "WARN")
        return None

    _emit("extract", f"已识别框架 {framework}，开始解析结构化参数与轨道")
    if framework == "hyperframes":
        ext_data = _extract_hyperframes(files, tree_paths)
    elif framework == "remotion":
        ext_data = _extract_remotion(files, tree_paths)
    else:
        tech = [framework]
        if repo.get("language") and repo["language"] not in tech:
            tech.append(repo["language"])
        ext_data = {
            "width": None,
            "height": None,
            "durationSec": None,
            "fps": None,
            "creativeIntent": None,
            "variables": [],
            "compositions": [],
            "techStack": tech,
            "hasCaptions": False,
            "hasAudio": False,
            "audioFiles": [],
            "customFonts": [],
            "devCommand": "npm run dev",
            "renderCommand": None,
        }

    slug = to_slug(full_name)
    categories, style_tags = _infer_categories(
        full_name, repo.get("description") or "", readme, framework
    )
    _emit("media", f"正在检测并缓存效果视频/封面：{repo['full_name']}")
    media = await _capture_media(
        client,
        slug,
        full_name,
        branch,
        readme,
        releases,
        tree_paths,
        ext_data.get("renderCommand"),
    )

    h1 = re.search(r"^#\s+(.+)$", readme, re.M)
    raw_title = h1.group(1).strip() if h1 else repo["name"]
    raw_title = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", raw_title)
    raw_title = re.sub(r"<[^>]+>", "", raw_title).strip()
    if not raw_title or re.match(r"^remotion video$", raw_title, re.I) or len(raw_title) < 3:
        raw_title = repo["name"].replace("-", " ").replace("_", " ").title()

    summary = (
        ext_data.get("creativeIntent")
        or repo.get("description")
        or f"基于 {framework} 构建的开源代码化动效模板。"
    )
    summarized_by = "rule"
    final_title = raw_title[:160]
    final_summary = summary[:220]
    final_categories = categories
    final_style_tags = style_tags

    if is_llm_configured():
        ai_summary = await _summarize_crawled_repo_with_ai(
            repo_full_name=repo["full_name"],
            description=repo.get("description") or "",
            framework=framework,
            tech_stack=ext_data.get("techStack", []),
            creative_intent=ext_data.get("creativeIntent") or "",
            readme_excerpt=readme[:1200],
        )
        if ai_summary:
            final_title = ai_summary.get("title") or final_title
            final_summary = ai_summary.get("summary") or final_summary
            if ai_summary.get("categories"):
                final_categories = ai_summary["categories"]
            if ai_summary.get("styleTags"):
                final_style_tags = ai_summary["styleTags"]
            summarized_by = "llm"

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
            "title": final_title[:160],
            "originalName": repo["name"],
            "summary": final_summary[:220],
            "creativeIntent": ext_data.get("creativeIntent"),
            "framework": framework,
            "techStack": ext_data.get("techStack", []),
            "categories": final_categories,
            "styleTags": final_style_tags,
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
            "remixPrompt": f"请使用开源动效模板「{final_title}」（{repo['html_url']}），克隆并验证本地可运行后，将文案与主色抽离为顶部配置常量以方便直接替换。",
            "commands": {
                "install": "npm install",
                "dev": ext_data.get("devCommand"),
                "render": ext_data.get("renderCommand"),
            },
            "summarizedBy": summarized_by,
            "repoUpdatedAt": repo.get("pushed_at") or repo.get("updated_at") or now_iso,
            "ingestedAt": now_iso,
        }


async def _summarize_crawled_repo_with_ai(
    *,
    repo_full_name: str,
    description: str,
    framework: str,
    tech_stack: list[str],
    creative_intent: str,
    readme_excerpt: str,
) -> dict[str, Any] | None:
    """调用可选 OpenAI 兼容 LLM 为采集的开源动效仓库生成中文标题、卖点摘要与分类标签。"""
    system_prompt = (
        "你是 MotionCopy 动效模板库的编辑助手。根据开源动效仓库元数据，输出严格 JSON："
        '{"title":"12-24字简体中文吸睛标题","summary":"40-90字简体中文卖点与适用场景总结",'
        '"categories":["从 文字排版、信息图解、界面演示、场景叙事、背景特效 中选1-2个"],'
        '"styleTags":["2-4个简短中文风格标签"]}。仅输出 JSON。'
    )
    user_prompt = json.dumps(
        {
            "repo": repo_full_name,
            "description": description,
            "framework": framework,
            "techStack": tech_stack[:8],
            "creativeIntent": creative_intent,
            "readmeExcerpt": readme_excerpt,
        },
        ensure_ascii=False,
    )
    data = await chat_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=0.3,
        max_tokens=500,
    )
    if not data:
        return None

    allowed_cats = {"文字排版", "信息图解", "界面演示", "场景叙事", "背景特效"}
    title = str(data.get("title") or "").strip()[:80]
    summary = str(data.get("summary") or "").strip()[:220]
    raw_cats = data.get("categories")
    cats = (
        [str(c).strip() for c in raw_cats if str(c).strip() in allowed_cats][:3]
        if isinstance(raw_cats, list)
        else []
    )
    raw_tags = data.get("styleTags")
    tags = (
        [str(t).strip()[:16] for t in raw_tags if str(t).strip()][:5]
        if isinstance(raw_tags, list)
        else []
    )
    if not title and not summary:
        return None
    return {
        "title": title or None,
        "summary": summary or None,
        "categories": cats or None,
        "styleTags": tags or None,
    }


async def search_github_repos(
    query: str, per_page: int = 10, sort: str = "stars", page: int = 1
) -> list[str]:
    client = http_pool.get_client()
    gh_headers = _gh_headers()
    for attempt in range(2):
        res = await client.get(
            "https://api.github.com/search/repositories",
            headers=gh_headers,
            params={
                "q": query,
                "sort": sort,
                "order": "desc",
                "per_page": per_page,
                "page": page,
            },
            timeout=20.0,
        )
        if res.status_code in (403, 429) and attempt == 0:
            retry_after = res.headers.get("retry-after")
            wait_sec = float(retry_after) if (retry_after and retry_after.isdigit()) else 2.0
            await asyncio.sleep(min(wait_sec, 5.0))
            continue
        if res.status_code != 200:
            return []
        return [item["full_name"] for item in res.json().get("items", [])]
    return []
