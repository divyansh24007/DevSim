# DevSim — Infrastructure, Sandbox Execution & Operations Guide

> Complete blueprint of **everything required outside the frontend and backend application source code** to deploy, secure, run, test, and operate **DevSim** safely in production (DevSim Concept & Technical Report Sections 7–14).

---

## 1. Isolated Code Execution Sandboxes (Critical Requirement)

Because DevSim executes untrusted learner code and test suites (`BUG-101`, `Vitest`, `Pytest`, database queries), execution must sit completely outside the FastAPI server using a **dual execution tier**:

### Tier A — Client-Side WebContainers (Fast Node.js / TypeScript Tasks)
- **Technology**: `@webcontainer/api` (in-browser Node.js WASM runtime for frontend/TypeScript tickets like `NovaCart orders-api`).
- **Required Browser Security Headers** (configure on Vercel / CDN / reverse proxy for all routes running the lab):
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Embedder-Policy: require-corp`
- **Verification Safeguard**: Client-executed results give instant UI feedback, while final PR merge gating still posts the snapshot hash to a lightweight server verifier or signed deterministic check so browser devtools spoofing cannot bypass PR gates.

### Tier B — Ephemeral Isolated Server Runners (Backend, Python, SQL & Security Tasks)
- **Isolation Runtime**: **Firecracker microVMs** (e.g., E2B / Fly Machines) or hardened **gVisor (`runsc`)** containers inside a dedicated Kubernetes / Nomad / Cloud Run Worker pool isolated on a separate VPC subnet with no internal metadata access (`169.254.169.254` blocked).
- **Mandatory Container Hardening Constraints per Run**:
  - `--network none` (zero internet or internal service egress during test execution).
  - `--read-only` root filesystem with size-capped `/tmp` tmpfs (`64MB`, `noexec` where feasible).
  - `--cap-drop=ALL`, non-root UID (`65534:65534`), `no-new-privileges`.
  - Strict cgroup limits: `0.5–1.0 vCPU`, `512MB RAM`, `--pids-limit 64`, hard kill timeout `15–30s`.
  - Output truncation cap (`max 64KB` stdout/stderr) + instant container destruction post-run.
- **Worker Communication**: Backend pushes `{ job_id, snapshot_files_uri, repo_template_ref, hidden_grader_ref }` onto **Redis**; dedicated runner workers hydrate template + learner delta + hidden test suite in ephemeral storage and return signed JSON results (`exit_code`, `duration_ms`, `checks[]`, `log_uri`).

---

## 2. External Managed Services & Integrations

| Service | Purpose | Required Provisioning & Configuration |
| :--- | :--- | :--- |
| **PostgreSQL + Supabase** | Primary transactional DB + Auth (JWT / GitHub OAuth) | Enable **PgBouncer** pooling for FastAPI async workers, turn on **Row-Level Security (RLS)** on learner/cohort tables, automated daily point-in-time recovery (PITR) backups. |
| **Object Storage (S3 / R2 / Supabase Storage)** | Large repo bundles, PR patch blobs, runner terminal logs | Private bucket with signed short-lived URLs; lifecycle rule expiring ephemeral debug logs after 90 days. |
| **Redis (Upstash / Managed Redis)** | Job queue for runner & AI orchestration + rate-limit store | Enforce `maxmemory-policy noeviction` for job queue keys and separate DB/namespace for sliding-window API rate limits. |
| **Google Gemini API** | LLM backbone powering the 7 Specialized AI Agents | Provision API key in Cloud Secret Manager (never exposed to browser bundle). Configure per-model timeout (`20s`), JSON schema structured outputs, and daily spend caps/alerts. |
| **Git / GitHub App** | Optional real repository provisioning & PR export (Phase 2+) | Create a dedicated GitHub App with least-privilege permissions (`contents: write`, `pull_requests: write` scoped strictly to sandbox org repos), webhook signature verification (`X-Hub-Signature-256`). |
| **Billing (Stripe — Phase 2+)** | Student Pro subscriptions, University annual licenses, B2B hiring | Configure Checkout Sessions + idempotent `/webhooks/stripe` handler verifying `Stripe-Signature` for tier provisioning. |
| **Email / Notifications (Resend / Postmark)** | Auth verification, mentor session reminders, faculty digests | Verified DKIM/SPF sending domain; never include raw student source code in emails. |

---

## 3. Scenario Content Pack Infrastructure (Seed Repos & Hidden Graders)

Code isn't useful without curated **Scenario Packs** matching real brownfield engineering work:
- **Seed Repository (`novacart-orders-mvp`)**: Real multi-service starter codebase pinned to an immutable Git commit SHA, containing deliberate realistic bugs:
  1. `BUG-101` (`orders-api/src/services/pagination.ts`): Off-by-one pagination + missing `Math.floor` before `Math.max(1, ...)`.
  2. `BUG-102` (`checkout-service/webhook.ts`): Unhandled async promise rejection.
  3. `BUG-103` (`orders-api/src/queries/history.ts`): N+1 SQL query defect (plus lightweight ephemeral SQLite/Postgres fixture).
  4. `BUG-104` (`billing-worker/coupon.ts`): Missing payload validation bounds.
- **Separation of Test Suites**: Store `visible_tests/` inside the learner template and `hidden_grading_tests/` in a separate private runner layer merged read-only during evaluation so learners cannot mutate tests to pass.
- **Pack Manifest (`scenario.yaml`)**: Declares ticket metadata, `editable_paths`, `readonly_paths`, target `runner_image`, 4 progressive scripted fallback Socratic hints, Viva rubric prompts, and competency weight tags.

---

## 4. Environment Variables & Secrets Checklist (Zero Secrets in Repo)

| Variable Group | Variables Needed (Inject via Secret Manager / Platform Env) |
| :--- | :--- |
| **Database & Cache** | `DATABASE_URL` (pooled asyncpg URI), `DIRECT_DATABASE_URL` (Alembic migrations), `REDIS_URL` |
| **Authentication** | `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (server only), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| **AI Orchestrator** | `GEMINI_API_KEY`, `GEMINI_MODEL_MENTOR`, `GEMINI_MODEL_REVIEWER`, `AI_MAX_TOKENS_PER_DAY` |
| **Sandbox & Storage** | `RUNNER_SHARED_SECRET`, `RUNNER_IMAGE_TAG`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| **GitHub / Billing** | `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| **Telemetry** | `SENTRY_DSN_WEB`, `SENTRY_DSN_API`, `OTEL_EXPORTER_OTLP_ENDPOINT` |

---

## 5. Deployment Topology, Networking & CI/CD

```text
Internet ─▶ Cloudflare / Vercel Edge (HTTPS + COOP/COEP headers)
              ├─▶ Next.js Web Client + WebContainers (Browser)
              └─▶ API Gateway / Load Balancer (TLS, WAF, DDoS protection)
                    └─▶ FastAPI Service (Cloud Run / ECS / Fly.io)
                          ├─▶ Managed PostgreSQL (Supabase) + S3 Storage
                          ├─▶ Gemini API (Server-side outbound HTTPS only)
                          └─▶ Redis Queue ─▶ Isolated Runner Pool (VPC Private, --network none)
