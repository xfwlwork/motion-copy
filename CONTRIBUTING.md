# Contributing to MotionCopy

Thank you for your interest in contributing to **MotionCopy**! Whether you are fixing a bug, improving documentation, or adding a brand-new Canvas 2D motion template, we welcome your PRs.

---

## Development Setup

1. Fork this repository and clone your fork locally.
2. Start the backend and frontend following [README.md](./README.md#option-2-local-development).
3. Create a feature branch from `main`:
   ```bash
   git checkout -b feat/my-motion-template
   ```

---

## How to Add a New Workbench Motion Template (4 Steps)

Adding a new online-generatable motion template is one of the highest-impact contributions you can make:

1. **Register Backend Preset & Script Parser**
   - Add your template ID to `WorkbenchTemplateId` in `backend/app/schemas.py`.
   - Add its preset metadata (`id`, `name`, `category`, `aspectRatio`, `width`, `height`, `fps`, `defaultAccent`, `description`, `sampleScript`) to `WORKBENCH_TEMPLATES` in `backend/app/services/workbench_engine.py`, and customize scene parsing in `build_scene_spec_from_script()` if needed.
2. **Add Frontend Type & Mini Stage Preview**
   - Add the template ID to `WorkbenchTemplateId` in `src/types/template.ts`.
   - Add a lightweight animated card preview branch in `src/components/PresetStagePreview.tsx`.
3. **Implement the 60fps Canvas 2D Renderer**
   - Add a rendering branch for your `spec.templateId` inside `drawFrame()` in `src/components/MotionCanvasPlayer.tsx`.
   - Keep frame rendering allocation-light (cache static backgrounds offscreen if heavy, avoid large `shadowBlur` per frame) so playback stays smooth at 60fps and exports cleanly to MP4 / WebM / GIF.
4. **Update Filters & Tests**
   - Add the template option to `src/app/admin/works/page.tsx` and custom field placeholders (if any) in `src/app/workbench/page.tsx`.
   - Add a regression test case in `backend/tests/test_workbench_credits.py`.

---

## Pre-PR Checklist

Before opening a Pull Request, please verify locally:

- [ ] `npm run typecheck` passes with zero errors.
- [ ] `npm run build` succeeds cleanly.
- [ ] All backend test suites in `backend/tests/` pass.
- [ ] No secrets, `.env` files, local `.db` databases, or copyrighted third-party media binaries (`public/media/*`) are staged.
- [ ] Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
