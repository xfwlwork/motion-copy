from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Awaitable, Callable

from .ai_config_service import (
    DEFAULT_DIRECTOR_PLANNER_PROMPT,
    DEFAULT_DIRECTOR_SHOT_CODER_PROMPT,
    RuntimeLlmConfig,
)
from .credit_service import normalize_tier
from .llm_client import chat_json

DIRECTOR_TEMPLATE_PREFIX = "director:"
MAX_SHOT_CODE_BYTES = 40 * 1024

# 静态安全审查黑名单（第一道防线，配合前端无 allow-same-origin 隔离沙箱 + CSP）
_FORBIDDEN_CODE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("fetch", re.compile(r"\bfetch\s*\(", re.I)),
    ("XMLHttpRequest", re.compile(r"\bXMLHttpRequest\b", re.I)),
    ("WebSocket", re.compile(r"\bWebSocket\b", re.I)),
    ("EventSource", re.compile(r"\bEventSource\b", re.I)),
    ("sendBeacon", re.compile(r"\bsendBeacon\s*\(", re.I)),
    ("document.cookie", re.compile(r"document\s*\.\s*cookie\b", re.I)),
    ("localStorage", re.compile(r"\blocalStorage\b", re.I)),
    ("sessionStorage", re.compile(r"\bsessionStorage\b", re.I)),
    ("indexedDB", re.compile(r"\bindexedDB\b", re.I)),
    ("window.parent", re.compile(r"\b(?:window|self|globalThis)\s*\.\s*parent\b", re.I)),
    ("window.top", re.compile(r"\b(?:window|self|globalThis)\s*\.\s*top\b", re.I)),
    ("window.open", re.compile(r"\bwindow\s*\.\s*open\s*\(", re.I)),
    ("importScripts", re.compile(r"\bimportScripts\s*\(", re.I)),
    ("dynamic import", re.compile(r"\bimport\s*\(", re.I)),
    ("eval", re.compile(r"\beval\s*\(", re.I)),
    ("Function constructor", re.compile(r"\bnew\s+Function\s*\(", re.I)),
    ("setInterval", re.compile(r"\bsetInterval\s*\(", re.I)),
    ("setTimeout", re.compile(r"\bsetTimeout\s*\(", re.I)),
    ("infinite while loop", re.compile(r"\bwhile\s*\(\s*true\s*\)", re.I)),
]

# 4 套真 3D Three.js / WebGL 电影级风格圣经（彻底告别 PPT 卡片）
MOTION_STYLES: dict[str, dict[str, Any]] = {
    "3d-cyber-city": {
        "id": "3d-cyber-city",
        "name": "3D 赛博数据都市",
        "category": "3D 穿行",
        "defaultAccent": "#38BDF8",
        "defaultBg": "#030712",
        "defaultAspectRatio": "16:9",
        "description": "Three.js 真 3D 发光摩天柱阵 + 指数深空雾 + 穿梭光流粒子 + 低空电影飞越运镜 + 2.39:1 宽银幕字幕。",
        "sampleScript": "告别千篇一律的平面 PPT 模板；多线程 AI 导演直接为你构建真实 3D 空间与电影摄影机轨迹；光影、材质、运镜实时渲染，单镜不满意还能对话重写。",
        "previewPalette": ["#030712", "#0F1D3A", "#38BDF8", "#F43F5E"],
        "invariants": {
            "visualStyle": "Three.js PBR 暗黑赛博 3D 数据城市 + 宽银幕电影质感",
            "paletteRule": "深空雾底 #030712 + 金属深灰建筑 + 高发光霓虹强调色线框与顶光",
            "typographyRule": "禁止 PPT 居中卡片！85% 画面归 3D 都市运镜，底部极简电影字幕",
            "motionCurve": "低空飞越 Fly-Through / 摇臂拉升 Crane-Up / 宏大环绕 Orbit",
            "forbidden": ["严禁绘制占屏大矩形 PPT 文本框", "严禁静态平面背景"],
        },
        "motionMd": (
            "# 3D Motion Style: Cyber Data Metropolis (Three.js)\n"
            "- Engine: `mode: 'three'`, ACESFilmic tone mapping, deep exponential fog `#030712`.\n"
            "- 3D Scene: 50+ procedural metallic skyscrapers with glowing neon `EdgesGeometry` rooftops, reflective grid ground, 200+ flying light particles.\n"
            "- Camera: cinematic dolly/fly-through with subtle bank roll, crane-up skyline reveal, or wide hero orbit.\n"
            "- Overlay: ONLY minimal cinema subtitles via `helpers.drawCinemaCaption(overlayCtx, { letterbox: true, ... })`."
        ),
    },
    "3d-obsidian-product": {
        "id": "3d-obsidian-product",
        "name": "暗黑金属 3D 雕塑",
        "category": "3D 发布会",
        "defaultAccent": "#A855F7",
        "defaultBg": "#05060F",
        "defaultAspectRatio": "16:9",
        "description": "棚拍级三点边缘光 + PBR 金属/晶体多面体雕塑 + 悬浮能量轨道环 + 苹果发布会式慢速环绕推镜。",
        "sampleScript": "真正令人屏息的视觉表达，来自光影、材质与空间的呼吸感。用代码驱动 3D 金属雕塑与棚拍布光，在浏览器里直接拍出旗舰发布会级大片。",
        "previewPalette": ["#05060F", "#1E1B4B", "#A855F7", "#38BDF8"],
        "invariants": {
            "visualStyle": "旗舰科技发布会 3D PBR 金属与晶体雕塑棚拍",
            "paletteRule": "深邃黑曜石空间 + 冷青/强调色三点轮廓光（Rim Light）+ 金属高光反射",
            "typographyRule": "居中底部极简电影片名，零边框、大留白",
            "motionCurve": "丝滑慢速 Orbit + Dolly-In 推镜 + 悬浮轨道环多轴公转",
            "forbidden": ["严禁绘制 2D 扁平卡片框"],
        },
        "motionMd": (
            "# 3D Motion Style: Obsidian Metal Keynote Sculpture (Three.js)\n"
            "- Engine: `mode: 'three'`, studio 3-point lighting (key directional + cyan rim + accent underlight).\n"
            "- 3D Scene: central metallic `TorusKnotGeometry` / `IcosahedronGeometry` sculpture, outer wireframe crystal cage, 3 tilted glowing orbital rings, floating micro-shards.\n"
            "- Camera: silky slow orbit and dolly-in hero shot.\n"
            "- Overlay: centered minimal cinema caption via `helpers.drawCinemaCaption(overlayCtx, { align: 'center', ... })`."
        ),
    },
    "3d-isometric-world": {
        "id": "3d-isometric-world",
        "name": "等距 3D 微缩架构",
        "category": "3D 科普",
        "defaultAccent": "#10B981",
        "defaultBg": "#071324",
        "defaultAspectRatio": "16:9",
        "description": "精密等距 3D 悬浮模块矩阵 + 逐层拔地而起的建筑节点 + 3D 弧线数据光球传输 + 真实投影，专攻技术与商业拆解。",
        "sampleScript": "第一步：总导演把创意拆解成独立 3D 分镜契约；第二步：多线程并发构建几何体与光照；第三步：数据光束贯通全网，实时合成高清成片。",
        "previewPalette": ["#071324", "#0F2942", "#10B981", "#38BDF8"],
        "invariants": {
            "visualStyle": "精密微缩等距 3D 科技沙盘与发光数据链路",
            "paletteRule": "深蓝技术底色 + 分层立体方阵 + 发光节点与能量脉冲光球",
            "typographyRule": "左上角工程编号 + 底部极简电影说明字幕",
            "motionCurve": "方阵波浪起伏 + 模块依次弹性升起 + 脉冲光球沿 3D 贝塞尔弧线穿梭",
            "forbidden": ["严禁退化为 2D 流程图"],
        },
        "motionMd": (
            "# 3D Motion Style: Isometric Micro-Architecture World (Three.js)\n"
            "- Engine: `mode: 'three'`, telephoto/isometric camera framing with soft cast shadows.\n"
            "- 3D Scene: 5x5 tiered floating architectural blocks rising with elastic easing, glowing core server pillars, animated 3D data pulse spheres travelling along curved arcs.\n"
            "- Camera: poised elevated 3/4 isometric pan with gentle zoom.\n"
            "- Overlay: minimal caption via `helpers.drawCinemaCaption(overlayCtx, ...)`."
        ),
    },
    "3d-popup-stage": {
        "id": "3d-popup-stage",
        "name": "3D 立体书折叠舞台",
        "category": "3D 纸艺",
        "defaultAccent": "#E11D48",
        "defaultBg": "#F4EDE1",
        "defaultAspectRatio": "16:9",
        "description": "真实 3D 暖纸桌面 + 绕底边 90° 依次弹起立起来的 5 层立体纸艺折页 + 暖阳长阴影 + 12fps 定格手拍微抖动。",
        "sampleScript": "约束越多，作品越不平庸。当满桌平平无奇的纸张都躺着时，只有经过精心编排的立体书一层层立起来，在光影里真正脱颖而出。",
        "previewPalette": ["#F4EDE1", "#E7DAC5", "#E11D48", "#18181B"],
        "invariants": {
            "visualStyle": "温暖手工 3D 立体书（Pop-up Book）定格动画",
            "paletteRule": "暖米纸桌 #F4EDE1 + 奶油卡纸 + 朱砂强调色 + 真实定向光软阴影",
            "typographyRule": "浅色底墨黑极简映画字幕（light: true）",
            "motionCurve": "12fps 定格步进量化 + 纸板绕底边铰链从 90° 弹性翻折立起（easeOutBack）",
            "forbidden": ["严禁暗黑霓虹色", "严禁去掉真实 3D 阴影"],
        },
        "motionMd": (
            "# 3D Motion Style: Tactile 3D Pop-Up Book Stage (Three.js)\n"
            "- Engine: `mode: 'three'`, warm daylight directional light casting crisp soft shadows onto an archival paper tabletop `#F4EDE1`.\n"
            "- 3D Scene: open book base with 5 hinged paper layers popping up sequentially around their bottom X-axis with `easeOutBack` overshoot + paper cutout arches & tabs.\n"
            "- Camera: stop-motion 12fps quantized micro-handheld drift gliding across the pop-up stage.\n"
            "- Overlay: light-mode cinema caption via `helpers.drawCinemaCaption(overlayCtx, { light: true, ... })`."
        ),
    },
}