```

### Required GitHub Actions Pipelines (`.github/workflows/`)
1. **`ci-web.yml`**: ESLint, `tsc --noEmit`, Vitest unit/UI tests, Playwright E2E smoke test, bundle budget check.
2. **`ci-api.yml`**: `ruff` / `mypy` typecheck, Pytest API suite (with ephemeral Postgres + Redis service containers), Alembic migration dry-run check.
3. **`ci-runner-images.yml`**: Weekly rebuild of sandbox base images (`node:20-alpine`, `python:3.12-slim` pinned digests), Trivy vulnerability scan (`CRITICAL`/`HIGH` fail build), push to container registry (`GHCR`/`ECR`).
4. **`scenario-validate.yml`**: Automated CI check confirming every scenario's **seed commit fails expected tests** and **reference solution commit passes 100% of visible + hidden tests** inside the real sandbox container!

---

## 6. Security, Observability, Privacy & Compliance

- **Prompt Injection Defense**: Learners control `src/` files and PR text. Isolate learner buffers cleanly in tagged sections during Gemini calls, validate AI JSON responses strictly with Pydantic before rendering, and **HTML-escape / sanitize Markdown** in React (`react-markdown` without `dangerouslySetInnerHTML`) to prevent stored XSS in reviews or Q&A threads.
- **Anti-Abuse & Quotas**: Enforce per-IP/user throttling on `POST /runs`, `POST /agents/*`, and `POST /prs`; monitor container wall-clock minutes and Gemini token spend with automated circuit breakers.
- **Telemetry & Alerting**:
  - **Sentry** for frontend + FastAPI unhandled errors.
  - **OpenTelemetry + Grafana/Datadog** monitoring: sandbox queue wait latency (`p95 < 2s`), sandbox failure/OOM rate, Gemini `429`/timeout rate, DB connection saturation.
- **Institutional Privacy (FERPA / GDPR Readiness)**:
  - Collect minimal student identity data; separate simulated org artifacts from real institutional IDs where possible.
  - Implement user data export (`GET /users/me/export`) and hard deletion cascade (`DELETE /users/me`).
  - Document explicitly in Terms & Faculty dashboards that **AI-use signals never justify automated cheating penalties** without human review and Viva verification.

---

## 7. Operational Launch & Validation Checklist

1. **Pre-Launch**: Seed Postgres staging DB -> run `scenario-validate.yml` on `BUG-101`..`828` -> verify `--network none` & timeout kills (`while(true){}` terminated cleanly at `15s`) -> verify zero server env keys leak in Next.js client bundle (`grep` check).
2. **Pilot Cohort Validation (Report Section 4.4 & 12)**: Pilot `NovaCart Sprint 14` with ~20–50 CS students + 3–5 practicing engineers; calibrate the 8 proposed competency weights (`20/20/15/15/10/10/5/5`) against blind human engineering PR reviews before enabling any employer-facing readiness badges.
3. **Phased Scaling (Report Section 14)**: Open additional tracks (`Frontend`, `Data`, `AI/ML`, `DevOps`), enable University LMS (LTI / Canvas sync) cohorts, and add employer custom challenge templates only after runner autoscaling & cost-per-student telemetry stabilize.
