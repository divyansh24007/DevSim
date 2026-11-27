// DevSim Code Lab — Proper Engineering IDE (Nested Explorer, Monaco, Run Tab, Problems, Git, AI Mentor)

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
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let state = {
    booted: false,
    booting: false,
    bootError: "",
    projects: [],
    activeId: null,
    project: null,
    files: [],
    dirtyMap: {},
    openTabs: [],
    activeFile: "",
    leftPanel: "explorer", // explorer | search | run | git | eval
    bottomTab: "run",      // run | problems | gitdiff | runtime
    showLeft: true,
    showRight: true,
    showBottom: true,
    showSettings: false,
    isFullscreen: false,
    showWebPreview: false,
    searchQuery: "",
    fileFilter: "",
    collapsedDirs: {},
    runCommand: "auto",
    runEntry: "",
    runStdin: "",
    selectedExecIdx: 0,
    cursorPos: { lineNumber: 1, column: 1 },
    executions: [],
    git: { branch: "main", branches: ["main"], modified_files: [], diff_patch: "", commits: [] },
    evaluation: null,
    capabilities: null,
    settings: { font_size: 13, tab_size: 2, word_wrap: false, minimap: false, theme: "devsim-teal", auto_save: true, ai_mode: "learning" },
    aiMessages: [],
    isRunning: false,
  };
  let monacoEd = null;
  let saveTimer = null;

  const pickDefaultEntry = (files) => {
    const preferred = ["main.py", "limiter.py", "cache.py", "parser.py", "webhook.py", "src/services/pagination.ts", "index.js", "index.html", "main.cpp", "main.c", "Main.java", "main.go", "src/main.rs", "main.rb", "index.php", "schema.sql"];
    for (const p of preferred) {
      if (files.some((f) => f.path === p)) return p;
    }
    const runnable = files.find((f) => !/\.(md|txt|json|yml|yaml|gitignore)$/i.test(f.path));
    return (runnable && runnable.path) || (files[0] && files[0].path) || "";
  };
  const activeFileObj = () => state.files.find((f) => f.path === state.activeFile) || null;
  const resolveCommand = (cmdChoice) => {
    if (cmdChoice && cmdChoice !== "auto") return cmdChoice;
    const picked = state.files.find((f) => f.path === (state.runEntry || state.activeFile));
    const entry = (picked && picked.language !== "markdown" && picked.language !== "plaintext") ? picked : state.files.find((f) => f.path === pickDefaultEntry(state.files));
    const lang = (entry && entry.language) || (state.project && state.project.primary_language) || "python";
    return RUNNABLE_LANG_CMDS[lang] || "python";
  };

  async function ensureBooted(role) {
    if (state.booted || state.booting || !DevSimApi.isOnline()) return;
    state.booting = true;
    state.bootError = "";
    try {
      const [caps, sets, listRes] = await Promise.all([
        DevSimApi.getRuntimeCapabilities().catch(() => null),
        DevSimApi.getWorkspaceSettings(role).catch(() => null),
        DevSimApi.listProjects(role),
      ]);
      if (caps) state.capabilities = caps;
      if (sets) state.settings = Object.assign({}, state.settings, sets);
      state.projects = listRes.projects || [];
      const targetId = (sets && sets.active_project_id && state.projects.some((p) => p.id === sets.active_project_id))
        ? sets.active_project_id
        : (state.projects[0] && state.projects[0].id);
      if (targetId) await loadProject(role, targetId);
      state.booted = true;
    } catch (err) {
      state.bootError = (err && err.message) || "Failed to connect to workspace backend.";
    } finally {
      state.booting = false;
    }
  }

  async function loadProject(role, projectId) {
    const [detail, git] = await Promise.all([
      DevSimApi.getProjectDetail(role, projectId),
      DevSimApi.getProjectGit(role, projectId).catch(() => ({ branch: "main", branches: ["main"], modified_files: [], diff_patch: "", commits: [] })),
    ]);
    state.activeId = projectId;
    state.project = detail.project;
    state.files = detail.files || [];
    state.executions = detail.executions || [];
    state.selectedExecIdx = 0;
    state.git = git;
    state.dirtyMap = {};
    state.evaluation = null;
    state.showWebPreview = false;
    const firstFile = pickDefaultEntry(state.files);
    state.openTabs = state.files.filter((f) => !f.path.endsWith(".gitkeep")).slice(0, 3).map((f) => f.path);
    if (firstFile && !state.openTabs.includes(firstFile)) state.openTabs.unshift(firstFile);
    state.activeFile = firstFile;
    state.runEntry = firstFile;
    DevSimApi.updateWorkspaceSettings(role, { active_project_id: projectId }).catch(() => {});
  }

  function renderFileTreeHtml(files) {
    const root = { dirs: {}, files: [] };
    files.forEach((f) => {
      const parts = f.path.split("/");
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const d = parts[i];
        node.dirs[d] = node.dirs[d] || { dirs: {}, files: [] };
        node = node.dirs[d];
      }
      node.files.push(f);
    });
    const renderNode = (node, prefix, depth) => {
      const dirHtml = Object.keys(node.dirs).sort().map((d) => {
        const fullDir = prefix ? `${prefix}/${d}` : d;
        const collapsed = !!state.collapsedDirs[fullDir];
        return `<div class="cl2-dir-wrap">
          <button type="button" class="cl2-dir-btn" style="padding-left:${6 + depth * 12}px" data-cl2-dir="${esc(fullDir)}">
            <span>${collapsed ? "▸" : "▾"} 📁</span><span>${esc(d)}</span>
          </button>
          ${collapsed ? "" : renderNode(node.dirs[d], fullDir, depth + 1)}
        </div>`;
      }).join("");
      const fileHtml = node.files.map((f) => {
        const name = f.path.split("/").pop();
        return `<div class="cl2-file-row ${f.path === state.activeFile ? "is-active" : ""}" style="padding-left:${6 + depth * 12}px">
          <button type="button" class="cl2-file-open" data-cl2-open="${esc(f.path)}" title="${esc(f.path)}">
            <span class="mono cl2-ext">${esc((name.split(".").pop() || "txt").slice(0, 3).toUpperCase())}</span>
            <span class="cl2-fname">${esc(name)}</span>
            ${state.dirtyMap[f.path] ? `<span class="cl2-dot" title="Unsaved">●</span>` : ""}
          </button>
          <button type="button" class="cl2-file-act" data-cl2-rename="${esc(f.path)}" title="Rename">✎</button>
          <button type="button" class="cl2-file-act" data-cl2-del="${esc(f.path)}" title="Delete">×</button>
        </div>`;
      }).join("");
      return dirHtml + fileHtml;
    };
    return renderNode(root, "", 0) || `<p class="cl2-muted">No matching files.</p>`;
  }

  function buildWebPreviewSrcDoc() {
    const htmlFile = state.files.find((f) => f.path.endsWith(".html"));
    if (!htmlFile) return "";
    const css = state.files.filter((f) => f.path.endsWith(".css")).map((f) => f.content).join("\n");
    const js = state.files.filter((f) => f.path.endsWith(".js")).map((f) => f.content).join("\n");
    return `${htmlFile.content}<style>${css}</style><script>${js}</script>`;
  }

  function renderHtml(ws) {
    if (!DevSimApi.isOnline()) {
      return `<div class="cl2-offline"><strong>Connecting to DevSim Backend...</strong><p>Waiting for FastAPI backend on port 8000 / origin API. If running locally, ensure Uvicorn is started or switch to the <button type="button" class="cl2-mini-btn" data-ws-tab-jump="lab">BUG-101 Offline Lab</button>.</p></div>`;
    }
    const role = ws.personaRole || "student";
    if (!state.booted) {
      if (!state.booting && !state.bootError) {
        ensureBooted(role).then(() => window.dispatchEvent(new CustomEvent("devsim:rerender-ws")));
      }
      if (state.bootError) {
        return `<div class="cl2-offline"><strong>Code Lab initialization error:</strong> <span class="cl2-err-txt">${esc(state.bootError)}</span> <button type="button" id="cl2-retry-boot" class="cl2-btn cl2-btn-run" style="margin-left:8px;">Retry</button></div>`;
      }
      return `<div class="cl2-offline">Loading Code Lab IDE workspace...</div>`;
    }
    const curFile = activeFileObj();
    const selExec = state.executions[state.selectedExecIdx] || state.executions[0] || null;
    const caps = state.capabilities || { runtimes: {}, notes: "Checking runtimes..." };
    const filteredFiles = state.files.filter((f) => !state.fileFilter || f.path.toLowerCase().includes(state.fileFilter.toLowerCase()));
    const matches = state.searchQuery.trim().length >= 2
      ? state.files.flatMap((f) => f.content.split("\n").map((ln, idx) => ({ path: f.path, line: idx + 1, text: ln })).filter((x) => x.text.toLowerCase().includes(state.searchQuery.toLowerCase()))).slice(0, 40)
      : [];
    const problems = (state.project && state.project.analysis && state.project.analysis.issues) || [];
    const hasHtml = state.files.some((f) => f.path.endsWith(".html"));
    const dirtyCount = Object.keys(state.dirtyMap).length;
    const modCount = (state.git && state.git.modified_files ? state.git.modified_files.length : 0) + dirtyCount;

    return `
      <div class="cl2-shell ${state.isFullscreen ? "is-fullscreen" : ""}">
        <div class="cl2-topbar">
          <div class="cl2-top-left">
            <span class="mono cl2-brand">CODE LAB</span>
            <select id="cl2-project-select" class="cl2-select" aria-label="Active Project">
              ${state.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === state.activeId ? "selected" : ""}>${esc(p.name)} (${esc(p.primary_language)})</option>`).join("")}
            </select>
            <button type="button" id="cl2-new-proj-btn" class="cl2-btn">+ New / Import</button>
            <span class="mono cl2-branch-pill" title="Active Git branch">⎇ ${esc((state.git && state.git.branch) || "main")} (${modCount} chg)</span>
          </div>
          <div class="cl2-top-right">
            <button type="button" id="cl2-run-btn" class="cl2-btn cl2-btn-run" ${state.isRunning ? "disabled" : ""}>▶ ${state.isRunning ? "Running..." : "Run"}</button>
            <button type="button" id="cl2-test-btn" class="cl2-btn cl2-btn-test" ${state.isRunning ? "disabled" : ""}>✓ Run Tests</button>
            <button type="button" id="cl2-save-btn" class="cl2-btn">Save${dirtyCount ? ` (${dirtyCount})` : ""}</button>
            <button type="button" id="cl2-toggle-left" class="cl2-btn ${state.showLeft ? "is-on" : ""}">Sidebar</button>
            <button type="button" id="cl2-toggle-bottom" class="cl2-btn ${state.showBottom ? "is-on" : ""}">Run Panel</button>
            <button type="button" id="cl2-toggle-right" class="cl2-btn ${state.showRight ? "is-on" : ""}">AI Mentor</button>
            <button type="button" id="cl2-full-btn" class="cl2-btn ${state.isFullscreen ? "is-on" : ""}" title="Toggle Fullscreen IDE">${state.isFullscreen ? "✕ Exit Full" : "⛶ Fullscreen"}</button>
            <button type="button" id="cl2-settings-btn" class="cl2-btn ${state.showSettings ? "is-on" : ""}" title="Editor Settings">⚙</button>
          </div>
        </div>

        ${state.showSettings ? `
          <div class="cl2-settings-bar">
            <label>Font <input id="cl2-set-font" type="number" min="11" max="22" value="${state.settings.font_size}" /></label>
            <label>Tab <input id="cl2-set-tab" type="number" min="2" max="8" value="${state.settings.tab_size}" /></label>
            <label><input id="cl2-set-wrap" type="checkbox" ${state.settings.word_wrap ? "checked" : ""} /> Word Wrap</label>
            <label><input id="cl2-set-map" type="checkbox" ${state.settings.minimap ? "checked" : ""} /> Minimap</label>
            <label><input id="cl2-set-auto" type="checkbox" ${state.settings.auto_save ? "checked" : ""} /> Autosave</label>
            <label>Theme
              <select id="cl2-set-theme">
                <option value="devsim-teal" ${state.settings.theme === "devsim-teal" ? "selected" : ""}>DevSim Dark</option>
                <option value="vs-dark" ${state.settings.theme === "vs-dark" ? "selected" : ""}>VS Dark</option>
                <option value="vs" ${state.settings.theme === "vs" ? "selected" : ""}>VS Light</option>
              </select>
            </label>
          </div>
        ` : ""}

        <div class="cl2-body ${state.showLeft ? "" : "no-left"} ${state.showRight ? "" : "no-right"}">
          ${state.showLeft ? `
            <aside class="cl2-left">
              <div class="cl2-activity-bar">
                <button type="button" class="${state.leftPanel === "explorer" ? "is-active" : ""}" data-cl2-left="explorer">Files</button>
                <button type="button" class="${state.leftPanel === "search" ? "is-active" : ""}" data-cl2-left="search">Search</button>
                <button type="button" class="${state.leftPanel === "run" ? "is-active" : ""}" data-cl2-left="run">Run</button>
                <button type="button" class="${state.leftPanel === "git" ? "is-active" : ""}" data-cl2-left="git">Git</button>
                <button type="button" class="${state.leftPanel === "eval" ? "is-active" : ""}" data-cl2-left="eval">Eval</button>
              </div>
              <div class="cl2-side-content">
                ${state.leftPanel === "explorer" ? `
                  <div class="cl2-side-head">
                    <span class="mono">EXPLORER</span>
                    <div style="display:flex;gap:4px;">
                      <button type="button" id="cl2-new-file-btn" class="cl2-mini-btn">+ File</button>
                      <button type="button" id="cl2-new-folder-btn" class="cl2-mini-btn">+ Dir</button>
                    </div>
                  </div>
                  <input id="cl2-file-filter" class="cl2-input" type="search" placeholder="Filter files..." value="${esc(state.fileFilter)}" />
                  <div class="cl2-file-list">${renderFileTreeHtml(filteredFiles)}</div>
                ` : state.leftPanel === "search" ? `
                  <div class="cl2-side-head"><span class="mono">SEARCH IN PROJECT</span></div>
                  <input id="cl2-search-input" class="cl2-input" type="search" placeholder="Search code (min 2 chars)..." value="${esc(state.searchQuery)}" />
                  <div class="cl2-search-hits">
                    ${matches.length ? matches.map((m) => `<button type="button" class="cl2-hit" data-cl2-jump="${esc(m.path)}" data-cl2-line="${m.line}"><span class="mono">${esc(m.path)}:${m.line}</span><div>${esc(m.text.trim().slice(0, 60))}</div></button>`).join("") : `<p class="cl2-muted">Type at least 2 characters to search project files.</p>`}
                  </div>
                ` : state.leftPanel === "run" ? `
                  <div class="cl2-side-head"><span class="mono">RUN CONFIGURATION</span></div>
                  <div class="cl2-run-sidebar">
                    <label class="cl2-label">Runtime
                      <select id="cl2-side-runtime" class="cl2-select">
                        ${RUN_OPTIONS.map((r) => `<option value="${r}" ${state.runCommand === r ? "selected" : ""}>${r === "auto" ? `Auto (${resolveCommand("auto")})` : r}</option>`).join("")}
                      </select>
                    </label>
                    <label class="cl2-label">Entry File
                      <select id="cl2-side-entry" class="cl2-select">
                        ${state.files.map((f) => `<option value="${esc(f.path)}" ${(state.runEntry || state.activeFile) === f.path ? "selected" : ""}>${esc(f.path)}</option>`).join("")}
                      </select>
                    </label>
                    <label class="cl2-label">Program Stdin
                      <textarea id="cl2-side-stdin" class="cl2-textarea" rows="3" placeholder="Optional stdin lines...">${esc(state.runStdin)}</textarea>
                    </label>
                    <div style="display:flex;gap:6px;">
                      <button type="button" id="cl2-side-exec-btn" class="cl2-btn cl2-btn-run" style="flex:1;" ${state.isRunning ? "disabled" : ""}>▶ Run Now</button>
                      <button type="button" id="cl2-side-test-btn" class="cl2-btn cl2-btn-test" ${state.isRunning ? "disabled" : ""}>✓ Tests</button>
                    </div>
                    <div class="mono cl2-sublabel">RUN HISTORY (${state.executions.length})</div>
                    ${state.executions.length ? state.executions.map((ex, i) => `
                      <button type="button" class="cl2-hit ${i === state.selectedExecIdx ? "is-picked" : ""}" data-cl2-pick-exec="${i}">
                        <span class="mono ${ex.exit_code === 0 ? "cl2-ok-txt" : "cl2-err-txt"}">${ex.exit_code === 0 ? "✓" : "✖"} ${esc(ex.command)}</span>
                        <span class="mono cl2-muted">${ex.duration_ms}ms • exit ${ex.exit_code}</span>
                      </button>
                    `).join("") : `<p class="cl2-muted">No executions yet.</p>`}
                  </div>
                ` : state.leftPanel === "git" ? `
                  <div class="cl2-side-head"><span class="mono">SOURCE CONTROL</span></div>
                  <div class="cl2-git-box">
                    <div class="cl2-git-row">
                      <input id="cl2-branch-input" class="cl2-input" type="text" placeholder="Branch name..." value="${esc(state.git.branch || "main")}" />
                      <button type="button" id="cl2-branch-btn" class="cl2-mini-btn">Switch</button>
                    </div>
                    <textarea id="cl2-commit-msg" class="cl2-textarea" rows="2" placeholder="Commit message..."></textarea>
                    <button type="button" id="cl2-commit-btn" class="cl2-btn cl2-btn-run" style="width:100%;">Commit (${(state.git.modified_files || []).length} changed)</button>
                    <div class="mono cl2-sublabel">COMMIT HISTORY</div>
                    ${(state.git.commits || []).slice(0, 8).map((c) => `<div class="cl2-commit-item"><span class="mono">${esc(c.commit_sha)}</span> ${esc(c.message)}</div>`).join("")}
                  </div>
                ` : `
                  <div class="cl2-side-head">
                    <span class="mono">ANALYSIS &amp; EVAL</span>
                    <button type="button" id="cl2-eval-btn" class="cl2-mini-btn">Evaluate</button>
                  </div>
                  ${renderOverviewHtml(state.project && state.project.analysis, state.evaluation)}
                `}
              </div>
            </aside>
          ` : ""}

          <main class="cl2-center">
            <div class="cl2-tabs">
              ${state.openTabs.map((p) => `
                <div class="cl2-tab ${p === state.activeFile ? "is-active" : ""}">
                  <button type="button" class="cl2-tab-btn" data-cl2-open="${esc(p)}">${esc(p.split("/").pop())}${state.dirtyMap[p] ? " ●" : ""}</button>
                  ${state.openTabs.length > 1 ? `<button type="button" class="cl2-tab-x" data-cl2-close="${esc(p)}">×</button>` : ""}
                </div>
              `).join("")}
              <select id="cl2-lang-select" class="cl2-select-sm cl2-lang-tag" aria-label="Editor Language Mode" ${curFile ? "" : "disabled"}>
                ${EDITOR_LANGUAGES.map((l) => `<option value="${l}" ${curFile && curFile.language === l ? "selected" : ""}>${l}</option>`).join("")}
              </select>
            </div>
            <div class="cl2-breadcrumbs mono">
              <span>${esc(state.project ? state.project.name : "Workspace")}</span>
              ${state.activeFile ? `<span>›</span><span class="cl2-crumb-active">${esc(state.activeFile.split("/").join(" › "))}</span>` : ""}
              <span class="cl2-crumb-cursor" id="cl2-cursor-pos">Ln ${state.cursorPos.lineNumber}, Col ${state.cursorPos.column}</span>
            </div>
            <div class="cl2-editor-stage">
              <div id="cl2-monaco-host" class="cl2-monaco-host"></div>
              <textarea id="cl2-fallback-editor" class="cl2-fallback-editor" spellcheck="false">${esc(curFile ? curFile.content : "")}</textarea>
            </div>
            ${state.showBottom ? `
              <section class="cl2-bottom">
                <div class="cl2-bottom-bar">
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="${state.bottomTab === "run" ? "is-active" : ""}" data-cl2-bottom="run">▶ Run &amp; Output</button>
                    <button type="button" class="${state.bottomTab === "problems" ? "is-active" : ""}" data-cl2-bottom="problems">Problems (${problems.length})</button>
                    <button type="button" class="${state.bottomTab === "gitdiff" ? "is-active" : ""}" data-cl2-bottom="gitdiff">Git Diff</button>
                    <button type="button" class="${state.bottomTab === "runtime" ? "is-active" : ""}" data-cl2-bottom="runtime">Runtimes</button>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${hasHtml && state.bottomTab === "run" ? `<button type="button" id="cl2-web-preview-btn" class="cl2-mini-btn">${state.showWebPreview ? "Show Console" : "Live HTML Preview"}</button>` : ""}
                    ${state.bottomTab === "run" ? `<button type="button" id="cl2-copy-out-btn" class="cl2-mini-btn">Copy</button><button type="button" id="cl2-clear-out-btn" class="cl2-mini-btn">Clear</button>` : ""}
                  </div>
                </div>
                ${state.bottomTab === "run" ? `
                  <div class="cl2-run-toolbar">
                    <select id="cl2-bar-runtime" class="cl2-select-sm" aria-label="Run command">
                      ${RUN_OPTIONS.map((r) => `<option value="${r}" ${state.runCommand === r ? "selected" : ""}>${r === "auto" ? `Auto (${resolveCommand("auto")})` : r}</option>`).join("")}
                    </select>
                    <select id="cl2-bar-entry" class="cl2-select-sm" aria-label="Entry file">
                      ${state.files.map((f) => `<option value="${esc(f.path)}" ${(state.runEntry || state.activeFile) === f.path ? "selected" : ""}>${esc(f.path)}</option>`).join("")}
                    </select>
                    <input id="cl2-bar-stdin" class="cl2-input cl2-bar-stdin" type="text" placeholder="stdin input (optional)..." value="${esc(state.runStdin)}" />
                    <button type="button" id="cl2-bar-run-btn" class="cl2-mini-btn cl2-btn-run" ${state.isRunning ? "disabled" : ""}>▶ Run</button>
                  </div>
                ` : ""}
                <div class="cl2-bottom-body mono">
                  ${state.bottomTab === "gitdiff"
                    ? `<pre>${esc((state.git && state.git.diff_patch) || "Working tree clean.")}</pre>`
                    : state.bottomTab === "problems"
                    ? (problems.length ? problems.map((p) => `<div class="cl2-problem-row">⚠ ${esc(p)}</div>`).join("") : `<div class="cl2-ok-txt">✓ No structural issues detected in project analysis.</div>`)
                    : state.bottomTab === "runtime"
                    ? `<pre>Isolation: ${esc(caps.isolation || "ephemeral_tempdir")} | Timeout: ${caps.timeout_seconds || 5}s | Monaco Languages: ${EDITOR_LANGUAGES.length}\n${Object.entries(caps.runtimes || {}).map(([k, v]) => `${k}: ${v ? "available" : "unavailable"}`).join(" | ")}\n\n${esc(caps.notes || "")}</pre>`
                    : state.showWebPreview && hasHtml
                    ? `<iframe class="cl2-web-frame" sandbox="allow-scripts" title="Sandboxed Web Preview" srcdoc="${esc(buildWebPreviewSrcDoc())}"></iframe>`
                    : selExec
                    ? `<div class="cl2-exec-meta"><span>$ ${esc(selExec.command)}</span><span class="cl2-exit-pill ${selExec.exit_code === 0 ? "is-ok" : "is-bad"}">exit ${selExec.exit_code} • ${selExec.duration_ms}ms</span></div><pre class="cl2-stdout">${esc(selExec.stdout || "(no stdout)")}</pre>${selExec.stderr ? `<pre class="cl2-stderr">${esc(selExec.stderr)}</pre>` : ""}`
                    : `<div class="cl2-muted">Select a runtime &amp; entry file above and click ▶ Run to execute inside the isolated sandbox.</div>`}
                </div>
              </section>
            ` : ""}
          </main>

          ${state.showRight ? `
            <aside class="cl2-right">
              <div class="cl2-side-head">
                <span class="mono">AI ENGINEERING MENTOR</span>
                <select id="cl2-ai-mode" class="cl2-select-sm" aria-label="AI Assistance Mode">
                  <option value="learning" ${state.settings.ai_mode === "learning" ? "selected" : ""}>Learning</option>
                  <option value="developer" ${state.settings.ai_mode === "developer" ? "selected" : ""}>Developer</option>
                  <option value="challenge" ${state.settings.ai_mode === "challenge" ? "selected" : ""}>Challenge</option>
                </select>
              </div>
              <div class="cl2-ai-actions">
                <button type="button" class="cl2-mini-btn" data-cl2-ai="explain">Explain</button>
                <button type="button" class="cl2-mini-btn" data-cl2-ai="debug">Debug</button>
                <button type="button" class="cl2-mini-btn" data-cl2-ai="review">Review</button>
                <button type="button" class="cl2-mini-btn" data-cl2-ai="tests">Gen Tests</button>
                <button type="button" class="cl2-mini-btn" data-cl2-ai="architecture">Arch</button>
              </div>
              <div class="cl2-ai-feed">
                ${state.aiMessages.length ? state.aiMessages.map((m) => `<div class="cl2-ai-msg"><strong>${esc(m.headline)}</strong><span class="mono cl2-ai-tag">${esc(m.mode)}</span><p>${esc(m.guidance)}</p></div>`).join("") : `<p class="cl2-muted">Ask about the active file, failing execution, or architecture. Modes control assistance level.</p>`}
              </div>
              <form id="cl2-ai-form" class="cl2-ai-form">
                <input id="cl2-ai-input" class="cl2-input" type="text" placeholder="Ask AI Mentor..." />
                <button type="submit" class="cl2-btn cl2-btn-run">Ask</button>
              </form>
            </aside>
          ` : ""}
        </div>

        <footer class="cl2-statusbar mono">
          <div style="display:flex;gap:12px;align-items:center;">
            <span>⎇ ${esc((state.git && state.git.branch) || "main")}</span>
            <span>${state.files.length} files</span>
            <span>${dirtyCount ? "Unsaved edits" : state.settings.auto_save ? "Autosave: On" : "Synced"}</span>
          </div>
          <div style="display:flex;gap:12px;align-items:center;">
            <span id="cl2-sb-cursor">Ln ${state.cursorPos.lineNumber}, Col ${state.cursorPos.column}</span>
            <span>Spaces: ${state.settings.tab_size}</span>
            <span>UTF-8</span>
            <span>${curFile ? esc(curFile.language) : "text"}</span>
            <span class="cl2-ok-txt">● Sandbox Ready</span>
          </div>
        </footer>
      </div>`;
  }

  function renderOverviewHtml(analysis, evaluation) {
    const a = analysis || {};
    const evalHtml = evaluation ? evaluation.dimensions.map((d) => `<div class="cl2-eval-row"><span>${esc(d.category)}</span><strong>${d.score !== null ? `${d.score}%` : "N/A"}</strong><small>${esc(d.evidence)}</small></div>`).join("") : "";
    return `<div class="cl2-overview">
      <div><strong>Primary:</strong> ${esc(a.primary_language || "unknown")} (${a.file_count || state.files.length} files)</div>
      <div><strong>Entry:</strong> ${esc((a.entry_points || []).join(", ") || "none")}</div>
      <div><strong>Tests:</strong> ${esc((a.test_files || []).join(", ") || "none")}</div>
      <div><strong>Deps:</strong> ${esc((a.dependencies || []).join(", ") || "none")}</div>
      ${evalHtml ? `<div class="mono cl2-sublabel" style="margin-top:8px;">ENGINEERING EVALUATION</div>${evalHtml}` : ""}
    </div>`;
  }

  function mountEditor(role, rerender, setToast) {
    const cur = activeFileObj();
    const host = document.getElementById("cl2-monaco-host");
    const fb = document.getElementById("cl2-fallback-editor");
    if (monacoEd) { monacoEd.dispose(); monacoEd = null; }
    const handleEdit = (val) => {
      if (!cur) return;
      cur.content = val;
      state.dirtyMap[cur.path] = true;
      if (state.settings.auto_save) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
          await DevSimApi.upsertProjectFile(role, state.activeId, cur.path, cur.content);
          delete state.dirtyMap[cur.path];
        }, 900);
      }
    };
    if (fb) fb.addEventListener("input", () => handleEdit(fb.value));
    if (host && window.monaco && window.monaco.editor) {
      host.style.display = "block";
      if (fb) fb.style.display = "none";
      monacoEd = window.monaco.editor.create(host, {
        value: cur ? cur.content : "",
        language: cur ? cur.language : "plaintext",
        theme: state.settings.theme || "devsim-teal",
        fontSize: state.settings.font_size || 13,
        tabSize: state.settings.tab_size || 2,
        wordWrap: state.settings.word_wrap ? "on" : "off",
        minimap: { enabled: !!state.settings.minimap },
        automaticLayout: true,
        scrollBeyondLastLine: false,
      });
      monacoEd.onDidChangeModelContent(() => handleEdit(monacoEd.getValue()));
      monacoEd.onDidChangeCursorPosition((e) => {
        state.cursorPos = { lineNumber: e.position.lineNumber, column: e.position.column };
        const txt = `Ln ${e.position.lineNumber}, Col ${e.position.column}`;
        const c1 = document.getElementById("cl2-cursor-pos"), c2 = document.getElementById("cl2-sb-cursor");
        if (c1) c1.textContent = txt;
        if (c2) c2.textContent = txt;
      });
      monacoEd.addCommand(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.KeyS, async () => {
        if (!cur) return;
        await DevSimApi.upsertProjectFile(role, state.activeId, cur.path, cur.content);
        delete state.dirtyMap[cur.path];
        setToast(`Saved ${cur.path}`);
        rerender();
      });
    }
  }

  function openNewProjectModal(role, rerender, setToast) {
    window.openDevSimModal(`
      <h3 id="work-modal-title" style="margin:0 0 10px;font-family:Antonio,sans-serif;font-size:28px;">NEW OR IMPORT PROJECT</h3>
      <div style="display:grid;gap:12px;">
        <form id="cl2-tpl-form" style="display:grid;gap:8px;padding:10px;border:1px solid #dfd2bc;border-radius:10px;">
          <strong style="font-size:13px;">Create from Language Template</strong>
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
      state.projects = (await DevSimApi.listProjects(role)).projects;
      await loadProject(role, res.project.id);
      window.closeDevSimModal(false); setToast(`Created ${res.project.name}`); rerender();
    });
    document.getElementById("cl2-gh-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await DevSimApi.importGithubProject(role, { repo: document.getElementById("cl2-gh-repo").value, branch: document.getElementById("cl2-gh-branch").value });
        state.projects = (await DevSimApi.listProjects(role)).projects;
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
        state.projects = (await DevSimApi.listProjects(role)).projects;
        await loadProject(role, res.project.id);
        window.closeDevSimModal(false); setToast(`Imported ${f.name}`); rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    });
  }

  function bindEvents(root, ws, hooks) {
    const role = ws.personaRole || "student";
    const { renderWorkspace: rerender, setToast } = hooks;
    const retryBtn = document.getElementById("cl2-retry-boot");
    if (retryBtn) retryBtn.addEventListener("click", async () => { state.bootError = ""; state.booted = false; await ensureBooted(role); rerender(); });
    root.querySelectorAll("[data-ws-tab-jump]").forEach((b) => b.addEventListener("click", () => window.activateWorkspaceTab(b.dataset.wsTabJump)));
    if (!DevSimApi.isOnline() || !state.booted) return;
    mountEditor(role, rerender, setToast);

    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on("cl2-project-select", "change", async (e) => { await loadProject(role, e.target.value); rerender(); });
    on("cl2-new-proj-btn", "click", () => openNewProjectModal(role, rerender, setToast));
    on("cl2-toggle-left", "click", () => { state.showLeft = !state.showLeft; rerender(); });
    on("cl2-toggle-bottom", "click", () => { state.showBottom = !state.showBottom; rerender(); });
    on("cl2-toggle-right", "click", () => { state.showRight = !state.showRight; rerender(); });
    on("cl2-full-btn", "click", () => { state.isFullscreen = !state.isFullscreen; rerender(); });
    on("cl2-settings-btn", "click", () => { state.showSettings = !state.showSettings; rerender(); });
    on("cl2-file-filter", "input", (e) => { state.fileFilter = e.target.value; rerender(); });
    on("cl2-search-input", "input", (e) => { state.searchQuery = e.target.value; rerender(); });
    on("cl2-web-preview-btn", "click", () => { state.showWebPreview = !state.showWebPreview; rerender(); });
    on("cl2-clear-out-btn", "click", () => { state.executions = []; state.selectedExecIdx = 0; rerender(); });
    on("cl2-copy-out-btn", "click", () => {
      const ex = state.executions[state.selectedExecIdx] || state.executions[0];
      if (ex && navigator.clipboard) navigator.clipboard.writeText(`${ex.stdout || ""}\n${ex.stderr || ""}`.trim()).then(() => { setToast("Copied output."); rerender(); });
    });

    const saveCur = async () => {
      const cur = activeFileObj();
      if (!cur) return;
      await DevSimApi.upsertProjectFile(role, state.activeId, cur.path, cur.content);
      delete state.dirtyMap[cur.path];
      state.git = await DevSimApi.getProjectGit(role, state.activeId);
    };
    on("cl2-save-btn", "click", async () => { await saveCur(); setToast("Saved file to workspace."); rerender(); });

    const runExec = async (cmdOverride) => {
      state.isRunning = true; state.showBottom = true; state.bottomTab = "run"; state.showWebPreview = false; rerender();
      try {
        await saveCur();
        const cmd = resolveCommand(cmdOverride || state.runCommand);
        const pickedPath = state.runEntry || state.activeFile;
        const entry = /\.(md|txt)$/i.test(pickedPath) ? pickDefaultEntry(state.files) : pickedPath;
        const res = await DevSimApi.executeProject(role, state.activeId, { command: cmd, entry_point: entry, stdin: state.runStdin || "" });
        state.executions.unshift(res);
        state.selectedExecIdx = 0;
      } catch (err) {
        state.executions.unshift({ command: cmdOverride || state.runCommand, exit_code: 1, stdout: "", stderr: err.message, duration_ms: 0 });
        state.selectedExecIdx = 0;
        setToast(err.message, true);
      } finally {
        state.isRunning = false; rerender();
      }
    };
    on("cl2-run-btn", "click", () => runExec());
    on("cl2-bar-run-btn", "click", () => runExec());
    on("cl2-side-exec-btn", "click", () => runExec());
    const runTests = () => {
      const lang = (activeFileObj() && activeFileObj().language) || (state.project && state.project.primary_language) || "python";
      runExec(lang === "javascript" || lang === "typescript" ? "node_test" : "unittest");
    };
    on("cl2-test-btn", "click", runTests);
    on("cl2-side-test-btn", "click", runTests);

    on("cl2-side-runtime", "change", (e) => { state.runCommand = e.target.value; rerender(); });
    on("cl2-bar-runtime", "change", (e) => { state.runCommand = e.target.value; rerender(); });
    on("cl2-side-entry", "change", (e) => { state.runEntry = e.target.value; rerender(); });
    on("cl2-bar-entry", "change", (e) => { state.runEntry = e.target.value; rerender(); });
    on("cl2-side-stdin", "input", (e) => { state.runStdin = e.target.value; });
    on("cl2-bar-stdin", "input", (e) => { state.runStdin = e.target.value; });

    on("cl2-lang-select", "change", (e) => {
      const cur = activeFileObj();
      if (!cur) return;
      cur.language = e.target.value;
      if (monacoEd && window.monaco && window.monaco.editor) window.monaco.editor.setModelLanguage(monacoEd.getModel(), cur.language);
    });

    on("cl2-new-file-btn", "click", async () => {
      const p = window.prompt("New file path (e.g. src/app.py, main.go, Main.java):");
      if (!p) return;
      try {
        await DevSimApi.upsertProjectFile(role, state.activeId, p, "");
        await loadProject(role, state.activeId);
        if (!state.openTabs.includes(p)) state.openTabs.push(p);
        state.activeFile = p; rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    });
    on("cl2-new-folder-btn", "click", async () => {
      const d = window.prompt("New folder name (creates folder/.gitkeep):");
      if (!d) return;
      const clean = d.replace(/\/+$/, "");
      try {
        await DevSimApi.upsertProjectFile(role, state.activeId, `${clean}/.gitkeep`, "");
        await loadProject(role, state.activeId);
        rerender();
      } catch (err) { setToast(err.message, true); rerender(); }
    });
    on("cl2-commit-btn", "click", async () => {
      const msg = (document.getElementById("cl2-commit-msg").value || "").trim();
      if (msg.length < 3) { setToast("Enter a commit message (min 3 chars).", true); rerender(); return; }
      await saveCur();
      await DevSimApi.commitProjectGit(role, state.activeId, msg);
      state.git = await DevSimApi.getProjectGit(role, state.activeId);
      setToast("Committed changes to " + state.git.branch); rerender();
    });
    on("cl2-branch-btn", "click", async () => {
      const br = (document.getElementById("cl2-branch-input").value || "").trim();
      if (!br) return;
      await DevSimApi.switchProjectBranch(role, state.activeId, br);
      state.git = await DevSimApi.getProjectGit(role, state.activeId);
      setToast("Switched to branch " + br); rerender();
    });
    on("cl2-eval-btn", "click", async () => { state.evaluation = await DevSimApi.evaluateProject(role, state.activeId); rerender(); });

    const patchSetting = async (patch) => { state.settings = await DevSimApi.updateWorkspaceSettings(role, patch); rerender(); };
    on("cl2-set-font", "change", (e) => patchSetting({ font_size: Number(e.target.value) }));
    on("cl2-set-tab", "change", (e) => patchSetting({ tab_size: Number(e.target.value) }));
    on("cl2-set-wrap", "change", (e) => patchSetting({ word_wrap: e.target.checked }));
    on("cl2-set-map", "change", (e) => patchSetting({ minimap: e.target.checked }));
    on("cl2-set-auto", "change", (e) => patchSetting({ auto_save: e.target.checked }));
    on("cl2-set-theme", "change", (e) => patchSetting({ theme: e.target.value }));
    on("cl2-ai-mode", "change", (e) => patchSetting({ ai_mode: e.target.value }));

    const askAi = async (action, question) => {
      const lastExec = state.executions[0];
      const res = await DevSimApi.assistProjectAi(role, state.activeId, {
        action, mode: state.settings.ai_mode || "learning", active_file: state.activeFile,
        selected_code: monacoEd ? monacoEd.getModel().getValueInRange(monacoEd.getSelection()) : "",
        question: question || "", last_error: lastExec && lastExec.exit_code !== 0 ? (lastExec.stderr || lastExec.stdout) : "",
      });
      state.aiMessages.unshift(res); rerender();
    };
    root.querySelectorAll("[data-cl2-ai]").forEach((b) => b.addEventListener("click", () => askAi(b.dataset.cl2Ai, "")));
    on("cl2-ai-form", "submit", (e) => { e.preventDefault(); const q = document.getElementById("cl2-ai-input").value.trim(); if (q) askAi("ask", q); });

    root.querySelectorAll("[data-cl2-left]").forEach((b) => b.addEventListener("click", () => { state.leftPanel = b.dataset.cl2Left; rerender(); }));
    root.querySelectorAll("[data-cl2-bottom]").forEach((b) => b.addEventListener("click", () => { state.bottomTab = b.dataset.cl2Bottom; rerender(); }));
    root.querySelectorAll("[data-cl2-pick-exec]").forEach((b) => b.addEventListener("click", () => { state.selectedExecIdx = Number(b.dataset.cl2PickExec); state.bottomTab = "run"; state.showBottom = true; rerender(); }));
    root.querySelectorAll("[data-cl2-dir]").forEach((b) => b.addEventListener("click", () => { state.collapsedDirs[b.dataset.cl2Dir] = !state.collapsedDirs[b.dataset.cl2Dir]; rerender(); }));
    root.querySelectorAll("[data-cl2-open]").forEach((b) => b.addEventListener("click", () => { const p = b.dataset.cl2Open; if (!state.openTabs.includes(p)) state.openTabs.push(p); state.activeFile = p; state.runEntry = p; rerender(); }));
    root.querySelectorAll("[data-cl2-close]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const p = b.dataset.cl2Close; state.openTabs = state.openTabs.filter((x) => x !== p); if (state.activeFile === p) state.activeFile = state.openTabs[0] || ""; rerender(); }));
    root.querySelectorAll("[data-cl2-rename]").forEach((b) => b.addEventListener("click", async () => {
      const oldP = b.dataset.cl2Rename, newP = window.prompt("Rename file to:", oldP);
      if (!newP || newP === oldP) return;
      try { await DevSimApi.renameProjectFile(role, state.activeId, oldP, newP); await loadProject(role, state.activeId); state.activeFile = newP; rerender(); } catch (err) { setToast(err.message, true); rerender(); }
    }));
    root.querySelectorAll("[data-cl2-del]").forEach((b) => b.addEventListener("click", async () => {
      const p = b.dataset.cl2Del;
      if (!window.confirm(`Delete ${p}?`)) return;
      await DevSimApi.deleteProjectFile(role, state.activeId, p); await loadProject(role, state.activeId); rerender();
    }));
    root.querySelectorAll("[data-cl2-jump]").forEach((b) => b.addEventListener("click", () => {
      const p = b.dataset.cl2Jump, ln = Number(b.dataset.cl2Line || 1);
      if (!state.openTabs.includes(p)) state.openTabs.push(p);
      state.activeFile = p; rerender();
      setTimeout(() => { if (monacoEd) { monacoEd.revealLineInCenter(ln); monacoEd.setPosition({ lineNumber: ln, column: 1 }); } }, 40);
    }));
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
    state.projects = (await DevSimApi.listProjects(role)).projects;
    await loadProject(role, res.project.id);
    window.dispatchEvent(new CustomEvent("devsim:rerender-ws"));
  }

  return { renderHtml, bindEvents, launchTemplate };
})();
