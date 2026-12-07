from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..models import (
    CrawlJob,
    CrawlJobItem,
    CrawlJobLog,
    CrawlerRule,
    CrawlerSchedule,
    Template,
)
from .cache import app_cache
from .crawler import crawl_github_repo, search_github_repos, to_slug
from .event_bus import job_event_bus
from .serializer import apply_dict_to_template

TERMINAL_STATUSES = {"success", "partial", "failed", "cancelled", "interrupted"}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


class CrawlTaskManager:
    """基于原生 asyncio 的异步采集执行器与定时调度管理器（零外部中间件依赖）"""

    def __init__(self) -> None:
        self._tasks: dict[int, asyncio.Task] = {}
        self._cancel_events: dict[int, asyncio.Event] = {}
        self._semaphore = asyncio.Semaphore(2)
        self._scheduler_task: asyncio.Task | None = None
        self._stop_scheduler = asyncio.Event()
        self._loop: asyncio.AbstractEventLoop | None = None

    def start_scheduler(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._stop_scheduler.clear()
        if self._scheduler_task is None or self._scheduler_task.done():
            self._scheduler_task = asyncio.create_task(self._scheduler_loop())

    async def stop_scheduler(self) -> None:
        self._stop_scheduler.set()
        if self._scheduler_task and not self._scheduler_task.done():
            self._scheduler_task.cancel()
            try:
                await self._scheduler_task
            except asyncio.CancelledError:
                pass
        # 优雅取消正在运行的任务
        for ev in self._cancel_events.values():
            ev.set()
        pending = [t for t in self._tasks.values() if not t.done()]
        for t in pending:
            t.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)

    def mark_interrupted_jobs(self) -> None:
        """服务重启时将上次残留的 queued/running 任务标为 interrupted，避免僵尸任务"""
        db = SessionLocal()
        try:
            stale = (
                db.query(CrawlJob)
                .filter(CrawlJob.status.in_(["queued", "running"]))
                .all()
            )
            now = _utcnow()
            for job in stale:
                job.status = "interrupted"
                job.current_stage = "interrupted"
                job.finished_at = now
                self._append_log(
                    db,
                    job,
                    level="WARN",
                    stage="system",
                    target=None,
                    message="后端服务重启，未完成的采集任务已自动标记为中断（interrupted）。",
                )
            if stale:
                db.commit()
        finally:
            db.close()

    def _create_job_record(
        self,
        db: Session,
        *,
        trigger_type: str,
        target: str,
        triggered_by: str,
        auto_publish: bool = False,
        skip_existing: bool = True,
        max_limit: int = 18,
        schedule_id: int | None = None,
    ) -> CrawlJob:
        job = CrawlJob(
            trigger_type=trigger_type,
            target=target,
            status="queued",
            current_stage="queued",
            current_target=None,
            total_found=0,
            processed_count=0,
            created_count=0,
            updated_count=0,
            skipped_count=0,
            failed_count=0,
            progress_percent=0,
            auto_publish=auto_publish,
            skip_existing=skip_existing,
            max_limit=max_limit,
            schedule_id=schedule_id,
            triggered_by=triggered_by,
            started_at=_utcnow(),
        )
        db.add(job)
        db.flush()

        self._append_log(
            db,
            job,
            level="INFO",
            stage="system",
            target=target,
            message=f"已创建异步采集任务 #{job.id}（模式={trigger_type}，上限={max_limit}，自动上架={'是' if auto_publish else '否'}，跳过已收录={'是' if skip_existing else '否'}）",
        )
        return job

    def _schedule_job_task(self, job_id: int) -> None:
        """在主事件循环中安全启动采集任务协程（兼容主协程与子线程调用）。"""
        def _spawn() -> None:
            if job_id in self._tasks and not self._tasks[job_id].done():
                return
            cancel_ev = asyncio.Event()
            self._cancel_events[job_id] = cancel_ev
            self._tasks[job_id] = asyncio.create_task(
                self._run_job_wrapper(job_id, cancel_ev)
            )

        try:
            running_loop = asyncio.get_running_loop()
            self._loop = running_loop
            _spawn()
        except RuntimeError:
            if self._loop is not None and not self._loop.is_closed():
                self._loop.call_soon_threadsafe(_spawn)
            else:
                raise

    def enqueue_job(
        self,
        db: Session,
        *,
        trigger_type: str,
        target: str,
        triggered_by: str,
        auto_publish: bool = False,
        skip_existing: bool = True,
        max_limit: int = 18,
        schedule_id: int | None = None,
    ) -> CrawlJob:
        job = self._create_job_record(
            db,
            trigger_type=trigger_type,
            target=target,
            triggered_by=triggered_by,
            auto_publish=auto_publish,
            skip_existing=skip_existing,
            max_limit=max_limit,
            schedule_id=schedule_id,
        )
        db.commit()
        db.refresh(job)
        self._schedule_job_task(job.id)
        return job

    def request_cancel(self, job_id: int) -> bool:
        ev = self._cancel_events.get(job_id)
        if ev:
            ev.set()
            return True
        return False

    def _append_log(
        self,
        db: Session,
        job: CrawlJob,
        *,
        level: str,
        stage: str,
        target: str | None,
        message: str,
    ) -> None:
        log = CrawlJobLog(
            job_id=job.id,
            level=level,
            stage=stage,
            target=target,
            message=message,
            created_at=_utcnow(),
        )
        db.add(log)
        prefix = f"[{stage}]"
        line = f"{prefix} {message}"
        job.log_text = f"{job.log_text}\n{line}".strip() if job.log_text else line

    async def _run_job_wrapper(self, job_id: int, cancel_ev: asyncio.Event) -> None:
        try:
            async with self._semaphore:
                await self._execute_job(job_id, cancel_ev)
        except asyncio.CancelledError:
            db = SessionLocal()
            try:
                job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
                if job and job.status not in TERMINAL_STATUSES:
                    job.status = "cancelled"
                    job.current_stage = "cancelled"
                    job.finished_at = _utcnow()
                    self._append_log(
                        db,
                        job,
                        level="WARN",
                        stage="system",
                        target=None,
                        message="任务被强制取消。",
                    )
                    db.commit()
            finally:
                db.close()
        finally:
            self._tasks.pop(job_id, None)
            self._cancel_events.pop(job_id, None)

    async def _execute_job(self, job_id: int, cancel_ev: asyncio.Event) -> None:
        db = SessionLocal()
        try:
            job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
            if not job:
                return

            if cancel_ev.is_set():
                job.status = "cancelled"
                job.current_stage = "cancelled"
                job.finished_at = _utcnow()
                self._append_log(
                    db, job, level="WARN", stage="system", target=None, message="任务在排队期间已取消。"
                )
                db.commit()
                return

            job.status = "running"
            job.current_stage = "discover"
            job.current_target = job.target
            job.progress_percent = 5
            self._append_log(
                db, job, level="INFO", stage="discover", target=job.target, message="开始发现候选开源动效仓库..."
            )
            db.commit()

            existing_slugs = {
                row[0] for row in db.query(Template.slug).all()
            }
            # (repo_input, auto_publish, is_seed)
            repo_targets: list[tuple[str, bool, bool]] = []

            if job.trigger_type == "single":
                repo_targets.append((job.target, job.auto_publish, True))
            else:
                rules = (
                    db.query(CrawlerRule)
                    .filter(CrawlerRule.enabled == True)  # noqa: E712
                    .order_by(CrawlerRule.rule_type.asc(), CrawlerRule.id.asc())
                    .all()
                )
                seen_keys: set[str] = set()

                # 1. 种子仓库
                for r in rules:
                    if len(repo_targets) >= job.max_limit:
                        break
                    if r.rule_type == "seed_repo":
                        key = r.value.lower()
                        slug_guess = to_slug(r.value)
                        if job.skip_existing and slug_guess in existing_slugs:
                            continue
                        if key not in seen_keys:
                            seen_keys.add(key)
                            repo_targets.append(
                                (r.value, r.auto_publish or job.auto_publish, True)
                            )

                # 2. 搜索规则（支持最多翻 3 页以持续挖掘新内容）
                for r in rules:
                    if len(repo_targets) >= job.max_limit or cancel_ev.is_set():
                        break
                    if r.rule_type != "search_query":
                        continue

                    for page_num in (1, 2, 3):
                        if len(repo_targets) >= job.max_limit or cancel_ev.is_set():
                            break
                        job.current_target = f"搜索：{r.value} (第 {page_num} 页)"
                        db.commit()

                        found = await search_github_repos(
                            r.value, per_page=10, sort="stars", page=page_num
                        )
                        self._append_log(
                            db,
                            job,
                            level="INFO",
                            stage="discover",
                            target=r.value,
                            message=f"查询「{r.value}」第 {page_num} 页命中 {len(found)} 个候选仓库",
                        )
                        db.commit()

                        if not found:
                            break

                        added_this_page = 0
                        for full_name in found:
                            if len(repo_targets) >= job.max_limit:
                                break
                            key = full_name.lower()
                            if key in seen_keys:
                                continue
                            if job.skip_existing and to_slug(full_name) in existing_slugs:
                                continue
                            seen_keys.add(key)
                            repo_targets.append(
                                (full_name, r.auto_publish or job.auto_publish, False)
                            )
                            added_this_page += 1

                        # 若本页不足 10 条说明无下一页
                        if len(found) < 10:
                            break
                        # 如果本页全被 skip_existing 跳过，自动翻下一页找新仓库；若已采够则停
                        if added_this_page > 0 and len(repo_targets) >= job.max_limit:
                            break

            job.total_found = len(repo_targets)
            job.current_stage = "process"
            job.progress_percent = 12 if repo_targets else 100
            self._append_log(
                db,
                job,
                level="INFO",
                stage="discover",
                target=None,
                message=f"发现阶段完成：共确定 {len(repo_targets)} 个待处理仓库。",
            )
            db.commit()

            if not repo_targets:
                job.status = "success"
                job.current_stage = "done"
                job.current_target = None
                job.progress_percent = 100
                job.finished_at = _utcnow()
                self._append_log(
                    db,
                    job,
                    level="WARN",
                    stage="system",
                    target=None,
                    message="未发现新的未收录候选仓库（可关闭“跳过已收录”或新增搜索规则）。",
                )
                db.commit()
                return

            # 有限并发抓取（Semaphore(4)）+ 单仓短事务合并提交，降低 SQLite 写锁频次
            fetch_sem = asyncio.Semaphore(4)
            processed_done = 0
            any_template_changed = False

            async def _fetch_single(
                repo_input: str, auto_pub: bool, is_seed: bool
            ) -> tuple[str, bool, dict | None, int, list[tuple[str, str, str]], str | None]:
                buffered_logs: list[tuple[str, str, str]] = []
                t0 = time.perf_counter()

                def _stage_cb(stage: str, msg: str, level: str = "INFO"):
                    buffered_logs.append((level, stage, msg))

                async with fetch_sem:
                    if cancel_ev.is_set():
                        return repo_input, auto_pub, None, 0, buffered_logs, "__CANCELLED__"
                    try:
                        data = await crawl_github_repo(
                            repo_input,
                            require_qualified=not is_seed,
                            on_stage=_stage_cb,
                        )
                        elapsed_ms = int((time.perf_counter() - t0) * 1000)
                        return repo_input, auto_pub, data, elapsed_ms, buffered_logs, None
                    except Exception as exc:
                        elapsed_ms = int((time.perf_counter() - t0) * 1000)
                        return repo_input, auto_pub, None, elapsed_ms, buffered_logs, str(exc)

            tasks = [
                asyncio.create_task(_fetch_single(r_in, a_pub, seed))
                for r_in, a_pub, seed in repo_targets
            ]
            for fut in asyncio.as_completed(tasks):
                repo_input, auto_pub, data, elapsed_ms, buffered_logs, err_msg = await fut
                if cancel_ev.is_set() or err_msg == "__CANCELLED__":
                    for t in tasks:
                        if not t.done():
                            t.cancel()
                    await asyncio.gather(*tasks, return_exceptions=True)
                    job.status = "cancelled"
                    job.current_stage = "cancelled"
                    job.current_target = None
                    job.finished_at = _utcnow()
                    self._append_log(
                        db,
                        job,
                        level="WARN",
                        stage="system",
                        target=None,
                        message=f"收到取消信号，已在处理 {processed_done}/{len(repo_targets)} 个仓库后安全中止。",
                    )
                    db.commit()
                    job_event_bus.publish(f"crawl:{job.id}")
                    if any_template_changed:
                        app_cache.invalidate("templates")
                    return

                processed_done += 1
                job.current_target = repo_input
                for lvl, stg, msg in buffered_logs:
                    self._append_log(
                        db, job, level=lvl, stage=stg, target=repo_input, message=msg
                    )

                if err_msg is not None:
                    job.failed_count += 1
                    db.add(
                        CrawlJobItem(
                            job_id=job.id,
                            repo_full_name=repo_input,
                            outcome="failed",
                            duration_ms=elapsed_ms,
                            message=err_msg,
                        )
                    )
                    self._append_log(
                        db,
                        job,
                        level="ERROR",
                        stage="fetch",
                        target=repo_input,
                        message=f"采集失败：{err_msg}",
                    )
                elif data is None:
                    job.skipped_count += 1
                    db.add(
                        CrawlJobItem(
                            job_id=job.id,
                            repo_full_name=repo_input,
                            outcome="skipped",
                            duration_ms=elapsed_ms,
                            message="未通过动效模板准入过滤（引擎本体或非动效项目）",
                        )
                    )
                else:
                    existing = (
                        db.query(Template)
                        .filter(Template.slug == data["slug"])
                        .first()
                    )
                    if existing:
                        apply_dict_to_template(existing, data)
                        job.updated_count += 1
                        outcome = "updated"
                        r_status = existing.review_status
                        msg = f"已更新模板元数据（{data['framework']}，媒体={data['media'].get('status')}）"
                    else:
                        init_status = "published" if auto_pub else "pending"
                        new_tpl = apply_dict_to_template(
                            Template(), data, review_status=init_status
                        )
                        db.add(new_tpl)
                        job.created_count += 1
                        outcome = "created"
                        r_status = init_status
                        msg = f"已入库新模板（{data['framework']}，状态={init_status}，媒体={data['media'].get('status')}）"

                    any_template_changed = True
                    db.add(
                        CrawlJobItem(
                            job_id=job.id,
                            repo_full_name=data["repoFullName"],
                            template_slug=data["slug"],
                            template_title=data["title"],
                            framework=data["framework"],
                            outcome=outcome,
                            review_status=r_status,
                            media_status=data["media"].get("status"),
                            duration_ms=elapsed_ms,
                            message=msg,
                        )
                    )
                    self._append_log(
                        db,
                        job,
                        level="SUCCESS",
                        stage="save",
                        target=data["repoFullName"],
                        message=f"{'新增' if outcome == 'created' else '更新'}：{data['title']}（{elapsed_ms}ms）",
                    )

                job.processed_count = processed_done
                job.progress_percent = min(
                    99, 12 + int((processed_done / len(repo_targets)) * 87)
                )
                db.commit()
                job_event_bus.publish(f"crawl:{job.id}")

            if any_template_changed:
                app_cache.invalidate("templates")

            # 汇总终态
            if job.failed_count == 0:
                job.status = "success"
            elif job.created_count + job.updated_count > 0:
                job.status = "partial"
            else:
                job.status = "failed"

            job.current_stage = "done"
            job.current_target = None
            job.progress_percent = 100
            job.finished_at = _utcnow()
            self._append_log(
                db,
                job,
                level="SUCCESS" if job.status in ("success", "partial") else "ERROR",
                stage="system",
                target=None,
                message=f"采集任务结束（{job.status}）：新增 {job.created_count}，更新 {job.updated_count}，跳过 {job.skipped_count}，失败 {job.failed_count}。",
            )
            db.commit()
            job_event_bus.publish(f"crawl:{job.id}")
        except Exception as exc:
            job = db.query(CrawlJob).filter(CrawlJob.id == job_id).first()
            if job:
                job.status = "failed"
                job.current_stage = "failed"
                job.current_target = None
                job.finished_at = _utcnow()
                self._append_log(
                    db,
                    job,
                    level="ERROR",
                    stage="system",
                    target=None,
                    message=f"采集执行器异常：{exc}",
                )
                db.commit()
                job_event_bus.publish(f"crawl:{job.id}")
        finally:
            db.close()

    async def _scheduler_loop(self) -> None:
        """轻量内置定时调度协程：每 30 秒扫描一次到期计划并防重入（DB 扫描下沉线程池，协程调度回归主事件循环）"""
        self._loop = asyncio.get_running_loop()
        while not self._stop_scheduler.is_set():
            try:
                due_job_ids = await asyncio.to_thread(self._tick_due_schedules)
                for jid in due_job_ids:
                    self._schedule_job_task(jid)
            except Exception as exc:
                print(f"[MotionCopy Scheduler] 调度扫描异常：{exc}")
            try:
                await asyncio.wait_for(self._stop_scheduler.wait(), timeout=30.0)
            except asyncio.TimeoutError:
                pass

    def _tick_due_schedules(self) -> list[int]:
        """在子线程中执行纯 DB 扫描与任务落库，返回待在主事件循环启动的 job_id 列表。"""
        db = SessionLocal()
        created_job_ids: list[int] = []
        try:
            now = _utcnow()
            schedules = (
                db.query(CrawlerSchedule)
                .filter(CrawlerSchedule.enabled == True)  # noqa: E712
                .all()
            )
            for sched in schedules:
                next_run = _as_aware(sched.next_run_at)
                if next_run is None:
                    sched.next_run_at = now + timedelta(minutes=sched.interval_minutes)
                    db.commit()
                    continue
                if next_run > now:
                    continue

                # 防重入：若该计划上一次任务仍在排队或运行中，延后检查
                if sched.last_job_id:
                    prev_job = (
                        db.query(CrawlJob)
                        .filter(CrawlJob.id == sched.last_job_id)
                        .first()
                    )
                    if prev_job and prev_job.status in ("queued", "running"):
                        continue

                job = self._create_job_record(
                    db,
                    trigger_type="scheduled",
                    target=f"schedule:{sched.name}",
                    triggered_by=f"scheduler#{sched.id}",
                    auto_publish=sched.auto_publish,
                    skip_existing=sched.skip_existing,
                    max_limit=sched.max_limit,
                    schedule_id=sched.id,
                )
                sched.last_run_at = now
                sched.last_job_id = job.id
                sched.next_run_at = now + timedelta(minutes=sched.interval_minutes)
                db.commit()
                created_job_ids.append(job.id)
            return created_job_ids
        finally:
            db.close()


task_manager = CrawlTaskManager()
