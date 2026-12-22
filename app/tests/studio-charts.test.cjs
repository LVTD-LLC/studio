const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function element(tag) {
  return {
    tag, dataset: {}, value: "", children: [], style: {}, classList: { add() {} },
    replaceChildren(...items) { this.children = items; },
    get firstChild() { return this.children[0]; },
    add(option) { this.append(option); },
    append(...items) { this.children.push(...items); },
    before() {}, prepend(...items) { this.children.unshift(...items); }, setAttribute(k,v) { this[k] = v; },
    get childElementCount() { return this.children.length; },
  };
}

function nodes(root, tag) {
  return [root, ...(root.children || []).flatMap(child => nodes(child, tag))]
    .filter(n => n.tag === tag);
}

// Exercise the renderer without mounting the router or making network requests.
const source = readFileSync(join(__dirname,"../assets/studio.js"),"utf8");
const ctx = {
  document: { querySelector: element, createElement: element, createElementNS: (_, t) => element(t) },
  addEventListener() {},
};
vm.runInNewContext(source.replace(/  route\(\);\s*\}\)\(\);\s*$/, "  globalThis.ui = {checklistMatrix, taskTitle, taskMatches, cronTopic, cronInventory, root, detail, strategyPage, portfolio, metrics, checklist, template, agents, sources}; })();"), ctx);

test("Projects omits the chart settings link", () => {
  const view = ctx.ui.portfolio([{id:"demo", name:"Demo"}]);
  assert.ok(!nodes(view,"a").some(a => a.href === "#demo/charts"));
});

test("subscriber history waits for adjacent dates; charts daily net changes", () => {
  const confirmed = {"2026-12-13":3};
  const p = {sources:{listmonk:{snapshot:{confirmed}}}};
  assert.equal(nodes(ctx.ui.metrics(p),"svg").length,0);
  assert.equal(nodes(ctx.ui.metrics(p),"strong").length,0);
  confirmed["2026-12-14"] = 5;
  const compact = ctx.ui.metrics(p);
  assert.equal(nodes(compact,"rect").length,1);
  assert.equal(nodes(compact,"strong")[0].children[0],"2");
  const detail = ctx.ui.metrics(p,{preset:"custom",start:"2026-12-13",through:"2026-12-14"});
  assert.equal(nodes(detail,"rect").length,1);
  assert.equal(nodes(detail,"polyline").length,0);
});

test("PRs shipped counts complete UTC days, including quiet days, through last sync", () => {
  const p = {sources:{github:{synced:"2026-12-14T04:00:00Z"}},
    pr_days:{"2026-12-11":2,"2026-12-13":3,"2026-12-14":1}, charts:["github:pulls"]};
  const compact = ctx.ui.metrics(p);
  assert.equal(nodes(compact,"strong")[0].children[0],"5");
  const detail = ctx.ui.metrics({...p,charts:[]},{preset:"custom",start:"2026-12-12",through:"2026-12-14"});
  assert.equal(nodes(detail,"strong")[0].children[0],"3");
  assert.equal(nodes(detail,"rect").length,2);
});

test("directory shows daily change and does not invent a baseline", () => {
  const p = {charts:["directory"],sources:{directory:{snapshot:{listed:{"2026-12-13":42,"2026-12-14":44}}}}};
  assert.equal(nodes(ctx.ui.metrics(p),"strong")[0].children[0],"2");
  const detail = ctx.ui.metrics(p,{preset:"custom",start:"2026-12-13",through:"2026-12-13"});
  assert.equal(nodes(detail,"strong").length,0);
});

test("health and named SQL charts are independently selectable", () => {
  const days = {"2026-12-13":2};
  const p = {charts:["mailgun","postgres:trial:count","sentry"],sources:{
    sentry:{snapshot:{events:days}},mailgun:{snapshot:{outgoing:{"2026-12-13":9}}},
    postgres:{snapshot:{rows:[{day:"2026-12-13",count:1}],reports:{trial:{rows:[{day:"2026-12-13",count:4}]}}}}
  }};
  assert.deepEqual(nodes(ctx.ui.metrics(p),"strong").map(n => n.children[0]),["9","4","2"]);
});

