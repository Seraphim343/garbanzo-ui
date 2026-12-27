"use strict";
// The application shell: theme, side panels, code blocks, copying and the command palette.
// Nothing here reads the knowledge base; app.js hands over what these parts need.
(function () {
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);

  // ---- preferences ---------------------------------------------------------------------------
  // localStorage can be missing or throw (private windows, some file:// setups)
  const memory = {};
  const pref = {
    get(key, fallback) {
      if (key in memory) return memory[key];
      try {
        const v = localStorage.getItem("kb-ui-" + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      memory[key] = value;
      try { localStorage.setItem("kb-ui-" + key, JSON.stringify(value)); } catch (e) { /* kept for this page */ }
    },
  };

  const icon = (d) => '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="' + d + '"/></svg>';
  const ICONS = {
    sidebar: icon("M2 3h12v10H2zM6 3v10"),
    inspector: icon("M2 3h12v10H2zM10 3v10"),
    clear: icon("M4 4l8 8M12 4l-8 8"),
    dark: icon("M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z"),
    light: icon("M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM8 1.5v1.7M8 12.8v1.7M1.5 8h1.7M12.8 8h1.7M3.4 3.4l1.2 1.2M11.4 11.4l1.2 1.2M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2"),
    system: icon("M2 3h12v8H2zM6 14h4M8 11v3"),
  };

  // ---- theme ---------------------------------------------------------------------------------
  // A theme is a block of custom properties in style.css; add its name here to offer it.
  const THEMES = ["dark", "light", "system"];
  const preferLight = window.matchMedia("(prefers-color-scheme: light)");
  const theme = () => (THEMES.includes(pref.get("theme")) ? pref.get("theme") : "dark");
  function applyTheme() {
    const t = theme();
    root.dataset.theme = t === "system" ? (preferLight.matches ? "light" : "dark") : t;
    const b = $("toggle-theme");
    if (b) {
      b.innerHTML = ICONS[t];
      b.title = "Theme: " + t + " (click to change)";
      b.setAttribute("aria-label", b.title);
    }
  }
  function setTheme(t) { pref.set("theme", t); applyTheme(); }
  applyTheme();   // before the page is drawn
  preferLight.addEventListener("change", applyTheme);

  // ---- short messages ------------------------------------------------------------------------
  let messageTimer;
  function say(text) {
    const el = $("st-msg");
    if (!el) return;
    el.textContent = text;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { el.textContent = ""; }, 2500);
  }

  // ---- copying -------------------------------------------------------------------------------
  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    const back = document.activeElement;
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    area.remove();
    if (back) back.focus();
    return ok;
  }
  function copy(text, what) {
    const done = (ok) => say(ok ? "Copied " + what : "Could not copy " + what);
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => done(true), () => done(fallbackCopy(text)));
    } else done(fallbackCopy(text));
  }

  // ---- code blocks ---------------------------------------------------------------------------
  // Each <pre> gets a header (language, line numbers, copy). The <pre> itself is left as the
  // highlighter wrote it, so its text stays exactly as it was; the numbers live beside it.
  const lineCount = (text) => text.replace(/\n$/, "").split("\n").length;
  function number(box) {
    const pre = box.querySelector("pre"), gutter = box.querySelector(".gutter");
    const n = lineCount(pre.textContent);
    if (+gutter.dataset.n === n) return;
    gutter.dataset.n = n;
    gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n");
    box.classList.toggle("one-line", n < 2);
  }
  function decorate(container) {
    for (const pre of container.querySelectorAll("pre:not([data-boxed])")) {
      pre.dataset.boxed = "1";
      const box = document.createElement("div");
      box.className = "codeblock";
      box.innerHTML = '<div class="codehead"><span class="lang"></span>' +
        '<button type="button" data-act="lines" title="Show or hide line numbers">Lines</button>' +
        '<button type="button" data-act="copy-code">Copy</button></div>' +
        '<div class="codebody" tabindex="0"><div class="gutter" aria-hidden="true"></div></div>';
      box.querySelector(".lang").textContent = pre.dataset.lang || "C++";
      pre.replaceWith(box);
      box.querySelector(".codebody").appendChild(pre);
      number(box);
    }
    // blocks filled after they were boxed (listings that were still loading)
    for (const box of container.querySelectorAll(".codeblock")) number(box);
  }
  function setLineNumbers(on) {
    pref.set("lines", on);
    root.classList.toggle("no-lines", !on);
  }
  root.classList.toggle("no-lines", !pref.get("lines", true));

  // ---- side panels ---------------------------------------------------------------------------
  const PANELS = {
    sidebar: { cls: "sidebar", narrow: 760, min: 220, max: 640, fallback: 320, dir: 1 },
    inspector: { cls: "inspector", narrow: 1100, min: 220, max: 560, fallback: 290, dir: -1 },
  };
  const narrow = (name) => window.matchMedia("(max-width: " + PANELS[name].narrow + "px)").matches;
  // On a small screen a panel is a drawer: shut unless opened, and not remembered.
  const drawers = { sidebar: false, inspector: false };
  const isOpen = (name) => (narrow(name) ? drawers[name] : pref.get(name + "-open", true));
  function applyPanels() {
    for (const name in PANELS) {
      const open = isOpen(name);
      root.classList.toggle("hide-" + name, !open);
      root.classList.toggle("drawer-" + name, narrow(name) && open);
      $("toggle-" + name).setAttribute("aria-expanded", String(open));
    }
  }
  function toggle(name, open) {
    const next = open === undefined ? !isOpen(name) : open;
    if (narrow(name)) {
      drawers.sidebar = drawers.inspector = false;
      drawers[name] = next;
    } else pref.set(name + "-open", next);
    applyPanels();
  }
  function closeDrawers() {
    if (!drawers.sidebar && !drawers.inspector) return false;
    drawers.sidebar = drawers.inspector = false;
    applyPanels();
    return true;
  }

  function resizer(name) {
    const p = PANELS[name], handle = $("resize-" + name);
    const limit = (w) => Math.round(Math.max(p.min, Math.min(w, p.max, window.innerWidth * 0.45)));
    const set = (w, keep) => {
      const width = limit(w);
      root.style.setProperty("--" + name + "-width", width + "px");
      handle.setAttribute("aria-valuenow", width);
      if (keep) pref.set(name + "-width", width);
    };
    handle.setAttribute("aria-valuemin", p.min);
    handle.setAttribute("aria-valuemax", p.max);
    set(pref.get(name + "-width", p.fallback));
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const from = e.clientX, start = $(name).getBoundingClientRect().width;
      const move = (ev) => set(start + p.dir * (ev.clientX - from));
      const up = () => {
        handle.removeEventListener("pointermove", move);
        root.classList.remove("resizing");
        set($(name).getBoundingClientRect().width, true);
      };
      root.classList.add("resizing");
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up, { once: true });
      handle.addEventListener("pointercancel", up, { once: true });
    });
    handle.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      set($(name).getBoundingClientRect().width + step * p.dir * (e.shiftKey ? 64 : 16), true);
    });
    handle.addEventListener("dblclick", () => set(p.fallback, true));
  }

  // ---- command palette -----------------------------------------------------------------------
  // app.js supplies the entries: source(query) -> [{ title, sub, run }]
  let source = () => [], entries = [], active = 0, opener = null;
  const shellCommands = () => [
    { title: "Toggle navigation", sub: "Ctrl+B", run: () => toggle("sidebar") },
    { title: "Toggle inspector", sub: "Ctrl+I", run: () => toggle("inspector") },
    ...THEMES.map((t) => ({ title: "Theme: " + t, sub: theme() === t ? "current" : "", run: () => setTheme(t) })),
    { title: "Toggle code line numbers", sub: "", run: () => setLineNumbers(!pref.get("lines", true)) },
  ];
  function drawPalette() {
    const q = $("palette-q").value.trim();
    entries = source(q, shellCommands()).slice(0, 60);
    active = 0;
    const list = $("palette-list");
    list.textContent = "";
    entries.forEach((entry, i) => {
      const li = document.createElement("li");
      li.id = "pal-" + i;
      li.setAttribute("role", "option");
      li.dataset.i = i;
      const title = document.createElement("b"), sub = document.createElement("small");
      title.textContent = entry.title;
      sub.textContent = entry.sub || "";
      li.append(title, sub);
      list.appendChild(li);
    });
    if (!entries.length) list.innerHTML = '<li class="empty">Nothing matches.</li>';
    point(0);
  }
  function point(i) {
    const items = $("palette-list").querySelectorAll("[role=option]");
    if (!items.length) return $("palette-q").removeAttribute("aria-activedescendant");
    active = (i + items.length) % items.length;
    items.forEach((li, n) => li.setAttribute("aria-selected", String(n === active)));
    items[active].scrollIntoView({ block: "nearest" });
    $("palette-q").setAttribute("aria-activedescendant", items[active].id);
  }
  function openPalette() {
    closeDrawers();
    opener = document.activeElement;
    $("palette").hidden = false;
    $("palette-q").value = "";
    drawPalette();
    $("palette-q").focus();
  }
  function closePalette() {
    if ($("palette").hidden) return;
    $("palette").hidden = true;
    if (opener && opener.focus) opener.focus();
  }
  function choose(i) {
    const entry = entries[i];
    if (!entry) return;
    closePalette();
    entry.run();
  }

  // ---- wiring --------------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    applyTheme();
    $("toggle-sidebar").innerHTML = ICONS.sidebar;
    $("toggle-inspector").innerHTML = ICONS.inspector;
    $("q-clear").innerHTML = ICONS.clear;
    $("toggle-theme").addEventListener("click", () =>
      setTheme(THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length]));
    for (const name in PANELS) {
      $("toggle-" + name).addEventListener("click", () => toggle(name));
      resizer(name);
    }
    applyPanels();
    window.addEventListener("resize", applyPanels);
    window.addEventListener("hashchange", closeDrawers);
    $("scrim").addEventListener("click", closeDrawers);
    // the hash routes pages, so the skip link cannot be an anchor
    $("skip").addEventListener("click", () => $("view").focus());

    // code blocks appear whenever a page or a listing is drawn
    const view = $("view");
    new MutationObserver(() => decorate(view)).observe(view, { childList: true, subtree: true });
    view.addEventListener("click", (e) => {
      const button = e.target.closest("button[data-act]");
      if (!button) return;
      if (button.dataset.act === "lines") setLineNumbers(!pref.get("lines", true));
      else if (button.dataset.act === "copy-code") {
        copy(button.closest(".codeblock").querySelector("pre").textContent, "code");
      }
    });

    $("open-palette").addEventListener("click", openPalette);
    $("palette-q").addEventListener("input", drawPalette);
    $("palette").addEventListener("click", (e) => {
      const li = e.target.closest("[role=option]");
      if (li) choose(+li.dataset.i);
      else if (e.target === $("palette")) closePalette();
    });
    $("palette").addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") point(active + 1);
      else if (e.key === "ArrowUp") point(active - 1);
      else if (e.key === "Enter") choose(active);
      else if (e.key !== "Tab") return;   // the box is the only stop while the dialog is open
      e.preventDefault();
    });

    document.addEventListener("keydown", (e) => {
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        if ($("palette").hidden) openPalette(); else closePalette();
      } else if (mod && (key === "b" || key === "i")) {
        e.preventDefault();
        toggle(key === "b" ? "sidebar" : "inspector");
      } else if (e.key === "Escape") {
        if (!$("palette").hidden) closePalette();
        else closeDrawers();
      }
    });
  });

  window.UI = {
    pref, copy, say, toggle, closeDrawers,
    setPaletteSource(fn) { source = fn; },
    paletteOpen: () => !$("palette").hidden,
  };
})();
