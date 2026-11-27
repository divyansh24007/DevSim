// Landing page animations, FAQ chat, Guardrail stack, and Modal controller

(function () {
  let modalOpener = null;

  function initIllustrations() {
    document.getElementById("hero-edge-loops").innerHTML = getHeroEdgeLoopsSvg();
    document.getElementById("hero-illustration").innerHTML = getHeroIllustrationSvg();
    document.getElementById("faq-cat-illustration").innerHTML = getSleepingCatSvg();
    document.getElementById("contact-illustration").innerHTML = getContactIllustrationSvg();
    document.getElementById("footer-swirls").innerHTML = getFooterSwirlsSvg();
  }

  function initAboutReveal() {
    const el = document.getElementById("about-reveal-text");
    const words = el.textContent.trim().split(/\s+/);
    el.innerHTML = words
      .map(
        (w) =>
          `<span class="about-word-grp">${Array.from(w)
            .map((ch) => `<span class="about-char">${ch}</span>`)
            .join("")}</span>`
      )
      .join(" ");

    const chars = Array.from(el.querySelectorAll(".about-char"));
    const pills = [
      { el: document.querySelector(".about-pill-1"), at: 0.14 },
      { el: document.querySelector(".about-pill-2"), at: 0.48 },
      { el: document.querySelector(".about-pill-3"), at: 0.78 },
    ];

    function lerpRgb(c1, c2, t) {
      return `rgb(${Math.round(c1[0] + (c2[0] - c1[0]) * t)}, ${Math.round(c1[1] + (c2[1] - c1[1]) * t)}, ${Math.round(c1[2] + (c2[2] - c1[2]) * t)})`;
    }

    const MINT = [143, 183, 169]; // #8FB7A9 unread upcoming tint
    const PINE = [33, 122, 103];  // #217A67 vibrant active wave crest
    const INK = [14, 14, 14];     // #0E0E0E settled read ink
    const BAND = 0.24;

    let rafId = false;
    function update() {
      rafId = false;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (vh * 0.60 - rect.top) / (vh * 0.70)));
      const head = progress * (1 + BAND);
      const total = Math.max(1, chars.length - 1);

      chars.forEach((c, idx) => {
        const pos = idx / total;
        const t = Math.min(1, Math.max(0, (head - pos) / BAND));
        if (t <= 0) c.style.color = "#8fb7a9";
        else if (t < 0.32) c.style.color = lerpRgb(MINT, PINE, t / 0.32);
        else if (t < 0.68) c.style.color = "#217a67";
        else if (t < 1) c.style.color = lerpRgb(PINE, INK, (t - 0.68) / 0.32);
        else c.style.color = "#0e0e0e";
      });

      pills.forEach((p) => {
        if (p.el) p.el.classList.toggle("is-wave-lit", progress >= p.at);
      });
    }

    window.addEventListener("scroll", () => {
      if (!rafId) {
        rafId = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  function initShowcaseAndMarquee() {
    const viewport = document.getElementById("showcase-viewport");
    const slider = document.getElementById("showcase-slider");
    const barFill = document.getElementById("showcase-bar-fill");
    const counterEl = document.getElementById("showcase-counter");
    const prevBtn = document.getElementById("showcase-prev");
    const nextBtn = document.getElementById("showcase-next");
    if (!slider || !viewport) return;

    const cardMarkup = (g, isClone = false) => `
      <div class="slider-card" data-ws-jump="${g.tab}" role="button" tabindex="${isClone ? -1 : 0}" ${isClone ? 'aria-hidden="true"' : `aria-label="Open ${g.caption}"`}>
        <div class="slider-photo-box">
          <img src="${g.image}" alt="${g.caption}" loading="eager" decoding="sync" />
        </div>
        <div class="slider-meta">
          <span class="mono slider-step-num">${g.step}</span>
          <span class="slider-cap-title">${g.caption}</span>
          <span class="slider-cap-arrow" aria-hidden="true">↗</span>
        </div>
      </div>`;

    slider.innerHTML =
      DEVSIM_SHOWCASE_GALLERY.map((g) => cardMarkup(g, false)).join("") +
      DEVSIM_SHOWCASE_GALLERY.map((g) => cardMarkup(g, true)).join("");

    slider.querySelectorAll(".slider-card").forEach((card) => {
      card.addEventListener("click", () => window.activateWorkspaceTab(card.dataset.wsJump));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          window.activateWorkspaceTab(card.dataset.wsJump);
        }
      });
    });

    let halfWidth = 1;
    let cardStep = 384;
    let trackX = 0;
    let paused = false;

    function measure() {
      const firstCard = slider.querySelector(".slider-card");
      cardStep = firstCard ? firstCard.offsetWidth + (window.innerWidth <= 768 ? 14 : 20) : 360;
      halfWidth = Math.max(1, cardStep * DEVSIM_SHOWCASE_GALLERY.length);
    }

    function updateUi() {
      const norm = ((-trackX % halfWidth) + halfWidth) % halfWidth;
      if (barFill) barFill.style.transform = `scaleX(${Math.max(0.08, norm / halfWidth).toFixed(4)})`;
      if (counterEl) {
        const idx = Math.floor(norm / cardStep) % DEVSIM_SHOWCASE_GALLERY.length;
        counterEl.textContent = `${String(idx + 1).padStart(2, "0")} / ${String(DEVSIM_SHOWCASE_GALLERY.length).padStart(2, "0")}`;
      }
    }

    function stepBy(dir) {
      trackX -= dir * cardStep;
      while (trackX <= -halfWidth) trackX += halfWidth;
      while (trackX > 0) trackX -= halfWidth;
      slider.style.transform = `translate3d(${trackX.toFixed(1)}px, 0, 0)`;
      updateUi();
    }

    let lastNow = performance.now();
    function tick(now) {
      const dt = Math.min(0.06, Math.max(0.008, (now - lastNow) / 1000));
      lastNow = now;
      if (!paused && halfWidth > 1) {
        trackX -= 64 * dt;
        if (trackX <= -halfWidth) trackX += halfWidth;
        slider.style.transform = `translate3d(${trackX.toFixed(1)}px, 0, 0)`;
        updateUi();
      }
      requestAnimationFrame(tick);
    }

    if (prevBtn) prevBtn.addEventListener("click", () => stepBy(-1));
    if (nextBtn) nextBtn.addEventListener("click", () => stepBy(1));
    viewport.addEventListener("pointerenter", () => { paused = true; });
    viewport.addEventListener("pointerleave", () => { paused = false; });
    viewport.addEventListener("focusin", () => { paused = true; });
    viewport.addEventListener("focusout", () => { paused = false; });
    window.addEventListener("load", measure);
    window.addEventListener("resize", measure);
    measure();
    updateUi();
    requestAnimationFrame(tick);
  }

  function initModulesGrid() {
    const grid = document.getElementById("projects-grid");
    grid.innerHTML = DEVSIM_MODULES.map(
      (m) => `
      <button type="button" class="project-card" data-ws-jump="${m.tab}">
        <div class="project-thumb" style="background:${m.bg}">
          <img src="${m.image}" alt="${m.title}" />
          <div class="project-hover-cap" aria-hidden="true">${m.summary}</div>
        </div>
        <div class="project-meta">
          <div class="project-brand-row">
            <span class="project-badge-icon">
              ${getModuleAvatarSvg(m.id)}
            </span>
            <div>
              <h3 class="project-title">${m.title}</h3>
              <p class="project-cat">${m.category}</p>
            </div>
          </div>
          <span class="talk-arrow" aria-hidden="true">↗</span>
        </div>
      </button>`
    ).join("");

    grid.querySelectorAll("[data-ws-jump]").forEach((btn) => {
      btn.addEventListener("click", () => window.activateWorkspaceTab(btn.dataset.wsJump));
    });

    document.getElementById("launch-workspace-btn").addEventListener("click", () => window.activateWorkspaceTab("lab"));
  }

  function initWorkflowSection() {
    const stageTabs = ["sprint", "sprint", "lab", "lab", "mentors", "portfolio", "community"];
    const list = document.getElementById("services-list");
    list.innerHTML = DEVSIM_WORKFLOW.map(
      (s, i) => `
      <article class="service-item align-${s.align}" data-ws-jump="${stageTabs[i] || "lab"}" tabindex="0" role="button" aria-label="Jump to ${s.title}">
        <h3>${s.title}</h3>
        <div class="service-pill-desc">${s.desc}</div>
      </article>`
    ).join("");

    const items = Array.from(list.querySelectorAll(".service-item"));
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => { entries.forEach((e) => { if (e.isIntersecting) e.target.classList.add("is-inview"); }); },
        { threshold: 0.08 }
      );
      items.forEach((el) => io.observe(el));
    } else {
      items.forEach((el) => el.classList.add("is-inview"));
    }

    const path = document.getElementById("services-winding-path");
    const pathDot = document.getElementById("services-path-dot");
    const section = document.getElementById("services");
    if (!path || !path.getTotalLength) return;

    const len = path.getTotalLength();
    path.style.strokeDasharray = String(len);
    path.style.strokeDashoffset = String(len);

    function drawOnScroll() {
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh * 0.78 - rect.top) / (rect.height * 0.85)));
      path.style.strokeDashoffset = String(len * (1 - p));
      if (pathDot && path.getPointAtLength) {
        const pt = path.getPointAtLength(len * p);
        pathDot.setAttribute("cx", pt.x.toFixed(1));
        pathDot.setAttribute("cy", pt.y.toFixed(1));
      }
      items.forEach((el) => {
        if (el.getBoundingClientRect().top <= vh * 0.88) el.classList.add("is-inview");
      });
    }

    window.addEventListener("scroll", drawOnScroll, { passive: true });
    drawOnScroll();
  }

  function initGuardrailsStack() {
    const stack = document.getElementById("testimonials-stack");
    const dashes = document.getElementById("testimonials-dashes");
    const cursor = document.getElementById("custom-cursor");
    let activeIdx = 0;
    let stackPaused = false;
    let timerId = null;

    function initials(name) {
      return name.split(/\s+/).slice(0, 2).map((n) => n[0]).join("");
    }

    function renderStack() {
      const angles = [0, 3.2, -3.5, 4.4, -2.5];
      stack.innerHTML = DEVSIM_GUARDRAILS.map((t, i) => {
        const diff = (i - activeIdx + DEVSIM_GUARDRAILS.length) % DEVSIM_GUARDRAILS.length;
        const rot = angles[diff] || 0;
        const y = diff * -10;
        const scale = 1 - diff * 0.03;
        const z = DEVSIM_GUARDRAILS.length - diff;
        const opacity = diff > 4 ? 0 : 1 - diff * 0.05;
        return `
          <article class="testimonial-card" style="z-index:${z}; opacity:${opacity}; transform: translateY(${y}px) scale(${scale}) rotate(${rot}deg);">
            <h3>“${t.quote}”</h3>
            <div class="testimonial-bottom">
              <div class="testimonial-author">
                <span class="author-avatar" aria-hidden="true">${initials(t.author)}</span>
                <div>${t.author}<small class="author-role">${t.role}</small></div>
              </div>
              <p>${t.body}</p>
            </div>
          </article>`;
      }).join("");

      dashes.innerHTML = DEVSIM_GUARDRAILS.map(
        (_, i) =>
          `<button type="button" class="dash-btn${i === activeIdx ? " is-active" : ""}" aria-label="Show guardrail ${i + 1}" data-idx="${i}"></button>`
      ).join("");

      dashes.querySelectorAll(".dash-btn").forEach((b) => {
        b.addEventListener("click", () => {
          activeIdx = Number(b.dataset.idx);
          renderStack();
          startAutoRotate();
        });
      });
    }

    function startAutoRotate() {
      clearInterval(timerId);
      timerId = setInterval(() => {
        if (!stackPaused) {
          activeIdx = (activeIdx + 1) % DEVSIM_GUARDRAILS.length;
          renderStack();
        }
      }, 3400);
    }

    stack.addEventListener("click", () => {
      activeIdx = (activeIdx + 1) % DEVSIM_GUARDRAILS.length;
      renderStack();
      startAutoRotate();
    });
    stack.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % DEVSIM_GUARDRAILS.length;
        renderStack();
        startAutoRotate();
      }
    });
    stack.addEventListener("pointerenter", () => { stackPaused = true; });
    stack.addEventListener("pointerleave", () => { stackPaused = false; cursor.style.opacity = "0"; });
    stack.addEventListener("focusin", () => { stackPaused = true; });
    stack.addEventListener("focusout", () => { stackPaused = false; });
    stack.addEventListener("pointermove", (e) => {
      cursor.textContent = "AUTO • NEXT →";
      cursor.style.left = `${e.clientX}px`;
      cursor.style.top = `${e.clientY}px`;
      cursor.style.opacity = "0.9";
    });
    renderStack();
    startAutoRotate();
  }

  function initFaq() {
    const host = document.getElementById("faq-list");
    let openIndex = 1;

    function render() {
      host.innerHTML = DEVSIM_FAQS.map((item, idx) => {
        const open = idx === openIndex;
        return `
          <div class="faq-item">
            <button type="button" class="faq-question" aria-expanded="${open}" data-faq-idx="${idx}">${item.q}</button>
            ${
              open
                ? `<div class="faq-answer-row"><div class="faq-bubble">${item.a}</div><span class="faq-avatar" aria-hidden="true">DS</span></div>`
                : ""
            }
          </div>`;
      }).join("");

      host.querySelectorAll(".faq-question").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.faqIdx);
          openIndex = openIndex === idx ? -1 : idx;
          render();
        });
      });
    }
    render();
  }

  function initOverlays() {
    const overlay = document.getElementById("contact-overlay");
    const closeOverlay = document.getElementById("close-contact-btn");
    const mobileBtn = document.getElementById("mobile-menu-btn");
    const ham = document.getElementById("ham-navbar");
    const workModal = document.getElementById("work-modal");
    const modalBody = document.getElementById("work-modal-body");
    const closeWork = document.getElementById("close-work-modal");

    window.openDevSimModal = function (html, opener = null) {
      modalOpener = opener || document.activeElement;
      modalBody.innerHTML = html;
      workModal.classList.add("is-open");
      workModal.setAttribute("aria-hidden", "false");
      closeWork.focus();
    };

    window.closeDevSimModal = function (restoreFocus = true) {
      workModal.classList.remove("is-open");
      workModal.setAttribute("aria-hidden", "true");
      if (restoreFocus && modalOpener && typeof modalOpener.focus === "function") modalOpener.focus();
    };

    document.querySelectorAll("[data-enter-demo]").forEach((el) => {
      el.addEventListener("click", (e) => { e.preventDefault(); window.activateWorkspaceTab("sprint"); });
    });
    document.querySelectorAll("[data-open-lab]").forEach((el) => {
      el.addEventListener("click", (e) => { e.preventDefault(); window.activateWorkspaceTab("lab"); });
    });
    document.querySelectorAll("[data-ws-tab]").forEach((el) => {
      el.addEventListener("click", (e) => { e.preventDefault(); window.activateWorkspaceTab(el.dataset.wsTab); });
    });

    document.querySelectorAll("[data-open-contact]").forEach((el) => {
      el.addEventListener("click", () => {
        overlay.classList.add("is-active");
        overlay.setAttribute("aria-hidden", "false");
      });
    });

    function hideOverlay() {
      overlay.classList.remove("is-active");
      overlay.setAttribute("aria-hidden", "true");
    }

    closeOverlay.addEventListener("click", hideOverlay);
    closeWork.addEventListener("click", () => window.closeDevSimModal());
    workModal.addEventListener("click", (e) => { if (e.target === workModal) window.closeDevSimModal(); });

    mobileBtn.addEventListener("click", () => {
      const open = ham.classList.toggle("is-open");
      mobileBtn.setAttribute("aria-expanded", String(open));
      ham.setAttribute("aria-hidden", String(!open));
    });
    ham.querySelectorAll("[data-close-mobile]").forEach((el) => {
      el.addEventListener("click", () => { ham.classList.remove("is-open"); mobileBtn.setAttribute("aria-expanded", "false"); });
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        hideOverlay();
        window.closeDevSimModal();
        ham.classList.remove("is-open");
      }
    });
  }

  function initInteractivePolish() {
    // Delegate all interactive pill/stage workspace jumps across Hero, About, Modules & Workflow
    document.querySelectorAll("[data-ws-jump]").forEach((el) => {
      if (el.closest("#projects-grid") || el.closest("#showcase-slider")) return;
      el.addEventListener("click", () => window.activateWorkspaceTab(el.dataset.wsJump));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.activateWorkspaceTab(el.dataset.wsJump); }
      });
    });

    // Global top scroll progress hairline + active topbar pill spy (DOM order)
    const scrollBar = document.getElementById("scroll-progress-bar");
    const siteNav = document.getElementById("site-nav");
    const navLinks = [
      { id: "about", color: "#2E5E55", el: document.querySelector('.subnav-pill[href="#about"]') },
      { id: "work", color: "#B85D3B", el: document.querySelector('.subnav-pill[href="#work"]') },
      { id: "workspace", color: "#18795B", el: document.querySelector('.subnav-pill[href="#workspace"]') },
      { id: "services", color: "#2A5C8A", el: document.querySelector('.subnav-pill[href="#services"]') },
      { id: "testimonials", color: "#1F6E5D", el: document.querySelector('.subnav-pill[href="#testimonials"]') },
      { id: "faq", color: "#8A6024", el: document.querySelector('.subnav-pill[href="#faq"]') },
    ];
    function updateChrome() {
      const maxDoc = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      if (scrollBar) scrollBar.style.transform = `scaleX(${Math.min(1, Math.max(0, window.scrollY / maxDoc)).toFixed(4)})`;
      if (siteNav) siteNav.classList.toggle("is-scrolled", window.scrollY > 56);
      let active = null;
      navLinks.forEach((n) => {
        const sec = document.getElementById(n.id);
        if (sec && sec.getBoundingClientRect().top <= window.innerHeight * 0.45) active = n;
      });
      const activeId = active ? active.id : "";
      if (scrollBar && active) scrollBar.style.background = active.color;
      document.documentElement.style.setProperty("--active-cohort-color", active ? active.color : "#2E5E55");
      navLinks.forEach((n) => { if (n.el) n.el.classList.toggle("is-active", n.id === activeId); });
    }
    window.addEventListener("scroll", updateChrome, { passive: true });
    updateChrome();

    // Gentle cursor-depth parallax inside Hero section on desktop pointers
    const hero = document.getElementById("hero");
    const loops = document.getElementById("hero-edge-loops");
    const illus = document.getElementById("hero-illustration");
    if (hero && window.matchMedia("(hover: hover)").matches) {
      hero.addEventListener("pointermove", (e) => {
        const r = hero.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        if (loops) { loops.style.setProperty("--lx", `${(nx * -18).toFixed(1)}px`); loops.style.setProperty("--ly", `${(ny * -12).toFixed(1)}px`); }
        if (illus) { illus.style.setProperty("--ix", `${(nx * 14).toFixed(1)}px`); illus.style.setProperty("--iy", `${(ny * 8).toFixed(1)}px`); }
      });
      hero.addEventListener("pointerleave", () => {
        if (loops) { loops.style.setProperty("--lx", "0px"); loops.style.setProperty("--ly", "0px"); }
        if (illus) { illus.style.setProperty("--ix", "0px"); illus.style.setProperty("--iy", "0px"); }
      });
    }
  }

  initIllustrations();
  initAboutReveal();
  initShowcaseAndMarquee();
  initModulesGrid();
  initWorkflowSection();
  initGuardrailsStack();
  initFaq();
  initOverlays();
  initInteractivePolish();
})();