test("Google Ads spend uses micros rather than Stripe minor units", () => {
  const p = {charts:["google-ads"],sources:{"google-ads":{snapshot:{currency:"USD",micros:{"2026-12-13":1230000}}}}};
  assert.equal(nodes(ctx.ui.metrics(p),"strong")[0].children[0],"$1.23");
});

test("templates group legacy and described items, filtering without editing", () => {
  const view = ctx.ui.template("SEO\tLegacy\nAds\tCampaigns\nSEO\tSearch\tVerify domain", false);
  assert.deepEqual(nodes(view, "h2").map(h => h.children[0]), ["SEO","Ads"]);
  assert.equal(nodes(view, "article").length, 3);
  assert.ok(nodes(view, "p").some(p => p.children[0] === "Verify domain"));
  const search = nodes(view, "input")[0];
  search.value = "DOMAIN";
  search.oninput();
  assert.equal(nodes(view, "article").length, 1);
  search.value = "";
  search.oninput();
  assert.equal(nodes(view, "article").length, 3);
});

test("paused checklist items keep guidance and count toward readiness", () => {
  ctx.Option = class { constructor(label, value) { this.value = value; } };
  const view = ctx.ui.checklist("demo", [
    {category:"SEO", body:"Directories", description:"Track <links>", status:"paused"},
    {category:"SEO", body:"Search", status:"done"},
    {category:"SEO", body:"Bing", status:"na"},
  ]);
  assert.equal(nodes(view, "progress")[0].max, 2);
  nodes(view, "button").find(b => b.value === "paused").onclick();
  assert.deepEqual(nodes(view, "select").map(s => s.value), ["paused"]);
  assert.ok(nodes(view, "p").some(n => n.children[0] === "Track <links>"));
});

test("checklist defaults to remaining work and Show all restores every status", () => {
  ctx.Option = class {};
  const statuses = ["open", "blocked", "paused", "done", "na"];
  const entries = statuses.map(status => ({category:status, body:status, status}));
  const view = ctx.ui.checklist("mixed", entries);
  const visible = () => nodes(view, "select").map(s => s.value);
  const button = value => nodes(view, "button").find(b => b.value === value);
  assert.deepEqual(visible(), ["paused", "blocked", "open"]);
  assert.equal(nodes(view, "progress")[0].value, 1);
  assert.equal(nodes(view, "progress")[0].max, 4);
  assert.equal(button("all").children[0], "Show all");
  button("all").onclick();
  assert.deepEqual(visible(), statuses.slice().reverse());
  button("remaining").onclick();
  assert.equal(button("remaining")["aria-pressed"], "true");
  assert.equal(visible().length, 3);
  const finished = ctx.ui.checklist("finished", entries.slice(3));
  assert.ok(nodes(finished, "small").some(n => n.children[0] === "No remaining items."));
});

test("implementation notes are collapsed in templates and projects", () => {
  const template = ctx.ui.template("Analytics\tProxy\t\tTest events", false);
  const control = nodes(template, "details")[0];
  assert.ok(control && !control.open);
  assert.equal(nodes(control, "p")[0].children[0], "Test events");
  const project = ctx.ui.checklist("notes", [
    {category:"Analytics", body:"Proxy", status:"open", implementation_notes:"Test <events>"},
    {category:"Analytics", body:"Other", status:"open"},
  ]);
  const notes = nodes(project, "details").filter(d => nodes(d, "summary")[0]?.children[0] === "Implementation notes");
  assert.equal(notes.length, 1);
  assert.ok(!notes[0].open);
  assert.equal(nodes(notes[0], "p")[0].children[0], "Test <events>");
});

