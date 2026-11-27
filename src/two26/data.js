// DevSim Phase 1 PRD Data & Deterministic Fixtures (All records flagged isDemoData: true)

  const DEVSIM_SEED_FILES = {
  "src/services/pagination.ts": `// src/services/pagination.ts — Editable file (BUG-101)
export interface PaginationResult {
  safePage: number;
  offset: number;
  limit: number;
}

export function calculatePaginationOffset(page: number, pageSize: number): PaginationResult {
  // BUG 1: Does not floor fractional pages before clamping.
  // BUG 2: Does not clamp page values below 1.
  // BUG 3: Multiplies 1-indexed page directly instead of (safePage - 1) * pageSize.
  const offset = page * pageSize;
  return { safePage: page, offset, limit: pageSize };
}`,
  "src/routes/ordersController.ts": `// src/routes/ordersController.ts — Read-only API route handler (call path for BUG-101)
import { calculatePaginationOffset } from "../services/pagination";

export function listOrdersHandler(rawPage: number, rawSize: number, ordersDb: string[]) {
  // Calls calculatePaginationOffset directly from query parameters
  const { safePage, offset, limit } = calculatePaginationOffset(rawPage, rawSize);
  const items = ordersDb.slice(offset, offset + limit);
  return { status: 200, meta: { safePage, offset, limit, total: ordersDb.length }, items };
}`,
  "src/services/pagination.test.ts": `// src/services/pagination.test.ts — Read-only test suite
describe("BUG-101: calculatePaginationOffset", () => {
  it("normalizes fractional pages by flooring before lower-bound clamp", () => {
    expect(calculatePaginationOffset(2.9, 10)).toEqual({ safePage: 2, offset: 10, limit: 10 });
  });
  it("clamps page 0 and negative values safely to page 1", () => {
    expect(calculatePaginationOffset(0, 10)).toEqual({ safePage: 1, offset: 0, limit: 10 });
    expect(calculatePaginationOffset(-3, 10)).toEqual({ safePage: 1, offset: 0, limit: 10 });
  });
  it("computes 1-indexed offset = (safePage - 1) * pageSize", () => {
    expect(calculatePaginationOffset(1, 10).offset).toBe(0);
    expect(calculatePaginationOffset(2, 10).offset).toBe(10);
  });
});`,
  "README.md": `# BUG-101: Correct pagination offset and page bounds

## Problem Statement
A service endpoint calculates the wrong offset for later pages and does not clamp page values below the first page.

## Acceptance Criteria
1. Page numbers normalize to an integer of at least 1 (floor before lower-bound clamp).
2. Offset for a normalized page is (safePage - 1) * pageSize.
3. Page 1 produces offset 0; Page 2 produces offset pageSize.
4. Page 0 and negative values normalize to page 1.

## Brownfield Code Lab Notice
- Static structural checks — untrusted source code is never executed.
- All snapshots, tests, PRs, and Viva checks sync cleanly with FastAPI & SQLite.`,
};

