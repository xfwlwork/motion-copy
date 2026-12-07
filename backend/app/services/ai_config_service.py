from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from ..config import settings
from ..models import AiPromptConfig, LlmModelConfig
from .cache import app_cache
from .credit_service import tier_label, tier_satisfies

AI_CACHE_NAMESPACE = "ai_config"
AI_CACHE_TTL_SECONDS = 300.0


def invalidate_ai_config_cache() -> None:
    app_cache.invalidate(AI_CACHE_NAMESPACE)

DEFAULT_SCRIPT_WRITER_PROMPT = (
    "你是 MotionCopy 短视频口播编剧。根据用户输入的主题或初稿，创作一段 60~140 字、"
    "包含 3~4 个完整短句（用中文句号、分号或换行分隔）、非常适合动效图文视频呈现的简体中文口播文案。\n"
    "- 若适配 split-comparison，每句采用「传统/旧痛点……，而新方案……」的对比句式；\n"
    "- 若适配 story-timeline，每句以「第一步：……；第二步：……」开头；\n"
    "- 若适配 pixel-dialogue，每句以「角色A：……；角色B：……」双人对话呈现；\n"
    "- 若适配 data-pulse，突出关键效率或比例表达；\n"
    "严格输出 JSON："
    '{"scriptText":"口播全文","recommendedTemplateId":"模板id","recommendedAccent":"#2563EB","reason":"20字以内推荐理由"}'
)

DEFAULT_SCENE_STORYBOARD_PROMPT = (
    "你是 MotionCopy 专业短视频动效分镜导演。请将用户的口播文案或 SRT 字幕提炼为可直接渲染的结构化分镜 JSON。\n"
    "严格遵守：\n"
    "1. 仅输出合法 JSON 对象，不要包含解释文字。\n"
    "2. 忠于用户原意，精炼文字使其适合大字动态画面阅读，不要编造用户未提及的虚假具体数据。\n"
    "3. 返回格式："
    '{"globalTitle":"12字以内总标题","scenes":[{"kicker":"角标","headline":"主标题","subtitle":"副文案",'
    '"durationSec":3.0,"metricValue":"核心数值","metricPercent":80,'
    '"leftLabel":"BEFORE · 传统方式","leftText":"旧痛点","rightLabel":"AFTER · 推荐方案","rightText":"新亮点"}]}'
)

DEFAULT_DIRECTOR_PLANNER_PROMPT = (
    "你是 MotionCopy V2.0 电影级 3D 动效总导演（Three.js / WebGL）。请结合给定的 3D Motion.md 风格规范与用户脚本，"
    "规划 3~6 个极具空间纵深与镜头语言的独立 3D 分镜表（FilmManifest）。\n"
    "反 PPT 铁律：\n"
    "1. 仅输出合法 JSON，禁止输出多余解释。\n"
    "2. 严禁设计“左文右图信息卡片”或“居中 PPT 文本框”；每一镜必须明确具体的 3D 空间主体（建筑群/金属雕塑/等距模块岛/立体书折页/粒子星云）、三点布光氛围、与差异化的电影摄影机运镜（Fly-Through / Orbit / Dolly-In / Crane-Up / Macro-Pan）。\n"
    "3. 85% 画面留给真 3D 实体与光影运镜，headline 与 subtitle 必须简短精炼，仅作底部电影字幕呈现。\n"
    "4. 返回格式："
    '{"globalTitle":"16字以内片名","shots":[{"title":"镜头短名","durationSec":3.6,'
    '"transitionIn":"fade|zoom|wipe|cut","headline":"12字以内电影主句","subtitle":"24字以内精炼字幕",'
    '"narrationText":"对应口播原句","visualBrief":"详细描述该镜的 Three.js 3D 物体集群、材质光照与摄影机运镜轨迹"}]}'
)

