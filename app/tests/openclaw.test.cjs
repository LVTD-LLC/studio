const assert = require("node:assert/strict");
const {test} = require("node:test");
const {snapshot, report} = require("../../scripts/openclaw-profile.cjs");

const version = "OpenClaw 2026.12.8 (d62c572)\n";
test("runtime sync posts only two values to a fixed origin without redirects", async () => {
  const reads = [];
  await report("test", args => {
    reads.push(args);
    return reads.length === 1 ? version : '"openai/example"';
  }, async (url, options) => {
    assert.equal(url, "https://studio.lvtd.dev/api/v1/studio");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), {
      action:"openclaw", release:"2026.12.8", default_model:"openai/example",
    });
    return {status:200};
  });
  assert.deepEqual(reads, [["--version"], ["config","get","agents.defaults.model.primary","--json"]]);
});
test("reject unexpected CLI output rather than forwarding it", () => {
  for (const bad of [{primary:"a/b"}, "https://host", "a/b?key=x", "a/sk-secret", "a/b\nextra"]) {
    assert.throws(() => snapshot(version, JSON.stringify(bad)));
  }
  assert.throws(() => snapshot(version + "extra", '"a/b"'));
});
