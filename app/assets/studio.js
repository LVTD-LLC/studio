(() => {
  "use strict";
  const root = document.querySelector("#studio");
  const el = (tag, cls, ...children) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.append(...children);
    return n;
  };
  const heading = (t) => el("h2", "", t);
  const note = (t) => el("small", "", t);
  const row = (...x) => el("div", "s-row", ...x);
  const box = (...x) => el("section", "s-card", ...x);
  const fold = (label, ...x) =>
    el("details", "", el("summary", "", label), ...x);
  const btn = (label, fn) => {
    const b = el("button", "btn", label);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const date = (t) => new Date(t).toLocaleString();
  const notice = el("p", "s-error");
  notice.setAttribute("role", "alert");
  root.before(notice);
  let request = 0;
  let offset = 0;
  const link = (text, hash) => {
    const a = el("a", "", text);
    a.href = "#" + hash;
    return a;
  };
  const go = (hash) => {
    location.hash = hash;
  };
  const parts = () => location.hash.slice(1).split("/");
  const shortcuts = new Map();
  function shortcut(key, node, activate = () => node.click()) {
    node.setAttribute("aria-keyshortcuts", key);
    node.append(el("kbd", "", key.toUpperCase()));
    shortcuts.set(key, activate);
    return node;
  }
  function dialog(title, content) {
    const d = el(
      "dialog",
      "s-card",
      row(
        heading(title),
        btn("Close · Esc", () => d.close()),
      ),
      content,
    );
    d.setAttribute("aria-label", title);
    d.onclose = () => d.remove();
    root.append(d);
    d.showModal();
    d.querySelector("input,textarea")?.focus();
  }
  function shortcutHelp() {
    const grid = el("div", "s-keys");
    for (const [title, items] of [
      [
        "Navigate",
        [
          ["P", "Portfolio"],
          ["1–9", "Open project"],
          ["G", "Agents"],
          ["V", "Services"],
          ["Esc", "Back or close"],
        ],
      ],
      [
        "Project",
        [
          ["O", "Overview"],
          ...strategyTabs.map(([,key,title])=>[key.toUpperCase(),title]),
          ["T", "Tasks"],
          ["C", "Checklist"],
          ["R", "Crons"],
          ["A", "Activity"],
          ["S", "Shipped"],
          ["D", "Data"],
          ["H", "Configure charts"],
          ["E", "Edit project"],
        ],
      ],
      [
        "Actions",
        [
          ["N", "New project or item"],
          ["↑ ↓", "Move between tasks"],
          ["Enter", "Show task details"],
          ["X", "Toggle focused task"],
          ["Backspace", "Delete focused task"],
          ["/", "Focus search or editor"],
          ["⌘ / Ctrl ↵", "Submit form"],
          ["?", "Show shortcuts"],
        ],
      ],
    ]) {
      const section = el("section", "", note(title));
      for (const [key, label] of items)
        section.append(row(el("span", "", label), el("kbd", "", key)));
      grid.append(section);
    }
    dialog("Keyboard shortcuts", grid);
  }
  addEventListener("keydown", (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && e.target.form) {
        e.preventDefault();
        e.target.form.requestSubmit();
      }
      return;
    }
    if (
      e.isComposing ||
      root.inert ||
      e.repeat ||
      root.querySelector("dialog") ||
      e.target.matches("input:not(.s-task input),select,textarea,[contenteditable]")
    )
      return;
    const k = e.key.toLowerCase();
    if (k === "?") shortcutHelp();
    else if (k === "escape") go(parts()[1] ? parts()[0] : "");
    else if (k === "/") {
      e.preventDefault();
      root.querySelector("textarea,input:not([type=checkbox])")?.focus();
    } else if (shortcuts.has(k)) {
      e.preventDefault();
      shortcuts.get(k)();
    }
  });
  const route = () => {
    offset = 0;
    const [project] = parts();
    run(
      ["agents", "services", "checklists", "template"].includes(project)
        ? { action: project }
        : project
          ? { action: "show", project }
          : { action: "list" },
    );
  };
  async function run(cmd, onSaved) {
    if (
      root.inert &&
      !["show", "agents", "services", "checklists", "template", "list"].includes(cmd.action)
    )
      return;
    const seq = ++request;
    notice.textContent = "";
    root.inert = true;
    root.setAttribute("aria-busy", "true");
    try {
      const r = await fetch("/dashboard/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cmd),
        cache: "no-store",
      });
      if (r.redirected) {
        location.assign("/sign-in");
        return;
      }
      const data = await r.json();
      if (seq !== request) return;
      if (!r.ok) throw Error(data.error || "Could not save.");
      if (cmd.action === "show" && strategyTabs.some(([path])=>path===parts()[1])) {
        data.projects[0].strategy = await businessRequest({action:"get_project_context",project:cmd.project});
        if (seq !== request) return;
      }
      if (onSaved) return onSaved(data.projects[0]);
      if (cmd.action === "create")
        history.pushState(null, "", "#" + data.projects[0].id);
      if (cmd.action !== "show") offset = 0;
      if (cmd.action === "task" || parts()[1] !== "tasks") inbox = null;
      shortcuts.clear();
      shortcuts.set("g", () => go("agents"));
      shortcuts.set("v", () => go("services"));
      const page = cmd.action === "checklists" ? checklistMatrix(data.projects, data.body)
        : data.services ? services(data.services) : ["template", "save_template"].includes(cmd.action)
        ? template(data.body, cmd.action === "save_template")
        : data.keys
          ? agents(data.keys, data.runtime_unavailable, parts()[1], data.catalog)
          : cmd.action === "list"
            ? portfolio(data.projects)
            : detail(data.projects[0]);
      const oldTasks = [...root.querySelectorAll(".s-task input")];
      const index = oldTasks.findIndex(c => c.dataset.entry === cmd.entry);
      root.replaceChildren(page);
      if (cmd.action === "query") {
        const report = root.querySelector(".data-postgres");
        if (report) {
          for (const section of report.querySelectorAll("details")) section.open = true;
          report.scrollIntoView({block:"start"});
        }
      }
      if (parts()[1] === "tasks") {
        root.inert = false;
        const checks = [...root.querySelectorAll(".s-task input")];
        const match = checks.find(c => c.dataset.entry === cmd.entry);
        const next = Math.max(0, Math.min(index, checks.length - 1));
        (match || checks[next] || root.querySelector('[aria-keyshortcuts="n"]'))?.focus();
      }
      if (["list", "create", "edit"].includes(cmd.action))
        window.scrollTo(0, 0);
    } catch (e) {
      if (seq !== request) return;
      const d = root.querySelector("dialog");
      if (d) {
        d.querySelector(".s-error")?.remove();
        d.append(el("p", "s-error", e.message));
      } else {
        notice.textContent = e.message;
        notice.scrollIntoView();
        if (!root.querySelector("a"))
          root.replaceChildren(
            link("Back to portfolio", ""),
            btn("Retry", route),
          );
      }
    } finally {
      if (seq === request) {
        root.inert = false;
        root.removeAttribute("aria-busy");
      }
    }
  }
  function form(action, project, fields, label, values = {}, extra = {}, onSaved) {
    const f = el("form", "s-form");
    for (const [name, title, options] of fields) {
      const steps = name === "implementation_notes";
      const multi = steps || name === "description" || name === "sql" || (name === "body" && ["task", "log"].includes(action));
      const i = document.createElement(
        options ? "select" : multi ? "textarea" : "input",
      );
      if (options)
        for (const x of options)
          i.add(Array.isArray(x) ? new Option(x[1], x[0]) : new Option(x, x));
      if (name === "credential") {
        i.type = "password";
        i.autocomplete = "new-password";
      }
      if (name === "image") i.type = "url";
      i.name = name;
      if (values[name]) i.value = values[name];
      i.required =
        !["external_id", "category", "domain"].includes(name) ||
        action === "cron";
      if (steps || name === "runner" || name === "description") i.required = false;
      if (extra.provider === "github") i.required = name !== "credential";
      i.maxLength =
        name === "sql"
          ? 8000
          : name === "body"
            ? action === "log"
              ? 4000
              : 300
            : name === "credential"
              ? (extra.provider === "google-ads" ? 8192 : 1024)
              : name === "image"
                ? 2048
                : name === "category"
                  ? 60
                  : name === "runner" ? 100 : 253;
      if (name === "description") i.maxLength = 1000;
      if (steps) {
        i.maxLength = 4000;
        i.setAttribute("aria-label", title);
        f.append(implementation(i));
        continue;
      }
      f.append(el("label", multi ? "s-wide" : "", title, i));
    }
    if (action === "query") f.append(btn("Add query", () => {
      const sql = f.elements.sql;
      const count = sql.value.split("\n-- report:").length;
      if (count >= 8) return;
      sql.value += "\n-- report: query_" + (count + 1) + "\nSELECT ";
      sql.rows = Math.max(8, sql.value.split("\n").length + 1);
      sql.focus();
      sql.setSelectionRange(sql.value.length, sql.value.length);
    }));
    f.append(el("button", "btn btn-primary", label));
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      if (!v.category) delete v.category;
      if (
        ["connect", "connect_app"].includes(action) &&
        values.sources?.[v.provider || extra.provider] &&
        !confirm("Replace this connection?")
      )
        return;
      run({ action, project, ...v, ...extra }, onSaved);
    };
    return f;
  }
  const total = (a) => a.reduce((s, n) => s + n, 0);
  const dayMs = 86400000;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const ranges = new Map();
  function lateSources(p) {
    const sources = Object.entries(p.sources || {});
    return sources.filter(([,v]) => !v.synced || Date.now() - Date.parse(v.synced) > 36 * 3600000)
      .map(([k]) => sourceTypes[k]?.[0] || k);
  }
  function health(p) {
    const sources = Object.entries(p.sources || {});
    const stale = lateSources(p);
    const events = p.sources?.sentry?.snapshot?.events;
    const day = iso(Date.now() - dayMs);
    const last = events?.[day];
    const previous = events?.[iso(Date.now() - 2 * dayMs)];
    const parts = [];
    if (stale.length) parts.push("Sync overdue or pending: " + stale.join(", "));
    else parts.push(sources.length ? sources.length + " sources synced within 36h" : "No sources connected");
    if (last == null) parts.push("No error data");
    else {
      parts.push(last.toLocaleString() + (last === 1 ? " error" : " errors") + " yesterday" + (previous == null ? "" : " vs " + previous.toLocaleString() + " the day before"));
    }
    const a = link(parts.join(" · "), p.id + "/data");
    a.className = "pulse-health" + (stale.length || last > previous ? " attention" : "");
    a.title = "Yesterday’s Sentry events vs the prior day. Check source freshness in Data.";
    return a;
  }
  function overview(p) {
    const today = Date.parse(iso(Date.now()));
    const end = iso(today - dayMs);
    const saved = ranges.get(p.id) || { preset: "7" };
    const picker = el("select", "");
    picker.setAttribute("aria-label", "Chart range");
    for (const [value, label] of [
      ["1", "24 hours"], ["7", "7 days"], ["30", "30 days"],
      ["year", "1 year"], ["ytd", "YTD"], ["custom", "Custom"],
    ]) picker.add(new Option(label, value));
    picker.value = saved.preset;
    const input = (label, value) => {
      const field = el("input", "");
      field.type = "date";
      field.max = end;
      field.value = value;
      field.setAttribute("aria-label", label);
      return field;
    };
    const from = input("From", saved.from || iso(today - 30 * dayMs));
    const to = input("Through", saved.to || end);
    const controls = row(from, to);
    const charts = el("div", "overview-plots");
    const all = catalog(p);
    const layout = btn("Full width", () => {
      const wide = charts.classList.toggle("overview-wide");
      layout.textContent = wide ? "Two columns" : "Full width";
    });
    const dates = new Intl.DateTimeFormat("en-US", {month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
    const info = fold("About dates", el("p", "",
      "Charts use complete UTC days. Search Console uses Pacific time and may lag. Google Ads uses the account time zone. Each comparison uses the preceding period of equal length."));
    const caption = note("");
    caption.setAttribute("aria-live", "polite");
    function draw() {
      const preset = picker.value;
      controls.hidden = preset !== "custom";
      let start = iso(today - dayMs * (Number(preset) || 1));
      let through = end;
      if (preset === "year") {
        const d = new Date(today);
        d.setUTCFullYear(d.getUTCFullYear() - 1);
        start = iso(d);
      } else if (preset === "ytd") start = iso(today).slice(0, 4) + "-01-01";
      else if (preset === "custom") {
        start = from.value;
        through = to.value;
      }
      if (!start || !through || start > through || through > end) {
        caption.textContent = preset === "ytd" ? "No complete days yet this year." : "Choose complete dates in order, through " + end + ".";
        charts.replaceChildren();
        return;
      }
      ranges.set(p.id, {preset, from: from.value, to: to.value});
      caption.textContent = dates.formatRange(new Date(start), new Date(through));
      const highlights = new Map(keyCharts(p, all).filter(Boolean).map(c => [c,null]));
      const grid = metrics(p, { start, through, preset }, all, highlights);
      const summary = el("div", "overview-summary");
      for (const card of highlights.values()) {
        if (card) summary.append(card);
      }
      const length = Date.parse(through) - Date.parse(start) + dayMs;
      const previous = dates.formatRange(new Date(Date.parse(start) - length), new Date(Date.parse(start) - dayMs));
      charts.replaceChildren(note("Compared with " + previous), summary, grid);
    }
    picker.onchange = from.onchange = to.onchange = draw;
    draw();
    return el("section", "overview", health(p),
      el("div", "overview-tools", caption, info, layout, picker), controls, charts);
  }

  const shortNames = {
    codebases_generated: "Builds", codebases: "Builds", nonstaff_codebases: "User builds",
    verified_signups: "Verified", failed_builds: "Failures", links_first_seen: "New links",
    sites_added: "New sites", pages_first_seen: "New pages", projects_added: "New listings",
    repos_parsed: "Parsed", lists_added: "New lists", reviews_run: "Reviews",
    below_five: "Under 5★", five_star: "5 stars", repo_update_emails_sent: "Updates",
    "github:pulls": "PRs", listmonk: "Subs", directory: "Listings", sentry: "Errors",
    mailgun: "Emails", "google-ads": "Ad spend", "openseo:Impressions": "Impr.",
  };
  function describe(c) {
    const [provider] = c.id.split(":");
    const key = c.id.split(":").at(-1);
    const net = c.balance && !c.id.startsWith("posthog-");
    const name = (Object.hasOwn(shortNames,c.id) && shortNames[c.id]) || (provider === "postgres" && Object.hasOwn(shortNames,key) && shortNames[key])
      || (c.balance && !net ? "Visitors" : c.label.replace(/^Closing · /, ""));
    const method = net ? "Net change between adjacent days, not gross additions."
      : c.balance ? "Distinct pageview IDs per day. Headline shows the latest day. Changes compare the last day of each period."
      : "Daily values. Headline sums reported days.";
    const source = sourceTypes[provider];
    return { ...c, provider, net, name: (net ? "Δ " : "") + name,
      description: source[0] + " · " + c.label + ". " + (provider === "postgres" ? "" : source[2] + ". ") + method };
  }
  function help(description) {
    const b = el("button", "metric-help", "?");
    b.type = "button";
    b.setAttribute("aria-label", description);
    const tip = el("div", "metric-tip", description);
    tip.hidden = true;
    const hide = () => { tip.hidden = true; };
    const show = () => {
      tip.hidden = false;
      const r = b.getBoundingClientRect();
      tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left - 20)) + "px";
      tip.style.top = (r.bottom + tip.offsetHeight + 10 < innerHeight ? r.bottom + 5 : r.top - tip.offsetHeight - 5) + "px";
    };
    b.onmouseenter = b.onfocus = b.onclick = show;
    b.onmouseleave = b.onblur = hide;
    b.onkeydown = e => { if (e.key === "Escape") hide(); };
    return el("div", "metric-hint", b, tip);
  }
  function plot(c, windowRange, highlights) {
    const {name:label, provider, currency} = c;
    const gauge = c.balance && !c.net;
    const risk = c.id === "sentry" || c.id.endsWith(":failed_builds");
    const days = {};
    for (const [day,n] of Object.entries(c.days)) {
      if (!Number.isFinite(Date.parse(day)) || !Number.isFinite(n)) continue;
      if (!c.net) days[day] = n;
      else {
        const previous = c.days[iso(Date.parse(day) - dayMs)];
        if (Number.isFinite(previous)) days[day] = n - previous;
      }
    }
    const all = Object.entries(days).sort(([a],[b]) => a.localeCompare(b));
    const through = windowRange?.through || all.at(-1)?.[0];
    const start = windowRange?.start || (through && iso(Date.parse(through) - 29 * dayMs));
    const entries = all.filter(([day]) => day >= start && day <= through);
    const cls = windowRange ? "s-metric data-" + provider : "s-metric";
    const title = el("div", "metric-name", el(windowRange ? "h3" : "small", "", label),
      help(c.description + (entries.length ? " " + entries.length + " days reported through " + entries.at(-1)[0] + "." : "")));
    const titleRow = windowRange ? el("div", "overview-label", title, note(sourceTypes[provider][0])) : title;
    if (!entries.length)
      return el("div", cls, titleRow, note(c.net ? "Need adjacent days" : "No data in this range"));
    const a = entries.map(([, n]) => n);
    const fmt = currency
      ? new Intl.NumberFormat(undefined, { style: "currency", currency })
      : new Intl.NumberFormat();
    const format = (n) =>
      fmt.format(
        n / (currency ? 10 ** fmt.resolvedOptions().maximumFractionDigits : 1),
      );
    const period = windowRange ? 1 + (Date.parse(through) - Date.parse(start)) / dayMs : 7;
    const recent = all.filter(([day]) => day <= through).slice(-2 * period);
    const comparable = recent.length === 2 * period && recent.every(([day], i) =>
      Date.parse(through) - Date.parse(day) === (2 * period - 1 - i) * dayMs);
    const aggregate = rows => gauge ? rows.at(-1)?.[1] : total(rows.map(([,n]) => n));
    const current = aggregate(recent.slice(-period));
    const prior = aggregate(recent.slice(0,period));
    const diff = comparable ? current - prior : 0;
    const delta = !comparable ? "" : !diff ? "Flat" : (diff > 0 ? "+" : "−") +
      (prior > 0 && !c.net ? (Math.round(Math.abs(diff / prior) * 100) || "<1") + "%" : format(Math.abs(diff)));
    const tone = !diff || c.id === "google-ads" ? "" : (diff > 0) !== risk ? "gain" : "loss";
    const headline = format(aggregate(entries));
    const meter = el(
      "div",
      cls,
      titleRow,
      el(
        "div",
        "",
        el("strong", "", headline),
        el("span", tone, delta),
        ...(windowRange && comparable ? [note("vs " + format(prior))] : []),
      ),
    );
    const partial = windowRange && entries.length !== period;
    if (partial) meter.append(note("Partial · " + entries.length + " of " + period + " days available"));
    if (highlights?.has(c)) {
      const jump = el("button", "overview-jump", note(label), el("b", "", partial ? "Partial" : headline),
        el("span", tone, partial ? entries.length + "/" + period + " days" : delta || "No baseline"));
      jump.type = "button";
      jump.onclick = () => {
        meter.scrollIntoView({block:"center"});
        svg.focus({preventScroll:true});
      };
      highlights.set(c, jump);
    }
    const last = (windowRange ? entries : all).findLast(([,n]) => n !== 0)?.[0];
    const stamp = last ? (c.net ? "Changed " : "Last ") + (windowRange ? last : last.slice(5)) : c.net ? "No change" : "No activity";
    const lag = !windowRange && Date.parse(through) < Date.parse(iso(Date.now())) - 2 * dayMs;
    const activity = el("small", lag ? "metric-last attention" : "metric-last",
      lag ? "To " + through.slice(5) : stamp);
    meter.append(activity);
    meter.children[1].title =
      entries[0]?.[0] +
      " – " +
      entries.at(-1)?.[0] +
      (comparable
        ? " · Current: " + format(current) + " · Previous: " + format(prior)
        : "");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 124 30");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-label", label + " · " + format(gauge ? a.at(-1) : total(a)));
    const min = Math.min(...a, 0),
      range = Math.max(...a, 0) - min || 1;
    const count = 1 + (Date.parse(through) - Date.parse(start)) / dayMs;
    const points = a.map((n, i) => [
      2 + 120 * ((Date.parse(entries[i][0]) - Date.parse(start)) / dayMs + .5) / count,
      27 - (24 * (n - min)) / range,
    ]);
    if (!windowRange) {
      svg.setAttribute("role","img");
      svg.setAttribute("class", "mini-bars");
    }
    const baseline = 27 - (24 * -min) / range;
    const bars = new Map();
    points.forEach(([x, y], i) => {
      const bar = document.createElementNS(svg.namespaceURI, "rect");
      const width = Math.min(12, 96 / count);
      bar.setAttribute("opacity", "0.78");
      bar.setAttribute("x", x - width / 2);
      bar.setAttribute("width", width);
      bar.setAttribute("y", Math.min(y, baseline));
      bar.setAttribute("height", Math.max(.25, Math.abs(y - baseline)));
      if (a[i] < 0 || (risk && a[i])) bar.setAttribute("fill", "var(--danger,#d35f41)");
      else if (!windowRange && Date.parse(through) - Date.parse(entries[i][0]) >= 7 * dayMs)
        bar.setAttribute("fill", "var(--fg-muted)");
      bars.set(entries[i][0], bar);
      const title = document.createElementNS(svg.namespaceURI, "title");
      title.textContent = entries[i][0] + " · " + format(a[i]);
      bar.append(title);
      svg.append(bar);
    });
    if (!windowRange) {
      meter.append(svg);
      return meter;
    }
    const readout = note("");
    const boundsLabel = format(Math.min(...a)) + " – " + format(Math.max(...a));
    const scale = note("Daily range: " + boundsLabel);
    let cursor = count - 1, active;
    svg.setAttribute("role", "slider");
    svg.setAttribute("tabindex", "0");
    svg.setAttribute("aria-valuemin", "0");
    svg.setAttribute("aria-valuemax", count - 1);
    const inspect = (index, visible = true) => {
      cursor = Math.max(0, Math.min(count - 1, index));
      const day = iso(Date.parse(windowRange.start) + cursor * dayMs);
      const value = day + " · " + (Object.hasOwn(days, day) ? format(days[day]) : "No data");
      active?.setAttribute("opacity", "0.78");
      active = bars.get(day);
      active?.setAttribute("opacity", visible ? "1" : "0.78");
      svg.setAttribute("aria-valuenow", cursor);
      svg.setAttribute("aria-valuetext", value);
      readout.textContent = visible ? value : "";
      scale.hidden = visible;
    };
    inspect(cursor, false);
    svg.onfocus = () => inspect(cursor);
    svg.onblur = () => inspect(cursor, false);
    svg.onkeydown = (event) => {
      const offsets = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1, Home:-count, End:count};
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      inspect(cursor + offsets[event.key]);
    };
    svg.onpointermove = (event) => {
      const bounds = svg.getBoundingClientRect();
      inspect(Math.floor(((event.clientX - bounds.left) * 124 / bounds.width - 2) * count / 120));
    };
    svg.onpointerleave = () => inspect(cursor, document.activeElement === svg);
    meter.append(svg, el("div", "overview-axis", note(windowRange.start), scale, readout, note(windowRange.through)));
    return meter;
  }
  function table(rows) {
    if (!rows.length) return note("No rows");
    const columns = Object.keys(rows[0]);
    const t = el(
      "table",
      "",
      el("tr", "", ...columns.map((x) => el("th", "", x))),
    );
    for (const r of rows)
      t.append(
        el(
          "tr",
          "",
          ...columns.map((x) =>
            el(
              "td",
              "",
              typeof r[x] === "string" ? r[x] : (JSON.stringify(r[x]) ?? ""),
            ),
          ),
        ),
      );
    return el("div", "s-scroll", t);
  }
  // Stable IDs follow the source, not a translated label or JSON key order.
  function catalog(p) {
    const charts = [];
    for (const provider of ["posthog-us", "posthog-eu", "openseo", "stripe", "listmonk", "directory", "sentry", "mailgun", "google-ads", "postgres"]) {
      const d = p.sources?.[provider]?.snapshot;
      if (!d) continue;
      const add = (id, label, days, currency, balance = false) => charts.push({ id, label, days, currency, balance });
      if (provider === "sentry") {
        add(provider, "Error events", d.events);
      } else if (provider === "mailgun") {
        add(provider, "Emails accepted · outgoing", d.outgoing);
      } else if (provider === "google-ads") {
        const digits = new Intl.NumberFormat(undefined, {style: "currency", currency: d.currency})
          .resolvedOptions().maximumFractionDigits;
        add(provider, "Google Ads spend", Object.fromEntries(Object.entries(d.micros)
          .map(([day, cost]) => [day, cost / (10 ** (6 - digits))])), d.currency);
      } else if (d.days) {
        const both = p.sources["posthog-us"] && p.sources["posthog-eu"];
        const region = both ? " · " + provider.slice(-2).toUpperCase() : "";
        add(provider, "Pageviews" + region, d.days);
        // Summing daily distinct IDs would count returning visitors multiple times.
        if (d.visitors) add(provider + ":visitors", "Daily unique visitors" + region, d.visitors, null, true);
      } else if (provider === "openseo") {
        for (const key of ["Clicks", "Impressions"])
          if (d.series?.[key]) add(provider + ":" + key, key, d.series[key]);
      } else if (provider === "stripe") {
        const currencies = Object.keys(d.minor_units || {}).sort();
        for (const cc of currencies)
          add("stripe:" + cc, "Net " + cc.toUpperCase(), d.series?.[cc] || { [d.from]: d.minor_units[cc] }, cc);
        if (!currencies.length)
          add("stripe", "Payments", Object.fromEntries(Array.from({ length: d.day_count || 30 },
            (_, i) => [iso(Date.parse(d.from) + dayMs * i), 0])));
      } else if (provider === "listmonk") {
        add(provider, "Confirmed subscribers", d.confirmed, null, true);
      } else if (provider === "directory") {
        add(provider, "Projects listed", d.listed, null, true);
      } else if (d.rows) {
        for (const [name, {rows}] of [["", d], ...Object.entries(d.reports || {})]) {
          for (const key of Object.keys(rows[0] || {}).sort()) {
            if (key === "day" || !rows.every(r => typeof r[key] === "number" && typeof r.day === "string")) continue;
            const days = Object.fromEntries(rows.map(r => [r.day, r[key]]));
            if (Object.keys(days).length === rows.length)
              add("postgres:" + (name ? name + ":" : "") + key,
                (name ? name + " · " : "") + key.replaceAll("_", " "), days, null, name === "Closing");
          }
        }
      }
    }
    // Match the server's UTC window. Never project zeros past a stale sync.
    const synced = p.sources?.github?.synced;
    if (synced) {
      const anchor = Date.parse(synced);
      const days = {};
      for (let i = 366; i > 0; i--) {
        const day = iso(anchor - i * dayMs);
        days[day] = p.pr_days?.[day] ?? 0;
      }
      charts.push({ id: "github:pulls", label: "PRs shipped", days });
    }
    return charts.map(describe);
  }
  function selectedCharts(p, all) {
    if (!p.charts) return all;
    // A Stripe account with no payments yet has no currency to select.
    return p.charts.flatMap(id => all.filter(c => c.id === id ||
      (id === "stripe" && c.id.startsWith("stripe:") && !p.charts.includes(c.id))));
  }
  function metrics(p, full = null, all = catalog(p), highlights) {
    const grid = el("div", "s-metrics");
    const chosen = selectedCharts(p, all);
    const available = c => !c.net || Object.keys(c.days).length > 1;
    const order = full ? [...chosen, ...all.filter(c => !chosen.includes(c))].filter(available)
      : chosen.filter(available).slice(0,8);
    for (const c of order) {
      const chart = plot(c,full,highlights);
      if (full && c.id === "sentry") {
        const last = Object.entries(p.sources.sentry.snapshot.issues || {}).sort().filter(([day]) => day >= full.start && day <= full.through).at(-1);
        if (last) chart.append(note(last[1] + " distinct issues · " + last[0]));
      }
      grid.append(chart);
    }
    if (full) {
      for (const [provider, s] of Object.entries(p.sources || {})) {
        if (provider === "github") continue;
        if (!s.snapshot) grid.append(note(provider + " · pending"));
        else if (s.snapshot.rows && !all.some(c => c.id.startsWith("postgres:")))
          grid.append(note(s.snapshot.rows.length + " SQL rows"));
        else if (provider === "openseo" && !s.snapshot.series)
          grid.append(note(s.snapshot.clicks + " clicks · " + s.snapshot.impressions + " impressions"));
      }
    }
    if (!grid.childElementCount && chosen.length) grid.append(note("Awaiting daily history"));
    if (!grid.childElementCount)
      grid.append(all.length ? note("No charts selected") : link("Connect data", p.id + "/data"));
    if (full) grid.classList.add("s-large");
    return grid;
  }
  function orderedChoices(all, chosen, showSource = false) {
    const enabled = new Set(chosen);
    const order = [...chosen, ...all.filter(c => !enabled.has(c))];
    const list = el("div", "s-chart-options");
    function draw() {
      list.replaceChildren();
      order.forEach((c, i) => {
        const check = el("input", "");
        check.type = "checkbox";
        check.value = c.id;
        check.checked = enabled.has(c);
        check.onchange = () => check.checked ? enabled.add(c) : enabled.delete(c);
        const move = (step, text) => {
          const j = i + step;
          const button = btn(step < 0 ? "↑" : "↓", () => {
            [order[i], order[j]] = [order[j], order[i]];
            draw();
            const buttons = list.children[j].querySelectorAll?.("button");
            if (!buttons) return;
            (buttons[step < 0 ? 0 : 1].disabled ? list.children[j].querySelector("input") : buttons[step < 0 ? 0 : 1]).focus();
          });
          button.disabled = !order[j];
          button.setAttribute("aria-label", "Move " + c.label + " " + text);
          return button;
        };
        list.append(row(el("label", "", check, c.label, showSource ? note(c.id.split(":")[0]) : ""),
          move(-1, "up"), move(1, "down")));
      });
    }
    draw();
    return {list, selected: () => order.filter(c => enabled.has(c)).map(c => c.id)};
  }
  function chartEditor(p, onSaved) {
    const all = catalog(p);
    const chosen = selectedCharts(p, all);
    const {list, selected} = orderedChoices(all, chosen, true);
    if (!all.length && !p.charts)
      return box(note("No charts available yet. Connect a source or wait for its first sync."), link("View data sources", p.id + "/data"));
    return box(
      note("Projects shows the first 8 available charts in your chosen order. Overview follows this order, then shows the rest. Balances need two adjacent days."),
      list,
      row(btn("Restore defaults", () => run({action:"reset_charts", project:p.id}, onSaved)),
        btn("Save charts", () => run({action:"save_charts", project:p.id,
          charts:selected()}, onSaved))));
  }
  function implementation(content) {
    return el("details", "s-implementation", el("summary", "", "Implementation notes"), content);
  }

  function template(body, saved) {
    // Keep source order independent of the grouped, filtered view.
    const items = body ? body.split(/\r?\n/).map(line => line.split("\t")) : [];
    const search = el("input", "");
    search.type = "search";
    search.value = "";
    search.placeholder = "Search checklist…";
    search.setAttribute("aria-label", "Search checklist");
    const nav = el("nav", "tpl-nav");
    nav.setAttribute("aria-label", "Checklist groups");
    const list = el("div", "tpl-list");
    const status = el("span", "tpl-status");
    status.setAttribute("role", "status");
    const add = shortcut("n", btn("+ Add item", () => edit()));
    const save = btn("Save template", () => {
      if (!items.length && !confirm("Start new projects without a checklist?")) return;
      const body = items.map(fields => fields.join("\t")).join("\n");
      if (new TextEncoder().encode(body).length > 32000) {
        status.textContent = "Template exceeds 32 KB. Shorten descriptions or notes.";
        return;
      }
      run({action: "save_template", body});
    });
    save.classList.add("btn-primary");
    save.disabled = true;
    let active = "";
    status.textContent = saved ? "Template saved" : "";

    function edit(entry) {
      const fields = ["Group", "Item name", "Description", "Implementation notes"];
      const limits = [60, 300, 1000, 4000];
      const inputs = fields.map((title, i) => {
        const input = el(i < 2 ? "input" : "textarea", "");
        input.value = entry?.[i] ?? (i === 0 ? active : "");
        input.required = i < 2;
        input.maxLength = limits[i];
        input.setAttribute("aria-label", title);
        return input;
      });
      const groups = el("datalist", "");
      groups.id = "tpl-groups";
      for (const name of new Set(items.map(item => item[0]))) groups.append(el("option", "", name));
      inputs[0].setAttribute("list", groups.id);
      const error = el("span", "s-error");
      error.setAttribute("role", "alert");
      const form = el("form", "s-form tpl-editor", groups,
        ...inputs.map((input, i) => i === 3 ? implementation(input) : el("label", "", fields[i], input)),
        error);
      function finish() {
        form.closest("dialog").close();
        save.disabled = false;
        status.textContent = "Unsaved changes";
        draw();
        save.focus({preventScroll:true});
      }
      const remove = btn("Remove item", () => {
        if (!confirm("Remove “" + entry[1] + "” from this template?")) return;
        items.splice(items.indexOf(entry), 1);
        finish();
      });
      remove.classList.add("tpl-remove");
      form.append(row(entry ? remove : "", el("button", "btn btn-primary", entry ? "Apply changes" : "Add item")));
      form.onsubmit = event => {
        event.preventDefault();
        const values = inputs.map(input => input.value.trim().replace(/[\r\n\t]+/g, " "));
        for (const [i, value] of values.entries()) {
          if ((!value && i < 2) || new TextEncoder().encode(value).length > limits[i]) {
            error.textContent = fields[i] + (value ? " exceeds " + limits[i] + " bytes." : " is required.");
            if (i === 3) inputs[i].closest("details").open = true;
            inputs[i].focus();
            return;
          }
        }
        while (!values.at(-1)) values.pop();
        if (entry) items[items.indexOf(entry)] = values;
        else items.push(values);
        if (active) active = values[0];
        search.value = "";
        finish();
      };
      dialog(entry ? "Edit item" : "New checklist item", form);
    }

    function draw() {
      const groups = new Map();
      for (const item of items) {
        if (!groups.has(item[0])) groups.set(item[0], []);
        groups.get(item[0]).push(item);
      }
      if (!groups.has(active)) active = "";
      add.disabled = items.length >= 100;
      nav.replaceChildren();
      list.replaceChildren();
      function filter(name, count) {
        const button = btn(name || "All items", () => {
          active = name;
          draw();
          nav.querySelector('[aria-pressed="true"]').focus();
          list.scrollIntoView?.({block: "start"});
        });
        button.append(note(String(count)));
        button.setAttribute("aria-pressed", String(active === name));
        nav.append(button);
      }
      filter("", items.length);
      const query = search.value.trim().toLowerCase();
      for (const [name, entries] of groups) {
        filter(name, entries.length);
        if (active && name !== active) continue;
        const matches = entries.filter(entry => entry.some(field => field.toLowerCase().includes(query)));
        if (!matches.length) continue;
        const section = el("section", "tpl-group", el("h2", "", name, note(String(matches.length))));
        for (const entry of matches) {
          const [, title, description, steps] = entry;
          const copy = el("div", "", el("h3", "", title));
          if (description) copy.append(el("p", "", description));
          if (steps) copy.append(implementation(el("p", "", steps)));
          const change = btn("Edit", () => edit(entry));
          change.setAttribute("aria-label", "Edit " + title);
          section.append(el("article", "", copy, change));
        }
        list.append(section);
      }
      if (!list.childElementCount) list.append(el("p", "tpl-empty",
        items.length ? "No matches. Try another search or group." : "Add the first item to your template."));
    }
    search.oninput = draw;
    draw();
    return el("div", "s-template",
      shortcut("p", link("← Portfolio", "")),
      el("h1", "", "Checklist template"),
      el("p", "tpl-intro", "New projects start with this checklist. Changes won’t affect existing projects."),
      el("div", "tpl-tools", search, status, add, save),
      el("div", "tpl-layout", nav, list));
  }

  // Only compare like-for-like seven-day windows. A gap isn't a zero.
  function scanWeek(c, today) {
    if (!c) return {};
    const sum = offset => {
      let value = 0;
      for (let i = 1; i <= 7; i++) {
        const date = today - (offset + i) * dayMs;
        const n = c.days[iso(date)];
        const before = c.net ? c.days[iso(date - dayMs)] : 0;
        if (!Number.isFinite(n) || !Number.isFinite(before)) return null;
        value += n - before;
      }
      return value;
    };
    const current = sum(0), prior = sum(7);
    return { c, current, prior, diff: current == null || prior == null ? null : current - prior };
  }

  function scanCell({c, current, prior, diff}, label) {
    const value = el("div", "scan-value");
    value.setAttribute("data-label", label);
    if (!c || current == null) {
      value.append(note(c ? "Partial" : "—"));
      value.title = c ? "Missing one or more days this week" : "No source";
      return value;
    }
    const change = diff == null ? "No baseline" : !diff ? "Flat"
      : (diff > 0 ? "+" : "−") + (prior > 0 && !c.net
        ? (Math.round(Math.abs(diff / prior) * 100) || "<1") + "%"
        : Math.abs(diff).toLocaleString());
    const risk = c.id === "sentry";
    value.append(el("b", "", current.toLocaleString()),
      el("span", !diff ? "" : (diff > 0) !== risk ? "gain" : "loss", change));
    value.title = c.label + " · Previous week: " + (prior == null ? "Incomplete" : prior.toLocaleString());
    return value;
  }

  function keyCharts(p, all) {
    const chosen = selectedCharts(p, all);
    const views = c => /^posthog-(us|eu)$/.test(c.id);
    const primary = chosen.find(c => ["postgres","directory","listmonk"].includes(c.provider)
      && !c.id.endsWith(":failed_builds"));
    return [primary, chosen.find(views) || all.find(views),
      all.find(c => c.id === "github:pulls"), all.find(c => c.id === "sentry")];
  }

  function scanProject(p, today) {
    const [product, traffic, shipped, errors] = keyCharts(p, catalog(p)).map(c => scanWeek(c, today));
    const late = lateSources(p);
    // Triage thresholds only; every measured change is still visible.
    const spike = errors.diff >= 10;
    const drop = [product, traffic].find(({prior, current, diff}) =>
      diff < 0 && ((prior > 0 && current <= 0) ||
        (-diff >= 5 && -diff >= Math.abs(prior) * 0.2)));
    const growth = [product, traffic].find(m => m.diff > 0);
    const trendLabel = m => m.c.net ? m.c.name.slice(2) + " change" : m.c.name;
    const signal = late.length ? late.length + (late.length === 1 ? " sync overdue" : " syncs overdue")
      : spike ? "+" + errors.diff.toLocaleString() + " errors"
      : drop ? trendLabel(drop) + " down"
      : !errors.c || errors.current == null ? "No error data"
      : growth && product.diff < 0 ? "Mixed trends"
      : growth ? trendLabel(growth) + " up"
      : shipped.current > 0 ? "PRs shipped" : "No clear trend";
    return {p, product, traffic, shipped, errors, signal,
      review: Boolean(late.length || spike || drop),
      data: Boolean(late.length || spike || (!drop && errors.current == null))};
  }

  let portfolioOrder = "traffic:desc";
  function portfolio(items) {
    const add = shortcut(
      "n",
      btn("+ Project", () =>
        dialog(
          "New project",
          form(
            "create",
            undefined,
            [["name", "Project name"]],
            "Create project",
          ),
        ),
      ),
    );
    const today = Date.parse(iso(Date.now()));
    const projects = items.map(p => scanProject(p, today));
    const flagged = projects.filter(x => x.review).length;
    const growing = projects.filter(x => x.product.diff > 0).length;
    const comparable = projects.filter(x => x.product.diff != null).length;
    const out = el("div", "scan", row(el("h1", "", "Portfolio"), row(link("Checklists", "checklists"), add)));
    if (!items.length) {
      out.append(heading("Create your first project."));
      return out;
    }
    const sort = el("select", "");
    const fields = [
      ["traffic", "Pageviews"], ["product", "Product"], ["shipped", "PRs shipped"],
      ["errors", "Errors"], ["pending", "Open tasks"], ["name", "Project"],
    ];
    for (const [key, label] of fields) {
      for (const direction of ["desc", "asc"]) {
        const desc = direction === "desc";
        const order = key === "name" ? (desc ? "Z–A" : "A–Z") : (desc ? "highest first" : "lowest first");
        const option = el("option", "", label + " · " + order);
        option.value = key + ":" + direction;
        sort.add(option);
      }
    }
    const review = el("option", "", "Needs review first");
    review.value = "review:desc";
    sort.add(review);
    sort.value = portfolioOrder;
    const range = n => iso(today - n * dayMs).slice(5);
    out.append(el("div", "scan-tools",
      el("b", "", flagged + " of " + items.length + " to review"),
      help("Review: overdue sync (36h), 10+ additional errors, or a product or pageview drop of at least 20% and 5 units, or from positive to zero or below. Product uses the first selected database, directory or subscriber chart. Δ means net change. — means no source."),
      note(growing + "/" + comparable + " product metrics up · " + range(7) + " – " + range(1) + " vs " + range(14) + " – " + range(8) + " · UTC"),
      el("label", "scan-sort", "Sort by", sort)),
      el("div", "scan-grid scan-head", ...["Project", "Signal", "Product", "Pageviews", "PRs shipped", "Errors"].map(t => el("span", "", t))));
    const list = el("div", "");
    out.append(list);
    function renderRows() {
      portfolioOrder = sort.value;
      const [key, direction] = portfolioOrder.split(":");
      const factor = direction === "desc" ? -1 : 1;
      const value = x => key === "pending" ? x.p.pending
        : key === "review" ? Number(x.review) : x[key].current;
      const ordered = projects.slice().sort((a, b) => {
        const names = a.p.name.localeCompare(b.p.name);
        if (key === "name") return factor * names;
        const left = value(a), right = value(b);
        if (left == null || right == null) return Number(left == null) - Number(right == null) || names;
        return factor * (left - right) || names;
      });
      list.replaceChildren(...ordered.map(({p, product, traffic, shipped, errors, signal, review, data}, i) => {
        const a = link(p.name, p.id);
        if (i < 9) shortcut(String(i + 1), a);
        const status = link(signal, p.id + (data ? "/data" : ""));
        status.className = review ? "scan-alert" : "scan-status";
        const section = el("section", "scan-project",
          el("div", "scan-grid",
            el("div", "", heading(a), note(p.pending + " open · " + p.ready + "/" + p.total + " checks")),
            status, scanCell(product, product.c?.name || "Product"), scanCell(traffic, "Pageviews"),
            scanCell(shipped, "PRs shipped"), scanCell(errors, "Errors")));
        return section;
      }));
    }
    sort.onchange = renderRows;
    renderRows();
    return out;
  }
  function serviceEditor(service = {}) {
    const f = el("form", "s-form s-service-form");
    function input(key, label, max, type = "text") {
      const field = el("input", "");
      field.type = type;
      field.maxLength = max;
      field.value = service[key] || "";
      f.append(el("label", "", label, field));
      return field;
    }
    const name = input("name", "Service", 100);
    name.required = true;
    const category = input("category", "Category", 60);
    const body = input("body", "What we use it for", 500);
    const image = input("image", "Logo · HTTPS URL", 2048, "url");
    image.pattern = "https://.+";
    const billing = el("select", "");
    for (const [key, title] of Object.entries(periods))
      billing.add(new Option(title, key));
    billing.value = service.billing || "unknown";
    f.append(el("label", "", "Billing", billing));
    const currency = input("currency", "Currency", 3);
    currency.pattern = "[A-Za-z]{3}";
    currency.value ||= "USD";
    const amount = input("amount", "Amount per period or unit", 14, "number");
    amount.min = "0";
    amount.max = "9999999999.99";
    amount.step = "0.01";
    if (service.amount_cents != null) amount.value = service.amount_cents / 100;
    billing.onchange = () => {
      currency.disabled = amount.disabled = ["unknown", "free"].includes(billing.value);
      amount.required = !amount.disabled && billing.value !== "usage";
    };
    billing.onchange();
    const basis = input("basis", "Plan, usage unit or source", 200);
    const actions = row(el("button", "btn", "Save service"));
    if (service.entry) actions.append(btn("Remove", () => {
      if (confirm("Remove " + service.name + " from this directory?"))
        run({ action: "remove_service", entry: service.entry });
    }));
    f.append(actions);
    f.onsubmit = e => {
      e.preventDefault();
      run({ action: "save_service", entry: service.entry, name: name.value,
        category: category.value, body: body.value, image: image.value,
        billing: billing.value, currency: currency.value || "USD", basis: basis.value,
        amount_cents: amount.disabled || !amount.value ? null : Math.round(amount.valueAsNumber * 100) });
    };
    dialog(service.entry ? "Edit service" : "Add service", f);
  }

  const periods = { unknown: "Unknown", free: "Free", monthly: "Monthly",
    annual: "Annual", estimate: "Est. / month", sponsored: "Sponsored / month",
    usage: "Usage", once: "One-time" };
  function services(items) {
    shortcuts.set("p", () => go(""));
    const add = shortcut("n", btn("Add service", () => serviceEditor()));
    const money = (currency, cents) => currency + " " +
      (cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    function costs(entries) {
      const byCurrency = new Map();
      for (const s of entries) {
        if (!["monthly", "annual", "estimate"].includes(s.billing)) continue;
        const total = byCurrency.get(s.currency) || { fixed: 0, variable: 0 };
        if (s.billing === "estimate") total.variable += s.amount_cents;
        else total.fixed += s.amount_cents * (s.billing === "annual" ? 1 : 12);
        byCurrency.set(s.currency, total);
      }
      return [...byCurrency].sort(([a], [b]) => a.localeCompare(b));
    }
    const grid = el("div", "s-services");
    const group = el("select", "");
    group.setAttribute("aria-label", "Group services by");
    group.add(new Option("Group by category", "category"));
    group.add(new Option("Group by billing", "billing"));
    group.add(new Option("No grouping", "none"));
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Find a service or category";
    search.setAttribute("aria-label", search.placeholder);
    const filter = el("select", "");
    filter.setAttribute("aria-label", "Filter billing");
    filter.add(new Option("All billing types", ""));
    for (const [key, title] of Object.entries(periods)) filter.add(new Option(title, key));
    const cards = new Map(items.map(s => {
      const logo = el("span", "s-avatar s-logo", s.name[0]);
      if (s.image) {
        const img = el("img", "");
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.onerror = () => logo.replaceChildren(s.name[0]);
        img.src = s.image;
        logo.replaceChildren(img);
      }
      const price = s.amount_cents == null ? periods[s.billing] :
        money(s.currency, s.amount_cents) + " · " + periods[s.billing];
      const edit = btn("Edit", () => serviceEditor(s));
      edit.setAttribute("aria-label", "Edit " + s.name);
      return [s, box(el("div", "s-identity", logo, el("div", "", heading(s.name), note(s.category))),
        el("p", "", s.body), row(el("div", "", el("strong", "", price), el("div", "", note(s.basis))), edit))];
    }));
    function draw() {
      const term = search.value.trim().toLowerCase();
      const groups = new Map();
      for (const s of items) {
        if (filter.value && filter.value !== s.billing) continue;
        if (![s.name, s.category, s.body, s.basis].join(" ").toLowerCase().includes(term)) continue;
        const label = group.value === "category" ? s.category || "Uncategorized" :
          group.value === "billing" ? periods[s.billing] : "";
        const key = label.toLowerCase();
        if (!groups.has(key)) groups.set(key, { label, entries: [] });
        groups.get(key).entries.push(s);
      }
      grid.replaceChildren();
      for (const { label, entries } of [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))) {
        const section = el("section", "s-service-group");
        if (label) {
          const totals = costs(entries).map(([currency, t]) =>
            (t.variable ? "≈ " : "") + money(currency, t.fixed / 12 + t.variable) + " / month");
          section.append(row(el("h2", "", label, note(String(entries.length))), note(totals.join(" · "))));
        }
        section.append(el("div", "s-grid s-directory", ...entries.map(s => cards.get(s))));
        grid.append(section);
      }
      if (!groups.size) grid.append(note(items.length ? "No matching services." : "Add your first service to track its purpose and cost."));
    }
    group.onchange = filter.onchange = search.oninput = draw;
    draw();
    const summary = box(note("Monthly budget · all services"));
    const totals = costs(items);
    for (const [currency, { fixed, variable }] of totals) {
      const annual = fixed + variable * 12;
      summary.append(row(heading((variable ? "≈ " : "") + money(currency, annual / 12) + " / month"),
        note(money(currency, annual) + " / year")));
      if (variable) summary.append(note(money(currency, fixed / 12) + " fixed + " + money(currency, variable) + " estimated per month"));
    }
    if (!totals.length) summary.append(heading("No monthly costs recorded"));
    summary.append(el("div", "", note(items.length + " services · " +
      items.filter(s => s.billing === "unknown").length + " unknown · excludes sponsored, metered and one-time charges")));
    return el("div", "", row(el("h1", "", "Services"), add), summary,
      row(search, row(el("div", "", group), el("div", "", filter))), grid);
  }

  function agentAvatar(k) {
    const initial = (k.name || k.label || "?").slice(0, 1).toUpperCase();
    const avatar = el("span", "ag-avatar", initial);
    avatar.setAttribute("aria-hidden", "true");
    if (k.image) {
      const img = el("img", "");
      img.referrerPolicy = "no-referrer";
      img.alt = "";
      img.onerror = () => avatar.replaceChildren(initial);
      img.src = k.image;
      avatar.replaceChildren(img);
    }
    return avatar;
  }

  function uptime(seconds) {
    const days = Math.floor(seconds / 86400);
    return (days ? days + "d " : "") + Math.floor(seconds / 3600) % 24 + "h " +
      Math.floor(seconds / 60) % 60 + "m";
  }

  function agentState(k, unavailable) {
    if (k.runtime) return "Online";
    if (unavailable || Object.hasOwn(k, "runtime")) return "Cannot verify";
    return k.release ? "Last report" : "Not linked";
  }
  function statusBadge(state) {
    return el("span", "ag-status" + (state === "Online" ? " ag-ok" :
      state === "Cannot verify" ? " ag-warn" : ""), state);
  }
  function needsReview(k) {
    const c = k.runtime?.crons;
    return k.runtime === null || (c && (c.failed || c.overdue));
  }
  function jobSchedule(schedule) {
    const [expr, zone] = schedule.split(" · ");
    const m = /^(\d+) (\d+) \* \* (\*|1-5|0-6|[0-7])$/.exec(expr);
    if (!m || !zone) return schedule;
    const days = {"*":"Daily", "0-6":"Daily", "1-5":"Weekdays"};
    const day = days[m[3]] || ["Sun","Mon","Tue","Wed","Thu","Fri","Sat","Sun"][m[3]];
    return day + " at " + m[2].padStart(2,"0") + ":" + m[1].padStart(2,"0") + " · " + zone;
  }
  function jobPicker(job, catalog, selected, matches, save) {
    const find = el("input", "");
    find.type = "search";
    find.placeholder = "Search projects or domains";
    find.setAttribute("aria-label", find.placeholder);
    const list = el("div", "job-options");
    const error = el("p", "s-error");
    error.setAttribute("role","alert");
    const form = el("div", "job-picker", el("strong","",job.name),
      note("Only the Studio link changes. The schedule and agent stay the same."), find, list, error);
    function option(id, title, detail) {
      const b = btn("", async () => {
        if (form.inert) return;
        form.inert = true;
        error.textContent = "";
        try {
          await save(id);
          form.closest("dialog")?.close();
        } catch {
          error.textContent = "Could not save this match. Check the connection and try again.";
        } finally { form.inert = false; }
      });
      b.append(el("span","",el("strong","",title),note(detail)),id===selected?"✓":"");
      b.setAttribute("aria-pressed",String(id===selected));
      return b;
    }
    function filter() {
      const q = find.value.toLowerCase().trim();
      const results = catalog.filter(p => [p.name,p.domain].join(" ").toLowerCase().includes(q))
        .sort((a,b)=>Number(matches.includes(b.id))-Number(matches.includes(a.id)));
      list.replaceChildren(...results.map(p => option(p.id,p.name,
        (matches.includes(p.id) ? "Suggested · " : "") + (p.domain || "Link project"))));
      if (!results.length) list.append(note(q ? "No matching projects." : "No projects yet."));
      if (!q) list.append(option("auto","Use automatic matching","Follow future matches"),
        option(null,"Keep unassigned","Skip automatic matching for this job"));
    }
    filter();
    find.oninput = filter;
    dialog("Assign project",form);
  }
  // Match purpose before channel (cold email campaign ≠ generic marketing).
  // Use only the collector's safe display label, never payloads or agent roles.
  const topicRules = [
    // Specific workflows win over generic words like campaign, review or sync.
    ["Agent Maintenance", /\b(memory|dreaming|self improvement|skill updates?|(agent|openclaw) (maintenance|updates?|upgrades?|cleanup|health|version))\b/],
    ["Infrastructure", /\b(infrastructure|health ?checks?|uptime|backups?|heartbeat|watchdog|incidents?|outages?|sentry|security|ssl|tls|server (health|monitoring|maintenance)|disk space)\b/],
    ["Customer Support", /\b(chatwoot|support|help ?desk|(customer|user) (inquir(y|ies)|feedback|follow ?ups?|tickets?|questions?))\b/],
    ["Personal", /\b(personal|travel|flights?|itinerary|appointments?|relocation)\b/],
    ["Directory Management", /\b(directory|directories|listings?)\b/],
    ["Reporting", /\b(reporting|reports?|briefings?|digests?|summar(y|ies)|recaps?|(daily|weekly|monthly|quarterly) reviews?)\b/],
    ["Paid Acquisition", /\b(ads|ad (spend|budget|campaigns?|optimization)|paid (acquisition|search|social|traffic|marketing)|campaign optimi[sz]ation|ppc|cpc|roas|googleads)\b/],
    ["Business Strategy", /\b(business strategy|strategic planning|experiments?|growth (initiatives?|strategy|planning)|(business|growth|market) opportunit(y|ies)|opportunity (identification|discovery|review)|a ?b tests?|roadmap)\b/],
    ["Outreach", /\b(outreach|cold (e ?mails?|dm|calls?)|prospect(s|ing)?|leads?|link building|pitches|follow ?ups?)\b/],
    ["Finance", /\b(finance|billing|invoices?|expenses?|accounting|revenue|payouts?|bookkeeping|tax|reconciliation|budget)\b/],
    ["SEO", /\b(seo|openseo|gsc|search console|search performance|keywords?|backlinks?|indexnow|indexing|sitemap|serps?|rankings?|webmaster)\b/],
    ["Social Media", /\b(social|twitter|tweets?|x (posts?|threads?|replies|mentions?|engagement)|linkedin|reddit|instagram|tiktok|community engagement|smm)\b/],
    ["General Marketing", /\b(marketing|campaigns?|distribution|gtm)\b/],
    ["Content", /\b(content|blogs?|articles?|editorial|newsletters?|drafts?|publishing|copywriting|write|writing|posts?)\b/],
    ["Engineering", /\b(prs?|pull requests?|builds?|deploy(ment)?s?|github|ci|releases?|code review|dependencies|tests?|bugs?)\b/],
    ["Analytics", /\b(analytics|posthog|metrics|traffic|pageviews?|conversions?|funnels?|kpis?)\b/],
    ["Research", /\b(research|candidates?|discovery|sourcing|scrap(e|ing)|competitors?|scouting)\b/],
    ["Personal", /\bcalendar\b/],
    ["Operations", /\b(logs?|cleanup|maintenance|sync|monitor(ing)?|health|dispatch|inbox|reminders?|status|operations)\b/],
  ];
  function cronTopic(name) {
    const title = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
    return topicRules.find(([, pattern]) => pattern.test(title))?.[0] || "Other";
  }
  function addJob(groups, topic, item, warning = false) {
    if (!groups.has(topic)) groups.set(topic, {items:[], warnings:0});
    const group = groups.get(topic);
    group.items.push(item);
    if (warning) group.warnings++;
  }
  function showTopics(list, groups, labels = []) {
    const topics = [...groups.keys()].filter(t => t !== "Other").sort();
    if (groups.has("Other")) topics.push("Other");
    for (const topic of topics) {
      const {items, warnings} = groups.get(topic);
      const section = fold(topic);
      section.className = "job-topic";
      section.open = true;
      const title = section.firstChild;
      title.append(el("span","job-count",String(items.length)));
      if (warnings) title.append(el("span","ag-warn",warnings +
        (warnings === 1 ? " needs attention" : " need attention")));
      if (labels.length) section.append(el("div","job-grid job-head",...labels.map(t=>el("span","",t))));
      section.append(...items);
      list.append(section);
    }
  }

  function cronDetail(k, j, agent, label, status, topic) {
    const dash = "—";
    const when = (t) => (t ? date(t) : dash);
    const pair = (name, value) => [el("dt", "", name), el("dd", "", value ?? dash)];
    const list = (...pairs) => el("dl", "", ...pairs.flat());
    const title = el("h2", "", j.name);
    title.id = "cron-detail-title";
    const close = btn("×", () => dialog.close());
    close.classList.add("cron-detail-close");
    close.setAttribute("aria-label", "Close job details");
    const live = el("div", "cron-detail-live");
    live.setAttribute("aria-live", "polite");
    const dialog = el("dialog", "cron-detail", el("div", "cron-detail-body",
      el("header", "", title, close),
      list(
        pair("Agent", agent),
        pair("Project", label),
        pair("Topic", topic),
        pair("Status", status),
        pair("Schedule", j.schedule),
        pair("Last run", when(j.last)),
        pair("Next run", when(j.next)),
        pair("ID", el("code", "", j.id))),
      live));
    dialog.setAttribute("aria-labelledby", title.id);
    const abort = new AbortController();
    dialog.addEventListener("close", () => {
      abort.abort();
      dialog.remove();
    });
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
    root.append(dialog);
    dialog.showModal();
    if (j.removed) {
      live.append(note("Inactive job. Live configuration is not available."));
      return;
    }
    live.setAttribute("aria-busy", "true");
    live.append(note("Loading configuration…"));
    const secs = (ms) => (ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s");
    fetch("/dashboard/studio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: abort.signal,
      body: JSON.stringify({ action: "cron_detail", entry: k.entry, external_id: j.id }),
    }).then((r) => {
      if (!r.ok || r.redirected) throw Error();
      return r.json();
    }).then((d) => {
      const model = d.model
        ? d.model + (d.inherited ? " (inherited)" : "")
        : d.inherited ? "Inherited default" : null;
      const prompt = d.prompt == null
        ? note("No prompt supplied or hidden for privacy.")
        : el("pre", "ph-no-capture ph-mask", d.prompt);
      if (d.prompt != null) prompt.tabIndex = 0;
      live.replaceChildren(
        list(
          pair("Configured model", model),
          pair("Kind", d.kind),
          pair("Thinking", d.thinking),
          pair("Timeout", d.timeout_s == null ? null : d.timeout_s + " s"),
          pair("Last duration", d.duration_ms == null ? null : secs(d.duration_ms)),
          pair("Consecutive errors", d.errors == null ? null : String(d.errors))),
        note("Individual runs may use a fallback model."),
        el("h3", "", "Prompt"),
        prompt,
        ...(d.truncated ? [note("Prompt truncated.")] : []),
        note("Checked · " + (d.checked ? date(d.checked * 1000) : dash)));
    }).catch((e) => {
      if (e.name === "AbortError") return;
      const error = el("p", "cron-detail-error", "Configuration unavailable right now.");
      error.setAttribute("role", "alert");
      live.replaceChildren(error);
    }).finally(() => live.removeAttribute("aria-busy"));
  }
  function cronInventory(keys, catalog, project) {
    const projects = new Map(catalog.map(p => [p.id, p.name]));
    const panel = el("section", "ag-panel discovered");
    const list = el("div", "job-list");
    const filters = el("div", "ag-filters");
    const groups = project ? ["Linked","Inactive"] : ["All","Unassigned","Review","Linked","Inactive"];
    let active = typeof location !== "undefined" && parts()[2]==="unassigned" && !project ? "Unassigned" : groups[0];
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Search jobs, agents or projects";
    search.setAttribute("aria-label", search.placeholder);
    const feedback = el("span","job-notice");
    feedback.setAttribute("role","status");
    const labels = ["Job & schedule","Status","Last run","Next run","Project"];
    const clock = new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
    function when(t, label) {
      const field = el("div","job-time",note(label),t ? clock.format(t) : "—");
      if (t) field.title = date(t);
      return field;
    }
    function render() {
      const rows = [];
      for (const k of keys) {
        for (const j of Object.values(k.inventory || {})) {
          const fixed = Object.hasOwn(k.choices || {}, j.id);
          const matches = j.matches.filter(id => projects.has(id));
          const assigned = fixed ? k.choices[j.id] : matches.length === 1 ? matches[0] : null;
          if (project && assigned !== project) continue;
          const group = j.removed ? "Inactive" : assigned ? "Linked" :
            !fixed && matches.length > 1 ? "Review" : "Unassigned";
          rows.push({k,j,fixed,assigned,matches,group});
        }
      }
      filters.replaceChildren(...groups.map(group => {
        const n = rows.filter(r => group === "All" || r.group === group).length;
        const b = btn(group + " · " + n, () => {active = group; render();});
        b.setAttribute("aria-pressed",String(group===active));
        return b;
      }));
      list.replaceChildren();
      const topics = new Map();
      for (const {k,j,fixed,assigned,matches,group} of rows) {
        const agent = k.name || k.label;
        const label = projects.get(assigned);
        const status = j.removed ? "Inactive" : !j.enabled ? "Disabled" : j.overdue ? "Overdue" :
          ({ok:"Success",error:"Failed",skipped:"Skipped",pending:"Pending"})[j.status] || "Pending";
        const topic = cronTopic(j.name);
        if ((active !== "All" && group !== active) ||
            ![topic,j.name,j.id,agent,label,j.schedule,jobSchedule(j.schedule),status].join(" ").toLowerCase().includes(search.value.trim().toLowerCase())) continue;
        const title = btn(j.name, () => cronDetail(k,j,agent,label,status,topic));
        title.className = "job-inspect";
        title.setAttribute("aria-haspopup","dialog");
        title.title = j.id;
        const info = el("div","job-info",title,el("div","job-meta",
          ...(keys.length>1 ? [link(agent,"agents/"+k.entry)," · "] : []),
          jobSchedule(j.schedule)));
        if (j.name.startsWith("Protected job")) info.append(note("ID · "+j.id.slice(0,8)));
        if (!k.fresh) info.append(el("div","ag-warn","Last known · "+date(k.observed*1000)));
        const state = el("span","job-state "+(status==="Success"?"ag-ok":
          ["Failed","Overdue"].includes(status)?"ag-warn":status==="Pending"?"ag-skipped":"ag-muted"),status);
        const controls = el("div","job-controls");
        if (label) controls.append(link(label,assigned+"/crons"));
        if (!j.removed) {
          const choose = async value => {
            const response = await fetch("/dashboard/studio",{method:"POST",
              headers:{"Content-Type":"application/json"},cache:"no-store",
              body:JSON.stringify({action:"cron_choice",entry:k.entry,external_id:j.id,
                status:value==="auto"?"auto":"pin",project:value==="auto"?null:value})});
            if (!response.ok || response.redirected) throw Error();
            const updated = (await response.json()).keys.find(key=>key.entry===k.entry);
            if (!updated) throw Error();
            Object.assign(k,updated);
            render();
            feedback.textContent = value==="auto" ? "Automatic matching restored" :
              value ? "Linked to "+projects.get(value) : "Kept unassigned";
          };
          const change = btn(label ? (fixed?"Pinned":"Auto")+" · Change" : fixed?"Unassigned · Change":"+ Assign project",
            ()=>jobPicker(j,catalog,fixed?assigned:"auto",matches,choose));
          change.classList.add(label?"job-change":"job-assign");
          change.setAttribute("aria-label",(label?"Change project":"Assign project")+" for "+j.name);
          controls.append(change);
          if (group==="Review") controls.append(note(matches.length+" suggestions"));
        } else controls.append(note("Removed "+date(j.removed*1000)));
        addJob(topics,topic,el("article","job-grid job-row",info,state,when(j.last,"Last run"),
          when(!j.removed && j.enabled && j.next,"Next run"),controls),["Failed","Overdue"].includes(status));
      }
      showTopics(list,topics,labels);
      if (!topics.size) list.replaceChildren(el("p","ag-empty",search.value?"No jobs match your search.":"No jobs in this view."));
    }
    render();
    search.oninput = render;
    panel.append(row(heading("OpenClaw jobs"),project?link("All jobs →","agents/crons"):search),
      row(filters,feedback),list,note("Topics are inferred from job names. Run times are local. Project assignments only change Studio."));
    if (keys.some(k => k.runtime === null || (k.inventory && !k.fresh) || (k.runtime && !k.inventory)))
      panel.prepend(el("p","ag-warn","Some sources are unavailable. Last known jobs are retained."));
    return panel;
  }
  async function projectJobs(target, id) {
    try {
      const response = await fetch("/dashboard/studio", {method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"agents"}),cache:"no-store"});
      if (!response.ok) throw Error();
      const data = await response.json();
      target.replaceChildren(cronInventory(data.keys,data.catalog || [],id));
      if (data.runtime_unavailable) target.prepend(note("Live status unavailable."));
    } catch { target.replaceChildren(note("Could not check connected agents. Refresh to retry.")); }
  }
  function agentProfile(k, unavailable, catalog) {
    const back = link("← All agents", "agents");
    if (!k) return el("div", "ag", back, el("h1", "", "Agent not found"),
      el("p", "", "This profile is no longer available to your account."));
    const name = k.name || k.label;
    const edit = btn(k.name ? "Edit profile" : "Set up agent", () =>
      dialog(k.name ? "Edit " + name : "Set up agent",
        form("agent", undefined, [
          ["name", "Name"], ["role", "Role"], ["body", "Description"], ["image", "Image · HTTPS URL"],
        ], "Save profile", k, { entry: k.entry })));
    const r = k.runtime;
    const state = agentState(k, unavailable);
    const info = (...fields) => el("dl", "ag-info", ...fields.map(([title,value]) =>
      el("div", "", el("dt", "", title), el("dd", "", value))));
    const panels = el("div", "ag-panels");
    const page = el("div", "ag ag-profile",
      row(back, el("div", "ag-tools", shortcut("r", btn("Refresh", route)), shortcut("e", edit))),
      el("div", "ag-hero", agentAvatar(k), el("div", "",
        el("div", "ag-title", el("h1", "", name), statusBadge(state)),
        el("p", "ag-role", k.role || "Needs setup"))),
      el("p", "ag-about", k.body || "Set up this profile to identify its work in Studio."), panels);
    if (r) {
      const c = r.crons;
      const metrics = [["Successful", c.ok, "ok"], ["Failed", c.failed, "failed"],
        ["Skipped", c.skipped, "skipped"], ["Unconfirmed", c.pending, "pending"]];
      const bar = el("div", "ag-bar");
      bar.setAttribute("aria-hidden", "true");
      for (const [,value,tone] of metrics) {
        if (!value) continue;
        const segment = el("span", "ag-" + tone);
        segment.style.flexGrow = value;
        bar.append(segment);
      }
      panels.append(
        el("section", "ag-panel", heading("OpenClaw"),
          info(["Release", r.release], ["Default model", r.model || "Not shared"],
            ["Gateway uptime", uptime(r.uptime_s)], ["Checked", date(r.checked * 1000)]),
          el("p", "ag-hint", "Read-only connection · Results cached for up to 60 seconds.")),
        el("section", "ag-panel", heading("Cron health"),
          c.enabled ? el("div", "ag-total", el("strong", "", c.ok + " of " + c.enabled),
            " enabled jobs succeeded on their last run") : el("p", "ag-muted", "No enabled jobs."),
          bar,
          el("div", "ag-breakdown", ...metrics.map(([label, value, tone]) =>
            el("div", "", el("span", "ag-dot ag-" + tone), label, el("strong", "", String(value))))),
          el("p", "ag-hint" + (c.overdue ? " ag-warn" : ""),
            "Overdue: " + c.overdue + " · More than 15 minutes late and not running.")));
    } else {
      panels.append(el("section", "ag-panel", heading("OpenClaw"),
        el("p", "ag-muted", state === "Cannot verify" ?
          "Live status is unavailable. Try refreshing in a minute." :
          "No live connection. Uptime and cron results aren’t available.")));
      if (k.release) panels.append(el("section", "ag-panel", heading("Historical report"),
        info(["Release", k.release], ["Default model", k.default_model], ["Reported", k.reported_at])));
    }
    if (k.inventory) page.append(cronInventory([k], catalog));
    page.append(fold("Studio identity", info(["Key label", k.label], ["Key prefix", k.prefix])));
    return page;
  }

  function agents(keys, unavailable, id, catalog = []) {
    shortcuts.set("p", () => go(""));
    if (id === "crons") return el("div", "ag", row(link("← All agents","agents"), btn("Refresh", route)), el("h1","", "Cron inventory"),
      ...(unavailable ? [note("Live status unavailable.")] : []), cronInventory(keys,catalog));
    if (id) return agentProfile(keys.find(k => k.entry === id), unavailable, catalog);
    const settings = link("Manage API keys ↗", "");
    settings.href = "/settings";
    const grid = el("div", "ag-list");
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Search agents, roles or models";
    search.setAttribute("aria-label", "Find agents");
    const filters = el("div", "ag-filters");
    const count = el("span", "ag-hint");
    count.setAttribute("aria-live", "polite");
    const groups = [["All", () => true], ["Online", k => !!k.runtime],
      ["Needs review", needsReview], ["Not linked", k => !Object.hasOwn(k, "runtime") && !unavailable]];
    let active = 0;
    const tabs = groups.map(([label, match], i) => {
      const b = btn(label, () => { active = i; filter(); });
      b.append(el("span", "", String(keys.filter(match).length)));
      return b;
    });
    filters.append(...tabs);
    const sorted = [...keys].sort((a,b) => Number(!!b.runtime) - Number(!!a.runtime) ||
      (a.name || a.label).localeCompare(b.name || b.label));
    const rows = sorted.map(k => {
      const r = k.runtime;
      const c = r?.crons;
      const name = k.name || k.label;
      const a = link("", "agents/" + k.entry);
      a.className = r ? "ag-line" : "ag-line ag-no-data";
      const cron = c?.enabled ? c.ok + "/" + c.enabled + " OK" : c ? "No jobs" : "—";
      a.append(el("span", "ag-id", agentAvatar(k),
        el("span", "", el("strong", "", name), el("span", "ag-muted", k.role || "Set up profile"))),
        statusBadge(agentState(k, unavailable)),
        el("span", "ag-model", r?.model || (r ? "Not shared" : "—")),
        el("span", "ag-up", r ? uptime(r.uptime_s) : "—"),
        el("span", "ag-cron" + (needsReview(k) ? " ag-warn" : ""), cron,
          ...(c?.failed || c?.overdue ? [el("span", "", c.failed ? c.failed + " failed" : c.overdue + " overdue")] : [])),
        el("span", "ag-next", "›"));
      return {k, a, text:[name, k.role, k.label, k.prefix, k.body, r?.model, r?.release].join(" ").toLowerCase()};
    });
    const columns = el("div", "ag-line ag-columns", ...["Agent","Gateway","Default model","Uptime","Crons"].map(x=>el("span","",x)));
    function filter() {
      const term = search.value.toLowerCase().trim();
      const matches = rows.filter(({k,text}) => groups[active][1](k) && text.includes(term));
      tabs.forEach((b,i) => b.setAttribute("aria-pressed", String(i === active)));
      grid.replaceChildren(columns, ...matches.map(({a})=>a));
      count.textContent = matches.length + " of " + keys.length + " profiles";
      if (!matches.length) grid.append(el("p", "ag-empty", keys.length ? "No matching agents." : "Create an API key in Settings to add your first agent."));
    }
    search.oninput = filter;
    filter();
    const connected = keys.filter(k=>k.runtime);
    const jobs = connected.reduce((n,k)=>n+k.runtime.crons.enabled,0);
    const free = keys.reduce((n,k)=>n+Object.values(k.inventory || {}).filter(j=>
      !j.removed && !Object.hasOwn(k.choices || {},j.id) && !j.matches.length).length,0);
    const stat = (title,number,detail,action) => {
      const b = btn("",action);
      b.classList.add("ag-stat");
      b.append(el("span","",title),el("strong","",String(number)),note(detail+" →"));
      return b;
    };
    return el("div", "ag", row(el("h1", "", "Agents"),
      el("div", "ag-tools", link("Cron inventory", "agents/crons"), settings, shortcut("r", btn("Refresh", route)))),
      ...(unavailable ? [el("p", "ag-warn", "Live OpenClaw status unavailable. Try again in a minute.")] : []),
      el("div","ag-stats",
        stat("Online",connected.length+" / "+keys.length,"Connected agents",()=>tabs[1].onclick()),
        stat("Needs review",keys.filter(needsReview).length,"Check agents",()=>tabs[2].onclick()),
        stat("Enabled jobs",jobs,"Cron inventory",()=>go("agents/crons")),
        stat("To assign",free,"Match projects",()=>go("agents/crons/unassigned"))),
      row(filters,search), grid, row(count, el("span", "ag-hint", "Open a profile for details and settings.")));
  }
  function githubPicker(p) {
    const picker = el("div", "");
    const load = btn("Choose from GitHub App", async () => {
      load.disabled = true;
      status.textContent = "Loading repositories…";
      try {
        const response = await fetch("/dashboard/studio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "github_repos" }),
          cache: "no-store",
        });
        if (!response.ok) throw Error();
        const { repositories } = await response.json();
        if (!repositories.length) {
          status.textContent = "No repositories available. Check the GitHub App installation.";
          return;
        }
        picker.replaceChildren(form(
          "connect_app", p.id,
          [["external_id", "Installed repositories", [["", "Choose a repository…"], ...repositories]]],
          "Connect via GitHub App", p, { provider: "github" },
        ));
      } catch {
        status.textContent = "GitHub App unavailable. Check installation access or connect manually.";
      } finally {
        load.disabled = false;
      }
    });
    const status = note("");
    status.setAttribute("role", "status");
    picker.append(load, status);
    return picker;
  }
  // Inline symbols keep project and provider information off external icon services.
  const analyticsSource = ["Product analytics", "Pageviews and daily unique visitors", "Project ID", "Personal API key",
    "M4 20V12M10 20V4M16 20V9M22 20V15"];
  const sourceTypes = {
    "posthog-us": ["PostHog · US", ...analyticsSource],
    "posthog-eu": ["PostHog · EU", ...analyticsSource],
    openseo: ["OpenSEO", "Organic search", "Clicks and impressions", "Project ID", "Basic authorization header",
      "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6"],
    github: ["GitHub", "Development", "Merged pull requests and default-branch commits", "Repository URL · https://github.com/owner/repo", "Token · optional for public repos",
      "M6 8v9M18 8v1q0 4-6 4t-6 4M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
    stripe: ["Stripe", "Revenue", "Payments and net amounts by currency", "Account ID · optional for single accounts", "Restricted key with Charges read access",
      "M2 5h20v14H2zM2 10h20M6 15h4"],
    listmonk: ["Listmonk", "Newsletter", "Confirmed and pending subscribers", "Approved newsletter alias", "List-read API username:token · not an admin password",
      "M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q6 3 0 6M18 14q4 1 4 6"],
    mailgun: ["Mailgun", "Email", "Outgoing messages accepted for sending, not confirmed deliveries", "Sending domain · mg.example.com", "Stats API key · US region",
      "M2 5h20v14H2zM2 6l10 8L22 6"],
    directory: ["Directory", "Catalog", "Public project listings from an approved sitemap", "Approved directory alias", "",
      "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
    sentry: ["Sentry", "Reliability", "Error events and distinct issues", "Organization slug:project ID · team:123", "Read token",
      "M2 12h5l3-9 4 18 3-9h5"],
    "google-ads": ["Google Ads", "Advertising", "Spend, clicks and impressions for selected campaigns", "Customer ID:campaign ID,campaign ID · digits without hyphens", "Read-only service account JSON: email, rsa_hex (PKCS#1 DER), developer_token, manager ID as manager",
      "M3 9h5l12-5v16L8 15H3zM6 15l2 6h4l-2-5M8 9v6"],
    postgres: ["PostgreSQL", "Database", "Up to eight read-only SQL reports", "Approved target alias", "Dedicated read-only password",
      "M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0M3 6v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0"],
  };

  function sourceIcon(path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const symbol = document.createElementNS(svg.namespaceURI, "path");
    symbol.setAttribute("d", path);
    svg.append(symbol);
    return svg;
  }

  function sourceDialog(p, provider) {
    const [name, , description, identifier, credential] = sourceTypes[provider];
    const current = p.sources?.[provider];
    const fields = [["external_id", identifier]];
    if (credential) fields.push(["credential", credential]);
    const panel = el("div", "data-editor", el("p", "", description + "."));
    if (provider === "github") panel.append(githubPicker(p));
    if (provider === "postgres") {
      fields.push(["sql", "SELECT statement"]);
      panel.append(note("Return up to 366 rows. Use day and numeric columns for charts. SQL and results are visible to agents."));
    }
    const setup = form("connect", p.id, fields, current ? "Replace connection" : "Connect " + name, p, {provider});
    if (current) {
      panel.append(fold("Replace connection", setup));
      const disconnect = btn("Disconnect", () => {
        if (confirm("Disconnect " + name + " from " + p.name + " and remove its credential and metrics?"))
          run({action:"disconnect", project:p.id, provider});
      });
      disconnect.classList.add("tpl-remove");
      panel.append(disconnect);
    } else panel.append(setup);
    dialog((current ? "Manage " : "Connect ") + name, panel);
  }

  function sourceReport(p, provider, s, charts) {
    const d = s.snapshot;
    const body = el("div", "data-body");
    if (provider === "postgres") {
      const rows = d?.rows || [];
      body.append(fold("SQL editor",
        note("Up to 8 queries. Start each additional query with -- report: trials on its own line, then SELECT on the next. Name a report Closing to chart net daily changes from end-of-day balances. Run & save replaces all queries."),
        form("query", p.id, [["sql", "Read-only SQL"]], "Run & save", s, {provider})),
        fold("Results · " + rows.length + " rows", table(rows)));
      for (const [name, report] of Object.entries(d?.reports || {}))
        body.append(fold(name + " · " + report.rows.length + " rows", table(report.rows)));
      return body;
    }
    if (!d) return el("p", "data-body", "Waiting for the first sync.");
    const meters = el("div", "s-metrics");
    for (const c of charts) {
      if (!c.days || c.provider !== provider) continue;
      const meter = plot(c,null);
      meter.querySelector?.("svg")?.setAttribute("preserveAspectRatio", "none");
      meters.append(meter);
    }
    if (meters.childElementCount) body.append(meters);
    if (provider === "github") body.append(link("View shipped work →", p.id + "/shipped"));
    if (provider === "listmonk") body.append(note(d.pending + " unconfirmed"));
    if (provider === "mailgun") body.append(note("Accepted for sending, not confirmed deliveries."));
    if (provider === "openseo" && !d.series) body.append(note(d.clicks + " clicks · " + d.impressions + " impressions"));
    if (provider === "sentry") {
      const latest = Object.keys(d.events || {}).sort().at(-1);
      if (latest) body.append(note(latest + " · " + d.events[latest] + " events across " + d.issues[latest] + " issues"));
    }
    if (provider === "google-ads") body.append(note(d.clicks + " clicks · " + d.impressions +
      " impressions · 30 days through " + Object.keys(d.micros).sort().at(-1) + " · " + d.timezone));
    return body;
  }

  function sources(p) {
    const sources = p.sources || {};
    const types = Object.keys(sourceTypes);
    const connected = types.filter(k => sources[k]);
    const available = types.filter(k => !sources[k]);
    const grid = el("div", "data-grid");
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Search sources…";
    search.setAttribute("aria-label", "Search sources");
    const tabs = el("div", "data-tabs");
    const legend = el("p", "data-legend");
    const out = el("div", "project-data", el("div", "data-tools", tabs, search), legend, grid);
    // Keep SQL results as tables. Arbitrary numeric columns are not necessarily additive.
    const chartSources = {...sources};
    delete chartSources.postgres;
    const charts = catalog({...p, sources: chartSources});
    let showing = connected.length ? connected : available;
    const cards = new Map();
    function card(provider) {
      const [name, area, description, , , icon] = sourceTypes[provider];
      const s = sources[provider];
      const title = s?.snapshot?.mode === "app" ? "GitHub App" : name;
      const identity = el("div", "data-id", sourceIcon(icon),
        el("div", "", el("h3", "", title), note(s?.id || area)));
      const manage = btn(s ? "Manage" : "Connect", () => sourceDialog(p, provider));
      manage.setAttribute("aria-label", (s ? "Manage " : "Connect ") + name);
      const item = el("section", "data-card data-" + provider, identity);
      if (!s) {
        item.append(el("p", "data-body", description), manage);
        return item;
      }
      const stamp = el("time", s.synced ? "data-synced" : "data-pending",
        s.synced ? "Synced " + date(s.synced) : "Pending first sync");
      if (s.synced) {
        stamp.dateTime = s.synced;
        stamp.title = date(s.synced);
        stamp.textContent = "Synced " + new Date(s.synced).toLocaleString(undefined,
          {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"});
      }
      const actions = el("div", "data-actions");
      if (s.snapshot?.mode === "push") actions.append(note("Published by GitHub Actions"));
      else {
        const refresh = btn("Refresh", () => run({action:"refresh", project:p.id, provider}));
        refresh.setAttribute("aria-label", "Refresh " + name);
        actions.append(refresh);
      }
      actions.append(manage);
      item.append(sourceReport(p, provider, s, charts), el("footer", "", stamp, actions));
      return item;
    }
    function draw() {
      const term = (search.value || "").trim().toLowerCase();
      grid.replaceChildren();
      const selected = showing === connected ? "connected" : "available";
      legend.textContent = showing === connected
        ? "Trends compare the last 7 days of data with the previous 7. Sync times are local."
        : "Connect a source to see its metrics here and on the project overview.";
      for (const b of tabs.children) b.setAttribute("aria-pressed", String(b.value === selected));
      for (const key of showing) {
        if (![...sourceTypes[key].slice(0,3), sources[key]?.id].join(" ").toLowerCase().includes(term)) continue;
        if (!cards.has(key)) cards.set(key, card(key));
        grid.append(cards.get(key));
      }
      if (!grid.childElementCount)
        grid.append(el("p", "tpl-empty", term ? "No matches in this view." : showing === connected ?
          "Choose an available source to start tracking this project." : "All sources are connected."));
    }
    for (const [label, items] of [["Connected", connected], ["Available", available]]) {
      const button = btn(label, () => { showing = items; search.value = ""; draw(); });
      button.value = label.toLowerCase();
      button.append(note(String(items.length)));
      tabs.append(button);
    }
    search.oninput = draw;
    draw();
    return out;
  }

  // Render the supported Markdown subset as text nodes, never untrusted HTML.
  // Match the server's field schema; no HTML from agent-authored text.
  const strategyTabs = [
    ["profile", "b", "Business profile"], ["growth", "m", "Growth model"],
    ["experiment", "i", "Experiments"], ["learning", "l", "Learnings"],
  ];
  const labels = {
    customer: "Ideal customer", excluded_customers: "Who we don’t serve",
    alternatives: "Alternatives & competitors", advantage: "Competitive advantage",
    channels: "Acquisition channels", retention: "Retention strategy",
    review: "Next review", owner: "Responsible agent", impact: "Expected business impact",
    criteria: "Success criteria", tasks: "Linked tasks", result: "Actual result",
    date: "Learned on", instructions: "Approved operating limits",
  };
  const caption = k => labels[k] || k[0].toUpperCase() + k.slice(1);
  async function businessRequest(cmd) {
    const response = await fetch("/dashboard/studio", {
      method: "POST", cache: "no-store", headers: {"Content-Type":"application/json"},
      body: JSON.stringify(cmd),
    });
    if (response.redirected) location.assign("/sign-in");
    if (!response.headers.get("content-type")?.includes("json")) throw Error("Check your session and record size.");
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Could not load record.");
    return result;
  }

  function strategyPage(ctx, kind) {
    const {project, schema} = ctx;
    const people = (ctx.assignees || []).map(a => [a.id, a.name]);
    const options = {
      status: schema.status.map(s => [s,caption(s)]),
      confidence: schema.confidence.map(s => [s,caption(s)]),
      owner: [["","Unassigned"],...people],
      experiment: [["","No experiment"],...ctx.experiments.map(e => [e.id,e.data.title])],
      source: [["","Manual"],...Object.keys(ctx.daily).map(s => [s,s])],
    };
    function select(pairs, value) {
      const field = el("select","");
      for (const [id,label] of pairs) field.add(Object.assign(el("option","",label), {value:id}));
      if (value) field.value = value;
      return field;
    }
    function edit(type, record) {
      const data = record?.data || {};
      const form = el("form","s-form strategy-form");
      const error = el("p","s-error");
      const readers = {};
      function control(k, initial, short = false) {
        const day = ["date","review","start","end","deadline"].includes(k);
        const input = options[k] ? select(options[k],initial) : el(day || short ? "input" : "textarea","");
        if (day) input.type = "date";
        if (!options[k]) input.value = initial || "";
        if (["title","lesson","evidence","name"].includes(k)) input.required = true;
        return [el("label","",caption(k),input), () => input.value.trim()];
      }
      for (const k of type === "limits" ? ["instructions"] : schema[type]) {
        if (k === "metrics") {
          const list = el("div","strategy-wide");
          const rows = new Map();
          const add = metric => {
            const panel = box(heading(rows.size ? "Supporting metric" : "North Star"));
            const fields = {};
            for (const key of ["name","source","current","target","deadline"]) {
              const [label,read] = control(key,metric[key],true);
              fields[key] = read;
              panel.append(label);
            }
            if (rows.size) panel.append(btn("Remove metric",() => { rows.delete(panel); panel.remove(); }));
            rows.set(panel,fields);
            list.append(panel);
          };
          (data.metrics || [{}]).forEach(add);
          form.append(note("A connected source replaces manual current with yesterday’s UTC value. Missing data stays unknown."),
            list,btn("Add supporting metric",()=>add({})));
          readers.metrics = () => [...rows.values()].map(readFields);
        } else if (k === "tasks") {
          const group = el("fieldset","strategy-wide",el("legend","",caption(k)));
          const checks = ctx.tasks.map(task => {
            const input = Object.assign(el("input",""),{type:"checkbox",checked:!!data.tasks?.includes(task.id),value:task.id});
            group.append(el("label","",input,task.body));
            return input;
          });
          if (checks.length) form.append(group);
          readers.tasks = () => checks.filter(c=>c.checked).map(c=>c.value);
        } else {
          const [label, read] = control(k,data[k],["title","budget"].includes(k));
          form.append(label);
          readers[k] = read;
        }
      }
      function readFields(fields) {
        return Object.fromEntries(Object.entries(fields).map(([k,read])=>[k,read()]).filter(([,v])=>v !== ""));
      }
      const submit = el("button","btn","Save");
      form.append(note("Markdown supported · 16 KB per record"),error,submit);
      form.onsubmit = async e => {
        e.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          await businessRequest({action:"save_"+type,project,entry:record?.id,version:record?.version,data:readFields(readers)});
          if (form.isConnected) { form.closest("dialog").close(); route(); }
        } catch (err) { error.textContent = err.message; }
        finally { submit.disabled = false; }
      };
      dialog(type === "limits" ? "Operating limits" : caption(type),form);
    }

    function card(r, archived=false) {
      const d = r.data;
      const title = d.title || d.lesson || (r.kind === "limits" ? "Operating limits" : r.kind === "profile" ? "Business profile" : "Growth model");
      const panel = box(row(heading(title),note([r.project_name,d.status || d.confidence,r.actor,date(r.created),"v"+r.version].filter(Boolean).join(" · "))));
      if (d.metrics) d.metrics.forEach((m,i)=>{
        const value = archived ? m.current : ctx.readings[i];
        panel.append(box(note(i ? "Supporting metric" : "North Star"),heading(m.name),
          row(el("strong","",String(value ?? "Unknown")),note("Target: "+(m.target || "Not set")+(m.deadline ? " by "+m.deadline : ""))),
          note(m.source ? m.source+(archived ? "" : " · "+ctx.dates.at(-1)) : "Manual")));
      });
      for (const [key,value] of Object.entries(d)) {
        if (!value || ["metrics","title","lesson","status","confidence"].includes(key)) continue;
        if (key === "tasks") {
          for (const id of value) panel.append(row(link(ctx.tasks.find(t=>t.id===id)?.body || id,project+"/tasks")));
          continue;
        }
        const shown = options[key]?.find(([id])=>id===value)?.[1] || value;
        panel.append(note(caption(key)),markdown(shown));
      }
      if (!archived) {
        if (r.project_id !== project) panel.append(link("Open project learnings",r.project_id+"/learning"));
        else panel.append(row(btn("Edit",()=>edit(r.kind,r)),btn("History",()=>{
          const list = el("div","");
          dialog("Version history",list);
          paginate(list,{action:"strategy_history",project,category:r.kind,entry:r.id},true);
        })));
      }
      return panel;
    }
    async function paginate(list,cmd,archive=false) {
      try {
        const {results,next_offset} = await businessRequest(cmd);
        if (!results.length) list.append(note("No matches."));
        results.forEach(r=>list.append(card(r,archive)));
        if (next_offset) {
          const more = btn("More",()=>{ more.remove(); paginate(list,{...cmd,offset:next_offset},archive); });
          list.append(more);
        }
      } catch (err) { list.append(el("p","s-error",err.message)); }
    }
    const view = el("div","strategy");
    if (kind === "profile" || kind === "growth") {
      for (const type of kind === "profile" ? ["profile","limits"] : ["growth"]) {
        if (type === "limits") view.append(note("Owner only · These notes do not grant permissions or change automation."));
        view.append(ctx[type] ? card(ctx[type]) : box(btn("Set "+(type==="limits"?"operating limits":type),()=>edit(type))));
      }
      return view;
    }
    const learning = kind === "learning";
    const agent = select([["","All agents"],...people]);
    const filter = select([["",learning?"All confidence levels":"All statuses"],...options[learning?"confidence":"status"]]);
    agent.setAttribute("aria-label","Agent");
    filter.setAttribute("aria-label",learning?"Confidence":"Status");
    const bar = el("form","s-form",agent,filter);
    const list = el("div","");
    const query = el("input","");
    query.placeholder = "Search learnings";
    query.setAttribute("aria-label",query.placeholder);
    const scope = select([["local","This project"],["all","All projects"]]);
    scope.setAttribute("aria-label","Search scope");
    if (learning) bar.append(query,scope,el("button","btn","Search"));
    function draw() {
      const results = el("div","");
      list.replaceChildren(results);
      if (learning && scope.value === "all") {
        paginate(results,{action:"learnings",body:query.value,agent_id:agent.value || undefined,filter:filter.value || undefined});
        return;
      }
      const records = (learning ? ctx.learnings : ctx.experiments).filter(r=>
        (!agent.value || [r.key_id,r.data.owner].includes(agent.value)) &&
        (!filter.value || (r.data.status || r.data.confidence)===filter.value) &&
        JSON.stringify(r.data).toLowerCase().includes(query.value.toLowerCase()));
      records.forEach(r=>results.append(card(r)));
      if (!records.length) results.append(note(learning?"No learnings here yet. Record a finding with evidence.":"No matching experiments. Start with a hypothesis and a success criterion."));
    }
    bar.onsubmit = e=>{ e.preventDefault(); draw(); };
    agent.onchange = filter.onchange = scope.onchange = draw;
    view.append(shortcut("n",btn("New "+kind,()=>edit(kind))),bar,list);
    draw();
    return view;
  }

  function markdown(body) {
    const block = el("div", "s-md");
    let code = null, list = null;
    for (const line of body.split(/\r?\n/)) {
      if (line.startsWith("```")) {
        list = null;
        code = code ? null : el("pre", "");
        if (code) block.append(code);
        continue;
      }
      if (code) {
        code.append(line + "\n");
        continue;
      }
      const bullet = line.match(/^\s*([-*+]|\d+\.)\s+(.+)/);
      if (bullet) {
        const tag = bullet[1].endsWith(".") ? "ol" : "ul";
        if (list?.localName !== tag) {
          list = el(tag, "");
          if (tag === "ol") list.start = parseInt(bullet[1], 10);
          block.append(list);
        }
      } else list = null;
      const item = el(list ? "li" : /^#{1,6} /.test(line) ? "h3" : line.startsWith("> ") ? "blockquote" : "div", "");
      const content = bullet ? bullet[2] : line.replace(/^(#{1,6}|>) /, "");
      for (const token of content.split(
        /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*]+\*|https?:\/\/[^\s<>]+)/g,
      )) {
        const explicit = token.match(/^\[([^\]]+)\]\((https?:\/\/.+)\)$/);
        if (explicit || /^https?:\/\//.test(token)) {
          let href = explicit ? explicit[2] : token.replace(/[.,!?:;]+$/, "");
          if (!explicit && href.endsWith(")") && !href.includes("(")) href = href.slice(0, -1);
          if (!URL.canParse(href)) {
            item.append(token);
            continue;
          }
          const url = new URL(href);
          const a = el("a", "", explicit ? explicit[1] : url.host + url.pathname);
          a.href = url.href;
          a.title = href;
          a.rel = "noreferrer";
          a.target = "_blank";
          item.append(a, explicit ? "" : token.slice(href.length));
        } else if (/^\*\*[^*]+\*\*$/.test(token))
          item.append(el("strong", "", token.slice(2, -2)));
        else if (/^`[^`]+`$/.test(token))
          item.append(el("code", "", token.slice(1, -1)));
        else if (/^\*[^*]+\*$/.test(token))
          item.append(el("em", "", token.slice(1, -1)));
        else item.append(token);
      }
      (list || block).append(item);
    }
    return block;
  }
  function byline(actor, timestamp) {
    const [name, ...key] = (actor || "Account").split(" · ");
    const time = el("time", "", date(timestamp));
    time.dateTime = timestamp;
    return row(el("div", "s-byline",
      el("span", "", name.slice(0, 1).toUpperCase()), el("strong", "", name),
      key.length ? note(key.join(" · ")) : ""), time);
  }
  function historyFeed(events) {
    const feed = fold("Change history · " + events.length);
    feed.className = "s-audit";
    const verbs = {
      task:"Added a task", assign:"Changed assignment", set:"Changed status",
      log:"Logged an update", cron:"Saved a cron", refresh:"Refreshed data",
      connect:"Connected a source", disconnect:"Disconnected a source", query:"Updated SQL report",
      checklist:"Saved a checklist item", process:"Saved a checklist item",
      remove:"Removed an item", edit:"Edited project", create:"Created project",
    };
    for (const h of events) {
      const entry = el("div", "", byline(h.actor, h.created), verbs[h.action] || h.action);
      entry.title = [h.key_id, h.entry_id].filter(Boolean).join(" / ");
      feed.append(entry);
    }
    return feed;
  }
  function shipping(p) {
    const s = p.sources?.github;
    if (!s)
      return box(
        heading("Connect GitHub"),
        link("Add a repository in Data →", p.id + "/data"),
      );
    const base = "https://github.com/" + s.id;
    const repo = el("a", "", s.id + " ↗");
    repo.href = base;
    const out = el("div", "", row(repo, note("Synced " + date(s.synced))));
    for (const [type, label] of [
      ["pulls", "Merged pull requests"],
      ["commits", "Default-branch commits"],
    ]) {
      const isPR = type === "pulls";
      const items = p.shipping?.[type] || [];
      const count = s.snapshot?.[type] || 0;
      const group = box(row(heading(label), note(count + " synced")));
      if (!items.length)
        group.append(
          note(count ? "No more entries on this page." : "None yet."),
        );
      for (const item of items) {
        const a = el(
          "a",
          "",
          (isPR ? "#" + item.ref : item.ref.slice(0, 7)) + "  " + item.title,
        );
        a.href = base + (isPR ? "/pull/" : "/commit/") + item.ref;
        group.append(
          el(
            "article",
            "",
            a,
            el(
              "div",
              "",
              note(
                [item.author, date(item.shipped)].filter(Boolean).join(" · "),
              ),
            ),
          ),
        );
      }
      out.append(group);
    }
    const turn = (n) => {
      offset += n;
      run({ action: "show", project: p.id, offset });
      scrollTo(0, 0);
    };
    if (offset) out.append(btn("Newer", () => turn(-20)));
    if (Math.max(s.snapshot.pulls, s.snapshot.commits) > offset + 20)
      out.append(btn("Older", () => turn(20)));
    return out;
  }
  const checkStatuses = [["open","Open"], ["blocked","Blocked"], ["paused","Paused"], ["done","In place"], ["na","N/A"]];
  const checklistMatrix = (projects, templateBody) => {
    // Rows are keyed by category + body + occurrence, so duplicates line up across projects.
    const keyer = () => {
      const seen = new Map();
      return (category, body) => {
        const k = JSON.stringify([category, body]);
        const n = seen.get(k) || 0;
        seen.set(k, n + 1);
        return k + "\t" + n;
      };
    };
    const groups = new Map(); // category -> rows; template rows are inserted first
    const known = new Set();
    const addRow = (key, { category = "", body = "", description = "", notes = "" }) => {
      if (known.has(key)) return;
      known.add(key);
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push({ key, category, body, description, notes });
    };

    const templateKey = keyer();
    for (const line of (templateBody || "").split(/\r?\n/)) {
      const [category = "", body = "", description = "", notes = ""] = line
        .split("\t")
        .map((s) => s.trim());
      if (!body) continue;
      addRow(templateKey(category, body), { category, body, description, notes });
    }

    const cols = projects.map((p) => {
      const key = keyer();
      const byKey = new Map();
      for (const e of p.entries) {
        const k = key(e.category || "", e.body || "");
        byKey.set(k, e);
        addRow(k, e);
      }
      const selects = [];
      const count = el("small", "cl-count");
      count.title = "done / applicable";
      const recount = () => {
        const done = selects.filter((s) => s.value === "done").length;
        const applicable = selects.filter((s) => s.value && s.value !== "na").length;
        count.textContent = done + "/" + applicable;
      };
      return { p, byKey, selects, count, recount };
    });

    const view = el("div", "cl");

    const cell = (col, item) => {
      const { p } = col;
      const entry = col.byKey.get(item.key);
      let id = entry?.id;
      let saved = entry?.status || "";
      const options = [...(id ? [] : [["", "＋ Add"]]), ...checkStatuses];
      if (!options.some(([value]) => value === saved)) options.push([saved, saved]);
      const select = el(
        "select",
        "",
        ...options.map(([value, label]) => {
          const o = el("option", "", label);
          o.value = value;
          return o;
        }),
      );
      select.value = saved;
      select.setAttribute("aria-label", p.name + ": " + item.category + " / " + item.body);
      const paint = () => {
        select.dataset.status = select.value;
        col.recount();
      };
      select.onchange = async () => {
        const status = select.value;
        if (!status) return;
        const say = (text) => view.isConnected && (notice.textContent = text); // no stale errors after navigation
        select.disabled = true;
        paint();
        say("");
        try {
          if (id) {
            await businessRequest({ action: "set", project: p.id, entry: id, status });
          } else {
            const { category, body, description } = item;
            const result = await businessRequest({
              action: "checklist", project: p.id, category, body, description, status, implementation_notes: item.notes,
            });
            id = result.entry_id;
            select.options[0].remove(); // drop "＋ Add"
            select.value = status;
          }
          saved = status;
        } catch (error) {
          select.value = saved;
          say(error.message);
        } finally {
          select.disabled = false;
          paint();
          if (view.isConnected && document.activeElement === document.body) select.focus();
        }
      };
      select.dataset.status = saved;
      col.selects.push(select);
      return el("td", "cl-cell", select);
    };

    const corner = el("th", "cl-corner", "Item");
    const table = el(
      "table",
      "cl-grid",
      el(
        "thead",
        "",
        el(
          "tr",
          "",
          corner,
          ...cols.map((col) => {
            const th = el("th", "cl-project", link(col.p.name, col.p.id + "/checklist"), col.count);
            th.scope = "col";
            return th;
          }),
        ),
      ),
    );

    for (const [category, items] of groups) {
      const label = el("th", "", el("span", "", category || "Uncategorized"));
      label.colSpan = cols.length + 1;
      table.append(
        el(
          "tbody",
          "",
          el("tr", "cl-cat", label),
          ...items.map((item) => {
            const th = el("th", "cl-item", item.body);
            th.scope = "row";
            th.title = [item.description, item.notes].filter(Boolean).join("\n");
            return el("tr", "", th, ...cols.map((col) => cell(col, item)));
          }),
        ),
      );
    }
    cols.forEach((col) => col.recount());

    view.append(
      row(link("← Projects", ""), link("Edit template", "template")),
      el("h1", "", "Checklists"),
      el("p", "cl-help", "Choose a status to save it. ＋ Add creates a missing item. Totals show items in place out of those that apply."),
      !cols.length ? heading("Create your first project.") : groups.size ? el("div", "cl-wrap", table) : note("No checklist items yet."),
    );
    return view;
  };

  const checkSearch = new Map();
  const checkFilters = new Map();
  const closedGroups = new Set();
  const checklistFields = [
    ["category", "Group"],
    ["body", "Item"],
    ["description", "Description (optional)"],
    ["implementation_notes", "Implementation notes"],
  ];
  function checklist(id, entries) {
    const count = status => entries.filter(e => e.status === status).length;
    const applicable = entries.length - count("na");
    const progress = el("progress", "");
    progress.max = applicable || 1;
    progress.value = count("done");
    progress.setAttribute("aria-label", "Checklist progress");
    const filters = el("div", "check-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Filter checklist by status");
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Search checklist…";
    search.setAttribute("aria-label", "Search checklist");
    search.value = checkSearch.get(id) || "";
    search.oninput = () => {
      checkSearch.set(id, search.value);
      draw(checkFilters.get(id));
    };
    const groups = el("div", "s-checks");
    function draw(filter) {
      const query = search.value.trim().toLowerCase();
      checkFilters.set(id, filter);
      groups.replaceChildren();
      for (const button of filters.children)
        button.setAttribute("aria-pressed", String(filter === button.value));
      for (const [category, items] of [...Object.entries(Object.groupBy(entries, e => e.category))].reverse()) {
        const visible = items.filter(e => filter === "remaining"
          ? e.status !== "done" && e.status !== "na"
          : filter === "all" || e.status === filter).filter(e =>
            [category, e.body, e.description, e.implementation_notes].some(text => text?.toLowerCase().includes(query)));
        if (!visible.length) continue;
        const key = id + "/" + filter + "/" + category;
        const group = fold(category);
        const done = items.filter(e => e.status === "done").length;
        const total = items.filter(e => e.status !== "na").length;
        group.firstChild.append(note(total ? done + " / " + total : "N/A"));
        group.open = !!query || !closedGroups.has(key);
        group.ontoggle = () => {
          if (query || !group.isConnected) return;
          if (group.open) closedGroups.delete(key);
          else closedGroups.add(key);
        };
        for (const e of visible) {
          const select = el("select", "check-status check-" + e.status);
          select.setAttribute("aria-label", "Status of " + e.body);
          for (const [value, label] of statuses) select.add(new Option(label, value));
          select.value = e.status;
          select.onchange = () => {
            run({action: "set", project: id, entry: e.id, status: select.value});
            select.value = e.status;
          };
          const edit = btn("Edit", () => {
            const editor = form("checklist", id, checklistFields, "Save changes", e, {entry: e.id});
            const remove = btn("Remove item", () => {
              if (confirm("Remove " + e.body + "?")) run({action: "remove", project: id, entry: e.id});
            });
            remove.classList.add("tpl-remove");
            editor.append(remove);
            dialog("Edit checklist item", editor);
          });
          edit.setAttribute("aria-label", "Edit " + e.body);
          const title = el("div", "check-copy", el("h3", "", e.body));
          if (e.description) title.append(el("p", "", e.description));
          if (e.implementation_notes) title.append(implementation(el("p", "", e.implementation_notes)));
          group.append(el("article", "", title, el("div", "check-actions", select, edit)));
        }
        groups.append(group);
      }
      if (!groups.childElementCount) {
        groups.append(note(!entries.length ? "Press N to add your first item."
          : query ? "No matches. Try another search or status."
          : filter === "remaining" ? "No remaining items." : "No items in this filter."));
      }
    }
    const statuses = checkStatuses;
    const done = count("done");
    const counts = {remaining: applicable - done, all: entries.length};
    for (const [value, label] of [["remaining", "Remaining"], ["all", "Show all"], ...statuses]) {
      const button = btn(label, () => draw(value));
      button.value = value;
      button.append(note(String(counts[value] ?? count(value))));
      filters.append(button);
    }
    draw(checkFilters.get(id) || "remaining");
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => {
      const current = filters.querySelector('[aria-pressed="true"]');
      if (current && filters.scrollWidth > filters.clientWidth)
        filters.scrollLeft = current.offsetLeft - filters.offsetLeft - 8;
    });
    const summary = el("div", "check-summary",
      el("div", "check-meter", row(heading(applicable ? done + " of " + applicable + " in place" : "No applicable items"),
        applicable ? el("strong", "", Math.round(100 * done / applicable) + "%") : ""),
        applicable ? progress : ""), search);
    return el("div", "s-checklist", summary, filters, groups);
  }
  function sidebarEditor(project, tabs, updateNav) {
    const all = tabs.map(([id, , label]) => ({id, label}));
    const chosen = project.sidebar?.map(id => all.find(c => c.id === id)).filter(Boolean) ?? all;
    let choices = orderedChoices(all, chosen);
    const holder = el("div", "", choices.list);
    const status = el("output", "");
    const save = (sidebar, reset = false) => run({action: "save_sidebar", project: project.id, sidebar}, saved => {
      updateNav(saved.sidebar);
      status.textContent = "Sidebar saved.";
      if (reset) {
        choices = orderedChoices(all, all);
        holder.replaceChildren(choices.list);
      }
    });
    return box(heading("Sidebar pages"),
      note("Choose which pages appear in this project’s menu. Overview stays first and Edit project stays last. Hidden pages still open via links and shortcuts."),
      holder, row(btn("Restore default sidebar", () => save(all.map(c => c.id), true)),
        btn("Save sidebar", () => save(choices.selected())), status));
  }
  function taskTitle(body) {
    return body.split(/\n|(?<=[.!?])\s+/u, 1)[0].trim();
  }
  function taskMatches(task, status, owner, query) {
    return (!status || task.status === status) && (!owner || task.assignee === owner)
      && task.body.toLowerCase().includes(query.trim().toLowerCase());
  }
  let inbox;
  function taskInbox(out, project, entries, choices, add) {
    const id = project.id;
    if (inbox?.id !== id) inbox = {id, status:"open", owner:"", query:""};
    const create = shortcut("n", btn("+ Add task", add));
    create.classList.add("btn-primary");
    const filters = el("div", "check-filters");
    const search = el("input", "");
    search.type = "search";
    search.placeholder = "Search tasks…";
    search.setAttribute("aria-label", "Search tasks");
    search.value = inbox.query;
    const owner = el("select", "");
    owner.setAttribute("aria-label", "Filter by assignee");
    owner.add(new Option("All assignees", ""));
    for (const [value, name] of choices) owner.add(new Option(name.split(" · ")[0], value));
    owner.value = inbox.owner;
    if (owner.selectedIndex < 0) owner.value = inbox.owner = "";
    const list = el("div", "s-tasks");
    const statuses = [["open","Open"], ["done","Done"], ["","All"]];
    const buttons = statuses.map(([status, label]) => {
      const button = btn(label, () => { inbox.status = status; render(); });
      filters.append(button);
      return button;
    });
    function render() {
      inbox.query = search.value;
      inbox.owner = owner.value;
      const matches = entries.filter(e => taskMatches(e, "", inbox.owner, inbox.query));
      buttons.forEach((button, i) => {
        const [status, label] = statuses[i];
        button.setAttribute("aria-pressed", String(status === inbox.status));
        button.replaceChildren(label, note(String(matches.filter(e => !status || e.status === status).length)));
      });
      list.replaceChildren();
      for (const e of matches) {
        if (inbox.status && e.status !== inbox.status) continue;
        const change = status => run({action:"set", project:id, entry:e.id, status});
        const remove = btn("Remove", () => {
          if (confirm("Remove " + e.body + "?")) run({action:"remove", project:id, entry:e.id});
        });
        const title = taskTitle(e.body);
        const details = el("div", "task-brief");
        details.hidden = true;
        const toggle = btn(title, () => {
          details.hidden = !details.hidden;
          toggle.setAttribute("aria-expanded", String(!details.hidden));
        });
        toggle.className = "task-title";
        toggle.setAttribute("aria-expanded", "false");
        const c = el("input", "");
        c.type = "checkbox";
        c.setAttribute("aria-label", (e.status === "done" ? "Reopen " : "Complete ") + title);
        c.checked = e.status === "done";
        c.onchange = () => {
          change(c.checked ? "done" : "open");
          c.checked = !c.checked;
        };
        c.dataset.entry = e.id;
        c.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown Enter x Backspace Delete");
        remove.setAttribute("aria-label", "Remove " + e.body);
        c.onkeydown = (event) => {
          if (
            event.isComposing ||
            event.altKey ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            root.inert
          )
            return;
          const key = event.key.toLowerCase();
          if (key === "arrowup" || key === "arrowdown") {
            event.preventDefault();
            const checks = [...list.querySelectorAll(".s-task input")];
            checks[checks.indexOf(c) + (key === "arrowup" ? -1 : 1)]?.focus();
            return;
          }
          if (event.repeat) return;
          if (key === "enter") {
            event.preventDefault();
            toggle.click();
            return;
          }
          const deleting = key === "backspace" || key === "delete";
          if (!deleting && key !== "x") return;
          event.preventDefault();
          if (deleting) remove.click();
          else c.click();
        };
        const who = el("select", "");
        who.setAttribute("aria-label", "Assign " + e.body);
        for (const [value, name] of choices) who.add(new Option(name, value));
        who.value = e.assignee;
        who.onchange = () => {
          run({
            action: "assign",
            project: id,
            entry: e.id,
            assignee: who.value,
          });
          who.value = e.assignee;
        };
        const assigned = choices.find(([value]) => value === e.assignee)?.[1];
        const badge = btn(e.assignee === "none" ? "Unassigned" : assigned?.split(" · ")[0] || "Unknown", () => {
          if (details.hidden) toggle.click();
          who.focus();
        });
        badge.className = "task-owner";
        badge.setAttribute("aria-label", "Change assignee: " + badge.textContent + " · " + title);
        const brief = e.body.slice(title.length).trim();
        if (brief) details.append(markdown(brief));
        details.append(row(el("label", "", "Assigned to", who), remove));
        const item = el("div", "s-task", c, toggle, badge, details);
        item.dataset.taskId = e.id;
        item.dataset.status = e.status;
        item.dataset.assignee = e.assignee;
        list.append(item);
      }
      if (!list.childElementCount) {
        const filtered = inbox.query || inbox.owner;
        const empty = el("div", "task-empty", !entries.length ? "No tasks yet. Press N to add one."
          : filtered ? "No matching tasks." : inbox.status === "open" ? "All caught up." : "No completed tasks yet.");
        if (filtered) empty.append(btn("Clear filters", () => {
          search.value = owner.value = "";
          render();
          search.focus();
        }));
        list.append(empty);
      }
    }
    search.oninput = owner.onchange = render;
    search.onkeydown = event => {
      if (event.key === "Enter") list.querySelector("input")?.focus();
    };
    out.append(el("div", "check-heading", out.firstChild, create),
      el("div", "task-tools", filters, search, owner), list,
      note("↑ ↓ Move · Enter Details · X Complete or reopen · Backspace Remove"));
    render();
  }
  function detail(p) {
    const id = p.id;
    let page = parts()[1];
    const chartLink = page === "charts";
    if (chartLink) {
      page = "edit";
      history.replaceState(null, "", "#" + id + "/edit");
    }
    const tabs = [
      ...strategyTabs,
      ["tasks", "t", "Tasks", p.pending + " open of " + p.tasks],
      ["checklist", "c", "Checklist", p.ready + " / " + p.total],
      ["crons", "r", "Crons", p.crons + " manual"],
      [
        "activity",
        "a",
        "Activity",
        p.logs + (p.logs === 1 ? " update" : " updates"),
      ],
      [
        "shipped",
        "s",
        "Shipped",
        p.sources?.github
          ? p.sources.github.snapshot.pulls + " merged"
          : "Connect GitHub",
      ],
      ["data", "d", "Data", Object.keys(p.sources || {}).length + " connected"],
    ];
    const nav = el("nav", "s-tabs");
    nav.setAttribute("aria-label", "Project");
    const out = el("div", "s-content",
      el("h1", "", page === "edit" ? "Edit project" : tabs.find(t => t[0] === page)?.[2] || "Overview"),
    );
    const workspace = el("div", "s-workspace", nav, out);
    nav.append(el("div", "s-project", link(p.name, id), shortcut("p", link("← Projects", ""))));
    const shell = workspace;
    const links = new Map();
    for (const [path, key, label, count] of [
      ["", "o", "Overview", p.domain], ...tabs, ["edit", "e", "Edit project"],
    ]) {
      const hash = path ? id + "/" + path : id;
      const a = shortcut(key, link(label, hash), () => go(hash));
      if ((page || "") === path) a.setAttribute("aria-current", "page");
      if (count) a.append(note(count));
      links.set(path, {a, label});
    }
    shortcuts.set("h", () => go(id + "/charts"));
    workspace.classList.add("check-workspace");
    const header = nav.firstChild;
    function updateNav(paths) {
      nav.replaceChildren(header);
      const switcher = el("select", "check-nav");
      switcher.setAttribute("aria-label", "Project section");
      const menu = ["", ...(paths ?? tabs.map(([path]) => path)), "edit"];
      for (const path of menu) {
        const {a, label} = links.get(path);
        nav.append(a);
        switcher.add(Object.assign(el("option", "", label), { value: path }));
      }
      if (page && !menu.includes(page) && links.has(page))
        switcher.add(Object.assign(el("option", "", links.get(page).label), {value:page, hidden:true}));
      switcher.value = page || "";
      switcher.onchange = () => go(id + (switcher.value ? "/" + switcher.value : ""));
      nav.append(switcher);
    }
    updateNav(p.sidebar);

    if (!page) {
      out.append(overview(p));
      return shell;
    }
    if (p.strategy) {
      out.append(strategyPage(p.strategy,page));
      return shell;
    }
    if (page === "shipped") {
      out.append(shipping(p));
      return shell;
    }
    if (page === "edit") {
      // Save each section independently without discarding drafts in the other.
      const status = el("output", "");
      const charts = el("div", "");
      function showCharts(project) {
        charts.replaceChildren(chartEditor(project, saved => {
          showCharts(saved);
          status.textContent = "Charts saved.";
        }));
      }
      showCharts(p);
      const focusCharts = () => charts.querySelector("input, a, button")?.focus();
      shortcuts.set("h", focusCharts);
      if (chartLink && typeof requestAnimationFrame === "function")
        requestAnimationFrame(focusCharts);
      out.append(
        box(
          form(
            "edit",
            id,
            [
              ["name", "Project name"],
              ["domain", "Domain"],
            ],
            "Save project",
            p,
            {},
            saved => {
              nav.querySelector(".s-project a").textContent = saved.name;
              status.textContent = "Project saved.";
            },
          ),
        ),
        status,
        sidebarEditor(p, tabs, updateNav),
        heading("Configure charts"),
        charts,
      );
      return shell;
    }
    if (page === "data") {
      out.append(sources(p));
      return shell;
    }
    const choices = [
      ["none", "No one"],
      ["owner", "Account owner"],
      ...(p.assignees || []).map((a) => [a.id, a.name + " · " + a.role]),
    ];
    const [kind, action, fields, title] =
      {
        tasks: [
          "task",
          "task",
          [
            ["body", "Task · short title first, details on the next line"],
            ["assignee", "Assign to", choices],
          ],
          "Add task",
        ],
        checklist: [
          "process",
          "checklist",
          checklistFields,
          "Add item",
        ],
        crons: [
          "cron",
          "cron",
          [
            ["body", "What does this job do?"],
            ["runner", "Agent name"],
            ["category", "Schedule & timezone"],
          ],
          "Add cron",
        ],
        activity: [
          "log",
          "log",
          [
            ["category", "Topic"],
            ["body", "Update · Markdown"],
          ],
          "Log update",
        ],
      }[page] || [];
    if (!kind) return shell;
    const entries = (p.entries || []).filter((e) => e.kind === kind);
    const add = () => dialog(title, form(action, id, fields, title));
    if (kind === "task") {
      taskInbox(out, p, entries, choices, add);
      return shell;
    }
    if (kind === "process") {
      const create = shortcut("n", btn("+ Add item", add));
      create.classList.add("btn-primary");
      out.append(el("div", "check-heading", out.firstChild, create), checklist(id, entries));
      return shell;
    }
    out.append(
      row(
        note(
          kind === "cron"
            ? "Agent crons only · Studio does not schedule these jobs"
            : kind === "log"
              ? p.logs + (p.logs === 1 ? " update" : " updates")
              : entries.length + (entries.length === 1 ? " item" : " items"),
        ),
        shortcut("n", btn("+ " + title, add)),
      ),
    );
    const list = box();
    if (kind === "cron") {
      const target = el("div", "ag", note("Checking OpenClaw…"));
      out.append(target, heading("Manual entries"));
      projectJobs(target, id);
    }
    const manualTopics = new Map();
    for (const e of entries) {
      const change = (status) =>
        run({ action: "set", project: id, entry: e.id, status });
      const remove = btn("Remove", () => {
        if (confirm("Remove " + e.body + "?"))
          run({ action: "remove", project: id, entry: e.id });
      });
      if (kind === "cron") {
        list.classList.add("s-crons");
        const edit = btn("Edit", () =>
          dialog("Edit cron", form("cron", id, fields, "Save", e, {entry: e.id})));
        edit.setAttribute("aria-label", "Edit " + e.body);
        remove.setAttribute("aria-label", "Remove " + e.body);
        addJob(manualTopics,cronTopic(e.body),box(
          heading(e.body),
          el("dl", "",
            el("dt", "", "Run by"),
            el("dd", e.runner ? "" : "s-missing", e.runner || "Not specified"),
            el("dt", "", "Schedule"), el("dd", "", el("code", "", e.category))),
          row(note("Last edited by " + (e.actor || "Unknown")), row(edit, remove)),
        ));
      } else
        list.append(
          el(
            "article",
            "s-update",
            byline(e.actor, e.created),
            e.category && e.category !== "General" ? heading(e.category) : "",
            markdown(e.body),
          ),
        );
    }
    if (manualTopics.size) showTopics(list,manualTopics);
    if (!entries.length) list.append(note("Nothing here yet."));
    out.append(list);
    if (kind === "log") {
      const more = (n) => {
        offset += n;
        run({ action: "show", project: id, offset });
      };
      if (offset) out.append(btn("Newer", () => more(-20)));
      if (p.logs > offset + 20 || p.history?.length === 20)
        out.append(btn("Older", () => more(20)));
      if (p.history?.length) out.append(historyFeed(p.history));
    }
    return shell;
  }
  addEventListener("hashchange", () => {
    scrollTo(0, 0);
    route();
  });
  route();
})();
