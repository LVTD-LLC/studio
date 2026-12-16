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
test("display real titles, never credentials, generated prompt snippets or delivery addresses",()=>{
 const read=name=>inventory([{...job,name}],projects)[0].name;
 for(const title of ["ShipRust — weekly SEO audit","BWR: Follow up (Mon–Fri)","Rowset + ShipRust","refresh-monthly-metrics"])
   assert.equal(read(title),title);
 for(const title of ["https://example.org","bearer AbcdEF","user@example.org","ghp_abc1234567890123","refresh\ntoday","secret: example","private daily","xoxb-12345","123456789","sk-live-12345","a".repeat(170)])
   assert.notEqual(read(title),title);
});