test("project checklist search preserves status filter, notes and overall progress", () => {
  ctx.Option = class {};
  const items = [
    {category:"SEO",body:"Search",description:"Verify listing",status:"open"},
    {category:"Analytics",body:"Proxy",implementation_notes:"Check ingestion",status:"done"},
    {category:"SEO",body:"Other",status:"na"},
  ];
  const view = ctx.ui.checklist("project-a", items);
  const search = nodes(view,"input")[0];
  const titles = () => nodes(view,"h3").map(n => n.children[0]);
  assert.deepEqual(titles(), ["Search"]);
  search.value = "INGESTION";
  search.oninput();
  assert.deepEqual(titles(), []);
  nodes(view,"button").find(b => b.value === "all").onclick();
  assert.deepEqual(titles(), ["Proxy"]);
  assert.equal(nodes(view,"progress")[0].max, 2);
  assert.equal(nodes(view,"progress")[0].value, 1);
  assert.equal(nodes(ctx.ui.checklist("project-a", items),"input")[0].value, "INGESTION");
  assert.equal(nodes(ctx.ui.checklist("project-b", items),"input")[0].value, "");
});

const agent = {entry:"one",name:"Sample",role:"Research",body:"Looks for patterns",label:"Team",prefix:"test",
  release:"old", default_model:"stale", runtime:{release:"2026.12.8", uptime_s:90060,
  model:"openai/example", checked:123, crons:{enabled:4,ok:2,failed:1,pending:1,overdue:1,skipped:0}}};
function content(n) {
  return typeof n === "object" ? [n.textContent, ...(n.children || []).map(content)].join(" ") : n;
}
test("agent directory links by ID, even with duplicate names, and never prints key prefixes", () => {
  const view = ctx.ui.agents([agent,{...agent,entry:"two",runtime:null}],false,"");
  const links = nodes(view,"a").map(n=>n.href);
  assert.ok(links.includes("#agents/one") && links.includes("#agents/two"));
  assert.doesNotMatch(content(view),/test|stale/);
  const search = nodes(view,"input")[0];
  search.value="openai";
  search.oninput();
  assert.ok(!nodes(view,"a").some(n=>n.href==="#agents/two"));
});
test("profile shows all live results without falling back to historical data", () => {
  const text = content(ctx.ui.agents([agent],false,"one"));
  for (const value of ["Looks for patterns","2026.12.8","openai/example","1d 1h 1m","Failed","Unconfirmed","Overdue","Skipped","2 of 4"]) {
    assert.ok(text.includes(value),value);
  }
  assert.doesNotMatch(text,/stale/);
  assert.match(content(ctx.ui.agents([{...agent,runtime:null}],false,"one")),/Cannot verify/);
  assert.doesNotMatch(content(ctx.ui.agents([agent],false,"missing")),/Sample|openai/);
  const unlinked = {...agent}; delete unlinked.runtime;
  assert.match(content(ctx.ui.agents([unlinked],true,"one")),/Historical report/);
});

test("data page separates connected and available sources without rendering credential forms", () => {
  const view = ctx.ui.sources({id:"one", sources:{
    github:{id:"team/repo", snapshot:{mode:"push"}},
    "posthog-us":{id:"123",snapshot:null},
    directory:{id:"example",synced:"2026-12-15T00:00:00Z",snapshot:{listed:{"2026-12-14":40,"2026-12-15":42}}},
  }});
  assert.equal(nodes(view,"form").length,0);
  assert.equal(nodes(view,"h3").length,3);
  assert.equal(nodes(view,"button").filter(b => b.children[0]==="Refresh").length,2);
  assert.ok(nodes(view,"strong").some(n => n.children[0]==="2"));
  assert.equal(nodes(view,"button").some(b => b.children[0]==="Disconnect"),false);
  nodes(view,"button").find(b => b.children[0]==="Available").onclick();
  const names = nodes(view,"h3").map(n => n.children[0]);
  assert.ok(names.includes("PostHog · EU") && !names.includes("PostHog · US"));
  assert.equal(names.length,8);
});

test("data page offers setup on empty projects and keeps SQL reports separate", () => {
  assert.equal(nodes(ctx.ui.sources({id:"empty"}),"h3").length,11);
  const view = ctx.ui.sources({id:"sql",sources:{postgres:{id:"db",sql:"SELECT 1",
    snapshot:{rows:[{a:1}],reports:{trials:{rows:[{b:2}]}}}}}});
  assert.equal(nodes(view,"table").length,2);
  assert.equal(nodes(view,"textarea")[0].value,"SELECT 1");
});

