# DevSim — AI-Powered Engineering Readiness & Virtual Internship Platform

> **Don't just learn to code. Learn to engineer software.**

DevSim places learners inside a simulated software engineering organization (**NovaCart Engineering**) where they triage brownfield sprint tickets, inspect unfamiliar multi-file codebases, resolve edge-case bugs in a dark studio Code Lab, verify fixes via deterministic static checks and an interactive input probe, submit Pull Requests (`PR-101`) for multi-role AI review, defend their logic in an **Independent Engineering Viva**, and earn an evidence-backed **Readiness Portfolio**.

---

## Core Capabilities

- **Virtual Software Company (`Sprint 14`)**: Interactive 4-column Kanban board (`Ready`, `In Investigation`, `Code Review / QA`, `Shipped`) featuring realistic checkout & order-service tickets (`BUG-101` through `BUG-104`).
- **Code Lab (Multi-Project IDE)**:
  - **Monaco Editor**: Syntax highlighting across Python, JavaScript, TypeScript, C, C++, Java, Go, Rust, C#, Ruby, PHP, Kotlin, Swift, Shell, SQL, HTML, CSS/SCSS, JSON, YAML, XML, Dockerfile, and Markdown; Light/Dark themes (`DevSim Dark`, `VS Dark`, `VS Light`); minimap, word wrap, tab size, font size, and autosave persisted per user.
  - **Multi-Project & Bring Your Own Codebase**: Create projects from templates (`python-api`, `ts-pagination`, `node-cli`, `blank`), upload local `.zip` archives (validated against path traversal & binary/size limits), or import public GitHub repositories by owner/repo & branch.
  - **File Explorer, Search & Source Control**: Create, rename, and delete files; search across project files; inspect working-tree Git diffs, create/switch branches, and commit snapshots.
  - **Isolated Execution & Runtime Transparency**: Executes Python (`python -I`, `unittest`, `pytest`) and Node.js (`node`, `node --test`, when installed) inside ephemeral temporary directories with stripped environment variables (`DEVSIM_*` secrets excluded) and a 5s timeout. `/api/v1/runtime/capabilities` reports which runtimes are available in the active deployment.
  - **Context-Aware AI Engineering Mentor**: Supports `Learning`, `Developer`, and `Challenge` modes with `Explain`, `Debug`, `Review`, `Gen Tests`, and `Arch` actions grounded in the active file and latest execution output.
- **Brownfield Challenge Lab (`BUG-101`)**:
  - 3-pane Studio IDE (`orders-api` searchable Explorer, multi-file tabs for editable `src/services/pagination.ts` + read-only `src/routes/ordersController.ts`, `src/services/pagination.test.ts` & `README.md`, syntax highlighting, clickable line diagnostics, `A-/A+` font & `Wrap` controls, `Code`/`Diff` views, 2-space `Tab` indentation, cursor-preserving `Ctrl+S` snapshots, `Reset File`).
  - **Deterministic Static AST Verification**: Passes/fails 6 structural edge-case checks safely without executing untrusted learner code (`eval()` / `exec()` are never used). Server-side SHA-256 snapshot hashes remain the authoritative PR truth source.
  - **5-Tab Engineering Workbench**: Switch cleanly between **Checks (6/6)**, **Test Matrix** (with custom learner regression test builder), **API Simulator** (`GET /api/orders` step-by-step trace & sliced JSON preview), **Incident & Logs**, and an interactive sandbox **Terminal & Git** panel (`help`, `ls`, `cat`, `git status`, `git diff`, `npm test`, `npm run lint`).
  - **Guided Fix Tracker & Socratic AI Mentor**: Live 3-step fix progress checklist, inline contextual questions, and Stage 1–4 progressive Socratic hint stages without copy-paste spoilers.
- **Pull Requests, Readiness Engine & Viva Gate (`PR-101`)**:
  - Snapshot SHA-256 hash pinning ensures checks must pass on the latest saved snapshot before PR creation (`HTTP 409 Conflict` if stale).
  - Evaluates 8 weighted engineering competencies (`Problem solving 20%`, `Debugging 20%`, `Code quality 15%`, `Testing 15%`, `System design 10%`, `Git & collaboration 10%`, `Security 5%`, `AI fluency 5%`), clearly marking unassessed dimensions as deferred.
  - **Independent Engineering Challenge (Viva)** verifies comprehension before shipping `BUG-101`.
