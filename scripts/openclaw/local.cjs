"use strict";
const http=require("node:http");
const fs=require("node:fs");
const {readGateway}=require("./gateway.cjs");

// Only a private filesystem socket; no TCP listener or caller-controlled RPC.
function serve(path,read) {
  return http.createServer(async(req,res)=>{
    const id=/^\/detail\/([a-f0-9-]{36})$/.exec(req.url)?.[1];
    if(req.method!=="GET" || (!id && req.url!=="/health"))return res.writeHead(404).end();
    try {
      if(id)return res.end(JSON.stringify(await read(id)));
      const {health,jobs}=await read();
      res.end(JSON.stringify({health,jobs}));
    } catch {res.writeHead(503).end();}
  }).listen(path);
}

async function readLocal(entry,dir="/run/studio",id=null){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(entry))throw Error("entry");
  return new Promise((resolve,reject)=>{
    const req=http.get({socketPath:dir+"/"+entry+"/health.sock",path:id?"/detail/"+id:"/health",
      agent:false,signal:AbortSignal.timeout(6000)},async res=>{
      try {
        if(res.statusCode!==200)throw Error("offline");
        let body="";
        res.setEncoding("utf8");
        for await(const chunk of res){
          body+=chunk;
          if(body.length>1048576)throw Error("size");
        }
        if(id){
          const data=JSON.parse(body);
          if(typeof data.kind!=="string" || typeof data.inherited!=="boolean") throw Error("not supported");
          return resolve(data);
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
  serve(path,id=>readGateway("ws://127.0.0.1:18789",device,false,id));
}
module.exports={serve,readLocal};
