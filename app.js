"use strict";
// Runs once the chosen game's data is in (see the end of the file).
function startKnowledgeBase() {
  const K = window.KB;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hex = (n, w) => "0x" + n.toString(16).toUpperCase().padStart(w || 0, "0");
  const STATUS = { V: "verified", P: "probable", H: "hypothesis", U: "unknown" };
  const F = K.funcs;
  const UI = window.UI;
  const picked = $("game").selectedOptions[0];
  const gameId = $("game").value, gameName = picked ? picked.text : gameId;

  // ---- indexes -----------------------------------------------------------------------------
  const byPc = new Map(), byCon = new Map(), byName = new Map(), callers = new Map(),
    conCallers = new Map();
  F.forEach((f, i) => {
    if (f.p) byPc.set(f.p, i);
    if (f.c) byCon.set(f.c, i);
    for (const n of [f.n, f.cn, ...(f.a || [])]) {
      if (n && (!byName.has(n) || f.p)) byName.set(n, i);
    }
    for (const x of f.k || []) (callers.get(x) || callers.set(x, []).get(x)).push(i);
    for (const x of f.ck || []) (conCallers.get(x) || conCallers.set(x, []).get(x)).push(i);
  });
  const structByName = new Map(K.structs.map((s) => [s.n, s]));
  const enumByName = new Map(K.enums.map((e) => [e.n, e]));

  // ---- search ------------------------------------------------------------------------------
  const unnamed = (n) => /^(thunk_)?FUN_|^sub_|^SUB_/.test(n);
  const KINDS = [["all", "All"], ["l", "Library"], ["f", "Functions"], ["u", "Unnamed"], ["s", "Structures"], ["e", "Enums"],
    ["g", "Globals"], ["t", "Script tables"], ["d", "Docs"], ["x", "Source"]];
  let kind = "all";

  const items = [];
  const add = (k, hash, title, sub, text, rank) =>
    items.push({ k, hash, title, sub, key: title.toLowerCase(), text: text.toLowerCase(), rank });
  K.docs.forEach((d) => add("d", "d/" + d.n, d.n, (d.x.match(/^# (.*)/m) || [, ""])[1], d.x, 0));
  F.forEach((f, i) => {
    const where = f.p ? "PC " + hex(f.p, 6) + (f.q ? " · " + f.q + " match" : "") : "console only";
    add(unnamed(f.n) ? "u" : "f", "f/" + i, f.n, where,
      [f.p ? hex(f.p, 6) : "", f.c ? hex(f.c, 8) : "", ...(f.a || []), f.cn || "", ...(f.s || [])]
        .join("\n"), f.p ? (f.q || f.a ? 1 : 2) : 3);
    items[items.length - 1].lib = f.lib;
  });
  K.structs.forEach((s) => add("s", "s/" + s.n, s.n,
    (s.w || s.pz !== undefined ? "PC offsets" : "console only") + (s.z ? " · " + hex(s.z) + " bytes" : ""),
    s.m.map((m) => m[0]).join("\n"), s.w || s.pz !== undefined ? 1 : 3));
  K.enums.forEach((e) => add("e", "e/" + e.n, e.n, e.m.length + " values",
    e.m.map((m) => m[0]).join("\n"), 3));
  K.globals.forEach((g, i) => add("g", "g/" + i, g.n,
    g.src + " · " + (g.p ? hex(g.p, 6) : "console " + hex(g.c, 8)),
    [g.p ? hex(g.p, 6) : hex(g.c, 8), ...(g.a || []), g.t || ""].join("\n"), g.p ? 1 : 3));
  K.scripts.forEach(([name, p, c, pa, ca]) => {
    const i = p >= 0 ? p : c;
    add("t", i >= 0 ? "f/" + i : "t/" + name, name,
      "script built-in" + (pa ? "" : " · console only"),
      [i >= 0 ? F[i].n : "", pa ? hex(pa, 6) : "", ca ? hex(ca, 8) : ""].join("\n"), 2);
  });
  if (K.scripts.length) add("t", "t/", "Script built-ins and field tables", "every row on one page", "netfield method", 1);
  K.sources.forEach((s) => add("x", "x/" + s.n, s.n, "source file", s.x, 4));

  function search(q, only = kind) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (const it of items) {
      if (only === "l" ? !it.lib : only !== "all" && it.k !== only) continue;
      if (!words.length) {
        if (only !== "all" || it.k === "d") out.push([it.rank, it]);
        continue;
      }
      let score = 0, ok = true;
      for (const w of words) {
        if (it.key === w) score += 0;
        else if (it.key.startsWith(w)) score += 10;
        else if (it.key.includes(w)) score += 20;
        else if (it.text.includes(w)) score += 40;
        else { ok = false; break; }
      }
      // a phrase found whole beats words found separately
      if (words.length > 1 && it.text.includes(words.join(" "))) { ok = true; score = it.k === "f" ? 1 : 3; }
      if (ok) out.push([score + it.rank, it]);
    }
    if (words.length) out.sort((a, b) => a[0] - b[0] || a[1].title.length - b[1].title.length);
    return out.map((x) => x[1]);
  }

  // An address or struct+offset goes straight to what holds it.
  function direct(q) {
    let m = q.match(/^\s*([A-Za-z_]\w*)\s*\+\s*(0x[0-9a-f]+|\d+)\s*$/i);
    if (m) {
      const s = structByName.get(m[1]) || structByName.get(m[1] + "_s") ||
        structByName.get(m[1] + "_t");
      if (s) return "s/" + s.n + "/" + Number(m[2]);
    }
    m = q.match(/^\s*(?:0x)?([0-9a-f]{6,8})\s*$/i);
    if (!m) return null;
    const a = parseInt(m[1], 16);
    const g = K.globals.findIndex((x) => x.p === a || x.c === a);
    if (g >= 0) return "g/" + g;
    const side = a >= 0x82000000 ? "c" : "p";
    let best = -1;
    F.forEach((f, i) => {
      if (f[side] && f[side] <= a && (best < 0 || f[side] > F[best][side])) best = i;
    });
    if (best < 0) return null;
    const f = F[best];
    // a function whose size is not known is found by its start only
    const inside = side === "p" || !f.p ? a < f[side] + (f.z || 1) : a === f.c;
    return inside ? "f/" + best : null;
  }

  const titleOf = (to) => {
    const [type, id, off] = to.split("/");
    return type === "f" ? F[+id].n : type === "g" ? K.globals[+id].n : id + " + " + hex(+off);
  };
  // the text with the searched words marked
  function marked(text, words) {
    const low = text.toLowerCase(), ranges = [];
    for (const w of words) {
      for (let at = low.indexOf(w); at >= 0; at = low.indexOf(w, at + w.length)) ranges.push([at, at + w.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    let out = "", done = 0;
    for (const [from, to] of ranges) {
      if (to <= done) continue;
      const start = Math.max(from, done);
      out += esc(text.slice(done, start)) + "<mark>" + esc(text.slice(start, to)) + "</mark>";
      done = to;
    }
    return out + esc(text.slice(done));
  }
  const subtitle = (text, words) => text.split(/(0x[0-9A-F]{6,8})/).map((part, n) =>
    n % 2 ? "<span class='tk-a'>" + marked(part, words) + "</span>" : marked(part, words)).join("");

  let shown = [], cursor = -1;
  function renderList() {
    const q = $("q").value;
    shown = search(q);
    const to = direct(q);
    if (to) shown = [{ hash: to, title: "Go to " + titleOf(to), sub: "press Enter" }, ...shown];
    const max = 300;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    cursor = -1;
    $("q-clear").hidden = !q;
    $("count").textContent = shown.length.toLocaleString() + " results" +
      (shown.length > max ? " (first " + max + ")" : "") +
      (!q && kind === "all" ? " — documentation" : "");
    $("results").innerHTML = shown.slice(0, max).map((it) =>
      '<li><a href="#' + esc(encodeURI(it.hash)) + '" data-h="' + esc(it.hash) + '"><b>' +
      marked(it.title, words) + "</b><small>" + subtitle(it.sub, words) + "</small></a></li>").join("") ||
      "<li class='empty'>Nothing matches" + (q ? " “" + esc(q) + "”" : "") +
      (kind === "all" ? "." : " in this filter. Choose <b>All</b> to search everything.") + "</li>";
    $("nav-scroll").scrollTop = 0;
    renderTree(q);
    mark();
  }
  function mark() {
    const h = decodeURI(location.hash.slice(1));
    for (const a of $("sidebar").querySelectorAll("a[data-h]")) {
      const on = a.dataset.h === h;
      a.classList.toggle("sel", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
  }
  function move(step) {
    const links = $("results").querySelectorAll("a");
    if (!links.length) return;
    cursor = Math.max(0, Math.min(links.length - 1, cursor + step));
    links.forEach((a, n) => a.classList.toggle("cur", n === cursor));
    links[cursor].scrollIntoView({ block: "nearest" });
  }

  // The library's areas as collapsible groups. A group's rows are made when it is first opened.
  let groupsMemo, treeKind;
  const groupsOnce = () => groupsMemo || (groupsMemo = libraryGroups());
  function renderTree(q) {
    const tree = $("tree");
    const wanted = !q && (kind === "all" || kind === "l" || kind === "u");
    tree.hidden = !wanted;
    // above the long flat list when browsing functions, below the documents otherwise
    tree.style.order = kind === "all" ? "" : "-1";
    if (!wanted || treeKind === kind) return;
    treeKind = kind;
    const groups = groupsOnce().filter(([g]) => kind !== "u" || g.startsWith("Unnamed"));
    tree.innerHTML = groups.length ? "<h2>Categories</h2>" : "";
    const open = UI.pref.get("groups", {});
    for (const [name, list] of groups) {
      const d = document.createElement("details");
      d.innerHTML = "<summary>" + esc(name) + "<span>" + list.length.toLocaleString() + "</span></summary>";
      let at = 0, sorted;
      const more = () => {
        sorted = sorted || list.slice().sort((a, b) => F[a].n.localeCompare(F[b].n));
        const button = d.querySelector(".more");
        if (button) button.remove();
        d.insertAdjacentHTML("beforeend", sorted.slice(at, at + 150).map((i) =>
          '<a href="#f/' + i + '" data-h="f/' + i + '" title="' + esc(F[i].n) + '">' + esc(F[i].n) + "</a>").join("") +
          (sorted.length > at + 150 ? "<button type='button' class='more'>Show more</button>" : ""));
        at += 150;
        const next = d.querySelector(".more");
        if (next) next.addEventListener("click", more);
        mark();
      };
      d.addEventListener("toggle", () => {
        if (d.open && !at) more();
        const state = UI.pref.get("groups", {});
        UI.pref.set("groups", { ...state, [name]: d.open });
      });
      if (open[name]) { d.open = true; more(); }
      tree.appendChild(d);
    }
  }

  // ---- code loading and linking --------------------------------------------------------------
  const code = {}, waiting = {};
  window.KBCODE = (name, body) => { code[name] = body; };
  function load(name, dir) {
    if (code[name]) return Promise.resolve(code[name]);
    return waiting[name] || (waiting[name] = new Promise((done) => {
      const s = document.createElement("script");
      s.src = (dir || K.codeDir || "code/") + name + ".js";
      s.onload = () => done(code[name] || {});
      s.onerror = () => done({});
      document.head.appendChild(s);
    }));
  }
  const fetchCode = (prefix, ea) => load(prefix + (ea >>> 16).toString(16).padStart(4, "0"))
    .then((c) => c[ea.toString(16)] || "(not exported)");

  // ---- addresses and highlighting ------------------------------------------------------------
  const globalAt = new Map();
  K.globals.forEach((g, i) => {
    for (const a of [g.p, g.c]) if (a && !globalAt.has(a)) globalAt.set(a, i);
  });
  const pcStarts = F.filter((f) => f.p).map((f) => f.p).sort((a, b) => a - b);
  // the PC function whose body holds the address
  function holding(a) {
    let lo = 0, hi = pcStarts.length - 1, best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (pcStarts[mid] <= a) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (best < 0) return undefined;
    const i = byPc.get(pcStarts[best]);
    return a < F[i].p + F[i].z ? i : undefined;
  }
  const HL = window.createHighlighter({
    address(a, deep) {
      let i = byPc.has(a) ? byPc.get(a) : byCon.get(a);
      if (i !== undefined) return "f/" + i;
      if (globalAt.has(a)) return "g/" + globalAt.get(a);
      i = deep ? holding(a) : undefined;
      return i === undefined ? null : "f/" + i;
    },
    name(w) {
      if (byName.has(w)) return { href: "f/" + byName.get(w), cls: "tk-f" };
      if (structByName.has(w)) return { href: "s/" + w, cls: "tk-t" };
      return enumByName.has(w) ? { href: "e/" + w, cls: "tk-t" } : null;
    },
  });
  const addr = (a, w) => "<span class='tk-a'>" + hex(a, w) + "</span>";
  const num = (n) => "<span class='tk-n'>" + n + "</span>";

  // ---- views ---------------------------------------------------------------------------------
  // A titled, collapsible part of a page. What the reader shuts or opens is remembered by title.
  function sec(title, body, opts = {}) {
    const saved = UI.pref.get("sections", {})[title];
    const open = saved === undefined ? opts.open !== false : saved;
    return "<details class='sec' data-sec=\"" + esc(title) + "\"" + (open ? " open" : "") + "><summary><h2>" +
      esc(title) + "</h2>" + (opts.count ? "<span class='n'>" + opts.count.toLocaleString() + "</span>" : "") +
      "</summary><div class='sec-body'>" + body + "</div></details>";
  }
  const guide = window.createOverlayGuide({ id: gameId, about: K.about });
  // the integration panel: what overlay.js can honestly say, set out like the rest of the page
  function integration(result, extra = "", opts) {
    const body = result.unavailable
      ? "<div class='note'><b>Integration example unavailable.</b> " + prose(result.unavailable) + "</div>"
      : "<ul>" + result.notes.map((n) => "<li>" + prose(n) + "</li>").join("") + "</ul>" +
        result.blocks.map((b) => "<h3>" + esc(b.title) + "</h3><pre data-lang='C++20'>" + HL.code(b.code) + "</pre>").join("");
    return sec("Using in Overlay Projects", body + extra, opts);
  }
  // where else on a function page to look; the excerpts themselves are not repeated
  function references(f) {
    const found = [f.m && "Usage in the SDK", f.o && "Overlay usage (behind its spoiler)",
      f.r && "Worked examples", f.us && "Real usage in the game"].filter(Boolean);
    return found.length ? "<p><small>Reference code on this page: " + found.join(" · ") + ".</small></p>" : "";
  }
  const functionGuide = (f, info) => integration(guide.func(f, info), references(f));
  const link = (i) => '<a href="#f/' + i + '">' + esc(F[i].n) + "</a>";
  function chips(title, list) {
    if (!list || !list.length) return "";
    const body = '<div class="chips mono">' + list.slice(0, 400).map(link).join(" ") + "</div>";
    return sec(title, body, { open: list.length <= 30, count: list.length });
  }
  const docLink = (n) => '<a href="#d/' + encodeURI(n) + '">' + esc(n) + "</a>";
  function mentions(f) {
    const needles = [f.p ? hex(f.p, 6).toLowerCase() : null, f.n.length > 6 ? f.n.toLowerCase() : null,
      ...(f.a || []).map((a) => a.toLowerCase())].filter(Boolean);
    const found = K.docs.filter((d) => {
      const t = d.x.toLowerCase();
      return needles.some((n) => t.includes(n));
    });
    return found.length ? sec("Mentioned in", "<div class='chips'>" +
      found.map((d) => docLink(d.n)).join(" ") + "</div>") : "";
  }

  // ---- library: use cases and examples -------------------------------------------------------
  // `name` in a sentence: links when it is something known
  const prose = (t) => esc(t).replace(/`([^`]+)`/g, (_, n) =>
    "<code>" + HL.code(n, "cpp", true) + "</code>");
  function recipeBlock(n) {
    const r = K.recipes[n];
    const uses = r.uses.map((u) => byName.has(u) ? link(byName.get(u)) : esc(u)).join(" ");
    return "<div class='recipe'><h3>" + esc(r.t) + "</h3><p>" + esc(r.about) + "</p>" +
      (uses ? "<div class='chips mono'>" + uses + "</div>" : "") +
      "<pre>" + HL.code(r.code, "cpp", true) + "</pre></div>";
  }
  function librarySections(f) {
    let h = "";
    if (f.u) h += sec("Use cases", "<table>" + f.u.map(([label, text, doc]) =>
      "<tr><th>" + esc(label) + "</th><td>" + prose(text) +
      (doc && K.docs.some((d) => d.n === doc) ? " <small>(" + docLink(doc) + ")</small>" : "") +
      "</td></tr>").join("") + "</table>");
    if (f.x) h += sec("Call it", "<pre>" + HL.code(f.x) + "</pre>");
    else if (f.cw) h += sec("Call it", "<div class='note'>" + prose(f.cw) + "</div>");
    if (f.d) h += "<div id='info'>loading…</div>";
    h += "<div id='overlay'>" + functionGuide(f) + "</div>";
    if (f.m) h += sec("Usage in the SDK", "<div id='sdkUse'>loading…</div>");
    if (f.o) h += "<details class='spoiler'><summary>Overlay usage — spoiler, click to show</summary>" +
      "<div id='ovUse'>loading…</div></details>";
    if (f.r) h += sec("Worked examples", f.r.map(recipeBlock).join(""));
    if (f.us) h += sec("Real usage in the game", "<div id='sites'>loading…</div>");
    return h;
  }
  // what static analysis says of the function, then where this project's own source uses it
  function fillInfo(f, at, loaded) {
    const part = (f.p >>> 16).toString(16).padStart(4, "0"), key = f.p.toString(16);
    const here = (id) => location.hash === at ? $(id) : null;
    if (f.d) load("n" + part, K.infoDir).then((c) => {
      const el = here("info"), d = c[key];
      if (!el) return;
      if (!d) { el.textContent = ""; return; }
      let h = "<table>";
      const row = (label, html) => { if (html) h += "<tr><th>" + label + "</th><td>" + html + "</td></tr>"; };
      row("Signature", d.sig && "<code>" + HL.code(d.sig) + "</code>");
      row("Returns", d.ret && prose(d.ret));
      row("Calling", d.how && prose(d.how));
      row("Callers", d.seen && esc(d.seen));
      row("Writes globals", d.writes && HL.addresses(esc(d.writes)));
      row("Reads globals", d.reads && HL.addresses(esc(d.reads)));
      h = sec("How it behaves", h + "</table><div class='note'>Worked out from the decompiled code, not seen running. " +
        "Names like <code>param_1</code> are the decompiler's.</div>");
      if (d.args) h += sec("Arguments", "<table><tr><th>as declared</th><th>fixed values callers pass</th></tr>" +
        d.args.map(([a, v]) => "<tr><td class='mono'>" + HL.code(a) + "</td><td class='mono'>" +
          (v ? HL.code(v) : "—") + "</td></tr>").join("") + "</table>");
      if (d.thunk) h += sec("Call skeleton", "<div class='note'>This takes values in registers. " +
        "The skeleton compiles as x86 C++; it has never been run and what each register means is not checked.</div>" +
        "<pre>" + HL.code(d.thunk) + "</pre>");
      el.innerHTML = h;
      loaded(d);
    });
    const excerpts = (list) => list.map(([where, text]) =>
      "<p class='mono'>" + esc(where) + "</p><pre>" + HL.code(text) + "</pre>").join("");
    if (f.m) load("s" + part, K.infoDir).then((c) => {
      const el = here("sdkUse");
      if (el) el.innerHTML = c[key] ? excerpts(c[key]) : "<p>No excerpt available.</p>";
    });
    if (f.o) load("o" + part, K.overlayDir).then((c) => {
      const el = here("ovUse");
      if (el) el.innerHTML = c[key] ? excerpts(c[key]) : "<p>Not included in this copy.</p>";
    });
  }
  function fillSites(f, at) {
    fetchCode(f.p ? "u" : "w", f.p || f.c).then((u) => {
      const el = $("sites");
      if (!el || location.hash !== at) return;
      if (!u.by) { el.textContent = "No caller lines available."; return; }
      let h = "";
      if (u["in"].length) h += "<p>How this function calls labelled ones:</p><pre>" +
        u["in"].map(([c, s]) => HL.code("// " + F[c].n) + "\n" + HL.code(s)).join("\n") + "</pre>";
      h += u.by.map(([c, side, lines]) => "<p>From " + link(c) + " <small>(" +
        (side === "pc" ? "PC, Ghidra" : "console, Hex-Rays") + ")</small></p><pre>" +
        lines.map((s) => HL.code(s)).join("\n") + "</pre>").join("");
      el.innerHTML = h;
    });
  }

  const howToCall = (f) => f.x ? "call example" : !f.p ? "console only"
    : /^(EAX|EDX|Plain)/.test(f.cw || "") ? "verified by hand"
    : /registers/.test(f.cw || "") ? "needs thunk" : "unclear";
  const libraryGroups = () => {
    const groups = new Map();
    F.forEach((f, i) => {
      const anonymous = unnamed(f.n);
      if (!f.lib && !anonymous) return;
      const g = !anonymous ? f.g : f.lib === 2 ? "Unnamed — built on labelled functions" : "Unnamed — everything else";
      (groups.get(g) || groups.set(g, []).get(g)).push(i);
    });
    return [...groups].sort((a, b) => a[0].startsWith("Unnamed") - b[0].startsWith("Unnamed") ||
      a[0].startsWith("Other") - b[0].startsWith("Other") || a[0].localeCompare(b[0]));
  };
  function viewLibrary() {
    const all = F.filter((f) => f.lib && !unnamed(f.n));
    let h = "<h1>Function library</h1><p>" + (K.libraryNote ? esc(K.libraryNote) + "</p>" :
      all.filter((f) => f.lib === 1).length.toLocaleString() + " labelled PC functions and " +
      all.filter((f) => f.lib === 2).length.toLocaleString() + " unnamed ones that call them. " +
      "Each page has use cases, how to call it and where the game calls it. The search box " +
      "filters this list while <b>Library</b> is selected.</p>" +
      "<div class='note'>Names have mixed evidence and nothing has been run in the game. The " +
      "addresses and types are also in " +
      "<a href='#x/sdk/functions/library_mp17.hpp'>library_mp17.hpp</a>.</div>") +
      (K.recipes.length ? "<h2>Worked examples</h2><ul>" + K.recipes.map((r, n) =>
        "<li><a href='#r/" + n + "'>" + esc(r.t) + "</a> — " + esc(r.about) + "</li>").join("") + "</ul>" : "") +
      "<h2>Functions by area</h2>";
    h += libraryGroups().map(([g, list], n) => "<details data-n='" + n + "'><summary>" + esc(g) +
      " (" + list.length.toLocaleString() + ")</summary></details>").join("");
    return h;
  }
  function fillLibrary() {
    const groups = libraryGroups();
    for (const d of $("view").querySelectorAll("details[data-n]")) {
      d.addEventListener("toggle", () => {
        const list = groups[+d.dataset.n][1].slice().sort((a, b) => F[a].n.localeCompare(F[b].n));
        d.insertAdjacentHTML("beforeend", "<table><tr><th>function</th><th>PC</th>" +
          "<th>console</th><th>how to call</th><th>game usage</th></tr>" + list.map((i) => {
            const f = F[i];
            return "<tr><td class='mono'>" + link(i) + "</td><td class='mono'>" +
              (f.p ? addr(f.p, 6) : "—") + "</td><td class='mono'>" +
              (f.c ? addr(f.c, 8) : "—") + "</td><td>" + howToCall(f) + "</td><td>" +
              (f.us ? num(f.us) : "") + "</td></tr>";
          }).join("") + "</table>");
      }, { once: true });
    }
  }

  // functions whose prototype names the structure
  function structUsers(name) {
    const re = new RegExp("\\b" + name.replace(/[^\w]/g, "") + "\\b");
    const out = [];
    F.forEach((f, i) => { if (f.t && re.test(f.t)) out.push(i); });
    return out.sort((a, b) => !F[a].p - !F[b].p || F[a].n.localeCompare(F[b].n));
  }

  function viewFunction(i) {
    const f = F[i];
    if (!f) return "<p>No such function.</p>";
    let h = "<div class='fn-head'><h1>" + esc(f.n) + "</h1><div class='facts'>";
    if (f.p) h += "<span>PC <b class='mono'>" + addr(f.p, 6) + "</b></span>";
    if (f.c) h += "<span>console <b class='mono'>" + addr(f.c, 8) + "</b></span>";
    if (f.z) h += "<span>size <b>" + f.z + "</b></span>";
    if (f.g && !unnamed(f.n)) h += "<span>category <b>" + esc(f.g) + "</b></span>";
    if (f.q) h += "<span class='tag " + f.q + "' title='" + esc(K.match || "How sure the PC/console pairing is") + "'>" +
      f.q + " match · " + esc(f.v) + "</span>";
    if (f.tc) h += "<div class='note'>The prototype below is CoD4's console one for the function this was matched to.</div>";
    h += "</div><div class='actions'><button type='button' data-copy='name'>Copy name</button>" +
      (f.p || f.c ? "<button type='button' data-copy='address'>Copy address</button>" : "") +
      "<button type='button' data-copy='signature'" + (f.t ? "" : " hidden") + ">Copy signature</button>" +
      "<button type='button' data-copy='link'>Copy page link</button></div></div>";
    if (f.own) h += "<div class='note'>The SDK's own PC analysis gave it the same name.</div>";
    if (f.a) h += "<div class='facts'><span>also called <b class='mono'>" +
      f.a.map(esc).join(", ") + "</b></span></div>";
    if (f.q === "low") h += "<div class='note warn'>Weak match: the console name “" + esc(f.cn) +
      "” may be wrong.</div>";
    if (f.note) h += "<div class='note'>Checked: " + esc(f.note) + ".</div>";
    if (!f.p) h += "<div class='note warn'>No PC counterpart found. It may be inlined there.</div>";
    if (f.t) h += sec("Prototype", "<pre>" + HL.code(f.t) + "</pre>" +
      (f.p && !f.tc ? "<div class='note'>Prototype from the console build. The PC build can pass " +
        "arguments differently: go by “Call it” below.</div>" : ""));
    h += librarySections(f);
    h += "<div class='cols'>";
    if (f.h & 1) h += sec("PC · Ghidra", "<pre id='pcCode'>loading…</pre>");
    if (f.h & 4) h += sec("Console · Hex-Rays", "<pre id='conCode'>loading…</pre>");
    h += "</div>";
    if (f.h & 2) h += "<details class='sec' id='asm'><summary><h2>PC disassembly</h2></summary>" +
      "<div class='sec-body'><pre data-lang='x86 asm'></pre></div></details>";
    h += chips("Called by (PC)", callers.get(i)) + chips("Calls (PC)", f.k);
    if (!f.p) h += chips("Called by (console)", conCallers.get(i)) + chips("Calls (console)", f.ck);
    if (f.s && f.s.length) h += sec("Strings", "<pre data-lang='strings'>" +
      f.s.map((s) => "<span class='tk-s'>" + esc(JSON.stringify(s)) + "</span>").join("\n") + "</pre>",
      { count: f.s.length });
    return h + mentions(f);
  }
  function fillFunction(i) {
    const f = F[i];
    const at = location.hash;
    let info;
    current = { name: f.n, address: f.p ? hex(f.p, 6) : f.c ? hex(f.c, 8) : "", signature: f.t || "" };
    inspectFunction(i);
    if (f.us) fillSites(f, at);
    if (f.p) fillInfo(f, at, (d) => {
      info = d;
      $("overlay").innerHTML = functionGuide(f, d);
      if (!current.signature && d.sig) {
        current.signature = d.sig;
        $("view").querySelector("[data-copy=signature]").hidden = false;
      }
      inspectFunction(i, info);
    });
    const put = (id) => (text) => {
      const el = $(id);
      if (el && location.hash === at) el.innerHTML = HL.code(text);
    };
    if (f.h & 1) fetchCode("p", f.p).then(put("pcCode"));
    if (f.h & 4) fetchCode("c", f.c).then(put("conCode"));
    if (f.h & 2) $("asm").addEventListener("toggle", () => {
      fetchCode("a", f.p).then((t) => { $("asm").querySelector("pre").innerHTML = HL.code(t, "asm"); });
    }, { once: true });
  }

  // ---- inspector, breadcrumbs, status --------------------------------------------------------
  // what the copy buttons on a function page hand out
  let current = {};
  const facts = (rows) => {
    const body = rows.filter(([, v]) => v).map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");
    return body ? "<dl>" + body + "</dl>" : "";
  };
  const linkList = (list) => !list || !list.length ? "" : "<ul class='mono'>" +
    list.slice(0, 25).map((i) => "<li>" + link(i) + "</li>").join("") + "</ul>" +
    (list.length > 25 ? "<div class='more'>and " + (list.length - 25).toLocaleString() + " more on the page</div>" : "");
  function inspect(groups) {
    const saved = UI.pref.get("sections", {});
    $("inspector").innerHTML = [...groups, ["On this page", "<ul class='outline'></ul>"]]
      .filter(([, body]) => body).map(([title, body]) =>
        "<details data-sec=\"ins:" + esc(title) + "\"" + (saved["ins:" + title] === false ? "" : " open") +
        "><summary>" + esc(title) + "</summary><div class='body'>" + body + "</div></details>").join("");
    outline();
  }
  const headings = () => [...$("view").querySelectorAll("h2, details.spoiler > summary")];
  function outline() {
    const list = $("inspector").querySelector(".outline");
    if (!list) return;
    const found = headings();
    list.innerHTML = found.map((h, n) => "<li><button type='button' data-n='" + n + "'>" +
      esc(h.tagName === "SUMMARY" ? "Overlay usage (spoiler)" : h.textContent) + "</button></li>").join("");
    list.closest("details").hidden = !found.length;
  }
  function inspectFunction(i, d = {}) {
    const f = F[i];
    inspect([
      ["Function", facts([
        ["PC address", f.p && "<span class='mono'>" + addr(f.p, 6) + "</span>"],
        ["Console address", f.c && "<span class='mono'>" + addr(f.c, 8) + "</span>"],
        ["Size", f.z && String(f.z)],
        ["Category", f.g && !unnamed(f.n) && esc(f.g)],
        ["Also called", f.a && "<span class='mono'>" + f.a.map(esc).join(", ") + "</span>"],
      ])],
      ["Confidence", facts([
        ["Match", f.q && "<span class='" + f.q + "'>" + esc(f.q) + "</span> · " + esc(f.v)],
        ["Console name", f.cn && "<span class='mono'>" + esc(f.cn) + "</span>"],
        ["Checked", f.note && esc(f.note)],
        ["Own analysis", f.own && "Gave it the same name"],
      ])],
      ["Signature", facts([
        ["Decompiled", d.sig && "<code>" + HL.code(d.sig) + "</code>"],
        ["Console prototype", f.t && "<code>" + HL.code(f.t) + "</code>"],
        ["Returns", d.ret && prose(d.ret)],
        ["Calling convention and registers", d.how && prose(d.how)],
      ])],
      ["Parameters", d.args && "<ul class='mono'>" +
        d.args.map(([a]) => "<li>" + HL.code(a) + "</li>").join("") + "</ul>"],
      ["Called by", linkList(callers.get(i) || (f.p ? null : conCallers.get(i)))],
      ["Calls", linkList(f.p ? f.k : f.ck)],
    ]);
  }
  const kindLabel = Object.fromEntries(KINDS);
  // the trail above the page, the status bar and the tab's title
  function locate(type, rest) {
    const trail = [["#", gameName]];
    let here = "";
    const f = type === "f" && F[+rest[0]];
    if (f) {
      const anonymous = unnamed(f.n);
      trail.push(f.lib ? ["#l", "Library"] : [null, anonymous ? kindLabel.u : kindLabel.f]);
      if (f.g && !anonymous) trail.push([null, f.g]);
      here = f.n;
    } else if (type === "s") { trail.push([null, kindLabel.s]); here = rest[0]; }
    else if (type === "e") { trail.push([null, kindLabel.e]); here = rest[0]; }
    else if (type === "g") { trail.push([null, kindLabel.g]); here = (K.globals[+rest[0]] || {}).n; }
    else if (type === "t") here = kindLabel.t;
    else if (type === "l") here = "Function library";
    else if (type === "r") { trail.push(["#l", "Library"]); here = (K.recipes[+rest[0]] || {}).t; }
    else if (type === "d") { trail.push([null, kindLabel.d]); here = rest.join("/"); }
    else if (type === "x") { trail.push([null, kindLabel.x]); here = rest.join("/"); }
    else here = "Home";
    here = here || "Not found";
    $("crumbs").innerHTML = trail.map(([href, text]) => (href ? "<a href='" + href + "'>" + esc(text) + "</a>"
      : "<span>" + esc(text) + "</span>") + "<span aria-hidden='true'>›</span>").join("") +
      "<span class='here' aria-current='page'>" + esc(here) + "</span><span class='spacer'></span>" +
      ($("view").querySelector("details.sec") ? "<button type='button' data-all='1'>Expand all</button>" +
        "<button type='button' data-all=''>Collapse all</button>" : "");
    $("st-page").textContent = here;
    document.title = here + " — " + gameName;
  }

  const typeCell = (t) => HL.code(t.replace(/\$[0-9A-F]{32}/g, "(unnamed)"));
  function viewStruct(name, at) {
    const s = structByName.get(name);
    if (!s) return "<p>No such structure.</p>";
    if (s.w) return viewLayout(s, at);
    const pc = s.pz !== undefined;
    let h = "<h1>" + esc(s.n) + "</h1><div class='facts'><span>console size <b>" + hex(s.z) +
      "</b></span>" + (s.pz ? "<span>PC size <b>" + hex(s.pz) + "</b></span>" : "") + "</div>";
    h += pc ? "<div class='note'><span class='V'>verified</span>: offset established on the PC · " +
      "<span class='P'>probable</span>: between two anchors that moved equally · " +
      "<span class='H'>hypothesis</span>: outside the anchors · " +
      "<span class='U'>unknown</span>: the layout changed here</div>"
      : "<div class='note'>Console layout only. Offsets have not been related to the PC.</div>";
    h += chips("Functions that take it", structUsers(s.n));
    const cooked = K.recipes.map((r, n) => [r, n]).filter(([r]) =>
      new RegExp("\\b" + s.n + "\\b").test(r.code));
    if (cooked.length) h += "<p>Used in the examples: " + cooked.map(([r, n]) =>
      "<a href='#r/" + n + "'>" + esc(r.t) + "</a>").join(", ") + "</p>";
    h += "<div id='overlay'>" + integration(guide.struct(s), "", { open: false }) + "</div>";
    h += "<div class='tools'><input id='mf' placeholder='filter members or offset'>" +
      (pc ? "<select id='ms'><option value=''>every status</option><option value='V'>verified</option>" +
        "<option value='VP'>verified + probable</option></select>" : "") + "</div>";
    h += "<table><thead><tr>" + (pc ? "<th>PC</th>" : "") + "<th>console</th><th>member</th>" +
      "<th>type</th>" + (pc ? "<th>status</th>" : "") + "</tr></thead><tbody id='rows'></tbody></table>";
    return h;
  }
  function fillStruct(name, at) {
    const s = structByName.get(name);
    if (!s || s.w) return;
    const pc = s.pz !== undefined;
    // the deepest member starting at or before the offset asked for
    let target = -1, best = -1;
    if (at !== undefined) {
      s.m.forEach((m, i) => {
        const off = pc ? m[3] : m[2];
        if (off !== null && off <= at && off >= best) { best = off; target = i; }
      });
    }
    const draw = () => {
      const q = ($("mf").value || "").toLowerCase();
      const st = pc ? $("ms").value : "";
      let rows = "";
      s.m.forEach((m, i) => {
        const [n, type, con, off, status] = m;
        if (st && !st.includes(status)) return;
        if (q && !(n.toLowerCase().includes(q) || type.toLowerCase().includes(q) ||
          hex(con).toLowerCase() === q || (pc && off !== null && hex(off).toLowerCase() === q))) return;
        const depth = n.split(".").length - 1;
        rows += "<tr" + (i === target ? " class='hit' id='hit'" : "") + ">" +
          (pc ? "<td class='mono'>" + (off === null ? "?" : num(hex(off))) + "</td>" : "") +
          "<td class='mono'>" + num(hex(con)) + "</td>" +
          "<td class='mono' style='padding-left:" + (9 + depth * 16) + "px'>" + esc(n) + "</td>" +
          "<td class='mono'>" + typeCell(type) + "</td>" +
          (pc ? "<td class='" + status + "'>" + STATUS[status] + "</td>" : "") + "</tr>";
      });
      $("rows").innerHTML = rows;
    };
    $("mf").addEventListener("input", draw);
    if (pc) $("ms").addEventListener("change", draw);
    draw();
    if ($("hit")) $("hit").scrollIntoView({ block: "center" });
  }

  // a layout known only in part: offsets on the PC, each with how it is known
  const KNOWN = { L: ["V", "in game"], C: ["P", "from code"], M: ["H", "matched"], T: ["V", "field table"] };
  function viewLayout(s) {
    return "<h1>" + esc(s.n) + "</h1>" + (s.z ? "<div class='facts'><span>size <b>" + hex(s.z) + "</b></span></div>" : "") +
      "<div class='note'>Only the members found so far.</div>" +
      "<div id='overlay'>" + integration(guide.struct(s), "", { open: false }) + "</div><table><thead><tr><th>offset</th><th>member</th>" +
      "<th>note</th><th>known</th></tr></thead><tbody>" + s.m.map(([n, note, off, grade]) => {
        const [cls, text] = KNOWN[grade] || ["U", "?"];
        return "<tr><td class='mono'>" + num(hex(off)) + "</td><td class='mono'>" + esc(n) + "</td><td>" +
          esc(note) + "</td><td class='" + cls + "'>" + text + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function viewEnum(name) {
    const e = enumByName.get(name);
    if (!e) return "<p>No such enum.</p>";
    return "<h1>" + esc(e.n) + "</h1><div class='note'>From the console build.</div>" +
      "<table><thead><tr><th>value</th><th>name</th></tr></thead><tbody>" +
      e.m.map(([n, v]) => "<tr><td class='mono'>" + num(v) + "</td><td class='mono'>" + esc(n) +
        "</td></tr>").join("") + "</tbody></table>";
  }
  function viewGlobal(i) {
    const g = K.globals[i];
    if (!g) return "<p>No such global.</p>";
    let h = "<h1>" + esc(g.n) + "</h1><div class='facts'><span>source <b>" + g.src + "</b></span>" +
      (g.p ? "<span>PC <b class='mono'>" + addr(g.p, 6) + "</b></span>" : "") +
      (g.c ? "<span>console <b class='mono'>" + addr(g.c, 8) + "</b></span>" : "") + "</div>";
    if (g.a && g.a.length) h += "<p>Also called <code>" + g.a.map(esc).join(", ") + "</code></p>";
    if (g.t) h += "<pre>" + HL.code(g.t) + "</pre>";
    const needle = g.p ? hex(g.p, 6).toLowerCase() : g.n.toLowerCase();
    const found = K.docs.filter((d) => d.x.toLowerCase().includes(needle));
    if (found.length) h += "<h3>Mentioned in</h3>" + found.map((d) => docLink(d.n)).join(" ");
    return h + "<div id='overlay'>" + integration(guide.global(g)) + "</div>";
  }

  function viewTables(wanted) {
    const cell = (i, a, w) => i >= 0 ? link(i) : a ? addr(a, w) : "—";
    let h = "<h1>Script built-ins</h1><table><thead><tr><th>script name</th><th>PC</th>" +
      "<th>console</th></tr></thead><tbody>" + K.scripts.map(([n, p, c, pa, ca]) =>
        "<tr" + (n === wanted ? " class='hit' id='hit'" : "") + "><td class='mono'>" + esc(n) +
        "</td><td class='mono'>" + cell(p, pa, 6) + "</td><td class='mono'>" + cell(c, ca, 8) +
        "</td></tr>").join("") + "</tbody></table>";
    h += "<h2>Field tables in the PC build</h2>" + K.netfields.map((t) =>
      "<details><summary>" + HL.addresses(t.va) + " — " + t.rows.length + " fields: " +
      esc(t.rows.slice(0, 4).map((r) => r[0]).join(", ")) + "</summary><table><tr><th>offset</th>" +
      "<th>field</th></tr>" + t.rows.slice().sort((a, b) => a[1] - b[1]).map(([n, o]) =>
        "<tr><td class='mono'>" + num(hex(o)) + "</td><td class='mono'>" + esc(n) + "</td></tr>")
        .join("") + "</table></details>").join("");
    return h;
  }

  function markdown(src) {
    const inline = (t) => {
      const spans = [];  // code spans are set aside so the other rules leave them alone
      const rest = t.replace(/`([^`]+)`/g, (_, c) => "\u0001" + (spans.push(c) - 1) + "\u0001");
      return esc(rest)
        .replace(/(?<![\w#\/])0x[0-9A-Fa-f]{6,8}\b/g, (a) => HL.addresses(a))
        .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
          const file = url.split("/").pop();
          if (K.docs.some((d) => d.n === file)) return '<a href="#d/' + file + '">' + label + "</a>";
          const source = K.sources.find((s) => s.n.endsWith(file));
          return source ? '<a href="#x/' + source.n + '">' + label + "</a>" : label;
        })
        .replace(/\u0001(\d+)\u0001/g, (_, n) => "<code>" + HL.code(spans[n], "cpp", true) + "</code>");
    };
    const lines = src.replace(/\r/g, "").split("\n");
    let h = "", i = 0;
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if (l.startsWith("```")) {
        const lang = /^```(cpp|c|c\+\+)\b/.test(l) ? "cpp" : "plain";
        const block = [];
        for (i++; i < lines.length && !lines[i].startsWith("```"); i++) block.push(lines[i]);
        i++;
        h += "<pre data-lang='" + (lang === "cpp" ? "C++" : "text") + "'>" +
          HL.code(block.join("\n"), lang, true) + "</pre>";
      } else if ((m = l.match(/^(#{1,4}) (.*)/))) {
        h += "<h" + m[1].length + ">" + inline(m[2]) + "</h" + m[1].length + ">";
        i++;
      } else if (l.startsWith("|")) {
        const rows = [];
        for (; i < lines.length && lines[i].startsWith("|"); i++) rows.push(lines[i]);
        h += "<table>" + rows.filter((r) => !/^\|[\s\-:|]+\|$/.test(r)).map((r, n) =>
          "<tr>" + r.slice(1, -1).split("|").map((c) =>
            (n ? "<td>" : "<th>") + inline(c.trim()) + (n ? "</td>" : "</th>")).join("") +
          "</tr>").join("") + "</table>";
      } else if (/^\s*([-*]|\d+\.) /.test(l)) {
        const tag = /^\s*\d/.test(l) ? "ol" : "ul";
        const list = [];
        for (; i < lines.length && /^\s*([-*]|\d+\.) |^\s{2,}\S/.test(lines[i]); i++) {
          const item = lines[i].match(/^\s*(?:[-*]|\d+\.) (.*)/);
          if (item) list.push(item[1]);
          else list[list.length - 1] += " " + lines[i].trim();
        }
        h += "<" + tag + ">" + list.map((x) => "<li>" + inline(x) + "</li>").join("") +
          "</" + tag + ">";
      } else if (!l.trim()) {
        i++;
      } else {
        const para = [];
        for (; i < lines.length && lines[i].trim() && !/^(#|\||```|\s*[-*] |\s*\d+\. )/.test(lines[i]); i++)
          para.push(lines[i]);
        if (!para.length) para.push(lines[i++]);
        h += "<p>" + inline(para.join(" ")) + "</p>";
      }
    }
    return h;
  }

  function home() {
    if (K.about) return "<h1>" + esc(K.title) + "</h1><div class='facts'><span>built <b>" + K.generated +
      "</b></span></div><p>" + esc(K.about) + "</p><table><tr><th>Contents</th><th>Count</th></tr>" +
      [["Functions", F.length], ["… in the library", F.filter((f) => f.lib).length],
        ["Structures", K.structs.length], ["Globals", K.globals.length], ["Script built-ins", K.scripts.length]]
        .map(([n, c]) => "<tr><td>" + n + "</td><td>" + c.toLocaleString() + "</td></tr>").join("") +
      "</table><h2>Documentation</h2><ul>" + K.docs.map((d) => "<li>" + docLink(d.n) + " — " +
        esc((d.x.match(/^# (.*)/m) || [, ""])[1]) + "</li>").join("") + "</ul>";
    const pc = F.filter((f) => f.p);
    const graded = (q) => pc.filter((f) => f.q === q).length.toLocaleString();
    return "<h1>CoD4 SDK knowledge base</h1><div class='facts'><span>built <b>" + K.generated +
      "</b></span></div>" +
      "<p>Everything from the SDK, the PC analysis of <code>iw3mp-17.exe</code> and the console " +
      "database in one place. Nothing here has been verified in the running game.</p>" +
      "<table><tr><th>Contents</th><th>Count</th></tr>" +
      "<tr><td>PC functions</td><td>" + pc.length.toLocaleString() + "</td></tr>" +
      "<tr><td>… paired with a console function</td><td><span class='checked'>" + graded("checked") +
      " checked</span> · <span class='high'>" + graded("high") + " high</span> · <span class='medium'>" +
      graded("medium") + " medium</span> · <span class='low'>" + graded("low") + " low</span></td></tr>" +
      "<tr><td>Console-only functions</td><td>" + (F.length - pc.length).toLocaleString() + "</td></tr>" +
      "<tr><td>Structures / with PC offsets</td><td>" + K.structs.length.toLocaleString() + " / " +
      K.structs.filter((s) => s.pz !== undefined).length + "</td></tr>" +
      "<tr><td>Enums</td><td>" + K.enums.length.toLocaleString() + "</td></tr>" +
      "<tr><td>Script built-ins</td><td>" + K.scripts.length + "</td></tr></table>" +
      "<h2>Try</h2><ul><li><a href='#l'>Function library</a> with worked examples</li>" +
      "<li><a href='#s/gentity_s'>gentity_s</a>, the server entity</li>" +
      "<li>Type <code>gentity_s+0x1A0</code> to see which member is at an offset</li>" +
      "<li>Type a PC address such as <code>0x4C6E50</code> to open the function holding it</li>" +
      "<li>Type a string from the game, such as <code>entity is not a grenade</code></li></ul>" +
      "<h2>Documentation</h2><ul>" + K.docs.map((d) => "<li>" + docLink(d.n) + " — " +
        esc((d.x.match(/^# (.*)/m) || [, ""])[1]) + "</li>").join("") + "</ul>";
  }

  // what the inspector says of a page that is not a function
  function inspectPage(type, rest) {
    const s = type === "s" && structByName.get(rest[0]);
    const e = type === "e" && enumByName.get(rest[0]);
    const g = type === "g" && K.globals[+rest[0]];
    if (s) inspect([["Structure", facts([["Size", s.z && hex(s.z)], ["PC size", s.pz && hex(s.pz)],
      ["Members", s.m.length.toLocaleString()]])]]);
    else if (e) inspect([["Enum", facts([["Values", e.m.length.toLocaleString()]])]]);
    else if (g) inspect([["Global", facts([
      ["PC address", g.p && "<span class='mono'>" + addr(g.p, 6) + "</span>"],
      ["Console address", g.c && "<span class='mono'>" + addr(g.c, 8) + "</span>"],
      ["Source", esc(g.src)]])]]);
    else inspect([]);
  }

  function route() {
    const [type, ...rest] = decodeURI(location.hash.slice(1)).split("/");
    const view = $("view");
    view.scrollTop = 0;
    current = {};
    if (type === "f") {
      view.innerHTML = viewFunction(+rest[0]);
      if (F[+rest[0]]) fillFunction(+rest[0]);
    } else if (type === "s") {
      view.innerHTML = viewStruct(rest[0]);
      fillStruct(rest[0], rest[1] === undefined ? undefined : +rest[1]);
    } else if (type === "t") {
      view.innerHTML = viewTables(rest[0]);
      if ($("hit")) $("hit").scrollIntoView({ block: "center" });
    } else if (type === "l") {
      view.innerHTML = viewLibrary();
      fillLibrary();
    } else if (type === "r") {
      view.innerHTML = K.recipes[+rest[0]] ? recipeBlock(+rest[0]) +
        "<p><a href='#l'>All examples</a></p>" : "<p>No such example.</p>";
    } else if (type === "e") view.innerHTML = viewEnum(rest[0]);
    else if (type === "g") view.innerHTML = viewGlobal(+rest[0]);
    else if (type === "d") {
      const d = K.docs.find((x) => x.n === rest.join("/"));
      view.innerHTML = d ? markdown(d.x) : "<p>No such document.</p>";
    } else if (type === "x") {
      const s = K.sources.find((x) => x.n === rest.join("/"));
      view.innerHTML = s ? "<h1>" + esc(s.n) + "</h1><pre data-lang='" +
        (s.n.endsWith(".py") ? "Python" : "C++") + "'>" + HL.code(s.x, s.n.endsWith(".py") ? "py" : "cpp", true) + "</pre>"
        : "<p>No such file.</p>";
    } else view.innerHTML = home();
    if (!(type === "f" && F[+rest[0]])) inspectPage(type, rest);
    locate(type, rest);
    mark();
  }

  // ---- wiring --------------------------------------------------------------------------------
  const has = (k) => k === "all" || (k === "l" ? items.some((it) => it.lib) :
    k === "t" ? K.scripts.length > 0 : items.some((it) => it.k === k));
  $("kinds").innerHTML = KINDS.filter(([k]) => has(k)).map(([k, label]) =>
    "<button data-k='" + k + "'" + (k === kind ? " class='on'" : "") + ">" + label + "</button>").join("");
  $("kinds").addEventListener("click", (e) => {
    if (!e.target.dataset.k) return;
    kind = e.target.dataset.k;
    for (const b of $("kinds").children) b.classList.toggle("on", b === e.target);
    if (kind === "l") location.hash = "l";
    renderList();
  });
  let timer;
  const searchNow = () => { clearTimeout(timer); renderList(); };
  $("q").addEventListener("input", () => {
    // the results are in the navigation panel, so bring it out
    if ($("q").value && document.documentElement.classList.contains("hide-sidebar")) UI.toggle("sidebar", true);
    clearTimeout(timer);
    timer = setTimeout(renderList, 150);
  });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Escape" && $("q").value) {
      e.preventDefault();
      e.stopPropagation();
      $("q").value = "";
      searchNow();
    } else if (e.key === "Enter") {
      const picked = cursor >= 0 && shown[cursor];
      if (!picked) searchNow();
      const to = picked ? picked.hash : direct($("q").value) || (shown[0] && shown[0].hash);
      if (to) { location.hash = to; UI.closeDrawers(); }
    }
  });
  $("q-clear").addEventListener("click", () => {
    $("q").value = "";
    searchNow();
    $("q").focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !UI.paletteOpen() && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      $("q").select();
    }
  });
  $("sidebar").addEventListener("click", (e) => { if (e.target.closest("a")) UI.closeDrawers(); });

  // shutting and opening sections is remembered, by their titles
  const remember = (title, open) => UI.pref.set("sections", { ...UI.pref.get("sections", {}), [title]: open });
  for (const id of ["view", "inspector"]) {
    $(id).addEventListener("click", (e) => {
      const summary = e.target.closest("summary");
      const d = summary && summary.parentElement;
      if (d && d.dataset.sec) remember(d.dataset.sec, !d.open);
    });
  }
  $("view").addEventListener("click", (e) => {
    const button = e.target.closest("button[data-copy]");
    if (!button) return;
    const what = button.dataset.copy;
    const page = location.href.split(/[?#]/)[0] + "?game=" + encodeURIComponent(gameId) + location.hash;
    UI.copy(what === "link" ? page : current[what], what === "link" ? "page link" : what);
  });
  $("crumbs").addEventListener("click", (e) => {
    const all = e.target.dataset.all;
    if (all === undefined) return;
    for (const d of $("view").querySelectorAll("details.sec")) d.open = !!all;
  });
  $("inspector").addEventListener("click", (e) => {
    const n = e.target.dataset.n;
    const h = n !== undefined && headings()[+n];
    if (!h) return;
    const d = h.closest("details");
    if (d && !d.classList.contains("spoiler")) d.open = true;
    UI.closeDrawers();
    h.scrollIntoView({ block: "start" });
  });
  // sections that load later join the outline
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; outline(); });
  }).observe($("view"), { childList: true, subtree: true });

  // ---- command palette -----------------------------------------------------------------------
  UI.setPaletteSource((q, shell) => {
    const go = (hash) => () => { location.hash = hash; };
    const commands = [
      ...shell,
      { title: "Go home", sub: "", run: go("") },
      { title: "Open function library", sub: "", run: go("l") },
      ...(K.scripts.length ? [{ title: "Open script tables", sub: "", run: go("t/") }] : []),
      ...[...$("game").options].filter((o) => o.value !== gameId).map((o) => ({
        title: "Switch game: " + o.text, sub: "",
        run: () => { $("game").value = o.value; $("game").dispatchEvent(new Event("change")); },
      })),
      { title: "Search functions and everything else", sub: "/", run: () => { UI.toggle("sidebar", true); $("q").select(); } },
    ];
    if (!q) return commands;
    const words = q.toLowerCase().split(/\s+/);
    const to = direct(q);
    return [
      ...(to ? [{ title: "Go to " + titleOf(to), sub: "address", run: go(to) }] : []),
      ...commands.filter((c) => words.every((w) => c.title.toLowerCase().includes(w))),
      ...search(q, "all").slice(0, 40).map((it) => ({ title: it.title, sub: it.sub, run: go(it.hash) })),
    ];
  });

  window.addEventListener("hashchange", route);
  $("st-game").textContent = gameName;
  $("st-data").textContent = F.length.toLocaleString() + " functions · built " + K.generated;
  renderList();
  route();
}

// The games the knowledge base covers are listed in games.js. The one shown is ?game=<id>, or
// the one last picked. Changing it reloads the page with that game's data alone.
(function () {
  const games = window.KB_GAMES || [{ id: "cod4", name: "Call of Duty 4", data: "data.js" }];
  const remembered = () => { try { return localStorage.getItem("kb-game"); } catch (e) { return null; } };
  const wanted = new URLSearchParams(location.search).get("game") || remembered();
  const game = games.find((g) => g.id === wanted) || games[0];
  const pick = document.getElementById("game");
  for (const g of games) pick.add(new Option(g.name, g.id, false, g === game));
  pick.addEventListener("change", () => {
    try { localStorage.setItem("kb-game", pick.value); } catch (e) { /* private windows */ }
    location.href = location.pathname + "?game=" + encodeURIComponent(pick.value);
  });
  const data = document.createElement("script");
  data.src = game.data;
  data.onload = startKnowledgeBase;
  data.onerror = () => {
    document.getElementById("view").textContent = game.data + " is missing. Run: python scripts\\build_kb.py";
  };
  document.head.appendChild(data);
})();
