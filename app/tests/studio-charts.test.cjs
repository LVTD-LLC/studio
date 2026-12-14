const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function element(tag) {
  return {
    tag, children: [], classList: { add() {} },
    append(...items) { this.children.push(...items); },
    before() {}, setAttribute(k,v) { this[k] = v; },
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
vm.runInNewContext(source.replace(/  route\(\);\s*\}\)\(\);\s*$/, "  globalThis.ui = {portfolio, metrics}; })();"), ctx);

test("Projects omits the chart settings link", () => {
  const view = ctx.ui.portfolio([{id:"demo", name:"Demo"}]);
  assert.ok(!nodes(view,"a").some(a => a.href === "#demo/charts"));
});

test("subscriber history: single marker, compact line, detailed bars, latest balance", () => {
  const confirmed = {"2026-12-13":3};
  const p = {sources:{listmonk:{snapshot:{confirmed}}}};
  assert.equal(nodes(ctx.ui.metrics(p),"circle").length,1);
  confirmed["2026-12-14"] = 5;
  const compact = ctx.ui.metrics(p);
  assert.ok(nodes(compact,"polyline").some(line => line.points.split(" ").length === 2));
  assert.equal(nodes(compact,"strong")[0].children[0],"5");
  const detail = ctx.ui.metrics(p,{preset:"custom",start:"2026-12-13",through:"2026-12-14"});
  assert.equal(nodes(detail,"rect").length,2);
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

test("directory totals show the latest published count, not the sum", () => {
  const p = {charts:["directory"],sources:{directory:{snapshot:{listed:{"2026-12-13":42,"2026-12-14":44}}}}};
  assert.equal(nodes(ctx.ui.metrics(p),"strong")[0].children[0],"44");
  const detail = ctx.ui.metrics(p,{preset:"custom",start:"2026-12-13",through:"2026-12-13"});
  assert.equal(nodes(detail,"strong")[0].children[0],"42");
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