# 向下兼容旧版 V2.0 Phase 1 2D 风格 ID
_LEGACY_STYLE_ALIAS: dict[str, str] = {
    "cyberpunk-hud": "3d-cyber-city",
    "aurora-glass": "3d-obsidian-product",
    "blueprint-explainer": "3d-isometric-world",
    "paper-stopmotion": "3d-popup-stage",
}


def is_director_template_id(template_id: str | None) -> bool:
    return bool(template_id and template_id.startswith(DIRECTOR_TEMPLATE_PREFIX))


def parse_director_style_id(template_id: str) -> str:
    if template_id.startswith(DIRECTOR_TEMPLATE_PREFIX):
        raw = template_id[len(DIRECTOR_TEMPLATE_PREFIX) :].strip()
        if raw in MOTION_STYLES:
            return raw
        if raw in _LEGACY_STYLE_ALIAS:
            return _LEGACY_STYLE_ALIAS[raw]
    return "3d-cyber-city"


def resolve_motion_style(style_id: str) -> dict[str, Any] | None:
    if style_id in MOTION_STYLES:
        return MOTION_STYLES[style_id]
    mapped = _LEGACY_STYLE_ALIAS.get(style_id)
    if mapped:
        return MOTION_STYLES[mapped]
    return None


def list_motion_styles() -> list[dict[str, Any]]:
    return [
        {
            "id": s["id"],
            "name": s["name"],
            "category": s["category"],
            "defaultAccent": s["defaultAccent"],
            "defaultBg": s["defaultBg"],
            "defaultAspectRatio": s["defaultAspectRatio"],
            "description": s["description"],
            "sampleScript": s["sampleScript"],
            "previewPalette": s["previewPalette"],
            "invariants": s["invariants"],
            "motionMd": s["motionMd"],
        }
        for s in MOTION_STYLES.values()
    ]


def director_job_credits(speed_tier: str) -> int:
    if speed_tier == "turbo":
        return 20
    return 15


def director_shot_concurrency(membership_tier: str) -> int:
    tier = normalize_tier(membership_tier)
    if tier == "svip":
        return 6
    if tier == "pro":
        return 4
    return 2


def director_max_shots(membership_tier: str) -> int:
    tier = normalize_tier(membership_tier)
    if tier == "svip":
        return 8
    if tier == "pro":
        return 6
    return 4


def director_regen_credits(membership_tier: str) -> int:
    tier = normalize_tier(membership_tier)
    if tier == "svip":
        return 1
    if tier == "pro":
        return 2
    return 3


def strip_code_fences(raw: str) -> str:
    text = (raw or "").strip()
    m = re.match(r"^```(?:javascript|js|ts)?\s*\n([\s\S]*?)\n```$", text, re.I)
    if m:
        return m.group(1).strip()
    return text


def validate_shot_code(code: str) -> tuple[bool, str]:
    """后端静态安全审查 + window.film (3D Three.js / 2D) 确定性协议校验。"""
    cleaned = strip_code_fences(code)
    if not cleaned:
        return False, "镜头代码为空"
    encoded_len = len(cleaned.encode("utf-8"))
    if encoded_len > MAX_SHOT_CODE_BYTES:
        return False, f"镜头代码超过 {MAX_SHOT_CODE_BYTES // 1024}KB 安全上限"

    for label, pattern in _FORBIDDEN_CODE_PATTERNS:
        if pattern.search(cleaned):
            return False, f"安全拦截：镜头代码禁止使用 `{label}`"

    if "window.film" not in cleaned:
        return False, "协议校验失败：代码必须挂载 `window.film = { mode, slots, init, frame }` 对象"
    if not re.search(r"\bframe\s*(?:\(|:\s*(?:function|\())", cleaned):
        return False, "协议校验失败：`window.film` 必须定义 `frame(...)` 函数"
    if re.search(r"""mode\s*:\s*['"]three['"]""", cleaned) and not re.search(
        r"\binit\s*(?:\(|:\s*(?:function|\())", cleaned
    ):
        return False, "协议校验失败：3D 模式（mode: 'three'）必须提供 `init(THREE, renderer, width, height)` 初始化函数"

    return True, "ok"


def _split_script_segments(script_text: str, max_shots: int) -> list[str]:
    cleaned = re.sub(r"\r\n?", "\n", (script_text or "").strip())
    lines: list[str] = []
    for raw_line in cleaned.split("\n"):
        ln = raw_line.strip()
        if not ln or ln.isdigit() or "-->" in ln:
            continue
        lines.append(ln)
    merged = " ".join(lines)
    raw_parts = [
        p.strip()
        for p in re.split(r"[。！？!?；;\n]+", merged)
        if p and p.strip()
    ]
    if not raw_parts:
        raw_parts = [cleaned or "用代码导演真实 3D 电影空间"]

    target_max = max(2, min(max_shots, 6))
    parts = list(raw_parts)
    while len(parts) > target_max:
        shortest_idx = min(range(len(parts) - 1), key=lambda i: len(parts[i]) + len(parts[i + 1]))
        parts[shortest_idx] = f"{parts[shortest_idx]}，{parts[shortest_idx + 1]}"
        parts.pop(shortest_idx + 1)

    if len(parts) == 1 and len(parts[0]) > 24:
        mid = len(parts[0]) // 2
        comma = parts[0].find("，", max(6, mid - 8))
        if comma != -1 and comma < len(parts[0]) - 6:
            parts = [parts[0][:comma].strip(), parts[0][comma + 1 :].strip()]

    return parts[:target_max]


