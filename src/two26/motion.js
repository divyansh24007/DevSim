// Two26-inspired DrawSVG, continuous velocity marquee, clip-path grid & ghost-char hover

(function () {
  /**
   * Upgrade all `.talk-arrow` icons with paired glyphs for diagonal slide-swap hovers.
   */
  function initDualArrows() {
    document.querySelectorAll(".talk-arrow").forEach((el) => {
      if (el.dataset.dualReady === "true") return;
      const glyph = (el.textContent || "↗").trim();
      el.dataset.dualReady = "true";
      el.innerHTML = `<span class="talk-arrow-glyph">${glyph}</span><span class="talk-arrow-ghost" aria-hidden="true">${glyph}</span>`;
    });
  }

  /**
   * Draw Hero side loop strokes in on entry and scrub gentle pill drift on initial scroll.
   */
  function initHeroMotion() {
    const loopPaths = document.querySelectorAll("#hero-edge-loops svg path");
    loopPaths.forEach((p, idx) => {
      if (!p.getTotalLength) return;
      const len = p.getTotalLength();
      p.style.strokeDasharray = `${len} ${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.style.transition = `stroke-dashoffset 1.2s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 0.16}s`;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          p.style.strokeDashoffset = "0";
        });
      });
    });
  }

  /**
   * Animate the curved marquee draw-in, velocity-boosted scroll stream, pill drift, and slider skew.
   */
  function initMarqueeAndShowcaseDynamics() {
    const ribbonPath = document.getElementById("marquee-ribbon-stroke");
    if (ribbonPath && ribbonPath.getTotalLength) {
      const len = ribbonPath.getTotalLength();
      ribbonPath.style.strokeDasharray = `${len} ${len}`;
      ribbonPath.style.strokeDashoffset = `${len}`;
      ribbonPath.style.transition = "stroke-dashoffset 1.15s cubic-bezier(0.22, 1, 0.36, 1)";
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(
          (entries) => {
            entries.forEach((e) => {
              if (e.isIntersecting) {
                ribbonPath.style.strokeDashoffset = "0";
                io.unobserve(e.target);
              }
            });
          },
          { threshold: 0.1 }
        );
        io.observe(ribbonPath);
      } else {
        ribbonPath.style.strokeDashoffset = "0";
      }
    }

    const aboutEl = document.getElementById("about-reveal-text");
    const aboutPills = [
      { el: document.querySelector(".about-pill-1"), startX: 44 },
      { el: document.querySelector(".about-pill-2"), startX: -48 },
      { el: document.querySelector(".about-pill-3"), startX: 40 },
    ];
    function updateAboutPillDrift() {
      if (!aboutEl) return;
      const rect = aboutEl.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (vh * 0.68 - rect.top) / (vh * 0.76)));
      aboutPills.forEach((item) => {
        if (!item.el) return;
        const offset = item.startX * (1 - progress);
        item.el.style.setProperty("--ax", `${offset.toFixed(1)}px`);
      });
    }

    const textPath = document.getElementById("marquee-textpath");
    const sliderCards = Array.from(document.querySelectorAll(".slider-card"));
    let offset = 0;
    let lastY = window.scrollY;
    let scrollVel = 0;

    window.addEventListener("scroll", () => {
      const dy = window.scrollY - lastY;
      lastY = window.scrollY;
      scrollVel = Math.max(-36, Math.min(36, scrollVel + dy * 0.16));
      updateAboutPillDrift();
    }, { passive: true });
    updateAboutPillDrift();

    function tick() {
      scrollVel *= 0.88;
      if (Math.abs(scrollVel) < 0.02) scrollVel = 0;
      if (textPath) {
        offset = (offset - 0.065 - scrollVel * 0.012) % 50;
        if (offset > 0) offset -= 50;
        textPath.setAttribute("startOffset", `${offset.toFixed(3)}%`);
      }
      const skew = Math.max(-2.6, Math.min(2.6, scrollVel * 0.09));
      sliderCards.forEach((card) => {
        card.style.setProperty("--card-skew", `${skew.toFixed(2)}deg`);
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /**
   * Add Two26-style staggered clip-path entrances and 3D tilt hover to module cards and CTAs.
   */
  function initModulesAndCtaMotion() {
    const cards = Array.from(document.querySelectorAll("#projects-grid .project-card"));
    cards.forEach((card, idx) => {
      card.dataset.stagger = String(idx % 3);
      card.addEventListener("pointermove", (e) => {
        const rect = card.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        card.style.setProperty("--ry", `${(nx * 5.5).toFixed(2)}deg`);
        card.style.setProperty("--rx", `${(-ny * 5.5).toFixed(2)}deg`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--rx", "0deg");
        card.style.setProperty("--ry", "0deg");
      });
    });

    const ctaBlock = document.querySelector(".projects-cta-block");
    const revealTargets = ctaBlock ? [...cards, ctaBlock] : cards;

    function syncInViewport() {
      const vh = window.innerHeight;
      revealTargets.forEach((el) => {
        if (el.classList.contains("is-revealed")) return;
        const r = el.getBoundingClientRect();
        if (r.top <= vh * 0.94) el.classList.add("is-revealed");
      });
    }

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add("is-revealed");
              io.unobserve(e.target);
            }
          });
        },
        { threshold: 0.05, rootMargin: "0px 0px 40px 0px" }
      );
      revealTargets.forEach((el) => io.observe(el));
    } else {
      revealTargets.forEach((el) => el.classList.add("is-revealed"));
    }
    window.addEventListener("scroll", syncInViewport, { passive: true });
    syncInViewport();
  }

  /**
   * Add per-character staggered hover lift to footer links and bottom-anchored zoom to footer wordmark.
   */
  function initFooterSignatureMotion() {
    document.querySelectorAll(".footer-link, .footer-link-btn").forEach((el) => {
      if (el.tagName !== "A" && el.tagName !== "BUTTON") return;
      const text = (el.textContent || "").trim();
      if (!text || el.dataset.charReady === "true") return;
      el.dataset.charReady = "true";
      el.innerHTML = `<span class="footer-link-clip">${Array.from(text)
        .map((ch, idx) => {
          const safe = ch === " " ? "&nbsp;" : ch;
          return `<span class="footer-char" style="transition-delay:${Math.min(idx * 14, 240)}ms">${safe}</span>`;
        })
        .join("")}</span>`;
    });

    const footer = document.querySelector(".site-footer");
    const mega = document.getElementById("footer-mega-word");
    if (!footer || !mega) return;

    let raf = false;
    function updateFooterWord() {
      raf = false;
      const rect = footer.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh - rect.top) / (vh * 0.72)));
      const y = (1 - p) * 34;
      const sc = 0.92 + p * 0.08;
      mega.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
      mega.style.opacity = `${(0.35 + p * 0.6).toFixed(2)}`;
    }

    window.addEventListener("scroll", () => {
      if (!raf) {
        raf = true;
        requestAnimationFrame(updateFooterWord);
      }
    }, { passive: true });
    updateFooterWord();
  }

  /**
   * Keep the Website Cohorts bar scroll-synced, docking cleanly below the header and shifting colors at each section point.
   */
  function initWebsiteCohorts() {
    const subbar = document.getElementById("nav-subbar");
    const pills = Array.from(document.querySelectorAll(".subnav-pill"));
    if (subbar && pills.length) {
      const sections = pills.map((p) => ({
        id: p.dataset.cohortTarget,
        pill: p,
        sec: document.getElementById(p.dataset.cohortTarget),
        color: p.style.getPropertyValue("--c-accent") || "#2E5E55",
      }));

      function updateCohorts() {
        let current = sections[0];
        sections.forEach((item) => {
          if (item.sec && item.sec.getBoundingClientRect().top <= window.innerHeight * 0.45) {
            current = item;
          }
        });
        pills.forEach((p) => p.classList.toggle("is-active", p === current.pill));
        document.documentElement.style.setProperty("--active-cohort-color", current.color);
      }

      window.addEventListener("scroll", updateCohorts, { passive: true });
      updateCohorts();
    }

    const illus = document.getElementById("hero-illustration");
    if (illus) {
      illus.addEventListener("click", () => {
        const walkers = illus.querySelectorAll(".hero-walker, .hero-unite-spark");
        walkers.forEach((w) => {
          w.style.animation = "none";
          void w.getBoundingClientRect();
          w.style.animation = "";
        });
      });
    }
  }

  initDualArrows();
  initHeroMotion();
  initMarqueeAndShowcaseDynamics();
  initModulesAndCtaMotion();
  initFooterSignatureMotion();
  initWebsiteCohorts();
})();