test("overview identifies sources and lets keyboard users inspect missing days", () => {
  const view = ctx.ui.metrics({sources:{openseo:{snapshot:{series:{
    Clicks:{"2026-12-10":5,"2026-12-12":0}
  }}}}}, {preset:"custom",start:"2026-12-10",through:"2026-12-12"});
  assert.ok(nodes(view,"small").some(n => n.children.includes("OpenSEO")));
  const chart = nodes(view,"svg")[0];
  assert.equal(chart.tabindex, "0");
  chart.onkeydown({key:"End",preventDefault(){}});
  assert.match(chart["aria-valuetext"], /2026-12-12 · 0$/);
  chart.onkeydown({key:"ArrowLeft",preventDefault(){}});
  assert.match(chart["aria-valuetext"], /2026-12-11 · No data/);
  assert.equal(nodes(view,"rect").length,2);
});

test("cron inventory separates ambiguous, pinned, missing and stale jobs", () => {
  const catalog=[{id:"a",name:"One"},{id:"b",name:"Two"}];
  const job={id:"12345678",name:"daily",status:"ok",enabled:true,schedule:"UTC",matches:["a","b"]};
  const k={...agent,inventory:{[job.id]:job},observed:123};
  const render=()=>ctx.ui.agents([k],false,"crons",catalog);
  assert.match(content(render()),/Review · 1.*Assign project.*2 suggestions/);
  assert.match(content(render()),/Last known/);
  k.choices={[job.id]:"b"};
  assert.ok(nodes(render(),"a").some(a=>a.href==="#b/crons"));
  assert.match(content(render()),/Pinned/);
  k.choices[job.id]=null;
  assert.match(content(render()),/Unassigned · 1/);
  job.removed=123;
  assert.match(content(render()),/Inactive · 1/);
  assert.doesNotMatch(content(render()),/Assign project/);
});

test("job names and human schedules lead the list; IDs remain searchable",()=>{
  const j={id:"abcdef12-0000",name:"ShipRust — SEO review",status:"ok",enabled:true,
    schedule:"0 9 * * 1-5 · UTC",matches:[]};
  const k={...agent,fresh:true,inventory:{a:j}};
  const screen=ctx.ui.agents([k],false,"crons",[]);
  assert.match(content(screen),/ShipRust — SEO review.*Weekdays at 09:00 · UTC.*Success.*Assign project/);
  assert.doesNotMatch(content(screen),/abcdef12/);
  const search=nodes(screen,"input")[0];
  search.value="abcdef12"; search.oninput();
  assert.equal(nodes(screen,"article").length,1);
  search.value="nothing"; search.oninput();
  assert.equal(nodes(screen,"article").length,0);
});

test("chart controls live alongside project details, including old bookmarks", () => {
  for (const path of ["edit", "charts"]) {
    ctx.location = {hash:"#demo/" + path};
    ctx.history = {replaceState(_, __, hash) { ctx.location.hash = hash; }};
    const view = ctx.ui.detail({id:"demo",name:"Demo",charts:[]});
    assert.equal(ctx.location.hash, "#demo/edit");
    assert.ok(nodes(view,"input").some(i => i.name === "domain"));
    assert.ok(nodes(view,"button").some(b => b.children.includes("Save charts")));
    assert.ok(!nodes(view,"a").some(a => a.href === "#demo/charts"));
    assert.equal(nodes(view,"a").find(a => a["aria-current"] === "page").href, "#demo/edit");
  }
});

test("saving chart choices preserves pending project edits", async () => {
  ctx.location = {hash:"#demo/edit"};
  const project = {id:"demo", name:"Demo", sources:{directory:{snapshot:{listed:{"2026-12-13":42}}}}};
  const view = ctx.ui.detail(project);
  const name = nodes(view,"input").find(i => i.name === "name");
  name.value = "Draft";
  const check = nodes(view,"input").find(i => i.type === "checkbox" && i.value === "directory");
  check.checked = false;
  check.onchange();
  let payload;
  ctx.ui.root.removeAttribute = () => {};
  ctx.fetch = async (_, options) => {
    payload = JSON.parse(options.body);
    return {ok:true, json:async () => ({projects:[{...project, charts:[]}]})};
  };
  await nodes(view,"button").find(b => b.children.includes("Save charts")).onclick();
  assert.deepEqual(payload, {action:"save_charts",project:"demo",charts:[]});
  assert.equal(nodes(view,"input").find(i => i.name === "name").value, "Draft");
  assert.equal(nodes(view,"output")[0].textContent, "Charts saved.");
});

