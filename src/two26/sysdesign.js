// System Design Studio: Core Concepts, NovaCart Topology, Capacity Estimator & Trade-off Evaluator

window.DevSimSysDesign = (function () {
  const CONCEPTS = [
    { id: "latency", title: "Latency vs Throughput", tag: "SLO & p99", summary: "Optimize tail latency (p95/p99) separately from raw RPS. One blocked slow query or unindexed scan can spike tail latency across the entire thread pool.", novacart: "BUG-101 deep pages + BUG-103 N+1 query loops blow up p99 checkout latency under peak traffic." },
    { id: "lb", title: "Load Balancing & Consistent Hashing", tag: "Availability", summary: "Distribute stateless API traffic across instances with health checks; use consistent hashing when routing stateful caches or shards to minimize key reshuffling on node changes.", novacart: "Routes checkout & order requests cleanly across horizontally scaled Node/FastAPI pods." },
    { id: "cache", title: "Caching, Eviction & Stampede Control", tag: "Redis · LRU", summary: "Cache-Aside reduces origin DB load dramatically for read-heavy catalogs. Add random TTL jitter and request coalescing (singleflight) so hot-key expiration never triggers a DB stampede.", novacart: "Caches hot order summaries & product catalog lookups at 85%+ hit rate." },
    { id: "db", title: "Indexing, N+1 Elimination & Sharding", tag: "PostgreSQL", summary: "Replace per-item sequential queries (N+1) with batched joins/WHERE IN clauses backed by composite B-tree indexes. Partition or shard by customer_id once single-node write IOPS saturate.", novacart: "Resolves BUG-103 in orders-api/src/queries/history.ts." },
    { id: "pagination", title: "Offset vs Keyset (Cursor) Pagination", tag: "API Design", summary: "1-indexed offset=(safePage-1)*limit is intuitive for small sets, while keyset pagination (WHERE (ts, id) < cursor) stays O(log N) on million-row order histories without duplicate skips.", novacart: "Connects BUG-101 bounds clamping directly to scalable API contracts." },
    { id: "cap", title: "CAP Theorem & Read Replicas", tag: "Replication", summary: "Under network partitions, pick Consistency (CP for payments/ledgers) or Availability (AP for feeds/catalog). Offload heavy analytics & history reads to async Read Replicas.", novacart: "Orders checkout uses strict ACID consistency; order history tolerates slight replica lag." },
    { id: "ratelimit", title: "Rate Limiting & Backpressure", tag: "Token Bucket", summary: "Token bucket / sliding window counters at the API Gateway protect downstream services from abusive bursts, scraper bots, and runaway retry storms.", novacart: "Protects /runs, /agents/*, and checkout endpoints with HTTP 429 Retry-After guards." },
    { id: "queues", title: "Idempotency, Outbox & Dead-Letter Queues", tag: "BUG-102 Reliability", summary: "Pair deterministic Idempotency-Key deduplication with transactional outbox events and exponential-backoff Dead-Letter Queues (DLQ) so retries never double-charge customers.", novacart: "Prevents duplicate side effects on checkout webhook failures (BUG-102) and PR submissions." },
  ];

  const TOPOLOGY = [
    { id: "edge", label: "Edge CDN + L7 LB", role: "TLS, Caching, Health Checks", defect: "Single-region bottleneck or health-check flap", fix: "Multi-AZ health probes, HTTP cache headers, gzip/brotli." },
    { id: "gateway", label: "API Gateway", role: "JWT Auth & Token Bucket Rate Limit", defect: "Burst floods exhaust downstream pools", fix: "Redis sliding-window rate limiter + correlation IDs." },
    { id: "services", label: "orders-api & checkout", role: "Pagination, Joins & Webhooks", defect: "BUG-101 offset bounds, BUG-102 unhandled rejections", fix: "Floor+clamp guard, correlated structured 502s, idempotency." },
    { id: "cache", label: "Redis Cache", role: "Hot Reads + Singleflight Lock", defect: "Thundering herd when popular key expires", fix: "Cache-aside + 15% TTL jitter + request coalescing." },
    { id: "db", label: "Postgres Primary + Replica", role: "ACID Checkout Writes + Order Reads", defect: "BUG-103 N+1 query storms degrade Primary", fix: "Batched indexed join routed to Read Replica." },
    { id: "queue", label: "Outbox Queue + DLQ", role: "Async Emails & Webhook Retries", defect: "Dropped webhooks or duplicate payment events", fix: "Transactional outbox + backoff + dead-letter replay." },
  ];

  const CHALLENGES = [
    {
      id: "pagination_scale",
      title: "1. Pagination at 10M+ Orders (BUG-101 Extension)",
      prompt: "Orders history grows past 10M rows and users jump to deep pages. Beyond clamping offset=(safePage-1)*limit, which architecture keeps latency flat?",
      options: [
        { id: "offset_only", label: "Keep SELECT ... OFFSET 500000 with larger DB RAM" },
        { id: "keyset_indexed", label: "Keyset (cursor) pagination over indexed (created_at, id)" },
        { id: "client_slice", label: "Fetch all rows into browser memory and Array.slice()" },
      ],
    },
    {
      id: "n_plus_one",
      title: "2. Order History Latency Spike (BUG-103)",
      prompt: "Fetching 20 orders fires 1 query for orders plus 20 separate queries for items under checkout peak load. Best architectural fix?",
      options: [
        { id: "eager_join_replica", label: "Single indexed JOIN / WHERE order_id IN (...) routed to Read Replica" },
        { id: "sleep_loop", label: "Add 5ms delay between per-order SQL queries" },
        { id: "disable_fk", label: "Drop foreign-key constraints and merge JSON strings blindly" },
      ],
    },
    {
      id: "webhook_reliability",
      title: "3. Payment Webhook Retries & Crashes (BUG-102)",
      prompt: "Payment provider retries a timed-out webhook 3 times after partial DB write. How do you ensure zero double-charges and safe failure handling?",
      options: [
        { id: "ignore_err", label: "Wrap in empty catch{} and return HTTP 200 immediately" },
        { id: "fire_forget", label: "Spawn unawaited background promises without persistence" },
        { id: "idempotent_outbox_dlq", label: "Deduplicate via Idempotency-Key + transactional outbox & backoff DLQ" },
      ],
    },
    {
      id: "cache_stampede",
      title: "4. Flash-Sale Cache Stampede Protection",
      prompt: "At flash-sale start, a hot product cache key expires and 8,000 requests hit PostgreSQL simultaneously. Best safeguard?",
      options: [
        { id: "no_cache", label: "Disable caching completely so traffic hits Primary evenly" },
        { id: "cache_aside_singleflight", label: "Cache-aside + TTL jitter + singleflight request coalescing lock" },
        { id: "infinite_ttl", label: "Never expire any cache key cleanly without invalidation" },
      ],
    },
  ];

  const LOCAL_EXPECTED = {
    pagination_scale: { expected: "keyset_indexed", explanation: "Keyset (cursor) pagination over indexed (created_at, id) stays O(log N) regardless of depth." },
    n_plus_one: { expected: "eager_join_replica", explanation: "Single batched indexed JOIN/IN query + Read Replica eliminates N+1 round trips." },
    webhook_reliability: { expected: "idempotent_outbox_dlq", explanation: "Idempotency-Key + Outbox + DLQ ensures exactly-once side effects on retries." },
    cache_stampede: { expected: "cache_aside_singleflight", explanation: "TTL jitter + singleflight coalesces concurrent misses before hitting Postgres." },
  };

  function computeCapacityMetrics(cap) {
    const dau = Math.max(1000, Number(cap.dau) || 250000);
    const rpd = Math.max(1, Number(cap.rpd) || 20);
    const kb = Math.max(1, Number(cap.kb) || 4);
    const cachePct = Math.min(99, Math.max(0, Number(cap.cachePct) ?? 85));
    const totalReq = dau * rpd;
    const avgQps = totalReq / 86400;
    const peakQps = avgQps * 2.5;
    const originQps = peakQps * (1 - cachePct / 100);
    const bwMbps = (peakQps * kb * 8) / 1000;
    const storageTbYr = (totalReq * 0.15 * kb * 365) / (1024 * 1024 * 1024);
    const advice =
      originQps > 1200
        ? "Origin DB load exceeds 1.2k QPS — raise cache hit % above 85% or partition tables & add Read Replicas."
        : cachePct < 60
        ? "Low cache hit ratio (<60%) risks DB CPU spikes under burst — apply Cache-Aside + jittered TTLs."
        : "Balanced topology: Redis absorbs read spikes while Primary handles transactional checkout writes cleanly.";
    return { avgQps, peakQps, originQps, bwMbps, storageTbYr, advice };
  }

  function renderHtml(ws) {
    const sd = ws.sysDesign || {};
    const cId = sd.conceptId || "latency";
    const nId = sd.nodeId || "services";
    const cap = sd.cap || { dau: 250000, rpd: 20, kb: 4, cachePct: 85 };
    const m = computeCapacityMetrics(cap);
    const concept = CONCEPTS.find((c) => c.id === cId) || CONCEPTS[0];
    const node = TOPOLOGY.find((n) => n.id === nId) || TOPOLOGY[2];
    const choices = sd.choices || {};
    const evalRes = sd.evalResult || null;

    return `
      <div class="ws-tab-panel sd-wrap">
        <div class="sd-section-card">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center;margin-bottom:10px;">
            <span class="ws-badge badge-orange">Core System Design Concepts (8 Pillars)</span>
            <span class="mono" style="font-size:11px;color:#4f635d;">Click any concept to connect theory → NovaCart engineering</span>
          </div>
          <div class="sd-pill-row">
            ${CONCEPTS.map((c) => `<button type="button" class="ws-btn ${c.id === concept.id ? "ws-btn-primary" : ""}" data-sd-concept="${c.id}" style="padding:6px 12px;font-size:11.5px;">${escHtml(c.title)}</button>`).join("")}
          </div>
          <div class="sd-detail-box">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:4px;">
              <strong style="font-size:14.5px;color:#10201d;">${escHtml(concept.title)}</strong>
              <span class="ws-badge badge-muted">${escHtml(concept.tag)}</span>
            </div>
            <p style="margin:0 0 6px;font-size:12.5px;line-height:1.5;color:#2c3d38;">${escHtml(concept.summary)}</p>
            <div class="mono" style="font-size:11px;color:#18795b;">NovaCart Application: ${escHtml(concept.novacart)}</div>
          </div>
        </div>

        <div class="sd-two-col">
          <div class="sd-section-card">
            <span class="ws-badge badge-orange" style="margin-bottom:10px;">Interactive NovaCart Topology</span>
            <div class="sd-diagram">
              ${TOPOLOGY.map((n, i) => `${i > 0 ? `<span class="sd-arrow" aria-hidden="true">→</span>` : ""}<button type="button" class="sd-node ${n.id === node.id ? "is-active" : ""}" data-sd-node="${n.id}"><strong>${escHtml(n.label)}</strong><span>${escHtml(n.role)}</span></button>`).join("")}
            </div>
            <div class="sd-detail-box" style="margin-top:10px;">
              <strong style="font-size:13px;color:#10201d;">${escHtml(node.label)}</strong>
              <div style="font-size:12px;color:#a32020;margin-top:4px;"><strong>Failure Mode:</strong> ${escHtml(node.defect)}</div>
              <div style="font-size:12px;color:#0f6239;margin-top:3px;"><strong>Production Pattern:</strong> ${escHtml(node.fix)}</div>
            </div>
          </div>

          <div class="sd-section-card">
            <span class="ws-badge badge-orange" style="margin-bottom:10px;">Back-of-the-Envelope Scale Estimator</span>
            <div class="sd-est-inputs">
              <label class="mono">DAU<input id="sd-dau" class="ws-input" type="number" min="1000" step="10000" value="${cap.dau}" /></label>
              <label class="mono">Req/User/Day<input id="sd-rpd" class="ws-input" type="number" min="1" step="1" value="${cap.rpd}" /></label>
              <label class="mono">Payload (KB)<input id="sd-kb" class="ws-input" type="number" min="1" step="1" value="${cap.kb}" /></label>
              <label class="mono">Cache Hit %<input id="sd-cache" class="ws-input" type="number" min="0" max="99" step="1" value="${cap.cachePct}" /></label>
            </div>
            <div id="sd-est-metrics" class="sd-metrics-grid">
              <div class="sd-metric"><span class="mono">Avg QPS</span><strong>${m.avgQps.toFixed(1)}</strong></div>
              <div class="sd-metric"><span class="mono">Peak QPS (2.5x)</span><strong>${m.peakQps.toFixed(1)}</strong></div>
              <div class="sd-metric"><span class="mono">Origin DB QPS</span><strong>${m.originQps.toFixed(1)}</strong></div>
              <div class="sd-metric"><span class="mono">Bandwidth / Storage</span><strong>${m.bwMbps.toFixed(1)} Mbps · ${m.storageTbYr.toFixed(2)} TB/yr</strong></div>
            </div>
            <p id="sd-est-advice" style="margin:8px 0 0;font-size:11.5px;color:#18795b;font-weight:600;">${escHtml(m.advice)}</p>
          </div>
        </div>

        <div class="sd-section-card">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px;">
            <div>
              <span class="ws-badge badge-orange">Architecture Trade-Off Lab · Unlocks System Design (10%)</span>
              <p style="margin:5px 0 0;font-size:12px;color:#4f635d;">Select the strongest architecture choice for each scenario and validate against the readiness rubric.</p>
            </div>
            <button type="button" id="sd-evaluate-btn" class="ws-btn ws-btn-primary">Validate &amp; Record System Design (10%)</button>
          </div>
          <div class="sd-challenges-grid">
            ${CHALLENGES.map((ch) => {
              const resItem = evalRes && evalRes.results ? evalRes.results.find((r) => r.challenge_id === ch.id) : null;
              return `
                <div class="sd-challenge-card">
                  <div style="font-size:13px;font-weight:700;color:#10201d;margin-bottom:4px;">${escHtml(ch.title)}</div>
                  <p style="margin:0 0 8px;font-size:12px;color:#4f4640;line-height:1.45;">${escHtml(ch.prompt)}</p>
                  <div style="display:grid;gap:6px;">
                    ${ch.options.map((o) => `<button type="button" class="sd-choice-btn ${choices[ch.id] === o.id ? "is-picked" : ""}" data-sd-choice="${ch.id}:${o.id}">${choices[ch.id] === o.id ? "● " : "○ "}${escHtml(o.label)}</button>`).join("")}
                  </div>
                  ${resItem ? `<div class="sd-eval-note ${resItem.correct ? "is-ok" : "is-bad"}">${resItem.correct ? "✓ Correct:" : "✖ Trade-off check:"} ${escHtml(resItem.explanation)}</div>` : ""}
                </div>`;
            }).join("")}
          </div>
          ${evalRes ? `<div class="ws-toast" style="margin-top:12px;margin-bottom:0;">System Design Evidence Recorded: <strong>${evalRes.score_pct}% (${evalRes.correct_count}/${evalRes.total_challenges})</strong> — Readiness &amp; Portfolio dimension unlocked!</div>` : ""}
        </div>
      </div>`;
  }

  function evaluateOffline(choices) {
    let correct = 0;
    const results = CHALLENGES.map((ch) => {
      const rule = LOCAL_EXPECTED[ch.id];
      const ok = choices[ch.id] === rule.expected;
      if (ok) correct++;
      return { challenge_id: ch.id, title: ch.title, selected: choices[ch.id] || "", correct: ok, expected: rule.expected, explanation: rule.explanation };
    });
    return { score_pct: Number(((correct / CHALLENGES.length) * 100).toFixed(1)), correct_count: correct, total_challenges: CHALLENGES.length, results };
  }

  function bindEvents(root, ws, hooks) {
    const ensureSd = () => {
      ws.sysDesign = ws.sysDesign || { conceptId: "latency", nodeId: "services", cap: { dau: 250000, rpd: 20, kb: 4, cachePct: 85 }, choices: {}, evalResult: null };
      return ws.sysDesign;
    };
    root.querySelectorAll("[data-sd-concept]").forEach((b) => b.addEventListener("click", () => {
      ensureSd().conceptId = b.dataset.sdConcept; hooks.persistState(); hooks.renderWorkspace();
    }));
    root.querySelectorAll("[data-sd-node]").forEach((b) => b.addEventListener("click", () => {
      ensureSd().nodeId = b.dataset.sdNode; hooks.persistState(); hooks.renderWorkspace();
    }));
    const refreshEstimator = () => {
      const sd = ensureSd();
      const g = (id) => document.getElementById(id);
      if (g("sd-dau")) sd.cap = { dau: g("sd-dau").value, rpd: g("sd-rpd").value, kb: g("sd-kb").value, cachePct: g("sd-cache").value };
      const m = computeCapacityMetrics(sd.cap);
      const grid = document.getElementById("sd-est-metrics"), adv = document.getElementById("sd-est-advice");
      if (grid) grid.innerHTML = `<div class="sd-metric"><span class="mono">Avg QPS</span><strong>${m.avgQps.toFixed(1)}</strong></div><div class="sd-metric"><span class="mono">Peak QPS (2.5x)</span><strong>${m.peakQps.toFixed(1)}</strong></div><div class="sd-metric"><span class="mono">Origin DB QPS</span><strong>${m.originQps.toFixed(1)}</strong></div><div class="sd-metric"><span class="mono">Bandwidth / Storage</span><strong>${m.bwMbps.toFixed(1)} Mbps · ${m.storageTbYr.toFixed(2)} TB/yr</strong></div>`;
      if (adv) adv.textContent = m.advice;
      hooks.persistState();
    };
    ["sd-dau", "sd-rpd", "sd-kb", "sd-cache"].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener("input", refreshEstimator); });
    root.querySelectorAll("[data-sd-choice]").forEach((b) => b.addEventListener("click", () => {
      const [cid, oid] = b.dataset.sdChoice.split(":");
      ensureSd().choices[cid] = oid; hooks.persistState(); hooks.renderWorkspace();
    }));
    const evalBtn = document.getElementById("sd-evaluate-btn");
    if (evalBtn) evalBtn.addEventListener("click", async () => {
      const sd = ensureSd();
      if (!Object.keys(sd.choices || {}).length) { hooks.setToast("Select options across the 4 trade-off challenges first.", true); hooks.renderWorkspace(); return; }
      try {
        sd.evalResult = DevSimApi.isOnline() ? await DevSimApi.evaluateSysDesign("student", sd.choices) : evaluateOffline(sd.choices);
        if (DevSimApi.isOnline()) await hooks.refreshSprintAndPortfolio();
        hooks.setToast(`System Design validated (${sd.evalResult.score_pct}%) and logged to Readiness Portfolio.`);
      } catch (err) { hooks.setToast(err.message, true); }
      hooks.persistState(); hooks.renderWorkspace();
    });
  }

  return { CONCEPTS, TOPOLOGY, CHALLENGES, computeCapacityMetrics, renderHtml, evaluateOffline, bindEvents };
})();
