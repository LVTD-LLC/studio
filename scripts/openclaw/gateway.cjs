"use strict";
const crypto = require("node:crypto");

function identity() {
  const {privateKey, publicKey} = crypto.generateKeyPairSync("ed25519");
  const raw = publicKey.export({format:"der",type:"spki"}).subarray(-32);
  return {id:crypto.createHash("sha256").update(raw).digest("hex"),
    publicKey:raw.toString("base64url"), privateKey:privateKey.export({format:"pem",type:"pkcs8"})};
}

function connect(device, {nonce, ts}) {
  if (!nonce || !Number.isSafeInteger(ts)) throw Error("challenge");
  const proof = ["v3",device.id,"cli","cli","operator","operator.read",ts,device.token,nonce,"linux",""].join("|");
  const signature = crypto.sign(null,Buffer.from(proof),device.privateKey).toString("base64url");
  return {minProtocol:4,maxProtocol:4,client:{id:"cli",displayName:"Studio health",version:"1.0.0",platform:"linux",mode:"cli"},
    role:"operator",scopes:["operator.read"],caps:[],auth:{token:device.token},
    device:{id:device.id,publicKey:device.publicKey,signature,signedAt:ts,nonce}};
}

function readGateway(url, device, enroll=false, jobId=null) {
  return new Promise((resolve,reject)=>{
    if (url!=="ws://127.0.0.1:18789" && !/^wss:\/\/[a-z0-9.-]+$/.test(url)) throw Error("transport");
    const ws=new WebSocket(url);
    const timer=setTimeout(()=>finish(Error("timeout")),url.startsWith("wss:")?6000:30000);
    function finish(err,value) {
      clearTimeout(timer);
      ws.onmessage=null;
      ws.close();
      if(err) reject(err); else resolve(value);
    }
    const send=(method,params={})=>ws.send(JSON.stringify({type:"req",id:method,method,params}));
    let hello, model, jobs, challenged=false;
    ws.onerror=ws.onclose=()=>{clearTimeout(timer);reject(Error("unavailable"));};
    ws.onmessage=({data})=>{
      try {
        const msg=JSON.parse(data);
        if(!challenged && msg.event==="connect.challenge"){
          challenged=true;
          send("connect",connect(device,msg.payload));
        }
        if(msg.type!=="res")return;
        if(!msg.ok)throw Error(msg.error?.details?.code || msg.error?.code || "rpc");
        const p=msg.payload;
        if(msg.id==="connect"){
          if(p.auth?.role!=="operator" || p.auth.scopes?.length!==1 || p.auth.scopes[0]!=="operator.read")throw Error("scope");
          if(enroll){
            if(!p.auth.deviceToken || p.auth.deviceToken===device.token)throw Error("no scoped token");
            return finish(null,{...device,token:p.auth.deviceToken});
          }
          hello=p;
          send("config.get");
          send("cron.list",{includeDisabled:true,limit:100});
        }
        if(msg.id==="config.get")model=p.runtimeConfig?.agents?.defaults?.model ?? p.config?.agents?.defaults?.model ?? {};
        if(msg.id==="cron.list")jobs=p;
        if(hello && model && jobs){
          const health=summary(hello,model,jobs);
          if(jobId){
            const job=jobs.jobs.find(j=>j.id===jobId);
            if(!job)throw Error("missing");
            return finish(null,detail(job,typeof model==="string"?model:model.primary));
          }
          const inventory=jobs.jobs.map(({id,name,enabled,schedule,state,payload})=>{
            const {lastRunStatus,lastStatus,lastRunAtMs,nextRunAtMs,runningAtMs}=state||{};
            const prompt=payload?.message ?? payload?.text;
            const generated=typeof prompt==="string" && typeof name==="string" &&
              prompt.trim().startsWith(name.trim().replace(/(?:\.\.\.|…)$/, ""));
            return {id,name:generated ? undefined : name,enabled,schedule,state:{lastRunStatus,lastStatus,lastRunAtMs,nextRunAtMs,runningAtMs}};
          });
          finish(null,{health,jobs:inventory});
        }
      }catch(e){finish(e);}
    };
  });
}


// Do not copy raw Gateway frames into the response, error messages or logs.
function summary(hello, model, page) {
  const release=hello.server.version;
  const uptime=hello.snapshot.uptimeMs;
  const primary=typeof model==="string"?model:model.primary;
  if(typeof release!=="string" || !/^\d{4}\.\d{1,2}\.\d{1,2}$/.test(release) ||
     !Number.isSafeInteger(uptime) || uptime<0) throw Error("metadata");
  const counts={enabled:0,ok:0,failed:0,skipped:0,pending:0,overdue:0};
  if(page.hasMore || page.total!==page.jobs.length) throw Error("incomplete");
  for(const job of page.jobs){
    if(!job.enabled) continue;
    counts.enabled++;
    const s=job.state||{};
    const status=s.lastRunStatus??s.lastStatus;
    if(status==="error") counts.failed++;
    else if(status==="ok") counts.ok++;
    else if(status==="skipped") counts.skipped++;
    else counts.pending++;
    if(s.nextRunAtMs>0 && s.nextRunAtMs<Date.now()-900000 && !s.runningAtMs) counts.overdue++;
  }
  // Administrators approve non-sensitive public model IDs at installation.
  const allowed=(process.env.PUBLIC_MODELS||"").split(",");
  return {release,model:typeof primary==="string" && primary && allowed.includes(primary)?primary:null,
    uptime_s:Math.floor(uptime/1000),crons:counts};
}
module.exports={identity,readGateway,summary};

// Called only for a single live lookup, never part of the cached inventory.
function detail({payload:p={},state:s={}},fallback){
  const kind=["agentTurn","systemEvent","command"].includes(p.kind)?p.kind:"other";
  const agent=kind==="agentTurn";
  const inherited=agent && !p.model;
  const id=agent && (p.model || fallback);
  const model=typeof id==="string" && (/^(?:openai|openai-codex|anthropic|google|zai|openrouter)\/(?:[a-z0-9.-]+\/)?(?:gpt-|claude-|glm-|gemini-|o[134])[a-z0-9._-]{1,64}$/i.test(id) ||
    /^(?:gpt-|claude-|gemini-|glm-|opus$|sonnet$|fable$)[a-z0-9._-]*$/i.test(id)) ? id : null;
  const text=agent?p.message:kind==="systemEvent"?p.text:null;
  // Withhold the whole prompt on common credential patterns, including multiline keys.
  const sensitive=/-----BEGIN .*PRIVATE KEY|\bbearer\s+\S+|(?:password|passwd|secret|token|api[_ -]?key|authorization|cookie)["']?\s*[:=]\s*\S|:\/\/[^/\s]+:[^/\s]+@|\b(?:sk-|xox[baprs]-|gh[pousr]_|github_pat_|AKIA)[\w-]{8,}|\b[\w-]{60,}\b/i;
  const safe=typeof text==="string" && text.trim() && !sensitive.test(text);
  const number=n=>Number.isSafeInteger(n)&&n>=0?n:null;
  return {kind,model,inherited,thinking:["off","minimal","low","medium","high","xhigh","adaptive","max"].includes(p.thinking)?p.thinking:null,
    timeout_s:number(p.timeoutSeconds),duration_ms:number(s.lastDurationMs),errors:number(s.consecutiveErrors),
    prompt:safe?text.slice(0,32000):null,truncated:!!safe && text.length>32000};
}
module.exports.detail=detail;
