/**
 * browser-sweep.js — zero-dependency multi-viewport DOM layout & anti-slop sweeper.
 * Runs in browser DevTools, Playwright/Puppeteer, or headless CDP via `layoutSweep`.
 */
(() => {
  const DEFAULT_WIDTHS = [390, 768, 1024, 1280, 1440, 1920];
  const DEFAULT_SCALES = [1, 1.15];
  const SETTLE_MS = 1200;
  const RESIZE_MS = 200;
  const ANIM_MAX_MS = 2000;
  const ANIM_STABLE_MS = 300;
  const MAX_SETTLE_MS = 4000;
  const TIMEOUT_MS = 25000;
  const SLACK = 8;

  const RULES = [
    "h-scroll",
    "text-cut",
    "broken-word",
    "select-text-cut",
    "input-placeholder-cut",
    "squeezed-text",
    "pill-multiline",
    "orphan-grid-slot",
    "phone-toolbar-orphan-wrap",
    "phone-card-action-crowding",
    "phone-floating-right-row",
    "title-twice",
    "header-overflow",
    "table-cell-squeezed",
    "chrome-above-fold",
    "stacked-tab-tiers",
    "rainbow-border-cards",
    "card-in-card",
    "kpi-row-misaligned",
    "kpi-orphan-wrap",
    "empty-shell",
    "top-gap",
  ];

  const REPLACED = new Set(["IMG", "SVG", "CANVAS", "INPUT", "SELECT", "TEXTAREA", "VIDEO", "IFRAME", "BUTTON"]);
  const SKIP_CARD_TAGS = new Set([
    "BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "NAV", "HEADER", "ASIDE",
  ]);
  const ACCENT_BORDER_L_RE =
    /\bborder-l-(primary|secondary|tertiary|success|warning|error|info|emerald|blue|amber|purple|rose|indigo|teal|cyan|orange|sky|fuchsia|red|green|yellow|violet|pink)(?:-\d{2,3})?\b/;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const px = (v) => parseFloat(v) || 0;
  const collapseText = (t) => (t ?? "").replace(/\s+/g, " ").trim();
  const norm = (t) => collapseText(t).toLowerCase();
  const transparent = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(c);

  // Use getBoundingClientRect() rather than input.clientWidth (Chrome 158+ subtracts padding differently).
  const contentWidth = (el, st) =>
    el.getBoundingClientRect().width -
    px(st.borderLeftWidth) -
    px(st.borderRightWidth) -
    px(st.paddingLeft) -
    px(st.paddingRight);

  function minWidth(win, n) {
    return win.matchMedia(`(min-width: ${n}px)`).matches;
  }

  function maxWidth(win, n) {
    return win.matchMedia(`(max-width: ${n}px)`).matches;
  }

  function lineCount(range) {
    const tops = [];
    for (const r of range.getClientRects()) {
      if (r.width > 0.5 && r.height > 0.5 && !tops.some((t) => Math.abs(t - r.top) <= 2)) {
        tops.push(r.top);
      }
    }
    return tops.length;
  }

  function visible(win, el) {
    if (!el || el.nodeType !== 1) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const st = win.getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0" && st.position !== "fixed";
  }

  function shown(win, el) {
    if (!el || el.nodeType !== 1) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const st = win.getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
  }

  function isRendered(win, el, stopAt) {
    for (let a = el; a; a = a.parentElement) {
      const st = win.getComputedStyle(a);
      if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
      const r = a.getBoundingClientRect();
      if (
        (st.overflow === "hidden" || st.overflow === "clip" || st.overflowX === "hidden" || st.overflowX === "clip") &&
        (r.width <= 2 || r.height <= 2)
      ) {
        return false;
      }
      if (a === stopAt) break;
    }
    return true;
  }

  // Stop traversal at `root` so fixed outer app shells do not mask fixed overlays inside `root`.
  function inFixed(win, el, root) {
    for (let a = el; a && a !== root; a = a.parentElement) {
      if (win.getComputedStyle(a).position === "fixed") return true;
    }
    return false;
  }

  function isContent(win, el) {
    const st = win.getComputedStyle(el);
    if (st.position === "absolute") return false;
    const leaf =
      REPLACED.has(el.tagName.toUpperCase()) ||
      [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
    const boxed = !transparent(st.backgroundColor) || px(st.borderTopWidth) > 0 || st.boxShadow !== "none";
    return leaf || boxed;
  }

  function firstContent(win, root, skip) {
    let best = null;
    let top = Infinity;
    const pageWrapper = root.querySelector("[data-page-variant]");
    for (const el of root.querySelectorAll("*")) {
      if (
        el.hasAttribute("data-page-variant") ||
        (pageWrapper && el.contains(pageWrapper)) ||
        skip?.(el) ||
        !visible(win, el) ||
        !isContent(win, el)
      ) {
        continue;
      }
      const t = el.getBoundingClientRect().top;
      if (t < top && !inFixed(win, el, root)) {
        top = t;
        best = el;
      }
    }
    return best;
  }

  function explainedOffset(win, el, boundary) {
    let sum = 0;
    for (let a = el; a && a !== boundary; a = a.parentElement) {
      const st = win.getComputedStyle(a);
      sum += px(st.marginTop);
      if (a !== el) sum += px(st.paddingTop) + px(st.borderTopWidth);
    }
    return sum;
  }

  function measureElementTextLines(win, doc, el) {
    const walker = doc.createTreeWalker(el, win.NodeFilter.SHOW_TEXT);
    const tokens = [];
    let tn;
    while ((tn = walker.nextNode())) {
      const text = tn.textContent || "";
      if (!text.trim()) continue;
      let m;
      const re = /\S+/g;
      while ((m = re.exec(text))) {
        const range = doc.createRange();
        range.setStart(tn, m.index);
        range.setEnd(tn, m.index + m[0].length);
        const rects = [...range.getClientRects()].filter((cr) => cr.width > 0.5 && cr.height > 0.5);
        if (rects.length > 0) {
          tokens.push({ top: rects[0].top, bottom: rects[0].bottom, word: m[0] });
        }
      }
    }
    if (tokens.length === 0) return [];
    tokens.sort((a, b) => (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
    const lines = [];
    for (const tok of tokens) {
      const last = lines[lines.length - 1];
      const overlaps = last && Math.min(tok.bottom, last.bottom) - Math.max(tok.top, last.top) > 2;
      if (!overlaps) {
        lines.push({ top: tok.top, bottom: tok.bottom, words: [tok.word] });
      } else {
        last.top = Math.min(last.top, tok.top);
        last.bottom = Math.max(last.bottom, tok.bottom);
        last.words.push(tok.word);
      }
    }
    return lines.map((line) => ({ top: line.top, words: line.words, text: line.words.join(" ") }));
  }

  function matchesCanvasException(route, canvasRoutes) {
    if (!Array.isArray(canvasRoutes) || canvasRoutes.length === 0) return false;
    return canvasRoutes.some((entry) => {
      if (entry instanceof RegExp) return entry.test(route);
      if (entry && typeof entry === "object" && typeof entry.regex === "string") {
        return new RegExp(entry.regex, entry.flags || "").test(route);
      }
      if (typeof entry === "string") return route === entry || route.startsWith(entry);
      return false;
    });
  }

  async function rendering(win = window) {
    const doc = win.document;
    if (doc.visibilityState !== "visible") return false;
    return Promise.race([
      new Promise((resolve) => win.requestAnimationFrame(() => resolve(true))),
      sleep(1000).then(() => false),
    ]);
  }

  async function settleAnimations(win, maxMs = ANIM_MAX_MS) {
    const finite = () =>
      (win.document.getAnimations?.() ?? []).filter((a) => {
        try {
          return (
            a.playState !== "finished" &&
            a.playState !== "idle" &&
            a.effect !== null &&
            a.effect.getComputedTiming().endTime !== Infinity
          );
        } catch {
          return false;
        }
      });
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      const running = finite();
      if (running.length === 0) return true;
      await Promise.race([Promise.allSettled(running.map((a) => a.finished)), sleep(150)]);
    }
    for (const a of finite()) {
      try {
        a.finish();
      } catch {
        // Ignore unfinishable animations
      }
    }
    return false;
  }

  async function layoutStable(win, holdMs = ANIM_STABLE_MS, maxMs = MAX_SETTLE_MS) {
    const snap = () => {
      const root = win.document.querySelector("main") || win.document.body;
      if (!root) return "no-root";
      const r = root.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height, win.document.documentElement.scrollWidth].map(Math.round).join(",");
    };
    const deadline = Date.now() + maxMs;
    let last = snap();
    let since = Date.now();
    while (Date.now() < deadline) {
      await sleep(100);
      const now = snap();
      if (now !== last) {
        last = now;
        since = Date.now();
      } else if (Date.now() - since >= holdMs) {
        return true;
      }
    }
    return false;
  }

  function measure(win, route = "/", options = {}) {
    const doc = win.document;
    const sel = options.selectors ?? {};
    const width = options.width ?? win.innerWidth;
    const scale = options.scale ?? (parseFloat(win.getComputedStyle(doc.documentElement).fontSize) / 16 || 1);
    const tabletMin = options.tabletMin ?? 768;
    const phoneMax = options.phoneMax ?? 430;
    const maxChrome = options.maxChromeAboveFold ?? 220;
    const isCanvas = matchesCanvasException(route, options.canvasRoutes);

    const tablet = minWidth(win, tabletMin);
    const desktop = minWidth(win, 1024);
    const wide = minWidth(win, 1280);
    const phone = maxWidth(win, phoneMax);

    const skip = new Set(options.skipRules ?? []);
    const only = Array.isArray(options.onlyRules) && options.onlyRules.length > 0 ? new Set(options.onlyRules) : null;
    const errors = [];
    const push = (rule, detail) => {
      if (skip.has(rule)) return;
      if (only && !only.has(rule)) return;
      errors.push({ route, width, scale, rule, detail });
    };

    const mainEl = (sel.main && doc.querySelector(sel.main)) || doc.querySelector("main");
    const root = mainEl || doc.body;
    if (!root) {
      push("empty-shell", "Missing <main> or <body> root element");
      return { errors };
    }
    root.scrollTop = 0;

    // Identify outer top shell header (outside <main>, or top <header> in body when no <main> exists).
    const allHeaders = [...doc.querySelectorAll(sel.header || "header")].filter(
      (h) => shown(win, h) && isRendered(win, h, doc.body) && !h.closest('[role="dialog"], [data-sweep-ignore]'),
    );
    const outerHeader = allHeaders.find((h) => (mainEl ? !mainEl.contains(h) : h.getBoundingClientRect().top <= 80)) ?? null;

    const inChromeOrIgnored = (el) =>
      Boolean(el.closest("aside, nav, [data-sweep-ignore], [role='dialog']")) ||
      (outerHeader ? outerHeader.contains(el) : false) ||
      inFixed(win, el, root);

    // 1. h-scroll
    const docEl = doc.documentElement;
    if (docEl.scrollWidth > docEl.clientWidth + 1 || root.scrollWidth > root.clientWidth + 1) {
      push("h-scroll", `scrollWidth ${Math.max(docEl.scrollWidth, root.scrollWidth)}px > clientWidth ${root.clientWidth}px`);
    }

    // 2. header-overflow
    for (const h of allHeaders) {
      const hRect = h.getBoundingClientRect();
      if (hRect.height < 2) continue;
      for (const el of h.querySelectorAll("*")) {
        if (!shown(win, el) || !isRendered(win, el, h) || el.closest(".sr-only, [data-sweep-ignore]")) continue;
        const st = win.getComputedStyle(el);
        if ((st.overflowX === "auto" || st.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) {
          push("header-overflow", `Header action slot overflows (${el.scrollWidth}px > ${el.clientWidth}px)`);
          break;
        }
        const r = el.getBoundingClientRect();
        if (r.right > hRect.right + 1.5 || r.bottom > hRect.bottom + 1.5 || r.left < hRect.left - 1.5) {
          const tag = el.tagName.toLowerCase();
          const label = collapseText(el.getAttribute("aria-label") || el.textContent).slice(0, 32);
          push("header-overflow", `<${tag}> "${label}" protrudes outside <header> bounds`);
          break;
        }
      }
    }

    // 3. title-twice
    const visibleH1s = [...doc.querySelectorAll("h1")].filter(
      (h) => shown(win, h) && isRendered(win, h, doc.body) && !h.closest(".sr-only, [role='dialog'], [data-sweep-ignore]") && norm(h.textContent),
    );
    const primaryTitle = norm(visibleH1s[0]?.textContent || doc.querySelector("h1")?.textContent);
    const titleCandidates = new Set(visibleH1s);
    if (primaryTitle) {
      for (const el of doc.querySelectorAll("h1, h2, h3, p, div, span")) {
        if (!shown(win, el) || !isRendered(win, el, doc.body)) continue;
        if (el.closest(".sr-only, [role='dialog'], [data-sweep-ignore], nav[aria-label*='breadcrumb' i]")) continue;
        if (el.children.length > 0 || norm(el.textContent) !== primaryTitle) continue;
        if (px(win.getComputedStyle(el).fontSize) >= 18) titleCandidates.add(el);
      }
    }
    const outerTitles = [...titleCandidates].filter((el) => ![...titleCandidates].some((o) => o !== el && o.contains(el)));
    if (outerTitles.length > 1) {
      push("title-twice", `Page title "${primaryTitle.slice(0, 28)}" appears ${outerTitles.length} times at heading size`);
    }

    // 4. text-cut
    const cutHits = [...root.querySelectorAll("*")].filter((el) => {
      if (el === root || el.hasAttribute("data-page-variant") || el.closest("[data-sweep-ignore], [role='dialog']")) return false;
      if (el.clientWidth <= 1 || !el.textContent.trim() || el.scrollWidth <= el.clientWidth + 1) return false;
      const st = win.getComputedStyle(el);
      if (st.textOverflow === "ellipsis" && st.whiteSpace === "nowrap" && el.closest('[role="grid"] [role="gridcell"][title]')) {
        return false;
      }
      return (st.overflowX === "hidden" || st.overflowX === "clip") && visible(win, el) && isRendered(win, el, root);
    });
    if (cutHits.length > 0) {
      const sample = cutHits.slice(0, 2).map((el) => `<${el.tagName.toLowerCase()}> "${collapseText(el.textContent).slice(0, 28)}"`).join(", ");
      push("text-cut", `${cutHits.length} clipped text element(s): ${sample}`);
    }

    // 5. broken-word
    const brokenHits = [];
    const wordWalker = doc.createTreeWalker(root, win.NodeFilter.SHOW_TEXT);
    for (let node = wordWalker.nextNode(); node && brokenHits.length < 3; node = wordWalker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !node.textContent.trim() || parent.closest("[data-sweep-ignore], [role='dialog']")) continue;
      const st = win.getComputedStyle(parent);
      if (st.overflowWrap === "normal" && st.wordBreak === "normal" && st.lineBreak !== "anywhere") continue;
      const fullRange = doc.createRange();
      fullRange.selectNodeContents(node);
      if (lineCount(fullRange) < 2) continue;
      for (const match of node.textContent.matchAll(/\S+/g)) {
        const word = match[0].normalize("NFC");
        if (!/^[\p{L}\p{M}\p{N}]{2,12}$/u.test(word)) continue;
        fullRange.setStart(node, match.index);
        fullRange.setEnd(node, match.index + match[0].length);
        const lines = lineCount(fullRange);
        if (lines >= 2 && isRendered(win, parent, root)) {
          brokenHits.push(`"${word}" split across ${lines} lines`);
          break;
        }
      }
    }
    if (brokenHits.length > 0) {
      push("broken-word", brokenHits.join("; "));
    }

    // 6. select-text-cut & 7. input-placeholder-cut
    const ctx2d = doc.createElement("canvas").getContext("2d");
    if (ctx2d) {
      for (const selEl of root.querySelectorAll("select")) {
        if (inChromeOrIgnored(selEl) || selEl.multiple || !visible(win, selEl) || !isRendered(win, selEl, root)) continue;
        const opt = selEl.selectedOptions?.[0] ?? selEl.options?.[selEl.selectedIndex];
        const label = collapseText(opt?.textContent || "");
        if (!label) continue;
        const st = win.getComputedStyle(selEl);
        ctx2d.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
        const textW = ctx2d.measureText(label).width;
        const appearance = st.appearance || st.webkitAppearance || "";
        const arrowReserve = appearance === "none" ? 0 : 28;
        const avail = contentWidth(selEl, st) - arrowReserve;
        if (textW > avail + 4) {
          push("select-text-cut", `Selected option "${label.slice(0, 28)}" (${textW.toFixed(0)}px > ${avail.toFixed(0)}px)`);
          break;
        }
      }

      for (const inp of root.querySelectorAll("input")) {
        if (inChromeOrIgnored(inp) || !visible(win, inp) || !isRendered(win, inp, root)) continue;
        if (["checkbox", "radio", "hidden", "range", "color", "date", "time", "file"].includes(inp.type)) continue;
        const ph = (inp.getAttribute("placeholder") || "").trim();
        if (!ph) continue;
        const st = win.getComputedStyle(inp);
        ctx2d.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
        const textW = ctx2d.measureText(ph).width;
        const avail = contentWidth(inp, st);
        if (textW > avail + 4) {
          push("input-placeholder-cut", `Placeholder "${ph.slice(0, 28)}" (${textW.toFixed(0)}px > ${avail.toFixed(0)}px)`);
          break;
        }
      }
    }

    // 8. squeezed-text (<=500px)
    if (root.clientWidth <= 500) {
      const squeezedHits = [];
      const seenRows = new Set();
      for (const el of root.querySelectorAll("p, div, span, h2, h3, h4")) {
        if (inChromeOrIgnored(el) || el.closest("table, td, th, button, select, input, pre, code")) continue;
        if (!visible(win, el) || !isRendered(win, el, root)) continue;
        const text = collapseText(el.textContent);
        if (text.length < 28) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.width >= 155) continue;

        let flexRow = null;
        let flexItem = el;
        let probe = el;
        for (let d = 0; d < 3 && probe?.parentElement && probe.parentElement !== root; d += 1) {
          const parent = probe.parentElement;
          const pst = win.getComputedStyle(parent);
          if ((pst.display === "flex" || pst.display === "inline-flex") && pst.flexDirection === "row") {
            if (parent.getBoundingClientRect().width >= 260) {
              flexRow = parent;
              flexItem = probe;
            }
            break;
          }
          probe = parent;
        }
        if (!flexRow || seenRows.has(flexRow)) continue;

        const itemRect = flexItem.getBoundingClientRect();
        const siblings = [...flexRow.children].filter((c) => {
          if (!visible(win, c) || !isRendered(win, c, flexRow)) return false;
          const cr = c.getBoundingClientRect();
          return Math.min(cr.bottom, itemRect.bottom) > Math.max(cr.top, itemRect.top) + 2;
        });
        if (siblings.length < 2) continue;

        const st = win.getComputedStyle(el);
        const fs = parseFloat(st.fontSize) || 12;
        const rawLh = parseFloat(st.lineHeight);
        const lh = Number.isFinite(rawLh) && rawLh > 0 ? rawLh : fs * 1.3;
        const lines = rect.height / lh;
        if (lines >= 4.2) {
          seenRows.add(flexRow);
          squeezedHits.push(`"${text.slice(0, 28)}…" (${rect.width.toFixed(0)}px x ${lines.toFixed(1)} lines)`);
        }
      }
      if (squeezedHits.length > 0) {
        push("squeezed-text", squeezedHits.slice(0, 2).join("; "));
      }
    }

    // 9. pill-multiline
    const pillHits = [];
    for (const el of root.querySelectorAll("span, div, a, button")) {
      if (inChromeOrIgnored(el) || el.closest("table, td, th") || !visible(win, el) || !isRendered(win, el, root)) continue;
      const st = win.getComputedStyle(el);
      if (px(st.borderTopLeftRadius) < 8) continue;
      const hasBox = !transparent(st.backgroundColor) || (px(st.borderTopWidth) > 0 && !transparent(st.borderTopColor));
      if (!hasBox || (parseFloat(st.fontSize) || 14) > 13.5) continue;
      if ([...el.children].some((c) => ["block", "flex", "grid", "table"].includes(win.getComputedStyle(c).display))) continue;
      const text = collapseText(el.textContent);
      if (text.length < 2 || text.length > 22) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.width >= 120) continue;

      const lines = measureElementTextLines(win, doc, el);
      if (lines.length >= 2) {
        pillHits.push({ el, detail: `"${text}" (${lines.length} lines, ${rect.width.toFixed(0)}px)` });
      }
    }
    const pillLeaves = pillHits.filter((h) => !pillHits.some((o) => o.el !== h.el && h.el.contains(o.el)));
    if (pillLeaves.length > 0) {
      push("pill-multiline", pillLeaves.slice(0, 2).map((h) => h.detail).join("; "));
    }

    // 10. orphan-grid-slot (<=500px)
    if (root.clientWidth <= 500) {
      for (const el of root.querySelectorAll("*")) {
        if (inChromeOrIgnored(el) || !visible(win, el) || !isRendered(win, el, root)) continue;
        const st = win.getComputedStyle(el);
        if (st.display !== "grid" && st.display !== "inline-grid") continue;
        const gr = el.getBoundingClientRect();
        if (gr.width < 260) continue;
        const cols = st.gridTemplateColumns.trim().split(/\s+/).filter(Boolean);
        if (cols.length !== 2) continue;
        const kids = [...el.children].filter((k) => visible(win, k) && isRendered(win, k, el));
        if (kids.length !== 3 && kids.length !== 5) continue;
        const rects = kids.map((k) => k.getBoundingClientRect());
        const last = rects[rects.length - 1];
        const prev = rects[rects.length - 2];
        if (last.width >= gr.width * 0.65) continue;
        if (last.top < prev.top + prev.height * 0.5) continue;
        if (Math.max(...rects.map((r) => r.height)) > 165) continue;
        push("orphan-grid-slot", `2-col grid has ${kids.length} cards, leaving trailing slot empty`);
        break;
      }
    }

    // 11, 12, 13. Phone rules (<=phoneMax)
    if (phone) {
      const isInteractive = (c) =>
        ["BUTTON", "A", "INPUT", "SELECT"].includes(c.tagName) ||
        c.getAttribute("role") === "button" ||
        c.getAttribute("role") === "tablist" ||
        Boolean(c.querySelector("input, select, button, a, [role='tablist']"));

      // phone-toolbar-orphan-wrap
      for (const el of root.querySelectorAll("div, section")) {
        if (
          inChromeOrIgnored(el) ||
          el.closest("article, .card, table, form, [role='dialog'], [role='tablist'], details") ||
          !visible(win, el) ||
          !isRendered(win, el, root)
        ) {
          continue;
        }
        const st = win.getComputedStyle(el);
        if ((st.display !== "flex" && st.display !== "inline-flex") || st.flexWrap !== "wrap") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < root.clientWidth * 0.72) continue;
        const kids = [...el.children].filter((k) => visible(win, k) && isRendered(win, k, el));
        if (kids.length < 3) continue;
        const hasFilterControl = kids.some(
          (k) => ["INPUT", "SELECT"].includes(k.tagName) || k.getAttribute("role") === "tablist" || Boolean(k.querySelector("input, select, [role='tablist']")),
        );
        if (!hasFilterControl) continue;

        const entries = kids.map((k) => ({ el: k, rect: k.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top);
        const rows = [];
        for (const item of entries) {
          const cur = rows[rows.length - 1];
          if (!cur || Math.abs(item.rect.top - cur[0].rect.top) > 14) rows.push([item]);
          else cur.push(item);
        }
        const lastRow = rows[rows.length - 1] ?? [];
        const loneBtn =
          rows.length === 2 &&
          lastRow.length === 1 &&
          (lastRow[0].el.tagName === "BUTTON" || lastRow[0].el.tagName === "A") &&
          lastRow[0].rect.width < rect.width * 0.45;
        if (rows.length >= 3 || loneBtn) {
          push(
            "phone-toolbar-orphan-wrap",
            loneBtn
              ? `Filter bar drops lone button "${collapseText(lastRow[0].el.textContent).slice(0, 20)}" onto row 2`
              : `Filter bar wraps onto ${rows.length} rows on phone`,
          );
          break;
        }
      }

      // phone-card-action-crowding
      const cardSel = sel.cardGrid
        ? `${sel.cardGrid} > *, article, .card`
        : '[data-testid="card-grid"] > *, [data-card-min] > *, article, .card';
      for (const card of root.querySelectorAll(cardSel)) {
        if (inChromeOrIgnored(card) || !visible(win, card) || !isRendered(win, card, root)) continue;
        let hit = false;
        for (const bar of card.querySelectorAll("div")) {
          if (bar.closest('[role="tablist"]') || !visible(win, bar) || !isRendered(win, bar, card)) continue;
          const st = win.getComputedStyle(bar);
          if ((st.display !== "flex" && st.display !== "inline-flex") || st.flexWrap !== "wrap") continue;
          const btns = [...bar.children].filter(
            (b) => (b.tagName === "BUTTON" || b.tagName === "A") && visible(win, b) && isRendered(win, b, bar),
          );
          if (btns.length < 4) continue;
          const rects = btns.map((b) => b.getBoundingClientRect());
          const minTop = Math.min(...rects.map((r) => r.top));
          const maxBottom = Math.max(...rects.map((r) => r.bottom));
          const avgH = rects.reduce((s, r) => s + r.height, 0) / rects.length;
          if (maxBottom - minTop > avgH * 1.6) {
            push("phone-card-action-crowding", `Card action bar crowds ${btns.length} buttons across multiple lines`);
            hit = true;
            break;
          }
        }
        if (hit) break;
      }

      // phone-floating-right-row
      for (const el of root.querySelectorAll("div, section")) {
        if (
          inChromeOrIgnored(el) ||
          el.closest("ul[role='list'], table, [role='dialog'], details, form, article, .card") ||
          !visible(win, el) ||
          !isRendered(win, el, root)
        ) {
          continue;
        }
        const st = win.getComputedStyle(el);
        if (st.position === "sticky") continue;
        if ((st.display !== "flex" && st.display !== "inline-flex") || st.flexDirection !== "row") continue;
        if (st.justifyContent === "center") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 260) continue;
        const kids = [...el.children].filter((c) => visible(win, c) && !c.classList.contains("sr-only"));
        if (kids.length === 0) continue;

        const rows = [];
        for (const k of kids) {
          const kr = k.getBoundingClientRect();
          const cur = rows.find((r) => Math.abs(r.top - kr.top) <= 12);
          if (cur) cur.items.push({ el: k, rect: kr });
          else rows.push({ top: kr.top, items: [{ el: k, rect: kr }] });
        }
        let flagged = false;
        for (const row of rows) {
          if (!row.items.some((i) => isInteractive(i.el))) continue;
          const minLeft = Math.min(...row.items.map((i) => i.rect.left));
          const maxRight = Math.max(...row.items.map((i) => i.rect.right));
          const leftGap = minLeft - rect.left;
          const rowW = maxRight - minLeft;
          if (leftGap >= Math.max(48, rect.width * 0.22) && rowW < rect.width * 0.75) {
            push("phone-floating-right-row", `Controls float right leaving ${leftGap.toFixed(0)}px blank on the left`);
            flagged = true;
            break;
          }
        }
        if (flagged) break;
      }
    }

    // 14. table-cell-squeezed (>=1024px, 100% scale)
    if (desktop && scale <= 1.02) {
      for (const tbl of root.querySelectorAll("table")) {
        if (inChromeOrIgnored(tbl) || !visible(win, tbl) || !isRendered(win, tbl, root)) continue;
        const ths = [...tbl.querySelectorAll("thead th")].filter((th) => visible(win, th));
        if (ths.length < 3) continue;
        let squeezed = null;
        for (const th of ths) {
          const lines = measureElementTextLines(win, doc, th);
          if (lines.length >= 3) {
            squeezed = `Header <th> "${collapseText(th.textContent).slice(0, 24)}" wraps to ${lines.length} lines`;
            break;
          }
        }
        if (!squeezed) {
          const rows = [...tbl.querySelectorAll("tbody tr")].filter((tr) => visible(win, tr)).slice(0, 15);
          for (const tr of rows) {
            for (const td of tr.querySelectorAll("td")) {
              if (!visible(win, td) || td.querySelector("button, a, input, select")) continue;
              const tdRect = td.getBoundingClientRect();
              if (tdRect.width <= 0 || tdRect.width >= 155) continue;
              const lines = measureElementTextLines(win, doc, td);
              if (lines.length >= 4) {
                squeezed = `Table cell (${tdRect.width.toFixed(0)}px wide) wraps to ${lines.length} lines`;
                break;
              }
            }
            if (squeezed) break;
          }
        }
        if (squeezed) {
          push("table-cell-squeezed", squeezed);
          break;
        }
      }
    }

    // 15. rainbow-border-cards
    for (const el of root.querySelectorAll("div, section, ul")) {
      if (inChromeOrIgnored(el) || el.closest("table") || !visible(win, el) || !isRendered(win, el, root)) continue;
      const st = win.getComputedStyle(el);
      if (!["grid", "inline-grid", "flex", "inline-flex"].includes(st.display)) continue;
      if (st.display.includes("flex") && st.flexDirection !== "row" && st.flexWrap !== "wrap") continue;
      const kids = [...el.children].filter((c) => visible(win, c) && isRendered(win, c, el));
      if (kids.length < 3) continue;
      const colors = new Set();
      let styled = 0;
      for (const kid of kids) {
        const ks = win.getComputedStyle(kid);
        const clsMatch = typeof kid.className === "string" ? kid.className.match(ACCENT_BORDER_L_RE) : null;
        const blw = px(ks.borderLeftWidth);
        const btw = px(ks.borderTopWidth);
        const accentKey = clsMatch
          ? clsMatch[0]
          : blw >= 2.5 && blw > btw + 0.5 && !transparent(ks.borderLeftColor)
            ? ks.borderLeftColor
            : null;
        if (accentKey) {
          styled += 1;
          colors.add(accentKey);
        }
      }
      if (styled >= 3 && colors.size >= 3) {
        push("rainbow-border-cards", `Row/grid uses ${colors.size} distinct left-border accent colors (>=3)`);
        break;
      }
    }

    // 16. card-in-card (>=tablet)
    if (tablet) {
      const isCardBox = (el, minW, minH) => {
        if (SKIP_CARD_TAGS.has(el.tagName) || inChromeOrIgnored(el) || el.closest("table, .recharts-wrapper")) return false;
        if (!visible(win, el) || !isRendered(win, el, root)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < minW || r.height < minH) return false;
        const st = win.getComputedStyle(el);
        if (px(st.borderTopLeftRadius) < 6 || transparent(st.backgroundColor)) return false;
        const hasOuterBorder = px(st.borderTopWidth) >= 1 && !transparent(st.borderTopColor);
        const hasAccent = px(st.borderLeftWidth) >= 2.5 && !transparent(st.borderLeftColor);
        return hasOuterBorder || hasAccent;
      };
      const allContainers = [...root.querySelectorAll("div, section, article")];
      const outerCards = allContainers.filter((el) => isCardBox(el, 260, 90));
      const innerCardSet = new Set(allContainers.filter((el) => isCardBox(el, 100, 50)));
      for (const outer of outerCards) {
        const descendants = [...innerCardSet].filter((d) => d !== outer && outer.contains(d));
        const topInner = descendants.filter((d) => !descendants.some((o) => o !== d && o.contains(d)));
        if (topInner.length >= 2) {
          push("card-in-card", `Card wraps ${topInner.length} nested cards inside it`);
          break;
        }
      }
    }

    // 17. stacked-tab-tiers (>=1024px)
    if (desktop) {
      const stripEls = [];
      const rowSpread = (items) => {
        const tops = items.map((i) => i.getBoundingClientRect().top);
        return Math.max(...tops) - Math.min(...tops);
      };
      for (const el of root.querySelectorAll("[role='tablist'], nav")) {
        if (inChromeOrIgnored(el) || !visible(win, el) || !isRendered(win, el, root)) continue;
        if (el.tagName === "NAV" && /breadcrumb|pagination/i.test(el.getAttribute("aria-label") || "")) continue;
        const items = [...el.querySelectorAll("a, button")].filter((c) => visible(win, c));
        if (items.length >= 2 && rowSpread(items) <= 12) stripEls.push(el);
      }
      for (const el of root.querySelectorAll("div, section")) {
        if (inChromeOrIgnored(el) || el.closest("table, [role='tablist'], nav") || !visible(win, el)) continue;
        const st = win.getComputedStyle(el);
        if ((st.display !== "flex" && st.display !== "inline-flex") || st.flexDirection !== "row") continue;
        const btns = [...el.children].filter((c) => (c.tagName === "BUTTON" || c.tagName === "A") && visible(win, c));
        if (btns.length < 3 || rowSpread(btns) > 10) continue;
        const tabLike = btns.every((c) => {
          const len = collapseText(c.textContent).length;
          return len >= 1 && len <= 32 && c.getBoundingClientRect().height <= 44;
        });
        const hasSemantics = btns.some(
          (c) =>
            c.tagName === "A" ||
            c.hasAttribute("aria-pressed") ||
            c.hasAttribute("aria-current") ||
            c.hasAttribute("aria-selected") ||
            c.getAttribute("role") === "tab" ||
            px(win.getComputedStyle(c).borderTopLeftRadius) >= 999,
        );
        if (tabLike && hasSemantics) stripEls.push(el);
      }
      const uniqueStrips = stripEls.filter((el) => !stripEls.some((o) => o !== el && o.contains(el)));
      const tops = uniqueStrips.map((el) => el.getBoundingClientRect().top).sort((a, b) => a - b);
      const tiers = [];
      for (const t of tops) {
        if (tiers.length === 0 || t - tiers[tiers.length - 1] > 24) tiers.push(t);
      }
      if (tiers.length > 2) {
        push("stacked-tab-tiers", `${tiers.length} stacked navigation/tab tiers (>2)`);
      }
    }

    // 18. chrome-above-fold (>=1024px, 100% scale, non-canvas)
    if (desktop && scale <= 1.02 && !isCanvas) {
      const refTop = outerHeader && outerHeader.getBoundingClientRect().height <= 120
        ? outerHeader.getBoundingClientRect().bottom
        : root.getBoundingClientRect().top;
      let firstDataTop = Infinity;
      const dataBlocks = root.querySelectorAll(
        "table, [role='grid'], ul[role='list'], .recharts-wrapper, canvas, [data-primary-content], [data-ui-kpi-strip], .kpi-strip",
      );
      for (const el of dataBlocks) {
        if (inChromeOrIgnored(el) || !visible(win, el) || !isRendered(win, el, root)) continue;
        const top = el.getBoundingClientRect().top;
        if (top >= refTop - 2) firstDataTop = Math.min(firstDataTop, top);
      }
      if (Number.isFinite(firstDataTop) && firstDataTop - refTop > maxChrome) {
        push("chrome-above-fold", `${(firstDataTop - refTop).toFixed(0)}px of chrome above primary data (>${maxChrome}px)`);
      }
    }

    // 19. kpi-row-misaligned & 20. kpi-orphan-wrap
    if (tablet) {
      const kpiStrips = [...root.querySelectorAll(sel.kpiStrip || "[data-ui-kpi-strip], .kpi-strip")].filter(
        (el) => !inChromeOrIgnored(el) && visible(win, el),
      );
      for (const strip of kpiStrips) {
        const explicitCells = [...strip.querySelectorAll("[data-ui-stat-tile], .kpi-tile")].filter((c) => visible(win, c));
        const cells = explicitCells.length >= 2 ? explicitCells : [...strip.children].filter((c) => visible(win, c));
        if (cells.length < 2) continue;

        const rowGroups = [];
        for (const cell of cells) {
          const top = cell.getBoundingClientRect().top;
          const group = rowGroups.find((g) => Math.abs(g.top - top) <= 4);
          if (group) group.cells.push(cell);
          else rowGroups.push({ top, cells: [cell] });
        }

        let misaligned = false;
        for (const group of rowGroups) {
          if (group.cells.length < 2) continue;
          const labelTops = group.cells
            .map((c) => c.querySelector("[data-kpi-label]"))
            .filter((el) => el && visible(win, el))
            .map((el) => el.getBoundingClientRect().top);
          if (labelTops.length >= 2 && Math.max(...labelTops) - Math.min(...labelTops) > 2) {
            push("kpi-row-misaligned", `KPI labels misaligned vertically by ${(Math.max(...labelTops) - Math.min(...labelTops)).toFixed(1)}px`);
            misaligned = true;
            break;
          }
          const valTops = group.cells
            .map((c) => c.querySelector("[data-kpi-value]"))
            .filter((el) => el && visible(win, el))
            .map((el) => el.getBoundingClientRect().top);
          if (valTops.length >= 2 && Math.max(...valTops) - Math.min(...valTops) > 2) {
            push("kpi-row-misaligned", `KPI values misaligned vertically by ${(Math.max(...valTops) - Math.min(...valTops)).toFixed(1)}px`);
            misaligned = true;
            break;
          }
        }
        if (!misaligned) {
          for (const cell of cells) {
            const valEl = cell.querySelector("[data-kpi-value]");
            if (valEl && visible(win, valEl)) {
              const vLines = measureElementTextLines(win, doc, valEl);
              if (vLines.length > 1) {
                push("kpi-row-misaligned", `KPI value "${collapseText(valEl.textContent)}" wraps onto ${vLines.length} lines`);
                misaligned = true;
                break;
              }
            }
          }
        }

        if (wide && scale <= 1.02) {
          let orphanHit = false;
          for (const cell of cells) {
            for (const el of cell.querySelectorAll("[data-kpi-label], [data-kpi-hint]")) {
              if (!visible(win, el)) continue;
              const lines = measureElementTextLines(win, doc, el);
              if (lines.length < 2) continue;
              const lastLine = lines[lines.length - 1];
              if (lastLine.words.length === 1 && lastLine.words[0].length <= 6) {
                push("kpi-orphan-wrap", `KPI label/hint ends with single short orphan word "${lastLine.words[0]}"`);
                orphanHit = true;
                break;
              }
            }
            if (orphanHit) break;
          }
        }
      }
    }

    // 21. empty-shell
    if (!options.allowEmptyShell) {
      const inStateOrChrome = (el) =>
        inChromeOrIgnored(el) || Boolean(el.closest('[data-ui-state], [role="alert"]'));
      const EMPTY_ROW_RE = /^(no data|no results|no records|empty|loading|0 rows|nothing here)/i;

      let dataRows = 0;
      for (const tr of root.querySelectorAll("table tbody tr")) {
        if (inStateOrChrome(tr) || !visible(win, tr) || !isRendered(win, tr, root)) continue;
        const tds = [...tr.querySelectorAll("td")].filter((td) => visible(win, td));
        if (tds.length >= 2 || (tds.length === 1 && !EMPTY_ROW_RE.test(collapseText(tds[0].textContent)))) {
          dataRows += 1;
        }
      }

      let cardItems = 0;
      for (const el of root.querySelectorAll('article, [data-testid="card-grid"] > *, ul[role="list"] > li, .card')) {
        if (inStateOrChrome(el) || el.classList.contains("animate-pulse") || !visible(win, el) || !isRendered(win, el, root)) continue;
        const txt = collapseText(el.textContent);
        if (EMPTY_ROW_RE.test(txt)) continue;
        if (txt.length > 0 || el.querySelector("input, select, textarea, button, img, svg")) cardItems += 1;
      }

      let charts = 0;
      for (const ch of root.querySelectorAll(".recharts-wrapper, canvas, svg")) {
        if (inStateOrChrome(ch) || !visible(win, ch) || !isRendered(win, ch, root)) continue;
        const r = ch.getBoundingClientRect();
        if (r.width >= 120 && r.height >= 80) charts += 1;
      }

      let kpiBlocks = 0;
      for (const el of root.querySelectorAll("[data-ui-kpi-strip], .kpi-strip, [data-ui-stat-tile]")) {
        if (inStateOrChrome(el) || !visible(win, el) || !isRendered(win, el, root)) continue;
        if (/\d/.test(collapseText(el.textContent))) {
          kpiBlocks += 1;
          break;
        }
      }

      let formInputs = 0;
      for (const inp of root.querySelectorAll('input:not([type="search"]):not([type="hidden"]), textarea, select')) {
        if (inStateOrChrome(inp) || !visible(win, inp) || !isRendered(win, inp, root)) continue;
        if (inp.closest("form") || !inp.closest('[role="search"], [role="tablist"]')) formInputs += 1;
      }

      let primaryMarkers = 0;
      for (const el of root.querySelectorAll("[data-primary-content]")) {
        if (inStateOrChrome(el) || !visible(win, el) || !isRendered(win, el, root)) continue;
        if (collapseText(el.textContent).length > 0) {
          primaryMarkers += 1;
          break;
        }
      }

      const loadingEls = [...root.querySelectorAll('[data-ui-state="loading"], [aria-busy="true"], .animate-pulse')].filter(
        (el) => !inChromeOrIgnored(el) && visible(win, el) && (el.matches('[data-ui-state="loading"], [aria-busy="true"]') || el.getBoundingClientRect().height >= 24),
      );
      const errorEls = [...root.querySelectorAll('[data-ui-state="error"], [role="alert"]')].filter(
        (el) => !inChromeOrIgnored(el) && visible(win, el),
      );
      const emptyEls = [...root.querySelectorAll('[data-ui-state="empty"], [data-empty-state]')].filter(
        (el) => !inChromeOrIgnored(el) && visible(win, el),
      );
      const emptyTables = [...root.querySelectorAll("table, [data-testid='card-grid']")].filter((tbl) => {
        if (inChromeOrIgnored(tbl) || !visible(win, tbl)) return false;
        if (tbl.tagName === "TABLE") {
          return [...tbl.querySelectorAll("tbody tr")].filter((r) => visible(win, r) && !EMPTY_ROW_RE.test(collapseText(r.textContent))).length === 0;
        }
        return [...tbl.children].filter((c) => visible(win, c) && !c.matches('[data-ui-state="empty"]')).length === 0;
      });

      const hasRichProse =
        loadingEls.length === 0 &&
        errorEls.length === 0 &&
        emptyEls.length === 0 &&
        emptyTables.length === 0 &&
        collapseText(root.textContent).length >= 60 &&
        root.querySelectorAll("p, li, section, article").length >= 1;

      const hasPopulated =
        dataRows > 0 || cardItems > 0 || charts > 0 || kpiBlocks > 0 || formInputs >= 2 || primaryMarkers > 0 || hasRichProse;

      if (!hasPopulated) {
        let reason = "Empty shell with no meaningful content";
        if (loadingEls.length > 0) reason = "Stuck in loading/skeleton state";
        else if (errorEls.length > 0) reason = `Error state shown ("${collapseText(errorEls[0].textContent).slice(0, 48)}")`;
        else if (emptyEls.length > 0) reason = `Empty state shown ("${collapseText(emptyEls[0].textContent).slice(0, 48)}")`;
        else if (emptyTables.length > 0) reason = "Data table or grid rendered 0 rows";
        push("empty-shell", `${reason} (seed data or pass allowEmptyShell: true)`);
      }
    }

    // 22. top-gap
    if (!isCanvas) {
      const skipOuterHeader = outerHeader && root === doc.body ? (el) => outerHeader.contains(el) : undefined;
      const first = firstContent(win, root, skipOuterHeader);
      if (first) {
        const useHeaderBottom =
          outerHeader &&
          win.getComputedStyle(outerHeader).position !== "fixed" &&
          (root === doc.body ||
            Boolean(outerHeader.compareDocumentPosition(root) & win.Node.DOCUMENT_POSITION_FOLLOWING)) &&
          root.getBoundingClientRect().top >= outerHeader.getBoundingClientRect().bottom - 1;
        const refTop = useHeaderBottom ? outerHeader.getBoundingClientRect().bottom : root.getBoundingClientRect().top;
        const boundary = root === doc.body ? doc.documentElement : root.parentElement;
        const gap = first.getBoundingClientRect().top - refTop;
        const allowed = explainedOffset(win, first, boundary) + SLACK;
        if (gap > allowed + 1) {
          push(
            "top-gap",
            `First visible <${first.tagName.toLowerCase()}> sits ${gap.toFixed(0)}px below top boundary (explained padding/margin: ${allowed.toFixed(0)}px)`,
          );
        }
      }
    }

    return { errors };
  }

  async function loadRoute(frame, route, timeoutMs, settleMs) {
    const loaded = new Promise((resolve) => frame.addEventListener("load", () => resolve(true), { once: true }));
    frame.src = route;
    const ok = await Promise.race([loaded, sleep(timeoutMs).then(() => false)]);
    await sleep(settleMs);
    try {
      const win = frame.contentWindow;
      const expected = new URL(route, location.origin).pathname;
      return Boolean(ok && win?.location && win.location.pathname === expected);
    } catch {
      return false;
    }
  }

  async function discoverRoutes() {
    const nav = document.querySelector("aside nav, nav[aria-label*='main' i], nav");
    if (!nav) return [];
    const hrefs = [...nav.querySelectorAll("a[href]")]
      .map((a) => new URL(a.getAttribute("href"), location.origin))
      .filter((u) => u.origin === location.origin && !u.hash)
      .map((u) => u.pathname + u.search);
    return [...new Set(hrefs)];
  }

  async function layoutSweep(options = {}) {
    const widths = options.widths ?? DEFAULT_WIDTHS;
    const scales = options.scales ?? DEFAULT_SCALES;
    const refuse = (detail, rule = "routes") => {
      const errors = [{ route: `(${rule})`, width: null, scale: null, rule, detail }];
      console.table(errors);
      return { widths, scales, checked: 0, errors };
    };

    const HIDDEN = "Tab is hidden or throttled (requestAnimationFrame stalled); bring tab to foreground before sweeping.";
    if (!(await rendering(window))) return refuse(HIDDEN, "hidden-tab");

    let routes = options.routes;
    if (routes === undefined) {
      routes = await discoverRoutes();
      if (routes.length === 0) {
        routes = [location.pathname + location.search];
      }
    }
    if (!Array.isArray(routes) || routes.length === 0) {
      return refuse("No routes provided or discovered to sweep.", "routes");
    }

    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    const settleMs = options.settleMs ?? SETTLE_MS;
    const frame = document.createElement("iframe");
    Object.assign(frame.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${innerWidth}px`,
      height: `${options.height ?? Math.max(innerHeight, 900)}px`,
      opacity: "0",
      pointerEvents: "none",
      zIndex: "-1",
      border: "0",
    });
    document.body.appendChild(frame);

    const errors = [];
    try {
      for (const route of routes) {
        const found = [];
        if (!(await loadRoute(frame, route, timeoutMs, settleMs))) {
          found.push({ route, width: null, scale: null, rule: "load", detail: `Failed to load ${route} within ${timeoutMs}ms` });
        } else {
          const win = frame.contentWindow;
          const root = win.document.documentElement;
          const origFont = root.style.fontSize;
          const origScaleAttr = root.getAttribute("data-type-scale");
          try {
            for (const width of widths) {
              frame.style.width = `${width}px`;
              await sleep(RESIZE_MS);
              await layoutStable(win);
              for (const scale of scales) {
                root.style.fontSize = `${scale * 100}%`;
                root.setAttribute("data-type-scale", scale >= 1.1 ? "lg" : "md");
                if (!(await rendering(window))) return refuse(`${HIDDEN} (stopped at ${route} @${width} x${scale})`, "hidden-tab");
                await settleAnimations(win);
                await layoutStable(win);
                const res = measure(win, route, { ...options, width, scale });
                found.push(...res.errors);
              }
            }
          } finally {
            root.style.fontSize = origFont;
            if (origScaleAttr === null) root.removeAttribute("data-type-scale");
            else root.setAttribute("data-type-scale", origScaleAttr);
          }
        }
        errors.push(...found);
        options.onRoute?.(route, found);
      }
    } finally {
      frame.remove();
    }

    console.table(errors);
    return { widths, scales, checked: routes.length, errors };
  }

  layoutSweep.measure = measure;
  layoutSweep.rendering = rendering;
  layoutSweep.settleAnimations = settleAnimations;
  layoutSweep.layoutStable = layoutStable;
  layoutSweep.RULES = RULES;
  layoutSweep.DEFAULT_WIDTHS = DEFAULT_WIDTHS;
  layoutSweep.DEFAULT_SCALES = DEFAULT_SCALES;
  globalThis.layoutSweep = layoutSweep;
})();