def _extract_headline_and_sub(text: str) -> tuple[str, str]:
    clean = text.strip()
    if len(clean) <= 16:
        return clean, ""
    for sep in ("：", ":", "，", ",", " "):
        idx = clean.find(sep)
        if 4 <= idx <= 18:
            return clean[:idx].strip(), clean[idx + 1 :].strip()
    return clean[:14].strip(), clean[14:].strip()


def _allocate_shot_timings(
    shots: list[dict[str, Any]], target_duration: int | None
) -> float:
    if not shots:
        return float(target_duration or 12)
    if target_duration is None or target_duration <= 0:
        cursor = 0.0
        for s in shots:
            dur = round(max(2.6, min(6.0, float(s.get("durationSec") or 3.6))), 2)
            s["startSec"] = round(cursor, 2)
            s["durationSec"] = dur
            cursor += dur
        return round(cursor, 2)

    weights = [max(8, len(str(s.get("narrationText") or "")) + 8) for s in shots]
    total_w = float(sum(weights)) or 1.0
    target = float(target_duration)
    allocated = [round(max(1.5, target * (w / total_w)), 2) for w in weights]
    diff = round(target - sum(allocated), 2)
    if abs(diff) >= 0.05:
        max_idx = max(range(len(allocated)), key=lambda i: allocated[i])
        allocated[max_idx] = round(max(1.5, allocated[max_idx] + diff), 2)

    cursor = 0.0
    for idx, s in enumerate(shots):
        s["startSec"] = round(cursor, 2)
        s["durationSec"] = allocated[idx]
        cursor += allocated[idx]
    return round(cursor, 2)


def _normalize_slots(
    raw_slots: Any,
    fallback_headline: str,
    fallback_subtitle: str,
    accent: str,
) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if isinstance(raw_slots, dict):
        for k, v in raw_slots.items():
            key = re.sub(r"[^a-zA-Z0-9_]", "", str(k))[:32]
            if not key or not isinstance(v, dict):
                continue
            stype = str(v.get("type") or "text")
            if stype not in ("text", "color", "number", "boolean"):
                stype = "text"
            label = str(v.get("label") or key)[:32]
            slot_obj: dict[str, Any] = {"type": stype, "label": label}
            if stype == "text":
                slot_obj["default"] = str(v.get("default") or "")[:160]
            elif stype == "color":
                c = str(v.get("default") or accent)
                slot_obj["default"] = c if re.match(r"^#[0-9a-fA-F]{3,8}$", c) else accent
            elif stype == "number":
                try:
                    d_val = float(v.get("default", 1.0))
                except Exception:
                    d_val = 1.0
                min_v = float(v.get("min", 0.2)) if v.get("min") is not None else 0.2
                max_v = float(v.get("max", 2.0)) if v.get("max") is not None else 2.0
                if max_v <= min_v:
                    max_v = min_v + 1.0
                slot_obj["default"] = max(min_v, min(max_v, d_val))
                slot_obj["min"] = min_v
                slot_obj["max"] = max_v
                slot_obj["step"] = float(v.get("step", 0.1)) if v.get("step") is not None else 0.1
            else:
                slot_obj["default"] = bool(v.get("default", True))
            result[key] = slot_obj

    if "headline" not in result:
        result["headline"] = {"type": "text", "label": "电影片名/主句", "default": fallback_headline[:48]}
    if "subtitle" not in result:
        result["subtitle"] = {"type": "text", "label": "底部字幕", "default": fallback_subtitle[:120]}
    if "accent" not in result:
        result["accent"] = {"type": "color", "label": "3D 光源主色", "default": accent}
    return result


