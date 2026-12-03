// DevSim IDE State & Preferences Manager

window.DevSimIdeState = (function () {
  const LAYOUT_KEY = "devsim_ide_layout_v2";
  const DEFAULT_SETTINGS = {
    font_size: 13,
    tab_size: 2,
    word_wrap: false,
    minimap: false,
    theme: "devsim-dark",
    auto_save: true,
    ai_mode: "learning",
  };

  function loadLayoutPrefs() {
    try {
      const raw = window.localStorage.getItem(LAYOUT_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  }

  function saveLayoutPrefs(st) {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({
        showLeft: st.showLeft,
        showRight: st.showRight,
        showBottom: st.showBottom,
        leftWidth: st.leftWidth,
        rightWidth: st.rightWidth,
        bottomHeight: st.bottomHeight,
        leftPanel: st.leftPanel,
        bottomTab: st.bottomTab,
        recentFiles: st.recentFiles.slice(0, 12),
        diffInline: st.diffInline,
      }));
    } catch { /* ignore */ }
  }

  const savedLayout = loadLayoutPrefs();
  const state = {
    booted: false,
    booting: false,
    bootError: "",
    loadSeq: 0,
    projects: [],
    activeId: null,
    project: null,
    files: [],
    dirtyMap: {},
    openTabs: [],
    closedTabs: [],
    recentFiles: Array.isArray(savedLayout.recentFiles) ? savedLayout.recentFiles : [],
    activeFile: "",
    splitOpen: false,
    splitFile: "",
    viewStates: {},
    leftPanel: savedLayout.leftPanel || "explorer",
    bottomTab: savedLayout.bottomTab || "terminal",
    showLeft: savedLayout.showLeft !== undefined ? savedLayout.showLeft : true,
    showRight: savedLayout.showRight !== undefined ? savedLayout.showRight : true,
    showBottom: savedLayout.showBottom !== undefined ? savedLayout.showBottom : true,
    leftWidth: savedLayout.leftWidth || 255,
    rightWidth: savedLayout.rightWidth || 295,
    bottomHeight: savedLayout.bottomHeight || 200,
    showSettings: false,
    isFullscreen: false,
    showWebPreview: false,
    diffInline: !!savedLayout.diffInline,
    diffTargetFile: "",
    paletteMode: "", // "" | "commands" | "files"
    paletteQuery: "",
    searchQuery: "",
    replaceQuery: "",
    searchOpts: { caseSensitive: false, wholeWord: false, useRegex: false, includeGlob: "", excludeGlob: "" },
    fileFilter: "",
    collapsedDirs: {},
    clipboardFile: null,
    contextMenu: null,
    inlineEdit: null, // { mode: "file" | "folder" | "rename", targetPath?: string, value: string }
    stagedPaths: [],
    runCommand: "auto",
    runEntry: "",
    runStdin: "",
    isRunning: false,
    execAbortCtrl: null,
    selectedExecIdx: 0,
    executions: [],
    terminals: [{ id: "term-1", name: "bash-sandbox", lines: ["DevSim Isolated Execution Terminal — type 'help' or run python/unittest/node."], cmdHistory: [], histIdx: -1 }],
    activeTermId: "term-1",
    cursorPos: { lineNumber: 1, column: 1 },
    git: { branch: "main", branches: ["main"], modified_files: [], modified: [], untracked: [], deleted: [], head_files: {}, diff_patch: "", commits: [] },
    evaluation: null,
    capabilities: null,
    settings: { ...DEFAULT_SETTINGS },
    aiRole: "ai_technical_mentor",
    aiContext: { includeFile: true, includeSelection: true, includeDiagnostics: true, includeExec: true, includeDiff: false },
    aiMessages: [],
    lastPatchUndo: null,
  };

  function pickDefaultEntry(files) {
    const preferred = [
      "main.py", "limiter.py", "cache.py", "parser.py", "webhook.py",
      "src/services/pagination.ts", "index.js", "index.html", "main.cpp",
      "main.c", "Main.java", "main.go", "src/main.rs", "main.rb", "index.php", "schema.sql",
    ];
    for (const p of preferred) {
      if (files.some((f) => f.path === p)) return p;
    }
    const runnable = files.find((f) => !/\.(md|txt|json|yml|yaml|gitignore|gitkeep)$/i.test(f.path));
    return (runnable && runnable.path) || (files[0] && files[0].path) || "";
  }

  function activeFileObj() {
    return state.files.find((f) => f.path === state.activeFile) || null;
  }

  function openFile(path) {
    if (!path || !state.files.some((f) => f.path === path)) return;
    if (!state.openTabs.includes(path)) state.openTabs.push(path);
    state.activeFile = path;
    state.runEntry = path;
    state.recentFiles = [path, ...state.recentFiles.filter((x) => x !== path)].slice(0, 12);
    saveLayoutPrefs(state);
  }

  function closeTab(path) {
    if (state.openTabs.length <= 1) return;
    state.openTabs = state.openTabs.filter((x) => x !== path);
    state.closedTabs = [path, ...state.closedTabs.filter((x) => x !== path)].slice(0, 10);
    if (state.activeFile === path) state.activeFile = state.openTabs[0] || "";
    if (state.splitFile === path) state.splitFile = state.openTabs[1] || state.openTabs[0] || "";
  }

  function reopenClosedTab() {
    const next = state.closedTabs.shift();
    if (next && state.files.some((f) => f.path === next)) openFile(next);
  }

  return {
    state,
    saveLayoutPrefs: () => saveLayoutPrefs(state),
    pickDefaultEntry,
    activeFileObj,
    openFile,
    closeTab,
    reopenClosedTab,
  };
})();
