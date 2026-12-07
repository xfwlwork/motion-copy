from __future__ import annotations

import hashlib
import json
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, get_optional_user, get_permissions_for_role
from ..database import get_db
from ..models import Favorite, RemixDraft, Template, User
from ..schemas import RemixDraftCreate, RemixDraftOut
from ..services.cache import app_cache
from ..services.serializer import serialize_template

router = APIRouter(tags=["templates"])

TEMPLATES_CACHE_NS = "templates"
TEMPLATES_CACHE_TTL = 60.0
SUMMARY_OMIT_KEYS = frozenset(
    {"remixPrompt", "compositions", "entryFiles", "tracks", "commands"}
)


def _get_published_serialized(db: Session) -> list[dict]:
    def _load() -> list[dict]:
        rows = db.query(Template).filter(Template.review_status == "published").all()
        return [serialize_template(r) for r in rows]

    return app_cache.get_or_set(
        TEMPLATES_CACHE_NS, "published_all", TEMPLATES_CACHE_TTL, _load
    )


def _to_summary_card(item: dict) -> dict:
    return {k: v for k, v in item.items() if k not in SUMMARY_OMIT_KEYS}


@router.get("/templates")
def list_public_templates(
    request: Request,
    response: Response,
    q: str = Query(default=""),
    cat: str = Query(default=""),
    fw: str = Query(default=""),
    dur: str = Query(default=""),
    sort: str = Query(default="recommended"),
    featured: bool | None = Query(default=None),
    fields: Literal["full", "summary"] = Query(default="full"),
    db: Session = Depends(get_db),
):
    """公开广场列表：仅返回已审核上架（published）的模板，复用进程内 TTL 缓存并支持 ETag"""
    ver = app_cache.version(TEMPLATES_CACHE_NS)
    etag_raw = f"v{ver}:{q}:{cat}:{fw}:{dur}:{sort}:{featured}:{fields}"
    etag = f'W/"tpl-{hashlib.md5(etag_raw.encode("utf-8")).hexdigest()[:16]}"'
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    response.headers["ETag"] = etag
    if request.headers.get("if-none-match") == etag:
        return Response(
            status_code=status.HTTP_304_NOT_MODIFIED,
            headers={
                "ETag": etag,
                "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
            },
        )

    items = list(_get_published_serialized(db))
    if fw and fw != "all":
        items = [i for i in items if i.get("framework") == fw]
    if featured is True:
        items = [i for i in items if i.get("isFeatured")]

    # 内存精细筛选（分类 JSON 数组、时长、多字段模糊搜索）
    if cat and cat != "全部":
        items = [i for i in items if cat in i.get("categories", [])]
    if dur == "long":
        items = [i for i in items if (i.get("durationSec") or 0) >= 30]
    q_l = q.strip().lower()
    if q_l:
        def matches(it: dict) -> bool:
            hay = " ".join(
                [
                    it.get("title", ""),
                    it.get("originalName", ""),
                    it.get("repoFullName", ""),
                    it.get("summary", ""),
                    it.get("creativeIntent") or "",
                    " ".join(it.get("categories", [])),
                    " ".join(it.get("styleTags", [])),
                    " ".join(it.get("techStack", [])),
                    " ".join(f"{v.get('id','')} {v.get('label','')}" for v in it.get("variables", [])),
                ]
            ).lower()
            return q_l in hay

        items = [i for i in items if matches(i)]

    if sort == "stars":
        items.sort(key=lambda x: x.get("stars", 0), reverse=True)
    elif sort == "variables":
        items.sort(key=lambda x: len(x.get("variables", [])), reverse=True)
    elif sort == "latest":
        items.sort(key=lambda x: x.get("repoUpdatedAt", ""), reverse=True)
    else:
        items.sort(
            key=lambda x: (
                1 if x.get("isFeatured") else 0,
                1 if x.get("slug") == "nolangz--popup-book-constraints" else 0,
                1 if x.get("media", {}).get("status") == "ready" else 0,
                x.get("stars", 0),
            ),
            reverse=True,
        )

    if fields == "summary":
        items = [_to_summary_card(i) for i in items]

    return {"total": len(items), "items": items}


