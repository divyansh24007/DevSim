// DevSim Persistent Monaco Editor, Split Group, Diff Viewer & Diagnostics Manager

window.DevSimIdeEditor = (function () {
  let primaryEd = null;
  let splitEd = null;
  let diffEd = null;
  let themesRegistered = false;
  let primaryHostEl = null;
  let splitHostEl = null;

  function registerThemes(monaco) {
    if (themesRegistered || !monaco || !monaco.editor) return;
    themesRegistered = true;
    monaco.editor.defineTheme("devsim-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [{ token: "comment", foreground: "76948a" }],
      colors: {
        "editor.background": "#111615",
        "editorLineNumber.foreground": "#4d635c",
        "editorLineNumber.activeForeground": "#9cdbc4",
        "editor.lineHighlightBackground": "#182220",
      },
    });
    monaco.editor.defineTheme("devsim-teal", {
      base: "vs-dark",
      inherit: true,
      rules: [{ token: "comment", foreground: "76948a" }],
      colors: {
        "editor.background": "#111615",
        "editorLineNumber.foreground": "#4d635c",
        "editorLineNumber.activeForeground": "#9cdbc4",
      },
    });
    monaco.editor.defineTheme("devsim-light", {
      base: "vs",
      inherit: true,
      rules: [{ token: "comment", foreground: "5f756d" }],
      colors: {
        "editor.background": "#faf7f1",
        "editorLineNumber.foreground": "#8da099",
        "editorLineNumber.activeForeground": "#142522",
      },
    });
  }

  function getOrCreateModel(monaco, projectId, fileObj) {
    const uri = monaco.Uri.parse(`inmemory://devsim/${projectId}/${fileObj.path}`);
    let model = monaco.editor.getModel(uri);
    if (!model) {
      model = monaco.editor.createModel(fileObj.content || "", fileObj.language || "plaintext", uri);
    } else {
      if (model.getLanguageId() !== (fileObj.language || "plaintext")) {
        monaco.editor.setModelLanguage(model, fileObj.language || "plaintext");
      }
      if (model.getValue() !== (fileObj.content || "")) {
        model.setValue(fileObj.content || "");
      }
    }
    return model;
  }

  function disposeProjectModels(monaco, projectId) {
    if (!monaco || !monaco.editor) return;
    const prefix = `inmemory://devsim/${projectId}/`;
    monaco.editor.getModels().forEach((m) => {
      if (m.uri.toString().startsWith(prefix)) m.dispose();
    });
  }

  function applySettingsToEditors(monaco, settings) {
    if (!monaco || !monaco.editor) return;
    registerThemes(monaco);
    const themeName = settings.theme === "devsim-teal" ? "devsim-dark" : (settings.theme || "devsim-dark");
    monaco.editor.setTheme(themeName);
    const opts = {
      fontSize: settings.font_size || 13,
      tabSize: settings.tab_size || 2,
      wordWrap: settings.word_wrap ? "on" : "off",
      minimap: { enabled: !!settings.minimap },
    };
    if (primaryEd) primaryEd.updateOptions(opts);
    if (splitEd) splitEd.updateOptions(opts);
  }

  function collectDiagnostics(monaco, state) {
    const list = [];
    if (monaco && monaco.editor) {
      monaco.editor.getModelMarkers({}).forEach((mk) => {
        const path = mk.resource ? mk.resource.path.replace(/^\/[^/]+\//, "") : state.activeFile;
        list.push({
          source: "compiler",
          severity: mk.severity >= 8 ? "error" : mk.severity >= 4 ? "warning" : "info",
          path,
          line: mk.startLineNumber || 1,
          message: mk.message,
        });
      });
    }
    const issues = (state.project && state.project.analysis && state.project.analysis.issues) || [];
    issues.forEach((msg) => {
      list.push({ source: "analyzer", severity: "warning", path: state.activeFile || "", line: 1, message: msg });
    });
    return list;
  }

  function mountPrimary(hostEl, fbEl, state, fileObj, handlers) {
    const monaco = window.monaco;
    if (!hostEl || !monaco || !monaco.editor || !fileObj) {
      if (fbEl && fileObj) {
        fbEl.style.display = "block";
        fbEl.value = fileObj.content || "";
      }
      return;
    }
    registerThemes(monaco);
    hostEl.style.display = "block";
    if (fbEl) fbEl.style.display = "none";

    const model = getOrCreateModel(monaco, state.activeId, fileObj);
    if (!primaryEd || primaryHostEl !== hostEl) {
      if (primaryEd) primaryEd.dispose();
      primaryHostEl = hostEl;
      primaryEd = monaco.editor.create(hostEl, {
        model,
        theme: state.settings.theme === "devsim-teal" ? "devsim-dark" : (state.settings.theme || "devsim-dark"),
        fontSize: state.settings.font_size || 13,
        tabSize: state.settings.tab_size || 2,
        wordWrap: state.settings.word_wrap ? "on" : "off",
        minimap: { enabled: !!state.settings.minimap },
        automaticLayout: true,
        scrollBeyondLastLine: false,
        folding: true,
        bracketPairColorization: { enabled: true },
        multiCursorModifier: "alt",
      });
      primaryEd.onDidChangeModelContent(() => {
        const curModel = primaryEd.getModel();
        if (!curModel) return;
        const p = curModel.uri.path.replace(/^\/[^/]+\//, "");
        handlers.onEdit(p, curModel.getValue());
      });
      primaryEd.onDidChangeCursorPosition((e) => {
        handlers.onCursor(e.position);
      });
      primaryEd.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, handlers.onSave);
      primaryEd.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP, handlers.onPalette);
      primaryEd.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, handlers.onQuickOpen);
    } else if (primaryEd.getModel() !== model) {
      const prev = primaryEd.getModel();
      if (prev) {
        const prevPath = prev.uri.path.replace(/^\/[^/]+\//, "");
        state.viewStates[prevPath] = primaryEd.saveViewState();
      }
      primaryEd.setModel(model);
      if (state.viewStates[fileObj.path]) {
        primaryEd.restoreViewState(state.viewStates[fileObj.path]);
      }
    }
    applySettingsToEditors(monaco, state.settings);
  }

  function mountSplit(hostEl, state, fileObj, handlers) {
    const monaco = window.monaco;
    if (!hostEl || !monaco || !monaco.editor || !fileObj) return;
    const model = getOrCreateModel(monaco, state.activeId, fileObj);
    if (!splitEd || splitHostEl !== hostEl) {
      if (splitEd) splitEd.dispose();
      splitHostEl = hostEl;
      splitEd = monaco.editor.create(hostEl, {
        model,
        theme: state.settings.theme === "devsim-teal" ? "devsim-dark" : (state.settings.theme || "devsim-dark"),
        fontSize: state.settings.font_size || 13,
        tabSize: state.settings.tab_size || 2,
        wordWrap: state.settings.word_wrap ? "on" : "off",
        minimap: { enabled: false },
        automaticLayout: true,
        scrollBeyondLastLine: false,
      });
      splitEd.onDidChangeModelContent(() => {
        const curModel = splitEd.getModel();
        if (!curModel) return;
        const p = curModel.uri.path.replace(/^\/[^/]+\//, "");
        handlers.onEdit(p, curModel.getValue());
      });
    } else if (splitEd.getModel() !== model) {
      splitEd.setModel(model);
    }
  }

  function mountDiff(hostEl, originalText, modifiedText, language, inline, theme) {
    const monaco = window.monaco;
    if (!hostEl || !monaco || !monaco.editor) return false;
    registerThemes(monaco);
    if (diffEd) { diffEd.dispose(); diffEd = null; }
    diffEd = monaco.editor.createDiffEditor(hostEl, {
      theme: theme === "devsim-teal" ? "devsim-dark" : (theme || "devsim-dark"),
      readOnly: true,
      renderSideBySide: !inline,
      automaticLayout: true,
      scrollBeyondLastLine: false,
    });
    const origModel = monaco.editor.createModel(originalText || "", language || "plaintext");
    const modModel = monaco.editor.createModel(modifiedText || "", language || "plaintext");
    diffEd.setModel({ original: origModel, modified: modModel });
    return true;
  }

  function getSelectionText() {
    if (!primaryEd || !primaryEd.getModel()) return "";
    return primaryEd.getModel().getValueInRange(primaryEd.getSelection());
  }

  function insertOrReplaceSelection(codeText, replaceAll = false) {
    if (!primaryEd || !primaryEd.getModel()) return false;
    const model = primaryEd.getModel();
    if (replaceAll) {
      primaryEd.executeEdits("devsim-ai", [{ range: model.getFullModelRange(), text: codeText }]);
    } else {
      primaryEd.executeEdits("devsim-ai", [{ range: primaryEd.getSelection(), text: codeText }]);
    }
    primaryEd.focus();
    return true;
  }

  function revealLine(lineNo) {
    if (!primaryEd) return;
    primaryEd.revealLineInCenter(lineNo || 1);
    primaryEd.setPosition({ lineNumber: lineNo || 1, column: 1 });
    primaryEd.focus();
  }

  function runAction(actionId) {
    if (primaryEd) {
      const act = primaryEd.getAction(actionId);
      if (act) act.run();
      primaryEd.focus();
    }
  }

  function disposeDiff() {
    if (diffEd) { diffEd.dispose(); diffEd = null; }
  }

  function disposeAll() {
    if (primaryEd) { primaryEd.dispose(); primaryEd = null; primaryHostEl = null; }
    if (splitEd) { splitEd.dispose(); splitEd = null; splitHostEl = null; }
    disposeDiff();
  }

  return {
    mountPrimary,
    mountSplit,
    mountDiff,
    disposeDiff,
    disposeAll,
    disposeProjectModels,
    applySettingsToEditors,
    collectDiagnostics,
    getSelectionText,
    insertOrReplaceSelection,
    revealLine,
    runAction,
  };
})();
