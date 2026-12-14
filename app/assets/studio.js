(() => {
  "use strict";
  const root = document.querySelector("#studio");
  const el = (tag, cls, ...children) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.append(...children);
    return n;
  };
  const heading = t => el("h2","",t);
  const note = t => el("small","",t);
  const row = (...x) => el("div","s-row",...x);
  const box = (...x) => el("section","s-card",...x);
  const fold = (label,...x) => el("details","",el("summary","",label),...x);
  const btn = (label,fn) => {
    const b = el("button","btn",label);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const date = t => new Date(t).toLocaleString();
  const providers = ["posthog-us","posthog-eu","openseo","stripe"];
  const notice = el("p","s-error");
  notice.setAttribute("role","alert");
  root.before(notice);
  let request = 0;
  let offset = 0;
  const route = () => {
    offset = 0;
    const project = location.hash.slice(1);
    run(project ? {action:"show",project} : {action:"list"});
  };
  async function run(cmd) {
    const seq = ++request;
    notice.textContent = "";
    root.inert = true;
    root.setAttribute("aria-busy","true");
    try {
      const r = await fetch("/dashboard/studio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(cmd),cache:"no-store"});
      if(r.redirected){location.assign("/sign-in");return;}
      const data = await r.json();
      if(seq !== request)return;
      if(!r.ok)throw Error(data.error || "Could not save.");
      if(cmd.action === "create") {
        history.pushState(null,"","#"+data.projects[0].id);
        offset=0;
      }
      if(cmd.action !== "show")offset=0;
      const scroll = window.scrollY;
      root.replaceChildren(cmd.action==="list" ? portfolio(data.projects) : detail(data.projects[0]));
      window.scrollTo(0,["list","create"].includes(cmd.action)?0:scroll);
    } catch(e) {
      notice.textContent = e.message;
      notice.scrollIntoView();
      if(!root.querySelector("form"))root.replaceChildren(btn("Back to portfolio",()=>{history.replaceState(null,"",location.pathname);route();}));
    } finally {
      if(seq===request){root.inert=false;root.removeAttribute("aria-busy");}
    }
  }
  function form(action,project,fields,label,values={}) {
    const f = el("form","s-form");
    for(const [name,title,options] of fields) {
      const i = document.createElement(options?"select":name==="body"&&action==="log"?"textarea":"input");
      if(options)for(const x of options)i.add(new Option(x,x));
      if(name==="credential"){i.type="password";i.autocomplete="new-password";}
      i.name=name;
      if(values[name])i.value=values[name];
      i.required=!["external_id","category","domain","phase"].includes(name);
      i.maxLength=name==="body"?(action==="log"?4000:300):name==="credential"?1024:253;
      f.append(el("label","",title,i));
    }
    f.append(el("button","btn btn-primary",label));
    f.onsubmit=e=>{
      e.preventDefault();
      const v=Object.fromEntries(new FormData(f));
      if(!v.category)delete v.category;
      if(action==="connect"&&values.sources?.[v.provider]&&!confirm("Replace this connection and clear its snapshot?"))return;
      run({action,project,...v});
    };
    return f;
  }
  const fields=[["name","Project name"],["domain","Domain · example.com"],["phase","Phase"]];
  function readiness(p) {
    const meter=el("progress","");
    meter.max=p.total||1;meter.value=p.ready;
    return el("div","s-ready",row(note("Processes in place"),el("strong","",p.ready+" / "+p.total)),meter,note(p.pending+" open tasks"));
  }
  function metrics(p,full) {
    const grid=el("div","s-grid");
    for(const [provider,s] of Object.entries(p.sources||{})){
      const d=s.snapshot;
      const card=box(note(provider.toUpperCase()+" · 30 DAYS"));
      if(!d)card.append(heading("Awaiting first sync"));
      else if(d.days){
        const chart=el("div","s-chart");
        const max=Math.max(1,...Object.values(d.days));
        for(const [day,count] of Object.entries(d.days)){
          const bar=el("div","");
          bar.style.height=Math.max(2,100*count/max)+"%";
          bar.title=day+" · "+count+" views";
          chart.append(bar);
        }
        card.append(heading(d.views.toLocaleString()+" views"),chart,row(note(Object.keys(d.days)[0]),note(Object.keys(d.days).at(-1))));
      } else if(d.minor_units){
        for(const [cc,n] of Object.entries(d.minor_units)){
          const fmt=new Intl.NumberFormat(undefined,{style:"currency",currency:cc});
          card.append(heading(fmt.format(n/10**fmt.resolvedOptions().maximumFractionDigits)));
        }
        card.append(el("p","",d.payments+" payments · less refunds, before fees"));
      } else card.append(heading(d.clicks+" clicks"),el("p","",d.impressions.toLocaleString()+" impressions"));
      if(s.synced)card.append(note("Updated "+date(s.synced)+" · Daily at 04:00 UTC"));
      if(full)card.append(row(btn("Refresh",()=>run({action:"refresh",project:p.id,provider})),btn("Disconnect",()=>{if(confirm("Remove credential and metrics?"))run({action:"disconnect",project:p.id,provider});})));
      grid.append(card);
    }
    return grid;
  }
  function portfolio(items){
    const add=fold("+ New project",form("create",undefined,[["name","Project name"]],"Create project"));
    add.open=!items.length;
    const out=el("div","",note("STUDIO   /   OVERVIEW"),el("h1","","Portfolio"),box(add));
    if(!items.length)out.append(heading("Start with one business."),el("p","","Each project starts with 33 processes to review. Add tasks, connect your data and give agents a place to report."));
    for(const p of items){
      const a=el("a","",p.name+" ↗");a.href="#"+p.id;
      out.append(box(row(heading(a),note([p.phase,p.domain].filter(Boolean).join(" · "))),readiness(p),metrics(p,false)));
    }
    return out;
  }
  function detail(p){
    const back=el("a","","← Portfolio");back.href="#";
    const out=el("div","",back,el("h1","",p.name),row(note([p.domain,p.phase].filter(Boolean).join(" / ")),fold("Edit project",form("edit",p.id,fields,"Save",p))),metrics(p,true));
    out.append(box(fold("Connect a data source",note("Use a read-only key. PostHog: project ID and personal key. OpenSEO: project ID and Basic authorization header. Stripe: restricted Charges read key; leave ID blank for a single account. Sync starts within a minute, then runs daily at 04:00 UTC."),
      form("connect",p.id,[["provider","Source",providers],["external_id","Project or account ID"],["credential","Credential"]],"Connect",p))));
    const entries=p.entries||[];
    const processes=box(heading("Processes"),readiness(p),fold("+ Add process",form("process",p.id,[["category","Group"],["body","Process"]],"Add")));
    const tasks=box(heading("Tasks"),form("task",p.id,[["body","Quick task"]],"Add"));
    const logs=box(heading("Activity"),fold("+ Log update",form("log",p.id,[["category","Source"],["body","Update"]],"Post")));
    const groups=new Map();
    for(const e of entries){
      const change=status=>run({action:"set",project:p.id,entry:e.id,status});
      if(e.kind==="process"){
        if(!groups.has(e.category))groups.set(e.category,fold(e.category));
        const select=el("select","");
        select.setAttribute("aria-label",e.body);
        for(const [v,t] of [["open","Not set"],["done","In place"],["blocked","Blocked"],["na","N/A"]])select.add(new Option(t,v));
        select.value=e.status;
        select.onchange=()=>{change(select.value);select.value=e.status;};
        groups.get(e.category).append(row(el("span","",e.body),select));
      }else if(e.kind==="task"){
        const c=el("input","");c.type="checkbox";c.checked=e.status==="done";
        c.onchange=()=>{change(c.checked?"done":"open");c.checked=!c.checked;};
        tasks.append(el("label","s-task",c,e.body));
      }else logs.append(el("article","",note(e.category+" · "+date(e.created)),el("p","",e.body)));
    }
    for(const group of [...groups.values()].reverse()){group.open=true;processes.append(group);}
    if(offset||entries.filter(e=>e.kind==="log").length===20){
      const page=n=>{offset+=n;run({action:"show",project:p.id,offset});};
      if(offset)logs.append(btn("Newer",()=>page(-20)));
      if(entries.filter(e=>e.kind==="log").length===20)logs.append(btn("Older",()=>page(20)));
    }
    out.append(el("div","s-grid",el("div","",tasks,logs),processes));
    return out;
  }
  addEventListener("hashchange",()=>{scrollTo(0,0);route();});
  route();
})();
