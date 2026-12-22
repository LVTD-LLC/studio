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

test("job inspection limits prompt exposure and distinguishes overrides",()=>{
  const {detail}=require("../../scripts/openclaw/gateway.cjs");
  const job={payload:{kind:"agentTurn",message:"run\n<report>",model:"anthropic/claude-fable-5-2"},
    state:{lastError:"private",lastDurationMs:0},delivery:{to:"private"}};
  const d=detail(job,"openai/gpt-5");
  assert.equal(d.prompt,job.payload.message);
  assert.equal(d.model,job.payload.model);
  assert.equal(d.duration_ms,0);
  assert.equal(d.inherited,false);
  assert.ok(!JSON.stringify(d).includes("private"));
  delete job.payload.model;
  job.payload.message="Authorization: Bearer private";
  assert.equal(detail(job,"openai/gpt-5").prompt,null);
  assert.equal(detail(job,"openai/gpt-5").model,"openai/gpt-5");
  assert.equal(detail({payload:{kind:"command",command:"private"}},"openai/gpt-5").prompt,null);
});