DEFAULT_DIRECTOR_SHOT_CODER_PROMPT = (
    "你是顶级 Three.js / WebGL 3D 电影动效工程师。请为当前单个分镜编写遵循 `window.film` 真 3D 确定性协议的自包含 JavaScript 代码。\n"
    "反 PPT 铁律与协议规范：\n"
    "1. 仅输出合法 JSON：{\"slots\":{...},\"code\":\"window.film = { mode: 'three', ... };\"}。\n"
    "2. 必须输出 `window.film = { mode: 'three', slots, init(THREE, renderer, width, height, helpers) { ... return { scene, camera, ... }; }, frame(state, t, duration, props, helpers, overlayCtx) { ... } }`。\n"
    "3. 在 `init` 中一次性创建全部 Three.js 场景、雾效（Fog/FogExp2）、三点电影布光（Ambient/Directional/PointLight）、PBR 材质（MeshStandardMaterial）与丰富的 3D 几何体/线框/粒子集群（禁止在 `frame` 中每帧 `new THREE.*` 造成显存泄漏）。\n"
    "4. 在 `frame` 中用确定性数学函数驱动 3D 物体动画与摄影机电影运镜（camera.position + camera.lookAt），并**仅通过 `helpers.drawCinemaCaption(overlayCtx, { kicker: props.kicker, headline: props.headline, subtitle: props.subtitle, accent: props.accent, t, duration, letterbox: Boolean(props.letterbox) })` 绘制底部极简电影字幕**，严禁在 overlayCtx 上画占屏 PPT 矩形卡片！\n"
    "5. 严禁使用 Math.random()（请用 helpers.rand(seed)）、Date.now()、setInterval、setTimeout、fetch、localStorage、eval、new Function、window.parent/top。\n"
    "6. 可用 helpers：clamp, lerp, rand(seed), easeOutCubic, easeOutExpo, easeOutBack, easeInOutQuad, hexToRgba, drawCinemaCaption。"
)

PROMPT_DEFINITIONS: dict[str, dict[str, str]] = {
    "script_writer": {
        "name": "前端口播生成（AI 帮写）",
        "description": "工作台「AI 帮写」按钮调用的 System Prompt，决定口播风格、长度、句式与模板推荐质量。需保持 JSON 输出格式（含 scriptText / recommendedTemplateId / recommendedAccent / reason）。",
        "default_prompt": DEFAULT_SCRIPT_WRITER_PROMPT,
    },
    "scene_storyboard": {
        "name": "工作台智能拆镜（分镜导演）",
        "description": "工作台点击「生成」时由 AI 拆分多幕动效分镜的 System Prompt（系统会自动追加当前所选模板结构规范与目标时长提示）。需保持 JSON 输出格式（含 globalTitle / scenes）。",
        "default_prompt": DEFAULT_SCENE_STORYBOARD_PROMPT,
    },
    "director_planner": {
        "name": "AI 导演 · 总分镜规划（Thread 0）",
        "description": "V2.0 AI 导演模式总导演线程的 System Prompt，负责将脚本与 Motion.md 风格规范拆解为多镜 FilmManifest JSON。",
        "default_prompt": DEFAULT_DIRECTOR_PLANNER_PROMPT,
    },
    "director_shot_coder": {
        "name": "AI 导演 · 单镜动画编码（Worker）",
        "description": "V2.0 AI 导演模式并发镜头 Worker 的 System Prompt，负责输出遵循 window.film.frame(t) 安全协议的 Canvas 2D 动画源码与 slots。",
        "default_prompt": DEFAULT_DIRECTOR_SHOT_CODER_PROMPT,
    },
}


@dataclass
class RuntimeLlmConfig:
    config_id: int | None
    name: str
    provider_label: str
    base_url: str
    api_key: str
    model_id: str
    timeout_seconds: float
    min_membership_tier: str


class ModelPermissionError(Exception):
    """用户当前会员等级不满足所选模型的最低等级要求"""

    def __init__(self, model_name: str, required_tier: str = "svip") -> None:
        self.model_name = model_name
        self.required_tier = required_tier
        label = tier_label(required_tier)
        super().__init__(
            f"「{model_name}」模型为 {label} 会员专享，升级 {label} 后即可选用更高阶模型。"
        )


class ModelNotAvailableError(Exception):
    """所选模型不存在或已被管理员停用"""


def get_effective_prompt(db: Session, key: str) -> str:
    """获取生效中的提示词（优先进程内 TTL 缓存，其次数据库自定义值，未自定义时返回内置默认值）"""
    def _load() -> str:
        default_meta = PROMPT_DEFINITIONS.get(key)
        default_text = default_meta["default_prompt"] if default_meta else ""
        row = db.query(AiPromptConfig).filter(AiPromptConfig.key == key).first()
        if row and row.system_prompt and row.system_prompt.strip():
            return row.system_prompt.strip()
        return default_text

    return app_cache.get_or_set(
        AI_CACHE_NAMESPACE, f"prompt:{key}", AI_CACHE_TTL_SECONDS, _load
    )


def list_prompt_configs(db: Session) -> list[dict[str, Any]]:
    rows = {r.key: r for r in db.query(AiPromptConfig).all()}
    result: list[dict[str, Any]] = []
    for key, meta in PROMPT_DEFINITIONS.items():
        row = rows.get(key)
        is_custom = bool(row and row.system_prompt and row.system_prompt.strip())
        result.append(
            {
                "key": key,
                "name": row.name if row and row.name else meta["name"],
                "description": meta["description"],
                "system_prompt": row.system_prompt if is_custom and row else meta["default_prompt"],
                "default_prompt": meta["default_prompt"],
                "is_customized": is_custom,
                "updated_by": row.updated_by if is_custom and row else None,
                "updated_at": row.updated_at if is_custom and row else None,
            }
        )
    return result


