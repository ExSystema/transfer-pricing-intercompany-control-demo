/* Intercompany control room · concept demo. Vanilla JS, no dependencies. All data is fictional. */
(function(){
"use strict";
const D = window.TRAMONTANE;
const CFG = window.TRAMONTANE_CONFIG || {};
const G = D.group;
const ENT = Object.fromEntries(G.entities.map(e=>[e.id,e]));
const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = ms => new Promise(r=>setTimeout(r, reduced?Math.min(ms,30):ms));
const $ = (s,r)=> (r||document).querySelector(s);
const $$ = (s,r)=> Array.from((r||document).querySelectorAll(s));
const esc = s => String(s==null?"":s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => Math.round(n).toLocaleString("en-US");
const r2 = n => Math.round(n*100)/100;
const RANK = {ok:0, warn:1, bad:2, noagr:2};

/* ============================================================
   CONTROL ENGINE (real code, runs in the browser on fictional data)
   ============================================================ */
function amountAt(flow, base, rate){
  switch(flow.method){
    case "royalty": return base*rate/100;
    case "costplus": return base*(1+rate/100);
    case "unitprice": return base*rate;
    case "interest": return base*rate/100/4;
  } return null;
}
function impliedRate(flow, inv){
  const b = inv.base, p = inv.billed;
  switch(flow.method){
    case "royalty": return p/b*100;
    case "costplus": return (p/b-1)*100;
    case "unitprice": return p/b;
    case "interest": return p*4/b*100;
  } return null;
}
function evalInvoice(flow, inv){
  if(!flow.agreement || flow.method==="none") return {status:"noagr", inv};
  const implied = r2(impliedRate(flow, inv));
  const [lo, hi] = flow.range;
  const inRange = implied >= lo-1e-9 && implied <= hi+1e-9;
  const diff = r2(implied - flow.rate);
  const status = !inRange ? "bad" : (Math.abs(diff) > flow.tol+1e-9 ? "warn" : "ok");
  const expected = amountAt(flow, inv.base, flow.rate);
  const side = implied > hi ? "high" : implied < lo ? "low" : null;
  const bound = side==="high" ? amountAt(flow, inv.base, hi) : side==="low" ? amountAt(flow, inv.base, lo) : null;
  return {status, inv, implied, diff, expected, side, gapContract: inv.billed-expected, gapRange: bound==null?0:inv.billed-bound};
}
function evalShares(flow){
  const tot = Object.values(flow.actual).reduce((a,b)=>a+b,0);
  const rows = flow.participants.map(id=>{
    const share = flow.actual[id]/tot*100;
    const expShare = flow.expected[id];
    const dev = r2(share-expShare);
    const expectedContribution = tot*expShare/100;
    return {id, actual:flow.actual[id], share:r2(share), expShare, dev, status: Math.abs(dev)>flow.tol?"bad":"ok", balancing: flow.actual[id]-expectedContribution};
  });
  return {rows, total: tot};
}
function evalHTVI(){
  const h = G.fixedChecks.htvi, out = [];
  ["revenue","profit"].forEach(k=>{
    h.actuals[k].forEach((a,i)=>{
      const p = h.projections[k][i];
      out.push({metric:k, year:i+1, projection:p, actual:a, dev:r2((a-p)/p*100)});
    });
  });
  return {rows:out, threshold:h.threshold, exceeds: out.some(x=>Math.abs(x.dev)>h.threshold)};
}
function evalFlow(flow){
  const res = {flow};
  if(flow.method==="share"){
    res.shares = evalShares(flow); res.htvi = evalHTVI();
    res.invoiceResults = [];
    let st = res.shares.rows.some(r=>r.status==="bad") ? "bad" : "ok";
    if(res.htvi.exceeds) st = "bad";
    res.status = st;
  } else {
    res.invoiceResults = flow.invoices.map(i=>evalInvoice(flow,i));
    let st = !flow.agreement ? "noagr" : "ok";
    res.invoiceResults.forEach(r=>{ if(RANK[r.status]>RANK[st]) st=r.status; });
    if(RANK[st]<1 && flow.docs.some(d=>d.status==="missing")) st = "warn";
    res.status = st;
  }
  return res;
}
const RESULTS = G.flows.map(evalFlow);
const RES_BY_ID = Object.fromEntries(RESULTS.map(r=>[r.flow.id, r]));
function exposure(r){
  const f = r.flow; let c=0, rg=0, na=0;
  r.invoiceResults.forEach(x=>{
    if(x.status==="noagr") na += x.inv.billed;
    else { if(x.gapContract>0) c += x.gapContract; if(x.status==="bad") rg += Math.abs(x.gapRange); }
  });
  return {contract:c, range:rg, noagr:na, cur:f.currency};
}

/* ============================================================
   Documents: viewer, quote verification, ERP table
   ============================================================ */
const norm = s => String(s||"").toLowerCase().replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g," ").trim();
function quoteFound(doc, quote){
  const d = D.docs[doc]; if(!d || !quote) return false;
  return norm(d.text).includes(norm(quote));
}
function parseERP(){
  const t = D.docs["DOC-12"] ? D.docs["DOC-12"].text : "";
  const map = {};
  t.split("\n").forEach(l=>{
    const p = l.split("|").map(x=>x.trim());
    if(p.length>=6 && /^CC-/.test(p[0])) map[p[0]] = {entity:p[1], name:p[2], team:p[3], headcount:p[4], resp:p[5]};
  });
  return map;
}
const ERP = parseERP();
function srcChip(s){
  if(!s) return "";
  const page = s.page!=null && s.page!=="" ? s.page : "";
  return `<span class="srcchip" data-doc="${esc(s.doc)}" data-page="${esc(page)}" title="Open the source">${esc(s.doc)}${page!==""?" p."+esc(page):""}</span>`;
}
function srcChips(arr){ return (arr||[]).map(srcChip).join(""); }
function openDoc(id, page){
  const d = D.docs[id]; if(!d) return;
  const lines = d.text.split("\n");
  const html = lines.map(l=>{
    const m = l.match(/^\[p\.(\d+)\]/);
    const hl = m && page && String(m[1])===String(page);
    return `<div class="docline${hl?" hl":""}"${hl?' id="hl"':""}>${esc(l)||"&nbsp;"}</div>`;
  }).join("");
  const mi = $("#modalIn");
  mi.innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(id)}</h3><button class="btn ghost small" id="mClose">Close</button></div>
   <p class="muted" style="margin:4px 0 8px">${esc(d.file)}${page?` · page ${esc(page)} highlighted`:""}</p>${html}`;
  $("#modal").classList.remove("hidden");
  $("#mClose").onclick = closeModal;
  const h = $("#hl"); if(h) h.scrollIntoView({block:"center"});
}
function closeModal(){ $("#modal").classList.add("hidden"); emit("modal:closed"); }
$("#modal").addEventListener("click", e=>{ if(e.target.id==="modal") closeModal(); });
document.addEventListener("keydown", e=>{ if(e.key==="Escape") closeModal(); });
document.addEventListener("click", e=>{
  const c = e.target.closest(".srcchip"); if(c) openDoc(c.dataset.doc, c.dataset.page);
});

/* ============================================================
   Tabs
   ============================================================ */
function showView(v){
  ["map","docs","dempe","profile","about"].forEach(k=>{
    $("#v-"+k).classList.toggle("hidden", k!==v);
  });
  $$("#tabs .tab").forEach(t=>t.classList.toggle("active", t.dataset.v===v));
  window.scrollTo({top:0});
}
$$("#tabs .tab").forEach(t=>t.addEventListener("click",()=>showView(t.dataset.v)));

/* ============================================================
   GROUP MAP
   ============================================================ */
let selectedFlow = null;
function pairKey(a,b){ return [a,b].sort().join("-"); }
function buildEdges(){
  const byPair = {};
  G.flows.forEach(f=> f.edges.forEach(([a,b])=>{ (byPair[pairKey(a,b)] = byPair[pairKey(a,b)]||[]).push(f.id); }));
  const edges = [];
  G.flows.forEach(f=>{
    f.edges.forEach(([a,b],ei)=>{
      const list = byPair[pairKey(a,b)]; const idx = list.indexOf(f.id);
      const off = (idx - (list.length-1)/2) * 46;
      edges.push({flow:f, a, b, off, first: ei===0});
    });
  });
  return edges;
}
function renderMap(){
  const root = $("#v-map");
  const nBad = RESULTS.filter(r=>r.status==="bad"||r.status==="noagr").length;
  const nWarn = RESULTS.filter(r=>r.status==="warn").length;
  const nOk = RESULTS.filter(r=>r.status==="ok").length;
  const c25 = G.consolidatedRevenue["2025"], c24 = G.consolidatedRevenue["2024"];
  root.innerHTML = `
  <div class="notice"><b>Fictional data.</b> An invented AI group, for a concept demo. Figures are computed by code. Click a flow on the map.</div>
  <div class="tryit"><b>Try it</b><span>Click a flow, then</span><button class="btn primary small" id="m1btn">Prepare a licence contract</button></div>
  <div class="kpis">
    <div class="kpi"><b>${RESULTS.length}</b><span>intercompany flows</span></div>
    <div class="kpi bad"><b>${nBad}</b><span>flows with an alert</span></div>
    <div class="kpi warn"><b>${nWarn}</b><span>flows to review</span></div>
    <div class="kpi ok"><b>${nOk}</b><span>flows within tolerance</span></div>
  </div>
  <div class="graphwrap"><svg class="graph" id="gsvg" viewBox="0 150 1000 370" role="img" aria-label="Group chart with intercompany flows"></svg>
   <div class="legend"><span><i style="border-color:var(--ok)"></i>within tolerance</span><span><i style="border-color:var(--amber)"></i>to review</span><span><i style="border-color:var(--red)"></i>outside range / alert</span><span><i style="border-color:var(--red);border-top-style:dashed"></i>no agreement</span><span>Arrow = direction of the charge</span></div></div>
  <div class="flowchips" id="chips"></div>
  <div id="dash"></div>
  <div class="card" id="cbcr"><div class="sec-title"><h3 style="margin:0">Public country-by-country reporting <span class="badge real">computed</span></h3><button class="btn ghost small" id="cbcrAsk">Ask the assistant</button></div>
   <div class="grid2"><div>${[["2024",c24],["2025",c25]].map(([y,v])=>`<div class="b" style="display:flex;gap:10px;align-items:center;margin:6px 0"><span style="width:44px" class="mono">${y}</span><div style="position:relative;flex:1;height:18px;background:#eee7cf"><i style="display:block;height:100%;width:${Math.min(100,v/1200*100).toFixed(1)}%;background:${v>=750?"var(--orange)":"var(--ok)"}"></i><u style="position:absolute;left:${(750/1200*100).toFixed(1)}%;top:-4px;bottom:-4px;border-left:2px solid var(--ink)"></u></div><span class="mono" style="width:90px;text-align:right">EUR ${fmt(v)}m</span></div>`).join("")}<div class="muted" style="font-size:13px">Line = EUR 750 million threshold ${srcChip({doc:"DOC-11",page:2})}</div></div>
   <div>${(c24>=750&&c25>=750)?`<span class="badge bad">in scope of the test</span>`:`<span class="badge ok">below the threshold</span>`}<p style="margin:8px 0 0">${(c24>=750&&c25>=750)?"Revenue is above the threshold in both years. The report is due within 12 months of the balance sheet date. The first year in scope depends on national transposition.":"Revenue is below the threshold in at least one year."}</p></div></div></div>`;
  root.insertAdjacentHTML("beforeend", shareholderHTML());
  wireShareholders();
  drawGraph(); drawChips();
  $("#m1btn").addEventListener("click", openM1);
  $("#cbcrAsk").addEventListener("click", ()=>{ toggleChat(true); askReplay("q1"); });
  if(!selectedFlow) selectFlow("F1", false);
  else selectFlow(selectedFlow, false);
}
function drawGraph(){
  const svg = $("#gsvg");
  const W=176, H=46;
  let s = `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="13" markerHeight="13" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#1f1f1f"/></marker></defs>`;
  const edges = buildEdges();
  edges.forEach(e=>{
    const A = ENT[e.a], B = ENT[e.b];
    const dx = B.x-A.x, dy = B.y-A.y, len = Math.hypot(dx,dy)||1;
    const nx = -dy/len, ny = dx/len;
    const mx = (A.x+B.x)/2 + nx*e.off, my = (A.y+B.y)/2 + ny*e.off;
    // trim start/end to node borders (approximate with ellipse)
    const trim = (P,Q)=>{ const ux=(Q.x-P.x), uy=(Q.y-P.y); const l=Math.hypot(ux,uy)||1; const tx = Math.abs(ux/l)>0 ? (W/2)/Math.abs(ux/l) : 1e9; const ty = Math.abs(uy/l)>0 ? (H/2)/Math.abs(uy/l) : 1e9; const t = Math.min(tx,ty)+4; return {x:P.x+ux/l*t, y:P.y+uy/l*t}; };
    // direction: flow.from -> flow.to for edge 0; for F3 keep drawn order without arrow
    const p0 = trim({x:A.x,y:A.y},{x:mx,y:my}), p1 = trim({x:B.x,y:B.y},{x:mx,y:my});
    const st = RES_BY_ID[e.flow.id].status;
    const sel = selectedFlow===e.flow.id ? " sel":"";
    const d = `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    const hasArrow = e.flow.method!=="share";
    // flow direction: if flow.from==e.a, arrow at end; else arrow at start
    const reverse = hasArrow && e.flow.from===e.b;
    s += `<g data-f="${e.flow.id}"><path class="hit" d="${d}"/><path class="edge ${st}${sel}" d="${d}" ${hasArrow? (reverse?'marker-start="url(#arr)"':'marker-end="url(#arr)"'):""}/></g>`;
    if(e.first || true){
      const t = e.flow.labelT || 0.5, a0=(1-t)*(1-t), a1=2*(1-t)*t, a2=t*t;
      const lx = a0*p0.x + a1*mx + a2*p1.x, ly = a0*p0.y + a1*my + a2*p1.y;
      const lw = e.flow.id.length*7.2+10;
      s += `<g class="elabel${sel}" data-f="${e.flow.id}" style="cursor:pointer"><rect x="${(lx-lw/2).toFixed(1)}" y="${(ly-9).toFixed(1)}" width="${lw}" height="18"/><text x="${lx.toFixed(1)}" y="${(ly+4).toFixed(1)}" text-anchor="middle">${e.flow.id}</text></g>`;
    }
  });
  G.entities.forEach(n=>{
    const flagged = RESULTS.some(r=> (r.status==="bad"||r.status==="noagr") && r.flow.edges.some(([a,b])=>a===n.id||b===n.id));
    s += `<g class="node"><rect x="${n.x-W/2}" y="${n.y-H/2}" width="${W}" height="${H}"/>${flagged?`<rect x="${n.x-W/2}" y="${n.y-H/2}" width="6" height="${H}" fill="#e10500" stroke="none"/>`:""}<text x="${n.x+2}" y="${n.y-3}" text-anchor="middle">${esc(n.short)}</text><text class="sub" x="${n.x+2}" y="${n.y+13}" text-anchor="middle">${esc(n.country)}</text></g>`;
  });
  svg.innerHTML = s;
  $$("[data-f]", svg).forEach(g=>g.addEventListener("click",()=>selectFlow(g.dataset.f, true)));
}
function drawChips(){
  $("#chips").innerHTML = RESULTS.map(r=>`<button class="chip${selectedFlow===r.flow.id?" sel":""}" data-f="${r.flow.id}"><span class="dot ${r.status}"></span>${r.flow.id} · ${esc(r.flow.name)}</button>`).join("");
  $$("#chips .chip").forEach(b=>b.addEventListener("click",()=>selectFlow(b.dataset.f,true)));
}
function selectFlow(id, scroll){
  selectedFlow = id;
  drawGraph(); drawChips();
  renderDash(RES_BY_ID[id]);
  emit("flow:"+id);
  if(scroll) $("#dash").scrollIntoView({behavior:reduced?"auto":"smooth", block:"start"});
}

/* ---------- dashboard ---------- */
function statusBadge(st, flowLevel){
  const t = {ok:"within tolerance", warn:"to review", bad:flowLevel?"alert":"outside range", noagr:"no agreement"}[st];
  return `<span class="badge ${st}">${t}</span>`;
}
function rangeBar(flow, results){
  if(!flow.range) return "";
  const [lo,hi] = flow.range;
  const vals = results.filter(x=>x.implied!=null).map(x=>x.implied).concat([lo,hi,flow.rate]);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const pad = (mx-mn)*0.18 || 1;
  const a = mn-pad, b = mx+pad;
  const pos = v => ((v-a)/(b-a)*100).toFixed(2)+"%";
  let h = `<div class="rbar"><div class="track"></div><div class="band" style="left:${pos(lo)};width:calc(${pos(hi)} - ${pos(lo)})"></div>`;
  h += `<div class="tick" style="left:${pos(flow.rate)}"></div><div class="lbl" style="left:${pos(flow.rate)};top:0">contract ${flow.rate}</div>`;
  h += `<div class="lbl" style="left:${pos(lo)};top:46px">${lo}</div><div class="lbl" style="left:${pos(hi)};top:46px">${hi}</div>`;
  results.forEach(x=>{ if(x.implied!=null) h += `<div class="pt ${x.status}" style="left:${pos(x.implied)}" title="${esc(x.inv.no)}: ${x.implied}"></div>`; });
  return h + `</div><div class="muted" style="font-size:12.5px">Green band = arm's length range retained in the group policy (${lo} to ${hi}). Squares = implied rate of each invoice.</div>`;
}
function dashAlerts(r){
  const f = r.flow, out = [];
  if(!f.agreement) out.push({sev:"bad", t:`No agreement for this flow`, d:"A charge is invoiced and no written agreement exists (DOC-09 p.2).", src:{doc:"DOC-09",page:2}});
  r.invoiceResults.forEach((x,i)=>{
    if(x.status==="bad") out.push({sev:"bad", t:`${x.inv.no}: implied ${x.implied} ${x.side==="high"?"above":"below"} the range`, d:`Range ${f.range[0]} to ${f.range[1]}, contract ${f.rate}. Difference with the range bound: ${fmt(Math.abs(x.gapRange))} ${f.currency}.`, inv:i});
    else if(x.status==="warn") out.push({sev:"warn", t:`${x.inv.no}: implied ${x.implied}, outside the tolerance of ±${f.tol}`, d:`Inside the range but ${x.diff>0?"above":"below"} the contract rate by ${Math.abs(x.diff)}. Difference with the contract amount: ${fmt(Math.abs(x.gapContract))} ${f.currency}.`, inv:i});
    else if(x.status==="noagr") out.push({sev:"bad", t:`${x.inv.no}: invoice of ${fmt(x.inv.billed)} ${f.currency} without agreement`, d:"No agreement found for this pair of entities and this service.", inv:i});
  });
  if(r.shares){
    r.shares.rows.filter(x=>x.status==="bad").forEach(x=>out.push({sev:"bad", t:`${ENT[x.id].short}: contribution share ${x.share}% against ${x.expShare}% expected`, d:`Deviation ${x.dev>0?"+":""}${x.dev} points (tolerance ±${f.tol}). Balancing payment indicated: ${x.balancing>0?"receives":"pays"} USD ${r2(Math.abs(x.balancing))} million.`}));
    if(r.htvi.exceeds) out.push({sev:"bad", t:"Outcomes exceed the projections used for the buy-in by more than 20%", d:"Indicator for the hard-to-value intangibles approach. See the table below.", src:{doc:"DOC-03",page:7}});
  }
  f.docs.forEach(d=>{
    if(d.status==="missing") out.push({sev:"warn", t:`Missing document: ${d.label}`, d:d.note||"Not in the file."});
    if(d.status==="outdated") out.push({sev:"warn", t:`Outdated document: ${d.label}`, d:d.note||"To be refreshed."});
  });
  // review points from the model-run DEMPE review whose entities all belong to this flow
  const parties = new Set((f.participants||[f.from,f.to]));
  if(D.dempe && D.dempe.findings){
    D.dempe.findings.forEach(fd=>{
      const ents = (fd.entities||[]).filter(Boolean);
      if(ents.length && ents.every(e=>parties.has(e))) out.push({sev: fd.severity==="high"?"bad":"warn", t:`Review point (model run): ${fd.title}`, d:`Severity ${fd.severity}, confidence ${fd.confidence||"n/a"}. See the DEMPE review tool.`, finding:fd.id});
    });
  }
  return out;
}
function renderDash(r){
  const f = r.flow, from = ENT[f.from], to = ENT[f.to];
  const al = dashAlerts(r);
  const ex = exposure(r);
  const latest = r.invoiceResults.filter(x=>x.implied!=null).slice(-1)[0];
  let kp = `<div class="kpis">`;
  if(f.method==="share"){
    kp += `<div class="kpi"><b>${f.participants.length}</b><span>participants</span></div><div class="kpi"><b>USD ${f.buyin}m</b><span>buy-in (Atlas-1)</span></div><div class="kpi ${r.shares.rows.some(x=>x.status==="bad")?"bad":"ok"}"><b>${r.shares.rows.filter(x=>x.status==="bad").length}</b><span>shares out of tolerance</span></div>`;
  } else if(f.rate!=null){
    kp += `<div class="kpi"><b>${f.rate}</b><span>contract (${esc(f.unitLabel)})</span></div><div class="kpi"><b>${f.range[0]} – ${f.range[1]}</b><span>arm's length range</span></div><div class="kpi ${latest&&latest.status!=="ok"?latest.status:"ok"}"><b>${latest?latest.implied:"–"}</b><span>latest implied</span></div>`;
    kp += `<div class="kpi ${ex.contract>0?"warn":"ok"}"><b>${fmt(ex.contract)}</b><span>above contract amount, ${f.currency}</span></div>`;
    if(ex.range>0) kp += `<div class="kpi bad"><b>${fmt(ex.range)}</b><span>beyond the range bound, ${f.currency}</span></div>`;
  } else {
    kp += `<div class="kpi bad"><b>${f.agreement?"–":"none"}</b><span>agreement</span></div>`;
    if(ex.noagr) kp += `<div class="kpi bad"><b>${fmt(ex.noagr)}</b><span>invoiced without agreement, ${f.currency}</span></div>`;
  }
  kp += `</div>`;
  let h = `<div class="card"><div class="row" style="justify-content:space-between"><div><h2>${f.id} · ${esc(f.name)}</h2><div class="muted">${esc(f.type)} · ${esc(from.name)} ${f.method==="share"?"with":"→"} ${esc(to.name)}${f.participants?" and "+esc(ENT.SGP.name):""}</div></div><div>${statusBadge(r.status,true)} ${f.agreement?`<span class="srcchip" data-doc="${f.agreement}" data-page="${f.page||""}">${f.agreement}${f.page?" p."+f.page:""}</span>`:`<span class="badge bad">no agreement</span>`}</div></div>${kp}`;
  if(f.range && r.invoiceResults.length) h += rangeBar(f, r.invoiceResults);
  h += `</div>`;

  h += `<div class="card"><h3 style="margin-top:0">Alerts <span class="badge real">computed</span></h3><div class="alerts">${al.length? al.map((a,i)=>`<div class="al ${a.sev}"><div class="t"><b>${esc(a.t)}</b><div>${esc(a.d)}</div>${a.src?srcChip(a.src):""}</div>${a.inv!=null?`<button class="btn ghost small" data-inv="${a.inv}">Open draft message</button>`:""}${a.finding?`<button class="btn ghost small" data-go="dempe">Open review</button>`:""}</div>`).join("") : `<div class="muted">No alert on this flow.</div>`}</div><div id="draft"></div></div>`;

  if(r.shares){
    h += `<div class="card"><h3 style="margin-top:0">Contributions against expected shares <span class="badge real">computed</span></h3><div class="tw"><table><tr><th>Participant</th><th class="n">Contribution (USD m)</th><th class="n">Actual share</th><th class="n">Expected share</th><th class="n">Deviation</th><th class="n">Balancing payment (USD m)</th><th>Status</th></tr>${r.shares.rows.map(x=>`<tr><td>${esc(ENT[x.id].short)}</td><td class="n">${x.actual}</td><td class="n">${x.share}%</td><td class="n">${x.expShare}%</td><td class="n">${x.dev>0?"+":""}${x.dev}</td><td class="n">${x.balancing>0?"+":""}${r2(x.balancing)}</td><td>${statusBadge(x.status)}</td></tr>`).join("")}</table></div><p class="muted">Balancing payment: positive = the participant over-contributed and should receive, negative = should pay, to bring contributions back to the expected shares. Source ${srcChip({doc:"DOC-03",page:9})}</p>
    <h3>Hard-to-value intangibles indicator <span class="badge real">computed</span></h3>${htviTable(r.htvi)}</div>`;
  }

  // local rules
  const cs = Array.from(new Set((f.participants||[f.from,f.to]).map(e=>ENT[e].country)));
  h += `<details class="card"><summary style="cursor:pointer;font:700 16px var(--mono)">Local rules to keep in mind (${cs.join(", ")}) <span class="badge">sourced · ${esc(D.rules.asOf)}</span></summary><div class="grid2" style="margin-top:10px">${cs.map(c=>{
    const ct = D.rules.countries[c]; if(!ct) return "";
    return `<div class="box"><h4>${esc(ct.name)}</h4>${ct.items.map(it=>`<p style="margin:6px 0">${esc(it.text)}<br><span class="muted" style="font-size:12.5px">${it.url?`<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.src)}</a>`:esc(it.src)}</span></p>`).join("")}</div>`;
  }).join("")}</div><p class="muted" style="margin-bottom:0">${esc(D.rules.note)}</p></details>`;

  // invoices
  if(r.invoiceResults.length){
    h += `<div class="card"><h3 style="margin-top:0">Invoices from the ERP</h3><div class="tw"><table><tr><th>Invoice</th><th class="n">Base</th><th class="n">Billed (${f.currency})</th><th class="n">Implied</th><th class="n">Contract</th><th>Status</th></tr>${r.invoiceResults.map((x,i)=>`<tr class="click" data-inv="${i}"><td class="mono">${esc(x.inv.no)}<br><span class="muted">${esc(x.inv.label)}</span></td><td class="n">${x.inv.base==null?"–":fmt(x.inv.base)}</td><td class="n">${fmt(x.inv.billed)}</td><td class="n">${x.implied==null?"–":x.implied}</td><td class="n">${f.rate==null?"–":f.rate}</td><td>${statusBadge(x.status)}</td></tr>`).join("")}</table></div><p class="muted" style="margin-bottom:0">Implied value: ${esc(impliedFormula(f))}. Click a line for the draft message.</p></div>`;
  }
  // history
  const hist = f.history.slice();
  if(r.invoiceResults.length && f.method!=="none"){
    const tb = r.invoiceResults.reduce((a,x)=>a+(x.inv.base||0),0), tbill = r.invoiceResults.reduce((a,x)=>a+x.inv.billed,0);
    hist.push({year:"2026 (to date)", amount:tbill, implied: r2(impliedRate(f,{base:tb,billed:tbill})), computed:true});
  } else if(r.invoiceResults.length){ hist.push({year:"2026 (to date)", amount:r.invoiceResults.reduce((a,x)=>a+x.inv.billed,0), implied:null, computed:true}); }
  if(hist.length){
    h += `<div class="card"><h3 style="margin-top:0">History</h3><div class="tw"><table><tr><th>Year</th><th class="n">Amount (${f.currency})</th><th class="n">Implied</th></tr>${hist.map(x=>`<tr><td>${x.year}</td><td class="n">${fmt(x.amount)}</td><td class="n">${x.implied==null?"–":x.implied}${x.computed?' <span class="badge real">computed</span>':""}</td></tr>`).join("")}</table></div></div>`;
  }
  // documents
  h += `<div class="card"><h3 style="margin-top:0">Documents and contracts for this flow</h3><div class="tw"><table><tr><th>Document</th><th>Status</th><th>Note</th><th></th></tr>${f.docs.map(d=>`<tr><td>${esc(d.label)}</td><td><span class="badge ${d.status==="available"?"ok":d.status==="outdated"?"warn":"bad"}">${d.status}</span></td><td>${esc(d.note||"")}</td><td>${d.doc?`<button class="btn ghost small srcchip" data-doc="${d.doc}" data-page="">View</button>`:""}</td></tr>`).join("")}</table></div></div>`;

  const dash = $("#dash"); dash.innerHTML = h;
  $$("[data-inv]", dash).forEach(b=>b.addEventListener("click",ev=>{ ev.stopPropagation(); showDraft(r, +b.dataset.inv); }));
  $$("[data-go]", dash).forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
}
function impliedFormula(f){
  return {royalty:"billed ÷ base × 100", costplus:"(billed ÷ cost base − 1) × 100", unitprice:"billed ÷ (kW × months)", interest:"quarterly interest × 4 ÷ principal × 100", none:"not applicable"}[f.method];
}
function htviTable(h){
  return `<div class="tw"><table><tr><th>Metric (USD m)</th><th>Year</th><th class="n">Projection at valuation</th><th class="n">Actual</th><th class="n">Deviation</th><th>Against ${h.threshold}%</th></tr>${h.rows.map(x=>`<tr><td>${x.metric}</td><td>${x.year}</td><td class="n">${x.projection}</td><td class="n">${x.actual}</td><td class="n">${x.dev>0?"+":""}${x.dev}%</td><td>${Math.abs(x.dev)>h.threshold?'<span class="badge bad">above</span>':'<span class="badge ok">below</span>'}</td></tr>`).join("")}</table></div>
  <p class="muted">Indicator only. The OECD exemptions are tested on the effect on the compensation (20%) and, after a five-year commercialisation period, on the gap between projections and outcomes (20%). Sources: <a href="https://tpcases.com/chapter-vi-paragraph-6-193/" target="_blank" rel="noopener">TPG Chapter VI para. 6.193</a>; <a href="https://gov.uk/hmrc-internal-manuals/international-manual/intm440176" target="_blank" rel="noopener">HMRC INTM440176</a>. Projections and outcomes: ${srcChip({doc:"DOC-03",page:7})}${srcChip({doc:"DOC-03",page:8})}</p>`;
}
function draftText(r, i){
  const f = r.flow, x = r.invoiceResults[i], inv = x.inv;
  const to = f.method==="none"||!f.agreement ? f.to : f.from;
  const contact = G.contacts[f.to] || G.contacts.HOLD;
  const first = contact.name.split(" ")[0];
  if(x.status==="noagr"){
    return `Subject: Invoice ${inv.no}, no agreement found

Hello ${first},

Invoice ${inv.no} (${inv.label}, ${fmt(inv.billed)} ${f.currency}) was issued by ${ENT[f.from].name} to ${ENT[f.to].name}. I cannot find a signed agreement covering this service for 2026.

Could you confirm:
1. what service was provided, and by which team;
2. whether an agreement exists that is not in the repository;
3. how the amount was calculated and on which cost base.

Until we have this, the charge cannot be supported under the group transfer pricing policy.

Thank you,
[Name]`;
  }
  const unit = f.method==="unitprice" ? "EUR per kW per month" : "%";
  const what = {royalty:"royalty rate", costplus:"mark-up on costs", unitprice:"unit price", interest:"interest rate"}[f.method];
  return `Subject: Invoice ${inv.no}, ${what} differs from agreement ${f.agreement}

Hello ${first},

Invoice ${inv.no} (${inv.label}) bills ${fmt(inv.billed)} ${f.currency}. On a base of ${fmt(inv.base)}, this corresponds to an implied ${what} of ${x.implied} ${unit}.
The agreement provides ${f.rate} ${unit}, and the arm's length range in our policy is ${f.range[0]} to ${f.range[1]}.

At the contract ${what} the amount would be ${fmt(x.expected)} ${f.currency}, a difference of ${fmt(Math.abs(x.gapContract))} ${f.currency}.

Could you check:
1. which ${what} was applied and where it comes from;
2. whether the base is the one defined in the agreement;
3. whether an amendment exists that we do not have.

If it is an error we will prepare a correcting note. If it is intended, we need the amendment so that the documentation can be updated.

Thank you,
[Name]`;
}
function showDraft(r, i){
  const f = r.flow, x = r.invoiceResults[i];
  const contact = G.contacts[f.to] || G.contacts.HOLD;
  const text = draftText(r, i);
  const box = $("#draft");
  box.innerHTML = `<h3>Draft message for ${esc(x.inv.no)} <span class="badge sim">drafted for a person to review</span></h3>
   <div class="grid2"><div class="box"><h4>Proposed local contact <span class="badge sim">fictional</span></h4><b>${esc(contact.name)}</b><br>${esc(contact.role)}<br>${esc(contact.phone)}<br>${esc(contact.mail)}</div>
   <div class="box"><h4>Status</h4>Open · awaiting review by a tax professional<br><span class="muted">Nothing is sent or booked by the tool.</span></div></div>
   <div class="msg" style="margin-top:10px" id="msgtxt"></div><div class="row" style="margin-top:8px"><button class="btn small" id="cpy">Copy the message</button></div>`;
  $("#msgtxt").textContent = text;
  $("#cpy").onclick = ev=>{ const b=ev.target; const done=()=>{const o=b.textContent;b.textContent="Copied";setTimeout(()=>b.textContent=o,1300)};
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done,()=>{}); else { const ta=document.createElement("textarea"); ta.value=text; document.body.appendChild(ta); ta.select(); try{document.execCommand("copy");done();}catch(e){} ta.remove(); } };
  box.scrollIntoView({behavior:reduced?"auto":"smooth", block:"center"});
}

