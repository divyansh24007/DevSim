// Pure Workspace Views (Sprint Board, Live Portfolio/Viva, 7 AI Agents, Q&A & Cohorts RBAC)

window.DevSimViews = (function () {
  function statusLabel(status) {
    if (status === "ready") return "Ready";
    if (status === "investigating") return "In Investigation";
    if (status === "review") return "Code Review / QA";
    return "Shipped";
  }

  function renderAcceptanceHtml(criteria, run) {
    const map = {};
    (run && run.checks ? run.checks : []).forEach((c) => { map[c.id] = c.status === "passed"; });
    const ruleIds = ["normalizes_page_to_integer", "uses_one_based_page_offset", "advances_page_two_by_page_size", "clamps_page_to_minimum_one"];
    return `<ul class="accept-list">${criteria
      .map((text, i) => {
        const met = run && run.status !== "error" && Boolean(map[ruleIds[i]]);
        return `<li class="accept-item ${met ? "is-met" : ""}"><span aria-hidden="true">${met ? "✓" : "○"}</span><span>${escHtml(text)}</span></li>`;
      })
      .join("")}</ul>`;
  }

  function renderStepperHtml(ws, run) {
    const t = ws.tickets.find((x) => x.id === "BUG-101") || { status: "ready" };
    const viva = (ws.portfolio && ws.portfolio.latest_viva) || ws.latestViva;
    const step1Done = t.status !== "ready";
    const step2Done = Boolean(run && run.status === "passed");
    const step3Done = Boolean(ws.submittedPr);
    const step4Done = Boolean(viva && viva.comprehension_status === "verified");
    const steps = [
      { label: "1. Triage", done: step1Done, current: !step1Done },
      { label: "2. 6/6 Checks", done: step2Done, current: step1Done && !step2Done },
      { label: "3. Submit PR", done: step3Done, current: step2Done && !step3Done },
      { label: "4. Viva & Ship", done: step4Done, current: step3Done && !step4Done },
    ];
    return `<div class="ws-stepper" aria-label="Sprint progress">${steps
      .map((s) => `<span class="ws-step-chip ${s.done ? "is-done" : s.current ? "is-current" : ""}">${s.done ? "✓ " : ""}${s.label}</span>`)
      .join("")}</div>`;
  }

  function renderProbeResultHtml(buffer, rawPage, rawSize) {
    const res = simulatePaginationProbe(buffer, rawPage, rawSize);
    if (!res.ok) {
      return `<div style="padding:8px 10px;border-radius:8px;background:#3a1616;color:#ffd0d0;font-size:11.5px;">${escHtml(res.reason)}</div>`;
    }
    const orders = typeof DEVSIM_SAMPLE_ORDERS !== "undefined" ? DEVSIM_SAMPLE_ORDERS : [];
    const sliceOrders = (off, lim) => {
      if (!orders.length) return [];
      const arr = orders.slice(off, off + lim);
      return arr.map((o) => o.id);
    };
    const actIds = sliceOrders(res.actual.offset, res.actual.limit);
    const expIds = sliceOrders(res.expected.offset, res.expected.limit);
    const sliceLabel = (ids, off) => (ids.length ? `${ids[0]} .. ${ids[ids.length - 1]} (${ids.length})` : off >= orders.length ? `Out of bounds (offset ${off})` : "[]");
    const stepChip = (k, v, good) => `<span class="lab-trace-chip ${good === false ? "is-bad" : good === true ? "is-ok" : ""}"><b>${k}:</b> ${escHtml(v)}</span>`;
    return `
      <div class="lab-trace-row">
        ${stepChip("Raw", res.steps.raw, null)}
        <span class="lab-trace-arr">→</span>
        ${stepChip("Floor", res.steps.floored, res.flags.hasFloor)}
        <span class="lab-trace-arr">→</span>
        ${stepChip("Clamp >= 1", res.steps.clamped, res.flags.hasClamp)}
        <span class="lab-trace-arr">→</span>
        ${stepChip("Offset", res.steps.offset, res.match)}
        <span class="lab-trace-arr">→</span>
        ${stepChip("Slice", sliceLabel(actIds, res.actual.offset), res.match)}
      </div>
      <div class="lab-probe-grid">
        <div class="lab-probe-card" style="border-color:${res.match ? "#2f7a57" : "#873838"};">
          <div class="mono" style="font-size:10px;color:${res.match ? "#6be5a4" : "#ff8b8b"};font-weight:700;">YOUR API RESPONSE (${res.match ? "MATCHES SPEC" : res.actual.offset < 0 ? "NEGATIVE SLICE BUG" : "MISMATCH"})</div>
          <pre class="mono lab-probe-json">{ "meta": { "safePage": ${res.actual.safePage}, "offset": ${res.actual.offset}, "limit": ${res.actual.limit} }, "items": ${JSON.stringify(actIds.slice(0, 4))} }</pre>
        </div>
        <div class="lab-probe-card">
          <div class="mono" style="font-size:10px;color:#8fb7a9;font-weight:700;">EXPECTED HTTP 200 RESPONSE</div>
          <pre class="mono lab-probe-json">{ "meta": { "safePage": ${res.expected.safePage}, "offset": ${res.expected.offset}, "limit": ${res.expected.limit} }, "items": ${JSON.stringify(expIds.slice(0, 4))} }</pre>
        </div>
      </div>
      <div class="mono" style="font-size:10.5px;color:#9fc0b6;">Trace: ${res.notes.map(escHtml).join(" · ")}</div>`;
  }

  function renderSprintBoardHtml(ws) {
    const cols = [
      { key: "ready", label: "Ready", accent: "#5A8A7A" },
      { key: "investigating", label: "In Investigation", accent: "#18795B" },
      { key: "review", label: "Code Review / QA", accent: "#2A5C8A" },
      { key: "shipped", label: "Shipped", accent: "#0F6239" },
    ];
    return `
      <div style="margin-bottom:14px;padding:13px 16px;border-radius:16px;background:#faf6ee;border:1px solid #e2d5be;display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center;">
        <div style="display:flex;align-items:center;gap:12px;">
          <div>
            <div class="mono" style="font-size:10.5px;color:#2e5e55;font-weight:700;">Engineering Practice Set • ${escHtml(ws.selectedTrack || "Backend")} Track</div>
            <div style="font-size:14px;font-weight:700;color:#142522;">${escHtml(DEVSIM_COMPANY.sprint)}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="ws-btn ws-btn-primary" data-launch-prob="prob-pagination">Solve Pagination (Python) in Code Lab →</button>
          <button type="button" class="ws-btn" data-launch-prob="prob-rate-limiter">Rate Limiter</button>
          <button type="button" class="ws-btn" data-launch-prob="prob-lru-cache">LRU Cache</button>
          <button type="button" class="ws-btn" data-launch-prob="prob-log-parser">Log P95</button>
          <button type="button" class="ws-btn" data-launch-prob="prob-webhook-hmac">HMAC Auth</button>
        </div>
      </div>
      <div class="ws-grid-4">
        ${cols
          .map((c) => {
            const items = ws.tickets.filter((t) => t.status === c.key);
            return `
            <div class="ws-col" style="--col-accent:${c.accent};">
              <div class="ws-col-head"><span>${c.label}</span><span class="ws-col-count">${items.length}</span></div>
              ${
                items.length === 0
                  ? `<p style="font-size:12px;color:#7a726a;margin:14px 0;">No tickets in column</p>`
                  : items
                      .map(
                        (t) => `
                  <button type="button" class="ws-ticket-card ${t.supported ? "is-supported" : ""}" data-select-ticket="${escHtml(t.id)}">
                    <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:6px;">
                      <span class="mono" style="font-size:11px;font-weight:700;color:#152522;">${escHtml(t.id)}</span>
                      <span class="ws-badge ${t.supported ? "badge-orange" : "badge-muted"}">${t.supported ? `${escHtml(t.priority)} • Interactive` : `${escHtml(t.priority)} • Preview`}</span>
                    </div>
                    <div style="font-size:13px;font-weight:600;line-height:1.35;margin-bottom:8px;color:#182320;">${escHtml(t.title)}</div>
                    <div class="mono" style="font-size:10.5px;color:#5f5750;">${escHtml(t.service)} • ${t.storyPoints} pts</div>
                    ${t.supported ? `<div class="ws-ticket-cta">Open in Code Lab →</div>` : ""}
                  </button>`
                      )
                      .join("")
              }
            </div>`;
          })
          .join("")}
      </div>`;
  }

  function renderRubricRowsHtml(dimensions) {
    if (Array.isArray(dimensions) && dimensions.length) {
      return dimensions.map((d) => {
        const barW = d.observed ? Math.max(8, Math.round(d.score || 0)) : 20;
        const statusTxt = d.observed ? `${d.score}%` : "Deferred";
        return `<div style="margin-bottom:9px;">
          <div style="display:flex;justify-content:space-between;font-size:12px;">
            <strong>${escHtml(d.dimension)} (${d.weight}%)</strong>
            <span class="mono" style="color:${d.observed ? "#0f6239" : "#6b635b"};">${statusTxt}</span>
          </div>
          <div style="font-size:11px;color:#4f4640;">${escHtml(d.evidence_source || d.measures)}</div>
          <div class="readiness-track"><div class="readiness-fill" style="width:${barW}%;background:${d.observed ? "#2e5e55" : "#d6c3a3"};"></div></div>
        </div>`;
      }).join("");
    }
    return DEVSIM_READINESS_WEIGHTS.map((r) => {
      const pct = parseInt(r.weight, 10) || 5;
      const active = !r.taskEvidence.startsWith("Deferred");
      return `<div style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;"><strong>${r.dimension}</strong><span class="mono" style="color:${active ? "#2e5e55" : "#6b635b"};">${r.weight} • ${active ? "Target in Sprint" : "Deferred"}</span></div>
        <div style="font-size:11px;color:#4f4640;">${r.measures}</div>
        <div class="readiness-track"><div class="readiness-fill" style="width:${Math.min(100, pct * 4)}%;background:${active ? "#2e5e55" : "#8fb7a9"};"></div></div>
      </div>`;
    }).join("");
  }

  function renderPortfolioHtml(ws, latestSnapshot, latestRun) {
    const port = ws.portfolio;
    const pr = (port && port.pull_requests && port.pull_requests[0]) || ws.submittedPr;
    if (!pr) {
      return `
        <div class="ws-tab-panel">
          <div style="padding:24px;border-radius:18px;background:#f3e7d3;border:1.5px solid #d6c3a3;margin-bottom:16px;text-align:center;">
            <p class="eyebrow">Engineering Readiness &amp; Portfolio • Sections 4.4 &amp; 4.5</p>
            <h3 style="margin:0 0 8px;font-family:Antonio,sans-serif;font-size:32px;">COMPLETE BUG-101 TO LOG EVIDENCE</h3>
            <p style="margin:0 0 16px;font-size:13.5px;color:#4f4640;">Each completed ticket turns debugging checks, PR diffs, and Viva reasoning into verified competency evidence.</p>
            <button type="button" class="ws-btn ws-btn-primary" data-ws-tab-btn="lab">Open Code Lab →</button>
          </div>
          <div style="padding:18px;border-radius:18px;background:#fff;border:1px solid #d6c3a3;">
            <div class="mono" style="font-size:11px;font-weight:600;margin-bottom:12px;">PROPOSED 8-COMPETENCY READINESS RUBRIC (20/20/15/15/10/10/5/5)</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px 20px;">${renderRubricRowsHtml(port && port.dimensions)}</div>
          </div>
        </div>`;
    }

    const prCode = pr.pr_code || pr.id;
    const snap = ws.snapshots.find((s) => s.id === (pr.snapshot_id || pr.snapshotId)) || latestSnapshot;
    const run = ws.runs.find((r) => r.id === (pr.run_id || pr.runId)) || latestRun;
    const diffText = pr.diff_patch || computeLineDiff(DEVSIM_SEED_FILES["src/services/pagination.ts"], snap.files["src/services/pagination.ts"]).map((r) => r.text).join("\n");
    const reviews = pr.reviews || [];
    const viva = (port && port.latest_viva) || ws.latestViva || null;
    const vivaVerified = viva && viva.comprehension_status === "verified";
    const scoreTxt = port && port.composite_score !== null ? `${port.composite_score}% (${port.assessed_dimensions}/${port.total_dimensions})` : `${run ? run.passedCount : 0}/${run ? run.checks.length : 6} Checks`;

    return `
      <div class="ws-tab-panel">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:center;margin-bottom:14px;">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <span class="ws-badge badge-orange">${escHtml(prCode)} • ${escHtml(pr.status || "submitted")}</span>
            <span class="ws-badge ${(pr.check_state || pr.checkState) === "Checks passed" ? "badge-ok" : "badge-err"}">${escHtml(pr.check_state || pr.checkState)}</span>
            <span class="ws-badge badge-ok">Composite Score: ${escHtml(scoreTxt)}</span>
          </div>
          ${port ? `
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <button type="button" class="ws-btn" id="toggle-public-port-btn">${port.is_public ? "Public Portfolio: ON" : "Make Portfolio Public"}</button>
              ${port.is_public ? `<button type="button" class="ws-btn ws-btn-primary" id="preview-public-port-btn">View Public Link ↗</button>` : ""}
            </div>` : ""}
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;">
          <div style="padding:18px;border-radius:18px;background:#f3e7d3;border:1.5px solid #d6c3a3;">
            <div class="mono" style="font-size:11px;color:#2e5e55;">${escHtml(prCode)} • ${escHtml(pr.ticket_code || pr.ticketId || "BUG-101")} • v${snap.version}</div>
            <h3 style="margin:6px 0 8px;font-size:18px;">${escHtml(pr.title)}</h3>
            <p style="font-size:12.5px;margin:0 0 8px;"><strong>Summary:</strong> ${escHtml(pr.summary)}</p>
            <p style="font-size:12.5px;margin:0 0 12px;"><strong>Reflection:</strong> ${escHtml(pr.reflection)}</p>
            <pre class="mono" style="margin:0 0 14px;padding:12px;border-radius:12px;background:#152522;color:#f7f4f0;overflow:auto;font-size:11px;max-height:165px;">${escHtml(diffText)}</pre>

            <div class="mono" style="font-size:10.5px;font-weight:600;margin-bottom:8px;">AUTOMATED AI REVIEWS (${reviews.length})</div>
            ${
              reviews.length
                ? reviews.map((rev) => `
                  <div class="ws-review-card ${rev.resolved ? "is-resolved" : ""}">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                      <strong style="font-size:11.5px;">${escHtml(rev.author_role)}</strong>
                      <div style="display:flex;gap:6px;align-items:center;">
                        <span class="ws-badge ${rev.severity === "critical" || rev.severity === "warning" ? "badge-warn" : "badge-orange"}">${escHtml(rev.severity)}</span>
                        ${rev.resolved ? `<span class="ws-badge badge-ok">✓ Resolved</span>` : `<button type="button" class="ws-btn" style="padding:3px 9px;font-size:10.5px;" data-resolve-review="${escHtml(rev.id)}" data-pr-code="${escHtml(prCode)}">Resolve</button>`}
                      </div>
                    </div>
                    <div style="font-size:12px;color:#3b3531;">${escHtml(rev.body)}</div>
                  </div>`).join("")
                : `<p style="font-size:12px;color:#5f5750;margin:0;">AI reviewers run when connected to the FastAPI backend.</p>`
            }
          </div>

          <div style="padding:18px;border-radius:18px;background:#f3e7d3;border:1.5px solid #d6c3a3;">
            <div class="mono" style="font-size:11px;font-weight:600;margin-bottom:10px;">8 COMPETENCIES &amp; EVIDENCE</div>
            <div style="margin-bottom:10px;">${renderRubricRowsHtml(port && port.dimensions)}</div>
            <p style="margin:0;font-size:10.5px;color:#5f5750;">${escHtml((port && port.caveat) || "Proposed rubric weights cover only directly observed task artifacts.")}</p>

            <div class="ws-viva-box">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                <span class="mono" style="font-size:11px;font-weight:600;">INDEPENDENT ENGINEERING VIVA (4.6)</span>
                <span class="ws-badge ${vivaVerified ? "badge-ok" : "badge-warn"}">${viva ? escHtml(viva.comprehension_status) : "Awaiting Defense"}</span>
              </div>
              ${
                viva
                  ? `<p style="margin:0 0 10px;font-size:12px;color:#0f6239;font-weight:600;">${escHtml(viva.evaluator_feedback)}</p>`
                  : ""
              }
              ${
                vivaVerified
                  ? `<p style="margin:0;font-size:12px;color:#4f4640;">Comprehension verified — <strong>BUG-101</strong> moved to Shipped and AI Fluency evidence recorded.</p>`
                  : `<form id="viva-challenge-form" data-pr-code="${escHtml(prCode)}" style="display:grid;gap:8px;">
                      <label style="font-size:11.5px;font-weight:600;">1. Why floor fractional pages before clamping to page 1?<textarea id="viva-ans-0" class="ws-field-area" rows="2" placeholder="Explain integer flooring vs negative fractions before Math.max(1, ...)..." required></textarea></label>
                      <label style="font-size:11.5px;font-weight:600;">2. What breaks in slice() when offset goes negative?<textarea id="viva-ans-1" class="ws-field-area" rows="2" placeholder="Explain how negative offsets index from array end instead of starting cleanly at 0..." required></textarea></label>
                      <button type="submit" class="ws-btn ws-btn-primary">Submit Viva Defense &amp; Ship BUG-101</button>
                    </form>`
              }
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderP1TabHtml(ws) {
    if (ws.activeTab === "mentors") {
      const catalog = ws.mentorsCatalog || DEVSIM_P1_DATA.mentors;
      const inferGroup = (m) => m.group || (/Manager|Evaluator/i.test(m.name) ? "Planning" : /Mentor|Debugging/i.test(m.name) ? "Mentoring" : "Review");
      const filtered = catalog.filter((m) => ws.mentorFilter === "All" || inferGroup(m) === ws.mentorFilter);
      return `
        <div class="ws-tab-panel">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:12px;">
            <span class="ws-badge badge-orange">Section 4.3 • 7 Specialized AI Roles (FastAPI Orchestrator)</span>
            <div style="display:flex;gap:6px;">
              ${["All", "Planning", "Mentoring", "Review"].map((f) => `<button type="button" class="ws-btn" data-mentor-filter="${f}" style="${ws.mentorFilter === f ? "background:#0e0e0e;color:#fff;" : ""}">${f}</button>`).join("")}
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
            <input id="agent-question-input" class="ws-input" style="flex:1;min-width:240px;" type="text" maxlength="400" value="${escHtml(ws.agentQuestion || "")}" placeholder="Ask any of the 7 AI roles about BUG-101 or your saved snapshot..." />
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-bottom:16px;">
            ${filtered.map((m) => `
              <div style="padding:14px;border-radius:16px;background:#f3e7d3;border:1px solid #d6c3a3;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
                <div>
                  <span class="ws-badge badge-muted">${escHtml(m.kind)}</span>
                  <h4 style="margin:8px 0 4px;font-size:14px;">${escHtml(m.name)}</h4>
                  <p style="margin:0;font-size:12px;color:#4f4640;">${escHtml(m.note)}</p>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  <button type="button" class="ws-btn ws-btn-primary" data-consult-agent="${escHtml(m.id)}">Consult Role</button>
                  <button type="button" class="ws-btn" data-book-mentor="${escHtml(m.id)}">Book 1:1</button>
                </div>
              </div>`).join("")}
          </div>
          ${
            ws.demoBookings.length
              ? `<div style="padding:14px;border-radius:14px;background:#dceae4;border:1px solid #8fb7a9;font-size:12px;">
                  <div class="mono" style="font-size:10.5px;font-weight:600;margin-bottom:8px;">RECENT AI &amp; MENTOR INTERACTIONS</div>
                  ${ws.demoBookings.slice(0, 6).map((b) => `
                    <div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid rgba(46,94,85,0.2);">
                      <strong>${escHtml(b.mentorName)}</strong> ${b.mode ? `<span class="ws-badge badge-muted">${escHtml(b.mode)}</span>` : ""} ${b.headline ? `— <em>${escHtml(b.headline)}</em>` : ""}
                      <div style="margin-top:3px;">${escHtml(b.advice || "")}</div>
                    </div>`).join("")}
                </div>`
              : `<p style="margin:0;font-size:12px;color:#5f5750;">Ask a question above and click any AI role to inspect snapshot-grounded feedback.</p>`
          }
        </div>`;
    }

    if (ws.activeTab === "community") {
      const tracks = ["All", "Backend", "Frontend", "Testing", "Systems"];
      const posts = ws.demoPosts.filter((p) => ws.communityTrack === "All" || p.track === ws.communityTrack);
      return `
        <div class="ws-tab-panel">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:14px;">
            <span class="ws-badge badge-orange">Section 4.6 • Viva Rationale &amp; Peer Discussion Feed</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${tracks.map((t) => `<button type="button" class="ws-btn" data-comm-track="${t}" style="${ws.communityTrack === t ? "background:#0e0e0e;color:#fff;" : ""}">${t}</button>`).join("")}
            </div>
          </div>
          <div style="display:grid;gap:10px;margin-bottom:14px;">
            ${posts.map((p) => `
              <div style="padding:14px;border-radius:14px;background:#f3e7d3;border:1px solid #d6c3a3;">
                <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;">
                  <span class="mono">${escHtml(p.track)} • ${escHtml(p.author)}</span>
                  <span class="ws-badge badge-muted">${escHtml(p.source || "seed")}</span>
                </div>
                <strong style="font-size:14px;">${escHtml(p.title)}</strong>
                <p style="margin:4px 0 0;font-size:12.5px;color:#3b3531;">${escHtml(p.body)}</p>
              </div>`).join("")}
          </div>
          <form id="demo-post-form" style="display:grid;gap:8px;padding:14px;border-radius:14px;background:#f3e7d3;border:1px solid #d6c3a3;">
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <select id="demo-post-track" class="ws-select"><option>Backend</option><option>Testing</option><option>Systems</option><option>Frontend</option></select>
              <input id="demo-post-title" class="ws-input" style="flex:1;min-width:200px;" type="text" maxlength="140" placeholder="Question or Viva rationale title (min 4 chars)..." required />
            </div>
            <textarea id="demo-post-body" class="ws-field-area" rows="2" maxlength="1500" placeholder="Explain edge-case reasoning or debugging approach..." required></textarea>
            <button type="submit" class="ws-btn ws-btn-primary" style="justify-self:start;">Publish Discussion Note</button>
          </form>
        </div>`;
    }

    const role = ws.personaRole || "student";
    const cohort = ws.facultyCohort;
    return `
      <div class="ws-tab-panel">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:12px;">
          <span class="ws-badge badge-orange">Sections 7 &amp; 11 • University Cohorts &amp; Employer Assessments (RBAC)</span>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" class="ws-btn ${role === "student" ? "ws-btn-primary" : ""}" data-switch-role="student">Student</button>
            <button type="button" class="ws-btn ${role === "faculty" ? "ws-btn-primary" : ""}" data-switch-role="faculty">Faculty Cohort RBAC</button>
            <button type="button" class="ws-btn ${role === "employer" ? "ws-btn-primary" : ""}" data-switch-role="employer">Employer Assessment</button>
          </div>
        </div>
        ${
          role === "employer"
            ? `<form id="employer-challenge-form" style="display:grid;gap:10px;padding:16px;border-radius:16px;background:#f3e7d3;border:1.5px solid #2e5e55;margin-bottom:14px;">
                <strong style="font-size:14px;">Create Custom B2B Candidate Assessment Problem</strong>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;">
                  <input id="emp-title" class="ws-input" type="text" maxlength="180" placeholder="e.g. Enforce checkout idempotency timeout" required />
                  <input id="emp-service" class="ws-input" type="text" maxlength="80" placeholder="Service (e.g. checkout-service)" value="checkout-service" required />
                  <select id="emp-priority" class="ws-select"><option value="P0">P0</option><option value="P1" selected>P1</option><option value="P2">P2</option></select>
                </div>
                <input id="emp-criteria" class="ws-input" type="text" placeholder="Acceptance criterion (e.g. Return HTTP 409 on duplicate payment token)" required />
                <button type="submit" class="ws-btn ws-btn-primary" style="justify-self:start;">Publish Employer Ticket to Sprint Board</button>
              </form>`
            : ""
        }
        ${
          role === "faculty" && cohort && cohort.students
            ? `<div style="margin-bottom:14px;">
                <div class="ws-badge badge-ok" style="margin-bottom:8px;">${escHtml(cohort.cohort)} • ${escHtml(cohort.privacy_policy)}</div>
                <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                  <thead><tr style="border-bottom:1.5px solid #0e0e0e;text-align:left;"><th style="padding:8px;">Learner Ref</th><th style="padding:8px;">Track</th><th style="padding:8px;">Assessed Dimensions</th><th style="padding:8px;">Composite Score</th><th style="padding:8px;">Shipped</th></tr></thead>
                  <tbody>${cohort.students.map((s) => `<tr style="border-bottom:1px solid #d6c3a3;"><td class="mono" style="padding:8px;">${escHtml(s.learner_ref)}</td><td style="padding:8px;">${escHtml(s.track)}</td><td style="padding:8px;">${s.assessed_dimensions} / 8</td><td style="padding:8px;">${s.composite_score !== null ? `${s.composite_score}%` : "Not assessed"}</td><td style="padding:8px;">${s.tickets_shipped}</td></tr>`).join("")}</tbody>
                </table>
              </div>`
            : `<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:14px;">
                <thead><tr style="border-bottom:1.5px solid #0e0e0e;text-align:left;"><th style="padding:8px;">Demo ID</th><th style="padding:8px;">Cohort / Assessment</th><th style="padding:8px;">Sprint Status</th><th style="padding:8px;">Primary Weight</th></tr></thead>
                <tbody>${DEVSIM_P1_DATA.faculty.map((s) => `<tr style="border-bottom:1px solid #d6c3a3;"><td class="mono" style="padding:8px;">${s.id}</td><td style="padding:8px;">${s.cohort}</td><td style="padding:8px;">${s.completedDemoPr}</td><td style="padding:8px;">${s.focusDimension}</td></tr>`).join("")}</tbody>
              </table>`
        }
        <div style="padding:12px 14px;border-radius:14px;background:#f3e7d3;border:1px solid #d6c3a3;font-size:12px;display:flex;align-items:center;gap:12px;">
          <img src="/two26/assets/cohorts-stack.jpg" alt="DevSim layered technical architecture" style="width:52px;height:52px;border-radius:10px;object-fit:cover;border:1px solid #2e5e55;flex-shrink:0;" />
          <div><strong>Full-Stack Active Architecture:</strong> Two26-Styled SPA + FastAPI REST/SSE Orchestrator + SQLite/SQLAlchemy + Socratic/Gemini 7-Role Agents + Role-Based Cohort &amp; Employer Controls.</div>
        </div>
      </div>`;
  }

  function fileExtBadge(f) {
    if (f.endsWith(".test.ts")) return "SPEC";
    if (f.endsWith(".ts")) return "TS";
    return "MD";
  }

  function renderMatrixHtml(ws) {
    const rows = runPaginationTestMatrix(ws.currentBuffer, ws.customProbeCases || []);
    const passCount = rows.filter((r) => r.passed).length;
    return `
      <div class="lab-matrix-head">
        <span class="mono" style="font-size:11px;color:#cfe0db;">Behavioral Edge-Case Matrix (${passCount}/${rows.length} passing cleanly)</span>
        <form id="lab-add-case-form" class="lab-case-form">
          <input id="custom-case-page" class="lab-probe-input" type="number" step="0.1" placeholder="page (-0.2)" required style="width:94px;" />
          <input id="custom-case-size" class="lab-probe-input" type="number" min="1" step="1" value="10" style="width:66px;" />
          <button type="submit" class="lab-probe-chip">+ Add Case</button>
        </form>
      </div>
      <div class="lab-matrix-scroll">
        <table class="lab-matrix-table">
          <thead><tr><th>Scenario</th><th>Input</th><th>Expected</th><th>Your Buffer</th><th>Status</th></tr></thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td>${escHtml(r.label)}</td>
                <td class="mono">(${r.page}, ${r.pageSize})</td>
                <td class="mono">{p:${r.expected.safePage}, off:${r.expected.offset}}</td>
                <td class="mono">{p:${r.actual.safePage}, off:${r.actual.offset}}</td>
                <td><span class="lab-m-badge ${r.passed ? "is-pass" : "is-fail"}">${r.passed ? "PASS" : "FAIL"}</span></td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderLogsAndIncidentHtml(ws, diags) {
    const inc = typeof DEVSIM_INCIDENT_META !== "undefined" ? DEVSIM_INCIDENT_META : null;
    const logs = typeof DEVSIM_SEED_LOGS !== "undefined" ? DEVSIM_SEED_LOGS : [];
    const flt = ws.labLogFilter || "ALL";
    const shown = flt === "ALL" ? logs : logs.filter((l) => l.level === flt);
    return `
      <div style="display:grid;gap:8px;">
        ${inc ? `<div class="lab-incident-card">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
            <strong class="mono" style="color:#ffd48a;font-size:11px;">${escHtml(inc.id)} • ${escHtml(inc.severity)} • ${escHtml(inc.endpoint)}</strong>
            <button type="button" class="lab-probe-chip" data-open-file="src/routes/ordersController.ts">Inspect Caller Route →</button>
          </div>
          <p style="margin:5px 0 0;font-size:11.5px;color:#d6cfc7;"><strong>Observed:</strong> ${escHtml(inc.observed)}</p>
        </div>` : ""}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <div class="lab-mode-seg">
            ${["ALL", "ERROR", "WARN", "INFO"].map((lv) => `<button type="button" class="lab-mode-btn ${flt === lv ? "is-active" : ""}" data-log-filter="${lv}">${lv}</button>`).join("")}
          </div>
          <span class="mono" style="font-size:10.5px;color:#8fb7a9;">${diags.length} live editor diagnostic(s)</span>
        </div>
        ${shown.map((l) => `<div class="lab-log-row mono"><span class="lab-log-lvl is-${l.level.toLowerCase()}">${l.level}</span><span style="color:#7fa79c;">${l.ts}</span><span style="color:#9fd6ff;">[${l.reqId}]</span><span>${escHtml(l.msg)}</span></div>`).join("")}
      </div>`;
  }

  function renderTerminalAndGitHtml(ws, snap, dirty) {
    const history = ws.terminalHistory && ws.terminalHistory.length
      ? ws.terminalHistory
      : [
          { cmd: "git status", out: `On branch fix/bug-101-pagination\nChanges not staged: ${dirty ? "modified: src/services/pagination.ts (unsaved)" : "clean snapshot v" + snap.version}` },
        ];
    return `
      <div style="display:grid;gap:8px;">
        <div class="lab-git-strip mono">
          <span>Branch: <strong>fix/bug-101-pagination</strong></span>
          <span>Snapshot: <strong>v${snap.version} (${escHtml(snap.contentHash)})</strong></span>
          <span>Working tree: <strong style="color:${dirty ? "#ffd48a" : "#7cf0b4"};">${dirty ? "M src/services/pagination.ts" : "Clean"}</strong></span>
        </div>
        <div class="lab-term-box mono">
          ${history.slice(-6).map((h) => `<div class="lab-term-entry"><div style="color:#7cf0b4;">$ ${escHtml(h.cmd)}</div><pre style="margin:2px 0 6px;white-space:pre-wrap;color:#d6e5df;font-size:11px;">${escHtml(h.out)}</pre></div>`).join("")}
          <form id="lab-term-form" class="lab-term-input-row">
            <span style="color:#6be5a4;">devsim@workspace:~/project$</span>
            <input id="lab-term-input" class="lab-term-input mono" type="text" autocomplete="off" placeholder="Try: help | ls | npm test | npm run lint | git status | git diff | clear" />
          </form>
        </div>
      </div>`;
  }

  function renderSimulationLabHtml(opts) {
    const { ws, snap, run, dirty, current, labViewMode, isBusyRunning, isOnline } = opts;
    const ticket = ws.tickets.find((t) => t.id === "BUG-101") || DEVSIM_TICKETS[0];
    const allFilePaths = Object.keys(snap.files);
    if (DEVSIM_SEED_FILES["src/routes/ordersController.ts"] && !snap.files["src/routes/ordersController.ts"]) {
      snap.files["src/routes/ordersController.ts"] = DEVSIM_SEED_FILES["src/routes/ordersController.ts"];
    }
    const filterQ = (ws.fileFilter || "").trim().toLowerCase();
    const visibleFiles = Object.keys(snap.files).filter((f) => !filterQ || f.toLowerCase().includes(filterQ));
    const openTabs = (ws.openTabs && ws.openTabs.length ? ws.openTabs : [ws.activeFile]).filter((f) => snap.files[f] !== undefined);
    if (!openTabs.includes(ws.activeFile) && snap.files[ws.activeFile] !== undefined) openTabs.push(ws.activeFile);

    const isEditable = ws.activeFile === "src/services/pagination.ts";
    const shownText = isEditable ? ws.currentBuffer : (snap.files[ws.activeFile] || DEVSIM_SEED_FILES[ws.activeFile] || "");
    const lineList = shownText.split("\n");
    const lines = Math.max(14, lineList.length);
    const diags = detectBufferDiagnostics(ws.currentBuffer);
    const diagByLine = {};
    if (isEditable) diags.forEach((d) => { if (!diagByLine[d.line]) diagByLine[d.line] = d; });
    const gutter = Array.from({ length: lines }, (_, i) => {
      const ln = i + 1;
      const d = diagByLine[ln];
      return `<div class="lab-gutter-ln ${d ? `has-${d.severity}` : ""}" ${d ? `title="${escHtml(d.message)}" data-jump-line="${ln}"` : ""}>${d ? `<span class="lab-gutter-dot"></span>` : ""}${ln}</div>`;
    }).join("");

    const diffRows = computeLineDiff(DEVSIM_SEED_FILES["src/services/pagination.ts"], ws.currentBuffer);
    const canSubmit = !ws.submittedPr && current && run && run.status !== "error";
    const outTab = ["checks", "matrix", "probe", "logs", "terminal"].includes(ws.labOutputTab) ? ws.labOutputTab : "checks";
    const pPage = ws.probePage !== undefined ? ws.probePage : 2.9;
    const pSize = ws.probeSize !== undefined ? ws.probeSize : 10;
    const fontSize = ws.editorFontSize || 13;
    const lineHeight = Math.round(fontSize * 1.68);
    const probeFlags = (simulatePaginationProbe(ws.currentBuffer, 2.9, 10).flags) || {};
    const lastMentor = ws.demoBookings.find((b) => /Mentor|Technical|Debugger|Assistant/i.test(b.mentorName || ""));
    const otherTickets = ws.tickets.filter((t) => t.id !== "BUG-101" && t.id.startsWith("BUG-10"));

    return `
      <div class="ws-narrow-banner">Best experienced on desktop width — ticket actions and navigation remain available below.</div>
      <div class="lab-bar">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <strong class="mono" style="font-size:13.5px;color:#10201d;">BUG-101</strong>
          <span style="font-size:12.5px;font-weight:600;color:#2e5e55;">${escHtml(ticket.title)}</span>
          <span class="ws-badge badge-orange">${statusLabel(ticket.status)}</span>
          <span id="lab-dirty-badge" class="ws-badge ${dirty ? "badge-warn" : "badge-ok"}">${dirty ? "Unsaved edit (dirty)" : `Saved v${snap.version} (${snap.contentHash})`}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:7px;align-items:center;">
          ${otherTickets.length ? `<select id="lab-scenario-jump" class="ws-select" aria-label="Related Sprint Scenarios" title="Inspect related sprint tickets">
            <option value="BUG-101" selected>Scenario: BUG-101 (Interactive)</option>
            ${otherTickets.map((ot) => `<option value="${escHtml(ot.id)}">Preview: ${escHtml(ot.id)} — ${escHtml(ot.service)}</option>`).join("")}
          </select>` : ""}
          <button type="button" class="ws-btn" id="lab-reset-file-btn" title="Restore starter buggy code">Reset File</button>
          <button type="button" class="ws-btn" id="lab-save-btn">Save (Ctrl+S)</button>
          <button type="button" class="ws-btn ws-btn-primary" id="lab-run-btn" ${isBusyRunning ? "disabled" : ""}>${isBusyRunning ? "Running..." : "Run Checks (Ctrl+R)"}</button>
          ${ws.submittedPr ? `<button type="button" class="ws-btn" id="view-submitted-pr-btn">View ${escHtml(ws.submittedPr.pr_code || ws.submittedPr.id)} →</button>` : `<button type="button" class="ws-btn ${canSubmit ? "ws-pr-unlocked" : ""}" id="open-pr-modal-btn" ${canSubmit ? "" : "disabled"}>Submit PR →</button>`}
        </div>
      </div>
      <div class="lab-grid">
        <aside class="lab-explorer">
          <div>
            <div class="lab-explorer-label">EXPLORER • WORKSPACE</div>
            <input id="lab-file-filter" class="lab-file-search mono" type="search" placeholder="Filter files..." value="${escHtml(ws.fileFilter || "")}" aria-label="Filter repository files" />
            ${visibleFiles.map((f) => {
              const isMod = f === "src/services/pagination.ts" && dirty;
              const isRo = f !== "src/services/pagination.ts";
              return `<button type="button" class="lab-file-btn ${ws.activeFile === f ? "is-active" : ""}" data-lab-file="${escHtml(f)}" title="${escHtml(f)}">
                <span class="lab-file-ext">${fileExtBadge(f)}</span>
                <span class="lab-file-name">${escHtml(f.split("/").pop())}</span>
                ${isMod ? `<span class="lab-mod-badge" title="Modified">M</span>` : isRo ? `<span class="lab-ro-badge" title="Read-only">RO</span>` : ""}
              </button>`;
            }).join("")}
          </div>
          <div class="lab-accept-card">
            <div class="lab-explorer-label" style="margin-bottom:4px;">ACCEPTANCE CRITERIA</div>
            ${renderAcceptanceHtml(ticket.acceptanceCriteria || [], run)}
          </div>
          <div id="lab-diag-box" class="lab-accept-card">
            <div class="lab-explorer-label" style="margin-bottom:4px;">LIVE DIAGNOSTICS (${diags.length})</div>
            ${diags.length === 0
              ? `<div style="font-size:11px;color:#7cf0b4;">✓ No structural defects detected in pagination.ts</div>`
              : diags.map((d) => `<button type="button" class="lab-diag-item is-${d.severity}" data-jump-line="${d.line}"><span class="mono">L${d.line}:</span> ${escHtml(d.message)}</button>`).join("")}
          </div>
        </aside>

        <section class="lab-center">
          <div class="lab-tabs-strip" role="tablist" aria-label="Open files">
            ${openTabs.map((f) => `
              <div class="lab-open-tab ${ws.activeFile === f ? "is-active" : ""}">
                <button type="button" class="lab-open-tab-btn" data-lab-file="${escHtml(f)}">
                  <span>${escHtml(f.split("/").pop())}</span>
                  ${f === "src/services/pagination.ts" && dirty ? `<span class="lab-unsaved-dot" title="Unsaved changes">●</span>` : ""}
                </button>
                ${openTabs.length > 1 ? `<button type="button" class="lab-tab-close" data-close-tab="${escHtml(f)}" aria-label="Close ${escHtml(f)}">×</button>` : ""}
              </div>`).join("")}
          </div>
          <div class="lab-editor-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="mono" style="color:#ffffff;font-weight:600;">${escHtml(ws.activeFile)}</span>
              <span class="ws-badge" style="background:${isEditable ? "rgba(107,229,164,0.16)" : "rgba(255,255,255,0.08)"};color:${isEditable ? "#7cf0b4" : "#a8bab4"};">${isEditable ? "Editable" : "Read-only"}</span>
              <span class="mono" style="color:#7fa79c;font-size:10px;">${lineList.length} lines • v${snap.version} • ${isOnline ? "Server SHA-256" : "Offline Preview"}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <div class="lab-mode-seg" role="group" aria-label="Editor font size">
                <button type="button" class="lab-mode-btn" data-editor-font="-1" title="Smaller font">A-</button>
                <span class="mono" style="font-size:10px;color:#8fb7a9;padding:3px 5px;">${fontSize}px</span>
                <button type="button" class="lab-mode-btn" data-editor-font="1" title="Larger font">A+</button>
              </div>
              <button type="button" class="lab-mode-btn ${ws.editorWordWrap ? "is-active" : ""}" id="lab-wrap-btn" style="border:1px solid #2c4a44;">Wrap</button>
              <button type="button" class="lab-mode-btn ${ws.editorMinimap ? "is-active" : ""}" id="lab-minimap-btn" style="border:1px solid #2c4a44;" title="Toggle Monaco minimap">Map</button>
              <div class="lab-mode-seg" role="group" aria-label="Editor view mode">
                <button type="button" class="lab-mode-btn ${labViewMode === "editor" ? "is-active" : ""}" data-lab-mode="editor">Code</button>
                <button type="button" class="lab-mode-btn ${labViewMode === "diff" ? "is-active" : ""}" data-lab-mode="diff">Diff</button>
              </div>
            </div>
          </div>
          ${
            labViewMode === "diff"
              ? `<pre class="mono" style="margin:0;padding:14px;height:316px;overflow:auto;font-size:${fontSize}px;line-height:${lineHeight}px;">${diffRows.map((r) => `<span style="display:block;color:${r.kind === "add" ? "#6be5a4" : r.kind === "del" ? "#ff8b8b" : "#9db3ac"}">${escHtml(r.text)}</span>`).join("")}</pre>`
              : `<div id="lab-editor-wrap" class="lab-editor-wrap" style="--ed-fs:${fontSize}px;--ed-lh:${lineHeight}px;">
                  <div id="lab-monaco-host" class="lab-monaco-host" aria-label="Monaco TypeScript code editor"></div>
                  <div id="lab-gutter" class="lab-gutter" aria-hidden="true">${gutter}</div>
                  <div class="lab-code-stage ${ws.editorWordWrap ? "is-wrap" : ""}">
                    <pre id="lab-highlight" class="lab-highlight" aria-hidden="true">${highlightCodeToHtml(shownText, ws.activeFile)}</pre>
                    <label for="lab-editor" class="sr-only">Code editor</label>
                    <textarea id="lab-editor" class="lab-textarea lab-textarea-hl" spellcheck="false" ${isEditable ? "" : "readonly"}>${escHtml(shownText)}</textarea>
                  </div>
                </div>`
          }
          <div class="lab-results ${ws.labConsoleExpanded ? "is-expanded" : ""}">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:10px;align-items:center;">
              <div class="lab-mode-seg" role="group" aria-label="Engineering workbench tabs">
                <button type="button" class="lab-mode-btn ${outTab === "checks" ? "is-active" : ""}" data-lab-output="checks">Checks (${run ? `${run.passedCount}/${run.checks.length}` : "0/6"})</button>
                <button type="button" class="lab-mode-btn ${outTab === "matrix" ? "is-active" : ""}" data-lab-output="matrix">Test Matrix</button>
                <button type="button" class="lab-mode-btn ${outTab === "probe" ? "is-active" : ""}" data-lab-output="probe">API Simulator</button>
                <button type="button" class="lab-mode-btn ${outTab === "logs" ? "is-active" : ""}" data-lab-output="logs">Logs</button>
                <button type="button" class="lab-mode-btn ${outTab === "terminal" ? "is-active" : ""}" data-lab-output="terminal">Terminal &amp; Git</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span id="lab-run-status-badge" class="ws-badge ${!current ? "badge-warn" : run.status === "passed" ? "badge-ok" : "badge-err"}">${!current ? "⚠ Stale — rerun after saving" : run.status === "error" ? "✖ Checker Error" : run.status === "passed" ? "✓ All checks passed" : `✖ ${run.failedCount} check(s) failing`}</span>
                <button type="button" class="lab-probe-chip" id="lab-expand-console-btn">${ws.labConsoleExpanded ? "Compact ▾" : "Expand ▴"}</button>
              </div>
            </div>
            ${
              outTab === "probe"
                ? `<div class="lab-probe-box">
                    <div class="lab-probe-row">
                      <span class="mono" style="font-size:11px;color:#7cf0b4;font-weight:700;">GET /api/orders</span>
                      <label class="mono" style="font-size:11px;color:#9fc0b6;">page: <input id="probe-page-input" class="lab-probe-input" type="number" step="0.1" value="${escHtml(pPage)}" /></label>
                      <label class="mono" style="font-size:11px;color:#9fc0b6;">pageSize: <input id="probe-size-input" class="lab-probe-input" type="number" min="1" step="1" value="${escHtml(pSize)}" /></label>
                      <button type="button" class="lab-probe-chip" data-probe-preset="2.9">page=2.9</button>
                      <button type="button" class="lab-probe-chip" data-probe-preset="0">page=0</button>
                      <button type="button" class="lab-probe-chip" data-probe-preset="-3">page=-3</button>
                      <button type="button" class="lab-probe-chip" data-probe-preset="-0.5">page=-0.5</button>
                      <button type="button" class="lab-probe-chip" data-probe-preset="1">page=1</button>
                    </div>
                    <div id="probe-result-slot">${renderProbeResultHtml(ws.currentBuffer, pPage, pSize)}</div>
                  </div>`
                : outTab === "matrix"
                ? renderMatrixHtml(ws)
                : outTab === "logs"
                ? renderLogsAndIncidentHtml(ws, diags)
                : outTab === "terminal"
                ? renderTerminalAndGitHtml(ws, snap, dirty)
                : run && run.status === "error"
                ? `<div style="padding:10px;border-radius:10px;background:#3a1616;color:#ffd0d0;font-size:12px;">${escHtml(run.errorMessage)}</div>`
                : run ? run.checks.map((c, idx) => `<div class="check-row" style="--stagger:${idx};padding:8px 10px;border-radius:9px;margin-bottom:6px;background:${c.status === "passed" ? "#162d24" : "#311818"};font-size:11.5px;"><span class="mono" style="font-weight:600;color:${c.status === "passed" ? "#6be5a4" : "#ff8b8b"};">${c.status === "passed" ? "PASS" : "FAIL"} ${escHtml(c.name)}</span><div style="color:#d6cfc7;margin-top:2px;">${escHtml(c.explanation)}</div></div>`).join("") : ""
            }
          </div>
        </section>

        <aside class="lab-mentor-pane">
          <div class="lab-guide-card">
            <div class="mono" style="font-size:10px;font-weight:700;color:#142522;margin-bottom:6px;">GUIDED FIX CHECKLIST</div>
            <ul id="lab-guide-list" class="lab-guide-list">
              <li class="${probeFlags.hasFloor ? "is-done" : ""}"><span>${probeFlags.hasFloor ? "✓" : "1."}</span><span>Floor fractional pages first (<code>Math.floor</code>)</span></li>
              <li class="${probeFlags.hasClamp ? "is-done" : ""}"><span>${probeFlags.hasClamp ? "✓" : "2."}</span><span>Clamp lower bound to <code>>= 1</code></span></li>
              <li class="${probeFlags.offsetUsesMinusOne ? "is-done" : ""}"><span>${probeFlags.offsetUsesMinusOne ? "✓" : "3."}</span><span>Shift 1-based offset <code>(safePage - 1) * pageSize</code></span></li>
            </ul>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;">
              <button type="button" class="ws-btn" style="padding:4px 9px;font-size:10.5px;" data-open-file="src/routes/ordersController.ts">Caller Route</button>
              <button type="button" class="ws-btn" style="padding:4px 9px;font-size:10.5px;" data-jump-console="probe">API Simulator</button>
              <button type="button" class="ws-btn" style="padding:4px 9px;font-size:10.5px;" data-jump-console="matrix">Test Matrix</button>
            </div>
          </div>
          <div>
            <div class="mono" style="font-size:10.5px;font-weight:700;color:#142522;margin-bottom:4px;">SOCRATIC AI MENTOR</div>
            <p style="margin:0;font-size:11.5px;color:#52615c;">Progressive hints &amp; live questions on your current edit.</p>
          </div>
          <form id="lab-inline-mentor-form" class="lab-inline-ask">
            <input id="lab-inline-mentor-input" class="ws-input" type="text" maxlength="300" placeholder="Ask mentor about your code..." value="${escHtml(ws.agentQuestion || "")}" />
            <button type="submit" class="ws-btn ws-btn-primary" style="justify-self:start;padding:5px 12px;font-size:11.5px;">Ask AI Mentor →</button>
          </form>
          ${lastMentor ? `<div class="lab-hint-card" style="border-left-color:#18795b;"><strong>${escHtml(lastMentor.headline || "Mentor Reply")}:</strong> ${escHtml(lastMentor.advice || "")}</div>` : ""}
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            ${[0, 1, 2, 3].map((i) => `<button type="button" class="ws-btn" data-hint-idx="${i}" ${i > ws.revealedHints ? "disabled" : ""} style="padding:5px 10px;font-size:11px;${i < ws.revealedHints ? "background:#2e5e55;border-color:#2e5e55;color:#fff;" : ""}">Stage ${i + 1}</button>`).join("")}
          </div>
          ${ws.hintsByStage.slice(0, ws.revealedHints).map((h) => `<div class="lab-hint-card">${escHtml(h)}</div>`).join("")}
          <div class="lab-shortcut-note mono">Shortcuts: Ctrl+S Save · Ctrl+R Checks · Tab Indent</div>
        </aside>
      </div>`;
  }

  return { statusLabel, renderStepperHtml, renderProbeResultHtml, renderAcceptanceHtml, renderSprintBoardHtml, renderPortfolioHtml, renderP1TabHtml, renderSimulationLabHtml };
})();
