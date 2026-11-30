from __future__ import annotations

import json
from typing import Any

from ..models import Template


def _loads(raw: str | None, fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def serialize_template(t: Template) -> dict[str, Any]:
    """将 SQLAlchemy Template 序列化为与前端 TemplateRecord 完全对齐的 camelCase 结构"""
    return {
        "id": t.id,
        "slug": t.slug,
        "repoFullName": t.repo_full_name,
        "repoUrl": t.repo_url,
        "homepage": t.homepage,
        "author": _loads(t.author_json, {"login": "unknown"}),
        "title": t.title,
        "originalName": t.original_name,
        "summary": t.summary,
        "creativeIntent": t.creative_intent,
        "framework": t.framework,
        "techStack": _loads(t.tech_stack_json, []),
        "categories": _loads(t.categories_json, []),
        "styleTags": _loads(t.style_tags_json, []),
        "aspectRatio": t.aspect_ratio,
        "width": t.width,
        "height": t.height,
        "durationSec": t.duration_sec,
        "fps": t.fps,
        "language": t.language,
        "license": t.license,
        "stars": t.stars,
        "defaultBranch": t.default_branch,
        "entryFiles": _loads(t.entry_files_json, []),
        "variables": _loads(t.variables_json, []),
        "compositions": _loads(t.compositions_json, []),
        "tracks": _loads(
            t.tracks_json,
            {"hasCaptions": False, "hasAudio": False, "audioFiles": [], "customFonts": []},
        ),
        "media": _loads(t.media_json, {"status": "pending_render", "kind": "none"}),
        "remixPrompt": t.remix_prompt,
        "commands": _loads(t.commands_json, {}),
        "summarizedBy": t.summarized_by,
        "repoUpdatedAt": t.repo_updated_at,
        "ingestedAt": t.ingested_at,
        # V1.0 新增：后台审核与精选字段
        "reviewStatus": t.review_status,
        "reviewNote": t.review_note,
        "isFeatured": t.is_featured,
        "reviewedBy": t.reviewed_by,
        "reviewedAt": t.reviewed_at.isoformat() if t.reviewed_at else None,
    }


def apply_dict_to_template(
    model: Template, data: dict[str, Any], review_status: str | None = None
) -> Template:
    """从 camelCase 字典写入或更新 Template ORM 对象"""
    model.slug = data["slug"]
    model.repo_full_name = data["repoFullName"]
    model.repo_url = data["repoUrl"]
    model.homepage = data.get("homepage")
    model.title = data["title"]
    model.original_name = data.get("originalName", data["slug"])
    model.summary = data.get("summary", "")
    model.creative_intent = data.get("creativeIntent")
    model.framework = data.get("framework", "web-animation")
    model.aspect_ratio = data.get("aspectRatio")
    model.width = data.get("width")
    model.height = data.get("height")
    model.duration_sec = data.get("durationSec")
    model.fps = data.get("fps")
    model.language = data.get("language")
    model.license = data.get("license")
    model.stars = int(data.get("stars", 0) or 0)
    model.default_branch = data.get("defaultBranch", "main")

    model.author_json = json.dumps(data.get("author", {}), ensure_ascii=False)
    model.tech_stack_json = json.dumps(data.get("techStack", []), ensure_ascii=False)
    model.categories_json = json.dumps(data.get("categories", []), ensure_ascii=False)
    model.style_tags_json = json.dumps(data.get("styleTags", []), ensure_ascii=False)
    model.entry_files_json = json.dumps(data.get("entryFiles", []), ensure_ascii=False)
    model.variables_json = json.dumps(data.get("variables", []), ensure_ascii=False)
    model.compositions_json = json.dumps(data.get("compositions", []), ensure_ascii=False)
    model.tracks_json = json.dumps(data.get("tracks", {}), ensure_ascii=False)
    model.media_json = json.dumps(data.get("media", {}), ensure_ascii=False)
    model.commands_json = json.dumps(data.get("commands", {}), ensure_ascii=False)
    model.remix_prompt = data.get("remixPrompt", "")
    model.summarized_by = data.get("summarizedBy", "rule")
    model.repo_updated_at = data.get("repoUpdatedAt", "")
    model.ingested_at = data.get("ingestedAt", "")

    if review_status:
        model.review_status = review_status
    return model
