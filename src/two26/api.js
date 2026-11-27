// DevSim Backend API Client with Persona JWT Cache & Graceful Offline Fallback

window.DevSimApi = (function () {
  const SESSION_KEY = "devsim_api_persona_v1";
  let activeBaseUrl = "";
  let online = false;
  const tokensByRole = {};
  const loginPromises = {};

  function candidateBases() {
    const loc = window.location;
    const list = [];
    const isLocalHost = loc && (loc.hostname === "localhost" || loc.hostname === "127.0.0.1");
    const isSplitDevPort = loc && ["4173", "3000", "5173"].includes(loc.port);
    if (loc && loc.protocol.startsWith("http")) {
      if (isLocalHost && isSplitDevPort) {
        const host8000 = `http://${loc.hostname}:8000`;
        [host8000, "http://127.0.0.1:8000", "http://localhost:8000", loc.origin].forEach((u) => {
          if (u && !list.includes(u)) list.push(u);
        });
        return list;
      }
      list.push(loc.origin);
      if (isLocalHost) {
        ["http://127.0.0.1:8000", "http://localhost:8000"].forEach((u) => {
          if (!list.includes(u)) list.push(u);
        });
      }
      return list;
    }
    return ["http://127.0.0.1:8000", "http://localhost:8000"];
  }

  async function detectBackend() {
    for (const base of candidateBases()) {
      for (const probePath of ["/api/v1/healthz", "/healthz"]) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 6500);
          const res = await fetch(`${base}${probePath}`, { signal: ctrl.signal });
          clearTimeout(timer);
          if (res.ok) {
            const data = await res.json();
            if (data && data.service === "devsim-api") {
              activeBaseUrl = `${base}/api/v1`;
              online = true;
              return true;
            }
          }
        } catch {
          // Try next candidate path/origin cleanly
        }
      }
    }
    online = false;
    activeBaseUrl = "";
    return false;
  }

  async function request(path, opts = {}) {
    if (!online || !activeBaseUrl) throw new Error("Backend offline");
    const role = opts.role || "student";
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (!opts.skipAuth) {
      if (!tokensByRole[role]) {
        await demoLogin(role, opts.track || "Backend");
      }
      if (tokensByRole[role]) {
        headers.Authorization = `Bearer ${tokensByRole[role]}`;
      }
    }
    const res = await fetch(`${activeBaseUrl}${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401 && !opts.skipAuth && !opts._retried) {
      await demoLogin(role, opts.track || "Backend");
      return request(path, { ...opts, _retried: true });
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const err = await res.json();
        if (err && err.detail) detail = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
      } catch {
        // Keep status message
      }
      const error = new Error(detail);
      error.status = res.status;
      throw error;
    }
    if (opts.rawText) return res.text();
    return res.json();
  }

  async function demoLogin(role = "student", track = "Backend") {
    if (loginPromises[role]) return loginPromises[role];
    loginPromises[role] = (async () => {
      const res = await fetch(`${activeBaseUrl}/auth/demo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, selected_track: track }),
      });
      if (!res.ok) throw new Error(`Demo auth failed (${res.status})`);
      const data = await res.json();
      tokensByRole[role] = data.access_token;
      return data;
    })();
    try {
      return await loginPromises[role];
    } finally {
      delete loginPromises[role];
    }
  }

  function loadPersonaPrefs() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return { role: "student", track: "Backend" };
      const parsed = JSON.parse(raw);
      return { role: parsed.role || "student", track: parsed.track || "Backend" };
    } catch {
      return { role: "student", track: "Backend" };
    }
  }

  function savePersonaPrefs(role, track) {
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify({ role, track }));
    } catch {
      // Ignore storage quota issues
    }
  }

  async function initSession(role = "student", track = "Backend") {
    const reachable = await detectBackend();
    if (!reachable) return { ok: false, online: false };
    const auth = await demoLogin(role, track);
    const sprint = await request("/sprints/current", { role, track });
    return { ok: true, online: true, baseUrl: activeBaseUrl, user: auth.user, sprint };
  }

  return {
    isOnline: () => online,
    getBaseUrl: () => activeBaseUrl,
    loadPersonaPrefs,
    savePersonaPrefs,
    initSession,
    switchPersona: (role, track) => demoLogin(role, track),
    updateTrack: (role, selected_track) => request("/onboarding/track", { method: "POST", role, body: { selected_track } }),
    getSprint: (role) => request("/sprints/current", { role }),
    startTicket: (role, code) => request(`/tickets/${code}/start`, { method: "POST", role }),
    saveSnapshot: (role, code, files) => request(`/tickets/${code}/snapshots`, { method: "POST", role, body: { files } }),
    runChecks: (role, snapshotId) => request(`/snapshots/${snapshotId}/runs`, { method: "POST", role }),
    streamRun: (role, runId) => request(`/runs/${runId}/stream`, { role, rawText: true }),
    resetTicket: (role, code) => request(`/tickets/${code}/reset`, { method: "POST", role }),
    submitPr: (role, code, payload, idemKey) =>
      request(`/tickets/${code}/prs`, { method: "POST", role, headers: { "Idempotency-Key": idemKey }, body: payload }),
    resolveReview: (role, prCode, reviewId) =>
      request(`/prs/${prCode}/reviews/${reviewId}/resolve`, { method: "POST", role }),
    submitViva: (role, prCode, responses) =>
      request(`/prs/${prCode}/viva/submit`, { method: "POST", role, body: { responses } }),
    consultAgent: (role, code, agentRole, payload) =>
      request(`/tickets/${code}/agents/${agentRole}`, { method: "POST", role, body: payload }),
    getPortfolio: (role) => request("/portfolio/me", { role }),
    updatePortfolio: (role, body) => request("/portfolio/me", { method: "PATCH", role, body }),
    getPublicPortfolio: (slug) => request(`/portfolio/${encodeURIComponent(slug)}`, { skipAuth: true }),
    getCommunityPosts: (track) => request(`/community/posts${track && track !== "All" ? `?track=${encodeURIComponent(track)}` : ""}`, { skipAuth: true }),
    createCommunityPost: (role, body) => request("/community/posts", { method: "POST", role, body }),
    getMentors: () => request("/mentors", { skipAuth: true }),
    getBookings: (role) => request("/mentors/bookings", { role }),
    bookMentor: (role, body) => request("/mentors/bookings", { method: "POST", role, body }),
    getFacultyCohorts: (role) => request("/faculty/cohorts", { role }),
    createEmployerChallenge: (role, body) => request("/employer/challenges", { method: "POST", role, body }),
    getRuntimeCapabilities: () => request("/runtime/capabilities", { skipAuth: true }),
    getWorkspaceSettings: (role) => request("/workspace/settings", { role }),
    updateWorkspaceSettings: (role, body) => request("/workspace/settings", { method: "PATCH", role, body }),
    listProjects: (role) => request("/projects", { role }),
    createProject: (role, body) => request("/projects", { method: "POST", role, body }),
    importZipProject: (role, body) => request("/projects/import/zip", { method: "POST", role, body }),
    importGithubProject: (role, body) => request("/projects/import/github", { method: "POST", role, body }),
    getProjectDetail: (role, id) => request(`/projects/${id}`, { role }),
    deleteProject: (role, id) => request(`/projects/${id}`, { method: "DELETE", role }),
    upsertProjectFile: (role, id, path, content) => request(`/projects/${id}/files`, { method: "POST", role, body: { path, content } }),
    renameProjectFile: (role, id, old_path, new_path) => request(`/projects/${id}/files/rename`, { method: "PATCH", role, body: { old_path, new_path } }),
    deleteProjectFile: (role, id, path) => request(`/projects/${id}/files?path=${encodeURIComponent(path)}`, { method: "DELETE", role }),
    executeProject: (role, id, body) => request(`/projects/${id}/execute`, { method: "POST", role, body }),
    getProjectGit: (role, id) => request(`/projects/${id}/git`, { role }),
    commitProjectGit: (role, id, message) => request(`/projects/${id}/git/commit`, { method: "POST", role, body: { message } }),
    switchProjectBranch: (role, id, branch) => request(`/projects/${id}/git/branch`, { method: "POST", role, body: { branch } }),
    analyzeProject: (role, id) => request(`/projects/${id}/analyze`, { method: "POST", role }),
    evaluateProject: (role, id) => request(`/projects/${id}/evaluate`, { method: "POST", role }),
    assistProjectAi: (role, id, body) => request(`/projects/${id}/ai/assist`, { method: "POST", role, body }),
  };
})();