def list_public_workbench_models(db: Session) -> list[dict[str, Any]]:
    """返回工作台前端可展示的启用模型列表（严格脱敏，不包含 base_url 与 api_key）"""
    def _load() -> list[dict[str, Any]]:
        rows = (
            db.query(LlmModelConfig)
            .filter(LlmModelConfig.is_enabled == True)  # noqa: E712
            .order_by(
                LlmModelConfig.is_default.desc(),
                LlmModelConfig.sort_order.asc(),
                LlmModelConfig.id.asc(),
            )
            .all()
        )
        items: list[dict[str, Any]] = []
        for row in rows:
            effective_key = (row.api_key or "").strip() or (settings.LLM_API_KEY or "").strip()
            if not effective_key:
                continue
            items.append(
                {
                    "id": row.id,
                    "name": row.name,
                    "providerLabel": row.provider_label or "OpenAI 兼容",
                    "minMembershipTier": row.min_membership_tier or "free",
                    "isDefault": bool(row.is_default),
                    "description": row.description or "",
                }
            )
        return items

    return app_cache.get_or_set(
        AI_CACHE_NAMESPACE, "public_models", AI_CACHE_TTL_SECONDS, _load
    )


def _row_to_runtime(row: LlmModelConfig) -> RuntimeLlmConfig | None:
    effective_key = (row.api_key or "").strip() or (settings.LLM_API_KEY or "").strip()
    effective_base = (row.base_url or "").strip() or settings.LLM_API_BASE_URL
    if not effective_key or not effective_base or not (row.model_id or "").strip():
        return None
    return RuntimeLlmConfig(
        config_id=row.id,
        name=row.name,
        provider_label=row.provider_label or "OpenAI 兼容",
        base_url=effective_base,
        api_key=effective_key,
        model_id=row.model_id.strip(),
        timeout_seconds=float(max(5, min(120, int(row.timeout_seconds or 25)))),
        min_membership_tier=row.min_membership_tier or "free",
    )


def _env_fallback_runtime() -> RuntimeLlmConfig | None:
    key = (settings.LLM_API_KEY or "").strip()
    if not key:
        return None
    return RuntimeLlmConfig(
        config_id=None,
        name=settings.LLM_MODEL,
        provider_label="环境变量",
        base_url=settings.LLM_API_BASE_URL,
        api_key=key,
        model_id=settings.LLM_MODEL,
        timeout_seconds=float(max(5.0, float(settings.LLM_TIMEOUT_SECONDS or 25.0))),
        min_membership_tier="free",
    )


def resolve_runtime_llm_config(
    db: Session,
    *,
    model_config_id: int | None = None,
    membership_tier: str = "free",
    enforce_tier: bool = True,
) -> RuntimeLlmConfig | None:
    """解析本次调用实际使用的 LLM 模型配置，支持 Free/Pro/SVIP 三档梯度校验并优雅兜底。"""
    # 1. 用户显式指定模型 ID
    if model_config_id is not None:
        row = (
            db.query(LlmModelConfig)
            .filter(
                LlmModelConfig.id == model_config_id,
                LlmModelConfig.is_enabled == True,  # noqa: E712
            )
            .first()
        )
        if not row:
            raise ModelNotAvailableError("所选 AI 模型不存在或已停用，请重新选择")
        required = row.min_membership_tier or "free"
        if enforce_tier and not tier_satisfies(membership_tier, required):
            raise ModelPermissionError(row.name, required)
        runtime = _row_to_runtime(row)
        if runtime is None:
            raise ModelNotAvailableError(f"模型「{row.name}」尚未配置有效密钥")
        return runtime

    # 2. 未显式指定：从数据库已启用模型中挑选（优先默认模型，且匹配用户等级）
    enabled_rows = (
        db.query(LlmModelConfig)
        .filter(LlmModelConfig.is_enabled == True)  # noqa: E712
        .order_by(
            LlmModelConfig.is_default.desc(),
            LlmModelConfig.sort_order.asc(),
            LlmModelConfig.id.asc(),
        )
        .all()
    )
    for row in enabled_rows:
        required = row.min_membership_tier or "free"
        if enforce_tier and not tier_satisfies(membership_tier, required):
            continue
        runtime = _row_to_runtime(row)
        if runtime is not None:
            return runtime

    # 若数据库中根本没有任何模型记录，才兜底环境变量配置（避免管理员停用全部模型后仍意外放行）
    if db.query(LlmModelConfig.id).first() is None:
        return _env_fallback_runtime()
    return None
