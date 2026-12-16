// Run inside the target runtime, with stdout redirected into protected adapter storage.
// The shared secret is used on loopback only. Store only a newly issued read token.
const {identity,readGateway}=require("./gateway.cjs");
async function enroll(){
  const url="ws://127.0.0.1:18789";
  if(!process.env.OPENCLAW_GATEWAY_TOKEN || process.stdout.isTTY)throw Error("Setup required");
  const device=await readGateway(url,{...identity(),token:process.env.OPENCLAW_GATEWAY_TOKEN},true);
  // Check connectivity separately so a transient RPC failure never loses the paired identity.
  process.stdout.write(JSON.stringify(device));
}
enroll().catch(()=>{console.error("Read-only enrollment failed");process.exitCode=1;});