- **7 Specialized AI Roles**: Orchestrates `AI Project Manager`, `AI Technical Mentor`, `AI Debugging Assistant`, `AI Senior Engineer / Reviewer`, `AI QA Engineer`, `AI Security Reviewer`, and `AI Career Evaluator`.
- **University Cohorts & Employer B2B RBAC**: Role-based views for `Student`, `Faculty Cohort RBAC`, and `Employer Assessment` (including custom sprint ticket creation).

---

## Tech Stack & Project Layout

| Layer | Technologies |
| :--- | :--- |
| **Frontend (`src/two26/`)** | Vanilla HTML5, Modular CSS (`base.css`, `sections.css`, `workspace.css`, `bottom.css`, `motion.css`), JavaScript IIFE modules (`api.js`, `app.js`, `data.js`, `domain.js`, `illustrations.js`, `motion.js`, `views.js`, `workspace.js`) |
| **Backend (`src/backend/`)** | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 (`pydantic-settings`), SQLAlchemy 2.0, SQLite |
| **Testing (`tests/backend/`)** | `pytest` + `httpx` / `TestClient` integration tests |
| **Configuration (`config/`)** | Environment variable template (`config/backend.env.example`) |
| **Documentation (`docs/`)** | Project description, frontend architecture, backend specification, and infrastructure/operations blueprint |

---

## Local Quickstart

### 1. Create Virtual Environment & Install Backend Dependencies

```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r src/backend/requirements.txt
```

### 2. Configure Environment (Optional for Local Defaults)

Copy `config/backend.env.example` to `.env` if you want to customize secrets or add an optional `DEVSIM_GEMINI_API_KEY`:

```bash
cp config/backend.env.example .env
```

> **Note:** Never commit `.env`, API keys, `.venv/`, or local `*.db` SQLite files. These are excluded automatically by `.gitignore`.

### 3. Run the Application

```bash
uvicorn src.backend.main:app --host 127.0.0.1 --port 8000
```

FastAPI serves both the **REST/SSE API** (`/api/v1/*`, `/healthz`, `/docs`) and the **DevSim Frontend** at **`http://127.0.0.1:8000/`**.

### 4. Deploy to Vercel (Serverless FastAPI + Edge CDN)

The repository includes `vercel.json`, `api/index.py`, root `requirements.txt`, and `scripts/prepare_vercel.mjs`:
- Static UI assets from `src/two26/` are published to Vercel CDN via `public/` at build time.
- FastAPI (`api/index.py`) handles `/api/*`, `/healthz`, and `/docs`, falling back automatically to writable `/tmp/devsim.db` when `DEVSIM_DATABASE_URL` is unset (or configure `DEVSIM_DATABASE_URL` with PostgreSQL for multi-instance persistence).

```bash
npx vercel --prod
```

### 5. Run Backend Tests & JS Syntax Checks

```bash
pytest -v tests/backend/test_devsim_api.py
```

---

## Security & Privacy Safeguards

- **Zero Arbitrary Code Execution**: Learner code buffers in `Code Lab` are analyzed statically via structural rules (`src/backend/services/checker.py` & `src/two26/domain.js`) — untrusted source code is never passed to `eval()` or `exec()`.
- **Deterministic Truth Primary**: Pass/fail gating depends strictly on reproducible checks; AI reviews and mentor feedback remain advisory.
- **Fair Integrity Policy**: Telemetry signals alone never trigger automated academic penalties; post-submission Viva defense checks comprehension transparently.

---

## Documentation

- [Project Description](docs/PROJECT_DESCRIPTION.md)
- [Frontend Architecture Guide](docs/01_FRONTEND_ARCHITECTURE.md)
- [Backend Generation Specification](docs/02_BACKEND_GENERATION_SPEC.md)
- [Infrastructure & Operations Guide](docs/03_INFRASTRUCTURE_AND_OPERATIONS.md)