/* ============================================================
   DOCUMENTATION
   ============================================================ */
let docTab = "func", funcEnt = null;
function renderDocs(){
  const root = $("#v-docs");
  const tabs = [["func","Functional analysis"],["biz","Business model"],["gov","Board and governance"],["intang","Intangibles: DEMPE, cost sharing, buy-in"],["files","Related files"]];
  root.innerHTML = `<h2>Documentation</h2><div class="tryit"><b>Try it</b><span>Generate the documentation section of a flow</span><button class="btn primary small" id="m3btn">Generate documentation</button></div><p class="muted">Click a source tag to open the document at that page.</p>
  <div class="subtabs">${tabs.map(t=>`<button class="subtab${docTab===t[0]?" active":""}" data-t="${t[0]}">${t[1]}</button>`).join("")}</div><div id="docbody"></div>`;
  $$(".subtab", root).forEach(b=>b.addEventListener("click",()=>{docTab=b.dataset.t; renderDocs();}));
  const body = $("#docbody");
  if(docTab==="func") body.innerHTML = funcHTML();
  if(docTab==="biz") body.innerHTML = bizHTML();
  if(docTab==="gov") body.innerHTML = govHTML();
  if(docTab==="intang") body.innerHTML = intangHTML();
  if(docTab==="files") body.innerHTML = filesHTML();
  $$("[data-ent]", body).forEach(b=>b.addEventListener("click",()=>{funcEnt=b.dataset.ent; renderDocs();}));
  const ex = $("#exportFunc"); if(ex) ex.addEventListener("click", exportFunc);
  const m3 = $("#m3btn"); if(m3) m3.addEventListener("click", openM3);
  if(docTab==="intang"){ wireSensitivity(RES_BY_ID.F7.flow); }
}
function funcHTML(){
  const F = D.functional;
  if(!F || !F.entities) return `<div class="notice">The model output file for the functional analysis is not present in this copy.</div>`;
  if(!funcEnt) funcEnt = (F.entities.find(e=>e.entity_id==="RES")||F.entities[0]).entity_id;
  const e = F.entities.find(x=>x.entity_id===funcEnt) || F.entities[0];
  let h = `<div class="notice"><b>Model run on the documents.</b> Code checks every quote and every cost centre against the sources. A person validates before use.</div>`;
  h += `<div class="flowchips">${F.entities.map(x=>`<button class="chip${x.entity_id===e.entity_id?" sel":""}" data-ent="${esc(x.entity_id)}">${esc((ENT[x.entity_id]||{short:x.name}).short)}</button>`).join("")}</div>`;
  h += `<div class="card"><h3 style="margin-top:0">${esc(e.name||(ENT[e.entity_id]||{}).name||e.entity_id)}</h3><p><b>Characterisation proposed by the model:</b> ${esc(e.characterisation||"not documented")}</p>
   <h4>Functions</h4><div class="tw"><table><tr><th>Function</th><th>Performed by (as documented)</th><th>Sources</th><th>ERP link</th></tr>${(e.functions||[]).map(fn=>{
     const l = fn.erp_link; let lk = `<span class="muted">none</span>`;
     if(l && l.cost_centre){ const ok = !!ERP[l.cost_centre]; lk = `<span class="badge ${ok?"ok":"bad"}">${esc(l.cost_centre)} ${ok?"✓ found in ERP":"✗ not in ERP"}</span><br><span class="muted" style="font-size:12.5px">${ok?esc(ERP[l.cost_centre].name)+" · team "+esc(ERP[l.cost_centre].team)+" · "+esc(ERP[l.cost_centre].resp)+" · "+esc(ERP[l.cost_centre].headcount)+" FTE":esc(l.responsible||"")}</span>`; }
     return `<tr><td>${esc(fn.function)}</td><td>${esc(fn.performed_by)}</td><td>${srcChips(fn.sources)}</td><td>${lk}</td></tr>`;}).join("")||`<tr><td colspan="4" class="muted">none documented</td></tr>`}</table></div>
   <h4>Assets</h4><ul>${(e.assets||[]).map(a=>`<li>${esc(a.asset)} · owner in contract: ${esc(a.owner_in_contract)} ${srcChips(a.sources)}</li>`).join("")||"<li class='muted'>none documented</li>"}</ul>
   <h4>Risks</h4><div class="tw"><table><tr><th>Risk</th><th>Borne by, in contract</th><th>Control in practice</th><th>Sources</th></tr>${(e.risks||[]).map(k=>`<tr><td>${esc(k.risk)}</td><td>${esc(k.borne_by_in_contract)}</td><td>${esc(k.control_in_practice)}</td><td>${srcChips(k.sources)}</td></tr>`).join("")||`<tr><td colspan="4" class="muted">none documented</td></tr>`}</table></div></div>`;
  const C = F.contradictions||[];
  h += `<div class="card"><h3 style="margin-top:0">Contradictions between contract and practice (${C.length})</h3>${C.map(c=>{
     const q1 = c.contract_says||{}, q2 = c.practice_says||{};
     const v1 = quoteFound(q1.doc,q1.quote), v2 = quoteFound(q2.doc,q2.quote);
     return `<div class="box" style="margin-bottom:8px"><b>${esc(c.title)}</b><div class="grid2" style="margin-top:6px"><div><div class="muted">Contract says ${srcChip(q1)}</div><i>"${esc(q1.quote)}"</i><br><span class="badge ${v1?"ok":"bad"}">${v1?"quote verified in source":"quote not found verbatim"}</span></div><div><div class="muted">Practice says ${srcChip(q2)}</div><i>"${esc(q2.quote)}"</i><br><span class="badge ${v2?"ok":"bad"}">${v2?"quote verified in source":"quote not found verbatim"}</span></div></div></div>`;}).join("")||`<div class="muted">None reported.</div>`}
   ${(F.missing_information||[]).length?`<details style="margin-top:12px"><summary><b>Missing information reported (${F.missing_information.length})</b></summary><ul>${F.missing_information.map(m=>`<li>${esc(m)}</li>`).join("")}</ul></details>`:""}
   <div class="row" style="margin-top:10px"><button class="btn" id="exportFunc">Insert in documentation: download as Word (.doc)</button></div></div>`;
  return h;
}
function exportFunc(){
  const F = D.functional; if(!F) return;
  let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Functional analysis (draft)</title></head><body><h1>Functional analysis, Tramontane Group</h1><p><i>Draft produced from the documents by a model and checked by code. To be validated by a tax professional.</i></p>`;
  F.entities.forEach(e=>{
    html += `<h2>${esc(e.name||e.entity_id)}</h2><p>Characterisation: ${esc(e.characterisation||"not documented")}</p><h3>Functions</h3><ul>${(e.functions||[]).map(f=>`<li>${esc(f.function)}: ${esc(f.performed_by)} [${(f.sources||[]).map(s=>esc(s.doc)+" p."+esc(s.page)).join(", ")}]</li>`).join("")}</ul><h3>Risks</h3><ul>${(e.risks||[]).map(k=>`<li>${esc(k.risk)}: contract ${esc(k.borne_by_in_contract)}; practice ${esc(k.control_in_practice)}</li>`).join("")}</ul>`;
  });
  html += `<h2>Contradictions</h2><ul>${(F.contradictions||[]).map(c=>`<li><b>${esc(c.title)}</b>: contract "${esc((c.contract_says||{}).quote)}" against practice "${esc((c.practice_says||{}).quote)}"</li>`).join("")}</ul></body></html>`;
  const blob = new Blob(["﻿",html],{type:"application/msword"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "Functional_analysis_draft.doc";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function bizHTML(){
  const B = D.business;
  const max = Math.max(...B.entityFigures.map(x=>x.revenue));
  const sum = B.entityFigures.reduce((a,x)=>a+x.revenue,0), ig = B.entityFigures.reduce((a,x)=>a+x.ig,0);
  const cons = G.consolidatedRevenue["2025"], gap = r2(sum-ig-cons);
  return `<div class="card"><p>${esc(B.summary)} ${srcChip({doc:"DOC-10",page:1})}</p>
   <div class="grid3">${B.activities.map(a=>`<div class="box"><h4>${esc(a.name)}</h4><p style="margin:0 0 6px">${esc(a.text)}</p>${srcChips(a.sources)}<div style="margin-top:6px">${a.entities.map(e=>`<span class="badge">${esc((ENT[e]||{short:e}).short)}</span>`).join(" ")}</div></div>`).join("")}</div>
   <h3>Revenue and operating profit by entity (EUR m, 2025) ${srcChip({doc:"DOC-11",page:1})}</h3>
   <div class="bars">${B.entityFigures.map(x=>`<div class="b"><span class="nm">${esc(ENT[x.id].short)}</span><i style="width:${Math.max(0.6,x.revenue/max*55).toFixed(1)}%"></i><span>${x.revenue} · op. profit ${x.op} · ${x.fte} FTE</span></div>`).join("")}</div>
   <p class="muted">Check by code: entity revenues ${r2(sum)} − intragroup ${r2(ig)} = ${r2(sum-ig)} against ${cons} consolidated ${gap===0?`<span class="badge ok">reconciled</span>`:`<span class="badge warn">gap ${gap}</span>`}. 2024: EUR ${G.consolidatedRevenue["2024"]} million ${srcChip({doc:"DOC-11",page:2})}.</p></div>`;
}
function govHTML(){
  const V = D.governance;
  const pts = (D.dempe&&D.dempe.findings||[]).filter(f=>(f.evidence||[]).some(e=>e.doc==="DOC-10"));
  return `<div class="card"><div class="grid2"><div class="box"><h4>${esc(V.board.name)} ${srcChip(V.board.source)}</h4>Members: ${esc(V.board.members)}<br>Meets: ${esc(V.board.meets)}<br>Decides: ${esc(V.board.decides)}</div>
   ${V.committees.map(c=>`<div class="box"><h4>${esc(c.name)} ${srcChip(c.source)}</h4>Members: ${esc(c.members)}<br>Decides: ${esc(c.decides)}</div>`).join("")}</div>
   <h3>Local boards and reporting lines</h3><div class="tw"><table><tr><th>Entity</th><th>Governance</th><th>Source</th></tr>${V.localBoards.map(b=>`<tr><td>${esc(ENT[b.entity].name)}</td><td>${esc(b.text)}</td><td>${srcChip(b.source)}</td></tr>`).join("")}</table></div>
   ${pts.length?`<h3>Review points from the model run that rely on this section</h3>${pts.map(p=>`<div class="al warn" style="border:1px solid var(--line2);border-left:5px solid var(--amber);padding:8px 12px;margin-bottom:6px"><b>${esc(p.title)}</b><div>${esc(p.why_it_matters)}</div></div>`).join("")}`:""}</div>`;
}
function matrixHTML(){
  const M = D.dempe && D.dempe.matrix; if(!M) return `<div class="notice">The DEMPE output is not present in this copy.</div>`;
  const cols = ["D","E","M","P","Ex"], names = {D:"Development",E:"Enhancement",M:"Maintenance",P:"Protection",Ex:"Exploitation"};
  return `<div class="tw"><table class="matrix"><tr><th>Entity</th>${cols.map(c=>`<th>${names[c]}</th>`).join("")}</tr>${M.map(row=>`<tr><td>${esc((ENT[row.entity_id]||{short:row.entity_id}).short)}</td>${cols.map(c=>{const v=row[c]||{}; return `<td><span class="lvl ${esc(v.level||"none")}" title="${esc(v.evidence||"")}">${esc(v.level||"n/a")}</span><div>${srcChips(v.sources)}</div></td>`;}).join("")}</tr>`).join("")}</table></div><p class="muted">Levels proposed by the model run, with the evidence in the tooltip. Levels are a reading aid for a reviewer, not a conclusion.</p>`;
}
function intangHTML(){
  const cca = RES_BY_ID.F7;
  return `<div class="card"><h3 style="margin-top:0">DEMPE matrix, Atlas platform <span class="badge sim">model run</span></h3>${matrixHTML()}
   <div class="row"><button class="btn ghost" data-go2="dempe">Open the DEMPE review findings</button></div></div>
   <div class="card"><h3 style="margin-top:0">Cost contribution arrangement Atlas-2 <span class="badge real">computed</span></h3>${srcChip({doc:"DOC-03",page:3})}<div class="tw"><table><tr><th>Participant</th><th class="n">Contribution (USD m)</th><th class="n">Actual</th><th class="n">Expected</th><th class="n">Deviation</th><th class="n">Balancing (USD m)</th></tr>${cca.shares.rows.map(x=>`<tr><td>${esc(ENT[x.id].short)}</td><td class="n">${x.actual}</td><td class="n">${x.share}%</td><td class="n">${x.expShare}%</td><td class="n">${x.dev>0?"+":""}${x.dev}</td><td class="n">${r2(x.balancing)}</td></tr>`).join("")}</table></div>
   <h3>Buy-in: USD ${cca.flow.buyin} million for Atlas-1 ${srcChip({doc:"DOC-03",page:6})}</h3><p>Valued by discounted cash flow on the projections of ${srcChip({doc:"DOC-03",page:7})}, with no price adjustment clause. Outcomes to date:</p>${htviTable(cca.htvi)}</div>${sensitivityHTML(cca.flow)}`;
}
function filesHTML(){
  const rows = Object.keys(D.docs).map(k=>({id:k, title:D.docs[k].title.replace(/^DOC-\d+\s*·\s*/,"")}));
  const planned = [
    ["Annual accounts 2025","ERP · financial statements","available","DOC-11 (extract)"],
    ["Annual accounts 2024","ERP · financial statements","missing","not loaded in the file"],
    ["Intercompany invoices 2026","ERP · accounts receivable","available","see each flow"],
    ["Benchmark studies","document store","available","see each flow"],
    ["Local files 2025","document store","outdated","Singapore file does not reflect the improvements clause"]
  ];
  return `<div class="card"><h3 style="margin-top:0">Documents in the file</h3><div class="tw"><table><tr><th>ID</th><th>Title</th><th></th></tr>${rows.map(r=>`<tr><td class="mono">${r.id}</td><td>${esc(r.title)}</td><td><button class="btn ghost small srcchip" data-doc="${r.id}" data-page="">View</button></td></tr>`).join("")}</table></div>
   <h3>Other items expected from the ERP and the document store</h3><div class="tw"><table><tr><th>Item</th><th>Source</th><th>Status</th><th>Note</th></tr>${planned.map(p=>`<tr><td>${p[0]}</td><td>${p[1]}</td><td><span class="badge ${p[2]==="available"?"ok":p[2]==="outdated"?"warn":"bad"}">${p[2]}</span></td><td>${p[3]}</td></tr>`).join("")}</table></div></div>`;
}
document.addEventListener("click",e=>{ const g=e.target.closest("[data-go2]"); if(g) showView(g.dataset.go2); });

/* ============================================================
   DEMPE REVIEW TOOL
   ============================================================ */
const DV = {ver:"A", shown:"A", ran:{A:true,B:false}};
function dempeFor(v){ return v==="B" ? (D.dempeB||{}) : (D.dempe||{}); }
function qf(doc, quote, ver){
  if(ver==="B" && D.variantB && D.variantB.docs && D.variantB.docs[doc]){
    const t = D.variantB.docs[doc]; return norm(typeof t==="string"?t:t.text).includes(norm(quote));
  }
  return quoteFound(doc, quote);
}
function interviewLines(ver){
  const src = ver==="B" && D.variantB && D.variantB.docs && D.variantB.docs["DOC-07"] ? D.variantB.docs["DOC-07"] : (D.docs["DOC-07"]||{}).text;
  const t = typeof src==="string" ? src : (src||{}).text || "";
  return t.split("\n").filter(l=>/decid|approv|told|CTO|architecture|roadmap/i.test(l)).slice(0,3).map(l=>l.replace(/^\[p\.\d+\]\s*/,""));
}
function counts(d){ const F=d.findings||[]; return {high:F.filter(f=>f.severity==="high").length, medium:F.filter(f=>f.severity==="medium").length, low:F.filter(f=>f.severity==="low").length, ok:(d.checked_and_consistent||[]).length}; }
function teamMatrixHTML(d){
  const T = d.team_matrix||[]; if(!T.length) return `<div class="notice">No team matrix in this run.</div>`;
  const cols = ["D","E","M","P","Ex"];
  return `<div class="tw"><table class="matrix"><tr><th>Team</th><th>Entities</th><th title="Development">D</th><th title="Enhancement">E</th><th title="Maintenance">M</th><th title="Protection">P</th><th title="Exploitation">Ex</th><th>Risk control</th></tr>${T.map(t=>`<tr title="${esc(t.evidence||"")}"><td><b>${esc(t.team)}</b></td><td>${(t.entities||[]).map(e=>esc((ENT[e]||{short:e}).short.replace("Tramontane ",""))).join(", ")}</td>${cols.map(c=>`<td><span class="lvl ${esc(t[c]||"none")}">${esc(t[c]||"none")}</span></td>`).join("")}<td>${esc((ENT[t.risk_control]||{short:t.risk_control||"n/a"}).short.replace("Tramontane ",""))}</td></tr>`).join("")}</table></div>
  <p class="muted" style="font-size:13px">D development, E enhancement, M maintenance, P protection, Ex exploitation. Hover a row for the evidence. Levels are proposed by the model run, as a reading aid for a reviewer.</p>`;
}
function findingHTML(f, ver){
  const ev = (f.evidence||[]).map(e=>{ const ok = qf(e.doc,e.quote,ver); return `<div style="margin:4px 0"><i>"${esc(e.quote)}"</i> ${srcChip(e)} <span class="badge ${ok?"ok":"bad"}">${ok?"quote verified":"quote not found"}</span></div>`; }).join("");
  return `<details class="box" style="margin-bottom:8px"><summary style="cursor:pointer"><span class="badge ${f.severity==="high"?"bad":f.severity==="medium"?"warn":""}">${esc(f.severity)}</span> <b>${esc(f.title)}</b> <span class="muted" style="font-size:12.5px">${(f.entities||[]).slice(0,2).map(e=>esc((ENT[e]||{short:e}).short.replace("Tramontane ",""))).join(" · ")}</span></summary>${ev}<p style="margin:6px 0"><b>Why it matters.</b> ${esc(f.why_it_matters)}</p><p style="margin:0"><b>To check.</b> ${esc(f.suggested_check)}</p></details>`;
}
function dempeResultHTML(ver){
  const d = dempeFor(ver), F = (d.findings||[]).slice().sort((a,b)=>({high:0,medium:1,low:2}[a.severity]??3)-({high:0,medium:1,low:2}[b.severity]??3));
  const c = counts(d), top = F.slice(0,4), rest = F.slice(4);
  let h = `<div class="card"><div class="sec-title"><h3 style="margin:0">Result, version ${ver} <span class="badge sim">model run${D.runinfo&&D.runinfo.date?" · "+esc(D.runinfo.date):""}</span></h3></div>
   <div class="kpis"><div class="kpi bad"><b>${c.high}</b><span>high</span></div><div class="kpi warn"><b>${c.medium}</b><span>medium</span></div><div class="kpi"><b>${c.low}</b><span>low</span></div><div class="kpi ok"><b>${c.ok}</b><span>checks consistent</span></div></div>
   <h4>1. Who does what: teams against DEMPE</h4>${teamMatrixHTML(d)}
   <h4>2. Review points</h4>${top.map(f=>findingHTML(f,ver)).join("")||`<div class="notice">No model output in this copy.</div>`}
   ${rest.length?`<details style="margin-top:6px"><summary style="cursor:pointer"><b>${rest.length} more review points</b></summary>${rest.map(f=>findingHTML(f,ver)).join("")}</details>`:""}</div>`;
  if(DV.ran.A && DV.ran.B){
    const a = counts(dempeFor("A")), b = counts(dempeFor("B"));
    const res = v=>{ const x=(dempeFor(v).findings||[]).find(f=>(f.entities||[]).includes("RES")); return x?`${x.severity}: ${x.title}`:"none"; };
    h += `<div class="card"><h3 style="margin-top:0">Version A against version B</h3><div class="tw"><table><tr><th></th><th>A: Munich decides</th><th>B: Paris CTO decides</th></tr><tr><td>High / medium / low</td><td class="n">${a.high} / ${a.medium} / ${a.low}</td><td class="n">${b.high} / ${b.medium} / ${b.low}</td></tr><tr><td>Finding on the Research hub</td><td>${esc(res("A"))}</td><td>${esc(res("B"))}</td></tr></table></div><p class="muted" style="margin-bottom:0">Same documents, one changed interview, two independent runs. The review follows the facts it is given; a person decides what they mean.</p></div>`;
  }
  h += `<details class="card flat"><summary style="cursor:pointer"><b>Entity matrix (${ver})</b></summary>${entityMatrixHTML(d)}</details>`;
  if((d.checked_and_consistent||[]).length) h += `<details class="card flat"><summary style="cursor:pointer"><b>Checked and consistent (${d.checked_and_consistent.length})</b></summary><ul>${d.checked_and_consistent.map(o=>`<li>${esc(o.title)} ${srcChips(o.sources)}</li>`).join("")}</ul></details>`;
  return h;
}
function entityMatrixHTML(d){
  const M = d.matrix||[]; if(!M.length) return "";
  const cols = ["D","E","M","P","Ex"];
  return `<div class="tw"><table class="matrix"><tr><th>Entity</th>${cols.map(c=>`<th>${c}</th>`).join("")}</tr>${M.map(row=>`<tr><td>${esc((ENT[row.entity_id]||{short:row.entity_id}).short)}</td>${cols.map(c=>{const v=row[c]||{}; return `<td><span class="lvl ${esc(v.level||"none")}" title="${esc(v.evidence||"")}">${esc(v.level||"n/a")}</span></td>`;}).join("")}</tr>`).join("")}</table></div>`;
}
function renderDempe(){
  const root = $("#v-dempe");
  const lines = v=>interviewLines(v).map(l=>`<blockquote>${esc(l)}</blockquote>`).join("");
  root.innerHTML = `
  <h2>DEMPE review tool</h2>
  <details class="card flat"><summary style="cursor:pointer"><b>What the tool does</b></summary>
   <p>Reads the contracts and the functional analysis of an intangible-related transaction and lists the points a person should check. It never concludes on arm's length.</p>
   <div class="grid2"><div class="box"><h4>It looks for</h4><ul><li>a "routine" entity that seems to enhance the asset or take decisions</li><li>a rights owner without control of functions or risks</li><li>funding or cost sharing without capability to control risk</li><li>outcomes far from the projections behind a valuation</li><li>contracts that differ from what interviews describe</li></ul></div>
   <div class="box"><h4>How a result is built</h4><ol><li>A model reads the documents (fixed prompt and schema).</li><li>Each finding has an exact quote and page.</li><li>Code checks each quote in the source.</li><li>A person accepts or rejects each point.</li></ol></div></div></details>
  <div class="card"><h3 style="margin-top:0">Try it: change the facts, run the review</h3>
   <p class="muted">The interview with the Head of Research in Munich is the input that matters most. Pick a version, then run the review.</p>
   <div class="cmp"><label class="vcard${DV.ver==="A"?" sel":""}"><input type="radio" name="ver" value="A" ${DV.ver==="A"?"checked":""}><b>Version A: Munich decides</b>${lines("A")}</label>
   <label class="vcard${DV.ver==="B"?" sel":""}"><input type="radio" name="ver" value="B" ${DV.ver==="B"?"checked":""}><b>Version B: Paris CTO decides</b>${lines("B")}</label></div>
   <div class="row" style="margin-top:12px"><button class="btn primary big" id="m2run">Run the review</button><span class="muted" id="m2st">Showing the sample run, version ${DV.shown}.</span></div>
   <div class="runlog" id="m2log" style="margin-top:10px"></div></div>
  <div id="dres">${dempeResultHTML(DV.shown)}</div>`;
  $$("input[name=ver]", root).forEach(i=>i.addEventListener("change",()=>{ DV.ver = i.value; $$(".vcard",root).forEach(v=>v.classList.toggle("sel", v.querySelector("input").value===DV.ver)); }));
  $("#m2run").addEventListener("click", runDempe);
}
async function runDempe(){
  const btn = $("#m2run"), log = $("#m2log"); btn.disabled = true;
  const v = DV.ver;
  for(const s of ["read: functional analysis and interview, version "+v+" (model run, replayed)","check (code): each quote exists in its source","build: team matrix and review points"]){ log.textContent = "▸ "+s; await sleep(560); }
  log.textContent = "";
  DV.shown = v; DV.ran[v] = true;
  $("#dres").innerHTML = dempeResultHTML(v);
  $("#m2st").textContent = "Showing the result of version "+v+".";
  $$("#dres [data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
  btn.disabled = false;
  if(v==="B" && !MISSIONS.m2.done) missionDone("m2");
}
/* ============================================================
   ASSISTANT
   ============================================================ */
function renderChat(){
  const root = $("#chatBody");
  const live = !!CFG.RELAY_URL;
  root.innerHTML = `
  <div class="notice" style="font-size:12.5px;padding:8px 10px;margin-bottom:8px"><b>Replay of pre-run answers.</b> Pick a question: the answer replays with the steps taken and its sources. Points marked <span class="badge real">computed</span> are rebuilt by code from this page's figures.${live?" The box below calls a live relay.":" The free-text box is off in this copy."}</div>
  <div class="chatlog" id="clog" aria-live="polite"></div>
  <div class="sugg" id="sugg">${D.chat.suggestions.map(s=>`<button data-q="${s.id}">${esc(s.text)}</button>`).join("")}</div>
  <div class="chatin"><button class="btn ghost" id="showSugg" title="Suggested questions">?</button><input id="cin" type="text" maxlength="400" placeholder="${live?"Ask a transfer pricing question (live)":"Free text off (live mode not enabled)"}" ${live?"":"disabled"}><button class="btn" id="csend" ${live?"":"disabled"}>Send</button></div>
  <p class="muted" style="font-size:12px;margin:6px 0 0">${live?"Live answers come from a model through a relay that holds the key and receives no personal data from this page. Check legal points against sources.":"To turn the live box on, set RELAY_URL in js/config.js (see worker/README.md)."}</p>`;
  $$("#sugg button").forEach(b=>b.addEventListener("click",()=>askReplay(b.dataset.q)));
  $("#csend").addEventListener("click", askLive);
  $("#cin").addEventListener("keydown",e=>{ if(e.key==="Enter") askLive(); });
  $("#showSugg").addEventListener("click",()=>$("#sugg").classList.toggle("hidden"));
}
function toggleChat(open){
  const p = $("#chatPanel");
  const show = open===undefined ? p.classList.contains("hidden") : open;
  p.classList.toggle("hidden", !show);
}
$("#fab").addEventListener("click", ()=>toggleChat());
$("#chatClose").addEventListener("click", ()=>toggleChat(false));
function bubble(cls, html){
  const log = $("#clog"); const d = document.createElement("div"); d.className = "bubble "+cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
}
let busy = false;
async function askReplay(id){
  if(busy) return; busy = true;
  $("#sugg").classList.add("hidden"); const nt = $("#chatBody .notice"); if(nt) nt.classList.add("hidden");
  const s = D.chat.suggestions.find(x=>x.id===id);
  bubble("user", esc(s.text));
  const ai = bubble("ai", `<div class="steps" id="stp"></div><div id="ans"></div>`);
  const stp = $("#stp", ai), ans = $("#ans", ai);
  const built = buildAnswer(id);
  for(const st of built.steps){ stp.innerHTML += `▸ ${esc(st)}<br>`; $("#clog").scrollTop = 1e6; await sleep(650); }
  const parts = built.html;
  ans.innerHTML = "";
  for(const p of parts){ const el = document.createElement("div"); el.innerHTML = p; ans.appendChild(el); $("#clog").scrollTop = 1e6; await sleep(420); }
  busy = false;
}
function sources(list){ return `<p class="muted" style="font-size:12.5px"><b>Sources:</b> ${list.map(x=>`<a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a>`).join(" · ")}</p>`; }
function buildAnswer(id){
  const C = D.chat;
  if(id==="q1"){
    const c25 = G.consolidatedRevenue["2025"], c24 = G.consolidatedRevenue["2024"];
    return {steps:C.q1.steps, html:[
      `<p><span class="badge sim">pre-run answer</span> <b>Where the group operates:</b> France and Germany (EU), the United Kingdom, Singapore and the United States.</p>`,
      `<p><b>EU (France, Germany).</b> Directive (EU) 2021/2101: groups with revenue of at least EUR 750 million in each of the last two years publish a country-by-country report, for years starting on or after 22 June 2024, within 12 months of the balance sheet date (stricter locally possible). National laws differ.</p>`,
      `<p><b>The group</b> <span class="badge real">computed</span>: EUR ${fmt(c24)} million (2024) and EUR ${fmt(c25)} million (2025) ${srcChip({doc:"DOC-11",page:2})}. ${(c24>=750&&c25>=750)?"Both years are above the EUR 750 million threshold, so the group is within the scope of the test and should expect to publish a report within 12 months of year-end. Which year is the first one in scope depends on how each country applied the two-year test.":"At least one year is below the threshold, so the group is not yet in scope."}</p>`,
      `<p><b>Elsewhere.</b> Australia has its own regime from 1 July 2024, wider than the EU one (no entity there, shown as an example).</p>`,
      `<p class="muted"><b>Other countries.</b> United Kingdom: no public regime in the sources I read (one article suggests the UK dropped its commitment). Singapore and the United States: none found in the sources. National details for France and Germany are in the local laws.</p>`,
      sources(C.q1.sources)]};
  }
  if(id==="q2"){
    const rows = RESULTS.filter(r=>r.status==="bad"||r.status==="noagr");
    const w = RESULTS.filter(r=>r.status==="warn");
    return {steps:["run_controls(): evaluate "+G.flows.length+" flows against agreements and ranges (code)","list: flows with status bad or no agreement","list: flows to review"], html:[
      `<p><span class="badge real">computed</span> <b>${rows.length} flows have an alert:</b></p>`,
      `<ul>${rows.map(r=>{ const f=r.flow; let t;
        if(f.method==="share") t = `${f.id} ${esc(f.name)}: contribution shares out of tolerance and outcomes beyond the 20% indicator`;
        else if(!f.agreement) t = `${f.id} ${esc(f.name)}: no agreement`;
        else { const b = r.invoiceResults.filter(x=>x.status==="bad"); t = `${f.id} ${esc(f.name)}: ${b.map(x=>`${x.inv.no} implied ${x.implied} against range ${f.range[0]} to ${f.range[1]}`).join("; ")}`; }
        return `<li>${t}</li>`; }).join("")}</ul>`,
      `<p><b>To review (not outside the range):</b> ${w.map(r=>`${r.flow.id} ${esc(r.flow.name)}`).join("; ")||"none"}.</p>`,
      `<p class="muted">Click a flow on the map for the figures and the draft message.</p>`]};
  }
  if(id==="q3"){
    const f7 = RES_BY_ID.F7, h = f7.htvi;
    const rev = h.rows.filter(x=>x.metric==="revenue"), pr = h.rows.filter(x=>x.metric==="profit");
    return {steps:["search_web: OECD hard-to-value intangibles para. 6.193 exemptions 20% threshold","read: DOC-03 p.6 to p.8 (buy-in, projections, outcomes)","compare (code): outcomes against projections"], html:[
      `<p><span class="badge sim">pre-run answer</span> <b>What the buy-in rests on.</b> Tramontane US and Singapore pay USD ${f7.flow.buyin} million for the Atlas-1 contributions, valued by discounted cash flow on projections, with no price adjustment clause ${srcChip({doc:"DOC-03",page:6})}${srcChip({doc:"DOC-03",page:7})}.</p>`,
      `<p><b>What the outcomes show</b> <span class="badge real">computed</span>: revenue is ${rev.map(x=>`${x.actual} against ${x.projection} (${x.dev>0?"+":""}${x.dev}%)`).join(" and ")} (years 1 and 2, USD million). Operating profit is ${pr.map(x=>`${x.actual} against ${x.projection} (${x.dev>0?"+":""}${x.dev}%)`).join(" and ")}. Every deviation is far above 20%.</p>`,
      `<p><b>Why it matters.</b> Under the OECD approach for hard-to-value intangibles, a tax administration may use outcomes as presumptive evidence on the reliability of the projections used at pricing. The approach does not apply if the taxpayer shows that an exemption is met, among others: a difference between projections and outcomes that does not change the compensation by more than 20% of the amount set at the time, or, after a five-year commercialisation period, a gap not above 20% of the projections. With deviations of this size the 20% exemptions look hard to meet. A taxpayer can also answer by supporting the reliability of the projections made at the time.</p>`,
      `<p><b>What I would check.</b> How the projections were built and documented at signing; whether the intangible falls in the hard-to-value definition (HMRC's manual lists intangibles developed under a cost contribution arrangement among the cases in scope); whether a contingent payment mechanism is worth adding now.</p>`,
      `<p class="muted"><b>Note.</b> How each tax administration involved (France, United States, Singapore) applies the approach in practice may differ. The 20% test is on the effect on compensation, so the percentages above are an indicator, not the legal test.</p>`,
      sources([{t:"OECD TPG Chapter VI para. 6.193 (tpcases)",u:"https://tpcases.com/chapter-vi-paragraph-6-193/"},{t:"HMRC International Manual INTM440176",u:"https://gov.uk/hmrc-internal-manuals/international-manual/intm440176"},{t:"Deloitte tax alert on the OECD HTVI guidance",u:"https://www.deloitte.com/content/dam/assets-shared/docs/services/tax/2024/dttl-tax-alert-oecd-26-may-2017.pdf"}])]};
  }
  if(id==="q4"){
    const F = (D.dempe&&D.dempe.findings)||[];
    const o = {high:0,medium:1,low:2};
    const s = F.slice().sort((a,b)=>(o[a.severity]??3)-(o[b.severity]??3));
    return {steps:["read: data/outputs/dempe_review.json (model run on DOC-01 to DOC-14)","verify (code): each quote exists in its source document","sort by severity"], html:[
      `<p><span class="badge sim">model run</span> <b>${F.length} review points,</b> ${F.filter(f=>f.severity==="high").length} high, ${F.filter(f=>f.severity==="medium").length} medium, ${F.filter(f=>f.severity==="low").length} low. Quotes verified in the source: ${F.reduce((a,f)=>a+(f.evidence||[]).filter(e=>quoteFound(e.doc,e.quote)).length,0)} of ${F.reduce((a,f)=>a+(f.evidence||[]).length,0)} <span class="badge real">computed</span>.</p>`,
      `<ol>${s.slice(0,6).map(f=>`<li><b>${esc(f.title)}</b> (${esc(f.severity)}, confidence ${esc(f.confidence||"n/a")}). ${esc(f.why_it_matters)}</li>`).join("")}</ol>`,
      `<p class="muted">Full list with quotes in the DEMPE review tool. These are points to review, not conclusions.</p>`]};
  }
  return {steps:C.q5.steps, html:[
    `<p><span class="badge sim">pre-run answer</span> <span class="muted">Based on the documents only. No external source retrieved for this one: the concepts are general transfer pricing points to be confirmed against the OECD guidelines.</span></p>`,
    `<p><b>1. Characterisation.</b> Is the arrangement a service or does it contain a lease of an identified asset? The customer reserves 12 MW with a minimum use of 85% and bears under-use above it ${srcChip({doc:"DOC-04",page:5})}, which points to a customer with a firm commitment on specific capacity. The answer drives the pricing method and the local tax treatment.</p>`,
    `<p><b>2. Pricing basis.</b> The price is EUR 118 per kW per month, set against a colocation benchmark ${srcChip({doc:"DOC-04",page:3})}. Questions: are the benchmark's comparables similar in scale, tier and contract length (five years), and does a market price reflect the take-or-pay commitment? For an asset-heavy provider, the return on assets is the check on a market price.</p>`,
    `<p><b>3. Use against the commitment.</b> The contract sets a minimum use of 85% ${srcChip({doc:"DOC-04",page:5})}, while the finance lead reports about 65% for the group's own training and inference ${srcChip({doc:"DOC-09",page:1})}. Who bears the gap, and is it invoiced as the contract says?</p>`,
    `<p><b>4. Assets and risk.</b> The provider owns the GPU clusters and the building, financed by equity from Tramontane Compute ${srcChip({doc:"DOC-04",page:2})}. Does the pricing reward the asset and obsolescence risk, and does the provider have the capacity and control to bear it?</p>`,
    `<p><b>5. Electricity.</b> Re-invoiced at cost with no mark-up ${srcChip({doc:"DOC-04",page:4})}. Is a pass-through without margin consistent with the risks the provider carries?</p>`,
    `<p><b>6. Mixed use.</b> About 35% of the capacity is rented to external customers through Tramontane Compute ${srcChip({doc:"DOC-09",page:1})}. The contract forbids resale by the customer ${srcChip({doc:"DOC-04",page:6})} and refers to third-party customers ${srcChip({doc:"DOC-04",page:7})}; how revenue and costs are shared is not documented. Who is entitled to the third-party margin, and on what allocation key?</p>`,
    `<p><b>7. Services and financing around the site.</b> Compute invoices the French site without a written agreement ${srcChip({doc:"DOC-09",page:2})}; the loan to Compute is priced below the group range ${srcChip({doc:"DOC-06",page:2})}. See flows F4, F5 and F6 on the map.</p>`]};
}
async function askLive(){
  if(!CFG.RELAY_URL || busy) return;
  const inp = $("#cin"); const q = inp.value.trim(); if(!q) return;
  inp.value = ""; busy = true;
  bubble("user", esc(q));
  const ai = bubble("ai", `<span class="badge real">live</span> <span class="muted">waiting for the relay…</span>`);
  try{
    const resp = await fetch(CFG.RELAY_URL, {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({question:q})});
    const data = await resp.json();
    if(!resp.ok) throw new Error(data.error||("HTTP "+resp.status));
    ai.innerHTML = `<span class="badge real">live</span><div>${esc(data.answer).replace(/\n/g,"<br>")}</div><p class="muted" style="font-size:12.5px">Live answer. Not reviewed. Check legal points against primary sources.</p>`;
  }catch(err){
    ai.innerHTML = `<span class="badge bad">error</span> ${esc(err.message)}`;
  }
  busy = false;
}

