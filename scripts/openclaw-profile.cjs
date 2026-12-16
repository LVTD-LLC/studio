// Run locally on the OpenClaw host. Never accept a URL, command or config path from Studio.
const {execFileSync} = require("node:child_process");

function snapshot(version, primary) {
  const match = /^OpenClaw (\d{4}\.\d{1,2}\.\d{1,2})(?: \([a-f0-9]+\))?$/.exec(version.trim());
  const model = JSON.parse(primary);
  if (!match || typeof model !== "string" || model.length > 128 ||
      !/^[a-z0-9][a-z0-9_.-]*(?:\/[a-z0-9][a-z0-9_.-]*)+$/i.test(model) ||
      /(?:^|\/)(?:sk-|ghp_|github_pat_|xox[baprs]-)/i.test(model)) {
    throw new Error("Unsupported runtime metadata");
  }
  return {action: "openclaw", release: match[1], default_model: model};
}

async function report(key, read, send) {
  if (!key) throw new Error("Missing Studio key");
  const body = snapshot(read(["--version"]), read(["config", "get", "agents.defaults.model.primary", "--json"]));
  const result = await send("https://studio.lvtd.dev/api/v1/studio", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: {"Content-Type": "application/json", Authorization: "Bearer " + key},
    body: JSON.stringify(body),
  });
  await result.body?.cancel();
  if (result.status !== 200) throw new Error("Report rejected");
}

module.exports = {snapshot, report};
if (require.main === module) {
  const read = args => execFileSync("/usr/local/bin/openclaw", args, {
    encoding: "utf8", timeout: 20000, maxBuffer: 8192, stdio: ["ignore", "pipe", "ignore"],
  });
  report(process.env.STUDIO_API_KEY, read, fetch).catch(() => {
    console.error("OpenClaw profile sync failed");
    process.exitCode = 1;
  });
}
