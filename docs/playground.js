(() => {
  const state = {
    sample: "sloppy",
    width: 1280,
    scale: 1,
    samples: null,
    archetypes: null,
    templates: null,
    staticRules: [],
    lastMarkdown: "",
  };

  const VALID_WHEN_KEYS = new Set([
    "always",
    "purpose",
    "notPurpose",
    "dataSource",
    "volumeCadence",
    "devicePosture",
    "writeRisk",
  ]);

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function setupTabs() {
    const tabs = [
      { btn: "tab-btn-sweeper", panel: "panel-sweeper" },
      { btn: "tab-btn-archetype", panel: "panel-archetype" },
      { btn: "tab-btn-scanner", panel: "panel-scanner" },
    ];
    for (const t of tabs) {
      const btnEl = document.getElementById(t.btn);
      btnEl.addEventListener("click", () => {
        for (const other of tabs) {
          const active = other.btn === t.btn;
          document.getElementById(other.btn).setAttribute("aria-selected", String(active));
          document.getElementById(other.panel).classList.toggle("hidden", !active);
        }
      });
    }
  }

  function renderSweepResults(errors) {
    const banner = document.getElementById("sweep-status");
    const list = document.getElementById("sweep-findings");
    if (errors.length === 0) {
      banner.className = "status-banner status-pass";
      banner.textContent = `PASS: 0 layout errors at ${state.width}px (${Math.round(state.scale * 100)}% text scale)`;
      list.innerHTML = '<li><span class="rule-tag tag-ok">clean</span>All 22 DOM geometry and IA checks passed.</li>';
      return;
    }
    banner.className = "status-banner status-fail";
    banner.textContent = `FAIL: ${errors.length} layout error(s) caught at ${state.width}px (${Math.round(state.scale * 100)}% text scale)`;
    list.innerHTML = errors
      .map(
        (e) =>
          `<li><span class="rule-tag tag-error">${escapeHtml(e.rule)}</span>${escapeHtml(e.detail)}</li>`,
      )
      .join("");
  }

  async function runDemoSweep() {
    if (!state.samples || !window.layoutSweep) return;
    const frame = document.getElementById("demo-frame");
    const html = state.sample === "sloppy" ? state.samples.sloppyPageHtml : state.samples.cleanPageHtml;

    frame.style.width = `${state.width}px`;
    const loaded = new Promise((resolve) => {
      frame.addEventListener("load", () => resolve(), { once: true });
    });
    frame.srcdoc = html;
    await loaded;

    const win = frame.contentWindow;
    win.document.documentElement.style.fontSize = `${state.scale * 100}%`;
    await new Promise((resolve) => win.requestAnimationFrame(() => resolve()));

    const { errors } = window.layoutSweep.measure(win, `/${state.sample}`, {
      width: state.width,
      scale: state.scale,
    });
    renderSweepResults(errors);
  }

  function matchesMicroRule(when, purposeId, signals) {
    for (const k of Object.keys(when)) {
      if (!VALID_WHEN_KEYS.has(k)) return false;
    }
    if (when.always) return true;
    if (when.purpose && !when.purpose.includes(purposeId)) return false;
    if (when.notPurpose && when.notPurpose.includes(purposeId)) return false;
    for (const axis of ["dataSource", "volumeCadence", "devicePosture", "writeRisk"]) {
      if (when[axis] && !when[axis].includes(signals[axis])) return false;
    }
    return true;
  }

  function inferPurposeFromRoute(route) {
    if (!state.archetypes) return "record-settings";
    for (const hint of state.archetypes.routeHints) {
      if (new RegExp(hint.regex, "i").test(route)) return hint.purpose;
    }
    return "record-settings";
  }

  function renderArchetypeContract() {
    if (!state.archetypes || !state.templates) return;
    const purposeId = document.getElementById("arch-purpose").value;
    const arch = state.archetypes.archetypes[purposeId];
    const signals = {
      purpose: purposeId,
      dataSource: document.getElementById("arch-source").value,
      volumeCadence: document.getElementById("arch-cadence").value,
      devicePosture: document.getElementById("arch-posture").value,
      writeRisk: document.getElementById("arch-risk").value,
    };
    const tpl = state.templates.templates[arch.defaultTemplate];
    const activeRules = state.archetypes.microRules.filter((r) => matchesMicroRule(r.when, purposeId, signals));
    const gateLine = `${tpl.id} x ${arch.id} (${arch.code}) x ${signals.devicePosture} x ${signals.dataSource} x ${signals.writeRisk}`;

    const md = [
      `# UI Contract: ${arch.name} (${arch.id})`,
      `Gate: ${gateLine}`,
      `2s User Question: ${arch.question2s}`,
      `Mix / Density: ${arch.surfaceMix} · ${arch.densityTier}`,
      `CTA Budget: ${arch.ctaBudget}`,
      `Click Budget: ${arch.clickBudget}`,
      "",
      `Structure (${tpl.id} — ${tpl.name}):`,
      `  Order: ${tpl.contentOrder.join(" -> ")}`,
      `  Never add: ${tpl.neverAdd.join("; ")}`,
      `  Desktop: ${arch.desktopLayout}`,
      `  Mobile: ${arch.mobileLayout}`,
    ].join("\n");

    state.lastMarkdown = md;
    document.getElementById("arch-gate-line").textContent = `Gate: ${gateLine}`;
    document.getElementById("arch-output").textContent = md;

    const rulesList = document.getElementById("arch-rules-list");
    rulesList.innerHTML = activeRules
      .map(
        (r) =>
          `<li><span class="rule-tag tag-ok">${escapeHtml(r.id)}</span><strong>${escapeHtml(r.title)}:</strong> ${escapeHtml(r.rule)}</li>`,
      )
      .join("");
  }

  function setupArchetypeSelector() {
    if (!state.archetypes) return;
    const purposeEl = document.getElementById("arch-purpose");
    const sourceEl = document.getElementById("arch-source");
    const cadenceEl = document.getElementById("arch-cadence");
    const postureEl = document.getElementById("arch-posture");
    const riskEl = document.getElementById("arch-risk");
    const routeEl = document.getElementById("arch-route");

    const fillSelect = (el, values, labelFn = (v) => v) => {
      el.innerHTML = values
        .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(labelFn(v))}</option>`)
        .join("");
    };

    const sigs = state.archetypes.signals;
    fillSelect(purposeEl, sigs.purpose.values, (v) => {
      const a = state.archetypes.archetypes[v];
      return `${a.code} — ${a.id}`;
    });
    fillSelect(sourceEl, sigs.dataSource.values);
    fillSelect(cadenceEl, sigs.volumeCadence.values);
    fillSelect(postureEl, sigs.devicePosture.values);
    fillSelect(riskEl, sigs.writeRisk.values);

    const applyPurposeDefaults = (purposeId) => {
      const arch = state.archetypes.archetypes[purposeId];
      if (!arch) return;
      purposeEl.value = purposeId;
      sourceEl.value = arch.defaultSignals.dataSource;
      cadenceEl.value = arch.defaultSignals.volumeCadence;
      postureEl.value = arch.defaultSignals.devicePosture;
      riskEl.value = arch.defaultSignals.writeRisk;
      renderArchetypeContract();
    };

    routeEl.addEventListener("input", () => {
      const inferred = inferPurposeFromRoute(routeEl.value.trim() || "/");
      applyPurposeDefaults(inferred);
    });
    purposeEl.addEventListener("change", () => applyPurposeDefaults(purposeEl.value));
    for (const el of [sourceEl, cadenceEl, postureEl, riskEl]) {
      el.addEventListener("change", renderArchetypeContract);
    }

    document.getElementById("btn-copy-contract").addEventListener("click", async () => {
      const btn = document.getElementById("btn-copy-contract");
      try {
        await navigator.clipboard.writeText(state.lastMarkdown);
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = "Copy Markdown Contract";
        }, 1200);
      } catch {
        btn.textContent = "Copy failed";
      }
    });

    applyPurposeDefaults(inferPurposeFromRoute(routeEl.value));
  }

  function runStaticScanInBrowser(source) {
    const ruleMap = new Map(state.staticRules.map((r) => [r.id, r]));
    const findings = [];
    const lines = source.split(/\r?\n/);

    const RE_TRANSITION_ALL = /(?<![.\w-])transition-all(?![\w-])|transition\s*:\s*all(?![\w-])/;
    const RE_SLOP = /(?<![.\w-])(?:hover:scale-[\w.-]+|animate-bounce)(?![\w-])/;
    const RE_PULSE = /(?:(?<![.\w-])animate-ping(?![\w-])|(?:\bw-(?:1\.5|2|2\.5)\b|\bsize-(?:1\.5|2|2\.5)\b)[^\n>]*(?<![.\w-])animate-pulse(?![\w-]))/;
    const RE_LINE_CLAMP = /(?<![.\w-])line-clamp-\d+(?![\w-])/;
    const RE_TRUNCATE = /(?:className|class)\s*[:=][^\n;]*\btruncate\b/;
    const RE_LEADING_NONE = /(?<![.\w-])leading-none(?![\w-])/;
    const RE_TINY = /(?<![.\w-])text-\[(?:8|9|10|11)px\]|(?<![.\w-])text-\[0\.625rem\]/;
    const RE_CALC = /calc\(\s*100d?vh\s*-\s*(?:48|56|64|72|80|96)px\s*\)/;
    const RE_BORDER_L = /(?<![.\w-])border-l-(primary|secondary|tertiary|success|warning|error|info|emerald|blue|amber|purple|rose|indigo|teal|cyan|orange|sky|fuchsia|red|green|yellow|violet|pink)(?:-\d{2,3})?(?![\w-])/g;
    const RE_BOTSPLAINING = /(?:\bOops!|\b(?:Click here to|Tap to select|Hover to view|Manage your [a-z]{2,24} effortlessly|Below is a list of|Powered by AI)\b)/i;
    const RE_EMOJI = /[\u{1F389}\u{1F680}\u{2728}\u{1F4CA}\u{1F4B0}\u{1F525}\u{1F4A1}\u{2705}\u{274C}]/u;

    const accentColors = new Map();
    const push = (id, line) => {
      const m = ruleMap.get(id);
      if (m) findings.push({ line, rule: id, severity: m.severity, message: m.message, fix: m.fix });
    };

    for (let i = 0; i < lines.length; i += 1) {
      const ln = i + 1;
      const line = lines[i];
      if (RE_TRANSITION_ALL.test(line)) push("motion-transition-all", ln);
      if (RE_SLOP.test(line)) push("motion-slop-effect", ln);
      if (RE_PULSE.test(line)) push("motion-static-pulse", ln);
      if (RE_LINE_CLAMP.test(line) || RE_TRUNCATE.test(line)) push("text-cut-hazard", ln);
      if (RE_LEADING_NONE.test(line)) push("typography-leading-none", ln);
      if (RE_TINY.test(line)) push("typography-tiny-font", ln);
      if (RE_CALC.test(line)) push("viewport-stale-calc", ln);
      if (RE_BOTSPLAINING.test(line)) push("copy-botsplaining", ln);
      if (RE_EMOJI.test(line)) push("copy-ui-emoji", ln);
      for (const m of line.matchAll(RE_BORDER_L)) {
        if (!accentColors.has(m[1])) accentColors.set(m[1], ln);
      }
    }

    if (accentColors.size >= 3) {
      push("rainbow-border-cluster", Math.min(...accentColors.values()));
    }

    const banner = document.getElementById("scan-status");
    const list = document.getElementById("scan-findings");
    if (findings.length === 0) {
      banner.className = "status-banner status-pass";
      banner.textContent = "PASS: 0 static UI slop findings";
      list.innerHTML = '<li><span class="rule-tag tag-ok">clean</span>Source snippet is free of static slop and hazard classes.</li>';
      return;
    }
    banner.className = "status-banner status-fail";
    banner.textContent = `FOUND: ${findings.length} static slop issue(s)`;
    list.innerHTML = findings
      .map(
        (f) =>
          `<li><span class="rule-tag ${f.severity === "error" ? "tag-error" : "tag-warn"}">L${f.line} ${escapeHtml(f.rule)}</span>${escapeHtml(f.message)}</li>`,
      )
      .join("");
  }

  function setupScannerTab() {
    if (!state.samples) return;
    const inputEl = document.getElementById("scan-input");
    const btnSloppy = document.getElementById("btn-load-sloppy-tsx");
    const btnClean = document.getElementById("btn-load-clean-tsx");

    inputEl.value = state.samples.sloppyTsx;
    runStaticScanInBrowser(inputEl.value);

    btnSloppy.addEventListener("click", () => {
      btnSloppy.setAttribute("aria-pressed", "true");
      btnClean.setAttribute("aria-pressed", "false");
      inputEl.value = state.samples.sloppyTsx;
      runStaticScanInBrowser(inputEl.value);
    });
    btnClean.addEventListener("click", () => {
      btnSloppy.setAttribute("aria-pressed", "false");
      btnClean.setAttribute("aria-pressed", "true");
      inputEl.value = state.samples.cleanTsx;
      runStaticScanInBrowser(inputEl.value);
    });
    document.getElementById("btn-run-scan").addEventListener("click", () => {
      runStaticScanInBrowser(inputEl.value);
    });
  }

  function setupSweeperControls() {
    const btnSloppy = document.getElementById("btn-sample-sloppy");
    const btnClean = document.getElementById("btn-sample-clean");

    btnSloppy.addEventListener("click", () => {
      state.sample = "sloppy";
      btnSloppy.setAttribute("aria-pressed", "true");
      btnClean.setAttribute("aria-pressed", "false");
      runDemoSweep();
    });
    btnClean.addEventListener("click", () => {
      state.sample = "clean";
      btnSloppy.setAttribute("aria-pressed", "false");
      btnClean.setAttribute("aria-pressed", "true");
      runDemoSweep();
    });

    for (const btn of document.querySelectorAll(".width-btn")) {
      btn.addEventListener("click", () => {
        state.width = Number(btn.getAttribute("data-width"));
        for (const b of document.querySelectorAll(".width-btn")) {
          b.setAttribute("aria-pressed", String(b === btn));
        }
        runDemoSweep();
      });
    }

    for (const btn of document.querySelectorAll(".scale-btn")) {
      btn.addEventListener("click", () => {
        state.scale = Number(btn.getAttribute("data-scale"));
        for (const b of document.querySelectorAll(".scale-btn")) {
          b.setAttribute("aria-pressed", String(b === btn));
        }
        runDemoSweep();
      });
    }

    document.getElementById("btn-run-sweep").addEventListener("click", runDemoSweep);
  }

  async function init() {
    setupTabs();
    setupSweeperControls();

    const [samples, archetypes, templates, staticRules] = await Promise.all([
      fetch("./samples.json").then((r) => r.json()),
      fetch("./assets/archetypes.json").then((r) => r.json()),
      fetch("./assets/templates.json").then((r) => r.json()),
      fetch("./assets/static-rules.json").then((r) => r.json()),
    ]);

    state.samples = samples;
    state.archetypes = archetypes;
    state.templates = templates;
    state.staticRules = staticRules;

    setupArchetypeSelector();
    setupScannerTab();
    await runDemoSweep();
  }

  init().catch((err) => {
    const banner = document.getElementById("sweep-status");
    if (banner) banner.textContent = `Playground load error: ${err?.message || err}`;
  });
})();