test("Closing SQL uses adjacent differences while flows sum", () => {
  const rows = [{day:"2026-12-13",users:9},{day:"2026-12-14",users:10},{day:"2026-12-15",users:12}];
  const p = {sources:{postgres:{snapshot:{rows,reports:{Closing:{rows}}}}}};
  assert.deepEqual(nodes(ctx.ui.metrics(p),"strong").map(n => n.children[0]),["31","3"]);
  const detail = ctx.ui.metrics(p,{preset:"7",start:"2026-12-13",through:"2026-12-14"});
  assert.deepEqual(nodes(detail,"strong").map(n => n.children[0]),["19","1"]);
  const day = ctx.ui.metrics(p,{preset:"custom",start:"2026-12-13",through:"2026-12-13"});
  assert.equal(nodes(day,"svg").length,1);
});

test("Projects skips hidden charts; Overview keeps all", () => {
  const values = Object.fromEntries(Array.from({length:10}, (_,i) => ["m"+i,i]));
  const rows = [{day:"2026-12-13", ...values}];
  const p = {id:"a", name:"A", sources:{postgres:{snapshot:{rows}}}};
  const charts = ["postgres:missing", ...Object.keys(values).reverse().map(k => "postgres:"+k)];
  const list = ctx.ui.portfolio([p, {...p,id:"b",name:"B",charts}]);
  assert.equal(nodes(list,"svg").length,0);
  assert.ok(!nodes(list,"button").some(n => ["Review only","Charts"].includes(n.children[0])));
  const detail = ctx.ui.metrics({...p,charts},{preset:"custom",start:"2026-12-13",through:"2026-12-13"});
  assert.equal(nodes(detail,"strong").length,10);
});

test("PostHog sums views but displays the latest daily unique visitors in range", () => {
  for (const provider of ["posthog-us","posthog-eu"]) {
    const snapshot = {days:{"2026-12-14":334,"2026-12-15":142}};
    const p = {sources:{[provider]:{snapshot}}};
    assert.equal(nodes(ctx.ui.metrics(p),"strong").length,1);
    snapshot.visitors = {"2026-12-14":210,"2026-12-15":71};
    const totals = view => nodes(view,"strong").map(n => n.children[0]);
    assert.deepEqual(totals(ctx.ui.metrics(p)),["476","71"]);
    assert.deepEqual(totals(ctx.ui.metrics(p,{start:"2026-12-14",through:"2026-12-14"})),["334","210"]);
    p.charts = [provider + ":visitors"];
    assert.deepEqual(totals(ctx.ui.metrics(p)),["71"]);
  }
});

test("net series skip gaps, preserve drops and explain their source", () => {
  const listed = {"2026-12-01":20,"2026-12-03":100,"2026-12-04":95};
  const view = ctx.ui.metrics({sources:{directory:{snapshot:{listed}}}});
  assert.equal(nodes(view,"strong")[0].children[0],"-5");
  assert.equal(nodes(view,"rect").length,1);
  assert.match(nodes(view,"button")[0]["aria-label"], /Directory.*Net change/);
  assert.ok(nodes(view,"div").some(x => x.className==="metric-tip" && x.hidden));
});

test("portfolio flags late sync separately from errors and reverses error trends", () => {
  const events = Object.fromEntries(Array.from({length:14},(_,i) =>
    [new Date(Date.now() - (14-i)*86400000).toISOString().slice(0,10),i]));
  const view = ctx.ui.portfolio([{id:"a", name:"A", sources:{sentry:{synced:"2020-01-01",snapshot:{events}}}}]);
  assert.ok(nodes(view,"a").some(a => a.children[0]?.includes?.("1 sync overdue")));
  assert.ok(nodes(view,"span").some(n => n.className==="loss"));
});

