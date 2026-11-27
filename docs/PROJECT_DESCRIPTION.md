# DevSim — Project Description

## 1. Problem Statement
Computer science graduates and self-taught learners often perform well on isolated greenfield coding puzzles yet struggle when stepping into real-world software engineering teams. Industry work requires skills rarely exercised by toy algorithmic problems:

- Reading and navigating unfamiliar **brownfield multi-file repositories**
- Investigating defects across logs, edge cases, and service boundaries
- Writing defensive fixes paired with edge-case test verification
- Submitting structured Pull Requests, resolving Senior/Security review comments, and defending engineering trade-offs
- Using AI coding assistants critically rather than pasting unverified solutions

## 2. Solution Overview
**DevSim** bridges the academic-to-industry gap through an **AI-Powered Virtual Software Company and Engineering Readiness Platform**. Learners onboard into **NovaCart Engineering (`Sprint 14`)**, troubleshoot brownfield defects inside an interactive **Code Lab IDE**, collaborate with **7 specialized AI roles**, verify comprehension through an **Independent Engineering Viva**, and build an **evidence-backed Readiness Portfolio** calibrated across **8 core competencies**.

---

## 3. Core Platform Experience & End-to-End Flow

1. **Simulated Company Onboarding (`Virtual Company`)**
   - Learners choose a career track (`Backend`, `Full-Stack`, `Frontend`, `AI/ML`, `Data`, `DevOps`) and join *Sprint 14: Fix Critical Checkout and Order-Service Issues*.
   - Sprint tickets (`BUG-101` interactive, plus `BUG-102`, `BUG-103`, `BUG-104` previews and custom Employer challenges) move across `Ready → In Investigation → Code Review / QA → Shipped`.

2. **Brownfield Investigation (`Code Lab — BUG-101`)**
   - Inspects editable source (`src/services/pagination.ts`) alongside read-only unit test specs (`src/services/pagination.test.ts`) and ticket documentation (`README.md`).
   - Captures versioned workspace snapshots with SHA-256 integrity hashes (`v1`, `v2`, ...) and line-by-line Git diffs.
   - Features an **Interactive Input Probe** and **Deterministic Static AST Checker** enforcing 6 edge-case invariants (`Math.floor` before clamping, `Math.max(1, ...)`, `(safePage - 1) * pageSize`, and read-only path protection) without ever executing untrusted learner code in-process.

3. **Pull Request & Advisory AI Review (`PR-101`)**
   - Enforces stale-snapshot prevention: PR submission is blocked (`HTTP 409`) unless checks pass on the exact current snapshot hash.
   - Generates structured AI reviews from `AI Senior Engineer / Reviewer` and `AI Security Reviewer` that learners inspect and resolve.

4. **Independent Engineering Challenge (Viva Gate)**
   - Before `BUG-101` ships, learners answer targeted conceptual prompts (e.g., why fractional pages must be floored prior to lower-bound clamping, and what breaks when negative offsets hit array slicing).
   - Evaluates comprehension rather than relying on punitive heuristics or raw telemetry alone.

5. **Weighted Readiness & Multi-Stakeholder Ecosystem**
   - **8 Proposed Competency Weights**: Problem Solving (`20%`), Debugging (`20%`), Code Quality (`15%`), Testing (`15%`), System Design (`10%`), Git & Collaboration (`10%`), Security (`5%`), AI Fluency (`5%`). Observed score is computed strictly across evidenced dimensions, reporting unassessed areas honestly.
   - **7 Specialized AI Agents**: `AI Project Manager`, `AI Technical Mentor` (Socratic mode), `AI Debugging Assistant`, `AI Senior Engineer / Reviewer`, `AI QA Engineer`, `AI Security Reviewer`, and `AI Career Evaluator`.
   - **3 Stakeholder Views (RBAC)**: `Students` (interactive sprint + shareable public portfolio link), `Faculty` (privacy-respecting anonymized cohort analytics), and `Employers` (publish custom B2B engineering assessment tickets directly onto the sprint board).

---

## 4. Production Roadmap (Phases 1–5)
- **Phase 1 (Current Prototype & FastAPI Stack)**: Complete brownfield e-commerce sprint (`BUG-101` → `PR-101` → Viva → Portfolio) with FastAPI + SQLite persistence, static AST checking, and interactive UI.
- **Phase 2 (Learning Platform)**: Expanded scenario library, multi-bug debugging packs, and WebContainers / isolated execution runners.
- **Phase 3 (University Product)**: Institutional cohort provisioning, LMS integration, and instructor readiness insights.
- **Phase 4 (Employer B2B Ecosystem)**: Standardized candidate assessments and verified portfolio verification links.
- **Phase 5 (Multi-Domain Expansion)**: Track specialization across AI/ML, Data Engineering, Cloud Security, and DevOps incidents.
