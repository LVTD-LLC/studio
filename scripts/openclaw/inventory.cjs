"use strict";
const words = new Set(("daily weekly hourly monthly morning evening nightly weekday weekend monday tuesday wednesday thursday friday saturday sunday am pm utc " +
  "analytics audit backup briefing build campaign check cleanup content cron data digest directory email errors feed finance follow up github growth health inbox index " +
  "keywords links leads maintenance marketing metrics monitor monitoring news openclaw outreach overview pipeline post posts profile publish pull refresh reminder report research review run scan search seo snapshot social status summary sync tasks traffic update watch website").split(" "));
const tokens = s => String(s || "").toLowerCase().match(/[a-z0-9]+/g) || [];
// Treat the explicit job name as display metadata, not trusted HTML. Do not
// substitute descriptions, commands or message text when the label is unsafe.
function displayName(name, parts) {
  const title=typeof name==="string"?name.trim():"";
  if(title && title.length<=120 && /\p{L}/u.test(title) &&
    /^[\p{L}\p{M}\p{N} .,:'’()&+_–—·\[\]!-]+$/u.test(title) &&
    !/(?:private|password|passwd|secret|credential|bearer|token|api[ _-]?key|authorization|webhook|https?:|gh[pousr]_|github_pat_|xox[baprs]-|sk[-_]|AKIA|ASIA[A-Z0-9]|[0-9]{6}|[a-z0-9]{21}|[a-f0-9]{12})/i.test(title) &&
    !parts.some(w=>w.length>=10 && /\d/.test(w) && /[a-z]/.test(w))) return title;
  const hint=parts.filter(w=>words.has(w)).slice(0,5).join(" ");
  return "Protected job"+(hint?" · "+hint:"");
}
function aliases(p) {
  const domain = String(p.domain || "").replace(/^https?:\/\//i,"").split("/")[0].replace(/^www\./i,"");
  const names = [p.name,domain,domain.split(".")[0],String(p.repo || "").split("/").pop(),...(p.aliases || [])];
  return names.flatMap(n=>[tokens(n).join(" "),tokens(n).join("")])
    .filter(n=>n.length>=4 && !words.has(n) && !["main","site","www","blog","dashboard","app"].includes(n));
}
const zones = new Set([...Intl.supportedValuesOf("timeZone"),"UTC"]);
const time = n => Number.isSafeInteger(n) && n>0 && n<8640000000000000 ? n : null;
function schedule(s) {
  if(s?.kind==="every" && time(s.everyMs)) return "Every "+s.everyMs/1000+"s";
  if(s?.kind==="at" && time(Date.parse(s.at))) return new Date(s.at).toISOString();
  if(s?.kind!=="cron" || typeof s.expr!=="string" || !/^[0-9*, /#?\-]{5,80}$/.test(s.expr)) return "Schedule hidden";
  return s.expr+" · "+(!s.tz?"Gateway local":zones.has(s.tz)?s.tz:"Custom zone");
}
function inventory(jobs,projects) {
  const ids=new Set();
  const catalog=projects.map(p=>[p,aliases(p)]);
  return jobs.map(j=>{
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(j.id) || ids.has(j.id) ||
       typeof j.enabled!=="boolean") throw Error("invalid inventory");
    ids.add(j.id);
    const parts=tokens(j.name);
    const title=" "+parts.join(" ")+" ";
    const matches=catalog.filter(([p,names])=>{
      const initials=tokens(p.name).map(w=>w[0]).join("").toUpperCase();
      return names.some(n=>title.includes(" "+n+" ")) || (initials.length>=3 &&
        String(j.name).split(/[^a-zA-Z0-9]+/).includes(initials));
    }).map(([p])=>p.id);
    const s=j.state||{};
    const status=s.lastRunStatus??s.lastStatus;
    return {id:j.id,enabled:j.enabled,matches,
      name:displayName(j.name,parts),
      schedule:schedule(j.schedule),last:time(s.lastRunAtMs),next:time(s.nextRunAtMs),
      status:["ok","error","skipped"].includes(status)?status:"pending",
      overdue:!!(j.enabled && time(s.nextRunAtMs) && s.nextRunAtMs<Date.now()-900000 && !s.runningAtMs)};
  });
}
module.exports={inventory};