const DEVSIM_TICKETS = [
  {
    id: "BUG-101",
    title: "Correct pagination offset and page bounds",
    service: "orders-api",
    priority: "P0",
    storyPoints: 5,
    status: "ready",
    supported: true,
    isDemoData: true,
    source: "seed",
    failingCheckPreview: "5 / 6 static checks failing (seed)",
    description:
      "A service endpoint calculates the wrong offset for later pages and does not clamp page values below the first page. Edit src/services/pagination.ts and verify with static checks.",
    acceptanceCriteria: [
      "Page numbers normalize to an integer of at least 1 (floor before lower-bound clamp)",
      "Offset for a normalized page is (safePage - 1) * pageSize",
      "Page 1 produces offset 0; Page 2 produces offset pageSize",
      "Page 0 and negative values normalize to page 1",
    ],
    targetEvidenceDimensions: ["Problem Solving", "Debugging", "Code Quality", "Testing"],
  },
  {
    id: "BUG-102",
    title: "Handle rejected promise in checkout payment webhook",
    service: "checkout-service",
    priority: "P1",
    storyPoints: 3,
    status: "ready",
    supported: false,
    isDemoData: true,
    source: "seed",
    failingCheckPreview: "Preview only",
    description: "Seeded brownfield defect (read-only preview). Demonstrates unhandled async errors in checkout workflows.",
    acceptanceCriteria: ["Catch rejected gateway promises, log correlation ID, and return HTTP 502 cleanly"],
    targetEvidenceDimensions: ["Debugging", "System Design"],
  },
  {
    id: "BUG-103",
    title: "Optimize N+1 database query in customer order history",
    service: "orders-api",
    priority: "P1",
    storyPoints: 3,
    status: "investigating",
    supported: false,
    isDemoData: true,
    source: "seed",
    failingCheckPreview: "Preview only",
    description: "Seeded brownfield defect (read-only preview). Demonstrates inefficient DB access under checkout load.",
    acceptanceCriteria: ["Batch order item lookups with a single indexed join query"],
    targetEvidenceDimensions: ["System Design", "Code Quality"],
  },
  {
    id: "BUG-104",
    title: "Close validation gap on negative coupon discount payloads",
    service: "billing-worker",
    priority: "P2",
    storyPoints: 2,
    status: "review",
    supported: false,
    isDemoData: true,
    source: "seed",
    failingCheckPreview: "Preview only",
    description: "Seeded brownfield defect (read-only preview). Illustrates defensive engineering and edge-case testing.",
    acceptanceCriteria: ["Reject negative discount amounts and out-of-range percentage bounds at boundary"],
    targetEvidenceDimensions: ["Security", "Testing"],
  },
];

const DEVSIM_COMPANY = {
  org: "NovaCart Engineering",
  role: "Junior Backend Engineer (Virtual Internship)",
  sprint: "Sprint 14: Fix Critical Checkout and Order-Service Issues",
  tracks: ["Backend", "Full-Stack", "Frontend", "AI/ML", "Data", "DevOps"],
};

const DEVSIM_READINESS_WEIGHTS = [
  { dimension: "Problem solving", measures: "Understanding and solving unfamiliar brownfield tasks", weight: "20%", taskEvidence: "Observed on BUG-101 triage & fix" },
  { dimension: "Debugging", measures: "Root-cause investigation and defect resolution", weight: "20%", taskEvidence: "Observed via static reproduction & logs" },
  { dimension: "Code quality", measures: "Readability, maintainability, and structure", weight: "15%", taskEvidence: "Observed via snapshot diff & guard clauses" },
  { dimension: "Testing", measures: "Test design, edge cases, and regression prevention", weight: "15%", taskEvidence: "Observed via 6 edge-case checks (Vitest baseline)" },
  { dimension: "System design", measures: "Components and architectural trade-offs", weight: "10%", taskEvidence: "Deferred — cover BUG-102/103 in sprint" },
  { dimension: "Git and collaboration", measures: "Branches, commits, pull requests, and review workflow", weight: "10%", taskEvidence: "Observed via immutable PR-101" },
  { dimension: "Security", measures: "Awareness of common application vulnerabilities", weight: "5%", taskEvidence: "Deferred — cover validation task BUG-104" },
  { dimension: "AI fluency", measures: "Using and critically verifying AI assistance", weight: "5%", taskEvidence: "Observed via Socratic guidance & Viva check" },
];