def build_deterministic_shot_code(
    *,
    style_id: str,
    shot_index: int,
    total_shots: int,
    headline: str,
    subtitle: str,
    accent: str,
    instruction: str | None = None,
) -> tuple[dict[str, dict[str, Any]], str]:
    """
    构建真正的 Three.js WebGL 3D 电影级镜头代码（支持 4 种高完成度 3D 空间 + 多变电影摄影机轨迹 + 极简映画字幕）。
    """
    eff_style = _LEGACY_STYLE_ALIAS.get(style_id, style_id)
    if eff_style not in MOTION_STYLES:
        eff_style = "3d-cyber-city"
    eff_accent = accent
    cam_mode = shot_index % 3  # 0=穿行/推镜, 1=摇臂/环绕, 2=宏观俯瞰/仰拍

    if instruction:
        ins = instruction.lower()
        if "立体书" in instruction or "纸" in instruction or "popup" in ins:
            eff_style = "3d-popup-stage"
        elif "等距" in instruction or "架构" in instruction or "蓝图" in instruction or "iso" in ins:
            eff_style = "3d-isometric-world"
        elif "金属" in instruction or "雕塑" in instruction or "发布会" in instruction or "极光" in instruction or "obsidian" in ins:
            eff_style = "3d-obsidian-product"
        elif "赛博" in instruction or "都市" in instruction or "城市" in instruction or "cyber" in ins:
            eff_style = "3d-cyber-city"

        if "红" in instruction or "朱砂" in instruction or "rose" in ins:
            eff_accent = "#F43F5E"
        elif "绿" in instruction or "翡翠" in instruction or "emerald" in ins:
            eff_accent = "#10B981"
        elif "金" in instruction or "黄" in instruction or "amber" in ins:
            eff_accent = "#F59E0B"
        elif "紫" in instruction or "violet" in ins:
            eff_accent = "#A855F7"
        elif "蓝" in instruction or "青" in instruction or "cyan" in ins:
            eff_accent = "#38BDF8"

        if "环绕" in instruction or "orbit" in ins:
            cam_mode = 2
        elif "拉升" in instruction or "俯拍" in instruction or "crane" in ins:
            cam_mode = 1
        elif "穿行" in instruction or "推镜" in instruction or "dolly" in ins:
            cam_mode = 0

    cam_names = ["FLY-THROUGH", "CRANE-UP", "ORBIT-HERO"]
    kicker_default = f"CAM {shot_index + 1:02d}/{total_shots:02d} · {cam_names[cam_mode]}"
    slots: dict[str, dict[str, Any]] = {
        "kicker": {"type": "text", "label": "摄影机角标", "default": kicker_default},
        "headline": {"type": "text", "label": "电影片名/主句", "default": headline},
        "subtitle": {"type": "text", "label": "底部电影字幕", "default": subtitle},
        "accent": {"type": "color", "label": "3D 光源主色", "default": eff_accent},
        "cameraSpeed": {"type": "number", "label": "运镜速度", "default": 1.0, "min": 0.4, "max": 2.0, "step": 0.1},
        "letterbox": {"type": "boolean", "label": "2.39:1 宽银幕黑边", "default": True},
    }
    slots_json = json.dumps(slots, ensure_ascii=False)

    if eff_style == "3d-obsidian-product":
        code = f"""window.film = {{
  mode: "three",
  slots: {slots_json},
  init(THREE, renderer, w, h, helpers) {{
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#05060F");
    scene.fog = new THREE.FogExp2("#05060F", 0.042);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120);
    camera.position.set(0, 1.4, 9.5);

    // 三点棚拍电影布光（主光 + 冷青边缘轮廓光 + 强调色底光）
    const ambient = new THREE.AmbientLight("#1E1B4B", 0.9);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight("#FFFFFF", 2.8);
    keyLight.position.set(6, 9, 7);
    keyLight.castShadow = true;
    scene.add(keyLight);

    const rimLight = new THREE.PointLight("#38BDF8", 28, 28);
    rimLight.position.set(-7, 4, -5);
    scene.add(rimLight);

    const accentLight = new THREE.PointLight("{eff_accent}", 36, 30);
    accentLight.position.set(4, -2.5, 4);
    scene.add(accentLight);

    // 抛光黑曜石金属主雕塑
    const heroGroup = new THREE.Group();
    const coreMat = new THREE.MeshStandardMaterial({{
      color: "#111827",
      metalness: 0.94,
      roughness: 0.14,
      emissive: "{eff_accent}",
      emissiveIntensity: 0.22,
    }});
    const coreGeo = { "new THREE.TorusKnotGeometry(1.55, 0.44, 140, 24)" if cam_mode != 1 else "new THREE.IcosahedronGeometry(1.85, 1)" };
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.castShadow = true;
    heroGroup.add(coreMesh);

    // 外层发光晶体几何线框壳
    const cageGeo = new THREE.IcosahedronGeometry(2.65, 1);
    const cageEdges = new THREE.EdgesGeometry(cageGeo);
    const cageMat = new THREE.LineBasicMaterial({{ color: "{eff_accent}", transparent: true, opacity: 0.45 }});
    const cage = new THREE.LineSegments(cageEdges, cageMat);
    heroGroup.add(cage);

    // 三条悬浮公转金属能量轨道环
    const rings = [];
    const ringMat = new THREE.MeshStandardMaterial({{
      color: "#E2E8F0",
      metalness: 0.9,
      roughness: 0.2,
      emissive: "{eff_accent}",
      emissiveIntensity: 0.55,
    }});
    for (let i = 0; i < 3; i++) {{
      const rMesh = new THREE.Mesh(new THREE.TorusGeometry(3.1 + i * 0.52, 0.032, 12, 96), ringMat);
      rMesh.rotation.set(0.6 + i * 0.7, i * 1.1, 0.3);
      heroGroup.add(rMesh);
      rings.push(rMesh);
    }}
    scene.add(heroGroup);

    // 反射地台与环形光纹
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 8.5, 0.3, 64),
      new THREE.MeshStandardMaterial({{ color: "#090B16", metalness: 0.85, roughness: 0.26 }})
    );
    floor.position.y = -3.6;
    floor.receiveShadow = true;
    scene.add(floor);

    // 漂浮晶体微粒星云
    const shardCount = 180;
    const positions = new Float32Array(shardCount * 3);
    for (let i = 0; i < shardCount; i++) {{
      const rad = 4.5 + helpers.rand(i * 11 + 3) * 9.0;
      const theta = helpers.rand(i * 17 + 7) * Math.PI * 2;
      const y = (helpers.rand(i * 23 + 11) - 0.5) * 9.0;
      positions[i * 3] = Math.cos(theta) * rad;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * rad;
    }}
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({{ color: "{eff_accent}", size: 0.085, transparent: true, opacity: 0.8 }});
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    return {{ scene, camera, renderer, heroGroup, coreMesh, coreMat, cage, cageMat, rings, ringMat, accentLight, rimLight, particles, pMat }};
  }},
  frame(st, t, duration, props, h, overlayCtx) {{
    const spd = Number(props.cameraSpeed || 1);
    const p = h.clamp(t / Math.max(0.2, duration), 0, 1);
    const col = String(props.accent || "{eff_accent}");
    st.coreMat.emissive.set(col);
    st.cageMat.color.set(col);
    st.ringMat.emissive.set(col);
    st.accentLight.color.set(col);
    st.pMat.color.set(col);

    // 雕塑与轨道环确定性运动
    st.coreMesh.rotation.set(t * 0.48 * spd, t * 0.72 * spd, Math.sin(t * 0.6) * 0.25);
    st.cage.rotation.set(-t * 0.22 * spd, t * 0.35 * spd, 0);
    st.heroGroup.position.y = Math.sin(t * 1.4 * spd) * 0.22;
    for (let i = 0; i < st.rings.length; i++) {{
      st.rings[i].rotation.z = t * (0.45 + i * 0.24) * spd * (i % 2 === 0 ? 1 : -1);
      st.rings[i].rotation.x = 0.6 + i * 0.55 + Math.sin(t * 0.8 + i) * 0.25;
    }}
    st.particles.rotation.y = t * 0.14 * spd;

    // 棚拍主灯呼吸与掠光
    st.accentLight.position.x = Math.cos(t * 0.9 * spd) * 5.2;
    st.accentLight.position.z = Math.sin(t * 0.9 * spd) * 5.2;

    // 电影级摄影机轨
    const mode = {cam_mode};
    if (mode === 0) {{
      const dist = h.lerp(11.2, 7.2, h.easeOutCubic(p));
      const ang = t * 0.34 * spd;
      st.camera.position.set(Math.sin(ang) * dist, h.lerp(2.2, 0.4, p), Math.cos(ang) * dist);
    }} else if (mode === 1) {{
      const ang = -0.6 + p * 1.35 * spd;
      st.camera.position.set(Math.sin(ang) * 8.4, h.lerp(-1.2, 3.4, h.easeInOutQuad(p)), Math.cos(ang) * 8.4);
    }} else {{
      const ang = p * Math.PI * 0.95 * spd;
      st.camera.position.set(Math.sin(ang) * 9.2, 1.6 + Math.sin(p * Math.PI) * 1.2, Math.cos(ang) * 9.2);
    }}
    st.camera.lookAt(0, -0.25, 0);

    h.drawCinemaCaption(overlayCtx, {{
      kicker: props.kicker,
      headline: props.headline,
      subtitle: props.subtitle,
      accent: col,
      t,
      duration,
      align: "center",
      letterbox: Boolean(props.letterbox),
    }});
  }}
}};"""
    elif eff_style == "3d-isometric-world":
        code = f"""window.film = {{
  mode: "three",
  slots: {slots_json},
  init(THREE, renderer, w, h, helpers) {{
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#071324");
    scene.fog = new THREE.FogExp2("#071324", 0.028);

    const camera = new THREE.PerspectiveCamera(32, w / h, 0.1, 150);
    camera.position.set(13, 12, 13);

    scene.add(new THREE.AmbientLight("#64748B", 0.85));
    const sun = new THREE.DirectionalLight("#FFFFFF", 2.4);
    sun.position.set(10, 18, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    const accentLight = new THREE.PointLight("{eff_accent}", 35, 32);
    accentLight.position.set(0, 6, 0);
    scene.add(accentLight);

    // 底层悬浮基座平台
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(11.5, 0.5, 11.5),
      new THREE.MeshStandardMaterial({{ color: "#0B1E36", metalness: 0.4, roughness: 0.55 }})
    );
    base.position.y = -0.35;
    base.receiveShadow = true;
    scene.add(base);

    const grid = new THREE.GridHelper(28, 28, "{eff_accent}", "#133155");
    grid.position.y = -0.62;
    scene.add(grid);

    // 5x5 立体微缩建筑模块矩阵
    const blocks = [];
    const blockGeo = new THREE.BoxGeometry(1.45, 1, 1.45);
    const coreMat = new THREE.MeshStandardMaterial({{
      color: "#1E3A5F",
      metalness: 0.65,
      roughness: 0.25,
      emissive: "{eff_accent}",
      emissiveIntensity: 0.48,
    }});
    const stdMat = new THREE.MeshStandardMaterial({{
      color: "#102A43",
      metalness: 0.55,
      roughness: 0.38,
    }});

    for (let ix = -2; ix <= 2; ix++) {{
      for (let iz = -2; iz <= 2; iz++) {{
        const dist = Math.hypot(ix, iz);
        const isHero = (ix === 0 && iz === 0) || (Math.abs(ix) === 2 && Math.abs(iz) === 2);
        const targetH = isHero ? 3.8 + helpers.rand(ix * 7 + iz * 13) * 1.4 : 0.8 + helpers.rand(ix * 19 + iz * 29 + 5) * 2.2;
        const mesh = new THREE.Mesh(blockGeo, isHero ? coreMat : stdMat);
        mesh.position.set(ix * 2.0, targetH / 2, iz * 2.0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);

        // 顶部发光帽檐线框
        const edge = new THREE.LineSegments(
          new THREE.EdgesGeometry(blockGeo),
          new THREE.LineBasicMaterial({{ color: isHero ? "{eff_accent}" : "#38BDF8", transparent: true, opacity: isHero ? 0.9 : 0.28 }})
        );
        mesh.add(edge);
        blocks.push({{ mesh, targetH, delay: dist * 0.14, phase: ix * 0.6 + iz * 0.8, isHero, edgeMat: edge.material }});
      }}
    }}

    // 3D 数据脉冲光球沿拱形能量弧线在核心节点间穿梭
    const pulses = [];
    const pulseMat = new THREE.MeshBasicMaterial({{ color: "{eff_accent}" }});
    const pulseGeo = new THREE.SphereGeometry(0.18, 14, 14);
    const routes = [
      [[-4, 4.2, -4], [0, 4.8, 0]],
      [[4, 4.2, -4], [0, 4.8, 0]],
      [[0, 4.8, 0], [4, 4.2, 4]],
      [[0, 4.8, 0], [-4, 4.2, 4]],
    ];
    for (let r = 0; r < routes.length; r++) {{
      const [a, b] = routes[r];
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(a[0], a[1], a[2]),
        new THREE.Vector3((a[0] + b[0]) / 2, 7.4, (a[2] + b[2]) / 2),
        new THREE.Vector3(b[0], b[1], b[2])
      );
      const pts = curve.getPoints(32);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({{ color: "{eff_accent}", transparent: true, opacity: 0.42 }})
      );
      scene.add(line);
      const orb = new THREE.Mesh(pulseGeo, pulseMat);
      scene.add(orb);
      pulses.push({{ curve, orb, lineMat: line.material, offset: r * 0.25 }});
    }}

    return {{ scene, camera, renderer, blocks, coreMat, accentLight, pulses, pulseMat }};
  }},
  frame(st, t, duration, props, h, overlayCtx) {{
    const spd = Number(props.cameraSpeed || 1);
    const p = h.clamp(t / Math.max(0.2, duration), 0, 1);
    const col = String(props.accent || "{eff_accent}");
    st.coreMat.emissive.set(col);
    st.accentLight.color.set(col);
    st.pulseMat.color.set(col);

    // 立体建筑矩阵逐层弹性拔起 + 微波浪呼吸
    for (let i = 0; i < st.blocks.length; i++) {{
      const b = st.blocks[i];
      const rise = h.easeOutBack(h.clamp((t * 1.45 - b.delay), 0, 1));
      const wave = 1 + 0.08 * Math.sin(t * 2.4 * spd + b.phase);
      const curH = Math.max(0.08, b.targetH * rise * wave);
      b.mesh.scale.y = curH;
      b.mesh.position.y = curH / 2;
      if (b.isHero) b.edgeMat.color.set(col);
    }}

    // 3D 数据脉冲球沿贝塞尔弧线穿梭
    for (let i = 0; i < st.pulses.length; i++) {{
      const pl = st.pulses[i];
      pl.lineMat.color.set(col);
      const u = (t * 0.55 * spd + pl.offset) % 1;
      pl.curve.getPointAt(u, pl.orb.position);
    }}

    // 等距高空长焦运镜
    const mode = {cam_mode};
    const ang = (mode === 0 ? 0.65 : mode === 1 ? 1.15 : 0.45) + p * 0.48 * spd;
    const rad = h.lerp(18.5, 14.5, h.easeOutCubic(p));
    st.camera.position.set(Math.cos(ang) * rad, h.lerp(12.5, 9.5, p), Math.sin(ang) * rad);
    st.camera.lookAt(0, 1.4, 0);

    h.drawCinemaCaption(overlayCtx, {{
      kicker: props.kicker,
      headline: props.headline,
      subtitle: props.subtitle,
      accent: col,
      t,
      duration,
      align: "left",
      letterbox: Boolean(props.letterbox),
    }});
  }}
}};"""
    elif eff_style == "3d-popup-stage":
        code = f"""window.film = {{
  mode: "three",
  slots: {slots_json},
  init(THREE, renderer, w, h, helpers) {{
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#F4EDE1");
    scene.fog = new THREE.Fog("#F4EDE1", 16, 42);

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 100);
    camera.position.set(0, 5.2, 11.5);

    // 温暖自然棚拍日光 + 柔和软阴影
    scene.add(new THREE.HemisphereLight("#FFFDF9", "#D6C8B4", 1.15));
    const sun = new THREE.DirectionalLight("#FFF7ED", 2.1);
    sun.position.set(6.5, 11.5, 7.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 35;
    sun.shadow.camera.left = -10;
    sun.shadow.camera.right = 10;
    sun.shadow.camera.top = 10;
    sun.shadow.camera.bottom = -10;
    scene.add(sun);

    // 暖纸桌面（承接真实长阴影）
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({{ color: "#F4EDE1", roughness: 0.92, metalness: 0.0 }})
    );
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    scene.add(table);

    // 周边平躺的普通灰白打印纸（衬托中央“脱颖而出”立起来的立体书）
    const flatPaperMat = new THREE.MeshStandardMaterial({{ color: "#E7E2D8", roughness: 0.9 }});
    for (let i = 0; i < 8; i++) {{
      const pMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.03, 3.2), flatPaperMat);
      const ang = (i / 8) * Math.PI * 2 + 0.3;
      const dist = 5.4 + helpers.rand(i * 13) * 2.2;
      pMesh.position.set(Math.cos(ang) * dist, 0.02, Math.sin(ang) * dist);
      pMesh.rotation.y = (helpers.rand(i * 29) - 0.5) * 0.7;
      pMesh.receiveShadow = true;
      scene.add(pMesh);
    }}

    // 摊开的 3D 立体书底板
    const bookBase = new THREE.Mesh(
      new THREE.BoxGeometry(8.6, 0.16, 5.4),
      new THREE.MeshStandardMaterial({{ color: "#FFFDF9", roughness: 0.85 }})
    );
    bookBase.position.y = 0.08;
    bookBase.castShadow = true;
    bookBase.receiveShadow = true;
    scene.add(bookBase);

    // 5 层绕底边铰链立起来的 3D 纸艺折页舞台
    const accentMat = new THREE.MeshStandardMaterial({{ color: "{eff_accent}", roughness: 0.72 }});
    const creamMat = new THREE.MeshStandardMaterial({{ color: "#FFFBF2", roughness: 0.84 }});
    const inkMat = new THREE.MeshStandardMaterial({{ color: "#27272A", roughness: 0.8 }});

    const layers = [];
    const specs = [
      {{ z: -1.75, w: 6.4, h: 3.1, mat: inkMat, x: 0, delay: 0.08 }},
      {{ z: -0.95, w: 4.8, h: 2.6, mat: accentMat, x: -0.6, delay: 0.24 }},
      {{ z: -0.15, w: 3.6, h: 2.2, mat: creamMat, x: 0.9, delay: 0.4 }},
      {{ z: 0.65,  w: 2.9, h: 1.7, mat: accentMat, x: -1.1, delay: 0.56 }},
      {{ z: 1.35,  w: 2.4, h: 1.25, mat: creamMat, x: 0.45, delay: 0.72 }},
    ];
    for (let i = 0; i < specs.length; i++) {{
      const sp = specs[i];
      const hinge = new THREE.Group();
      hinge.position.set(sp.x, 0.16, sp.z);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(sp.w, sp.h, 0.09), sp.mat);
      slab.position.y = sp.h / 2;
      slab.castShadow = true;
      slab.receiveShadow = true;
      hinge.add(slab);

      // 折页顶部剪纸装饰凸起
      const tab = new THREE.Mesh(new THREE.BoxGeometry(sp.w * 0.34, 0.36, 0.12), i % 2 === 0 ? accentMat : inkMat);
      tab.position.set(sp.w * 0.18, sp.h + 0.14, 0);
      tab.castShadow = true;
      hinge.add(tab);

      scene.add(hinge);
      layers.push({{ hinge, delay: sp.delay }});
    }}

    return {{ scene, camera, renderer, layers, accentMat }};
  }},
  frame(st, t, duration, props, h, overlayCtx) {{
    const spd = Number(props.cameraSpeed || 1);
    // 12fps 一拍二手工定格时间量化
    const qt = Math.floor(t * 12) / 12;
    const p = h.clamp(qt / Math.max(0.2, duration), 0, 1);
    const col = String(props.accent || "{eff_accent}");
    st.accentMat.color.set(col);

    // 5 层立体书折页依次绕底边从平躺(90°)弹起立直(0°)
    for (let i = 0; i < st.layers.length; i++) {{
      const ly = st.layers[i];
      const fold = h.easeOutBack(h.clamp((qt * 1.4 * spd - ly.delay), 0, 1));
      ly.hinge.rotation.x = h.lerp(-Math.PI * 0.49, 0, fold);
    }}

    // 定格手拍微抖动推镜
    const jitterX = (h.rand(Math.floor(t * 12) * 19 + 1) - 0.5) * 0.07;
    const jitterY = (h.rand(Math.floor(t * 12) * 37 + 3) - 0.5) * 0.06;
    const ang = h.lerp(-0.42, 0.36, p) * spd;
    const dist = h.lerp(11.6, 8.8, h.easeOutCubic(p));
    st.camera.position.set(Math.sin(ang) * dist + jitterX, h.lerp(5.4, 3.6, p) + jitterY, Math.cos(ang) * dist);
    st.camera.lookAt(0, 1.35, -0.2);

    h.drawCinemaCaption(overlayCtx, {{
      kicker: props.kicker,
      headline: props.headline,
      subtitle: props.subtitle,
      accent: col,
      t,
      duration,
      light: true,
      align: "left",
      letterbox: false,
    }});
  }}
}};"""
    else:
        # 默认：3d-cyber-city 3D 赛博数据都市（低空穿行 / 摇臂拉升 / 环绕）
        code = f"""window.film = {{
  mode: "three",
  slots: {slots_json},
  init(THREE, renderer, w, h, helpers) {{
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#030712");
    scene.fog = new THREE.FogExp2("#030712", 0.026);

    const camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 180);
    camera.position.set(0, 5.5, 22);

    scene.add(new THREE.AmbientLight("#1E293B", 1.1));
    const dirLight = new THREE.DirectionalLight("#E2E8F0", 1.9);
    dirLight.position.set(12, 22, 14);
    scene.add(dirLight);

    const neonA = new THREE.PointLight("{eff_accent}", 48, 45);
    neonA.position.set(0, 8, 2);
    scene.add(neonA);

    const neonB = new THREE.PointLight("#F43F5E", 34, 42);
    neonB.position.set(-10, 6, -12);
    scene.add(neonB);

    // 反射暗夜都市地面与无限发光透视网格
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({{ color: "#050B1A", metalness: 0.85, roughness: 0.25 }})
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = new THREE.GridHelper(120, 48, "{eff_accent}", "#0F294A");
    grid.position.y = 0.02;
    scene.add(grid);

    // 64 座真 3D 赛博摩天数据塔（左右分列形成中央穿行峡谷）
    const towers = [];
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerEdgeGeo = new THREE.EdgesGeometry(towerGeo);
    const bodyMat = new THREE.MeshStandardMaterial({{
      color: "#0B132B",
      metalness: 0.78,
      roughness: 0.28,
    }});
    const glowMat = new THREE.MeshBasicMaterial({{ color: "{eff_accent}" }});
    const edgeMat = new THREE.LineBasicMaterial({{ color: "{eff_accent}", transparent: true, opacity: 0.62 }});

    for (let i = 0; i < 64; i++) {{
      const side = i % 2 === 0 ? -1 : 1;
      const lane = Math.floor(i / 2);
      const z = 18 - lane * 2.6 + (helpers.rand(i * 13) - 0.5) * 1.4;
      const x = side * (3.8 + (i % 4) * 2.3 + helpers.rand(i * 7 + 3) * 1.8);
      const bw = 1.1 + helpers.rand(i * 19) * 1.6;
      const bd = 1.1 + helpers.rand(i * 23) * 1.6;
      const bh = 2.4 + helpers.rand(i * 31 + 5) * 11.5;

      const mesh = new THREE.Mesh(towerGeo, bodyMat);
      mesh.scale.set(bw, bh, bd);
      mesh.position.set(x, bh / 2, z);
      scene.add(mesh);

      const wire = new THREE.LineSegments(towerEdgeGeo, edgeMat);
      mesh.add(wire);

      // 塔顶霓虹灯冠
      const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.92, 0.14, bd * 0.92), glowMat);
      crown.position.set(x, bh + 0.08, z);
      scene.add(crown);
      towers.push({{ mesh, crown, baseH: bh, phase: i * 0.45 }});
    }}

    // 260 颗穿梭星际数据流粒子
    const pCount = 260;
    const pArr = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {{
      pArr[i * 3] = (helpers.rand(i * 11 + 1) - 0.5) * 26;
      pArr[i * 3 + 1] = 0.8 + helpers.rand(i * 17 + 2) * 14;
      pArr[i * 3 + 2] = 24 - helpers.rand(i * 29 + 3) * 84;
    }}
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pArr, 3));
    const pMat = new THREE.PointsMaterial({{ color: "{eff_accent}", size: 0.14, transparent: true, opacity: 0.88 }});
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    return {{ scene, camera, renderer, towers, glowMat, edgeMat, neonA, particles, pMat }};
  }},
  frame(st, t, duration, props, h, overlayCtx) {{
    const spd = Number(props.cameraSpeed || 1);
    const p = h.clamp(t / Math.max(0.2, duration), 0, 1);
    const col = String(props.accent || "{eff_accent}");
    st.glowMat.color.set(col);
    st.edgeMat.color.set(col);
    st.neonA.color.set(col);
    st.pMat.color.set(col);

    // 建筑高度轻微脉动（像城市数据呼吸）
    for (let i = 0; i < st.towers.length; i++) {{
      const tw = st.towers[i];
      const pulse = 1 + 0.07 * Math.sin(t * 2.2 * spd + tw.phase);
      const curH = tw.baseH * pulse;
      tw.mesh.scale.y = curH;
      tw.mesh.position.y = curH / 2;
      tw.crown.position.y = curH + 0.08;
    }}

    st.particles.position.z = (t * 10 * spd) % 30;
    st.neonA.position.z = h.lerp(16, -24, p);

    // 3 种截然不同的电影级 3D 运镜
    const mode = {cam_mode};
    if (mode === 0) {{
      // 低空高速穿行峡谷 + 轻微飞行倾角
      const z = h.lerp(22, -16, p);
      st.camera.position.set(Math.sin(t * 0.9 * spd) * 1.1, 4.2 + Math.sin(t * 0.7) * 0.45, z);
      st.camera.lookAt(Math.sin(t * 0.5) * 1.4, 3.6, z - 18);
      st.camera.rotation.z = Math.sin(t * 0.9 * spd) * -0.05;
    }} else if (mode === 1) {{
      // 从地面仰拍一路摇臂拉升至天际线
      const y = h.lerp(1.6, 15.5, h.easeOutCubic(p));
      const z = h.lerp(16, 4, p);
      st.camera.position.set(Math.sin(p * 1.2) * 3.5, y, z);
      st.camera.lookAt(0, h.lerp(7.0, 2.5, p), -14);
    }} else {{
      // 宏大高空 120° 环绕俯瞰都市
      const ang = -0.7 + p * 1.45 * spd;
      const rad = 21;
      st.camera.position.set(Math.sin(ang) * rad, 11.5, Math.cos(ang) * rad - 4);
      st.camera.lookAt(0, 3.2, -8);
    }}

    h.drawCinemaCaption(overlayCtx, {{
      kicker: props.kicker,
      headline: props.headline,
      subtitle: props.subtitle,
      accent: col,
      t,
      duration,
      align: "left",
      letterbox: Boolean(props.letterbox),
    }});
  }}
}};"""

    return slots, code.strip()


