from __future__ import annotations

import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..auth import require_permissions, serialize_user
from ..database import get_db
from ..models import CrawlJob, CrawlerRule, Template, User
from ..schemas import (
    AdminTemplateUpdate,
    AdminUserUpdate,
    CrawlJobOut,
    CrawlRunRequest,
    CrawlerRuleCreate,
    CrawlerRuleOut,
    CrawlerRuleUpdate,
    UserPublic,
)
from ..services.crawler import crawl_github_repo, search_github_repos
from ..services.serializer import apply_dict_to_template, serialize_template

router = APIRouter(prefix="/admin", tags=["admin"])


# ============== 1. 广场内容审核与编辑 ============== #


@router.get("/templates")
def admin_list_templates(
    review_status: str = Query(default="all"),
    q: str = Query(default=""),
    _admin: User = Depends(require_permissions("templates:review")),
    db: Session = Depends(get_db),
):
    query = db.query(Template)
    if review_status and review_status != "all":
        query = query.filter(Template.review_status == review_status)
    rows = query.order_by(Template.updated_at.desc()).all()
    items = [serialize_template(r) for r in rows]

    q_l = q.strip().lower()
    if q_l:
        items = [
            i
            for i in items
            if q_l in f"{i['title']} {i['repoFullName']} {i['summary']}".lower()
        ]

    counts = {
        "all": db.query(Template).count(),
        "pending": db.query(Template).filter(Template.review_status == "pending").count(),
        "published": db.query(Template).filter(Template.review_status == "published").count(),
        "rejected": db.query(Template).filter(Template.review_status == "rejected").count(),
    }
    return {"counts": counts, "total": len(items), "items": items}


@router.patch("/templates/{slug}")
def admin_update_template(
    slug: str,
    payload: AdminTemplateUpdate,
    operator: User = Depends(require_permissions("templates:edit")),
    db: Session = Depends(get_db),
):
    row = db.query(Template).filter(Template.slug == slug).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")

    if payload.title is not None:
        row.title = payload.title.strip()
    if payload.summary is not None:
        row.summary = payload.summary.strip()
    if payload.creative_intent is not None:
        row.creative_intent = payload.creative_intent.strip() or None
    if payload.categories is not None:
        row.categories_json = json.dumps(payload.categories, ensure_ascii=False)
    if payload.style_tags is not None:
        row.style_tags_json = json.dumps(payload.style_tags, ensure_ascii=False)
    if payload.is_featured is not None:
        row.is_featured = payload.is_featured
    if payload.review_note is not None:
        row.review_note = payload.review_note.strip() or None
    if payload.review_status is not None:
        row.review_status = payload.review_status
        row.reviewed_by = operator.username
        row.reviewed_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(row)
    return serialize_template(row)


@router.delete("/templates/{slug}")
def admin_delete_template(
    slug: str,
    _operator: User = Depends(require_permissions("templates:edit")),
    db: Session = Depends(get_db),
):
    deleted = db.query(Template).filter(Template.slug == slug).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="模板不存在")
    db.commit()
    return {"ok": True, "slug": slug}


# ============== 2. 用户与权限管理 ============== #


@router.get("/users", response_model=list[UserPublic])
def admin_list_users(
    _admin: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    rows = db.query(User).order_by(User.created_at.desc()).all()
    return [serialize_user(u) for u in rows]


@router.patch("/users/{user_id}", response_model=UserPublic)
def admin_update_user(
    user_id: int,
    payload: AdminUserUpdate,
    operator: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")

    # 防止最后一个活跃管理员被误降权或停用导致后台锁死
    admin_count = (
        db.query(User).filter(User.role == "admin", User.is_active == True).count()  # noqa: E712
    )
    if target.role == "admin" and admin_count <= 1:
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="不能降权系统中最后一个活跃管理员",
            )
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="不能停用系统中最后一个活跃管理员",
            )

    if target.id == operator.id and payload.is_active is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="不能停用当前登录的管理员账号",
        )

    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active

    db.commit()
    db.refresh(target)
    return serialize_user(target)


# ============== 3. 采集规则与任务管理 ============== #


