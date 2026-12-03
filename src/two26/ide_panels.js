// DevSim IDE Sidebar Panels, Search/Replace, Source Control & Command Palette Renderers

window.DevSimIdePanels = (function () {
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function renderFileTreeHtml(st) {
    const filtered = st.files.filter((f) => !st.fileFilter || f.path.toLowerCase().includes(st.fileFilter.toLowerCase()));
    const root = { dirs: {}, files: [] };
    filtered.forEach((f) => {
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
        const collapsed = !!st.collapsedDirs[fullDir];
        return `<div class="cl2-dir-wrap" data-cl2-drop-dir="${esc(fullDir)}">
          <button type="button" class="cl2-dir-btn" style="padding-left:${6 + depth * 12}px" data-cl2-dir="${esc(fullDir)}">
            <span>${collapsed ? "▸" : "▾"}</span><span class="cl2-dir-name">${esc(d)}</span>
          </button>
          ${collapsed ? "" : renderNode(node.dirs[d], fullDir, depth + 1)}
        </div>`;
      }).join("");
      const fileHtml = node.files.map((f) => {
        const name = f.path.split("/").pop();
        const isDirty = !!st.dirtyMap[f.path];
        const isMod = (st.git && st.git.modified_files || []).includes(f.path);
        if (st.inlineEdit && st.inlineEdit.mode === "rename" && st.inlineEdit.targetPath === f.path) {
          return `<div class="cl2-inline-row" style="padding-left:${6 + depth * 12}px">
            <span class="mono cl2-ext">REN</span>
            <input id="cl2-inline-input" class="cl2-inline-input" type="text" value="${esc(st.inlineEdit.value)}" placeholder="New path..." aria-label="Rename file" />
            <button type="button" id="cl2-inline-ok" class="cl2-mini-btn" title="Confirm (Enter)">✓</button>
            <button type="button" id="cl2-inline-cancel" class="cl2-mini-btn" title="Cancel (Esc)">×</button>
          </div>`;
        }
        return `<div class="cl2-file-row ${f.path === st.activeFile ? "is-active" : ""}" style="padding-left:${6 + depth * 12}px" draggable="true" data-cl2-drag-file="${esc(f.path)}">
          <button type="button" class="cl2-file-open" data-cl2-open="${esc(f.path)}" title="${esc(f.path)}">
            <span class="mono cl2-ext">${esc((name.split(".").pop() || "txt").slice(0, 3).toUpperCase())}</span>
            <span class="cl2-fname">${esc(name)}</span>
            ${isDirty ? `<span class="cl2-dot" title="Unsaved">●</span>` : isMod ? `<span class="cl2-mod-m" title="Modified in Git">M</span>` : ""}
          </button>
          <button type="button" class="cl2-file-act" data-cl2-ctx="${esc(f.path)}" title="File actions">⋯</button>
        </div>`;
      }).join("");
      return dirHtml + fileHtml;
    };
    const inlineNewHtml = (st.inlineEdit && (st.inlineEdit.mode === "file" || st.inlineEdit.mode === "folder"))
      ? `<div class="cl2-inline-row">
          <span class="mono cl2-ext">${st.inlineEdit.mode === "folder" ? "DIR" : "NEW"}</span>
          <input id="cl2-inline-input" class="cl2-inline-input" type="text" value="${esc(st.inlineEdit.value)}" placeholder="${st.inlineEdit.mode === "folder" ? "e.g. src/utils" : "e.g. src/app.py"}" aria-label="${st.inlineEdit.mode === "folder" ? "New folder path" : "New file path"}" />
          <button type="button" id="cl2-inline-ok" class="cl2-mini-btn" title="Create (Enter)">✓</button>
          <button type="button" id="cl2-inline-cancel" class="cl2-mini-btn" title="Cancel (Esc)">×</button>
        </div>`
      : "";
    return inlineNewHtml + (renderNode(root, "", 0) || (inlineNewHtml ? "" : `<p class="cl2-muted">No matching files.</p>`));
  }

  function renderExplorerHtml(st) {
    const ctx = st.contextMenu;
    return `
      <div class="cl2-side-head">
        <span class="mono">EXPLORER</span>
        <div class="cl2-head-acts">
          <button type="button" id="cl2-new-file-btn" class="cl2-mini-btn" title="New File">+ File</button>
          <button type="button" id="cl2-new-folder-btn" class="cl2-mini-btn" title="New Folder">+ Dir</button>
          <label class="cl2-mini-btn" title="Upload File" style="cursor:pointer;">↑<input id="cl2-upload-file" type="file" style="display:none;" /></label>
          ${st.clipboardFile ? `<button type="button" id="cl2-paste-btn" class="cl2-mini-btn" title="Paste ${esc(st.clipboardFile)}">Paste</button>` : ""}
        </div>
      </div>
      <input id="cl2-file-filter" class="cl2-input" type="search" placeholder="Filter files..." value="${esc(st.fileFilter)}" />
      <div class="cl2-file-list" data-cl2-drop-dir="">${renderFileTreeHtml(st)}</div>
      ${ctx ? `
        <div class="cl2-ctx-bar">
          <span class="mono cl2-muted" style="font-size:10px;overflow:hidden;text-overflow:ellipsis;">${esc(ctx)}</span>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
            <button type="button" class="cl2-mini-btn" data-cl2-rename="${esc(ctx)}">Rename</button>
            <button type="button" class="cl2-mini-btn" data-cl2-dup="${esc(ctx)}">Duplicate</button>
            <button type="button" class="cl2-mini-btn" data-cl2-copy="${esc(ctx)}">Copy</button>
            <button type="button" class="cl2-mini-btn cl2-err-txt" data-cl2-del="${esc(ctx)}">Delete</button>
            <button type="button" class="cl2-mini-btn" id="cl2-ctx-close">Close</button>
          </div>
        </div>
      ` : ""}`;
  }

  function findSearchGroups(st) {
    const q = (st.searchQuery || "").trim();
    if (q.length < 2) return [];
    const opts = st.searchOpts || {};
    let re;
    try {
      let pat = opts.useRegex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (opts.wholeWord) pat = `\\b${pat}\\b`;
      re = new RegExp(pat, opts.caseSensitive ? "g" : "gi");
    } catch { return []; }

    const groups = [];
    for (const f of st.files) {
      if (opts.includeGlob && !f.path.includes(opts.includeGlob.replace(/\*/g, ""))) continue;
      if (opts.excludeGlob && f.path.includes(opts.excludeGlob.replace(/\*/g, ""))) continue;
      const hits = [];
      const lines = (f.content || "").split("\n");
      for (let i = 0; i < lines.length; i++) {
        re.lastIndex = 0;
        if (re.test(lines[i])) {
          hits.push({ line: i + 1, text: lines[i].trim().slice(0, 80) });
          if (hits.length >= 25) break;
        }
      }
      if (hits.length) groups.push({ path: f.path, hits });
      if (groups.length >= 30) break;
    }
    return groups;
  }

  function renderSearchHtml(st) {
    const opts = st.searchOpts || {};
    const groups = findSearchGroups(st);
    const totalHits = groups.reduce((acc, g) => acc + g.hits.length, 0);
    return `
      <div class="cl2-side-head"><span class="mono">SEARCH &amp; REPLACE</span><span class="mono cl2-muted">${totalHits} hits</span></div>
      <div class="cl2-search-box">
        <input id="cl2-search-input" class="cl2-input" type="search" placeholder="Search across files..." value="${esc(st.searchQuery)}" />
        <div style="display:flex;gap:4px;">
          <input id="cl2-replace-input" class="cl2-input" style="flex:1;" type="text" placeholder="Replace with..." value="${esc(st.replaceQuery)}" />
          <button type="button" id="cl2-replace-all-btn" class="cl2-mini-btn" title="Replace all matches">All</button>
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button type="button" class="cl2-mini-btn ${opts.caseSensitive ? "is-on" : ""}" data-cl2-sopt="caseSensitive" title="Match Case">Aa</button>
          <button type="button" class="cl2-mini-btn ${opts.wholeWord ? "is-on" : ""}" data-cl2-sopt="wholeWord" title="Whole Word">W</button>
          <button type="button" class="cl2-mini-btn ${opts.useRegex ? "is-on" : ""}" data-cl2-sopt="useRegex" title="Regex">.*</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <input id="cl2-inc-glob" class="cl2-input" type="text" placeholder="include (.py)" value="${esc(opts.includeGlob || "")}" />
          <input id="cl2-exc-glob" class="cl2-input" type="text" placeholder="exclude (.md)" value="${esc(opts.excludeGlob || "")}" />
        </div>
      </div>
      <div class="cl2-search-hits">
        ${groups.length ? groups.map((g) => `
          <div class="cl2-search-group">
            <div class="mono cl2-sg-title">${esc(g.path)} (${g.hits.length})</div>
            ${g.hits.map((h) => `<button type="button" class="cl2-hit" data-cl2-jump="${esc(g.path)}" data-cl2-line="${h.line}"><span class="mono">:${h.line}</span> ${esc(h.text)}</button>`).join("")}
          </div>
        `).join("") : `<p class="cl2-muted">${st.searchQuery.length >= 2 ? "No matches found." : "Enter 2+ characters to search."}</p>`}
      </div>`;
  }

  function renderGitHtml(st) {
    const g = st.git || {};
    const changed = g.modified_files || [];
    const staged = st.stagedPaths.filter((p) => changed.includes(p));
    const unstaged = changed.filter((p) => !staged.includes(p));
    const badgeOf = (p) => (g.untracked || []).includes(p) ? "U" : (g.deleted || []).includes(p) ? "D" : "M";
    return `
      <div class="cl2-side-head"><span class="mono">SOURCE CONTROL</span><span class="mono cl2-muted">${changed.length} chg</span></div>
      <div class="cl2-git-box">
        <div class="cl2-git-row">
          <input id="cl2-branch-input" class="cl2-input" style="flex:1;" type="text" placeholder="Branch..." value="${esc(g.branch || "main")}" />
          <button type="button" id="cl2-branch-btn" class="cl2-mini-btn">Switch</button>
        </div>
        <textarea id="cl2-commit-msg" class="cl2-textarea" rows="2" placeholder="Commit message (min 3 chars)..."></textarea>
        <button type="button" id="cl2-commit-btn" class="cl2-btn cl2-btn-run" style="width:100%;">
          ${staged.length ? `Commit Staged (${staged.length})` : `Commit All (${changed.length})`}
        </button>

        <div class="cl2-side-head" style="margin-top:4px;">
          <span class="mono">STAGED (${staged.length})</span>
          ${staged.length ? `<button type="button" id="cl2-unstage-all" class="cl2-mini-btn">− All</button>` : ""}
        </div>
        ${staged.map((p) => `
          <div class="cl2-git-file">
            <button type="button" class="cl2-file-open" data-cl2-diff-file="${esc(p)}"><span class="mono cl2-ok-txt">${badgeOf(p)}</span><span class="cl2-fname">${esc(p)}</span></button>
            <button type="button" class="cl2-file-act" data-cl2-unstage="${esc(p)}" title="Unstage">−</button>
          </div>
        `).join("")}

        <div class="cl2-side-head" style="margin-top:4px;">
          <span class="mono">CHANGES (${unstaged.length})</span>
          ${unstaged.length ? `<button type="button" id="cl2-stage-all" class="cl2-mini-btn">+ All</button>` : ""}
        </div>
        ${unstaged.map((p) => `
          <div class="cl2-git-file">
            <button type="button" class="cl2-file-open" data-cl2-diff-file="${esc(p)}"><span class="mono cl2-dot">${badgeOf(p)}</span><span class="cl2-fname">${esc(p)}</span></button>
            <button type="button" class="cl2-file-act" data-cl2-stage="${esc(p)}" title="Stage">+</button>
            <button type="button" class="cl2-file-act" data-cl2-discard="${esc(p)}" title="Discard changes">↺</button>
          </div>
        `).join("")}

        <div class="mono cl2-sublabel">COMMIT HISTORY</div>
        ${(g.commits || []).slice(0, 8).map((c) => `
          <div class="cl2-commit-item">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="mono cl2-ok-txt">${esc(c.commit_sha)}</span>
              <button type="button" class="cl2-mini-btn" data-cl2-revert="${esc(c.commit_sha)}" title="Revert to this commit">Revert</button>
            </div>
            <span>${esc(c.message)}</span>
          </div>
        `).join("")}
      </div>`;
  }

  function renderRunHtml(st, runOptions, resolveCommand) {
    return `
      <div class="cl2-side-head"><span class="mono">RUN &amp; SANDBOX</span></div>
      <div class="cl2-run-sidebar">
        <label class="cl2-label">Runtime
          <select id="cl2-side-runtime" class="cl2-select">
            ${runOptions.map((r) => `<option value="${r}" ${st.runCommand === r ? "selected" : ""}>${r === "auto" ? `Auto (${resolveCommand("auto")})` : r}</option>`).join("")}
          </select>
        </label>
        <label class="cl2-label">Entry File
          <select id="cl2-side-entry" class="cl2-select">
            ${st.files.map((f) => `<option value="${esc(f.path)}" ${(st.runEntry || st.activeFile) === f.path ? "selected" : ""}>${esc(f.path)}</option>`).join("")}
          </select>
        </label>
        <label class="cl2-label">Program Stdin
          <textarea id="cl2-side-stdin" class="cl2-textarea" rows="3" placeholder="Optional stdin lines...">${esc(st.runStdin)}</textarea>
        </label>
        <div style="display:flex;gap:6px;">
          ${st.isRunning
            ? `<button type="button" id="cl2-side-stop-btn" class="cl2-btn cl2-btn-stop" style="flex:1;">⏹ Stop</button>`
            : `<button type="button" id="cl2-side-exec-btn" class="cl2-btn cl2-btn-run" style="flex:1;">▶ Run</button>`}
          <button type="button" id="cl2-side-test-btn" class="cl2-btn cl2-btn-test" ${st.isRunning ? "disabled" : ""}>✓ Tests</button>
        </div>
        <p class="cl2-muted" style="font-size:10.5px;margin:0;">Executes inside an isolated temporary sandbox (10s timeout, secrets stripped). Step-through breakpoints are not enabled in stateless HTTP mode.</p>
        <div class="mono cl2-sublabel">EXECUTION HISTORY (${st.executions.length})</div>
        ${st.executions.length ? st.executions.map((ex, i) => `
          <button type="button" class="cl2-hit ${i === st.selectedExecIdx ? "is-picked" : ""}" data-cl2-pick-exec="${i}">
            <span class="mono ${ex.exit_code === 0 ? "cl2-ok-txt" : "cl2-err-txt"}">${ex.exit_code === 0 ? "✓" : "✖"} ${esc(ex.command)}</span>
            <span class="mono cl2-muted">${ex.duration_ms}ms • exit ${ex.exit_code}</span>
          </button>
        `).join("") : `<p class="cl2-muted">No executions yet.</p>`}
      </div>`;
  }

  function renderExtensionsHtml(st) {
    const caps = st.capabilities || { runtimes: {}, editor_languages: [] };
    const runtimes = Object.entries(caps.runtimes || {});
    return `
      <div class="cl2-side-head"><span class="mono">RUNTIMES &amp; TOOLS</span><button type="button" id="cl2-eval-btn" class="cl2-mini-btn">Evaluate</button></div>
      <div class="cl2-overview">
        <div class="mono cl2-sublabel">SANDBOX RUNTIMES</div>
        ${runtimes.map(([k, v]) => `<div class="cl2-rt-row"><span class="mono">${esc(k)}</span><span class="${v ? "cl2-ok-txt" : "cl2-muted"}">${v ? "● Installed" : "○ Unavailable"}</span></div>`).join("")}
        <div class="mono cl2-sublabel" style="margin-top:6px;">MONACO LANGUAGES (${(caps.editor_languages || []).length || 24})</div>
        <p class="cl2-muted" style="margin:0;">Full IntelliSense for TS/JS/JSON/HTML/CSS; syntax highlighting across Python, C, C++, Java, Go, Rust, Ruby, PHP, SQL, YAML, Dockerfile &amp; Markdown.</p>
        ${st.evaluation ? `<div class="mono cl2-sublabel" style="margin-top:8px;">PROJECT EVALUATION</div>` + st.evaluation.dimensions.map((d) => `<div class="cl2-eval-row"><span>${esc(d.category)}</span><strong>${d.score !== null ? `${d.score}%` : "N/A"}</strong><small>${esc(d.evidence)}</small></div>`).join("") : ""}
      </div>`;
  }

  function renderPaletteHtml(st, commands) {
    if (!st.paletteMode) return "";
    const q = (st.paletteQuery || "").trim().toLowerCase();
    const items = st.paletteMode === "commands"
      ? commands.filter((c) => !q || c.label.toLowerCase().includes(q) || (c.shortcut || "").toLowerCase().includes(q))
      : st.files.filter((f) => !q || f.path.toLowerCase().includes(q)).map((f) => ({ id: `open:${f.path}`, label: f.path, shortcut: f.language }));
    return `
      <div class="cl2-palette-backdrop" id="cl2-palette-bg">
        <div class="cl2-palette" role="dialog" aria-label="Command Palette">
          <input id="cl2-palette-input" class="cl2-input cl2-palette-in" type="text" placeholder="${st.paletteMode === "commands" ? "Type a command (e.g. Save, Theme, Run, Split)..." : "Open file by name..."}" value="${esc(st.paletteQuery)}" autofocus />
          <div class="cl2-palette-list">
            ${items.slice(0, 14).map((it) => `
              <button type="button" class="cl2-palette-item" data-cl2-pal-id="${esc(it.id)}">
                <span>${esc(it.label)}</span>
                ${it.shortcut ? `<span class="mono cl2-muted">${esc(it.shortcut)}</span>` : ""}
              </button>
            `).join("") || `<div class="cl2-muted" style="padding:10px;">No matching items.</div>`}
          </div>
        </div>
      </div>`;
  }

  return {
    renderExplorerHtml,
    renderSearchHtml,
    renderGitHtml,
    renderRunHtml,
    renderExtensionsHtml,
    renderPaletteHtml,
  };
})();