async def _plan_manifest_with_llm(
    *,
    script_text: str,
    style: dict[str, Any],
    aspect_ratio: str,
    target_duration: int | None,
    max_shots: int,
    runtime_llm: RuntimeLlmConfig | None,
    planner_prompt: str,
) -> tuple[str, list[dict[str, Any]], bool]:
    """Thread 0：总导演规划 3D 电影分镜表 FilmManifest。"""
    if runtime_llm is not None:
        user_prompt = (
            f"3D 风格圣经（Motion.md）：\n{style['motionMd']}\n\n"
            f"目标画幅：{aspect_ratio}\n"
            f"目标总时长：{f'{target_duration} 秒' if target_duration else '按文案自然节奏（约 12~20 秒）'}\n"
            f"最大镜头数：{max_shots}（建议 3~{min(max_shots, 5)} 镜）\n\n"
            f"用户原始脚本：\n{script_text}\n"
        )
        data = await chat_json(
            system_prompt=planner_prompt or DEFAULT_DIRECTOR_PLANNER_PROMPT,
            user_prompt=user_prompt,
            temperature=0.5,
            max_tokens=1600,
            timeout=max(25.0, float(runtime_llm.timeout_seconds or 25.0)),
            base_url=runtime_llm.base_url,
            api_key=runtime_llm.api_key,
            model=runtime_llm.model_id,
        )
        if isinstance(data, dict) and isinstance(data.get("shots"), list) and data["shots"]:
            global_title = str(data.get("globalTitle") or style["name"]).strip()[:24]
            planned: list[dict[str, Any]] = []
            for idx, item in enumerate(data["shots"][:max_shots]):
                if not isinstance(item, dict):
                    continue
                narration = str(item.get("narrationText") or item.get("subtitle") or "").strip()
                headline = str(item.get("headline") or "").strip()
                if not headline and narration:
                    headline, _ = _extract_headline_and_sub(narration)
                if not headline:
                    headline = f"第 {idx + 1} 镜"
                tr = str(item.get("transitionIn") or "fade")
                if tr not in ("cut", "fade", "wipe", "zoom"):
                    tr = "fade"
                planned.append(
                    {
                        "id": f"shot-{idx + 1}",
                        "index": idx,
                        "title": str(item.get("title") or f"3D 镜头 {idx + 1}").strip()[:32],
                        "durationSec": float(item.get("durationSec") or 3.6),
                        "transitionIn": tr,
                        "visualBrief": str(
                            item.get("visualBrief")
                            or f"使用 Three.js 真 3D 空间与电影运镜表现：{headline}"
                        ).strip()[:300],
                        "narrationText": narration or headline,
                        "_headline": headline[:36],
                        "_subtitle": str(item.get("subtitle") or narration).strip()[:100],
                    }
                )
            if planned:
                return global_title, planned, True

    segments = _split_script_segments(script_text, max_shots)
    first_h, _ = _extract_headline_and_sub(segments[0])
    global_title = first_h[:16] or style["name"]
    transitions = ["fade", "zoom", "wipe", "cut"]
    cam_briefs = [
        "低空穿行推镜（Fly-Through / Dolly-In）展现宏大 3D 主体纵深",
        "摇臂仰拍拉升（Crane-Up）揭示 3D 光影结构全貌",
        "120° 英雄环绕（Orbit Hero Shot）聚焦 3D 材质边缘高光",
    ]
    planned = []
    for idx, seg in enumerate(segments):
        headline, subtitle = _extract_headline_and_sub(seg)
        planned.append(
            {
                "id": f"shot-{idx + 1}",
                "index": idx,
                "title": f"镜 {idx + 1} · {headline[:10]}",
                "durationSec": round(max(3.0, min(5.0, 2.4 + len(seg) * 0.08)), 2),
                "transitionIn": transitions[idx % len(transitions)],
                "visualBrief": f"「{style['name']}」真 3D 空间：{cam_briefs[idx % len(cam_briefs)]}，底部电影字幕呈现「{headline}」。",
                "narrationText": seg,
                "_headline": headline,
                "_subtitle": subtitle or seg,
            }
        )
    return global_title, planned, False