/* ============================================================
   ABOUT
   ============================================================ */
function renderAbout(){
  const E = D.eval, RI = D.runinfo;
  const root = $("#v-about");
  root.innerHTML = `<h2>About this demo</h2>
  <div class="card"><h3 style="margin-top:0">What is real and what is simulated</h3><div class="grid2">
   <div class="box"><h4><span class="badge real">real</span> Done by code in your browser</h4><ul><li>Implied rates, tolerances, ranges, exposure amounts</li><li>Contribution shares and balancing payments</li><li>Deviation of outcomes against projections</li><li>Checks that every quote exists in its source and every cost centre exists in the ERP extract</li><li>Contract checks (royalty range, clause patterns), written by the author</li><li>Status colours, alerts, group indicators</li></ul></div>
   <div class="box"><h4><span class="badge sim">model run</span> Done once by a language model, saved in the repository</h4><ul><li>Functional analysis and ERP links proposed from the documents</li><li>DEMPE matrix and review points, for two versions of one interview</li><li>The library of contract clauses</li><li>Chat answers marked "pre-run" (sources retrieved on 10 and 11 December 2026)</li></ul><p class="muted" style="margin:6px 0 0">${RI?esc(RI.note||""):""}</p></div></div>
   <p><b>Not real:</b> the group, the documents, the invoices, the people, the ERP extract. The tool is not connected to any ERP and no confidential data is processed. Documents and Word files are assembled in your browser; nothing is sent anywhere.</p></div>
  ${E?evalHTML(E):""}
  <div class="card"><h3 style="margin-top:0">Files in the repository</h3><ul>
   <li><code>corpus/</code> the fourteen fictional documents the model read, and <code>corpus_variant_B/</code> the changed interview</li><li><code>pipeline/prompts.md</code> and <code>pipeline/schemas.md</code> the prompts and output schemas, published as run</li>
   <li><code>data/outputs/</code> the raw model outputs${E?" and the evaluation":""}</li><li><code>pipeline/build_bundle.py</code> packs the data for the page</li><li><code>worker/</code> an optional relay for a live assistant, which keeps the key out of the page (off in this copy)</li></ul>
   <div class="row"><button class="btn ghost" id="replayTour">Replay the tour</button></div></div>
  <div class="card flat"><h3 style="margin-top:0">Limits</h3><ul><li>A model can miss a point or raise one that is not there. That is why every point carries a quote, code checks the quote, and a person decides.</li><li>The model never calculates and never concludes that a price is at arm's length.</li><li>Regulatory reminders summarise third-party sources named next to them and are not legal advice.</li><li>This is a concept prototype by Victor Grandjean. It is not affiliated with or endorsed by any company.</li></ul></div>`;
  $("#replayTour").addEventListener("click", ()=>{ startTour(); });
}
function evalHTML(E){
  return `<div class="card"><h3 style="margin-top:0">Evaluation on seeded issues <span class="badge real">measured</span></h3>
  <p>${esc(E.method)}</p>
  <div class="kpis"><div class="kpi ok"><b>${E.detected} / ${E.seeded}</b><span>seeded issues found</span></div><div class="kpi ${E.false_alarms?"warn":"ok"}"><b>${E.false_alarms}</b><span>flags on items that were fine</span></div><div class="kpi"><b>${E.quotes_verified}</b><span>quotes verified in source</span></div></div>
  <div class="tw"><table><tr><th>Seeded issue</th><th>Found by the model run</th><th>Matching finding</th></tr>${E.rows.map(r=>`<tr><td>${esc(r.title)}</td><td><span class="badge ${r.found?"ok":"bad"}">${r.found?"found":"missed"}</span></td><td>${esc(r.matched||"")}</td></tr>`).join("")}</table></div>
  ${E.notes?`<p class="muted">${esc(E.notes)}</p>`:""}</div>`;
}