@router.get("/crawler/rules", response_model=list[CrawlerRuleOut])
def admin_list_crawler_rules(
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    rows = db.query(CrawlerRule).order_by(CrawlerRule.created_at.desc()).all()
    return [
        CrawlerRuleOut(
            id=r.id,
            rule_type=r.rule_type,
            value=r.value,
            enabled=r.enabled,
            auto_publish=r.auto_publish,
            note=r.note,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/crawler/rules", response_model=CrawlerRuleOut, status_code=status.HTTP_201_CREATED)
def admin_create_crawler_rule(
    payload: CrawlerRuleCreate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    val = payload.value.strip()
    if db.query(CrawlerRule).filter(CrawlerRule.value == val).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该采集规则已存在")
    rule = CrawlerRule(
        rule_type=payload.rule_type,
        value=val,
        enabled=payload.enabled,
        auto_publish=payload.auto_publish,
        note=payload.note.strip() if payload.note else None,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return CrawlerRuleOut(
        id=rule.id,
        rule_type=rule.rule_type,
        value=rule.value,
        enabled=rule.enabled,
        auto_publish=rule.auto_publish,
        note=rule.note,
        created_at=rule.created_at,
    )


@router.patch("/crawler/rules/{rule_id}", response_model=CrawlerRuleOut)
def admin_update_crawler_rule(
    rule_id: int,
    payload: CrawlerRuleUpdate,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    rule = db.query(CrawlerRule).filter(CrawlerRule.id == rule_id).first()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="规则不存在")
    if payload.enabled is not None:
        rule.enabled = payload.enabled
    if payload.auto_publish is not None:
        rule.auto_publish = payload.auto_publish
    if payload.note is not None:
        rule.note = payload.note.strip() or None
    db.commit()
    db.refresh(rule)
    return CrawlerRuleOut(
        id=rule.id,
        rule_type=rule.rule_type,
        value=rule.value,
        enabled=rule.enabled,
        auto_publish=rule.auto_publish,
        note=rule.note,
        created_at=rule.created_at,
    )


@router.delete("/crawler/rules/{rule_id}")
def admin_delete_crawler_rule(
    rule_id: int,
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    deleted = db.query(CrawlerRule).filter(CrawlerRule.id == rule_id).delete()
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="规则不存在")
    db.commit()
    return {"ok": True, "id": rule_id}


@router.get("/crawler/jobs", response_model=list[CrawlJobOut])
def admin_list_crawl_jobs(
    _operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    rows = db.query(CrawlJob).order_by(CrawlJob.started_at.desc()).limit(30).all()
    return [
        CrawlJobOut(
            id=j.id,
            trigger_type=j.trigger_type,
            target=j.target,
            status=j.status,
            total_found=j.total_found,
            created_count=j.created_count,
            updated_count=j.updated_count,
            failed_count=j.failed_count,
            log_text=j.log_text,
            triggered_by=j.triggered_by,
            started_at=j.started_at,
            finished_at=j.finished_at,
        )
        for j in rows
    ]


@router.post("/crawler/run", response_model=CrawlJobOut)
async def admin_run_crawl(
    payload: CrawlRunRequest,
    operator: User = Depends(require_permissions("crawler:manage")),
    db: Session = Depends(get_db),
):
    target_label = payload.repo_url.strip() if payload.mode == "single" and payload.repo_url else "batch-rules"
    job = CrawlJob(
        trigger_type=payload.mode,
        target=target_label,
        status="running",
        triggered_by=operator.username,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    logs: list[str] = []
    # (repo_input, auto_publish, is_seed)
    repo_targets: list[tuple[str, bool, bool]] = []

    try:
        if payload.mode == "single":
            if not payload.repo_url or not payload.repo_url.strip():
                raise ValueError("单仓采集必须填写 GitHub 仓库地址")
            repo_targets.append((payload.repo_url.strip(), payload.auto_publish, True))
        else:
            rules = (
                db.query(CrawlerRule)
                .filter(CrawlerRule.enabled == True)  # noqa: E712
                .order_by(CrawlerRule.rule_type.asc(), CrawlerRule.id.asc())
                .all()
            )
            seen: set[str] = set()
            # 优先加入种子仓库，再通过搜索规则发现新仓库
            for r in rules:
                if len(repo_targets) >= payload.limit:
                    break
                if r.rule_type == "seed_repo":
                    key = r.value.lower()
                    if key not in seen:
                        seen.add(key)
                        repo_targets.append((r.value, r.auto_publish or payload.auto_publish, True))
            for r in rules:
                if len(repo_targets) >= payload.limit:
                    break
                if r.rule_type == "search_query":
                    found = await search_github_repos(r.value, per_page=10, sort="stars")
                    logs.append(f"[Search] {r.value} -> {len(found)} 个候选仓库")
                    for full_name in found:
                        if len(repo_targets) >= payload.limit:
                            break
                        key = full_name.lower()
                        if key not in seen:
                            seen.add(key)
                            repo_targets.append(
                                (full_name, r.auto_publish or payload.auto_publish, False)
                            )

        job.total_found = len(repo_targets)
        created = 0
        updated = 0
        failed = 0

        for repo_input, auto_pub, is_seed in repo_targets:
            try:
                data = await crawl_github_repo(repo_input, require_qualified=not is_seed)
                if data is None:
                    logs.append(f"- 过滤非动效模板/引擎本体：{repo_input}")
                    continue
                existing = db.query(Template).filter(Template.slug == data["slug"]).first()
                if existing:
                    apply_dict_to_template(existing, data)
                    updated += 1
                    logs.append(
                        f"✓ 更新：{data['repoFullName']} ({data['framework']}, media={data['media'].get('status')}, status={existing.review_status})"
                    )
                else:
                    init_status = "published" if auto_pub else "pending"
                    new_tpl = apply_dict_to_template(Template(), data, review_status=init_status)
                    db.add(new_tpl)
                    created += 1
                    logs.append(
                        f"+ 新增：{data['repoFullName']} ({data['framework']}, media={data['media'].get('status')}, status={init_status})"
                    )
                db.commit()
            except Exception as exc:
                failed += 1
                logs.append(f"✗ 失败：{repo_input} -> {exc}")

        job.created_count = created
        job.updated_count = updated
        job.failed_count = failed
        job.status = "success" if (created + updated > 0 or failed == 0) else "failed"
    except Exception as exc:
        job.status = "failed"
        job.failed_count += 1
        logs.append(f"✗ 任务异常：{exc}")
    finally:
        job.log_text = "\n".join(logs)
        job.finished_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)

    return CrawlJobOut(
        id=job.id,
        trigger_type=job.trigger_type,
        target=job.target,
        status=job.status,
        total_found=job.total_found,
        created_count=job.created_count,
        updated_count=job.updated_count,
        failed_count=job.failed_count,
        log_text=job.log_text,
        triggered_by=job.triggered_by,
        started_at=job.started_at,
        finished_at=job.finished_at,
    )