@router.get("/templates/stats")
def get_public_stats(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """首页工作台总览真实统计数据（复用进程内 TTL 缓存）"""
    ver = app_cache.version(TEMPLATES_CACHE_NS)
    etag = f'W/"tpl-stats-v{ver}"'
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    response.headers["ETag"] = etag
    if request.headers.get("if-none-match") == etag:
        return Response(
            status_code=status.HTTP_304_NOT_MODIFIED,
            headers={
                "ETag": etag,
                "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
            },
        )

    def _compute_stats() -> dict:
        serialized = _get_published_serialized(db)
        pending_count = (
            db.query(Template).filter(Template.review_status == "pending").count()
        )
        total_vars = sum(len(t.get("variables", [])) for t in serialized)
        ready_media = sum(
            1
            for t in serialized
            if t.get("media", {}).get("status") in ("ready", "external_only")
        )
        featured = [t for t in serialized if t.get("isFeatured")][:4]
        if not featured:
            featured = serialized[:4]
        recent = sorted(serialized, key=lambda x: x.get("ingestedAt", ""), reverse=True)[:5]
        return {
            "publishedCount": len(serialized),
            "pendingCount": pending_count,
            "totalVariables": total_vars,
            "readyMediaCount": ready_media,
            "featured": [_to_summary_card(t) for t in featured],
            "recent": [_to_summary_card(t) for t in recent],
        }

    return app_cache.get_or_set(
        TEMPLATES_CACHE_NS, "public_stats", TEMPLATES_CACHE_TTL, _compute_stats
    )


@router.get("/templates/{slug}")
def get_template_detail(
    slug: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    row = db.query(Template).filter(Template.slug == slug).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")

    if row.review_status != "published":
        perms = set(get_permissions_for_role(user.role)) if user else set()
        if "templates:review" not in perms:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板未上架")

    return serialize_template(row)


# ---------------- 个人收藏与 Remix 草稿 ---------------- #


@router.get("/me/favorites")
def list_my_favorites(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    favs = (
        db.query(Favorite)
        .filter(Favorite.user_id == user.id)
        .order_by(Favorite.created_at.desc())
        .all()
    )
    slugs = [f.template_slug for f in favs]
    templates = (
        db.query(Template)
        .filter(Template.slug.in_(slugs), Template.review_status == "published")
        .all()
        if slugs
        else []
    )
    by_slug = {t.slug: serialize_template(t) for t in templates}
    return {
        "slugs": slugs,
        "items": [by_slug[s] for s in slugs if s in by_slug],
    }


@router.post("/me/favorites/{slug}", status_code=status.HTTP_201_CREATED)
def add_favorite(
    slug: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    exists = (
        db.query(Favorite)
        .filter(Favorite.user_id == user.id, Favorite.template_slug == slug)
        .first()
    )
    if not exists:
        db.add(Favorite(user_id=user.id, template_slug=slug))
        db.commit()
    return {"ok": True, "slug": slug}


@router.delete("/me/favorites/{slug}")
def remove_favorite(
    slug: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Favorite).filter(
        Favorite.user_id == user.id, Favorite.template_slug == slug
    ).delete()
    db.commit()
    return {"ok": True, "slug": slug}


@router.get("/me/drafts", response_model=list[RemixDraftOut])
def list_my_drafts(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(RemixDraft)
        .filter(RemixDraft.user_id == user.id)
        .order_by(RemixDraft.updated_at.desc())
        .all()
    )
    return [
        RemixDraftOut(
            id=r.id,
            template_slug=r.template_slug,
            template_title=r.template_title,
            name=r.name,
            config=json.loads(r.config_json or "{}"),
            generated_prompt=r.generated_prompt,
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.post("/me/drafts", response_model=RemixDraftOut, status_code=status.HTTP_201_CREATED)
def create_my_draft(
    payload: RemixDraftCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    draft = RemixDraft(
        user_id=user.id,
        template_slug=payload.template_slug,
        template_title=payload.template_title,
        name=payload.name.strip(),
        config_json=json.dumps(payload.config, ensure_ascii=False),
        generated_prompt=payload.generated_prompt,
    )
    db.add(draft)
    db.commit()
    db.refresh(draft)
    return RemixDraftOut(
        id=draft.id,
        template_slug=draft.template_slug,
        template_title=draft.template_title,
        name=draft.name,
        config=payload.config,
        generated_prompt=draft.generated_prompt,
        created_at=draft.created_at,
        updated_at=draft.updated_at,
    )


@router.delete("/me/drafts/{draft_id}")
def delete_my_draft(
    draft_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = (
        db.query(RemixDraft)
        .filter(RemixDraft.id == draft_id, RemixDraft.user_id == user.id)
        .delete()
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="草稿不存在")
    db.commit()
    return {"ok": True, "id": draft_id}