test("portfolio compares complete UTC weeks, not partial days or missing reports", () => {
  const values = Array.from({length:15}, (_,i) => ({
    day:new Date(Date.now() - (14-i)*86400000).toISOString().slice(0,10),
    signups:i === 14 ? 900 : i < 7 ? 0 : 2,
  }));
  function render(rows) {
    const view = ctx.ui.portfolio([{id:"demo",name:"Demo",sources:{
      postgres:{synced:new Date().toISOString(),snapshot:{rows}},
    }}]);
    return nodes(view,"div").find(n => n.className === "scan-value");
  }
  assert.equal(render(values).children[0].children[0],"14");
  assert.equal(render(values).children[1].children[0],"+14");
  assert.equal(render(values.slice(0,12)).children[0].children[0],"Partial");
  assert.equal(render(values.slice(7)).children[1].children[0],"No baseline");
});

test("portfolio prioritizes rising errors without renumbering projects", () => {
  function project(id, increase) {
    const events = Object.fromEntries(Array.from({length:14},(_,i) =>
      [new Date(Date.now() - (14-i)*86400000).toISOString().slice(0,10),i < 7 ? 1 : 1 + increase]));
    return {id,name:id,sources:{sentry:{synced:new Date().toISOString(),snapshot:{events}}}};
  }
  const view = ctx.ui.portfolio([project("A",0),project("B",2),project("C",1)]);
  const [a,b,c] = nodes(view,"section");
  assert.equal(nodes(view,"a").filter(n => n.className === "scan-alert").length,1);
  assert.ok(!a.hidden && !b.hidden && !c.hidden);
  assert.equal(nodes(b,"kbd")[0].children[0],"2");
  assert.ok(nodes(b,"a").some(n => n.children[0] === "+14 errors" && n.href === "#B/data"));

});

test("Overview leaves raw SQL tables and named reports on Data", () => {
  ctx.Option = class {};
  ctx.location = {hash:"#demo"};
  const rows = [{day:"2026-12-13", count:1}];
  const project = {id:"demo", name:"Demo", sources:{postgres:{id:"db", sql:"SELECT 1",
    snapshot:{rows, reports:{Categories:{rows}}}}}};
  assert.equal(nodes(ctx.ui.detail(project),"table").length,0);
  ctx.location.hash = "#demo/data";
  assert.equal(nodes(ctx.ui.detail(project),"table").length,2);
});

test("Overview compares matching selected periods and suppresses incomplete comparisons", () => {
  const days = {"2026-12-10":2,"2026-12-11":3,"2026-12-12":4,"2026-12-13":6};
  const render = () => ctx.ui.metrics({sources:{"posthog-us":{snapshot:{days}}}},
    {preset:"custom",start:"2026-12-12",through:"2026-12-13"});
  assert.match(content(render()),/\+100%.*vs 5/);
  delete days["2026-12-10"];
  assert.doesNotMatch(content(render()),/100%/);
  delete days["2026-12-12"];
  assert.match(content(render()),/Partial/);
});

test("Overview starts with the same seven complete days as Portfolio", () => {
  ctx.Option = class {};
  ctx.location = {hash:"#weekly"};
  const days = Object.fromEntries(Array.from({length:15},(_,i) =>
    [new Date(Date.now() - i*86400000).toISOString().slice(0,10),i === 0 ? 99 : i <= 7 ? 2 : 1]));
  const view = ctx.ui.detail({id:"weekly",name:"Weekly",sources:{"posthog-us":{snapshot:{days}}}});
  const jump = nodes(view,"button").find(b => b.className === "overview-jump");
  assert.match(content(jump),/Pageviews.*14.*\+100%/);
  assert.equal(nodes(view,"rect").length,7);
});

test("Growth distinguishes missing measurements from zero and exposes history", () => {
  const page = ctx.ui.strategyPage({
    project:"one", schema:{status:[],confidence:[]}, experiments:[], daily:{}, readings:[0,null],
    growth:{project_id:"one",kind:"growth",version:1,data:{metrics:[{name:"Trials"},{name:"Sales"}]}},
  },"growth");
  assert.deepEqual(nodes(page,"strong").map(n=>n.children[0]),["0","Unknown"]);
  assert.ok(nodes(page,"button").some(n=>n.children[0]==="History"));
});

