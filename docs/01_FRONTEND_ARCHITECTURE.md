# DevSim — Frontend Architecture & Implementation Guide

> Grounded directly in the live browser application under `src/two26/` (`http://localhost:4173/`) and aligned with **DevSim: AI-Powered Engineering Readiness and Virtual Internship Platform (Concept & Technical Report, Nov 2026)**.

---

## 1. Visual Identity & Design System

- **Tagline**: *"Don't just learn to code. Learn to engineer software."*
- **Color Palette (`src/two26/base.css`)**:
  - `--orange: #2e5e55` — Deep pine teal (primary headings, CTAs, curved marquee ribbon, active pills, stage borders, guardrails panel, footer).
  - `--sage: #5a8a7a` — Eucalyptus sage (secondary accents, footer decorative swirls, card contrast pairs).
  - `--pink: #8fb7a9` — Soft mint sage (hero section fill, `.ws-truth-bar`, active FAQ question fill, dark-mode badge contrast).
  - `--cream: #f3e7d3` — Warm cream parchment (main page background, workspace panes, marquee text, answer bubbles).
  - `--pill-beige: #d6c3a3` — Warm sand (borders, collapsed FAQ bubbles, showcase counter badge, deferred meter tracks).
  - `--ink: #0e0e0e` — High-contrast primary body ink.
  - Dark code studio slate (`workspace.css` / `workspace.js`): `#152522` editor canvas, `#1d322e` topbar, `#1b2f2b` check panel, `#162920` pass rows, `#2f1818` fail rows.
- **Typography**: `Antonio` (uppercase condensed display headlines/module titles), `Plus Jakarta Sans` (UI copy), `JetBrains Mono` (code editor, hashes, badges, counters).
- **Brand Mark**: Circular inline `<svg>` terminal prompt emblem (`>_` inside `#2E5E55` circle with `#F3E7D3` frame and `#8FB7A9` chevron), paired with an inline SVG `data:image/svg+xml` `<link rel="icon">` favicon.

---

## 2. File & Asset Inventory (`src/two26/`)

| File | Current Size | Responsibility |
| :--- | :---: | :--- |
| [index.html](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/index.html) | 355 lines | Semantic 8-band landing structure, inline SVG favicon/logos, `#scroll-progress-bar`, `#showcase-runway`, `#workspace-root`, modals, script load order. |
| [base.css](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/base.css) | 467 lines | CSS design tokens, `body { overflow-x: clip }`, fixed `.site-nav`, mobile `.ham-navbar`, Hero reveal keyframes (`heroLineRise`, `pillPop`, `heroIllusIn`), pointer parallax CSS vars. |
| [sections.css](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/sections.css) | 469 lines | Executive summary `.about-word` scroll illumination, marquee curve styles, sticky `.showcase-runway` / `.showcase-sticky`, `3:4` module grid hover overlays, `.ws-shell`, `.service-item.is-inview`. |
| [workspace.css](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/workspace.css) | 262 lines | 4-column Sprint Board grid, 3-pane Simulation Lab IDE (`248px / 1fr / 296px`), `.check-row` stagger animation, `.ws-pr-unlocked` pulse, `.accept-item.is-met`, animated `.readiness-fill` bars. |
| [bottom.css](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/bottom.css) | 364 lines | Stacked Guardrails deck (`#testimonials`), `bubblePop` FAQ chat bubbles, Footer layout, Architecture overlay drawer, accessible modal, responsive breakpoints (`980px`, `768px`), `prefers-reduced-motion`. |
| [data.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/data.js) | 335 lines | Seed codebase (`DEVSIM_SEED_FILES`), 4 NovaCart Sprint 14 tickets (`BUG-101/839/835/828`), `DEVSIM_COMPANY`, 8 proposed `DEVSIM_READINESS_WEIGHTS`, 6 `DEVSIM_MODULES`, 6 `DEVSIM_SHOWCASE_GALLERY` items, workflow, guardrails, FAQs, 4-stage hints, 7 AI roles, Viva & cohorts data. |
| [illustrations.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/illustrations.js) | 146 lines | Bespoke SVG generators: `getHeroEdgeLoopsSvg`, `getHeroIllustrationSvg`, `getSleepingCatSvg`, `getContactIllustrationSvg`, `getFooterSwirlsSvg`, plus fallback `getProjectArtworkDataUri`. |
| [domain.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/domain.js) | 310 lines | Pure client state & safety layer (`DEVSIM_STORAGE_KEY`, `CHECKER_VERSION = "static-ast-1.0.0"`), zero-`eval()` TS bracket/comment scanner (`stripTsCommentsAndCheckBalance`), deterministic 6-rule AST checker (`runStaticExerciseChecks`), `computeContentHash` (FNV-1a), `computeLineDiff`, `createStorageAdapter` with corrupt-JSON recovery. |
| [views.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/views.js) | 237 lines | Pure HTML renderers (`window.DevSimViews`): `renderAcceptanceHtml`, `renderSprintBoardHtml` (NovaCart Sprint 14 banner + columns), `renderPortfolioHtml` (`PR-101` diff + 8 weighted readiness bars + Viva prompts), and `renderP1TabHtml` (7 AI roles, Viva/Q&A, Cohorts & Stack). |
| [workspace.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/workspace.js) | 472 lines | Stateful workspace controller: 6-tab router, dirty buffer & stale run detection, `Save (Ctrl+S)` immutable snapshots, `150ms` animated `Run checks (Ctrl+R)`, `openSubmitPrModal` (idempotent `PR-101`), `openResetModal`, progressive Socratic hints, `window.activateWorkspaceTab(tabId)`. |
| [app.js](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/src/two26/app.js) | 431 lines | Landing choreography (`initAboutReveal`, continuous `#marquee-textpath`), sticky scroll-driven showcase scrub (`measureShowcase`, `updateShowcaseScroll`, `stepShowcase`), `IntersectionObserver` stage reveals, stacked guardrails navigation + `"NEXT →"` cursor, FAQ accordion, hero `pointermove` parallax, `#scroll-progress-bar`, and `.nav-pill.is-active` scroll spy. |
| `src/two26/assets/*.jpg` | 12 JPEGs | 6 unique `3:4` photos in **Workflow in Pictures** (`carousel-triage`, `carousel-debug`, `carousel-pair`, `carousel-dev`, `carousel-build`, `carousel-sync`) + 6 separate `3:4` studio photos in **Platform Modules** (`sim-lab`, `virtual-company`, `readiness-pr`, `multi-agent`, `viva-challenge`, `cohorts-stack`). |

