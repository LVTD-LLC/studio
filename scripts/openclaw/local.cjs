"use strict";
const http=require("node:http");
const fs=require("node:fs");
const {readGateway}=require("./gateway.cjs");

// Only a private filesystem socket; no TCP listener or caller-controlled RPC.
function serve(path,read) {
  return http.createServer(async(req,res)=>{
    if(req.method!=="GET" || req.url!=="/health")return res.writeHead(404).end();
    try {
      const {health,jobs}=await read();
      res.end(JSON.stringify({health,jobs}));
    } catch {res.writeHead(503).end();}
  }).listen(path);
}

async function readLocal(entry,dir="/run/studio"){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(entry))throw Error("entry");
  return new Promise((resolve,reject)=>{
    const req=http.get({socketPath:dir+"/"+entry+"/health.sock",path:"/health",
      agent:false,signal:AbortSignal.timeout(6000)},async res=>{
      try {
        if(res.statusCode!==200)throw Error("offline");
        let body="";
        res.setEncoding("utf8");
        for await(const chunk of res){
          body+=chunk;
          if(body.length>1048576)throw Error("size");
        }
        const {health,jobs}=JSON.parse(body);
        if(!health || !Array.isArray(jobs))throw Error("invalid");
        resolve({health,jobs});
      } catch(e){res.destroy();reject(e);}
    });
    req.on("error",reject);
  });
}

if(require.main===module){
  process.umask(0o077);
  const device=JSON.parse(fs.readFileSync("/run/device.json"));
  const path="/run/out/health.sock";
  // Exactly one worker owns this directory, including after an unclean exit.
  if(fs.existsSync(path) && fs.lstatSync(path).isSocket())fs.unlinkSync(path);
  serve(path,()=>readGateway("ws://127.0.0.1:18789",device));
}
module.exports={serve,readLocal};
