// DevSim Global Accessible Custom Dropdown Enhancer
window.DevSimDropdown = (function () {
  let openState = null;
  let observerStarted = false;

  const CHEVRON_SVG = '<svg class="ds-dd-chev" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CHECK_SVG = '<svg class="ds-dd-check" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function closeOpen(restoreFocus) {
    if (!openState) return;
    const { trigger, menu, wrap, select } = openState;
    wrap.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
    if (menu.parentNode) menu.parentNode.removeChild(menu);
    if (restoreFocus && trigger.isConnected) trigger.focus();
    openState = null;
    if (select && select._dsWrap) select._dsWrap.classList.remove("is-open");
  }

  function detectVariant(select) {
    if (select.closest(".cl2-shell")) return "ide";
    if (select.closest(".ws-header")) return "dark-pill";
    if (select.classList.contains("auth-select")) return "auth";
    return "light";
  }

  function syncTrigger(select, trigger) {
    const opt = select.options[select.selectedIndex] || select.options[0];
    const labelEl = trigger.querySelector(".ds-dd-label");
    if (labelEl) labelEl.textContent = opt ? opt.textContent : "";
    trigger.disabled = !!select.disabled;
    trigger.classList.toggle("is-disabled", !!select.disabled);
    if (select.getAttribute("aria-label")) {
      trigger.setAttribute("aria-label", select.getAttribute("aria-label"));
    }
    if (select.title) trigger.title = select.title;
  }

  function positionMenu(trigger, menu) {
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minW = Math.max(rect.width, 130);
    menu.style.minWidth = `${Math.round(minW)}px`;
    menu.style.maxWidth = `${Math.min(340, vw - 16)}px`;
    const estH = Math.min(260, menu.scrollHeight || 220);
    const openUp = rect.bottom + estH + 10 > vh && rect.top > estH + 10;
    const top = openUp ? Math.max(8, rect.top - estH - 6) : Math.min(vh - estH - 8, rect.bottom + 6);
    const left = Math.max(8, Math.min(rect.left, vw - minW - 8));
    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.classList.toggle("is-up", openUp);
  }

  function openDropdown(select, wrap, trigger) {
    if (select.disabled) return;
    if (openState && openState.select === select) {
      closeOpen(true);
      return;
    }
    closeOpen(false);

    const variant = detectVariant(select);
    const ideShell = select.closest(".cl2-shell");
    const ideTheme = ideShell ? (ideShell.getAttribute("data-ide-theme") || "devsim-dark") : "";

    const menu = document.createElement("div");
    menu.className = `ds-dd-menu ds-dd-variant-${variant}`;
    menu.setAttribute("role", "listbox");
    if (ideTheme) menu.setAttribute("data-ide-theme", ideTheme);

    const opts = Array.from(select.options);
    let activeIdx = Math.max(0, select.selectedIndex);

    opts.forEach((opt, idx) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "ds-dd-option" + (idx === select.selectedIndex ? " is-selected" : "");
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", idx === select.selectedIndex ? "true" : "false");
      item.disabled = !!opt.disabled;

      const txt = document.createElement("span");
      txt.className = "ds-dd-opt-text";
      txt.textContent = opt.textContent;
      item.appendChild(txt);

      if (idx === select.selectedIndex) {
        const chk = document.createElement("span");
        chk.innerHTML = CHECK_SVG;
        item.appendChild(chk.firstChild);
      }

      item.addEventListener("click", (e) => {
        e.stopPropagation();
        if (opt.disabled) return;
        select.selectedIndex = idx;
        select.value = opt.value;
        syncTrigger(select, trigger);
        closeOpen(true);
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      menu.appendChild(item);
    });

    document.body.appendChild(menu);
    positionMenu(trigger, menu);
    wrap.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");
    openState = { select, wrap, trigger, menu, activeIdx };

    const selBtn = menu.querySelectorAll(".ds-dd-option")[activeIdx];
    if (selBtn) selBtn.scrollIntoView({ block: "nearest" });
  }

  function enhanceSelect(select) {
    if (!select || select.dataset.dsEnhanced === "1" || select.multiple || select.size > 1) return;
    if (select.closest(".ds-dd-ignore")) return;
    select.dataset.dsEnhanced = "1";

    const variant = detectVariant(select);
    const isSm = select.classList.contains("cl2-select-sm");
    const isFull = variant === "auth" || (select.style && select.style.width === "100%");

    const wrap = document.createElement("div");
    wrap.className = `ds-dd ds-dd-variant-${variant}${isSm ? " is-sm" : ""}${isFull ? " is-full" : ""}`;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "ds-dd-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `<span class="ds-dd-label"></span>${CHEVRON_SVG}`;

    select.classList.add("ds-dd-native");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    wrap.appendChild(trigger);
    select._dsWrap = wrap;
    select._dsTrigger = trigger;

    syncTrigger(select, trigger);

    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDropdown(select, wrap, trigger);
    });

    trigger.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!openState || openState.select !== select) {
          openDropdown(select, wrap, trigger);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const items = Array.from(openState.menu.querySelectorAll(".ds-dd-option:not(:disabled)"));
          if (!items.length) return;
          const dir = e.key === "ArrowDown" ? 1 : -1;
          openState.activeIdx = (openState.activeIdx + dir + items.length) % items.length;
          items.forEach((b, i) => b.classList.toggle("is-focused", i === openState.activeIdx));
          items[openState.activeIdx].scrollIntoView({ block: "nearest" });
        } else if (e.key === "Enter") {
          const items = Array.from(openState.menu.querySelectorAll(".ds-dd-option:not(:disabled)"));
          if (items[openState.activeIdx]) items[openState.activeIdx].click();
        }
      } else if (e.key === "Escape") {
        closeOpen(true);
      }
    });

    select.addEventListener("change", () => syncTrigger(select, trigger));
    const optObserver = new MutationObserver(() => syncTrigger(select, trigger));
    optObserver.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  }

  function enhanceAll(root = document) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("select:not([data-ds-enhanced='1'])").forEach(enhanceSelect);
  }

  function init() {
    enhanceAll(document);
    if (observerStarted) return;
    observerStarted = true;

    document.addEventListener("click", (e) => {
      if (!openState) return;
      if (!openState.menu.contains(e.target) && !openState.trigger.contains(e.target)) {
        closeOpen(false);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && openState) closeOpen(true);
    });
    window.addEventListener("resize", () => closeOpen(false));
    window.addEventListener("scroll", (e) => {
      if (openState && e.target !== openState.menu) closeOpen(false);
    }, true);

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.tagName === "SELECT") enhanceSelect(node);
          else if (node.querySelectorAll) enhanceAll(node);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return { enhanceAll, close: () => closeOpen(false) };
})();