const DEVSIM_MODULES = [
  {
    id: "lab",
    tab: "lab",
    title: "BROWNFIELD CODE LAB",
    category: "4.2 • Bug Investigation IDE",
    bg: "#8FB7A9",
    accent: "#2E5E55",
    altBg: "#152522",
    image: "/two26/assets/sim-lab.jpg",
    summary:
      "Inspect orders-api files, patch controlled defects like pagination & boundary clamping, capture snapshots, and inspect Git diffs.",
  },
  {
    id: "sprint",
    tab: "sprint",
    title: "VIRTUAL COMPANY",
    category: "4.1 • Sprints & Tracks",
    bg: "#2E5E55",
    accent: "#F3E7D3",
    altBg: "#D6C3A3",
    image: "/two26/assets/virtual-company.jpg",
    summary:
      "Join NovaCart Engineering in Sprint 14 ('Fix Critical Checkout and Order-Service Issues') across Ready, Investigation, Review, and Shipped.",
  },
  {
    id: "portfolio",
    tab: "portfolio",
    title: "READINESS & PR",
    category: "4.4–4.5 • Weighted Portfolio",
    bg: "#D6C3A3",
    accent: "#2E5E55",
    altBg: "#2E5E55",
    image: "/two26/assets/readiness-pr.jpg",
    summary:
      "Translates completed PRs (PR-101), diffs, and reflections into observable competency evidence across all 8 proposed readiness weights.",
  },
  {
    id: "mentors",
    tab: "mentors",
    title: "MULTI-AGENT AI",
    category: "4.3 • 7 Specialized Roles",
    bg: "#5A8A7A",
    accent: "#F3E7D3",
    altBg: "#152522",
    image: "/two26/assets/multi-agent.jpg",
    summary:
      "Seven coordinated roles (PM, Mentor, Debugging Assistant, Senior Reviewer, QA, Security Reviewer, Career Evaluator) using Socratic prompts.",
  },
  {
    id: "community",
    tab: "community",
    title: "VIVA & PEER Q&A",
    category: "4.6 • Comprehension Gate",
    bg: "#152522",
    accent: "#8FB7A9",
    altBg: "#8FB7A9",
    image: "/two26/assets/viva-challenge.jpg",
    summary:
      "Post-submission Independent Engineering Challenge checks learners explain implementation choices rather than pasting blind AI solutions.",
  },
  {
    id: "faculty",
    tab: "faculty",
    title: "COHORTS & STACK",
    category: "7–11 • University & B2B",
    bg: "#F3E7D3",
    accent: "#2E5E55",
    altBg: "#2E5E55",
    image: "/two26/assets/cohorts-stack.jpg",
    summary:
      "Supports students, university virtual engineering labs, and employer assessments built over Next.js, FastAPI, PostgreSQL, and isolated runners.",
  },
];

const DEVSIM_SHOWCASE_GALLERY = [
  { id: "g1", tab: "sprint", step: "01", caption: "Sprint Backlog Triage", desc: "Move BUG-101 from Ready into In Progress on the Kanban board", image: "/two26/assets/carousel-triage.jpg" },
  { id: "g2", tab: "lab", step: "02", caption: "Brownfield Code Debug", desc: "Inspect source files & trace failing pagination edge cases", image: "/two26/assets/carousel-debug.jpg" },
  { id: "g3", tab: "mentors", step: "03", caption: "AI Socratic Mentor", desc: "Consult specialized AI mentors for hints without copy-paste fixes", image: "/two26/assets/carousel-pair.jpg" },
  { id: "g4", tab: "lab", step: "04", caption: "Deterministic Tests (6/6)", desc: "Save snapshots & pass automated unit checks cleanly", image: "/two26/assets/carousel-dev.jpg" },
  { id: "g5", tab: "portfolio", step: "05", caption: "Pull Request & Review", desc: "Open PR-101 with diffs & resolve Senior/Security review notes", image: "/two26/assets/carousel-build.jpg" },
  { id: "g6", tab: "community", step: "06", caption: "Viva & Readiness Portfolio", desc: "Defend logic in Viva to unlock weighted competency scores", image: "/two26/assets/carousel-sync.jpg" },
];

const DEVSIM_WORKFLOW = [
  { title: "1. Virtual Team", desc: "Join simulated NovaCart Engineering, choose a role track, and receive Sprint 14: Fix Critical Checkout & Order-Service Issues.", align: "left" },
  { title: "2. Bug Triage", desc: "Select BUG-101, inspect story points and acceptance criteria, and move the task into Investigation.", align: "right" },
  { title: "3. Brownfield Code", desc: "Navigate existing orders-api files, pagination specs, and seed failure notes rather than writing toy scripts from scratch.", align: "left" },
  { title: "4. Debug & Fix", desc: "Edit calculatePaginationOffset(), inspect logs/diff, and capture a versioned workspace snapshot with SHA-256 hash.", align: "right" },
  { title: "5. Tests & Mentor", desc: "Run deterministic static checks alongside 4-stage Socratic hints—teaching learners to verify code instead of guessing.", align: "left" },
  { title: "6. PR Review", desc: "Submit pull request PR-101 with technical summary and reflection for structured AI/automated review.", align: "right" },
  { title: "7. Readiness & Viva", desc: "Update the 8-dimension competency portfolio and answer Independent Engineering Challenge prompts to prove mastery.", align: "center" },
];

