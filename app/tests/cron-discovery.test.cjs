const {test}=require("node:test");
const assert=require("node:assert/strict");
const {inventory}=require("../../scripts/openclaw/inventory.cjs");
const projects=[{id:"a",name:"Ship Rust",domain:"shiprust.com",repo:"org/rust-kit"},
 {id:"b",name:"Rowset",domain:"rowset.dev"}];
const job={id:"555ee112-321e-47ed-a4d9-049dfa33ae79",enabled:true,
 schedule:{kind:"cron",expr:"0 9 * * *",tz:"UTC"},payload:{message:"Rowset private"},
 delivery:{to:"private"},state:{lastRunStatus:"ok",lastError:"private"}};
test("project aliases, ambiguity, disabled and secret isolation",()=>{
 const read=name=>inventory([{...job,name}],projects)[0];
 for(const name of ["Ship Rust daily","shiprust.com daily","rust-kit","shiprust"]){
  const row=read(name);
  assert.deepEqual(row.matches,["a"]);
  assert.equal(row.schedule,"0 9 * * * · UTC");
  assert.doesNotMatch(JSON.stringify(row),/private/);
 }
 assert.deepEqual(read("rowset2").matches,[]);
 assert.deepEqual(read("Rowset + shiprust").matches,["a","b"]);
 const hidden=inventory([{...job,enabled:false,name:"private daily",schedule:{kind:"cron",expr:"private"}}],projects)[0];
 assert.equal(hidden.enabled,false);
 assert.doesNotMatch(JSON.stringify(hidden),/private/);
 assert.throws(()=>inventory([job,job],projects));
});
