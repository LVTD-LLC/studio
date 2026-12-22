"use strict";
const fs=require("node:fs");
const https=require("node:https");
const crypto=require("node:crypto");
const {readGateway}=require("./gateway.cjs");
const file=name=>fs.readFileSync("/run/studio/"+name);
const devices=JSON.parse(file("devices.json"));
if (fs.existsSync("/run/studio/models")) process.env.PUBLIC_MODELS=file("models").toString().trim();
const expected=Buffer.from("Bearer "+file("access").toString().trim());
if(expected.length<50) throw Error("Missing adapter credential");
let cached,expires=0;
function collect(){
  if(Date.now()>=expires){
    expires=Date.now()+60000;
    cached=Promise.all(devices.map(async ({entry,host,device,local})=>{
      try{
        const data=local===true ? await require("./local.cjs").readLocal(entry) : await readGateway("wss://"+host,device);
        return [entry,{...data,checked:Math.floor(Date.now()/1000)}];
      }catch{return [entry,null];}
    })).then(rows=>Object.fromEntries(rows));
  }
  return cached;
}
https.createServer({key:file("server.key"),cert:file("server.crt"),minVersion:"TLSv1.3"},async(req,res)=>{
  const auth=Buffer.from(req.headers.authorization||"");
  if(!["GET","POST"].includes(req.method) || req.url!=="/v1/health" || auth.length!==expected.length ||
     !crypto.timingSafeEqual(auth,expected)){
    res.writeHead(404).end();
    return;
  }
  try {
    let catalog;
    if(req.method==="POST"){
      let body="";
      req.setEncoding("utf8");
      for await(const chunk of req){
        body+=chunk;
        if(body.length>131072) throw Error("catalog size");
      }
      catalog=JSON.parse(body);
    }
    if(catalog?.job){
      const {job,entry}=catalog;
      const d=devices.find(x=>x.entry===entry);
      if(!d || typeof job!=="string" || !/^[a-f0-9-]{36}$/.test(job))throw Error("invalid");
      const data=d.local===true ? await require("./local.cjs").readLocal(entry,undefined,job)
        : await readGateway("wss://"+d.host,d.device,false,job);
      res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
      return res.end(JSON.stringify({...data,checked:Math.floor(Date.now()/1000)}));
    }
    const result={};
    for(const [entry,data] of Object.entries(await collect())){
      if(catalog && !catalog.keys.includes(entry)) continue;
      if(!data){result[entry]=null;continue;}
      const {health,checked,jobs}=data;
      result[entry]={...health,checked};
      if(catalog) {
        try { result[entry].jobs=require("./inventory.cjs").inventory(jobs,catalog.projects); }
        catch { /* Missing inventory never means zero jobs. */ }
      }
    }
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify(result));
  } catch {res.writeHead(400).end();}
}).listen(8443,"0.0.0.0");