/* ============================================================
   MISSIONS, WORKBENCH, TOUR
   ============================================================ */
const MISSIONS = {m1:{done:false,title:"Prepare a licence contract"},m2:{done:false,title:"Review DEMPE risks on a functional analysis"},m3:{done:false,title:"Generate the documentation of a flow"}};
const bus = {};
function on(ev,fn,once){ (bus[ev]=bus[ev]||[]).push({fn,once}); }
function emit(ev){ const l = bus[ev]||[]; bus[ev] = l.filter(x=>!x.once); l.forEach(x=>x.fn()); }
function updateMissionBtn(){ const n=Object.values(MISSIONS).filter(m=>m.done).length; const b=$("#missionBtn"); if(b) b.innerHTML=`Missions <b>${n}/3</b>`; }
function missionDone(id){ MISSIONS[id].done = true; updateMissionBtn(); emit("mission:"+id); }
function openWB(html){ const c=$("#coach"); if(c) c.classList.add("hidden"); $("#modalIn").innerHTML = html; $("#modal").classList.remove("hidden"); const x=$("#wbClose"); if(x) x.onclick=closeModal; }
function downloadDoc(name, bodyHtml, title){
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${bodyHtml}</body></html>`;
  const blob = new Blob(["﻿",html],{type:"application/msword"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function copyText(text, btn){
  const done=()=>{ if(!btn) return; const o=btn.textContent; btn.textContent="Copied"; setTimeout(()=>btn.textContent=o,1300); };
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done,()=>{});
  else { const ta=document.createElement("textarea"); ta.value=text; document.body.appendChild(ta); ta.select(); try{document.execCommand("copy");done();}catch(e){} ta.remove(); }
}

/* ---------- Mission 1: prepare a licence contract ---------- */
const F1 = G.flows.find(f=>f.id==="F1");
const M1 = {step:0, rate:5.0, royalty:"royalty_pct_net_revenue", improvements:"impr_licensee_owns", control:"control_licensor_committee", adjustment:"adj_none"};
function lib(){ return D.contract || {fixed:[],choices:[]}; }
function choice(id){ return lib().choices.find(c=>c.id===id); }
function opt(cid, oid){ const c = choice(cid); return c && c.options.find(o=>o.id===oid); }
function fillClause(t){
  return String(t||"").replace(/\{licensor\}/g,ENT.LABS.name).replace(/\{licensee\}/g,ENT.UKS.name).replace(/\{territory\}/g,"the United Kingdom and Ireland")
    .replace(/\{rate\}/g,M1.rate.toFixed(1)).replace(/\{range_low\}/g,String(F1.range[0])).replace(/\{range_high\}/g,String(F1.range[1]));
}
function m1Contract(){
  const L = lib(); const fx = id => L.fixed.find(f=>f.id===id);
  const parts = [];
  ["parties","grant","support"].forEach(id=>{ const f=fx(id); if(f) parts.push([f.title, fillClause(f.text)]); });
  [["royalty","royalty"],["improvements","improvements"],["control","control"],["adjustment","adjustment"]].forEach(([c,k])=>{
    const ch = choice(c), o = opt(c, M1[k]); if(ch && o) parts.push([ch.title, fillClause(o.text)]);
  });
  const t = fx("term"); if(t) parts.push([t.title, fillClause(t.text)]);
  return "ATLAS IP LICENCE AGREEMENT (DRAFT)\n\n" + parts.map((p,i)=>`${i+1}. ${p[0]}. ${p[1]}`).join("\n\n");
}
function m1Checks(){
  const out = [], [lo,hi] = F1.range, r = M1.rate;
  if(r<lo || r>hi) out.push({sev:"bad", t:`Royalty ${r.toFixed(1)}% is outside the group policy range (${lo} to ${hi}%)`, d:"The rate needs a documented reason or a change before signature."});
  else out.push({sev:"ok", t:`Royalty ${r.toFixed(1)}% is inside the group policy range (${lo} to ${hi}%)`, d:"Range from the group policy (DOC-01 p.7)."});
  if(M1.improvements==="impr_licensee_owns") out.push({sev:"bad", t:"The licensee owns its improvements, with no licence-back", d:"Same pattern as the Singapore toolkit: the licensee funds and owns an asset the licensor may need. Check who develops, enhances and controls it.", src:[{doc:"DOC-01",page:9},{doc:"DOC-08",page:2}]});
  if(M1.improvements==="impr_licensee_owns_licence_back") out.push({sev:"warn", t:"Licence-back to the licensor", d:"Check that the terms of the licence-back reflect the value of the improvements."});
  if(M1.control==="control_licensee_local" && M1.improvements==="impr_licensor_owns_with_licence") out.push({sev:"warn", t:"The licensee funds features that the licensor owns", d:"The licensee should be remunerated for the development work, for example on a cost plus basis."});
  if(M1.control==="control_licensor_committee" && M1.improvements==="impr_licensee_owns") out.push({sev:"warn", t:"Ownership and control point to different entities", d:"The licensor decides the roadmap but the licensee owns what it builds. Check the contract against what the teams do in practice."});
  if(M1.adjustment==="adj_none") out.push({sev:"warn", t:"No price adjustment clause", d:"The Atlas-2 buy-in has none, and outcomes exceeded projections by more than 20% (see the hard-to-value indicator).", src:[{doc:"DOC-03",page:7},{doc:"DOC-03",page:8}]});
  return out;
}
function m1Html(){
  const steps = ["Terms","Royalty","Clauses","Draft"], [lo,hi] = F1.range;
  let h = `<div class="wbh"><div><div class="muted">Mission 1 of 3</div><h2 style="margin:0">Prepare a licence contract</h2></div><button class="btn ghost small" id="wbClose">Close</button></div>
   <div class="stepper">${steps.map((s,i)=>`<span class="st${i===M1.step?" on":i<M1.step?" done":""}">${i+1} · ${s}</span>`).join("")}</div>`;
  if(M1.step===0){
    h += `<p>The group wants to license the Atlas IP to its UK entity. The term sheet is fixed:</p>
    <div class="tw"><table><tr><th>Licensor</th><td>${esc(ENT.LABS.name)}</td></tr><tr><th>Licensee</th><td>${esc(ENT.UKS.name)}</td></tr><tr><th>Territory</th><td>United Kingdom and Ireland</td></tr><tr><th>Term</th><td>Three years, renewable. French law</td></tr><tr><th>Royalty</th><td>% of the licensee's net revenue, set by you</td></tr></table></div>
    <p class="muted">The clause texts were written by a language model in a prior run. You choose; code assembles the draft and runs the checks.</p>`;
  }
  if(M1.step===1){
    h += `<p>Choose the royalty rate. The group policy range for this type of licence is <b>${lo} to ${hi}%</b>.</p>
    <div class="big-num" id="rateOut">${M1.rate.toFixed(1)}%</div>
    <input class="slider" type="range" id="rate" min="3" max="7" step="0.1" value="${M1.rate}" aria-label="Royalty rate">
    <div id="rateSt" style="margin:8px 0 14px"></div>
    <h4>How is it set and reviewed?</h4>
    ${choice("royalty").options.map(o=>`<label class="opt${M1.royalty===o.id?" sel":""}"><input type="radio" name="royalty" value="${esc(o.id)}" ${M1.royalty===o.id?"checked":""}>${esc(o.label)}</label>`).join("")}`;
  }
  if(M1.step===2){
    h += ["improvements","control","adjustment"].map(k=>{
      const c = choice(k);
      return `<h4 style="margin-top:12px">${esc(c.question)}</h4>${c.options.map(o=>`<label class="opt${M1[k]===o.id?" sel":""}"><input type="radio" name="${k}" value="${esc(o.id)}" ${M1[k]===o.id?"checked":""}>${esc(o.label)}${M1[k]===o.id&&o.dempe_note?`<span class="note">${esc(o.dempe_note)} <span class="badge sim">model</span></span>`:""}</label>`).join("")}`;
    }).join("");
  }
  if(M1.step===3){
    const ck = m1Checks();
    h += `<div class="grid2"><div><h4>Draft contract <span class="badge sim">clauses by a model</span></h4><div class="contract" id="ctext"></div></div>
     <div><h4>Checks <span class="badge real">code</span></h4>${ck.map(a=>`<div class="al ${a.sev==="ok"?"info":a.sev}" style="display:block;border:1px solid var(--line2);border-left:5px solid ${a.sev==="ok"?"var(--ok)":a.sev==="bad"?"var(--red)":"var(--amber)"};padding:8px 12px;margin-bottom:8px;background:#fff"><b>${a.sev==="ok"?"✓":a.sev==="bad"?"✕":"!"} ${esc(a.t)}</b><div style="font-size:14px">${esc(a.d)}</div>${(a.src||[]).map(srcChip).join("")}</div>`).join("")}
     <p class="muted" style="font-size:13px">These rules were written by the author from the review points of this file. Go back and change a clause: the checks update.</p></div></div>`;
  }
  h += `<div class="wbfoot"><span>${M1.step>0?`<button class="btn ghost" id="m1back">◂ Back</button>`:""}</span><span class="row">${M1.step===3?`<button class="btn ghost" id="m1copy">Copy the text</button><button class="btn" id="m1dl">Download Word (.doc)</button><button class="btn primary" id="m1dempe">Open the DEMPE review ▸</button>`:`<button class="btn primary" id="m1next">Next ▸</button>`}</span></div>`;
  return h;
}
function m1Render(){
  openWB(m1Html());
  const nxt = $("#m1next"); if(nxt) nxt.onclick = ()=>{ M1.step++; m1Render(); };
  const bk = $("#m1back"); if(bk) bk.onclick = ()=>{ M1.step--; m1Render(); };
  const rate = $("#rate");
  if(rate){
    const upd = ()=>{ M1.rate = +rate.value; $("#rateOut").textContent = M1.rate.toFixed(1)+"%"; const [lo,hi]=F1.range; const ok = M1.rate>=lo && M1.rate<=hi;
      $("#rateSt").innerHTML = `<span class="badge ${ok?"ok":"bad"}">${ok?"inside the range":"outside the range"}</span> <span class="muted">implied royalty on 15 million of net revenue: USD ${fmt(15000000*M1.rate/100)} per quarter</span>`; };
    rate.addEventListener("input", upd); upd();
  }
  $$("#modalIn input[type=radio]").forEach(i=>i.addEventListener("change",()=>{ M1[i.name] = i.value; const st = M1.step; m1Render(); }));
  if(M1.step===3){
    const text = m1Contract(); $("#ctext").textContent = text;
    $("#m1copy").onclick = e=>copyText(text, e.target);
    $("#m1dl").onclick = ()=>downloadDoc("Atlas_IP_licence_draft.doc", `<h1>Atlas IP licence agreement (draft)</h1><p><i>Clauses drafted by a model; assembled by code; to be reviewed by a lawyer and a tax professional.</i></p>`+text.split("\n\n").slice(1).map(p=>`<p>${esc(p)}</p>`).join(""), "Atlas IP licence draft");
    $("#m1dempe").onclick = ()=>{ closeModal(); showView("dempe"); };
    if(!MISSIONS.m1.done) missionDone("m1");
  }
}
function openM1(){ M1.step = 0; m1Render(); }

/* ---------- Mission 3: generate the documentation of a flow ---------- */
function partiesOf(f){ return f.participants || [f.from, f.to]; }
function funcOf(id){ return D.functional && D.functional.entities && D.functional.entities.find(e=>e.entity_id===id); }
function docSection(fid){
  const r = RES_BY_ID[fid], f = r.flow, ps = partiesOf(f);
  const chipTxt = s => s ? `${s.doc} p.${s.page}` : "";
  let h = `<h4>1. Transaction</h4><p>${esc(f.name)} (${esc(f.type)}). ${ps.map(p=>esc(ENT[p].name)+" ("+ENT[p].country+")").join(", ")}. ${f.agreement?`Agreement: ${esc(f.agreement)} p.${f.page}.`:"No written agreement."} Currency: ${esc(f.currency)}.${f.note?" "+esc(f.note):""}</p>`;
  h += `<h4>2. Functional analysis</h4>` + ps.map(p=>{
    const e = funcOf(p); if(!e) return `<p><b>${esc(ENT[p].name)}</b>: not available.</p>`;
    return `<p><b>${esc(ENT[p].name)}</b>, ${esc(e.characterisation||"")}</p><ul>${(e.functions||[]).slice(0,3).map(fn=>`<li>${esc(fn.function)}: ${esc(fn.performed_by)} [${(fn.sources||[]).map(chipTxt).join(", ")}]</li>`).join("")}</ul>`;
  }).join("");
  h += `<h4>3. Pricing</h4>`;
  if(r.shares){
    h += `<table border="1" cellpadding="4" style="border-collapse:collapse"><tr><th>Participant</th><th>Contribution (USD m)</th><th>Actual share</th><th>Expected share</th><th>Deviation (points)</th></tr>${r.shares.rows.map(x=>`<tr><td>${esc(ENT[x.id].short)}</td><td>${x.actual}</td><td>${x.share}%</td><td>${x.expShare}%</td><td>${x.dev>0?"+":""}${x.dev}</td></tr>`).join("")}</table><p>Buy-in: USD ${f.buyin} million. Outcomes against projections: ${r.htvi.rows.map(x=>`${x.metric} year ${x.year} ${x.dev>0?"+":""}${x.dev}%`).join(", ")}.</p>`;
  } else if(r.invoiceResults.length && f.rate!=null){
    h += `<p>Contract: ${f.rate} (${esc(f.unitLabel)}). Range retained in the group policy: ${f.range[0]} to ${f.range[1]}.</p><table border="1" cellpadding="4" style="border-collapse:collapse"><tr><th>Invoice</th><th>Implied</th><th>Status</th></tr>${r.invoiceResults.map(x=>`<tr><td>${esc(x.inv.no)}</td><td>${x.implied}</td><td>${({ok:"within tolerance",warn:"to review",bad:"outside the range",noagr:"no agreement"})[x.status]}</td></tr>`).join("")}</table>`;
  } else h += `<p>No agreement and no price to test. Invoiced so far: ${r.invoiceResults.map(x=>fmt(x.inv.billed)+" "+f.currency).join(", ")||"nothing"}.</p>`;
  const cs = Array.from(new Set(ps.map(p=>ENT[p].country)));
  h += `<h4>4. Local rules to keep in mind</h4>` + cs.map(c=>{ const ct = D.rules.countries[c]; return ct?`<p><b>${esc(ct.name)}</b></p><ul>${ct.items.map(it=>`<li>${esc(it.text)} (${esc(it.src)})</li>`).join("")}</ul>`:""; }).join("");
  const al = dashAlerts(r);
  h += `<h4>5. Points to review</h4>` + (al.length?`<ul>${al.map(a=>`<li><b>${esc(a.t)}</b>. ${esc(a.d)}</li>`).join("")}</ul>`:`<p>None.</p>`);
  const docs = f.docs.map(d=>`${esc(d.label)} (${d.status})`).join("; ");
  h += `<h4>6. Documents</h4><p>${docs}</p>`;
  return h;
}
let m3Flow = "F1";
function openM3(){
  openWB(`<div class="wbh"><div><div class="muted">Mission 3 of 3</div><h2 style="margin:0">Generate the documentation of a flow</h2></div><button class="btn ghost small" id="wbClose">Close</button></div>
   <p>Pick a flow. The section is assembled from the functional analysis (model run), the computed prices, the local rules and the open points.</p>
   <div class="row"><label for="m3sel" class="muted">Flow</label><select id="m3sel" style="padding:9px 10px;border:1px solid var(--ink);font:inherit">${G.flows.map(f=>`<option value="${f.id}" ${f.id===m3Flow?"selected":""}>${f.id} · ${esc(f.name)}</option>`).join("")}</select><button class="btn primary" id="m3go">Generate ▸</button></div>
   <div class="runlog" id="m3log" style="margin-top:12px"></div><div id="m3out"></div>`);
  $("#m3go").onclick = async ()=>{
    m3Flow = $("#m3sel").value; const log=$("#m3log"), out=$("#m3out"); out.innerHTML=""; $("#m3go").disabled = true;
    for(const s of ["collect: functional analysis of the parties (model run)","compute: implied rates and status (code)","collect: local rules for the countries involved","collect: review points and missing documents","assemble: documentation section"]){ log.textContent = "▸ "+s; await sleep(520); }
    log.textContent = "";
    const body = docSection(m3Flow);
    out.innerHTML = `<div class="sec-title"><h4 style="margin:0">Draft section, ${esc(m3Flow)} <span class="badge sim">assembled by code from model outputs</span></h4></div><div class="docprev" id="m3prev">${body}</div>
      <div class="wbfoot"><span class="muted">A tax professional validates before the section is kept in the file.</span><span class="row"><button class="btn ghost" id="m3copy">Copy the text</button><button class="btn primary" id="m3dl">Download Word (.doc)</button></span></div>`;
    $("#m3copy").onclick = e=>copyText($("#m3prev").innerText, e.target);
    $("#m3dl").onclick = ()=>downloadDoc(`Documentation_${m3Flow}.doc`, `<h1>${esc(m3Flow)} · ${esc(RES_BY_ID[m3Flow].flow.name)}</h1><p><i>Draft assembled from model outputs and computed figures. To be validated by a tax professional.</i></p>`+body, "Documentation draft");
    $("#m3go").disabled = false;
    if(!MISSIONS.m3.done) missionDone("m3");
  };
}

/* ---------- Missions panel ---------- */
function openMissions(){
  openWB(`<div class="wbh"><h2 style="margin:0">Missions</h2><button class="btn ghost small" id="wbClose">Close</button></div>
   <p class="muted">Three short actions that show how the tool works.</p>
   ${[["m1","Prepare a licence contract","Choose the royalty and the clauses. Code checks the rate and flags DEMPE patterns.",()=>{closeModal();openM1();}],
      ["m2","Review DEMPE risks","Run the review on two versions of a functional analysis and compare.",()=>{closeModal();showView("dempe");}],
      ["m3","Generate the documentation of a flow","Assemble a section from the functional analysis, prices and local rules.",()=>{closeModal();showView("docs");openM3();}]]
     .map(([id,t,d])=>`<div class="box" style="margin-bottom:8px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div><b>${MISSIONS[id].done?"✓ ":""}${esc(t)}</b><div class="muted" style="font-size:14px">${esc(d)}</div></div><button class="btn ${MISSIONS[id].done?"ghost":"primary"} small" data-m="${id}">${MISSIONS[id].done?"Again":"Start"}</button></div>`).join("")}
   <div class="wbfoot"><span></span><button class="btn ghost" id="restartTour">Replay the tour</button></div>`);
  $$("#modalIn [data-m]").forEach(b=>b.onclick = ()=>{ const id=b.dataset.m; closeModal(); if(id==="m1") openM1(); else if(id==="m2"){ showView("dempe"); } else { showView("docs"); openM3(); } });
  $("#restartTour").onclick = ()=>{ closeModal(); startTour(); };
}
$("#missionBtn").addEventListener("click", openMissions);

/* ---------- Tour ---------- */
let tourIdx = -1, tourOn = false;
const TOUR = [
  {view:"map", sel:"#chips .chip[data-f='F1']", title:"Click a flow", text:"Each line on the map is an intercompany flow. Start with F1, the IP licence to Singapore.", wait:"flow:F1"},
  {view:"map", sel:"#dash .card", title:"Read the dashboard", text:"Alerts, rate against range, invoices, documents. One invoice is above the range: the code found it, not the model.", next:true},
  {view:"map", sel:"#m1btn", title:"Mission 1: prepare a contract", text:"Prepare a licence for the UK entity. Pick a royalty and clauses, then watch the checks.", wait:"mission:m1"},
  {view:"dempe", sel:"#m2run", title:"Mission 2: review DEMPE risks", text:"Run the review on version B of the functional analysis, then compare it with version A.", wait:"mission:m2"},
  {view:"docs", sel:"#m3btn", title:"Mission 3: generate documentation", text:"Pick a flow and generate its documentation section.", wait:"mission:m3"},
  {view:"map", sel:"#fab", title:"Ask the assistant", text:"Use the round button for questions such as the public country-by-country rules.", next:true},
  {view:"profile", sel:".pf-head", title:"Last stop: who built this", text:"This is my profile: how much of the role I cover today, and the gaps I am working on.", next:true, last:true}
];
function clearHl(){ $$(".coach-hl").forEach(e=>e.classList.remove("coach-hl")); }
function endTour(){ tourOn = false; $("#coach").classList.add("hidden"); clearHl(); }
function startTour(){ tourOn = true; goStep(0); }
function goStep(i){
  if(!tourOn) return;
  if(i>=TOUR.length){ endTour(); return; }
  tourIdx = i; const s = TOUR[i];
  closeModalSilent(); showView(s.view);
  if(s.wait){ on(s.wait, ()=>{ if(!(tourOn && tourIdx===i)) return; const go=()=>setTimeout(()=>goStep(i+1),300); if(!$("#modal").classList.contains("hidden")) on("modal:closed",go,true); else go(); }, true); }
  let tries = 0;
  const place = ()=>{ if(!tourOn || tourIdx!==i) return; const t = s.sel && $(s.sel); if(!t && tries++<20) return setTimeout(place,80); placeCoach(s,i,t); };
  setTimeout(place, 60);
}
function placeCoach(s,i,t){
  clearHl();
  const c = $("#coach");
  c.innerHTML = `<div class="ctitle">${i+1}/${TOUR.length} · ${esc(s.title)}</div><p>${esc(s.text)}</p><div class="crow"><button class="btn ghost small" id="cEnd">End tour</button>${s.wait?`<button class="btn ghost small" id="cNext">Skip step</button>`:`<button class="btn small primary" id="cNext">${s.last?"Done":"Next ▸"}</button>`}</div>`;
  c.classList.remove("hidden");
  $("#cEnd").onclick = endTour; $("#cNext").onclick = ()=>goStep(i+1);
  if(t){
    t.classList.add("coach-hl"); t.scrollIntoView({block:"center", behavior:"instant"});
    const r = t.getBoundingClientRect(), cw = Math.min(340, innerWidth-24);
    if(innerWidth<700){ c.style.left="12px"; c.style.right="12px"; c.style.width="auto"; c.style.top="auto"; c.style.bottom="12px"; }
    else {
      c.style.right="auto"; c.style.width=cw+"px";
      const ch = c.offsetHeight || 170;
      let top = r.bottom+14; if(top+ch>innerHeight-10) top = r.top-14-ch; top = Math.min(Math.max(10, top), innerHeight-ch-10);
      let left = Math.min(Math.max(12, r.left), innerWidth-cw-12);
      c.style.top = top+"px"; c.style.left = left+"px"; c.style.bottom="auto";
    }
  }
}
function closeModalSilent(){ $("#modal").classList.add("hidden"); }
$("#wStart").addEventListener("click", ()=>{ $("#welcome").classList.add("hidden"); startTour(); });
$("#wSkip").addEventListener("click", ()=>{ $("#welcome").classList.add("hidden"); });
function showWelcome(){ $("#welcome").classList.remove("hidden"); }
document.addEventListener("keydown", e=>{ if(e.key==="Escape" && !$("#welcome").classList.contains("hidden")) $("#welcome").classList.add("hidden"); });

/* ============================================================
   PROFILE
   ============================================================ */
const PF = {
 exp:[
  {l:"Years in transfer pricing", sub:"The role asks for 8+", a:6.5, of:8, txt:"6.5 / 8", cls:"warn", plan:"Condensed years: top performance level (grade 1) within PwC, and the largest client portfolio among its transfer pricing managers."},
  {l:"In-house experience", sub:"The role is in-house", a:0, txt:"none yet", plan:""},
  {l:"AI group or tech sector", sub:"The role is in an AI group", a:0, txt:"none yet", plan:""}],
 scope:[
  {l:"Financial transactions", sub:"Loans, guarantees", a:100, plan:""},
  {l:"Operational transactions", sub:"Services, distribution", a:50, s:20, plan:"Personal study on operational transactions for several weeks."},
  {l:"IP and licensing", sub:"Royalties, DEMPE", a:60, s:10, plan:"Daily exercises to close the gap."},
  {l:"Cost sharing and buy-in", a:40, s:10, plan:"Daily exercises. Remaining gap: French practice, to gain on the job."},
  {l:"Hard-to-value intangibles", a:30, s:20, plan:"Daily exercises. Remaining gap: French practice, to gain on the job."},
  {l:"Country-by-country reporting", sub:"Co-lead of the team, public CbCR included", a:100, plan:""},
  {l:"Documentation", sub:"Local and master files", a:90, plan:"Gap of 10 points: French specificities that are not written in the law."}],
 ai:[
  {l:"AI-assisted workflows", a:65, plan:"Daily work with AI in a controlled Big 4 environment, and personally on a financial tool and model. Gap: the latest tools and working methods of AI companies."}],
 people:[
  {l:"Team management", sub:"Co-lead of the CbCR team; led teams of 3 to 5 people", a:100, plan:""},
  {l:"Communication", sub:"CFO, head of tax, accounting, tax and finance teams; lecturer on a Master's degree", a:80, plan:""},
  {l:"Working across functions", a:50, plan:"First 90 days: build a full understanding of each department's and team's functions, get their contacts and understand their stakes."},
  {l:"Working across jurisdictions", sub:"Review and maintain a global transfer pricing policy; coordinate local teams in several jurisdictions for transfer pricing and CbCR", a:80, plan:""}]
};
function pbRow(x){
  const tot = x.a + (x.s||0), cls = x.cls || (tot>=80?"ok":tot>=40?"warn":"bad");
  const val = x.txt || tot+"%";
  const w1 = x.of ? x.a/x.of*100 : x.a, w2 = x.s||0;
  return `<div class="pb"><div class="lab">${esc(x.l)}${x.sub?`<span class="sub">${esc(x.sub)}</span>`:""}</div><div class="trk" role="img" aria-label="${esc(x.l)}: ${esc(val)}"><i class="s1 ${cls}" style="width:${Math.max(w1,x.a===0?2:0)}%"></i>${w2?`<i class="s2 ${cls}" style="width:${w2}%"></i>`:""}</div><div class="v">${esc(val)}</div><div class="pl">${esc(x.plan||"")}</div></div>`;
}
function pbBlock(title, rows, head){ return `<div class="card"><h3 style="margin-top:0">${esc(title)}</h3><div class="pb hd"><span>${esc(head[0])}</span><span>Coverage</span><span></span><span>${esc(head[1])}</span></div>${rows.map(pbRow).join("")}</div>`; }
function renderProfile(){
  const root = $("#v-profile");
  root.innerHTML = `
  <div class="card"><div class="pf-head"><img class="pf-photo" src="assets/photo.jpg" alt="Victor Grandjean" width="120" height="120"><div><h2>Victor Grandjean</h2><div class="muted">Transfer pricing and country-by-country reporting · Tax manager</div><div class="chips2" style="margin-top:8px"><span><a href="mailto:victor.grandjean@outlook.fr">victor.grandjean@outlook.fr</a></span><span><a href="tel:+33616906090">+33 6 16 90 60 90</a></span></div></div></div>
   <p style="margin:12px 0 0">About six and a half years in transfer pricing and CbCR at PwC Luxembourg, the last two and a half as manager. This demo shows how I would approach the role. Below, each bar shows how much of the role I cover today, estimated by me. The gaps are shown, not hidden.</p></div>
  <div class="card"><h3 style="margin-top:0">Coverage of the role <span class="badge">self-assessed</span></h3>
   <div class="lg2"><span><i class="ok"></i>covered (80% and above)</span><span><i class="warn"></i>partly covered</span><span><i class="bad"></i>gap</span><span><i class="hatch"></i>part from personal study</span></div></div>
  ${pbBlock("Experience against the role", PF.exp, ["Requirement","Comments"])}
  ${pbBlock("Transfer pricing scope", PF.scope, ["Area","Comments"])}
  ${pbBlock("AI-assisted work", PF.ai, ["Area","Comments"])}
  ${pbBlock("Working with people", PF.people, ["Skill","Comments"])}
  <div class="gap"><b>What I do not have yet</b><ul><li>The eight years asked for: I have about six and a half.</li><li>In-house experience, and experience in an AI group.</li><li>French practice on cost sharing, buy-in and hard-to-value intangibles: I study it daily and expect to gain it on the job.</li><li>The latest tools and working methods of AI companies.</li></ul></div>
  <div class="grid2" style="margin-top:16px"><div class="card"><h3 style="margin-top:0">Experience</h3><ul class="timeline">
    <li><span>2026</span><span>Career break</span></li>
    <li><span>Jul 2023 to Jan 2026</span><span><b>Manager, transfer pricing and CbCR</b>, PwC Luxembourg. Co-lead of the CbCR team, public CbCR services included. Largest client portfolio at manager level.</span></li>
    <li><span>Jul 2021 to Jun 2023</span><span><b>Senior associate</b>, PwC Luxembourg.</span></li>
    <li><span>May 2019 to Jun 2021</span><span><b>Associate</b>, PwC Luxembourg.</span></li></ul></div>
   <div class="card"><h3 style="margin-top:0">Education and other</h3><ul class="timeline">
    <li><span>2019</span><span>Master in International Business Law, Université de Lorraine (Metz)</span></li>
    <li><span>2018</span><span>Master in Business Administration (in English), IAE Nancy</span></li>
    <li><span>2013 to 2016</span><span>Bachelor's degree in Business Law, Université de Lorraine (Nancy)</span></li>
    <li><span>Also</span><span>Built an Excel VBA tool that turns Excel analyses into Word transfer pricing reports, used on more than 40 reports. Lecturer on a Master's degree for the Italo-Luxembourg Chamber of Commerce.</span></li></ul>
    <div class="chips2" style="margin-top:10px"><span>French, native</span><span>English, C2</span></div></div></div>`;
}

/* ---------- shareholders who are also suppliers ---------- */
const SH = {pct:8, seat:true, buy:35};
function shareholderHTML(){
  return `<div class="card" id="shr"><div class="sec-title"><h3 style="margin:0">Shareholders who are also suppliers <span class="badge sim">illustration</span></h3></div>
  <p class="muted" style="margin-top:0">A fictional chip maker, "Supplier Investor A", holds a minority stake in the group holding and supplies the Compute entity. Move the controls.</p>
  <div class="grid2"><div>
   <label>Stake in the holding: <b id="shPctV"></b>%</label><input class="slider" type="range" id="shPct" min="0" max="60" step="1" value="${SH.pct}" aria-label="Stake">
   <label style="display:block;margin:10px 0"><input type="checkbox" id="shSeat" ${SH.seat?"checked":""}> A seat on the strategic committee</label>
   <label>Share of Compute purchases: <b id="shBuyV"></b>%</label><input class="slider" type="range" id="shBuy" min="0" max="80" step="1" value="${SH.buy}" aria-label="Share of purchases"></div>
   <div id="shOut"></div></div>
  <p class="muted" style="font-size:12.5px;margin-bottom:0">Sources: OECD Model Tax Convention Article 9, as quoted by <a href="https://www.gov.uk/hmrc-internal-manuals/international-manual/intm420010" target="_blank" rel="noopener">HMRC INTM420010</a>; <a href="https://www.ifrs.org/issued-standards/list-of-standards/ias-24-related-party-disclosures/" target="_blank" rel="noopener">IAS 24 (IFRS Foundation)</a>; an example of a local rule using a threshold above 50%: <a href="https://gpg-pdf.chambers.com/Transfer-Pricing-2026/101/" target="_blank" rel="noopener">Chambers, Italy</a>. Local rules differ. The reading below is mine, not a conclusion.</p></div>`;
}
function wireShareholders(){
  const upd = ()=>{
    SH.pct = +$("#shPct").value; SH.seat = $("#shSeat").checked; SH.buy = +$("#shBuy").value;
    $("#shPctV").textContent = SH.pct; $("#shBuyV").textContent = SH.buy;
    let st, tx;
    if(SH.pct>50){ st="bad"; tx="Control by capital. The supplier is a related party in rules that use a threshold above 50%, and its prices are within the scope of transfer pricing."; }
    else if(SH.seat){ st="warn"; tx="To assess. Article 9 looks at participation in management, control or capital. A seat on a committee that shapes strategy is an indicator of participation in management."; }
    else if(SH.pct>0){ st="ok"; tx="A minority holding with no sign of influence. Probably not a related party for transfer pricing. Check the local definition and the accounting test."; }
    else { st="ok"; tx="No holding. An ordinary supplier."; }
    $("#shOut").innerHTML = `<div class="al ${st==="ok"?"info":st}" style="display:block;border:1px solid var(--line2);border-left:5px solid ${st==="ok"?"var(--ok)":st==="bad"?"var(--red)":"var(--amber)"};padding:8px 12px;background:#fff"><b>Related-party perimeter: ${st==="bad"?"related":st==="warn"?"to assess":"likely not related"}</b><div style="font-size:14px">${esc(tx)}</div></div>
     <p style="margin:8px 0 2px;font-size:14px"><b>Supplier terms.</b> This supplier covers ${SH.buy}% of the Compute purchases. Whatever the status above, keep a file showing that its prices follow the market (benchmark, volume terms, any clause linked to the equity).</p>
     <p style="margin:0;font-size:14px"><b>Disclosure.</b> Under IAS 24 an investor with significant influence is a related party. Whether this holding reaches that level is an accounting judgement.</p>`;
  };
  ["#shPct","#shSeat","#shBuy"].forEach(s=>$(s).addEventListener("input",upd)); upd();
}

/* ---------- buy-in sensitivity ---------- */
function sensitivityHTML(f){
  return `<div class="card flat"><h3 style="margin-top:0">Buy-in against projected profits <span class="badge sim">illustration, not a valuation</span></h3>
   <p class="muted" style="margin-top:0">The buy-in of USD ${f.buyin} million, as a share of the present value of the profits projected at signing. Move the controls to see how fragile the ratio is.</p>
   <div class="grid2"><div><label>Discount rate: <b id="sdV"></b>%</label><input class="slider" type="range" id="sd" min="8" max="20" step="0.5" value="14" aria-label="Discount rate">
   <label style="display:block;margin-top:8px">Profit in year 3, USD m: <b id="spV"></b></label><input class="slider" type="range" id="sp" min="10" max="60" step="1" value="${G.fixedChecks.htvi.projections.profit[2]}" aria-label="Year 3 profit"></div><div id="sOut"></div></div></div>`;
}
function wireSensitivity(f){
  const base = G.fixedChecks.htvi.projections.profit;
  const upd = ()=>{
    const d = +$("#sd").value/100, y3 = +$("#sp").value; $("#sdV").textContent = (d*100).toFixed(1); $("#spV").textContent = y3;
    const pv = base[0]/(1+d) + base[1]/Math.pow(1+d,2) + y3/Math.pow(1+d,3);
    $("#sOut").innerHTML = `<div class="kpis"><div class="kpi"><b>${pv.toFixed(1)}</b><span>PV of projected profits, USD m</span></div><div class="kpi"><b>${(f.buyin/pv*100).toFixed(0)}%</b><span>buy-in as a share of that PV</span></div></div><p class="muted" style="font-size:13px;margin:0">Three-year profits only, no terminal value. The point is the sensitivity, not the figure.</p>`;
  };
  ["#sd","#sp"].forEach(s=>$(s).addEventListener("input",upd)); upd();
}

/* ============================================================
   INIT
   ============================================================ */
renderMap(); renderDocs(); renderDempe(); renderProfile(); renderChat(); renderAbout(); updateMissionBtn();
showWelcome();
window.__TRAMONTANE_TEST__ = {RESULTS, evalHTVI, ERP, quoteFound};
})();
