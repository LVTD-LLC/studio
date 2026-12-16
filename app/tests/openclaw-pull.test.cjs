const assert=require("node:assert/strict");
const {test}=require("node:test");
const {summary}=require("../../scripts/openclaw/gateway.cjs");
const hello={server:{version:"2026.12.8"},snapshot:{uptimeMs:123456},auth:{deviceToken:"private"}};
test("Gateway data reduces to uptime and enabled cron counts; no names, errors or secrets",()=>{
  const jobs=["ok","error","skipped",undefined].map(lastRunStatus=>({
    enabled:true,name:"private",state:{lastRunStatus,lastError:"private"}
  }));
  jobs[1].state.nextRunAtMs=1;
  jobs.push({enabled:false});
  assert.deepEqual(summary(hello,{primary:"private"},{jobs,total:5}),{
    release:"2026.12.8",model:null,uptime_s:123,
    crons:{enabled:4,ok:1,failed:1,skipped:1,pending:1,overdue:1}
  });
  assert.throws(()=>summary(hello,{}, {jobs,total:6,hasMore:true}));
});
