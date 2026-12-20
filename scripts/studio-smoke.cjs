// Run from repo root with playwright-core on NODE_PATH and CHROMIUM set to a local binary.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(7000);
    page.on("pageerror", err => { throw err; });
    const project = {
      id: "demo", name: "Demo", pending: 3, tasks: 3, logs: 0, crons: 0, ready: 0, total: 0,
      sources: { stripe: { synced: "2026-12-10T12:00:00Z" }, openseo: {} },
      entries: ["one", "two", "three"].map(id => ({
        id, kind: "task", status: "open", assignee: "none", body: id === "one" ? "Review homepage. Check mobile." : id,
      })),
    };
    await page.route("**/*", route => {
      if (route.request().isNavigationRequest())
        return route.fulfill({ contentType: "text/html", body: '<div id="studio"></div>' });
      const cmd = route.request().postDataJSON();
      if (cmd.action === "agents") return route.fulfill({ json: { keys: [{name:"Demo agent",role:"Editor",label:"News",prefix:"test"}, {label:"Other"}] } });
      if (cmd.action === "set") project.entries.find(e => e.id === cmd.entry).status = cmd.status;
      if (cmd.action === "remove") project.entries = project.entries.filter(e => e.id !== cmd.entry);
      return route.fulfill({ json: { projects: [project] } });
    });
    await page.goto("https://studio.test/dashboard#demo/tasks");
    await page.addStyleTag({ content: fs.readFileSync("app/assets/style.css", "utf8") });
    await page.addScriptTag({ path: "app/assets/studio.js" });
    const press = key => page.keyboard.press(key);
    const focused = id => page.waitForSelector('[data-entry="' + id + '"]:focus');
    await focused("one");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({width, height:800});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await press("Enter");
    await page.getByText("Check mobile.").waitFor();
    await press("Enter");
    const search = page.getByRole("searchbox");
    await search.fill("mobile");
    assert.equal(await page.locator(".s-task").count(), 1);
    await search.fill("");
    await press("Enter");
    await press("ArrowDown");
    await focused("two");
    await press("x");
    await focused("three");
    await page.getByRole("button", {name:/^Done/}).click();
    await page.locator('[data-entry="two"]:checked').focus();
    await press("x");
    await page.getByRole("button", {name:/^Open  *3/}).click();
    await page.locator('[data-entry="two"]').focus();

    await press("ArrowUp");
    await focused("one");
    await press("ArrowDown");
    page.once("dialog", d => d.accept());
    await press("Backspace");
    await focused("three");
    await press("n");
    await page.waitForSelector("dialog input:focus,dialog textarea:focus");
    await press("ArrowDown");
    assert.ok(await page.locator("dialog :focus").count());
    await press("Escape");
    await page.waitForSelector("dialog", { state: "detached" });
    project.entries.push({id:"cron", kind:"cron", body:"Sync reports", runner:"GitHub Actions", category:"04:00 UTC", actor:"Editor"});
    await press("r");
    await page.getByText("GitHub Actions").waitFor();
    await page.getByText("Last edited by Editor").waitFor();
    await page.getByRole("button", {name:"Edit Sync reports"}).click();
    assert.equal(await page.locator("dialog [name=runner]").inputValue(), "GitHub Actions");
    await press("Escape");
    await page.waitForSelector("dialog", { state: "detached" });
    await press("t");
    await focused("one");
    assert.equal(await page.locator('#studio button[aria-label="Keyboard shortcuts"]').count(), 0);
    await press("?");
    await page.locator("dialog").waitFor();
    await press("Escape");
    await page.waitForSelector("dialog", { state: "detached" });
    await page.setViewportSize({ width: 1280, height: 900 });
    if (process.argv.includes("--tasks-only")) {
      console.log("Task smoke passed");
      return;
    }
    await press("g");
    await page.getByLabel("Find agents").fill("editor");
    assert.equal(await page.locator(".s-directory section").count(), 1);
    await page.getByRole("button", {name:/Edit profile/}).click();
    await page.locator("dialog").waitFor();
    await press("Escape");
    await page.waitForSelector("dialog", { state: "detached" });
    await page.goBack();
    await focused("one");
    const nav = await page.locator(".s-tabs").boundingBox();
    assert.ok(nav.x + nav.width <= (await page.locator("h1").boundingBox()).x);
    await page.setViewportSize({ width: 375, height: 760 });
    project.entries.push(...["blocked","done","na"].map(status => ({id:status, kind:"process", category:"Launch", body:status, status})));
    await press("c");
    await page.getByText("1 of 2 in place").waitFor();
    await page.getByRole("button", {name:/Blocked · 1/}).click();
    assert.equal(await page.locator(".s-checks select").count(), 1);
    await page.locator(".s-checks select").selectOption("done");
    await page.getByText("2 of 2 in place").waitFor();
    await press("t");
    await focused("one");
    await press("c");
    await page.getByText("No items in this filter.").waitFor();
    await press("t");
    await focused("one");
    for (const section of ["tasks", "data"]) {
      await page.locator('a[href="#demo/' + section + '"]').first().click();
      await page.waitForSelector('a[aria-current][href="#demo/' + section + '"]');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByText(/Last sync/).first().waitFor();
    await page.getByText(/Pending/).first().waitFor();
    const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    project.sources["posthog-us"] = { snapshot: {
      days: Object.fromEntries(Array.from({length:366}, (_,i) => [day(i + 1), 2])),
    }};
    await press("o");
    const range = page.getByLabel("Chart range");
    const total = page.locator(".s-large .s-metric strong").first();
    for (const [value, days] of [["30",30],["7",7],["1",1],["year",Math.round((Date.parse(day(0))-Date.parse((Number(day(0).slice(0,4))-1)+day(0).slice(4)))/86400000)],["ytd",(Date.parse(day(0))-Date.parse(day(0).slice(0,4)+"-01-01"))/86400000]]) {
      await range.selectOption(value);
      if (days) assert.equal(await total.innerText(), String(2 * days));
    }
    await range.selectOption("custom");
    await page.getByLabel("From", {exact:true}).fill(day(6));
    await page.getByLabel("Through").fill(day(3));
    assert.equal(await total.innerText(), "8");
    await page.getByLabel("From", {exact:true}).fill(day(2));
    assert.equal(await total.count(), 0);
    project.logs = 1;
    const created = new Date().toISOString();
    project.history = [{actor:"Editor · key", action:"refresh", created}];
    project.entries.push({kind:"log", actor:"Editor", created, category:"Launch",
      body:"## Report\n- **Ready** https://example.org/a.\n- [Site](https://example.org)\n> Check\n<img src=x> [bad](javascript:bad)"});
    await page.locator('a[href="#demo/activity"]').click();
    await page.locator(".s-md h3").waitFor();
    assert.equal(await page.locator(".s-md li").count(), 2);
    assert.deepEqual(await page.locator(".s-md a").evaluateAll(links => links.map(a => a.href)), ["https://example.org/a","https://example.org/"]);
    assert.equal(await page.locator(".s-md img").count(), 0);
    await page.locator(".s-audit summary").click();
    await page.getByText("Refreshed data").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log("Studio smoke passed");
  } finally {
    await browser.close();
  }
})();
