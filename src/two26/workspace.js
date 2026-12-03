// Full-Stack Workspace Controller (FastAPI REST/SSE Sync + Local Fallback)

(function () {
  const adapter = createStorageAdapter();
  const initialLoad = adapter.load();
  const ws = initialLoad.data;
  const prefs = DevSimApi.loadPersonaPrefs();
  ws.personaRole = ws.personaRole || prefs.role;
  ws.selectedTrack = ws.selectedTrack || prefs.track;
  ws.portfolio = ws.portfolio || null;
  ws.latestViva = ws.latestViva || null;
  ws.mentorsCatalog = ws.mentorsCatalog || DEVSIM_P1_DATA.mentors;
  ws.facultyCohort = ws.facultyCohort || null;
  ws.agentQuestion = ws.agentQuestion || "";
  ws.hintsByStage = ws.hintsByStage || DEVSIM_HINTS.slice();

  let storageNotice = initialLoad.notice || "";
  let toast = null; // { text: string, isErr: boolean }
  let labViewMode = "editor";
  let isBusyRunning = false;
  let backendBooted = false;
  let monacoInstance = null;
  let monacoLoadPromise = null;

  const latestSnapshot = () => ws.snapshots[ws.snapshots.length - 1];
  const latestRun = () => ws.runs[ws.runs.length - 1] || null;
  const isDirty = () => ws.currentBuffer !== latestSnapshot().files["src/services/pagination.ts"];
  const isRunCurrent = (run) => Boolean(run && !isDirty() && run.snapshotHash === latestSnapshot().contentHash);

  function setToast(text, isErr = false) {
    toast = text ? { text, isErr } : null;
  }

  function persistState() {
    const res = adapter.save(ws);
    if (!res.ok) storageNotice = res.notice;
  }

  async function refreshSprintAndPortfolio() {
    if (!DevSimApi.isOnline()) return;
    const [sprint, port] = await Promise.all([
      DevSimApi.getSprint("student"),
      DevSimApi.getPortfolio("student"),
    ]);
    ws.orgName = sprint.organization;
    ws.sprintTitle = sprint.title || sprint.sprint_title;
    ws.tickets = mapSprintTickets(sprint.tickets);
    ws.portfolio = port;
    ws.latestViva = port.latest_viva || null;
    ws.submittedPr = (port.pull_requests && port.pull_requests[0]) || null;
  }

  async function ensureTicketStarted() {
    if (!DevSimApi.isOnline()) {
      const t = ws.tickets.find((x) => x.id === "BUG-101");
      if (t && t.status === "ready") t.status = "investigating";
      return null;
    }
    const wasDirty = isDirty();
    const res = await DevSimApi.startTicket("student", "BUG-101");
    const snap = res.snapshot;
    const serverSnap = { id: snap.id, ticketId: "BUG-101", version: snap.version, files: snap.files, contentHash: snap.content_hash, createdAt: `Server snapshot v${snap.version}` };
    const existingIdx = ws.snapshots.findIndex((s) => s.id === serverSnap.id);
    if (existingIdx >= 0) ws.snapshots[existingIdx] = serverSnap;
    else ws.snapshots = [serverSnap];
    if (!wasDirty) ws.currentBuffer = serverSnap.files["src/services/pagination.ts"];
    if (res.latest_run && (!wasDirty || ws.runs.length <= 1)) ws.runs = [mapRunOut(res.latest_run)];
    await refreshSprintAndPortfolio();
    return res;
  }

  async function bootBackendSync() {
    if (backendBooted) return;
    backendBooted = true;
    try {
      const sess = await DevSimApi.initSession(ws.personaRole, ws.selectedTrack);
      if (!sess.ok) { renderWorkspace(); return; }
      ws.currentUser = sess.user || null;
      ws.isRealUser = !!sess.isRealUser;
      updateAuthNavUi();
      DevSimApi.trackEvent("workspace_boot", { tab: ws.activeTab, role: ws.personaRole });
      if (ws.isRealUser && ws.currentUser && !ws.currentUser.onboarding_completed) {
        setTimeout(() => openOnboardingModal(), 250);
      }
      ws.orgName = sess.sprint.organization;
      ws.sprintTitle = sess.sprint.sprint_title;
      ws.tickets = mapSprintTickets(sess.sprint.tickets);
      const [mentors, posts, port] = await Promise.all([
        DevSimApi.getMentors(),
        DevSimApi.getCommunityPosts(ws.communityTrack),
        DevSimApi.getPortfolio("student"),
      ]);
      if (Array.isArray(mentors) && mentors.length) ws.mentorsCatalog = mentors;
      if (Array.isArray(posts)) ws.demoPosts = posts;
      ws.portfolio = port;
      ws.latestViva = port.latest_viva || null;
      ws.submittedPr = (port.pull_requests && port.pull_requests[0]) || null;
      const t101 = ws.tickets.find((t) => t.id === "BUG-101");
      if ((t101 && t101.status !== "ready") || ws.activeTab === "lab") await ensureTicketStarted();
      if (ws.personaRole === "faculty") ws.facultyCohort = await DevSimApi.getFacultyCohorts("faculty");
      persistState();
    } catch { /* fallback locally */ }
    renderWorkspace();
  }

  async function saveCurrentSnapshot() {
    const prev = latestSnapshot();
    if (!isDirty()) return { ok: true, snapshot: prev, unchanged: true };
    if (DevSimApi.isOnline()) {
      if (!prev || String(prev.id).startsWith("snap-")) await ensureTicketStarted();
      const s = await DevSimApi.saveSnapshot("student", "BUG-101", { "src/services/pagination.ts": ws.currentBuffer });
      const snap = { id: s.id, ticketId: "BUG-101", version: s.version, files: s.files, contentHash: s.content_hash, createdAt: `Server v${s.version}` };
      if (!ws.snapshots.some((x) => x.id === snap.id)) ws.snapshots.push(snap);
      persistState();
      return { ok: true, snapshot: snap };
    }
    const nextVersion = prev.version + 1;
    const files = { ...prev.files, "src/services/pagination.ts": ws.currentBuffer };
    const snap = { id: `snap-${ws.submissionGeneration}-${nextVersion}`, ticketId: "BUG-101", version: nextVersion, files, contentHash: computeContentHash(files), createdAt: `Local v${nextVersion}` };
    ws.snapshots.push(snap);
    persistState();
    return { ok: true, snapshot: snap };
  }

  async function handleRunChecks() {
    if (isBusyRunning) return;
    isBusyRunning = true;
    setToast("");
    renderWorkspace();
    try {
      await saveCurrentSnapshot();
      const snap = latestSnapshot();
      if (DevSimApi.isOnline()) {
        const run = await DevSimApi.runChecks("student", snap.id);
        await DevSimApi.streamRun("student", run.id).catch(() => "");
        ws.runs.push(mapRunOut(run));
      } else {
        await new Promise((r) => setTimeout(r, 150));
        ws.runs.push(runStaticExerciseChecks(snap));
      }
      persistState();
    } catch (err) {
      setToast(err.message || "Check execution failed.", true);
    } finally {
      isBusyRunning = false;
      renderWorkspace();
    }
  }

  function renderWorkspace() {
    const root = document.getElementById("workspace-root");
    if (!root) return;
    const prevEd = document.getElementById("lab-editor");
    const edState = prevEd ? {
      focused: document.activeElement === prevEd,
      start: prevEd.selectionStart,
      end: prevEd.selectionEnd,
      top: prevEd.scrollTop,
      left: prevEd.scrollLeft,
    } : null;
    const prevFilter = document.getElementById("lab-file-filter");
    const fltFocused = prevFilter && document.activeElement === prevFilter ? prevFilter.selectionStart : null;

    const isLive = DevSimApi.isOnline();
    const snap = latestSnapshot();
    const run = latestRun();
    const tabs = [
      { id: "ide", label: "Code Lab" },
      { id: "sprint", label: "Problem Set" },
      { id: "lab", label: "BUG-101 Lab" },
      { id: "portfolio", label: "Readiness & Portfolio" },
      { id: "mentors", label: "Multi-Agent AI (7)" },
      { id: "community", label: "Viva & Peer Q&A" },
      { id: "faculty", label: "Cohorts & Stack" },
    ];
    const bodyHtml = ws.activeTab === "ide" && window.DevSimCodeLab2
      ? DevSimCodeLab2.renderHtml(ws)
      : ws.activeTab === "sprint"
      ? DevSimViews.renderSprintBoardHtml(ws)
      : ws.activeTab === "lab"
      ? DevSimViews.renderSimulationLabHtml({ ws, snap, run, dirty: isDirty(), current: isRunCurrent(run), labViewMode, isBusyRunning, isOnline: isLive })
      : ws.activeTab === "portfolio"
      ? DevSimViews.renderPortfolioHtml(ws, snap, run)
      : DevSimViews.renderP1TabHtml(ws);

    root.innerHTML = `
      <div class="ws-shell">
        <div class="ws-truth-bar">
          <div class="ws-controls-cluster">
            <span class="ws-badge ${isLive ? "badge-ok" : "badge-warn"}">${isLive ? "● FastAPI + Live API" : "○ Local Preview Mode"}</span>
            <strong>${escHtml(ws.orgName || DEVSIM_COMPANY.org)}</strong>
            ${DevSimViews.renderStepperHtml(ws, run)}
            ${storageNotice ? `<span style="color:#ffd88a;">(${escHtml(storageNotice)})</span>` : ""}
          </div>
          <div class="ws-controls-cluster">
            <select id="ws-role-select" class="ws-select" aria-label="Persona role">
              ${["student", "faculty", "employer"].map((r) => `<option value="${r}" ${ws.personaRole === r ? "selected" : ""}>Persona: ${r[0].toUpperCase() + r.slice(1)}</option>`).join("")}
            </select>
            <select id="ws-track-select" class="ws-select" aria-label="Career track">
              ${DEVSIM_COMPANY.tracks.map((tr) => `<option value="${tr}" ${ws.selectedTrack === tr ? "selected" : ""}>Track: ${tr}</option>`).join("")}
            </select>
            <button type="button" id="ws-account-btn" class="ws-btn" style="padding:5px 10px;font-size:11.5px;">${ws.currentUser ? `${escHtml(ws.currentUser.display_name)}${ws.currentUser.email_verified ? " ✓" : ""}` : "Account"}</button>
          </div>
        </div>
        <div class="ws-nav-bar">
          <div class="ws-tabs" role="tablist" aria-label="Workspace views">
            ${tabs.map((t) => `<button type="button" role="tab" aria-selected="${ws.activeTab === t.id}" class="ws-tab ${ws.activeTab === t.id ? "is-active" : ""}" data-ws-tab-btn="${t.id}">${t.label}</button>`).join("")}
          </div>
          <button type="button" id="ws-reset-btn" class="ws-reset-btn">Reset workspace</button>
        </div>
        <div class="ws-body">
          ${toast ? `<div class="ws-toast ${toast.isErr ? "is-err" : ""}" role="status">${escHtml(toast.text)}</div>` : ""}
          ${bodyHtml}
        </div>
      </div>`;
    bindWorkspaceEvents(root);

    const nextEd = document.getElementById("lab-editor");
    if (nextEd && edState) {
      nextEd.scrollTop = edState.top;
      nextEd.scrollLeft = edState.left;
      const g = document.getElementById("lab-gutter");
      const hl = document.getElementById("lab-highlight");
      if (g) g.scrollTop = edState.top;
      if (hl) { hl.scrollTop = edState.top; hl.scrollLeft = edState.left; }
      if (edState.focused) {
        nextEd.focus({ preventScroll: true });
        try { nextEd.setSelectionRange(edState.start, edState.end); } catch { /* ignore */ }
      }
    }
    const nextFilter = document.getElementById("lab-file-filter");
    if (nextFilter && fltFocused !== null) {
      nextFilter.focus({ preventScroll: true });
      try { nextFilter.setSelectionRange(fltFocused, fltFocused); } catch { /* ignore */ }
    }
  }

  async function switchPersona(role) {
    ws.personaRole = role;
    DevSimApi.savePersonaPrefs(ws.personaRole, ws.selectedTrack);
    setToast("");
    if (DevSimApi.isOnline()) {
      try {
        await DevSimApi.switchPersona(role, ws.selectedTrack);
        if (role === "faculty") ws.facultyCohort = await DevSimApi.getFacultyCohorts("faculty");
        else if (role === "student") await refreshSprintAndPortfolio();
        setToast(`Switched active persona to ${role}.`);
      } catch (e) { setToast(e.message, true); }
    }
    persistState();
    renderWorkspace();
  }

  function bindWorkspaceEvents(root) {
    root.querySelectorAll("[data-ws-tab-btn]").forEach((b) => b.addEventListener("click", async () => {
      ws.activeTab = b.dataset.wsTabBtn;
      setToast("");
      if (ws.activeTab === "lab") await ensureTicketStarted();
      else if (ws.activeTab === "portfolio" && DevSimApi.isOnline()) await refreshSprintAndPortfolio();
      else if (ws.activeTab === "community" && DevSimApi.isOnline()) ws.demoPosts = await DevSimApi.getCommunityPosts(ws.communityTrack);
      else if (ws.activeTab === "faculty" && DevSimApi.isOnline() && ws.personaRole === "faculty") ws.facultyCohort = await DevSimApi.getFacultyCohorts("faculty");
      persistState();
      renderWorkspace();
    }));

    const roleSel = document.getElementById("ws-role-select");
    if (roleSel) roleSel.addEventListener("change", () => switchPersona(roleSel.value));
    const trackSel = document.getElementById("ws-track-select");
    if (trackSel) trackSel.addEventListener("change", async () => {
      ws.selectedTrack = trackSel.value;
      DevSimApi.savePersonaPrefs(ws.personaRole, ws.selectedTrack);
      if (DevSimApi.isOnline()) await DevSimApi.updateTrack(ws.personaRole, ws.selectedTrack).catch(() => null);
      setToast(`Updated onboarding track to ${ws.selectedTrack}.`);
      renderWorkspace();
    });
    root.querySelectorAll("[data-switch-role]").forEach((b) => b.addEventListener("click", () => switchPersona(b.dataset.switchRole)));

    root.querySelectorAll("[data-select-ticket]").forEach((btn) => btn.addEventListener("click", async () => {
      const id = btn.dataset.selectTicket;
      if (id === "BUG-101") { await ensureTicketStarted(); ws.activeTab = "lab"; renderWorkspace(); }
      else {
        const t = ws.tickets.find((x) => x.id === id);
        if (t) {
          const ac = (t.acceptanceCriteria || []).map((c) => `<li>${escHtml(c)}</li>`).join("");
          window.openDevSimModal(`<span class="ws-badge badge-orange">${escHtml(t.priority)} • ${escHtml(t.service)} • ${t.storyPoints} pts</span><h3 id="work-modal-title" style="margin:10px 0 8px;">${escHtml(t.id)}: ${escHtml(t.title)}</h3><p style="font-size:14px;color:#4f4640;">${escHtml(t.description || "")}</p>${ac ? `<p class="mono" style="font-size:11px;font-weight:700;margin:14px 0 6px;">ACCEPTANCE CRITERIA</p><ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.5;color:#2e5e55;">${ac}</ul>` : ""}`);
        }
      }
    }));

    root.querySelectorAll("[data-launch-prob]").forEach((b) => b.addEventListener("click", async () => {
      const tpl = b.dataset.launchProb;
      ws.activeTab = "ide";
      renderWorkspace();
      if (window.DevSimCodeLab2 && DevSimCodeLab2.launchTemplate) {
        try { await DevSimCodeLab2.launchTemplate(ws.personaRole || "student", tpl); setToast(`Launched ${tpl} in Code Lab.`); }
        catch (err) { setToast(err.message, true); }
        renderWorkspace();
      }
    }));
    const resetBtn = document.getElementById("ws-reset-btn");
    if (resetBtn) resetBtn.addEventListener("click", () => openResetModal(resetBtn));
    const acctBtn = document.getElementById("ws-account-btn");
    if (acctBtn) acctBtn.addEventListener("click", () => openAccountModal(acctBtn));
    bindLabEditorEvents(root);
    bindSecondaryTabEvents(root);
    if (ws.activeTab === "ide" && window.DevSimCodeLab2) {
      ensureMonacoLoaded().then(() => DevSimCodeLab2.bindEvents(root, ws, { renderWorkspace, setToast }));
    }
  }

  window.addEventListener("devsim:rerender-ws", () => renderWorkspace());

  function openFileTab(filePath) {
    ws.openTabs = Array.isArray(ws.openTabs) ? ws.openTabs.slice() : ["src/services/pagination.ts"];
    if (!ws.openTabs.includes(filePath)) ws.openTabs.push(filePath);
    ws.activeFile = filePath;
    renderWorkspace();
  }

  function jumpToEditorLine(lineNumber) {
    ws.activeFile = "src/services/pagination.ts";
    labViewMode = "editor";
    openFileTab("src/services/pagination.ts");
    if (monacoInstance) {
      monacoInstance.revealLineInCenter(lineNumber);
      monacoInstance.setPosition({ lineNumber, column: 1 });
      monacoInstance.focus();
      return;
    }
    const ed = document.getElementById("lab-editor");
    if (!ed) return;
    const lines = ed.value.split("\n");
    const targetIdx = Math.max(0, Math.min(lines.length - 1, lineNumber - 1));
    let charPos = 0;
    for (let i = 0; i < targetIdx; i++) charPos += lines[i].length + 1;
    ed.focus();
    ed.setSelectionRange(charPos, charPos + lines[targetIdx].length);
    const lh = Math.round((ws.editorFontSize || 13) * 1.68);
    ed.scrollTop = Math.max(0, targetIdx * lh - 60);
    const g = document.getElementById("lab-gutter");
    const hl = document.getElementById("lab-highlight");
    if (g) g.scrollTop = ed.scrollTop;
    if (hl) hl.scrollTop = ed.scrollTop;
  }

  function runTerminalCmd(rawCmd) {
    const cmd = rawCmd.trim();
    if (!cmd) return;
    ws.terminalHistory = Array.isArray(ws.terminalHistory) ? ws.terminalHistory.slice() : [];
    const snap = latestSnapshot();
    const parts = cmd.split(/\s+/);
    const base = parts[0].toLowerCase();
    let out = "";
    if (cmd === "clear") {
      ws.terminalHistory = [];
      renderWorkspace();
      return;
    } else if (base === "help") {
      out = "Available sandbox commands: help, ls, cat <file>, git status, git diff, npm test, npm run lint, clear";
    } else if (base === "ls") {
      out = Object.keys(snap.files).join("\n");
    } else if (base === "cat" && parts[1]) {
      const target = Object.keys(snap.files).find((k) => k === parts[1] || k.endsWith("/" + parts[1]) || k.endsWith(parts[1]));
      out = target ? (target === "src/services/pagination.ts" ? ws.currentBuffer : snap.files[target]) : `cat: ${parts[1]}: No such file in ticket scope`;
    } else if (cmd === "git status") {
      out = `On branch fix/bug-101-pagination\nSnapshot: v${snap.version} (${snap.contentHash})\n` +
        (isDirty() ? "Changes not committed:\n  modified:   src/services/pagination.ts" : "nothing to commit on working buffer");
    } else if (cmd === "git diff") {
      const rows = computeLineDiff(DEVSIM_SEED_FILES["src/services/pagination.ts"], ws.currentBuffer).filter((r) => r.kind !== "ctx");
      out = rows.length ? rows.map((r) => r.text).join("\n") : "No line differences against Sprint 14 seed.";
    } else if (cmd === "npm run lint" || cmd === "lint") {
      const diags = detectBufferDiagnostics(ws.currentBuffer);
      out = diags.length ? diags.map((d) => `pagination.ts:${d.line} [${d.severity}] ${d.message}`).join("\n") : "ESLint/TS diagnostics: 0 errors, 0 warnings.";
    } else if (cmd === "npm test" || cmd === "vitest" || cmd === "test") {
      const mat = runPaginationTestMatrix(ws.currentBuffer, ws.customProbeCases || []);
      const passed = mat.filter((m) => m.passed).length;
      out = mat.map((m) => `${m.passed ? "PASS" : "FAIL"} ${m.label} -> actual {p:${m.actual.safePage}, off:${m.actual.offset}} (expected {p:${m.expected.safePage}, off:${m.expected.offset}})`).join("\n") +
        `\n\nSummary: ${passed}/${mat.length} behavioral vectors passing. Click "Run Checks" to persist server run.`;
    } else {
      out = `Sandbox shell blocked or unknown command: "${cmd}". Type "help" to list allowed DevSim commands.`;
    }
    ws.terminalHistory.push({ cmd, out });
    persistState();
    renderWorkspace();
    const ti = document.getElementById("lab-term-input");
    if (ti) ti.focus();
  }

  function ensureMonacoLoaded() {
    if (window.monaco && window.monaco.editor) return Promise.resolve(window.monaco);
    if (monacoLoadPromise) return monacoLoadPromise;
    monacoLoadPromise = new Promise((resolve) => {
      const base = "https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs";
      const s = document.createElement("script");
      s.src = `${base}/loader.js`;
      s.async = true;
      const timer = setTimeout(() => resolve(null), 6000);
      s.onload = () => {
        if (!window.require) { clearTimeout(timer); resolve(null); return; }
        window.require.config({ paths: { vs: base } });
        window.require(["vs/editor/editor.main"], () => {
          clearTimeout(timer);
          if (window.monaco && window.monaco.editor) {
            window.monaco.editor.defineTheme("devsim-teal", {
              base: "vs-dark",
              inherit: true,
              rules: [{ token: "comment", foreground: "7e9c92" }],
              colors: { "editor.background": "#0f1c19", "editorLineNumber.foreground": "#5d7d74", "editorLineNumber.activeForeground": "#9cdbc4" },
            });
          }
          resolve(window.monaco || null);
        }, () => { clearTimeout(timer); resolve(null); });
      };
      s.onerror = () => { clearTimeout(timer); resolve(null); };
      document.head.appendChild(s);
    });
    return monacoLoadPromise;
  }

  function syncMonacoMarkers(monaco, model, value) {
    if (!monaco || !model || ws.activeFile !== "src/services/pagination.ts") return;
    const diags = detectBufferDiagnostics(value);
    monaco.editor.setModelMarkers(model, "devsim-lint", diags.map((d) => ({
      severity: d.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: d.message,
      startLineNumber: d.line,
      startColumn: 1,
      endLineNumber: d.line,
      endColumn: Math.max(2, model.getLineLength(d.line) + 1),
    })));
  }

  function mountMonacoIfAvailable(syncLabPanels) {
    const wrap = document.getElementById("lab-editor-wrap");
    const host = document.getElementById("lab-monaco-host");
    if (!wrap || !host) return;
    if (monacoInstance) { monacoInstance.dispose(); monacoInstance = null; }
    ensureMonacoLoaded().then((monaco) => {
      if (!monaco || !document.body.contains(host)) return;
      const isEditable = ws.activeFile === "src/services/pagination.ts";
      const snap = latestSnapshot();
      const val = isEditable ? ws.currentBuffer : (snap.files[ws.activeFile] || DEVSIM_SEED_FILES[ws.activeFile] || "");
      const lang = ws.activeFile.endsWith(".md") ? "markdown" : "typescript";
      wrap.classList.add("has-monaco");
      monacoInstance = monaco.editor.create(host, {
        value: val,
        language: lang,
        theme: "devsim-teal",
        readOnly: !isEditable,
        fontSize: ws.editorFontSize || 13,
        fontFamily: '"JetBrains Mono", ui-monospace, monospace',
        wordWrap: ws.editorWordWrap ? "on" : "off",
        minimap: { enabled: !!ws.editorMinimap },
        automaticLayout: true,
        scrollBeyondLastLine: false,
        folding: true,
        bracketPairColorization: { enabled: true },
        tabSize: 2,
      });
      const model = monacoInstance.getModel();
      syncMonacoMarkers(monaco, model, val);
      monacoInstance.onDidChangeModelContent(() => {
        if (ws.activeFile !== "src/services/pagination.ts") return;
        const nextVal = monacoInstance.getValue();
        ws.currentBuffer = nextVal;
        syncMonacoMarkers(monaco, model, nextVal);
        syncLabPanels(nextVal);
      });
      monacoInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, async () => {
        await saveCurrentSnapshot(); setToast("Snapshot saved cleanly."); renderWorkspace();
      });
      monacoInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyR, () => handleRunChecks());
    });
  }

  function bindLabEditorEvents(root) {
    const editor = document.getElementById("lab-editor");
    const gutter = document.getElementById("lab-gutter");
    const highlight = document.getElementById("lab-highlight");
    const updateProbeSlot = () => {
      const slot = document.getElementById("probe-result-slot");
      if (slot) slot.innerHTML = DevSimViews.renderProbeResultHtml(ws.currentBuffer, ws.probePage, ws.probeSize);
    };
    const syncLabPanels = (val) => {
      const diags = detectBufferDiagnostics(val);
      const snap = latestSnapshot(), run = latestRun(), dirty = isDirty(), current = isRunCurrent(run);
      const db = document.getElementById("lab-dirty-badge"), sb = document.getElementById("lab-run-status-badge"), pb = document.getElementById("open-pr-modal-btn");
      if (db) { db.className = `ws-badge ${dirty ? "badge-warn" : "badge-ok"}`; db.textContent = dirty ? "Unsaved edit (dirty)" : `Saved v${snap.version} (${snap.contentHash})`; }
      if (sb) { sb.className = `ws-badge ${!current ? "badge-warn" : run.status === "passed" ? "badge-ok" : "badge-err"}`; sb.textContent = !current ? "⚠ Stale — rerun after saving" : run.status === "passed" ? "✓ All checks passed" : `✖ ${run.failedCount} check(s) failing`; }
      if (pb) { const ok = !ws.submittedPr && current && run && run.status !== "error"; pb.disabled = !ok; pb.classList.toggle("ws-pr-unlocked", ok); }
      const diagBox = document.getElementById("lab-diag-box");
      if (diagBox) {
        diagBox.innerHTML = `<div class="lab-explorer-label" style="margin-bottom:4px;">LIVE DIAGNOSTICS (${diags.length})</div>` +
          (diags.length === 0 ? `<div style="font-size:11px;color:#7cf0b4;">✓ No structural defects detected in pagination.ts</div>` : diags.map((d) => `<button type="button" class="lab-diag-item is-${d.severity}" data-jump-line="${d.line}"><span class="mono">L${d.line}:</span> ${escHtml(d.message)}</button>`).join(""));
        diagBox.querySelectorAll("[data-jump-line]").forEach((btn) => btn.addEventListener("click", () => jumpToEditorLine(Number(btn.dataset.jumpLine))));
      }
      const guideList = document.getElementById("lab-guide-list");
      if (guideList) {
        const fl = (simulatePaginationProbe(val, 2.9, 10).flags) || {};
        guideList.innerHTML = `
          <li class="${fl.hasFloor ? "is-done" : ""}"><span>${fl.hasFloor ? "✓" : "1."}</span><span>Floor fractional pages first (<code>Math.floor</code>)</span></li>
          <li class="${fl.hasClamp ? "is-done" : ""}"><span>${fl.hasClamp ? "✓" : "2."}</span><span>Clamp lower bound to <code>&gt;= 1</code></span></li>
          <li class="${fl.offsetUsesMinusOne ? "is-done" : ""}"><span>${fl.offsetUsesMinusOne ? "✓" : "3."}</span><span>Shift 1-based offset <code>(safePage - 1) * pageSize</code></span></li>`;
      }
      updateProbeSlot();
      return diags;
    };
    if (editor && gutter) {
      gutter.addEventListener("click", (e) => {
        const el = e.target.closest("[data-jump-line]");
        if (el) jumpToEditorLine(Number(el.dataset.jumpLine));
      });
      editor.addEventListener("scroll", () => {
        gutter.scrollTop = editor.scrollTop;
        if (highlight) { highlight.scrollTop = editor.scrollTop; highlight.scrollLeft = editor.scrollLeft; }
      });
      editor.addEventListener("input", () => {
        if (ws.activeFile !== "src/services/pagination.ts") return;
        ws.currentBuffer = editor.value;
        if (highlight) highlight.innerHTML = highlightCodeToHtml(editor.value, ws.activeFile);
        const diags = syncLabPanels(editor.value);
        const diagMap = {};
        diags.forEach((d) => { if (!diagMap[d.line]) diagMap[d.line] = d; });
        gutter.innerHTML = Array.from({ length: Math.max(14, editor.value.split("\n").length) }, (_, i) => {
          const ln = i + 1;
          const d = diagMap[ln];
          return `<div class="lab-gutter-ln ${d ? `has-${d.severity}` : ""}" ${d ? `title="${escHtml(d.message)}" data-jump-line="${ln}"` : ""}>${d ? `<span class="lab-gutter-dot"></span>` : ""}${ln}</div>`;
        }).join("");
      });
      editor.addEventListener("keydown", async (e) => {
        if (e.key === "Tab" && ws.activeFile === "src/services/pagination.ts") {
          e.preventDefault();
          const s = editor.selectionStart, end = editor.selectionEnd;
          editor.value = `${editor.value.slice(0, s)}  ${editor.value.slice(end)}`;
          editor.selectionStart = editor.selectionEnd = s + 2;
          editor.dispatchEvent(new Event("input"));
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); await saveCurrentSnapshot(); setToast("Snapshot saved cleanly."); renderWorkspace(); }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r") { e.preventDefault(); handleRunChecks(); }
      });
    }
    const resetFileBtn = document.getElementById("lab-reset-file-btn");
    if (resetFileBtn) resetFileBtn.addEventListener("click", () => {
      ws.activeFile = "src/services/pagination.ts";
      ws.currentBuffer = DEVSIM_SEED_FILES["src/services/pagination.ts"];
      setToast("Editor buffer restored to BUG-101 starter code.");
      persistState(); renderWorkspace();
    });
    const fltInput = document.getElementById("lab-file-filter");
    if (fltInput) fltInput.addEventListener("input", () => { ws.fileFilter = fltInput.value; renderWorkspace(); });
    const scenarioJump = document.getElementById("lab-scenario-jump");
    if (scenarioJump) scenarioJump.addEventListener("change", () => {
      const id = scenarioJump.value;
      if (id === "BUG-101") return;
      const btn = root.querySelector(`[data-select-ticket="${id}"]`);
      const t = ws.tickets.find((x) => x.id === id);
      if (btn) btn.click();
      else if (t) {
        window.openDevSimModal(`<span class="ws-badge badge-orange">${escHtml(t.priority)} • ${escHtml(t.service)} • ${t.storyPoints} pts</span><h3 id="work-modal-title" style="margin:10px 0 8px;">${escHtml(t.id)}: ${escHtml(t.title)}</h3><p style="font-size:14px;color:#4f4640;">${escHtml(t.description || "")}</p>`);
      }
      scenarioJump.value = "BUG-101";
    });
    root.querySelectorAll("[data-lab-output]").forEach((b) => b.addEventListener("click", () => { ws.labOutputTab = b.dataset.labOutput; renderWorkspace(); }));
    root.querySelectorAll("[data-jump-console]").forEach((b) => b.addEventListener("click", () => { ws.labOutputTab = b.dataset.jumpConsole; renderWorkspace(); }));
    root.querySelectorAll("[data-open-file]").forEach((b) => b.addEventListener("click", () => openFileTab(b.dataset.openFile)));
    root.querySelectorAll("[data-close-tab]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const rm = b.dataset.closeTab;
      ws.openTabs = (ws.openTabs || []).filter((x) => x !== rm);
      if (ws.activeFile === rm) ws.activeFile = ws.openTabs[0] || "src/services/pagination.ts";
      renderWorkspace();
    }));
    root.querySelectorAll("[data-editor-font]").forEach((b) => b.addEventListener("click", () => {
      ws.editorFontSize = Math.max(11, Math.min(17, (ws.editorFontSize || 13) + Number(b.dataset.editorFont)));
      renderWorkspace();
    }));
    const wrapBtn = document.getElementById("lab-wrap-btn");
    if (wrapBtn) wrapBtn.addEventListener("click", () => { ws.editorWordWrap = !ws.editorWordWrap; renderWorkspace(); });
    const minimapBtn = document.getElementById("lab-minimap-btn");
    if (minimapBtn) minimapBtn.addEventListener("click", () => { ws.editorMinimap = !ws.editorMinimap; renderWorkspace(); });
    mountMonacoIfAvailable(syncLabPanels);
    const expandBtn = document.getElementById("lab-expand-console-btn");
    if (expandBtn) expandBtn.addEventListener("click", () => { ws.labConsoleExpanded = !ws.labConsoleExpanded; renderWorkspace(); });
    root.querySelectorAll("[data-log-filter]").forEach((b) => b.addEventListener("click", () => { ws.labLogFilter = b.dataset.logFilter; renderWorkspace(); }));
    root.querySelectorAll("[data-jump-line]").forEach((b) => b.addEventListener("click", () => jumpToEditorLine(Number(b.dataset.jumpLine))));
    const addCaseForm = document.getElementById("lab-add-case-form");
    if (addCaseForm) addCaseForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const pv = Number(document.getElementById("custom-case-page").value);
      const sv = Number(document.getElementById("custom-case-size").value || 10);
      if (!Number.isFinite(pv) || !Number.isFinite(sv) || sv <= 0) return;
      ws.customProbeCases = Array.isArray(ws.customProbeCases) ? ws.customProbeCases : [];
      ws.customProbeCases.push({ id: `cust-${Date.now()}`, label: `Custom edge (${pv}, ${sv})`, page: pv, pageSize: sv });
      persistState(); renderWorkspace();
    });
    const termForm = document.getElementById("lab-term-form");
    if (termForm) termForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("lab-term-input");
      if (inp) runTerminalCmd(inp.value);
    });
    const pPageEl = document.getElementById("probe-page-input"), pSizeEl = document.getElementById("probe-size-input");
    if (pPageEl) pPageEl.addEventListener("input", () => { ws.probePage = pPageEl.value; updateProbeSlot(); });
    if (pSizeEl) pSizeEl.addEventListener("input", () => { ws.probeSize = pSizeEl.value; updateProbeSlot(); });
    root.querySelectorAll("[data-probe-preset]").forEach((b) => b.addEventListener("click", () => {
      ws.probePage = b.dataset.probePreset; if (pPageEl) pPageEl.value = ws.probePage; updateProbeSlot();
    }));
    const inlineMentorForm = document.getElementById("lab-inline-mentor-form");
    if (inlineMentorForm) inlineMentorForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const qEl = document.getElementById("lab-inline-mentor-input");
      ws.agentQuestion = qEl ? qEl.value.trim() : "";
      if (DevSimApi.isOnline()) {
        try {
          const res = await DevSimApi.consultAgent("student", "BUG-101", "ai_technical_mentor", { question: ws.agentQuestion, snapshot_id: latestSnapshot().id });
          ws.demoBookings.unshift({ mentorName: "AI Technical Mentor", mode: res.mode, headline: res.headline, advice: res.guidance });
        } catch (err) { setToast(err.message, true); }
      } else {
        ws.demoBookings.unshift({ mentorName: "AI Technical Mentor", mode: "offline", headline: "Socratic Hint", advice: DEVSIM_HINTS[Math.min(ws.revealedHints, 3)] });
      }
      persistState(); renderWorkspace();
    });
    const saveBtn = document.getElementById("lab-save-btn");
    if (saveBtn) saveBtn.addEventListener("click", async () => { try { await saveCurrentSnapshot(); setToast("Snapshot saved cleanly."); } catch (e) { setToast(e.message, true); } renderWorkspace(); });
    const runBtn = document.getElementById("lab-run-btn");
    if (runBtn) runBtn.addEventListener("click", handleRunChecks);
    const prBtn = document.getElementById("open-pr-modal-btn");
    if (prBtn) prBtn.addEventListener("click", openSubmitPrModal);
    const viewPrBtn = document.getElementById("view-submitted-pr-btn");
    if (viewPrBtn) viewPrBtn.addEventListener("click", () => { ws.activeTab = "portfolio"; renderWorkspace(); });
    root.querySelectorAll("[data-lab-file]").forEach((b) => b.addEventListener("click", () => openFileTab(b.dataset.labFile)));
    root.querySelectorAll("[data-lab-mode]").forEach((b) => b.addEventListener("click", () => { labViewMode = b.dataset.labMode; renderWorkspace(); }));
    root.querySelectorAll("[data-hint-idx]").forEach((b) => b.addEventListener("click", async () => {
      const idx = Number(b.dataset.hintIdx);
      if (idx !== ws.revealedHints) return;
      if (DevSimApi.isOnline()) {
        try {
          const r = await DevSimApi.consultAgent("student", "BUG-101", "ai_technical_mentor", { hint_stage: idx + 1, snapshot_id: latestSnapshot().id });
          ws.hintsByStage[idx] = `Stage ${idx + 1} (${r.headline}): ${r.guidance}`;
        } catch { /* fallback hint */ }
      }
      ws.revealedHints += 1;
      persistState();
      renderWorkspace();
    }));
  }

  function bindSecondaryTabEvents(root) {
    const qInput = document.getElementById("agent-question-input");
    if (qInput) qInput.addEventListener("input", () => { ws.agentQuestion = qInput.value; });
    root.querySelectorAll("[data-mentor-filter]").forEach((b) => b.addEventListener("click", () => { ws.mentorFilter = b.dataset.mentorFilter; renderWorkspace(); }));
    root.querySelectorAll("[data-consult-agent]").forEach((b) => b.addEventListener("click", async () => {
      const roleId = b.dataset.consultAgent;
      const roleObj = ws.mentorsCatalog.find((x) => x.id === roleId) || { name: roleId, note: "" };
      if (DevSimApi.isOnline()) {
        try {
          await ensureTicketStarted();
          const res = await DevSimApi.consultAgent("student", "BUG-101", roleId, { question: ws.agentQuestion, snapshot_id: latestSnapshot().id });
          ws.demoBookings.unshift({ mentorName: roleObj.name, mode: res.mode, headline: res.headline, advice: res.guidance });
          setToast(`${roleObj.name} responded (${res.mode}).`);
        } catch (e) { setToast(e.message, true); }
      } else {
        ws.demoBookings.unshift({ mentorName: roleObj.name, mode: "offline", headline: "Scripted guidance", advice: roleObj.note });
      }
      persistState();
      renderWorkspace();
    }));
    root.querySelectorAll("[data-book-mentor]").forEach((b) => b.addEventListener("click", async () => {
      const m = ws.mentorsCatalog.find((x) => x.id === b.dataset.bookMentor);
      if (!m) return;
      if (DevSimApi.isOnline()) {
        try {
          await DevSimApi.bookMentor("student", { mentor_name: m.name, topic: ws.agentQuestion || "BUG-101 office hours" });
          ws.demoBookings.unshift({ mentorName: m.name, headline: "Booked 1:1 Slot", advice: `Confirmed office hour session on "${ws.agentQuestion || "BUG-101"}".` });
          setToast(`Booked 1:1 mentor slot with ${m.name}.`);
        } catch (e) { setToast(e.message, true); }
      }
      renderWorkspace();
    }));
    root.querySelectorAll("[data-comm-track]").forEach((b) => b.addEventListener("click", async () => {
      ws.communityTrack = b.dataset.commTrack;
      if (DevSimApi.isOnline()) ws.demoPosts = await DevSimApi.getCommunityPosts(ws.communityTrack).catch(() => ws.demoPosts);
      renderWorkspace();
    }));
    const postForm = document.getElementById("demo-post-form");
    if (postForm) postForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const track = document.getElementById("demo-post-track").value;
      const title = document.getElementById("demo-post-title").value.trim();
      const body = document.getElementById("demo-post-body").value.trim();
      if (title.length < 4 || body.length < 6) { setToast("Title (4+ chars) and body (6+ chars) required.", true); renderWorkspace(); return; }
      try {
        if (DevSimApi.isOnline()) { await DevSimApi.createCommunityPost("student", { track, title, body }); ws.demoPosts = await DevSimApi.getCommunityPosts(ws.communityTrack); }
        else ws.demoPosts.unshift({ id: `c-${Date.now()}`, track, author: "Demo Learner", title, body, source: "learner" });
        setToast("Discussion post published.");
      } catch (err) { setToast(err.message, true); }
      persistState();
      renderWorkspace();
    });
    root.querySelectorAll("[data-resolve-review]").forEach((b) => b.addEventListener("click", async () => {
      try { await DevSimApi.resolveReview("student", b.dataset.prCode, b.dataset.resolveReview); await refreshSprintAndPortfolio(); setToast("Review finding marked resolved."); } catch (e) { setToast(e.message, true); }
      renderWorkspace();
    }));
    const vivaForm = document.getElementById("viva-challenge-form");
    if (vivaForm) vivaForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const a0 = document.getElementById("viva-ans-0").value.trim(), a1 = document.getElementById("viva-ans-1").value.trim();
      if (a0.length < 15 || a1.length < 15) { setToast("Please enter 15+ characters explaining each engineering concept.", true); renderWorkspace(); return; }
      try {
        const res = await DevSimApi.submitViva("student", vivaForm.dataset.prCode, [{ prompt: "Why floor before clamp?", answer: a0 }, { prompt: "What breaks when slice offset goes negative?", answer: a1 }]);
        await refreshSprintAndPortfolio();
        setToast(`Viva ${res.comprehension_status}: ticket is now ${res.ticket_status}.`, res.comprehension_status !== "verified");
      } catch (err) { setToast(err.message, true); }
      renderWorkspace();
    });
    const togglePortBtn = document.getElementById("toggle-public-port-btn");
    if (togglePortBtn && ws.portfolio) togglePortBtn.addEventListener("click", async () => {
      try { ws.portfolio = await DevSimApi.updatePortfolio("student", { is_public: !ws.portfolio.is_public }); setToast(`Public portfolio is now ${ws.portfolio.is_public ? "enabled" : "private"}.`); } catch (e) { setToast(e.message, true); }
      renderWorkspace();
    });
    const previewPortBtn = document.getElementById("preview-public-port-btn");
    if (previewPortBtn && ws.portfolio) previewPortBtn.addEventListener("click", async () => {
      try {
        const pub = await DevSimApi.getPublicPortfolio(ws.portfolio.public_slug);
        window.openDevSimModal(`<span class="ws-badge badge-ok">Public Read-Only Portfolio (/portfolio/${escHtml(pub.public_slug)})</span><h3 id="work-modal-title" style="margin:10px 0 6px;">${escHtml(pub.headline)}</h3><p style="font-size:13.5px;">Composite Readiness: <strong>${pub.composite_score}%</strong> across ${pub.assessed_dimensions}/${pub.total_dimensions} observed dimensions.</p><p style="font-size:11.5px;color:#5f5750;">${escHtml(pub.caveat)}</p>`);
      } catch (e) { setToast(e.message, true); renderWorkspace(); }
    });
    const empForm = document.getElementById("employer-challenge-form");
    if (empForm) empForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const created = await DevSimApi.createEmployerChallenge("employer", { title: document.getElementById("emp-title").value.trim(), service_name: document.getElementById("emp-service").value.trim(), priority: document.getElementById("emp-priority").value, acceptance_criteria: [document.getElementById("emp-criteria").value.trim()] });
        await refreshSprintAndPortfolio();
        setToast(`Published ${created.code} to Sprint Board.`);
      } catch (err) { setToast(err.message, true); }
      renderWorkspace();
    });
  }

  function updateAuthNavUi() {
    const lbl = document.getElementById("nav-auth-label");
    const link = document.getElementById("nav-auth-link");
    if (!lbl || !link) return;
    if (ws.isRealUser && ws.currentUser) {
      lbl.textContent = ws.currentUser.display_name.split(" ")[0];
      link.onclick = (e) => { e.preventDefault(); openAccountModal(link); };
    } else {
      lbl.textContent = "Sign In";
      link.onclick = null;
    }
  }

  function openOnboardingModal() {
    const role = (ws.currentUser && ws.currentUser.role) || ws.personaRole || "student";
    window.openDevSimModal(`
      <h3 id="work-modal-title" style="margin:0 0 8px;font-family:Antonio,sans-serif;font-size:28px;">WELCOME TO DEVSIM</h3>
      <p style="font-size:13.5px;color:#4f4640;margin-bottom:12px;">Complete your 1-step onboarding to personalize your Code Lab track and readiness goals.</p>
      <form id="ws-onboard-form" style="display:grid;gap:10px;">
        <label style="font-size:12px;font-weight:700;">Engineering Track
          <select id="ob-track" class="ws-select" style="width:100%;margin-top:4px;">
            ${DEVSIM_COMPANY.tracks.map((tr) => `<option value="${tr}" ${ws.selectedTrack === tr ? "selected" : ""}>${tr}</option>`).join("")}
          </select>
        </label>
        <label style="font-size:12px;font-weight:700;">Primary Goal
          <input id="ob-goal" class="ws-input" style="width:100%;margin-top:4px;" value="${escHtml((ws.currentUser && ws.currentUser.onboarding_goal) || "Master debugging, testing, and clean PRs")}" required />
        </label>
        <button type="submit" class="ws-btn ws-btn-primary">Save &amp; Start Coding →</button>
      </form>
    `);
    document.getElementById("ws-onboard-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const selected_track = document.getElementById("ob-track").value;
      const goal = document.getElementById("ob-goal").value.trim();
      const updated = await DevSimApi.completeOnboarding(role, { selected_track, goal });
      ws.currentUser = updated;
      ws.selectedTrack = selected_track;
      window.closeDevSimModal(false);
      setToast("Onboarding complete!");
      renderWorkspace();
    });
  }

  function openAccountModal(triggerEl) {
    const u = ws.currentUser || { display_name: "Demo User", email: "learner@devsim.demo", role: ws.personaRole, selected_track: ws.selectedTrack, email_verified: false };
    const role = u.role || ws.personaRole || "student";
    window.openDevSimModal(`
      <h3 id="work-modal-title" style="margin:0 0 8px;font-family:Antonio,sans-serif;font-size:28px;">ACCOUNT &amp; SECURITY</h3>
      <p style="font-size:13.5px;color:#4f4640;margin:0 0 12px;">
        <strong>${escHtml(u.display_name)}</strong> (${escHtml(u.email)})<br/>
        Role: <span class="mono">${escHtml(role)}</span> • Track: <span class="mono">${escHtml(u.selected_track)}</span> •
        Email: <strong style="color:${u.email_verified ? "#18795b" : "#b42318"};">${u.email_verified ? "Verified ✓" : "Unverified"}</strong>
      </p>
      ${!u.email_verified && DevSimApi.isOnline() ? `
        <div style="padding:10px;border-radius:10px;background:#faf6ee;border:1px solid #dfd2bc;margin-bottom:12px;display:grid;gap:8px;">
          <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
            <span style="font-size:12px;font-weight:700;">Verify your email address</span>
            <button type="button" id="acct-send-verify" class="ws-btn">Send Token</button>
          </div>
          <div style="display:flex;gap:6px;">
            <input id="acct-verify-tok" class="ws-input" style="flex:1;" placeholder="Paste verification token..." />
            <button type="button" id="acct-confirm-verify" class="ws-btn ws-btn-primary">Verify</button>
          </div>
        </div>
      ` : ""}
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
        <button type="button" id="acct-onboard-btn" class="ws-btn">Onboarding Setup</button>
        <button type="button" id="acct-export-btn" class="ws-btn">Export My Data</button>
        <a href="/login" class="ws-btn" style="text-decoration:none;">Switch / Sign In</a>
        <button type="button" id="acct-logout-btn" class="ws-btn">Sign Out</button>
        <button type="button" id="acct-delete-btn" class="ws-reset-btn">Delete Account</button>
      </div>
    `, triggerEl);
    const sendV = document.getElementById("acct-send-verify");
    if (sendV) sendV.addEventListener("click", async () => {
      const res = await DevSimApi.requestEmailVerify(role);
      if (res.verification_token) document.getElementById("acct-verify-tok").value = res.verification_token;
      setToast("Verification token generated.");
    });
    const confV = document.getElementById("acct-confirm-verify");
    if (confV) confV.addEventListener("click", async () => {
      const tok = document.getElementById("acct-verify-tok").value.trim();
      if (!tok) return;
      try {
        ws.currentUser = await DevSimApi.confirmEmailVerify(role, tok);
        window.closeDevSimModal(false); setToast("Email verified!"); renderWorkspace();
      } catch (err) { setToast(err.message, true); renderWorkspace(); }
    });
    document.getElementById("acct-onboard-btn").addEventListener("click", () => { window.closeDevSimModal(false); openOnboardingModal(); });
    document.getElementById("acct-export-btn").addEventListener("click", async () => {
      const data = await DevSimApi.exportMyData(role);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "devsim-export.json"; a.click();
    });
    document.getElementById("acct-logout-btn").addEventListener("click", async () => {
      await DevSimApi.logoutUser(role);
      window.location.href = "/login";
    });
    document.getElementById("acct-delete-btn").addEventListener("click", async () => {
      if (!window.confirm("Permanently delete your account and all workspaces? This cannot be undone.")) return;
      await DevSimApi.deleteMyAccount(role);
      DevSimApi.clearAuthSession();
      adapter.clear();
      window.location.href = "/login";
    });
  }

  function openResetModal(triggerEl) {
    window.openDevSimModal(`<h3 id="work-modal-title" style="margin:0 0 10px;font-family:Antonio,sans-serif;font-size:32px;">RESET WORKSPACE?</h3><p style="font-size:14px;line-height:1.5;color:#4f4640;">Clears snapshots, test runs, PRs, Viva records, and local edits back to the clean Sprint 14 seed.</p><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px;"><button type="button" class="ws-btn" id="cancel-reset-btn">Cancel</button><button type="button" class="ws-reset-btn" id="confirm-reset-btn">Confirm Reset</button></div>`, triggerEl);
    document.getElementById("cancel-reset-btn").addEventListener("click", () => window.closeDevSimModal());
    document.getElementById("confirm-reset-btn").addEventListener("click", async () => {
      try { if (DevSimApi.isOnline()) await DevSimApi.resetTicket("student", "BUG-101"); } catch { /* ignore */ }
      adapter.clear();
      Object.assign(ws, createCleanSeedState(ws.submissionGeneration + 1), { personaRole: ws.personaRole, selectedTrack: ws.selectedTrack, portfolio: null, latestViva: null, mentorsCatalog: ws.mentorsCatalog, hintsByStage: DEVSIM_HINTS.slice() });
      window.closeDevSimModal(false);
      await refreshSprintAndPortfolio().catch(() => {});
      setToast("Workspace reset to Sprint 14 seed baseline.");
      persistState(); renderWorkspace();
    });
  }

  function openSubmitPrModal() {
    const snap = latestSnapshot(), run = latestRun();
    if (ws.submittedPr || !isRunCurrent(run) || run.status === "error") return;
    const isFailing = run.status === "failed";
    window.openDevSimModal(`<span class="ws-badge badge-orange">Pull Request • BUG-101</span><h3 id="work-modal-title" style="margin:8px 0 4px;font-family:Antonio,sans-serif;font-size:32px;">SUBMIT PR FOR REVIEW &amp; VIVA</h3><p class="mono" style="margin:0 0 14px;font-size:11.5px;color:#4f4640;">Snapshot v${snap.version} (${snap.contentHash}) • Status: ${isFailing ? "Checks failing" : "Checks passed"}</p><form id="demo-pr-form" style="display:grid;gap:10px;"><label style="font-size:12px;font-weight:600;">Title (required)<input id="pr-title" maxlength="120" type="text" value="fix(pagination): floor before clamping and compute 1-based offset" style="width:100%;margin-top:4px;padding:8px;border-radius:8px;border:1px solid #bbb;" /></label><label style="font-size:12px;font-weight:600;">Summary (required, 10+ chars)<textarea id="pr-summary" maxlength="2000" rows="2" style="width:100%;margin-top:4px;padding:8px;border-radius:8px;border:1px solid #bbb;"></textarea></label><label style="font-size:12px;font-weight:600;">Reflection (required, 10+ chars)<textarea id="pr-reflection" maxlength="2000" rows="2" placeholder="Explain why flooring happens before clamping and why (safePage - 1) * pageSize fixes page 1..." style="width:100%;margin-top:4px;padding:8px;border-radius:8px;border:1px solid #bbb;"></textarea></label>${isFailing ? `<label style="font-size:12px;color:#a32020;display:flex;gap:8px;align-items:center;"><input id="pr-ack-fail" type="checkbox" /> Acknowledge warning: checks are currently failing.</label>` : ""}<p id="pr-form-err" role="alert" style="margin:0;font-size:12px;color:#a32020;"></p><button type="submit" class="ws-btn ws-btn-primary">Submit PR &amp; Trigger AI Reviews (PR-101)</button></form>`);
    document.getElementById("demo-pr-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = document.getElementById("pr-title").value.trim(), summary = document.getElementById("pr-summary").value.trim(), reflection = document.getElementById("pr-reflection").value.trim(), errEl = document.getElementById("pr-form-err");
      if (title.length < 3 || summary.length < 10 || reflection.length < 10) { errEl.textContent = "Provide non-empty title, summary (10+ chars), and reflection (10+ chars)."; return; }
      if (isFailing && !document.getElementById("pr-ack-fail").checked) { errEl.textContent = "Acknowledge failing checks before submitting."; return; }
      try {
        if (DevSimApi.isOnline()) { await DevSimApi.submitPr("student", "BUG-101", { snapshot_id: snap.id, run_id: run.id, title, summary, reflection }, `idem-${snap.id}-${run.id}`); await refreshSprintAndPortfolio(); }
        else { ws.submittedPr = { id: "PR-101", ticketId: "BUG-101", snapshotId: snap.id, runId: run.id, title, summary, reflection, checkState: isFailing ? "Checks failing" : "Checks passed", status: "submitted" }; const t = ws.tickets.find((x) => x.id === "BUG-101"); if (t) t.status = "review"; }
        ws.activeTab = "portfolio"; setToast("PR PR-101 created with automated AI reviews — answer Viva prompts to ship.");
        window.closeDevSimModal(false); persistState(); renderWorkspace();
      } catch (err) { errEl.textContent = err.message; }
    });
  }

  window.activateWorkspaceTab = async function (tabId) {
    ws.activeTab = tabId;
    setToast("");
    if (tabId === "lab") await ensureTicketStarted();
    else if (tabId === "portfolio" && DevSimApi.isOnline()) await refreshSprintAndPortfolio().catch(() => {});
    persistState();
    renderWorkspace();
    const el = document.getElementById("workspace");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  renderWorkspace();
  bootBackendSync();
})();