test("portfolio ranks complete PostHog weeks, keeps gaps last and rebinds shortcuts", () => {
  function project(name, views, pending, length = 7) {
    const days = Object.fromEntries(Array.from({length}, (_,i) =>
      [new Date(Date.now() - (i+1)*86400000).toISOString().slice(0,10), views]));
    return {name,id:name,pending,sources:{"posthog-eu":{snapshot:{days}}}};
  }
  const view = ctx.ui.portfolio([project("A",99,2,6), project("B",0,3), project("C",4,1)]);
  const order = () => nodes(view,"section").map(s => nodes(s,"a")[0].href);
  assert.deepEqual(order(), ["#C","#B","#A"]);
  const sort = nodes(view,"select")[0];
  sort.value = "traffic:asc";
  sort.onchange();
  assert.deepEqual(order(), ["#B","#C","#A"]);
  sort.value = "pending:desc";
  sort.onchange();
  assert.deepEqual(order(), ["#B","#A","#C"]);
  assert.equal(nodes(view,"a").find(a => a.href === "#B")["aria-keyshortcuts"], "1");
  assert.ok(nodes(view,"a").some(a => a.href === "#checklists"));
  sort.value = "name:asc";
  sort.onchange();
  assert.deepEqual(order(), ["#A","#B","#C"]);
});

test("job topics distinguish purpose from incidental words", () => {
  for (const [topic, titles] of Object.entries({
    SEO: ["SEO content review", "Protected job · daily keywords", "Search Console audit", "Daily search performance"],
    Content: ["Publish blog post", "Editorial calendar", "newsletter draft"],
    Outreach: ["SEO outreach", "cold_email_campaign", "Find leads", "backlink prospecting"],
    "General Marketing": ["Campaign launch", "Product distribution"],
    "Social Media": ["Social posts", "X thread", "LinkedIn content", "Community engagement"],
    "Paid Acquisition": ["Google Ads", "Reddit Ads", "Paid social campaign", "PPC budget", "Campaign optimization", "Ad spend"],
    "Directory Management": ["Directory candidates", "Verify listings", "Directory discovery", "Listing verification"],
    "Customer Support": ["Chatwoot inbox", "Support tickets", "Customer feedback", "Customer follow-up"],
    Infrastructure: ["Campaign health check", "Nightly backup", "Server monitoring", "Security audit"],
    "Business Strategy": ["Growth experiments", "Opportunity identification", "Business strategy", "A/B test"],
    Reporting: ["Morning briefing", "Weekly review", "Performance summary", "Daily metrics report"],
    "Agent Maintenance": ["Memory dreaming promotion", "Self-improvement", "OpenClaw update", "Agent maintenance"],
    Personal: ["Travel reminder", "Calendar sync", "Personal reminder", "Flight check"],
    Operations: ["Daily log cleanup", "Inbox sync", "Autopilot dispatch"],
    Engineering: ["Production AAB build", "PR review", "Deploy app"],
    Analytics: ["PostHog traffic", "weekly metrics"],
    Finance: ["Invoice reconciliation", "Monthly revenue"],
    Research: ["Candidate discovery", "Research topic opportunities", "market research"],
    Other: ["Protected job", "daily", "PostgreSQL", "le Adams", "bread"],
  })) for (const title of titles) assert.equal(ctx.ui.cronTopic(title),topic,title);
});

test("topic counts follow search, assignment, project scope and inactive filters", () => {
  const job = {name:"Cold email",matches:["a"],schedule:"UTC",enabled:true,status:"error"};
  const k = {...agent,fresh:true,inventory:{
    a:{...job,id:"a"}, b:{...job,id:"b",name:"Find leads",matches:[]},
    c:{...job,id:"c",name:"Blog post",removed:123},
  }};
  const catalog=[{id:"a",name:"One"}];
  const titles = v => nodes(v,"summary").map(s=>content(s).trim().replace(/ +/g," "));
  const all=ctx.ui.cronInventory([k],catalog);
  assert.equal(nodes(all,"button").filter(b=>b["aria-haspopup"]==="dialog").length,3);
  assert.deepEqual(titles(all),["Content 1","Outreach 2 2 need attention"]);
  const search=nodes(all,"input")[0];
  search.value="outreach"; search.oninput();
  assert.equal(nodes(all,"article").length,2);
  assert.equal(titles(all).length,1);
  const project=ctx.ui.cronInventory([k],catalog,"a");
  assert.deepEqual(titles(project),["Outreach 1 1 needs attention"]);
  nodes(project,"button").find(b=>content(b).includes("Inactive")).onclick();
  assert.deepEqual(titles(project),["Content 1"]);
});