const DEVSIM_GUARDRAILS = [
  {
    quote: "Deterministic checks are primary; AI feedback is strictly advisory",
    author: "Verification First",
    role: "Report Sections 4.3 & 7.2",
    body: "Static structural checks and reproducible tests remain the authoritative pass/fail gate. Specialized AI agents act as Socratic mentors and reviewers—never blindly overwriting code or gating truth on unverified opinions.",
  },
  {
    quote: "Show competency evidence, proposed weights, and clear caveats—never over-score",
    author: "Evidence Over Single Numbers",
    role: "Report Sections 4.4 & 13",
    body: "The 8 proposed competency weights (20% Problem Solving, 20% Debugging, 15% Code Quality, 15% Testing, 10% System Design, 10% Git, 5% Security, 5% AI Fluency) are a transparent initial framework to validate—not an unchecked employability prediction.",
  },
  {
    quote: "Never execute untrusted learner code inside the main server",
    author: "Isolated Execution & SecOps",
    role: "Report Sections 7.2 & 13",
    body: "Target architecture pairs Next.js + Monaco with WebContainers or isolated runners (timeouts, quotas, restricted network) and server-side secrets. This browser simulation inspects code statically without eval() or Function().",
  },
  {
    quote: "Prove comprehension via an Independent Engineering Challenge",
    author: "Anti-Outsourcing Design",
    role: "Report Sections 1.1 & 4.6",
    body: "Unstructured AI use hurts independent reasoning. After PR submission, DevSim tests whether learners can defend edge cases and trade-offs—and explicitly never treats telemetry alone as proof of misconduct.",
  },
  {
    quote: "Ship one complete brownfield e-commerce sprint before multi-domain expansion",
    author: "MVP Scope Discipline",
    role: "Report Sections 9 & 14",
    body: "Phase 1 focuses vertically on one seeded Checkout & Order-Service sprint from ticket triage to portfolio evidence, creating a validated base before expanding to university cohorts, recruiter assessments, and AI/ML or DevOps tracks.",
  },
];

const DEVSIM_FAQS = [
  {
    q: "What problem is DevSim built to solve?",
    a: "CS graduates often excel at theory and isolated greenfield exercises yet struggle with brownfield engineering: unfamiliar repos, ambiguous specs, debugging logs, Git pull requests, edge-case testing, and verifying AI-generated code.",
  },
  {
    q: "How does the Virtual Software Company work?",
    a: "Learners enter a simulated engineering organization, pick a career track (Backend, Full-Stack, Frontend, AI/ML, Data, DevOps), and join a sprint such as 'Fix Critical Checkout and Order-Service Issues'.",
  },
  {
    q: "What happens inside the Example E-Commerce Hackathon Scenario?",
    a: "Learners investigate a seeded checkout & order-service repo containing realistic bugs: an off-by-one pagination defect (BUG-101 interactive), unhandled promise rejections (BUG-102), N+1 queries (BUG-103), and validation gaps (BUG-104).",
  },
  {
    q: "What are the 7 specialized AI engineering roles?",
    a: "DevSim orchestrates an AI Project Manager, AI Technical Mentor (Socratic), AI Debugging Assistant, AI Senior Engineer / Reviewer, AI QA Engineer, AI Security Reviewer, and AI Career Evaluator.",
  },
  {
    q: "How are the 8 Engineering Readiness competencies weighted?",
    a: "Proposed weights are: Problem Solving 20%, Debugging 20%, Code Quality 15%, Testing 15%, System Design 10%, Git & Collaboration 10%, Security 5%, and AI Fluency 5%—treated as an initial proposal alongside concrete task evidence.",
  },
  {
    q: "What does the Independent Engineering Challenge verify?",
    a: "Post-submission verification prompts ask learners to justify key fixes, edge cases, and variations so completion reflects real understanding. Telemetry alone is never used as proof of misconduct.",
  },
  {
    q: "What is the recommended production technical stack?",
    a: "Next.js + TypeScript, Tailwind + shadcn/ui, Framer Motion, Monaco Editor, FastAPI backend, PostgreSQL / Supabase, Gemini API orchestration, WebContainers / isolated runners, Vitest / Pytest, Git & GitHub API, and Recharts.",
  },
  {
    q: "How does this browser prototype execute BUG-101 checks safely?",
    a: "Never executes learner code inside the app runtime or uses eval(). DevSim runs deterministic static structural checks and stores versioned snapshots cleanly on the backend & browser.",
  },
  {
    q: "What core System Design concepts does DevSim teach?",
    a: "The interactive System Design Studio covers Latency vs Throughput, Load Balancing & Consistent Hashing, Cache-Aside & Stampede Protection (singleflight), Database Indexing & N+1 elimination (BUG-103), Offset vs Keyset Pagination, CAP Theorem & Read Replicas, Rate Limiting, and Idempotency + Outbox + Dead-Letter Queues (BUG-102), paired with a live Scale Estimator and Readiness rubric scoring.",
  },
  {
    q: "Who are DevSim's three primary stakeholders and business models?",
    a: "Students (freemium & paid subscriptions for simulations/portfolios), Universities (annual institutional licensing for virtual labs and cohort insights), and Employers (B2B structured candidate assessments).",
  },
  {
    q: "What is the 5-phase expansion roadmap?",
    a: "Phase 1 MVP (single track + checkout sprint) -> Phase 2 Learning Platform -> Phase 3 Institutional University Product -> Phase 4 Employer & Recruiter Ecosystem -> Phase 5 Multi-Domain (AI/ML, Data, Security, DevOps).",
  },
];

