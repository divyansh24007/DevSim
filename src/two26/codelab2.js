// DevSim Code Lab — Modular IDE Coordinator

window.DevSimCodeLab2 = (function () {
  const EDITOR_LANGUAGES = [
    "python", "javascript", "typescript", "c", "cpp", "java", "go", "rust",
    "csharp", "ruby", "php", "kotlin", "swift", "shell", "sql",
    "html", "css", "scss", "json", "yaml", "xml", "dockerfile", "markdown", "plaintext",
  ];
  const RUNNABLE_LANG_CMDS = {
    python: "python", javascript: "node", typescript: "node",
    c: "c", cpp: "cpp", java: "java", go: "go", rust: "rust", ruby: "ruby", php: "php",
  };
  const RUN_OPTIONS = ["auto", "python", "unittest", "pytest", "node", "node_test", "cpp", "c", "java", "go", "rust", "ruby", "php"];
  const AI_ROLES = [
    { id: "ai_technical_mentor", label: "Technical Mentor" },
    { id: "ai_debugging_assistant", label: "Debugging Assistant" },
    { id: "ai_senior_reviewer", label: "Senior Engineer" },
    { id: "ai_qa_engineer", label: "QA Engineer" },
    { id: "ai_security_reviewer", label: "Security Reviewer" },
    { id: "ai_project_manager", label: "Project Manager" },
    { id: "ai_career_evaluator", label: "Career Evaluator" },
  ];
  const AI_ACTIONS = [
    ["explain", "Explain"], ["debug", "Debug"], ["review", "Review"], ["tests", "Gen Tests"],
    ["optimize", "Optimize"], ["errors", "Explain Error"], ["docs", "Docs"], ["refactor", "Refactor"], ["architecture", "Arch"],
  ];

  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let saveTimer = null;
  let globalKeysBound = false;

  const st = () => DevSimIdeState.state;
  const resolveCommand = (cmdChoice) => {
    const s = st();
    if (cmdChoice && cmdChoice !== "auto") return cmdChoice;
    const picked = s.files.find((f) => f.path === (s.runEntry || s.activeFile));
    const entry = (picked && picked.language !== "markdown" && picked.language !== "plaintext")
      ? picked : s.files.find((f) => f.path === DevSimIdeState.pickDefaultEntry(s.files));
    const lang = (entry && entry.language) || (s.project && s.project.primary_language) || "python";
    return RUNNABLE_LANG_CMDS[lang] || "python";
  };

  async function ensureBooted(role) {
    const s = st();
    if (s.booted || s.booting || !DevSimApi.isOnline()) return;
    s.booting = true;
    s.bootError = "";
    try {
      const [caps, sets, listRes] = await Promise.all([
        DevSimApi.getRuntimeCapabilities().catch(() => null),
        DevSimApi.getWorkspaceSettings(role).catch(() => null),
        DevSimApi.listProjects(role),
      ]);
      if (caps) s.capabilities = caps;
      if (sets) s.settings = Object.assign({}, s.settings, sets);
      s.projects = listRes.projects || [];
      const targetId = (sets && sets.active_project_id && s.projects.some((p) => p.id === sets.active_project_id))
        ? sets.active_project_id
        : (s.projects[0] && s.projects[0].id);
      if (targetId) await loadProject(role, targetId);
      s.booted = true;
    } catch (err) {
      s.bootError = (err && err.message) || "Failed to connect to workspace backend.";
    } finally {
      s.booting = false;
    }
  }

  async function loadProject(role, projectId) {
    const s = st();
    const seq = ++s.loadSeq;
    const [detail, git] = await Promise.all([
      DevSimApi.getProjectDetail(role, projectId),
      DevSimApi.getProjectGit(role, projectId).catch(() => ({ branch: "main", branches: ["main"], modified_files: [], modified: [], untracked: [], deleted: [], head_files: {}, diff_patch: "", commits: [] })),
    ]);
    if (seq !== s.loadSeq) return;
    if (s.activeId && s.activeId !== projectId && window.monaco) {
      DevSimIdeEditor.disposeProjectModels(window.monaco, s.activeId);
    }
    s.activeId = projectId;
    s.project = detail.project;
    s.files = detail.files || [];
    s.executions = detail.executions || [];
    s.selectedExecIdx = 0;
    s.git = git;
    s.stagedPaths = [];
    s.dirtyMap = {};
    s.evaluation = null;
    s.showWebPreview = false;
    s.diffTargetFile = (git.modified_files && git.modified_files[0]) || "";
    const firstFile = DevSimIdeState.pickDefaultEntry(s.files);
    s.openTabs = s.files.filter((f) => !f.path.endsWith(".gitkeep")).slice(0, 4).map((f) => f.path);
    if (firstFile && !s.openTabs.includes(firstFile)) s.openTabs.unshift(firstFile);
    s.activeFile = firstFile;
    s.splitFile = s.openTabs[1] || firstFile;
    s.runEntry = firstFile;
    DevSimApi.updateWorkspaceSettings(role, { active_project_id: projectId }).catch(() => {});
  }

  function getCommands() {
    const s = st();
    return [
      { id: "cmd:save", label: "File: Save Active File", shortcut: "Ctrl+S" },
      { id: "cmd:save-all", label: "File: Save All Unsaved Files", shortcut: "Ctrl+Shift+S" },
      { id: "cmd:new-file", label: "File: New File", shortcut: "" },
      { id: "cmd:new-folder", label: "File: New Folder", shortcut: "" },
      { id: "cmd:reopen-tab", label: "View: Reopen Closed Tab", shortcut: "" },
      { id: "cmd:split", label: "View: Toggle Split Editor", shortcut: "" },
      { id: "cmd:toggle-left", label: "View: Toggle Sidebar", shortcut: "Ctrl+B" },
      { id: "cmd:toggle-bottom", label: "View: Toggle Bottom Panel", shortcut: "Ctrl+`" },
      { id: "cmd:toggle-right", label: "View: Toggle AI Companion", shortcut: "" },
      { id: "cmd:fullscreen", label: "View: Toggle Fullscreen IDE", shortcut: "F11" },
      { id: "cmd:goto-line", label: "Go: Go to Line...", shortcut: "" },
      { id: "cmd:format", label: "Editor: Format Document", shortcut: "" },
      { id: "cmd:find", label: "Editor: Find in File", shortcut: "Ctrl+F" },
      { id: "cmd:search", label: "Search: Search Across Project", shortcut: "Ctrl+Shift+F" },
      { id: "cmd:run", label: "Run: Execute Active File / Config", shortcut: "" },
      { id: "cmd:test", label: "Run: Run Project Test Suite", shortcut: "" },
      { id: "cmd:git-commit", label: "Git: Focus Commit Message", shortcut: "" },
      { id: "cmd:theme:devsim-dark", label: "Theme: DevSim Dark", shortcut: "" },
      { id: "cmd:theme:devsim-light", label: "Theme: DevSim Light", shortcut: "" },
      { id: "cmd:theme:vs-dark", label: "Theme: VS Dark", shortcut: "" },
      { id: "cmd:theme:hc-black", label: "Theme: High Contrast", shortcut: "" },
      { id: "cmd:new-project", label: "Project: New / Import GitHub or ZIP", shortcut: "" },
    ].filter((c) => s.activeId || c.id === "cmd:new-project");
  }

  function renderHtml(ws) {
    const s = st();
    if (!DevSimApi.isOnline()) {
      return `<div class="cl2-offline"><strong>Connecting to DevSim Backend...</strong><p>Waiting for FastAPI backend. <button type="button" class="cl2-mini-btn" data-ws-tab-jump="lab">Open BUG-101 Offline Lab</button></p></div>`;
    }
    const role = ws.personaRole || "student";
    if (!s.booted) {
      if (!s.booting && !s.bootError) ensureBooted(role).then(() => window.dispatchEvent(new CustomEvent("devsim:rerender-ws")));
      if (s.bootError) {
        return `<div class="cl2-offline"><strong>Code Lab error:</strong> <span class="cl2-err-txt">${esc(s.bootError)}</span> <button type="button" id="cl2-retry-boot" class="cl2-btn cl2-btn-run">Retry</button></div>`;
      }
      return `<div class="cl2-offline">Loading DevSim Code Lab IDE...</div>`;
    }

    const curFile = DevSimIdeState.activeFileObj();
    const diags = DevSimIdeEditor.collectDiagnostics(window.monaco, s);
    const modCount = (s.git && s.git.modified_files ? s.git.modified_files.length : 0);
    const dirtyCount = Object.keys(s.dirtyMap).length;
    const selExec = s.executions[s.selectedExecIdx] || s.executions[0] || null;
    const activeTerm = s.terminals.find((t) => t.id === s.activeTermId) || s.terminals[0];
    const hasHtml = s.files.some((f) => f.path.endsWith(".html"));
    const gridCols = `${s.showLeft ? `${s.leftWidth}px ` : ""}1fr${s.showRight ? ` ${s.rightWidth}px` : ""}`;
    const themeAttr = s.settings.theme === "devsim-teal" ? "devsim-dark" : (s.settings.theme || "devsim-dark");

    return `
      <div class="cl2-shell ${s.isFullscreen ? "is-fullscreen" : ""}" data-ide-theme="${esc(themeAttr)}">
        <div class="cl2-topbar">
          <div class="cl2-top-left">
            <span class="mono cl2-brand">CODE LAB</span>
            <select id="cl2-project-select" class="cl2-select" aria-label="Active Project">
              ${s.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === s.activeId ? "selected" : ""}>${esc(p.name)} (${esc(p.primary_language)})</option>`).join("")}
            </select>
            <button type="button" id="cl2-new-proj-btn" class="cl2-btn">+ Project / Import</button>
            <button type="button" id="cl2-quick-open-btn" class="cl2-btn cl2-cmd-pill" title="Quick Open (Ctrl+P) / Palette (Ctrl+Shift+P)">⌘ Quick Open / Commands</button>
          </div>
          <div class="cl2-top-right">
            ${s.isRunning
              ? `<button type="button" id="cl2-stop-btn" class="cl2-btn cl2-btn-stop">⏹ Stop</button>`
              : `<button type="button" id="cl2-run-btn" class="cl2-btn cl2-btn-run">▶ Run</button>`}
            <button type="button" id="cl2-test-btn" class="cl2-btn cl2-btn-test" ${s.isRunning ? "disabled" : ""}>✓ Tests</button>
            <button type="button" id="cl2-save-all-btn" class="cl2-btn">Save${dirtyCount ? ` (${dirtyCount})` : ""}</button>
            <button type="button" id="cl2-split-btn" class="cl2-btn ${s.splitOpen ? "is-on" : ""}" title="Split Editor">◫ Split</button>
            <button type="button" id="cl2-toggle-left" class="cl2-btn ${s.showLeft ? "is-on" : ""}">Sidebar</button>
            <button type="button" id="cl2-toggle-bottom" class="cl2-btn ${s.showBottom ? "is-on" : ""}">Panel</button>
            <button type="button" id="cl2-toggle-right" class="cl2-btn ${s.showRight ? "is-on" : ""}">AI</button>
            <button type="button" id="cl2-full-btn" class="cl2-btn ${s.isFullscreen ? "is-on" : ""}" title="Fullscreen (F11)">${s.isFullscreen ? "✕ Exit" : "⛶"}</button>
            <button type="button" id="cl2-settings-btn" class="cl2-btn ${s.showSettings ? "is-on" : ""}" title="Settings">⚙</button>
          </div>
        </div>

        ${s.showSettings ? `
          <div class="cl2-settings-bar">
            <label>Font <input id="cl2-set-font" type="number" min="11" max="22" value="${s.settings.font_size}" /></label>
            <label>Tab <input id="cl2-set-tab" type="number" min="2" max="8" value="${s.settings.tab_size}" /></label>
            <label><input id="cl2-set-wrap" type="checkbox" ${s.settings.word_wrap ? "checked" : ""} /> Word Wrap</label>
            <label><input id="cl2-set-map" type="checkbox" ${s.settings.minimap ? "checked" : ""} /> Minimap</label>
            <label><input id="cl2-set-auto" type="checkbox" ${s.settings.auto_save ? "checked" : ""} /> Autosave</label>
            <label>Theme
              <select id="cl2-set-theme">
                <option value="devsim-dark" ${themeAttr === "devsim-dark" ? "selected" : ""}>DevSim Dark</option>
                <option value="devsim-light" ${themeAttr === "devsim-light" ? "selected" : ""}>DevSim Light</option>
                <option value="vs-dark" ${themeAttr === "vs-dark" ? "selected" : ""}>VS Dark</option>
                <option value="hc-black" ${themeAttr === "hc-black" ? "selected" : ""}>High Contrast</option>
              </select>
            </label>
          </div>
        ` : ""}

        <div class="cl2-body" style="grid-template-columns:${gridCols};">
          ${s.showLeft ? `
            <aside class="cl2-left">
              <div class="cl2-activity-bar">
                <button type="button" class="${s.leftPanel === "explorer" ? "is-active" : ""}" data-cl2-left="explorer" title="Explorer">Files${dirtyCount ? `<span class="cl2-badge">${dirtyCount}</span>` : ""}</button>
                <button type="button" class="${s.leftPanel === "search" ? "is-active" : ""}" data-cl2-left="search" title="Search (Ctrl+Shift+F)">Search</button>
                <button type="button" class="${s.leftPanel === "git" ? "is-active" : ""}" data-cl2-left="git" title="Source Control">Git${modCount ? `<span class="cl2-badge">${modCount}</span>` : ""}</button>
                <button type="button" class="${s.leftPanel === "run" ? "is-active" : ""}" data-cl2-left="run" title="Run &amp; Debug">Run${s.isRunning ? `<span class="cl2-badge">•</span>` : ""}</button>
                <button type="button" class="${s.leftPanel === "extensions" ? "is-active" : ""}" data-cl2-left="extensions" title="Runtimes &amp; Tools">Tools</button>
              </div>
              <div class="cl2-side-content">
                ${s.leftPanel === "explorer" ? DevSimIdePanels.renderExplorerHtml(s)
                  : s.leftPanel === "search" ? DevSimIdePanels.renderSearchHtml(s)
                  : s.leftPanel === "git" ? DevSimIdePanels.renderGitHtml(s)
                  : s.leftPanel === "run" ? DevSimIdePanels.renderRunHtml(s, RUN_OPTIONS, resolveCommand)
                  : DevSimIdePanels.renderExtensionsHtml(s)}
              </div>
              <div class="cl2-resizer-v" data-cl2-resize="left" title="Drag to resize sidebar"></div>
            </aside>
          ` : ""}

          <main class="cl2-center">
            <div class="cl2-tabs-bar">
              <div class="cl2-tabs-scroll">
                ${s.openTabs.map((p) => `
                  <div class="cl2-tab ${p === s.activeFile ? "is-active" : ""}" draggable="true" data-cl2-tab-drag="${esc(p)}">
                    <button type="button" class="cl2-tab-btn" data-cl2-open="${esc(p)}">${esc(p.split("/").pop())}${s.dirtyMap[p] ? " ●" : ""}</button>
                    ${s.openTabs.length > 1 ? `<button type="button" class="cl2-tab-x" data-cl2-close="${esc(p)}">×</button>` : ""}
                  </div>
                `).join("")}
              </div>
              <div class="cl2-tab-tools">
                ${s.closedTabs.length ? `<button type="button" id="cl2-reopen-tab" class="cl2-mini-btn" title="Reopen closed tab">↺ Tab</button>` : ""}
                <button type="button" id="cl2-format-btn" class="cl2-mini-btn" title="Format Document">Format</button>
                <select id="cl2-lang-select" class="cl2-select-sm" aria-label="Editor Language Mode" ${curFile ? "" : "disabled"}>
                  ${EDITOR_LANGUAGES.map((l) => `<option value="${l}" ${curFile && curFile.language === l ? "selected" : ""}>${l}</option>`).join("")}
                </select>
              </div>
            </div>

            <div class="cl2-breadcrumbs mono">
              <span>${esc(s.project ? s.project.name : "Workspace")}</span>
              ${s.activeFile ? `<span>›</span><span class="cl2-crumb-active">${esc(s.activeFile.split("/").join(" › "))}</span>` : ""}
              <span class="cl2-crumb-cursor" id="cl2-cursor-pos">Ln ${s.cursorPos.lineNumber}, Col ${s.cursorPos.column}</span>
            </div>

            <div class="cl2-editor-grid ${s.splitOpen ? "is-split" : ""}">
              <div class="cl2-editor-stage">
                <div id="cl2-monaco-host" class="cl2-monaco-host"></div>
                <textarea id="cl2-fallback-editor" class="cl2-fallback-editor" spellcheck="false">${esc(curFile ? curFile.content : "")}</textarea>
              </div>
              ${s.splitOpen ? `
                <div class="cl2-split-pane">
                  <div class="cl2-split-head">
                    <select id="cl2-split-select" class="cl2-select-sm" aria-label="Split file">
                      ${s.files.map((f) => `<option value="${esc(f.path)}" ${f.path === s.splitFile ? "selected" : ""}>${esc(f.path)}</option>`).join("")}
                    </select>
                    <button type="button" id="cl2-split-close" class="cl2-mini-btn">×</button>
                  </div>
                  <div id="cl2-monaco-split" class="cl2-monaco-host" style="display:block;height:calc(100% - 28px);"></div>
                </div>
              ` : ""}
            </div>

            ${s.showBottom ? `
              <section class="cl2-bottom">
                <div class="cl2-resizer-h" data-cl2-resize="bottom" title="Drag to resize panel"></div>
                <div class="cl2-bottom-bar">
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="${s.bottomTab === "terminal" ? "is-active" : ""}" data-cl2-bottom="terminal">Terminal (${s.terminals.length})</button>
                    <button type="button" class="${s.bottomTab === "output" ? "is-active" : ""}" data-cl2-bottom="output">Run Output</button>
                    <button type="button" class="${s.bottomTab === "problems" ? "is-active" : ""}" data-cl2-bottom="problems">Problems (${diags.length})</button>
                    <button type="button" class="${s.bottomTab === "gitdiff" ? "is-active" : ""}" data-cl2-bottom="gitdiff">Git Diff</button>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${hasHtml && s.bottomTab === "output" ? `<button type="button" id="cl2-web-preview-btn" class="cl2-mini-btn">${s.showWebPreview ? "Console" : "Web Preview"}</button>` : ""}
                    ${s.bottomTab === "gitdiff" ? `<button type="button" id="cl2-diff-inline-btn" class="cl2-mini-btn">${s.diffInline ? "Side-by-Side" : "Inline Diff"}</button>` : ""}
                    ${s.bottomTab === "terminal" ? `<button type="button" id="cl2-new-term-btn" class="cl2-mini-btn">+ Term</button><button type="button" id="cl2-clear-term-btn" class="cl2-mini-btn">Clear</button>` : ""}
                  </div>
                </div>

                <div class="cl2-bottom-body mono" style="height:${s.bottomHeight}px;">
                  ${s.bottomTab === "terminal" ? `
                    <div class="cl2-term-tabs">
                      ${s.terminals.map((tm) => `
                        <span class="cl2-term-pill ${tm.id === s.activeTermId ? "is-active" : ""}">
                          <button type="button" data-cl2-term-sel="${esc(tm.id)}">${esc(tm.name)}</button>
                          <button type="button" data-cl2-term-ren="${esc(tm.id)}" title="Rename">✎</button>
                          ${s.terminals.length > 1 ? `<button type="button" data-cl2-term-del="${esc(tm.id)}">×</button>` : ""}
                        </span>
                      `).join("")}
                    </div>
                    <div class="cl2-term-out" id="cl2-term-scroll">
                      ${(activeTerm.lines || []).map((ln) => `<div>${esc(ln)}</div>`).join("")}
                    </div>
                    <form id="cl2-term-form" class="cl2-term-prompt">
                      <span class="cl2-ok-txt">$</span>
                      <input id="cl2-term-in" class="cl2-term-in mono" type="text" autocomplete="off" placeholder="Run: python, unittest, node, cpp, go, git status, ls, cat <file>, clear" />
                    </form>
                  ` : s.bottomTab === "problems" ? (
                    diags.length ? diags.map((d) => `
                      <button type="button" class="cl2-problem-row" data-cl2-jump="${esc(d.path)}" data-cl2-line="${d.line}">
                        <span class="mono">[${esc(d.source)}]</span> <strong>${esc(d.path)}:${d.line}</strong> — ${esc(d.message)}
                      </button>
                    `).join("") : `<div class="cl2-ok-txt">✓ No compiler or analyzer problems detected.</div>`
                  ) : s.bottomTab === "gitdiff" ? `
                    <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
                      <select id="cl2-diff-file-sel" class="cl2-select-sm">
                        ${((s.git && s.git.modified_files) || []).map((p) => `<option value="${esc(p)}" ${p === s.diffTargetFile ? "selected" : ""}>${esc(p)}</option>`).join("") || `<option value="">Working tree clean</option>`}
                      </select>
                      <span class="cl2-muted">Comparing HEAD ↔ Working Tree</span>
                    </div>
                    <div id="cl2-monaco-diff" style="height:calc(100% - 30px);min-height:130px;border:1px solid var(--ide-border);"></div>
                  ` : s.showWebPreview && hasHtml ? `
                    <iframe class="cl2-web-frame" sandbox="allow-scripts" title="Sandboxed Web Preview" srcdoc="${esc(buildWebPreviewSrcDoc())}"></iframe>
                  ` : selExec ? `
                    <div class="cl2-exec-meta"><span>$ ${esc(selExec.command)}</span><span class="cl2-exit-pill ${selExec.exit_code === 0 ? "is-ok" : "is-bad"}">exit ${selExec.exit_code} • ${selExec.duration_ms}ms</span></div>
                    <pre class="cl2-stdout">${esc(selExec.stdout || "(no stdout)")}</pre>
                    ${selExec.stderr ? `<pre class="cl2-stderr">${esc(selExec.stderr)}</pre>` : ""}
                  ` : `<div class="cl2-muted">Click ▶ Run or use the Terminal to execute code in the isolated sandbox.</div>`}
                </div>
              </section>
            ` : ""}
          </main>

          ${s.showRight ? `
            <aside class="cl2-right">
              <div class="cl2-resizer-v cl2-resizer-r" data-cl2-resize="right" title="Drag to resize AI panel"></div>
              <div class="cl2-side-head">
                <span class="mono">DEVSIM AI</span>
                <select id="cl2-ai-mode" class="cl2-select-sm" aria-label="AI Assistance Mode">
                  <option value="learning" ${s.settings.ai_mode === "learning" ? "selected" : ""}>Learning</option>
                  <option value="developer" ${s.settings.ai_mode === "developer" ? "selected" : ""}>Developer</option>
                  <option value="challenge" ${s.settings.ai_mode === "challenge" ? "selected" : ""}>Challenge</option>
                </select>
              </div>
              <select id="cl2-ai-role" class="cl2-select-sm" aria-label="AI Engineering Agent">
                ${AI_ROLES.map((r) => `<option value="${r.id}" ${s.aiRole === r.id ? "selected" : ""}>${r.label}</option>`).join("")}
              </select>
              <div class="cl2-ai-ctx">
                <label><input type="checkbox" data-cl2-ctxopt="includeFile" ${s.aiContext.includeFile ? "checked" : ""} /> File</label>
                <label><input type="checkbox" data-cl2-ctxopt="includeSelection" ${s.aiContext.includeSelection ? "checked" : ""} /> Selection</label>
                <label><input type="checkbox" data-cl2-ctxopt="includeDiagnostics" ${s.aiContext.includeDiagnostics ? "checked" : ""} /> Errors</label>
                <label><input type="checkbox" data-cl2-ctxopt="includeExec" ${s.aiContext.includeExec ? "checked" : ""} /> Run</label>
                <label><input type="checkbox" data-cl2-ctxopt="includeDiff" ${s.aiContext.includeDiff ? "checked" : ""} /> Diff</label>
              </div>
              <div class="cl2-ai-actions">
                ${AI_ACTIONS.map(([act, lbl]) => `<button type="button" class="cl2-mini-btn" data-cl2-ai="${act}">${lbl}</button>`).join("")}
              </div>
              <div class="cl2-ai-feed">
                ${s.lastPatchUndo ? `<button type="button" id="cl2-undo-patch" class="cl2-mini-btn cl2-err-txt">↺ Undo Last AI Patch (${esc(s.lastPatchUndo.path)})</button>` : ""}
                ${s.aiMessages.length ? s.aiMessages.map((m, idx) => `
                  <div class="cl2-ai-msg">
                    <strong>${esc(m.headline)}</strong><span class="mono cl2-ai-tag">${esc(m.mode)}</span>
                    <p>${esc(m.guidance)}</p>
                    ${m.suggested_code ? `
                      <pre class="cl2-ai-code mono">${esc(m.suggested_code)}</pre>
                      <div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap;">
                        <button type="button" class="cl2-mini-btn" data-cl2-ai-copy="${idx}">Copy</button>
                        <button type="button" class="cl2-mini-btn" data-cl2-ai-insert="${idx}">Insert at Cursor</button>
                        <button type="button" class="cl2-mini-btn" data-cl2-ai-apply="${idx}">Apply to File</button>
                      </div>
                    ` : ""}
                  </div>
                `).join("") : `<p class="cl2-muted">Select code, inspect an error, or pick an AI action above. AI never overwrites code without your explicit click.</p>`}
              </div>
              <form id="cl2-ai-form" class="cl2-ai-form">
                <input id="cl2-ai-input" class="cl2-input" type="text" placeholder="Ask DevSim AI..." />
                <button type="submit" class="cl2-btn cl2-btn-run">Ask</button>
              </form>
            </aside>
          ` : ""}
        </div>

        <footer class="cl2-statusbar mono">
          <div style="display:flex;gap:12px;align-items:center;">
            <span>⎇ ${esc((s.git && s.git.branch) || "main")}</span>
            <span>${s.files.length} files</span>
            <span>${diags.length} problems</span>
            <span>${dirtyCount ? "Unsaved edits" : s.settings.auto_save ? "Autosave: On" : "Synced"}</span>
          </div>
          <div style="display:flex;gap:12px;align-items:center;">
            <span id="cl2-sb-cursor">Ln ${s.cursorPos.lineNumber}, Col ${s.cursorPos.column}</span>
            <span>Spaces: ${s.settings.tab_size}</span>
            <span>UTF-8</span>
            <span>${curFile ? esc(curFile.language) : "text"}</span>
            <span class="cl2-ok-txt">● Sandbox Ready</span>
          </div>
        </footer>
        ${DevSimIdePanels.renderPaletteHtml(s, getCommands())}
      </div>`;
  }

  function buildWebPreviewSrcDoc() {
    const s = st();
    const htmlFile = s.files.find((f) => f.path.endsWith(".html"));
    if (!htmlFile) return "";
    const css = s.files.filter((f) => f.path.endsWith(".css")).map((f) => f.content).join("\n");
    const js = s.files.filter((f) => f.path.endsWith(".js")).map((f) => f.content).join("\n");
    return `${htmlFile.content}<style>${css}</style><script>${js}</script>`;
  }

  function openNewProjectModal(role, rerender, setToast) {
    window.openDevSimModal(`
      <h3 id="work-modal-title" style="margin:0 0 10px;font-family:Antonio,sans-serif;font-size:28px;">NEW OR IMPORT PROJECT</h3>
      <div style="display:grid;gap:12px;">
        <form id="cl2-tpl-form" style="display:grid;gap:8px;padding:10px;border:1px solid #dfd2bc;border-radius:10px;">
          <strong style="font-size:13px;">Create from Problem or Language Template</strong>
          <input id="cl2-tpl-name" class="ws-input" placeholder="Project name (e.g. Order Service)" required />
          <select id="cl2-tpl-kind" class="ws-select">
            <optgroup label="Engineering Problems (Runnable Unittest Challenges)">
              <option value="prob-pagination">Problem 1: Pagination Offset &amp; Clamping (Python)</option>
              <option value="prob-rate-limiter">Problem 2: Sliding-Window Rate Limiter (Python)</option>
              <option value="prob-lru-cache">Problem 3: LRU Cache &amp; Recency Eviction (Python)</option>
              <option value="prob-log-parser">Problem 4: Structured Log Aggregator &amp; P95 (Python)</option>
              <option value="prob-webhook-hmac">Problem 5: Constant-Time HMAC Webhook Verify (Python)</option>
            </optgroup>
            <optgroup label="Multi-Language Starter Workspaces">
              <option value="python-api">Python (main.py + Unittest)</option>
              <option value="ts-pagination">TypeScript (Service + Spec)</option>
              <option value="node-cli">JavaScript / Node.js + node:test</option>
              <option value="cpp-starter">C++17 (main.cpp)</option>
              <option value="c-starter">C (main.c)</option>
              <option value="java-starter">Java (Main.java)</option>
              <option value="go-starter">Go (main.go + go.mod)</option>
              <option value="rust-starter">Rust (src/main.rs + Cargo.toml)</option>
              <option value="ruby-starter">Ruby (main.rb)</option>
              <option value="php-starter">PHP (index.php)</option>
              <option value="sql-starter">SQL (schema.sql + queries.sql)</option>
              <option value="web-starter">HTML + CSS + JavaScript</option>
              <option value="blank">Blank Workspace</option>
            </optgroup>
          </select>
          <button type="submit" class="ws-btn ws-btn-primary">Create Workspace</button>
        </form>
        <form id="cl2-gh-form" style="display:grid;gap:8px;padding:10px;border:1px solid #dfd2bc;border-radius:10px;">
          <strong style="font-size:13px;">Import Public GitHub Repository</strong>
          <input id="cl2-gh-repo" class="ws-input" placeholder="owner/repo or https://github.com/owner/repo" required />
          <input id="cl2-gh-branch" class="ws-input" value="main" placeholder="Branch (default: main)" />
          <button type="submit" class="ws-btn">Import from GitHub</button>
        </form>
        <form id="cl2-zip-form" style="display:grid;gap:8px;padding:10px;border:1px solid #dfd2bc;border-radius:10px;">
          <strong style="font-size:13px;">Import Local ZIP Archive (max 4 MB)</strong>
          <input id="cl2-zip-file" type="file" accept=".zip" required />
          <button type="submit" class="ws-btn">Upload &amp; Extract ZIP</button>
        </form>
      </div>
    `);
    document.getElementById("cl2-tpl-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const res = await DevSimApi.createProject(role, { name: document.getElementById("cl2-tpl-name").value, template: document.getElementById("cl2-tpl-kind").value });
      st().projects = (await DevSimApi.listProjects(role)).projects;
      await loadProject(role, res.project.id);
      window.closeDevSimModal(false); setToast(`Created ${res.project.name}`); rerender();
    });
    document.getElementById("cl2-gh-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await DevSimApi.importGithubProject(role, { repo: document.getElementById("cl2-gh-repo").value, branch: document.getElementById("cl2-gh-branch").value });
        st().projects = (await DevSimApi.listProjects(role)).projects;
        await loadProject(role, res.project.id);
        window.closeDevSimModal(false); setToast(`Imported ${res.project.name}`); rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    });
    document.getElementById("cl2-zip-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = document.getElementById("cl2-zip-file").files[0];
      if (!f) return;
      const buf = new Uint8Array(await f.arrayBuffer());
      let bin = ""; buf.forEach((b) => { bin += String.fromCharCode(b); });
      try {
        const res = await DevSimApi.importZipProject(role, { filename: f.name, content_base64: btoa(bin) });
        st().projects = (await DevSimApi.listProjects(role)).projects;
        await loadProject(role, res.project.id);
        window.closeDevSimModal(false); setToast(`Imported ${f.name}`); rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    });
  }

  function bindEvents(root, ws, hooks) {
    const s = st();
    const role = ws.personaRole || "student";
    const { renderWorkspace: rerender, setToast } = hooks;
    const retryBtn = document.getElementById("cl2-retry-boot");
    if (retryBtn) retryBtn.addEventListener("click", async () => { s.bootError = ""; s.booted = false; await ensureBooted(role); rerender(); });
    root.querySelectorAll("[data-ws-tab-jump]").forEach((b) => b.addEventListener("click", () => window.activateWorkspaceTab(b.dataset.wsTabJump)));
    if (!DevSimApi.isOnline() || !s.booted) return;

    const saveFile = async (path, content) => {
      await DevSimApi.upsertProjectFile(role, s.activeId, path, content);
      delete s.dirtyMap[path];
      s.git = await DevSimApi.getProjectGit(role, s.activeId);
    };
    const saveAll = async () => {
      const dirtyPaths = Object.keys(s.dirtyMap);
      for (const p of dirtyPaths) {
        const f = s.files.find((x) => x.path === p);
        if (f) await DevSimApi.upsertProjectFile(role, s.activeId, f.path, f.content);
        delete s.dirtyMap[p];
      }
      if (dirtyPaths.length) s.git = await DevSimApi.getProjectGit(role, s.activeId);
    };

    const editorHandlers = {
      onEdit: (path, val) => {
        const f = s.files.find((x) => x.path === path);
        if (!f) return;
        f.content = val;
        s.dirtyMap[path] = true;
        if (s.settings.auto_save) {
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => saveFile(f.path, f.content).catch(() => {}), 900);
        }
      },
      onCursor: (pos) => {
        s.cursorPos = { lineNumber: pos.lineNumber, column: pos.column };
        const txt = `Ln ${pos.lineNumber}, Col ${pos.column}`;
        const c1 = document.getElementById("cl2-cursor-pos"), c2 = document.getElementById("cl2-sb-cursor");
        if (c1) c1.textContent = txt;
        if (c2) c2.textContent = txt;
      },
      onSave: async () => {
        const cur = DevSimIdeState.activeFileObj();
        if (cur) { await saveFile(cur.path, cur.content); setToast(`Saved ${cur.path}`); rerender(); }
      },
      onPalette: () => { s.paletteMode = "commands"; s.paletteQuery = ""; rerender(); },
      onQuickOpen: () => { s.paletteMode = "files"; s.paletteQuery = ""; rerender(); },
    };

    DevSimIdeEditor.mountPrimary(
      document.getElementById("cl2-monaco-host"),
      document.getElementById("cl2-fallback-editor"),
      s,
      DevSimIdeState.activeFileObj(),
      editorHandlers
    );
    if (s.splitOpen) {
      const sf = s.files.find((f) => f.path === s.splitFile) || DevSimIdeState.activeFileObj();
      DevSimIdeEditor.mountSplit(document.getElementById("cl2-monaco-split"), s, sf, editorHandlers);
    }
    if (s.bottomTab === "gitdiff" && s.diffTargetFile) {
      const headText = (s.git && s.git.head_files && s.git.head_files[s.diffTargetFile]) || "";
      const modObj = s.files.find((f) => f.path === s.diffTargetFile);
      DevSimIdeEditor.mountDiff(
        document.getElementById("cl2-monaco-diff"),
        headText,
        modObj ? modObj.content : "",
        modObj ? modObj.language : "plaintext",
        s.diffInline,
        s.settings.theme
      );
    } else {
      DevSimIdeEditor.disposeDiff();
    }

    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    const runExec = async (cmdOverride) => {
      if (s.isRunning) return;
      s.isRunning = true; s.showBottom = true; s.bottomTab = "output"; s.showWebPreview = false;
      s.execAbortCtrl = new AbortController();
      rerender();
      try {
        await saveAll();
        const cmd = resolveCommand(cmdOverride || s.runCommand);
        const pickedPath = s.runEntry || s.activeFile;
        const entry = /\.(md|txt)$/i.test(pickedPath) ? DevSimIdeState.pickDefaultEntry(s.files) : pickedPath;
        const res = await DevSimApi.executeProject(role, s.activeId, { command: cmd, entry_point: entry, stdin: s.runStdin || "" }, s.execAbortCtrl.signal);
        s.executions.unshift(res);
        s.selectedExecIdx = 0;
      } catch (err) {
        const msg = err.name === "AbortError" ? "Execution cancelled by user." : err.message;
        s.executions.unshift({ command: cmdOverride || s.runCommand, exit_code: err.name === "AbortError" ? 130 : 1, stdout: "", stderr: msg, duration_ms: 0 });
        s.selectedExecIdx = 0;
        setToast(msg, true);
      } finally {
        s.isRunning = false; s.execAbortCtrl = null; rerender();
      }
    };
    const stopExec = () => { if (s.execAbortCtrl) s.execAbortCtrl.abort(); };
    const runTests = () => {
      const lang = (DevSimIdeState.activeFileObj() && DevSimIdeState.activeFileObj().language) || (s.project && s.project.primary_language) || "python";
      runExec(lang === "javascript" || lang === "typescript" ? "node_test" : "unittest");
    };

    const execCommand = async (cmdId) => {
      s.paletteMode = "";
      if (cmdId.startsWith("open:")) { DevSimIdeState.openFile(cmdId.slice(5)); rerender(); return; }
      if (cmdId.startsWith("cmd:theme:")) {
        s.settings = await DevSimApi.updateWorkspaceSettings(role, { theme: cmdId.slice(10) });
        rerender(); return;
      }
      if (cmdId === "cmd:save") { await editorHandlers.onSave(); }
      else if (cmdId === "cmd:save-all") { await saveAll(); setToast("Saved all files."); rerender(); }
      else if (cmdId === "cmd:new-file") { document.getElementById("cl2-new-file-btn")?.click(); }
      else if (cmdId === "cmd:new-folder") { document.getElementById("cl2-new-folder-btn")?.click(); }
      else if (cmdId === "cmd:reopen-tab") { DevSimIdeState.reopenClosedTab(); rerender(); }
      else if (cmdId === "cmd:split") { s.splitOpen = !s.splitOpen; rerender(); }
      else if (cmdId === "cmd:toggle-left") { s.showLeft = !s.showLeft; DevSimIdeState.saveLayoutPrefs(); rerender(); }
      else if (cmdId === "cmd:toggle-bottom") { s.showBottom = !s.showBottom; DevSimIdeState.saveLayoutPrefs(); rerender(); }
      else if (cmdId === "cmd:toggle-right") { s.showRight = !s.showRight; DevSimIdeState.saveLayoutPrefs(); rerender(); }
      else if (cmdId === "cmd:fullscreen") { s.isFullscreen = !s.isFullscreen; rerender(); }
      else if (cmdId === "cmd:goto-line") { const ln = Number(window.prompt("Go to line number:", "1")); if (ln > 0) DevSimIdeEditor.revealLine(ln); }
      else if (cmdId === "cmd:format") { DevSimIdeEditor.runAction("editor.action.formatDocument"); }
      else if (cmdId === "cmd:find") { DevSimIdeEditor.runAction("actions.find"); }
      else if (cmdId === "cmd:search") { s.showLeft = true; s.leftPanel = "search"; rerender(); }
      else if (cmdId === "cmd:run") { runExec(); }
      else if (cmdId === "cmd:test") { runTests(); }
      else if (cmdId === "cmd:git-commit") { s.showLeft = true; s.leftPanel = "git"; rerender(); }
      else if (cmdId === "cmd:new-project") { openNewProjectModal(role, rerender, setToast); }
    };

    on("cl2-project-select", "change", async (e) => { await loadProject(role, e.target.value); rerender(); });
    on("cl2-new-proj-btn", "click", () => openNewProjectModal(role, rerender, setToast));
    on("cl2-quick-open-btn", "click", () => { s.paletteMode = "commands"; s.paletteQuery = ""; rerender(); });
    on("cl2-run-btn", "click", () => runExec());
    on("cl2-side-exec-btn", "click", () => runExec());
    on("cl2-stop-btn", "click", stopExec);
    on("cl2-side-stop-btn", "click", stopExec);
    on("cl2-test-btn", "click", runTests);
    on("cl2-side-test-btn", "click", runTests);
    on("cl2-save-all-btn", "click", async () => { await saveAll(); setToast("Saved all changes."); rerender(); });
    on("cl2-split-btn", "click", () => { s.splitOpen = !s.splitOpen; rerender(); });
    on("cl2-split-close", "click", () => { s.splitOpen = false; rerender(); });
    on("cl2-split-select", "change", (e) => { s.splitFile = e.target.value; rerender(); });
    on("cl2-reopen-tab", "click", () => { DevSimIdeState.reopenClosedTab(); rerender(); });
    on("cl2-format-btn", "click", () => DevSimIdeEditor.runAction("editor.action.formatDocument"));
    on("cl2-toggle-left", "click", () => { s.showLeft = !s.showLeft; DevSimIdeState.saveLayoutPrefs(); rerender(); });
    on("cl2-toggle-bottom", "click", () => { s.showBottom = !s.showBottom; DevSimIdeState.saveLayoutPrefs(); rerender(); });
    on("cl2-toggle-right", "click", () => { s.showRight = !s.showRight; DevSimIdeState.saveLayoutPrefs(); rerender(); });
    on("cl2-full-btn", "click", () => { s.isFullscreen = !s.isFullscreen; rerender(); });
    on("cl2-settings-btn", "click", () => { s.showSettings = !s.showSettings; rerender(); });
    on("cl2-web-preview-btn", "click", () => { s.showWebPreview = !s.showWebPreview; rerender(); });
    on("cl2-diff-inline-btn", "click", () => { s.diffInline = !s.diffInline; DevSimIdeState.saveLayoutPrefs(); rerender(); });
    on("cl2-diff-file-sel", "change", (e) => { s.diffTargetFile = e.target.value; rerender(); });
    on("cl2-lang-select", "change", (e) => {
      const cur = DevSimIdeState.activeFileObj();
      if (!cur) return;
      cur.language = e.target.value;
      if (window.monaco) DevSimIdeEditor.mountPrimary(document.getElementById("cl2-monaco-host"), document.getElementById("cl2-fallback-editor"), s, cur, editorHandlers);
    });

    // Explorer events (VS Code-style inline new file / folder / rename)
    const submitInlineEdit = async () => {
      if (!s.inlineEdit) return;
      const val = (document.getElementById("cl2-inline-input")?.value ?? s.inlineEdit.value ?? "").trim();
      const edit = s.inlineEdit;
      if (!val) { s.inlineEdit = null; rerender(); return; }
      try {
        if (edit.mode === "file") {
          await DevSimApi.upsertProjectFile(role, s.activeId, val, "");
          s.inlineEdit = null;
          await loadProject(role, s.activeId);
          DevSimIdeState.openFile(val);
        } else if (edit.mode === "folder") {
          const clean = val.replace(/\/+$/, "");
          await DevSimApi.upsertProjectFile(role, s.activeId, `${clean}/.gitkeep`, "");
          s.inlineEdit = null;
          await loadProject(role, s.activeId);
        } else if (edit.mode === "rename" && edit.targetPath && val !== edit.targetPath) {
          await DevSimApi.renameProjectFile(role, s.activeId, edit.targetPath, val);
          s.inlineEdit = null;
          s.contextMenu = null;
          await loadProject(role, s.activeId);
          DevSimIdeState.openFile(val);
        } else {
          s.inlineEdit = null;
        }
        rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    };
    const inlineInput = document.getElementById("cl2-inline-input");
    if (inlineInput) {
      inlineInput.focus();
      if (s.inlineEdit && s.inlineEdit.mode === "rename") inlineInput.select();
      inlineInput.addEventListener("input", (e) => { if (s.inlineEdit) s.inlineEdit.value = e.target.value; });
      inlineInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); submitInlineEdit(); }
        else if (e.key === "Escape") { e.preventDefault(); s.inlineEdit = null; rerender(); }
      });
    }
    on("cl2-inline-ok", "click", submitInlineEdit);
    on("cl2-inline-cancel", "click", () => { s.inlineEdit = null; rerender(); });

    on("cl2-file-filter", "input", (e) => { s.fileFilter = e.target.value; rerender(); });
    on("cl2-new-file-btn", "click", () => {
      s.leftPanel = "explorer"; s.showLeft = true; s.contextMenu = null;
      s.inlineEdit = { mode: "file", value: "" };
      rerender();
    });
    on("cl2-new-folder-btn", "click", () => {
      s.leftPanel = "explorer"; s.showLeft = true; s.contextMenu = null;
      s.inlineEdit = { mode: "folder", value: "" };
      rerender();
    });
    on("cl2-upload-file", "change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const text = await f.text();
      await DevSimApi.upsertProjectFile(role, s.activeId, f.name, text);
      await loadProject(role, s.activeId);
      DevSimIdeState.openFile(f.name);
      setToast(`Uploaded ${f.name}`); rerender();
    });
    on("cl2-paste-btn", "click", async () => {
      const src = s.files.find((f) => f.path === s.clipboardFile);
      if (!src) return;
      const newPath = `${src.path.replace(/(\.[^.]+)?$/, "_copy$1")}`;
      await DevSimApi.upsertProjectFile(role, s.activeId, newPath, src.content);
      await loadProject(role, s.activeId);
      DevSimIdeState.openFile(newPath); rerender();
    });
    on("cl2-ctx-close", "click", () => { s.contextMenu = null; rerender(); });
    root.querySelectorAll("[data-cl2-ctx]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); s.contextMenu = s.contextMenu === b.dataset.cl2Ctx ? null : b.dataset.cl2Ctx; rerender(); }));
    root.querySelectorAll("[data-cl2-copy]").forEach((b) => b.addEventListener("click", () => { s.clipboardFile = b.dataset.cl2Copy; s.contextMenu = null; setToast(`Copied ${s.clipboardFile}`); rerender(); }));
    root.querySelectorAll("[data-cl2-dup]").forEach((b) => b.addEventListener("click", async () => {
      const src = s.files.find((f) => f.path === b.dataset.cl2Dup);
      if (!src) return;
      const np = src.path.replace(/(\.[^.]+)?$/, "_copy$1");
      await DevSimApi.upsertProjectFile(role, s.activeId, np, src.content);
      s.contextMenu = null; await loadProject(role, s.activeId); DevSimIdeState.openFile(np); rerender();
    }));
    root.querySelectorAll("[data-cl2-rename]").forEach((b) => b.addEventListener("click", () => {
      const oldP = b.dataset.cl2Rename;
      s.inlineEdit = { mode: "rename", targetPath: oldP, value: oldP };
      s.contextMenu = null;
      rerender();
    }));
    root.querySelectorAll("[data-cl2-del]").forEach((b) => b.addEventListener("click", async () => {
      const p = b.dataset.cl2Del;
      if (!window.confirm(`Delete ${p}?`)) return;
      await DevSimApi.deleteProjectFile(role, s.activeId, p); s.contextMenu = null; await loadProject(role, s.activeId); rerender();
    }));
    // Drag-and-drop file move into folder
    root.querySelectorAll("[data-cl2-drag-file]").forEach((el) => el.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", el.dataset.cl2DragFile)));
    root.querySelectorAll("[data-cl2-drop-dir]").forEach((el) => {
      el.addEventListener("dragover", (e) => e.preventDefault());
      el.addEventListener("drop", async (e) => {
        e.preventDefault(); e.stopPropagation();
        const oldP = e.dataTransfer.getData("text/plain");
        const dir = el.dataset.cl2DropDir;
        if (!oldP) return;
        const name = oldP.split("/").pop();
        const newP = dir ? `${dir}/${name}` : name;
        if (oldP === newP) return;
        try { await DevSimApi.renameProjectFile(role, s.activeId, oldP, newP); await loadProject(role, s.activeId); DevSimIdeState.openFile(newP); rerender(); }
        catch (err) { setToast(err.message, true); rerender(); }
      });
    });

    // Search & Replace
    on("cl2-search-input", "input", (e) => { s.searchQuery = e.target.value; rerender(); });
    on("cl2-replace-input", "input", (e) => { s.replaceQuery = e.target.value; });
    on("cl2-inc-glob", "change", (e) => { s.searchOpts.includeGlob = e.target.value; rerender(); });
    on("cl2-exc-glob", "change", (e) => { s.searchOpts.excludeGlob = e.target.value; rerender(); });
    root.querySelectorAll("[data-cl2-sopt]").forEach((b) => b.addEventListener("click", () => { s.searchOpts[b.dataset.cl2Sopt] = !s.searchOpts[b.dataset.cl2Sopt]; rerender(); }));
    on("cl2-replace-all-btn", "click", async () => {
      if (!s.searchQuery || !window.confirm(`Replace all occurrences of "${s.searchQuery}" with "${s.replaceQuery}" across matching files?`)) return;
      const res = await DevSimApi.replaceInProject(role, s.activeId, {
        query: s.searchQuery, replace: s.replaceQuery,
        case_sensitive: s.searchOpts.caseSensitive, whole_word: s.searchOpts.wholeWord, use_regex: s.searchOpts.useRegex,
        include_glob: s.searchOpts.includeGlob, exclude_glob: s.searchOpts.excludeGlob,
      });
      await loadProject(role, s.activeId);
      setToast(`Replaced ${res.replacements} occurrence(s) in ${res.changed_files.length} file(s).`); rerender();
    });

    // Git Source Control
    root.querySelectorAll("[data-cl2-stage]").forEach((b) => b.addEventListener("click", () => { if (!s.stagedPaths.includes(b.dataset.cl2Stage)) s.stagedPaths.push(b.dataset.cl2Stage); rerender(); }));
    root.querySelectorAll("[data-cl2-unstage]").forEach((b) => b.addEventListener("click", () => { s.stagedPaths = s.stagedPaths.filter((x) => x !== b.dataset.cl2Unstage); rerender(); }));
    on("cl2-stage-all", "click", () => { s.stagedPaths = (s.git.modified_files || []).slice(); rerender(); });
    on("cl2-unstage-all", "click", () => { s.stagedPaths = []; rerender(); });
    root.querySelectorAll("[data-cl2-diff-file]").forEach((b) => b.addEventListener("click", () => { s.diffTargetFile = b.dataset.cl2DiffFile; s.bottomTab = "gitdiff"; s.showBottom = true; rerender(); }));
    root.querySelectorAll("[data-cl2-discard]").forEach((b) => b.addEventListener("click", async () => {
      const p = b.dataset.cl2Discard;
      if (!window.confirm(`Discard uncommitted changes to ${p}?`)) return;
      await DevSimApi.discardGitFile(role, s.activeId, p);
      await loadProject(role, s.activeId); setToast(`Discarded changes to ${p}`); rerender();
    }));
    root.querySelectorAll("[data-cl2-revert]").forEach((b) => b.addEventListener("click", async () => {
      const sha = b.dataset.cl2Revert;
      if (!window.confirm(`Revert workspace to commit ${sha}?`)) return;
      await DevSimApi.revertGitCommit(role, s.activeId, sha);
      await loadProject(role, s.activeId); setToast(`Reverted to ${sha}`); rerender();
    }));
    on("cl2-commit-btn", "click", async () => {
      const msg = (document.getElementById("cl2-commit-msg").value || "").trim();
      if (msg.length < 3) { setToast("Enter a commit message (min 3 chars).", true); rerender(); return; }
      await saveAll();
      await DevSimApi.commitProjectGit(role, s.activeId, msg, s.stagedPaths.length ? s.stagedPaths : null);
      s.stagedPaths = [];
      s.git = await DevSimApi.getProjectGit(role, s.activeId);
      setToast("Committed to " + s.git.branch); rerender();
    });
    on("cl2-branch-btn", "click", async () => {
      const br = (document.getElementById("cl2-branch-input").value || "").trim();
      if (!br) return;
      await DevSimApi.switchProjectBranch(role, s.activeId, br);
      s.git = await DevSimApi.getProjectGit(role, s.activeId);
      setToast("Switched to branch " + br); rerender();
    });

    // Run & Terminal
    on("cl2-side-runtime", "change", (e) => { s.runCommand = e.target.value; rerender(); });
    on("cl2-side-entry", "change", (e) => { s.runEntry = e.target.value; rerender(); });
    on("cl2-side-stdin", "input", (e) => { s.runStdin = e.target.value; });
    on("cl2-new-term-btn", "click", () => {
      const id = `term-${Date.now()}`;
      s.terminals.push({ id, name: `term-${s.terminals.length + 1}`, lines: ["New terminal ready."], cmdHistory: [], histIdx: -1 });
      s.activeTermId = id; rerender();
    });
    on("cl2-clear-term-btn", "click", () => { const t = s.terminals.find((x) => x.id === s.activeTermId); if (t) t.lines = []; rerender(); });
    root.querySelectorAll("[data-cl2-term-sel]").forEach((b) => b.addEventListener("click", () => { s.activeTermId = b.dataset.cl2TermSel; rerender(); }));
    root.querySelectorAll("[data-cl2-term-ren]").forEach((b) => b.addEventListener("click", () => {
      const t = s.terminals.find((x) => x.id === b.dataset.cl2TermRen);
      const n = t && window.prompt("Rename terminal:", t.name);
      if (n) { t.name = n; rerender(); }
    }));
    root.querySelectorAll("[data-cl2-term-del]").forEach((b) => b.addEventListener("click", () => {
      s.terminals = s.terminals.filter((x) => x.id !== b.dataset.cl2TermDel);
      if (!s.terminals.some((x) => x.id === s.activeTermId)) s.activeTermId = s.terminals[0].id;
      rerender();
    }));
    const termIn = document.getElementById("cl2-term-in");
    if (termIn) {
      termIn.addEventListener("keydown", (e) => {
        const tm = s.terminals.find((x) => x.id === s.activeTermId);
        if (!tm || !tm.cmdHistory.length) return;
        if (e.key === "ArrowUp") { e.preventDefault(); tm.histIdx = Math.min(tm.cmdHistory.length - 1, tm.histIdx + 1); termIn.value = tm.cmdHistory[tm.histIdx]; }
        else if (e.key === "ArrowDown") { e.preventDefault(); tm.histIdx = Math.max(-1, tm.histIdx - 1); termIn.value = tm.histIdx >= 0 ? tm.cmdHistory[tm.histIdx] : ""; }
      });
    }
    on("cl2-term-form", "submit", async (e) => {
      e.preventDefault();
      const raw = (termIn ? termIn.value : "").trim();
      const tm = s.terminals.find((x) => x.id === s.activeTermId);
      if (!raw || !tm) return;
      tm.cmdHistory.unshift(raw); tm.histIdx = -1;
      tm.lines.push(`$ ${raw}`);
      if (raw === "clear") { tm.lines = []; rerender(); return; }
      if (raw === "help") { tm.lines.push("Commands: python, unittest, pytest, node, node_test, cpp, c, java, go, rust, ls, cat <file>, git status, clear"); rerender(); return; }
      if (raw === "ls") { tm.lines.push(s.files.map((f) => f.path).join("  ")); rerender(); return; }
      if (raw.startsWith("cat ")) { const f = s.files.find((x) => x.path === raw.slice(4).trim()); tm.lines.push(f ? f.content : "File not found"); rerender(); return; }
      if (raw === "git status") { tm.lines.push(`Branch: ${s.git.branch} | Modified: ${(s.git.modified_files || []).join(", ") || "clean"}`); rerender(); return; }
      const parts = raw.split(/\s+/);
      try {
        await saveAll();
        const res = await DevSimApi.executeProject(role, s.activeId, { command: parts[0], entry_point: parts[1] || s.activeFile, stdin: s.runStdin || "" });
        if (res.stdout) tm.lines.push(...res.stdout.trimEnd().split("\n"));
        if (res.stderr) tm.lines.push(...res.stderr.trimEnd().split("\n"));
        tm.lines.push(`[exit ${res.exit_code} in ${res.duration_ms}ms]`);
      } catch (err) { tm.lines.push(`[error] ${err.message}`); }
      rerender();
      setTimeout(() => { const sc = document.getElementById("cl2-term-scroll"); if (sc) sc.scrollTop = sc.scrollHeight; }, 30);
    });

    // Settings, Tabs, Sidebar, Palette, AI Companion
    on("cl2-eval-btn", "click", async () => { s.evaluation = await DevSimApi.evaluateProject(role, s.activeId); rerender(); });
    const patchSetting = async (patch) => { s.settings = await DevSimApi.updateWorkspaceSettings(role, patch); rerender(); };
    on("cl2-set-font", "change", (e) => patchSetting({ font_size: Number(e.target.value) }));
    on("cl2-set-tab", "change", (e) => patchSetting({ tab_size: Number(e.target.value) }));
    on("cl2-set-wrap", "change", (e) => patchSetting({ word_wrap: e.target.checked }));
    on("cl2-set-map", "change", (e) => patchSetting({ minimap: e.target.checked }));
    on("cl2-set-auto", "change", (e) => patchSetting({ auto_save: e.target.checked }));
    on("cl2-set-theme", "change", (e) => patchSetting({ theme: e.target.value }));
    on("cl2-ai-mode", "change", (e) => patchSetting({ ai_mode: e.target.value }));
    on("cl2-ai-role", "change", (e) => { s.aiRole = e.target.value; });
    root.querySelectorAll("[data-cl2-ctxopt]").forEach((cb) => cb.addEventListener("change", () => { s.aiContext[cb.dataset.cl2Ctxopt] = cb.checked; }));

    const askAi = async (action, question) => {
      const lastExec = s.executions[0];
      const diags = DevSimIdeEditor.collectDiagnostics(window.monaco, s);
      const res = await DevSimApi.assistProjectAi(role, s.activeId, {
        action,
        mode: s.settings.ai_mode || "learning",
        agent_role: s.aiRole || "ai_technical_mentor",
        active_file: s.aiContext.includeFile ? s.activeFile : "",
        selected_code: s.aiContext.includeSelection ? DevSimIdeEditor.getSelectionText() : "",
        diagnostics: s.aiContext.includeDiagnostics ? diags.map((d) => `${d.path}:${d.line} ${d.message}`).join("\n") : "",
        diff_snippet: s.aiContext.includeDiff ? (s.git.diff_patch || "").slice(0, 1800) : "",
        question: question || "",
        last_error: (s.aiContext.includeExec && lastExec && lastExec.exit_code !== 0) ? (lastExec.stderr || lastExec.stdout) : "",
      });
      s.aiMessages.unshift(res); rerender();
    };
    root.querySelectorAll("[data-cl2-ai]").forEach((b) => b.addEventListener("click", () => askAi(b.dataset.cl2Ai, "")));
    on("cl2-ai-form", "submit", (e) => { e.preventDefault(); const q = document.getElementById("cl2-ai-input").value.trim(); if (q) askAi("ask", q); });
    root.querySelectorAll("[data-cl2-ai-copy]").forEach((b) => b.addEventListener("click", () => {
      const m = s.aiMessages[Number(b.dataset.cl2AiCopy)];
      if (m && navigator.clipboard) navigator.clipboard.writeText(m.suggested_code || "").then(() => { setToast("Copied code."); rerender(); });
    }));
    root.querySelectorAll("[data-cl2-ai-insert]").forEach((b) => b.addEventListener("click", () => {
      const m = s.aiMessages[Number(b.dataset.cl2AiInsert)];
      if (m && m.suggested_code) DevSimIdeEditor.insertOrReplaceSelection(m.suggested_code, false);
    }));
    root.querySelectorAll("[data-cl2-ai-apply]").forEach((b) => b.addEventListener("click", () => {
      const m = s.aiMessages[Number(b.dataset.cl2AiApply)], cur = DevSimIdeState.activeFileObj();
      if (!m || !m.suggested_code || !cur) return;
      if (!window.confirm(`Preview & apply AI snippet to ${cur.path}? (You can undo immediately)`)) return;
      s.lastPatchUndo = { path: cur.path, content: cur.content };
      cur.content = `${cur.content}\n\n${m.suggested_code}`;
      s.dirtyMap[cur.path] = true;
      DevSimIdeEditor.insertOrReplaceSelection(cur.content, true);
      setToast(`Applied AI patch to ${cur.path}`); rerender();
    }));
    on("cl2-undo-patch", "click", () => {
      if (!s.lastPatchUndo) return;
      const f = s.files.find((x) => x.path === s.lastPatchUndo.path);
      if (f) { f.content = s.lastPatchUndo.content; DevSimIdeEditor.insertOrReplaceSelection(f.content, true); }
      s.lastPatchUndo = null; setToast("Reverted AI patch."); rerender();
    });

    root.querySelectorAll("[data-cl2-left]").forEach((b) => b.addEventListener("click", () => { s.leftPanel = b.dataset.cl2Left; DevSimIdeState.saveLayoutPrefs(); rerender(); }));
    root.querySelectorAll("[data-cl2-bottom]").forEach((b) => b.addEventListener("click", () => { s.bottomTab = b.dataset.cl2Bottom; DevSimIdeState.saveLayoutPrefs(); rerender(); }));
    root.querySelectorAll("[data-cl2-pick-exec]").forEach((b) => b.addEventListener("click", () => { s.selectedExecIdx = Number(b.dataset.cl2PickExec); s.bottomTab = "output"; s.showBottom = true; rerender(); }));
    root.querySelectorAll("[data-cl2-dir]").forEach((b) => b.addEventListener("click", () => { s.collapsedDirs[b.dataset.cl2Dir] = !s.collapsedDirs[b.dataset.cl2Dir]; rerender(); }));
    root.querySelectorAll("[data-cl2-open]").forEach((b) => b.addEventListener("click", () => { DevSimIdeState.openFile(b.dataset.cl2Open); rerender(); }));
    root.querySelectorAll("[data-cl2-close]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); DevSimIdeState.closeTab(b.dataset.cl2Close); rerender(); }));
    root.querySelectorAll("[data-cl2-jump]").forEach((b) => b.addEventListener("click", () => {
      DevSimIdeState.openFile(b.dataset.cl2Jump);
      const ln = Number(b.dataset.cl2Line || 1);
      rerender();
      setTimeout(() => DevSimIdeEditor.revealLine(ln), 40);
    }));

    // Palette events
    on("cl2-palette-bg", "click", (e) => { if (e.target.id === "cl2-palette-bg") { s.paletteMode = ""; rerender(); } });
    on("cl2-palette-input", "input", (e) => { s.paletteQuery = e.target.value; rerender(); setTimeout(() => document.getElementById("cl2-palette-input")?.focus(), 10); });
    root.querySelectorAll("[data-cl2-pal-id]").forEach((b) => b.addEventListener("click", () => execCommand(b.dataset.cl2PalId)));

    // Panel drag resizers
    root.querySelectorAll("[data-cl2-resize]").forEach((h) => h.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const kind = h.dataset.cl2Resize, startX = e.clientX, startY = e.clientY;
      const origL = s.leftWidth, origR = s.rightWidth, origB = s.bottomHeight;
      const onMove = (mv) => {
        if (kind === "left") s.leftWidth = Math.max(190, Math.min(420, origL + (mv.clientX - startX)));
        if (kind === "right") s.rightWidth = Math.max(220, Math.min(440, origR - (mv.clientX - startX)));
        if (kind === "bottom") s.bottomHeight = Math.max(120, Math.min(360, origB - (mv.clientY - startY)));
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp);
        DevSimIdeState.saveLayoutPrefs(); rerender();
      };
      window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
    }));

    if (!globalKeysBound) {
      globalKeysBound = true;
      window.addEventListener("keydown", (e) => {
        if (ws.activeTab !== "ide") return;
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p") { e.preventDefault(); s.paletteMode = "commands"; s.paletteQuery = ""; rerender(); }
        else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "p") { e.preventDefault(); s.paletteMode = "files"; s.paletteQuery = ""; rerender(); }
        else if ((e.ctrlKey || e.metaKey) && e.key === "`") { e.preventDefault(); s.showBottom = !s.showBottom; rerender(); }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); s.showLeft = !s.showLeft; rerender(); }
        else if (e.key === "F11") { e.preventDefault(); s.isFullscreen = !s.isFullscreen; rerender(); }
        else if (e.key === "Escape" && s.paletteMode) { s.paletteMode = ""; rerender(); }
      });
    }
  }

  async function launchTemplate(role, templateKey, title) {
    if (!DevSimApi.isOnline()) return;
    await ensureBooted(role);
    const labelMap = {
      "prob-pagination": "Problem: Pagination Offset",
      "prob-rate-limiter": "Problem: Sliding Rate Limiter",
      "prob-lru-cache": "Problem: LRU Cache",
      "prob-log-parser": "Problem: Log P95 Parser",
      "prob-webhook-hmac": "Problem: HMAC Webhook Verify",
    };
    const res = await DevSimApi.createProject(role, { name: title || labelMap[templateKey] || templateKey, template: templateKey });
    st().projects = (await DevSimApi.listProjects(role)).projects;
    await loadProject(role, res.project.id);
    window.dispatchEvent(new CustomEvent("devsim:rerender-ws"));
  }

  return { renderHtml, bindEvents, launchTemplate };
})();
