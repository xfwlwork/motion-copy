# Repository Guidelines

## Project Structure & Module Organization
MotionCopy combines a Next.js App Router frontend with a FastAPI/SQLAlchemy backend.
- `src/app/`: pages, layouts, and Next.js API routes; includes `/workbench`, `/studio`, and `/admin`.
- `src/components/`: reusable UI and Canvas players; `src/contexts/` holds shared React state.
- `src/lib/`: API clients, extractors, and browser export encoders; `src/types/` defines shared frontend types.
- `backend/app/`: routers, schemas, models, authentication, and services; `backend/tests/` contains regression suites.
- `data/templates.json`: catalog metadata; `public/`: static assets; `scripts/`: ingestion and GitHub sync tools; `docs/`: architecture documentation.

## Build, Test, and Development Commands
Use Node.js 20+ and Python 3.11+; CI uses Node.js 22 and Python 3.12.
- `npm ci`: install frontend dependencies from the lockfile.
- `npm run dev`: start Next.js on port 3000.
- `npm run typecheck`: validate strict TypeScript types.
- `npm run build`: create the production build; `npm start` serves it.
- From `backend/`, run `pip install -r requirements.txt`, then `uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`.
- `docker compose up --build`: build and start both services.

## Coding Style & Naming Conventions
Match existing code: two-space indentation, double quotes, and semicolons in TypeScript; four-space indentation and snake_case in Python. Use PascalCase component filenames and component names, camelCase TypeScript functions, and kebab-case library filenames. Prefer `@/` imports for modules under `src/`. No dedicated formatter or lint command is configured.

## Testing Guidelines
Backend tests are executable `test_*.py` scripts using assertions, FastAPI `TestClient`, and mocks. From the repository root in PowerShell, run:

```powershell
$env:PYTHONPATH = "backend"
Get-ChildItem backend/tests/test_*.py | ForEach-Object { python $_.FullName; if ($LASTEXITCODE -ne 0) { throw "Test failed: $_" } }
```

Run typecheck, build, and all backend suites before a PR. No numeric coverage threshold or frontend test runner is configured. Add regression cases for changed behavior; manually verify Canvas playback and exports for rendering changes.

## Commit & Pull Request Guidelines
Follow the history's Conventional Commits, e.g. `feat(export): add PNG export` or `fix(workbench): correct playback`. Use the PR template: explain what changed and why, link related issues, and report verification. Include screenshots for visible UI changes.

## Configuration & Template Changes
Copy example environment files for local setup. Never commit secrets, local databases, or third-party media binaries. When adding motion templates, follow `CONTRIBUTING.md` to update backend presets, frontend types, previews, rendering, filters, and regression tests together. Keep per-frame Canvas work allocation-light.