const DEVSIM_HINTS = [
  "Stage 1 (AI Debugging Assistant): When page = 1 and pageSize = 10, the starter formula returns offset = 10 instead of 0. What 0-based index should Page 1 start from?",
  "Stage 2 (AI Technical Mentor): Before clamping, what happens to fractional values like 2.9 or -0.5 if you clamp before flooring vs calling Math.floor(page) first?",
  "Stage 3 (AI Technical Mentor): Bind your integer-normalized, clamped result into safePage (at least 1) and shift by -1 before multiplying by pageSize.",
  "Stage 4 (AI QA Checklist): Return { safePage, offset, limit: pageSize }, run checks to reach 6/6, and test negative fractions in API Simulator before submitting PR-101.",
];

const DEVSIM_SAMPLE_ORDERS = Array.from({ length: 24 }, (_, idx) => {
  const n = 1001 + idx;
  const statuses = ["delivered", "shipped", "processing", "paid"];
  return {
    id: `ORD-${n}`,
    customer: `cust-${20 + idx}`,
    total: `$${(28 + idx * 7.5).toFixed(2)}`,
    status: statuses[idx % statuses.length],
  };
});

const DEVSIM_INCIDENT_META = {
  id: "INC-2026-1402",
  severity: "SEV-2 / P0",
  endpoint: "GET /api/orders?page={page}&pageSize={limit}",
  observed: "Requesting page=1 skips the first 10 orders; page=-3 passes negative offset -30 into Array.slice(), leaking tail records.",
  expected: "Floor fractional page inputs first, clamp safePage >= 1, and slice from (safePage - 1) * pageSize.",
  reproSteps: [
    "Open src/routes/ordersController.ts to trace how listOrdersHandler calls calculatePaginationOffset.",
    "Run GET /api/orders?page=2.9&pageSize=10 in the API Simulator tab below.",
    "Observe raw offset = 29 returning the wrong slice instead of normalized page 2 (offset 10).",
  ],
};

const DEVSIM_SEED_LOGS = [
  { ts: "14:02:11.094Z", level: "ERROR", reqId: "req_9a04", msg: "GET /api/orders?page=-3&pageSize=10 -> offset=-30 (NEGATIVE_SLICE leaked tail ORD-1001..1004)" },
  { ts: "14:02:14.412Z", level: "WARN", reqId: "req_8f2a", msg: "GET /api/orders?page=2.9&pageSize=10 -> non-integer offset=29 skipped page 2 window" },
  { ts: "14:02:18.105Z", level: "ERROR", reqId: "req_4d71", msg: "GET /api/orders?page=0&pageSize=10 -> returned offset=0 ONLY accidentally with safePage=0 (spec violation)" },
  { ts: "14:02:23.620Z", level: "INFO", reqId: "req_7c19", msg: "GET /api/orders?page=1&pageSize=10 -> offset=10 masked first 10 customer orders (OFF_BY_ONE)" },
  { ts: "14:02:30.008Z", level: "INFO", reqId: "req_1e55", msg: "Worker health ok • orders-api awaiting BUG-101 fix on src/services/pagination.ts" },
];