async def _generate_single_shot_code(
    *,
    shot_meta: dict[str, Any],
    total_shots: int,
    style: dict[str, Any],
    accent: str,
    aspect_ratio: str,
    runtime_llm: RuntimeLlmConfig | None,
    coder_prompt: str,
    previous_code: str | None = None,
    instruction: str | None = None,
    preserve_slot_keys: list[str] | None = None,
) -> tuple[dict[str, dict[str, Any]], str, bool]:
    """单个 3D 镜头 Worker：调用 LLM 编写 Three.js window.film 代码并带静态校验自愈重试。"""
    headline = str(shot_meta.get("_headline") or shot_meta.get("title") or "3D 镜头")
    subtitle = str(shot_meta.get("_subtitle") or shot_meta.get("narrationText") or "")

    if runtime_llm is not None:
        last_error: str | None = None
        for attempt in range(3):
            extra_parts: list[str] = []
            if previous_code and instruction:
                extra_parts.append(
                    f"【局部重绘要求】用户希望修改此 3D 镜头：{instruction}\n"
                    f"【原镜头代码参考】\n```js\n{previous_code[:5500]}\n```"
                )
            if preserve_slot_keys:
                extra_parts.append(
                    f"【保留槽位契约】请沿用以下 slots 键名以保留用户手工微调的 overrides：{', '.join(preserve_slot_keys)}"
                )
            if last_error:
                extra_parts.append(f"【上一次代码未通过校验，请立即修正】：{last_error}")

            user_prompt = (
                f"3D 风格规范（Motion.md）：\n{style['motionMd']}\n\n"
                f"3D 主光源强调色：{accent}，空间底色：{style['defaultBg']}，画幅：{aspect_ratio}\n"
                f"当前分镜：第 {shot_meta['index'] + 1} / {total_shots} 镜\n"
                f"镜头标题：{shot_meta['title']}\n"
                f"镜头时长：{shot_meta['durationSec']}s\n"
                f"3D 视觉与运镜意图：{shot_meta['visualBrief']}\n"
                f"底部电影主句：{headline}\n"
                f"底部说明字幕：{subtitle}\n"
                + ("\n\n" + "\n\n".join(extra_parts) if extra_parts else "")
            )
            res = await chat_json(
                system_prompt=coder_prompt or DEFAULT_DIRECTOR_SHOT_CODER_PROMPT,
                user_prompt=user_prompt,
                temperature=0.55 if attempt == 0 else 0.3,
                max_tokens=3000,
                timeout=max(35.0, float(runtime_llm.timeout_seconds or 35.0)),
                base_url=runtime_llm.base_url,
                api_key=runtime_llm.api_key,
                model=runtime_llm.model_id,
            )
            if isinstance(res, dict) and isinstance(res.get("code"), str):
                candidate_code = strip_code_fences(res["code"])
                ok, reason = validate_shot_code(candidate_code)
                if ok:
                    slots = _normalize_slots(
                        res.get("slots"), headline, subtitle, accent
                    )
                    return slots, candidate_code, True
                last_error = reason
            else:
                last_error = "返回 JSON 缺少有效的 string 类型 code 字段"

    slots, det_code = build_deterministic_shot_code(
        style_id=style["id"],
        shot_index=int(shot_meta.get("index", 0)),
        total_shots=total_shots,
        headline=headline,
        subtitle=subtitle,
        accent=accent,
        instruction=instruction,
    )
    return slots, det_code, False