---

## 3. Page Architecture, Scroll & Interaction Flow

1. **Global Chrome & Navigation**:
   - Fixed `#scroll-progress-bar` (`3.5px` high, `--orange`) scales from `0` to `1` over document scroll height.
   - `.site-nav` grid holds quick links (`BUG-101 Lab`, `Modules`, `FAQ` highlighting via `.nav-pill.is-active`), centered terminal `DEV SIM` home link, and `Enter Simulation ↗` CTA. Mobile viewports (`<=768px`) toggle full-screen `#ham-navbar`.
2. **Hero & Parallax (`#hero`)**:
   - Staggered `heroLineRise` typography (`LEARN TO ENGINEER / REAL SOFTWARE`), `heroIllusIn` entrance for `#842 BUG` + `DEV`/`SIM` engineers + `PR` card, and three clickable tilted buttons (`Virtual Software Company ↗`, `7 Specialized AI Roles ↗`, `NovaCart Sprint 14: BUG-101 ↗`) jumping via `window.activateWorkspaceTab`.
   - Desktop pointers (`hover: hover`) drive subtle CSS variable offsets (`--lx`, `--ly`, `--ix`, `--iy`, `--px`, `--py`) across edge loops, vector illustration, and pills.
3. **Executive Summary, Marquee & Scroll-Locked Gallery (`#about`)**:
   - `initAboutReveal()` splits `#about-reveal-text` into `.about-word` spans transitioning from `rgba(46, 94, 85, 0.56)` to `#0e0e0e` on scroll, flanked by non-overlapping clickable pills.
   - `#marquee-textpath` animates a 3× tiled workflow string smoothly across the curved `#2E5E55` path.
   - `#showcase-runway` uses `position: sticky` (`top: 84px`, enabled cleanly because `body` uses `overflow-x: clip` instead of `hidden`) so vertical scrolling pans `#showcase-slider` horizontally across all 6 workflow cards (`translate3d(-progress * maxScrollX, 0, 0)`) updating `#showcase-counter` (`01 / 06` → `06 / 06`) and `#showcase-bar-fill`, with `‹`/`›` step buttons (`stepShowcase`), before vertical scrolling enters `#work`.