const DEVSIM_P1_DATA = {
  mentors: [
    { id: "ai_project_manager", name: "AI Project Manager", kind: "Orchestration & Sprint", group: "Planning", specialties: ["Sprint Scope", "Acceptance Criteria"], note: "Clarifies Sprint 14 context, priority, and task definition of done." },
    { id: "ai_technical_mentor", name: "AI Technical Mentor", kind: "Socratic Coaching", group: "Mentoring", specialties: ["Problem Solving", "Reasoning"], note: "Guides via targeted Socratic questions and evidence hints without handing out copy-paste fixes." },
    { id: "ai_debugging_assistant", name: "AI Debugging Assistant", kind: "Diagnostics & Logs", group: "Mentoring", specialties: ["Debugging", "Root Cause"], note: "Interprets stack traces, failing pagination edge cases, and unexpected runtime offsets." },
    { id: "ai_senior_reviewer", name: "AI Senior Engineer / Reviewer", kind: "Code & PR Review", group: "Review", specialties: ["Code Quality", "Maintainability"], note: "Evaluates PR diffs on PR-101 for clarity, boundary guards, and minimal blast radius." },
    { id: "ai_qa_engineer", name: "AI QA Engineer", kind: "Edge Cases & Tests", group: "Review", specialties: ["Testing", "Regression"], note: "Surfaces fractional, zero, and negative page edge cases to pair with Vitest assertions." },
    { id: "ai_security_reviewer", name: "AI Security Reviewer", kind: "Risk & Validation", group: "Review", specialties: ["Security", "Bounds Safety"], note: "Flags missing input bounds, unsafe coercion, and resource risks across services." },
    { id: "ai_career_evaluator", name: "AI Career Evaluator", kind: "Readiness Synthesis", group: "Planning", specialties: ["Portfolio", "Competency Weights"], note: "Summarizes demonstrated evidence and next recommended brownfield sprint tasks." },
  ],
  community: [
    { id: "c1", track: "Backend", author: "AI Technical Mentor (Scripted)", title: "Viva Prompt 1: Why floor fractional page inputs before lower-bound clamping?", body: "If page = 0.8 or -0.5, flooring first guarantees integer normalization (0 or -1) before Math.max(1, ...) lifts both cleanly to page 1.", source: "seed" },
    { id: "c2", track: "Testing", author: "AI QA Engineer (Scripted)", title: "Viva Prompt 2: How do deterministic checks pair with AI code review?", body: "Automated tests verify objective pass/fail invariants; AI feedback remains advisory on style, structure, and edge-case thinking.", source: "seed" },
    { id: "c3", track: "Systems", author: "Demo Learner Note", title: "Next sprint targets after BUG-101", body: "Once off-by-one pagination is verified, inspect unhandled promise rejection in checkout-service (BUG-102) and N+1 SQL in orders-api (BUG-103).", source: "seed" },
  ],
  faculty: [
    { id: "DEMO-STU-01", cohort: "CS-301 Software Eng (Sample)", completedDemoPr: "BUG-101 Investigating", focusDimension: "Debugging (20%)" },
    { id: "DEMO-STU-02", cohort: "CS-301 Software Eng (Sample)", completedDemoPr: "PR-101 Reviewed", focusDimension: "Testing (15%)" },
    { id: "DEMO-STU-03", cohort: "Employer Assessment (Sample)", completedDemoPr: "Viva Challenge Ready", focusDimension: "Code Quality (15%)" },
    { id: "DEMO-STU-04", cohort: "CS-301 Software Eng (Sample)", completedDemoPr: "PR-101 Submitted", focusDimension: "Problem Solving (20%)" },
  ],
};