ProgressCallback = Callable[[dict[str, Any], str, int], Awaitable[None]]


async def run_director_job(
    *,
    style_id: str,
    script_text: str,
    accent_color: str | None,
    aspect_ratio: str,
    resolution: str,
    width: int,
    height: int,
    target_duration: int | None,
    speed_tier: str,
    membership_tier: str,
    runtime_llm: RuntimeLlmConfig | None,
    planner_prompt: str,
    coder_prompt: str,
    on_progress: ProgressCallback,
) -> dict[str, Any]:
    """V2.0 真 3D 多线程 AI 导演主流程。"""
    style = resolve_motion_style(style_id) or MOTION_STYLES["3d-cyber-city"]
    accent = accent_color or style["defaultAccent"]
    max_shots = director_max_shots(membership_tier)
    shot_concurrency = director_shot_concurrency(membership_tier)

    global_title, planned_raw, planned_by_llm = await _plan_manifest_with_llm(
        script_text=script_text,
        style=style,
        aspect_ratio=aspect_ratio,
        target_duration=target_duration,
        max_shots=max_shots,
        runtime_llm=runtime_llm,
        planner_prompt=planner_prompt,
    )
    total_duration = _allocate_shot_timings(planned_raw, target_duration)

    shots: list[dict[str, Any]] = []
    for item in planned_raw:
        shots.append(
            {
                "id": item["id"],
                "index": item["index"],
                "title": item["title"],
                "startSec": item["startSec"],
                "durationSec": item["durationSec"],
                "transitionIn": item["transitionIn"],
                "visualBrief": item["visualBrief"],
                "narrationText": item["narrationText"],
                "status": "pending",
                "errorMessage": None,
                "revision": 1,
                "code": "",
                "slots": {},
                "overrides": {},
            }
        )

    spec: dict[str, Any] = {
        "version": 2,
        "engineMode": "director",
        "globalTitle": global_title,
        "aspectRatio": aspect_ratio,
        "resolution": resolution,
        "width": width,
        "height": height,
        "fps": 30,
        "totalDurationSec": total_duration,
        "watermark": speed_tier == "fast",
        "motionStyleId": style["id"],
        "motionStyleName": style["name"],
        "brandKitSnapshot": {
            "name": f"{style['name']} · 3D 灯光方案",
            "bg": style["defaultBg"],
            "surface": "#0F172A",
            "primary": accent,
            "accent": accent,
            "text": "#18181B" if style["id"] == "3d-popup-stage" else "#F8FAFC",
            "logoUrl": None,
        },
        "generatedBy": "llm" if (planned_by_llm and runtime_llm is not None) else "rule",
        "llmModel": runtime_llm.name if runtime_llm is not None else None,
        "shots": shots,
    }

    total_n = len(shots)
    await on_progress(
        spec,
        f"3D 导演分镜规划完成（共 {total_n} 镜）· 正在 {shot_concurrency} 线程并发构建 Three.js 场景",
        22,
    )

    sem = asyncio.Semaphore(shot_concurrency)
    lock = asyncio.Lock()
    done_count = 0
    any_llm_code = planned_by_llm

    async def _run_shot_worker(idx: int) -> None:
        nonlocal done_count, any_llm_code
        meta = planned_raw[idx]
        async with sem:
            async with lock:
                spec["shots"][idx]["status"] = "generating"
                pct = min(92, 24 + int((done_count / max(1, total_n)) * 68))
                await on_progress(
                    spec,
                    f"多线程 3D 建模中 · 正在编码第 {idx + 1}/{total_n} 镜「{meta['title']}」",
                    pct,
                )

            if runtime_llm is None:
                await asyncio.sleep(0.16 + (idx % 3) * 0.08)

            try:
                slots, code, used_llm = await _generate_single_shot_code(
                    shot_meta=meta,
                    total_shots=total_n,
                    style=style,
                    accent=accent,
                    aspect_ratio=aspect_ratio,
                    runtime_llm=runtime_llm,
                    coder_prompt=coder_prompt,
                )
                async with lock:
                    if used_llm:
                        any_llm_code = True
                    spec["shots"][idx]["slots"] = slots
                    spec["shots"][idx]["code"] = code
                    spec["shots"][idx]["status"] = "ready"
                    spec["shots"][idx]["errorMessage"] = None
                    done_count += 1
                    pct = min(95, 24 + int((done_count / max(1, total_n)) * 70))
                    await on_progress(
                        spec,
                        f"已完成 {done_count}/{total_n} 镜 3D 场景 · 可提前点击进入沙箱预览",
                        pct,
                    )
            except Exception as exc:
                async with lock:
                    spec["shots"][idx]["status"] = "failed"
                    spec["shots"][idx]["errorMessage"] = str(exc)[:200]
                    done_count += 1
                    pct = min(95, 24 + int((done_count / max(1, total_n)) * 70))
                    await on_progress(
                        spec,
                        f"第 {idx + 1} 镜构建异常（其余 3D 镜头继续并发）",
                        pct,
                    )

    await asyncio.gather(*(_run_shot_worker(i) for i in range(total_n)))

    ready_count = sum(1 for s in spec["shots"] if s["status"] == "ready")
    if ready_count == 0:
        raise RuntimeError("所有 3D 分镜生成均失败，请稍后重试")

    spec["generatedBy"] = "llm" if any_llm_code else "rule"
    return spec


