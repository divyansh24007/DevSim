// DevSim Phase 1 Domain Service & Storage Adapter
// Strictly zero eval(), Function(), dynamic learner-code imports, or execution.

const DEVSIM_STORAGE_KEY = "devsim_phase1_workspace";
const DEVSIM_SCHEMA_VERSION = 1;
const CHECKER_VERSION = "static-ast-1.0.0";

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Deterministic demo content hash (FNV-1a; not described as cryptographic)
function computeContentHash(files) {
  const keys = Object.keys(files).sort();
  const payload = keys.map((k) => `${k}:${files[k]}`).join("\n---\n");
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `h-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function stripTsCommentsAndCheckBalance(src) {
  let out = "";
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let braces = 0;
  let parens = 0;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1] || "";

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === "\\" && next) { out += next; i++; }
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === "\\" && next) { out += next; i++; }
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      out += ch;
      if (ch === "\\" && next) { out += next; i++; }
      else if (ch === "`") inTemplate = false;
      continue;
    }

    if (ch === "/" && next === "/") { inLineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i++; continue; }
    if (ch === "'") { inSingle = true; out += ch; continue; }
    if (ch === '"') { inDouble = true; out += ch; continue; }
    if (ch === "`") { inTemplate = true; out += ch; continue; }

    if (ch === "{") braces++;
    else if (ch === "}") braces--;
    else if (ch === "(") parens++;
    else if (ch === ")") parens--;
    if (braces < 0 || parens < 0) return { ok: false, reason: "Unbalanced brackets or parentheses." };
    out += ch;
  }

  if (inSingle || inDouble || inTemplate || inBlockComment || braces !== 0 || parens !== 0) {
    return { ok: false, reason: "Syntax error: unterminated string/comment or mismatched braces." };
  }
  return { ok: true, stripped: out };
}

