const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {once}=require("node:events");
const {randomUUID}=require("node:crypto");
const {serve,readLocal}=require("../../scripts/openclaw/local.cjs");

test("private socket returns only summaries and fails closed on disconnect",async t=>{
  const dir=fs.mkdtempSync("/tmp/studio-");
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const id=randomUUID();
  fs.mkdirSync(dir+"/"+id);
  let online=true;
  const server=serve(dir+"/"+id+"/health.sock",async()=>{
    if(!online)throw Error("private");
    return {health:{release:"2026.12.8"},jobs:[],token:"private"};
  });
  t.after(()=>server.close());
  await once(server,"listening");
  assert.deepEqual(await readLocal(id,dir),{health:{release:"2026.12.8"},jobs:[]});
  online=false;
  await assert.rejects(readLocal(id,dir),/offline/);
  await assert.rejects(readLocal("../"+id,dir),/entry/);
  await assert.rejects(readLocal(randomUUID(),dir));
});