async def regenerate_director_shot(
    *,
    spec: dict[str, Any],
    shot_id: str,
    instruction: str,
    keep_slots: bool,
    runtime_llm: RuntimeLlmConfig | None,
    coder_prompt: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """局部对话重绘单个 3D 镜头：保留其他镜头与用户既有 overrides 隔离层。"""
    shots = spec.get("shots")
    if not isinstance(shots, list):
        raise ValueError("该作品不是有效的导演模式工程")

    target_idx = next(
        (i for i, s in enumerate(shots) if isinstance(s, dict) and s.get("id") == shot_id),
        -1,
    )
    if target_idx == -1:
        raise ValueError(f"未找到目标镜头：{shot_id}")

    shot = shots[target_idx]
    style_id = str(spec.get("motionStyleId") or "3d-cyber-city")
    style = resolve_motion_style(style_id) or MOTION_STYLES["3d-cyber-city"]
    brand = spec.get("brandKitSnapshot") if isinstance(spec.get("brandKitSnapshot"), dict) else {}
    accent = str(brand.get("accent") or style["defaultAccent"])
    aspect_ratio = str(spec.get("aspectRatio") or "16:9")

    existing_slots = shot.get("slots") if isinstance(shot.get("slots"), dict) else {}
    existing_overrides = shot.get("overrides") if isinstance(shot.get("overrides"), dict) else {}
    preserve_keys = list(existing_slots.keys()) if keep_slots else None

    headline_val = str(
        existing_overrides.get("headline")
        or (existing_slots.get("headline") or {}).get("default")
        or shot.get("title")
        or ""
    )
    subtitle_val = str(
        existing_overrides.get("subtitle")
        or (existing_slots.get("subtitle") or {}).get("default")
        or shot.get("narrationText")
        or ""
    )

    shot_meta = {
        "index": int(shot.get("index", target_idx)),
        "title": str(shot.get("title") or f"3D 镜头 {target_idx + 1}"),
        "durationSec": float(shot.get("durationSec") or 3.6),
        "visualBrief": str(shot.get("visualBrief") or ""),
        "narrationText": str(shot.get("narrationText") or ""),
        "_headline": headline_val,
        "_subtitle": subtitle_val,
    }

    new_slots, new_code, _ = await _generate_single_shot_code(
        shot_meta=shot_meta,
        total_shots=len(shots),
        style=style,
        accent=accent,
        aspect_ratio=aspect_ratio,
        runtime_llm=runtime_llm,
        coder_prompt=coder_prompt,
        previous_code=str(shot.get("code") or ""),
        instruction=instruction,
        preserve_slot_keys=preserve_keys,
    )

    shot["slots"] = new_slots
    shot["code"] = new_code
    shot["status"] = "ready"
    shot["errorMessage"] = None
    shot["revision"] = int(shot.get("revision") or 1) + 1
    shot["overrides"] = dict(existing_overrides)
    if instruction.strip():
        shot["visualBrief"] = f"{shot.get('visualBrief', '')} | 3D 重绘指令：{instruction.strip()}"[:320]

    return spec, shot