// Deterministic static structural exercise checker for BUG-101 (never executes code)
function runStaticExerciseChecks(snapshot) {
  const src = snapshot.files["src/services/pagination.ts"] || "";
  const parsed = stripTsCommentsAndCheckBalance(src);
  const fnDeclared =
    /function\s+calculatePaginationOffset\s*\([^)]*\)/.test(parsed.stripped || "") ||
    /(?:const|let)\s+calculatePaginationOffset\s*=/.test(parsed.stripped || "");

  if (!parsed.ok || !fnDeclared) {
    return {
      id: `run-v${snapshot.version}`,
      ticketId: "BUG-101",
      snapshotId: snapshot.id,
      snapshotVersion: snapshot.version,
      snapshotHash: snapshot.contentHash,
      checkerVersion: CHECKER_VERSION,
      simulated: true,
      isDemoData: true,
      source: "scripted",
      status: "error",
      errorMessage: parsed.ok
        ? "Checker error: expected exported function calculatePaginationOffset(page, pageSize)."
        : `Checker error: ${parsed.reason} Source buffer was not executed.`,
      checks: [],
      passedCount: 0,
      failedCount: 0,
    };
  }

  const code = parsed.stripped;
  const hasFloor = /Math\.(?:floor|trunc)\s*\(\s*page\s*\)|parseInt\s*\(\s*String\(\s*page\s*\)/.test(code);
  const hasClamp =
    /Math\.max\s*\(\s*1\s*,/.test(code) ||
    /Math\.max\s*\([^,]+,\s*1\s*\)/.test(code) ||
    /<\s*1\s*\?\s*1\s*:/.test(code) ||
    /<=\s*0\s*\?\s*1\s*:/.test(code) ||
    /if\s*\([^)]*<\s*1\s*\)\s*\{?\s*[a-zA-Z_$][\w$]*\s*=\s*1/.test(code);

  const safeVarMatch = code.match(/(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*[^;\n]*(?:Math\.max|<\s*1|<=\s*0)/);
  const safeVar = safeVarMatch ? safeVarMatch[1] : "safePage";
  const offsetUsesMinusOne =
    new RegExp(`\\(\\s*${safeVar}\\s*-\\s*1\\s*\\)\\s*\\*\\s*pageSize`).test(code) ||
    new RegExp(`pageSize\\s*\\*\\s*\\(\\s*${safeVar}\\s*-\\s*1\\s*\\)`).test(code) ||
    new RegExp(`${safeVar}\\s*\\*\\s*pageSize\\s*-\\s*pageSize`).test(code) ||
    /\(\s*page\s*-\s*1\s*\)\s*\*\s*pageSize/.test(code);
  const returnsNormalizedPage = new RegExp(`safePage\\s*:\\s*${safeVar}\\b`).test(code) || hasClamp;
  const unrelatedIntact =
    snapshot.files["src/services/pagination.test.ts"] === DEVSIM_SEED_FILES["src/services/pagination.test.ts"] &&
    snapshot.files["README.md"] === DEVSIM_SEED_FILES["README.md"];

  const checks = [
    {
      id: "normalizes_page_to_integer",
      name: "normalizes_page_to_integer",
      status: hasFloor ? "passed" : "failed",
      explanation: hasFloor
        ? "Static rule matched integer normalization (Math.floor / Math.trunc on page)."
        : "Expected fractional page inputs to be floored before lower-bound clamping.",
    },
    {
      id: "clamps_page_to_minimum_one",
      name: "clamps_page_to_minimum_one",
      status: hasClamp && returnsNormalizedPage ? "passed" : "failed",
      explanation:
        hasClamp && returnsNormalizedPage
          ? "Static rule matched lower-bound clamp ensuring safePage >= 1."
          : "Expected page values < 1 to clamp to 1 before offset calculation.",
    },
    {
      id: "uses_one_based_page_offset",
      name: "uses_one_based_page_offset",
      status: offsetUsesMinusOne ? "passed" : "failed",
      explanation: offsetUsesMinusOne
        ? "Static rule matched (safePage - 1) * pageSize offset expression."
        : "Expected 1-based offset expression (safePage - 1) * pageSize.",
    },
    {
      id: "handles_page_one_as_zero_offset",
      name: "handles_page_one_as_zero_offset",
      status: offsetUsesMinusOne && hasClamp ? "passed" : "failed",
      explanation:
        offsetUsesMinusOne && hasClamp
          ? "Normalized page 1 maps to offset 0 structurally."
          : "Starter offset multiplies page directly without -1 shift and clamp.",
    },
    {
      id: "advances_page_two_by_page_size",
      name: "advances_page_two_by_page_size",
      status: offsetUsesMinusOne && hasFloor ? "passed" : "failed",
      explanation:
        offsetUsesMinusOne && hasFloor
          ? "Normalized page 2 advances offset by exactly pageSize."
          : "Requires floored integer page and (safePage - 1) * pageSize.",
    },
    {
      id: "does_not_modify_unrelated_files",
      name: "does_not_modify_unrelated_files",
      status: unrelatedIntact ? "passed" : "failed",
      explanation: unrelatedIntact
        ? "Read-only test spec and README remain untouched."
        : "Unexpected mutation detected in read-only files.",
    },
  ];

  const passedCount = checks.filter((c) => c.status === "passed").length;
  const failedCount = checks.length - passedCount;
  return {
    id: `run-v${snapshot.version}`,
    ticketId: "BUG-101",
    snapshotId: snapshot.id,
    snapshotVersion: snapshot.version,
    snapshotHash: snapshot.contentHash,
    checkerVersion: CHECKER_VERSION,
    simulated: true,
    isDemoData: true,
    source: "scripted",
    status: failedCount === 0 ? "passed" : "failed",
    errorMessage: "",
    checks,
    passedCount,
    failedCount,
  };
}

function simulatePaginationProbe(src, rawPage, rawSize) {
  const page = Number(rawPage);
  const pageSize = Number.isFinite(Number(rawSize)) && Number(rawSize) > 0 ? Math.round(Number(rawSize)) : 10;
  if (!Number.isFinite(page)) return { ok: false, reason: "Enter a finite numeric page (e.g. 2.9, 0, -3)." };
  const parsed = stripTsCommentsAndCheckBalance(src || "");
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const code = parsed.stripped;
  const hasFloor = /Math\.(?:floor|trunc)\s*\(\s*page\s*\)|parseInt\s*\(\s*String\(\s*page\s*\)/.test(code);
  const hasClamp =
    /Math\.max\s*\(\s*1\s*,/.test(code) ||
    /Math\.max\s*\([^,]+,\s*1\s*\)/.test(code) ||
    /<\s*1\s*\?\s*1\s*:/.test(code) ||
    /<=\s*0\s*\?\s*1\s*:/.test(code) ||
    /if\s*\([^)]*<\s*1\s*\)\s*\{?\s*[a-zA-Z_$][\w$]*\s*=\s*1/.test(code);
  const safeVarMatch = code.match(/(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*[^;\n]*(?:Math\.max|<\s*1|<=\s*0)/);
  const safeVar = safeVarMatch ? safeVarMatch[1] : "safePage";
  const offsetUsesMinusOne =
    new RegExp(`\\(\\s*${safeVar}\\s*-\\s*1\\s*\\)\\s*\\*\\s*pageSize`).test(code) ||
    new RegExp(`pageSize\\s*\\*\\s*\\(\\s*${safeVar}\\s*-\\s*1\\s*\\)`).test(code) ||
    new RegExp(`${safeVar}\\s*\\*\\s*pageSize\\s*-\\s*pageSize`).test(code) ||
    /\(\s*page\s*-\s*1\s*\)\s*\*\s*pageSize/.test(code);

  const expSafe = Math.max(1, Math.floor(page));
  const expOffset = (expSafe - 1) * pageSize;
  let actSafe = hasFloor ? Math.floor(page) : page;
  if (hasClamp) actSafe = Math.max(1, actSafe);
  const actOffset = offsetUsesMinusOne ? (actSafe - 1) * pageSize : actSafe * pageSize;
  return {
    ok: true,
    page,
    pageSize,
    expected: { safePage: expSafe, offset: expOffset, limit: pageSize },
    actual: { safePage: actSafe, offset: actOffset, limit: pageSize },
    match: actSafe === expSafe && actOffset === expOffset,
    notes: [
      hasFloor ? "Flooring active" : "Missing Math.floor(page)",
      hasClamp ? "Clamp >= 1 active" : "Missing Math.max(1, ...)",
      offsetUsesMinusOne ? "1-based (safePage - 1) offset" : "Buggy 0-based page * pageSize offset",
    ],
  };
}

function computeLineDiff(beforeText, afterText) {
  const a = beforeText.split("\n");
  const b = afterText.split("\n");
  const lines = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      if (a[i] !== undefined) lines.push({ kind: "ctx", text: `  ${a[i]}` });
    } else {
      if (a[i] !== undefined) lines.push({ kind: "del", text: `- ${a[i]}` });
      if (b[i] !== undefined) lines.push({ kind: "add", text: `+ ${b[i]}` });
    }
  }
  return lines;
}

function createCleanSeedState(generation = 1) {
  const files = { ...DEVSIM_SEED_FILES };
  const hash = computeContentHash(files);
  const seedSnapshot = {
    id: `snap-${generation}-1`,
    ticketId: "BUG-101",
    version: 1,
    files,
    contentHash: hash,
    createdAt: "Demo seed baseline",
    isDemoData: true,
    source: "seed",
  };
  const seedRun = runStaticExerciseChecks(seedSnapshot);
  return {
    schemaVersion: DEVSIM_SCHEMA_VERSION,
    workspaceId: `ws-demo-${generation}`,
    submissionGeneration: generation,
    activeTab: "lab",
    activeFile: "src/services/pagination.ts",
    tickets: DEVSIM_TICKETS.map((t) => ({ ...t })),
    snapshots: [seedSnapshot],
    currentBuffer: files["src/services/pagination.ts"],
    runs: [seedRun],
    submittedPr: null,
    revealedHints: 0,
    labOutputTab: "checks",
    probePage: 2.9,
    probeSize: 10,
    demoBookings: [],
    demoPosts: DEVSIM_P1_DATA.community.map((c) => ({ ...c })),
    communityTrack: "All",
    mentorFilter: "All",
  };
}

function createStorageAdapter() {
  function load() {
    try {
      const raw = window.localStorage.getItem(DEVSIM_STORAGE_KEY);
      if (!raw) return { ok: true, kind: "empty", data: createCleanSeedState(1) };
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.schemaVersion !== DEVSIM_SCHEMA_VERSION || !Array.isArray(parsed.snapshots)) {
        const recovered = createCleanSeedState(1);
        save(recovered);
        return { ok: false, kind: "corrupt", notice: "Incompatible demo storage was recovered to the clean seed.", data: recovered };
      }
      return { ok: true, kind: "data", data: parsed };
    } catch {
      return {
        ok: false,
        kind: "unavailable",
        notice: "Session-only demo — changes may be lost on refresh.",
        data: createCleanSeedState(1),
      };
    }
  }

  function save(state) {
    try {
      window.localStorage.setItem(DEVSIM_STORAGE_KEY, JSON.stringify(state));
      return { ok: true, kind: "saved" };
    } catch {
      return { ok: false, kind: "unavailable", notice: "Session-only demo — changes may be lost on refresh." };
    }
  }

  function clear() {
    try {
      window.localStorage.removeItem(DEVSIM_STORAGE_KEY);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  return { load, save, clear };
}

function mapRunOut(r) {
  return {
    id: r.id,
    ticketId: r.ticket_code || "BUG-101",
    snapshotId: r.snapshot_id,
    snapshotHash: r.snapshot_hash,
    checkerVersion: r.checker_version,
    status: r.status,
    errorMessage: r.error_message || "",
    checks: r.checks || [],
    passedCount: r.passed_count,
    failedCount: r.failed_count,
    durationMs: r.duration_ms,
  };
}

function mapSprintTickets(tickets) {
  return (tickets || []).map((t) => ({
    id: t.code,
    title: t.title,
    description: t.description,
    service: t.service_name,
    priority: t.priority,
    storyPoints: t.story_points,
    status: t.status,
    supported: t.supported,
    acceptanceCriteria: t.acceptance_criteria || [],
  }));
}
