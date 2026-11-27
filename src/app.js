// Interactive controller for 3D showcase ring, project table, desk visuals, and DevSim-styled overlays

(function () {
  const CARD_THEMES = [
    "cactusDesert",
    "typographicGrid",
    "skyMinimal",
    "kineticOrange",
    "editorialCream",
    "botanicalCoral",
    "architectureSky",
    "audioOrange",
    "monolithDark",
  ];

  const state = {
    ringRotation: 14,
    ringVelocity: 0.08,
    isDragging: false,
    dragStartX: 0,
    dragMoved: false,
    sortYearDir: "desc",
    selectedCategory: "All",
    activeRowNo: 6,
  };

  // --- 1. 3D Elliptical Showcase Ring ---
  function initShowcaseRing() {
    const stage = document.getElementById("ring-stage");
    const viewport = document.getElementById("ring-viewport");
    const totalCards = 40;
    const radius = 288;

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < totalCards; i++) {
      const project = PROJECTS[i % PROJECTS.length];
      const theme = CARD_THEMES[i % CARD_THEMES.length];
      const angle = (i * 360) / totalCards;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ring-card";
      btn.setAttribute("aria-label", `${project.title} (${project.year})`);
      btn.style.transform = `rotateY(${angle}deg) translateZ(${radius}px) rotateX(-16deg) rotateY(90deg)`;

      const img = document.createElement("img");
      img.src = makeArtworkDataUri(theme, i * 7);
      img.alt = project.title;
      btn.appendChild(img);

      btn.addEventListener("click", () => {
        if (!state.dragMoved) openProjectModal(project);
      });

      fragment.appendChild(btn);
    }
    stage.appendChild(fragment);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) state.ringVelocity = 0;

    function animate() {
      if (!state.isDragging) {
        state.ringRotation += state.ringVelocity;
      }
      stage.style.transform = `rotateX(-21deg) rotateY(${state.ringRotation.toFixed(2)}deg)`;
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);

    viewport.addEventListener("pointerdown", (e) => {
      state.isDragging = true;
      state.dragStartX = e.clientX;
      state.dragMoved = false;
    });

    window.addEventListener("pointermove", (e) => {
      if (!state.isDragging) return;
      const dx = e.clientX - state.dragStartX;
      if (Math.abs(dx) > 4) state.dragMoved = true;
      state.ringRotation += dx * 0.28;
      state.dragStartX = e.clientX;
    });

    window.addEventListener("pointerup", () => {
      state.isDragging = false;
    });

    viewport.addEventListener("mouseenter", () => {
      if (!reducedMotion) state.ringVelocity = 0.02;
    });
    viewport.addEventListener("mouseleave", () => {
      if (!reducedMotion) state.ringVelocity = 0.08;
    });
  }

  // --- 2. Project Index Table + Floating Hover Preview ---
  function getVisibleProjects() {
    const filtered =
      state.selectedCategory === "All"
        ? [...PROJECTS]
        : PROJECTS.filter((p) => p.category === state.selectedCategory);

    return filtered.sort((a, b) => {
      if (a.year !== b.year) {
        return state.sortYearDir === "desc" ? b.year - a.year : a.year - b.year;
      }
      return a.no - b.no;
    });
  }

  function updateRowPreview(project) {
    const preview = document.getElementById("row-preview");
    const img = document.getElementById("row-preview-img");
    if (!project) {
      preview.classList.add("hidden");
      return;
    }
    preview.classList.remove("hidden");
    img.src = makeArtworkDataUri(project.theme, project.no * 11);
    img.alt = `${project.title} preview`;
  }

  function renderProjectsTable() {
    const body = document.getElementById("projects-body");
    const items = getVisibleProjects();

    if (!items.some((p) => p.no === state.activeRowNo)) {
      state.activeRowNo = items[0] ? items[0].no : null;
    }

    body.innerHTML = "";
    items.forEach((p) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `projects-grid project-row${p.no === state.activeRowNo ? " is-active" : ""}`;
      row.innerHTML = `
        <span class="col-no font-mono">${p.no}</span>
        <span class="col-year font-mono">${p.year}</span>
        <span class="col-title">${p.title}</span>
        <span class="col-client">${p.client}</span>
        <span class="col-category flex justify-end font-mono text-[10px]">${p.category}</span>
      `;

      row.addEventListener("mouseenter", () => {
        state.activeRowNo = p.no;
        body.querySelectorAll(".project-row").forEach((el) => el.classList.remove("is-active"));
        row.classList.add("is-active");
        updateRowPreview(p);
      });

      row.addEventListener("click", () => openProjectModal(p));
      body.appendChild(row);
    });

    const activeProject = items.find((p) => p.no === state.activeRowNo) || items[0];
    updateRowPreview(activeProject);
  }

  function initTableControls() {
    const yearBtn = document.getElementById("sort-year-btn");
    const catBtn = document.getElementById("category-filter-btn");
    const catMenu = document.getElementById("category-dropdown");
    const catLabel = document.getElementById("category-btn-label");

    yearBtn.addEventListener("click", () => {
      state.sortYearDir = state.sortYearDir === "desc" ? "asc" : "desc";
      yearBtn.dataset.dir = state.sortYearDir;
      renderProjectsTable();
    });

    catBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = catMenu.classList.toggle("hidden") === false;
      catBtn.setAttribute("aria-expanded", String(open));
    });

    catMenu.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedCategory = btn.dataset.cat;
        catLabel.textContent = btn.dataset.cat === "All" ? "Category" : btn.dataset.cat;
        catMenu.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
        catMenu.classList.add("hidden");
        catBtn.setAttribute("aria-expanded", "false");
        renderProjectsTable();
      });
    });

    document.addEventListener("click", () => {
      catMenu.classList.add("hidden");
      catBtn.setAttribute("aria-expanded", "false");
    });
  }

  // --- 3. Map & Realistic Pencil Inline Graphics ---
  function initDeskVisuals() {
    document.getElementById("map-svg-host").innerHTML = `
      <svg class="block h-full w-full" viewBox="0 0 220 138" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Berlin Mitte map">
        <rect width="220" height="138" fill="#eaedf0"/>
        <path d="M0 104 Q32 76 52 54 Q74 28 74 0 L100 0 Q96 42 74 68 Q46 98 14 138 L0 138 Z" fill="#a8d8f0"/>
        <g stroke="#ffffff" stroke-width="3.2" fill="none">
          <path d="M0 24 L220 82"/>
          <path d="M12 138 L152 0"/>
          <path d="M88 138 L220 34"/>
          <path d="M0 84 L220 112"/>
          <path d="M128 0 L166 138"/>
        </g>
        <g fill="#738391" font-family="Inter, sans-serif" font-size="5.5">
          <text x="150" y="64" fill="#047857" font-weight="700" font-size="7">Berlin e.V.</text>
          <text x="148" y="88" transform="rotate(-18 148 88)">Torstraße</text>
          <text x="64" y="62" transform="rotate(-52 64 62)">Spree</text>
        </g>
        <g transform="translate(132,48)">
          <path d="M10 0 C4.5 0 0 4.5 0 10 C0 17.5 10 27 10 27 C10 27 20 17.5 20 10 C20 4.5 15.5 0 10 0 Z" fill="#01BD7C"/>
          <circle cx="10" cy="10" r="3.6" fill="#0B1220"/>
        </g>
      </svg>
    `;

    document.getElementById("pencil-host").innerHTML = `
      <svg class="block h-full w-full" viewBox="0 0 24 244" xmlns="http://www.w3.org/2000/svg">
        <rect x="4" y="4" width="16" height="16" rx="3" fill="#e59a8e"/>
        <rect x="4" y="17" width="16" height="16" fill="#d3d5d7"/>
        <rect x="4" y="21" width="16" height="2.2" fill="#8e9296"/>
        <rect x="4" y="27" width="16" height="2.2" fill="#8e9296"/>
        <rect x="4" y="33" width="5" height="176" fill="#f7ca38"/>
        <rect x="9" y="33" width="6" height="176" fill="#f1b418"/>
        <rect x="15" y="33" width="5" height="176" fill="#d99a0b"/>
        <polygon points="4,209 20,209 14,232 10,232" fill="#e4c298"/>
        <polygon points="10,232 14,232 12,243" fill="#2d2d2d"/>
      </svg>
    `;
  }

  // --- 4. Inquiry Form, Drawer & Project Modal ---
  function initForm() {
    const form = document.getElementById("inquiry-form");
    const feedback = document.getElementById("form-feedback");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("inp-name").value.trim();
      const email = document.getElementById("inp-email").value.trim();
      const msg = document.getElementById("inp-message").value.trim();

      if (!name || !email.includes("@") || !msg) {
        feedback.textContent = "Please fill in your name, a valid email, and a message.";
        feedback.classList.remove("text-brand-ink");
        feedback.classList.add("text-red-700");
        return;
      }

      const kind = form.querySelector('input[name="inquiryType"]:checked').value;
      feedback.classList.remove("text-red-700");
      feedback.classList.add("text-brand-ink");
      feedback.textContent = `Received (${kind}). PRSS STUDIO will reply to ${email}.`;
      form.reset();
    });
  }

  function openProjectModal(project) {
    const modal = document.getElementById("project-modal");
    const host = document.getElementById("modal-content");
    host.innerHTML = `
      <img class="mb-4 block h-[260px] w-full rounded-xl border border-white/10 bg-app object-cover" src="${makeArtworkDataUri(project.theme, project.no * 11)}" alt="${project.title}" />
      <div class="mb-2 flex flex-wrap items-center gap-2 font-mono text-[11px]">
        <span class="rounded-full border border-brand/30 bg-brand/10 px-2.5 py-0.5 text-brand">No. ${project.no}</span>
        <span class="rounded-full border border-white/10 bg-app px-2.5 py-0.5 text-slate-300">${project.year}</span>
        <span class="rounded-full border border-info/30 bg-info/10 px-2.5 py-0.5 text-info">${project.category}</span>
        <span class="text-slate-400">${project.client}</span>
      </div>
      <h2 id="modal-title" class="text-lg font-semibold tracking-tight text-white">${project.title}</h2>
      <p class="mt-2 text-xs leading-relaxed text-slate-300">${project.summary}</p>
    `;
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }

  function initOverlays() {
    const toggle = document.getElementById("menu-toggle");
    const closeBtn = document.getElementById("menu-close");
    const backdrop = document.getElementById("nav-backdrop");
    const modal = document.getElementById("project-modal");
    const modalClose = document.getElementById("modal-close");

    function setDrawer(open) {
      backdrop.classList.toggle("hidden", !open);
      backdrop.classList.toggle("flex", open);
      toggle.setAttribute("aria-expanded", String(open));
    }

    function closeModal() {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    toggle.addEventListener("click", () => setDrawer(true));
    closeBtn.addEventListener("click", () => setDrawer(false));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) setDrawer(false);
    });
    backdrop.querySelectorAll("[data-close-drawer]").forEach((a) => {
      a.addEventListener("click", () => setDrawer(false));
    });

    modalClose.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        setDrawer(false);
        closeModal();
      }
    });
  }

  initShowcaseRing();
  initTableControls();
  renderProjectsTable();
  initDeskVisuals();
  initForm();
  initOverlays();
})();