test("sidebar order and visibility apply to both menus and leave a recovery path", async () => {
  ctx.location = {hash:"#demo/edit"};
  const project = {id:"demo", name:"Demo", sidebar:["data","tasks"]};
  const view = ctx.ui.detail(project);
  const nav = nodes(view,"nav")[0];
  const options = () => nodes(nav,"option").map(o => o.value);
  assert.deepEqual(options(), ["","data","tasks","edit"]);
  const move = nodes(view,"button").find(b => b["aria-label"] === "Move Tasks up");
  move.onclick();
  const data = nodes(view,"input").find(i => i.value === "data");
  data.checked = false;
  data.onchange();
  let payload;
  ctx.ui.root.removeAttribute = () => {};
  ctx.fetch = async (_, options) => {
    payload = JSON.parse(options.body);
    return {ok:true, json:async () => ({projects:[{...project,sidebar:payload.sidebar}]})};
  };
  await nodes(view,"button").find(b => b.children.includes("Save sidebar")).onclick();
  assert.deepEqual(payload,{action:"save_sidebar",project:"demo",sidebar:["tasks"]});
  assert.deepEqual(options(),["","tasks","edit"]);
  assert.deepEqual(nodes(nav,"a").map(a => a.href),["#demo","#","#demo","#demo/tasks","#demo/edit"]);
  assert.deepEqual(nodes(ctx.ui.detail({...project,sidebar:[]}),"option").map(o=>o.value),["","edit"]);
});

test("task inbox distinguishes headline from searchable handoff", () => {
  const { taskTitle, taskMatches } = ctx.ui;
  const task = {body:"Review example.org. Verify mobile layout.", assignee:"a", status:"open"};
  assert.equal(taskTitle(task.body), "Review example.org.");
  assert.equal(taskTitle("Review v1.2\nCheck links"), "Review v1.2");
  assert.equal(taskMatches(task, "open", "a", "MOBILE"), true);
  assert.equal(taskMatches(task, "done", "", ""), false);
  assert.equal(taskMatches(task, "", "owner", ""), false);
  assert.equal(taskMatches(task, "", "", "missing"), false);
});

test("checklist matrix aligns rows, creates missing cells once and rolls back failed edits", async () => {
  const view = ctx.ui.checklistMatrix([
    {id:"a", name:"A", entries:[{id:"one", category:"SEO", body:"Index", status:"done"}]},
    {id:"b", name:"B", entries:[{id:"two", category:"Custom", body:"Index", status:"paused"}]},
  ], "SEO\tIndex\tVerify");
  const cells = nodes(view,"select");
  assert.deepEqual(cells.map(c => c.value), ["done","","","paused"]);
  assert.equal(nodes(view,"a").at(-1).href, "#b/checklist");
  const requests = [];
  ctx.fetch = async (_, options) => {
    requests.push(JSON.parse(options.body));
    return {ok:requests.length < 3, headers:{get:()=>"application/json"}, json:async()=>({entry_id:"new"})};
  };
  const cell = cells[1];
  cell.options = [{remove(){}}];
  for (const value of ["blocked","done","na"]) {
    cell.value = value;
    await cell.onchange();
  }
  assert.equal(requests[0].action,"checklist");
  assert.equal(requests[0].description,"Verify");
  assert.deepEqual(requests[1], {action:"set",project:"b",entry:"new",status:"done"});
  assert.equal(cell.value,"done");
  assert.equal(cell.disabled,false);
  assert.equal(nodes(view,"small")[1].textContent,"1/2");
  delete ctx.fetch;
});
