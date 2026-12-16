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
    cached=Promise.all(devices.map(async ({entry,host,device})=>{
      try{
        const data=await readGateway("wss://"+host,device);
        return [entry,{...data,checked:Math.floor(Date.now()/1000)}];
      }catch{return [entry,null];}
    })).then(rows=>JSON.stringify(Object.fromEntries(rows)));
  }
  return cached;
}
https.createServer({key:file("server.key"),cert:file("server.crt"),minVersion:"TLSv1.3"},async(req,res)=>{
  const auth=Buffer.from(req.headers.authorization||"");
  if(req.method!=="GET" || req.url!=="/v1/health" || auth.length!==expected.length ||
     !crypto.timingSafeEqual(auth,expected)){
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
  res.end(await collect());
}).listen(8443,"0.0.0.0");