4. **Platform Modules Grid (`#work`)**:
   - 3×2 responsive grid (`DEVSIM_MODULES`) with `3:4` photos (`object-position: center 20%` preserving faces), subtle image scale on hover, frosted dark-pine `.project-hover-cap` summary, and module cards clickable to jump directly into the corresponding workspace tab.
5. **Interactive Workspace (`#workspace`) — 6 Tabs**:
   - **Virtual Company (`NovaCart Engineering`)**: Sprint 14 (`Fix Critical Checkout and Order-Service Issues`), 4 columns (`Ready`, `In Investigation`, `Code Review / QA`, `Shipped`). Clicking `BUG-101` moves it to `In Investigation` and opens the Lab; P1 cards (`TICKET-839`, `TICKET-835`, `TICKET-828`) open preview modals.
   - **Simulation Lab (`BUG-101`)**: Left pane lists `src/services/pagination.ts` (editable), `src/services/pagination.test.ts` (read-only), `README.md` (read-only), `Code`/`Diff` toggle, and live `✓`/`○` Acceptance Criteria via `DevSimViews.renderAcceptanceHtml`. Center pane provides line-numbered monospace `<textarea>` / diff viewer and cascading `.check-row` outcomes (`runStaticExerciseChecks`). Right pane progressively unlocks 4 Socratic hint stages without altering learner code.
   - **Readiness & Portfolio (`PR-101`)**: Before submission, previews the 8 proposed competency weights (`20/20/15/15/10/10/5/5`) with animated `.readiness-fill` bars. Once checks run (`!isDirty()`), submitting `PR-101` moves `BUG-101` to `review`, renders the immutable diff, learner summary/reflection, coverage progress bars, and Section 4.6 Viva Challenge prompts.
   - **Multi-Agent AI (7)**: Filterable (`All`, `Planning`, `Mentoring`, `Review`) across all 7 specialized AI roles (`AI Project Manager` through `AI Career Evaluator`), logging simulated advisory quotes on click.
   - **Viva & Peer Q&A**: Track-filtered (`All`, `Backend`, `Testing`, `Systems`) Viva challenge prompts plus safe `escHtml()` local post composer.
   - **Cohorts & Stack**: Synthetic `DEMO-STU-01..04` cohort table paired with the Section 7 target architecture stack card.
6. **Workflow, Guardrails, FAQ & Overlays (`#services`, `#testimonials`, `#faq`, Footer)**:
   - `#services`: Animated dashed SVG `#services-winding-path` synchronized with scroll, `IntersectionObserver` `.is-inview` card reveals, click-to-jump stages.
   - `#testimonials`: Keyboard/click card stack for methodology safeguards + floating `"NEXT →"` cursor.
   - `#faq`: Expandable Q&A chat (`DEVSIM_FAQS`) with `bubblePop` animation and `DS` avatars.
   - Footer & `#contact-overlay`: Open-drawer target architecture & 5-phase roadmap spec.

---

## 4. Production Migration Notes (Current Browser Sim → Target Stack)

| Layer | Current Phase 1 Prototype (`src/two26/`) | Target Production Frontend (Report Section 7) |
| :--- | :--- | :--- |
| Framework | Zero-build Vanilla HTML5/CSS/JS IIFE modules | **Next.js + TypeScript** (App Router, SSR/CSR split) |
| Styling & Motion | Custom CSS tokens + RAF/IO + CSS keyframes | **Tailwind CSS + shadcn/ui + Framer Motion** |
| Code Editor | Line-numbered `<textarea>` + `computeLineDiff` | **Monaco Editor** (multi-file tabs, LSP diagnostics, inline PR comments) |
| State & Auth | `localStorage` (`devsim_phase1_workspace`) | **Supabase Auth JWT** + TanStack Query / REST + SSE job streaming |
| Charts & Readiness | CSS progress bars (`readiness-fill`) | **Recharts** radar/trend graphs + criterion-referenced evidence drawers |
| Execution & Checks | Client static AST checks (`runStaticExerciseChecks`) | **WebContainers** (Node/Vitest) & Backend Isolated Container Runner API |

To upgrade cleanly without rewriting product logic: keep the UI contract inside `views.js` / `workspace.js` (tabs, dirty/stale snapshot invariants, idempotent PR gate, 8-competency breakdown, 7 AI roles, Viva gate) and replace `createStorageAdapter()` + `runStaticExerciseChecks()` calls with typed API client calls defined in [02_BACKEND_GENERATION_SPEC.md](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/docs/02_BACKEND_GENERATION_SPEC.md).
