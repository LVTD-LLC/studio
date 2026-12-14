// Run from repo root with playwright-core on NODE_PATH and CHROMIUM set to a local binary.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    page.on("pageerror", err => { throw err; });
    const project = {
      id: "demo", name: "Demo", pending: 3, tasks: 3, logs: 0, crons: 0, ready: 0, total: 0,
      sources: { stripe: { synced: "2026-12-10T12:00:00Z" }, openseo: {} },
      entries: ["one", "two", "three"].map(id => ({
        id, kind: "task", status: "open", assignee: "none", body: id,
      })),
    };
    await page.route("**/*", route => {
      if (route.request().isNavigationRequest())
        return route.fulfill({ contentType: "text/html", body: '<div id="studio"></div>' });
      const cmd = route.request().postDataJSON();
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
    await press("ArrowDown");
    await focused("two");
    await press("x");
    await page.waitForSelector('[data-entry="two"]:checked:focus');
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
    assert.equal(await page.locator('#studio button[aria-label="Keyboard shortcuts"]').count(), 0);
    await press("?");
    await page.locator("dialog").waitFor();
    await press("Escape");
    await page.setViewportSize({ width: 1280, height: 900 });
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
    console.log("Studio smoke passed");
  } finally {
    await browser.close();
  }
})();
