// Independent policy evaluator for tests (Stage 2 audit, from audit/probes/matrix.js). Own parser of "config firewall policy" + move lines; it does not use bobcheck.js or the app's policy code.
'use strict';
// own tiny parser for "config firewall policy" blocks + move lines (independent of bobcheck.js)
function policies(cli){const lines=cli.split('\n');let inPol=false,cur=null;const list=[];
 for(const raw of lines){const l=raw.trim();
  if(l==='config firewall policy'){inPol=true;continue}
  if(inPol&&l==='end'&&!cur){inPol=false;continue}
  if(!inPol)continue;
  let m;
  if(m=l.match(/^edit (\d+)$/)){cur={id:+m[1],set:{}};continue}
  if(m=l.match(/^delete (\d+)$/)){const i=list.findIndex(p=>p.id===+m[1]);if(i>=0)list.splice(i,1);continue}
  if(m=l.match(/^move (\d+) after (\d+)$/)){const i=list.findIndex(p=>p.id===+m[1]);const p=list.splice(i,1)[0];const j=list.findIndex(q=>q.id===+m[2]);list.splice(j+1,0,p);continue}
  if(l==='next'){list.push(cur);cur=null;continue}
  if(cur&&(m=l.match(/^set (\S+) (.*)$/)))cur.set[m[1]]=(m[2].match(/"[^"]*"|\S+/g)||[]).map(t=>t.replace(/^"|"$/g,''));}
 return list}
function addrs(cli){const a={};let cur=null,inA=false;for(const raw of cli.split('\n')){const l=raw.trim();if(l==='config firewall address'){inA=true;continue}if(inA&&l==='end'){inA=false;continue}if(!inA)continue;let m;if(m=l.match(/^edit "(.+)"$/))cur=m[1];else if(m=l.match(/^set subnet (\S+) (\S+)/))a[cur]=[m[1],m[2]]}
 let grp=null,inG=false;const g={};for(const raw of cli.split('\n')){const l=raw.trim();if(l==='config firewall addrgrp'){inG=true;continue}if(inG&&l==='end'){inG=false;continue}if(!inG)continue;let m;if(m=l.match(/^edit "(.+)"$/))grp=m[1];else if(m=l.match(/^set member (.*)$/))g[grp]=m[1].match(/"[^"]+"/g).map(s=>s.slice(1,-1))}
 return {a,g}}
const ip=s=>s.split('.').reduce((n,x)=>n*256+ +x,0);
const inNet=(host,[net,mask])=>(ip(host)&ip(mask))===(ip(net)&ip(mask));
function matches(nameList,host,A){return nameList.some(n=>{if(n==='all')return true;if(A.g[n])return A.g[n].some(x=>A.a[x]&&inNet(host,A.a[x]));return A.a[n]&&inNet(host,A.a[n])})}
const SVC={HTTPS:['HTTPS','ALL'],HTTP:['HTTP','ALL'],RDP:['RDP','ALL'],SSH:['SSH','ALL'],PING:['PING','ALL_ICMP','ALL'],DNS:['DNS','ALL']};
function verdict(pols,A,srcIf,dstIf,srcHost,dstHost,svc){for(const p of pols){const s=p.set;
 if(!(s.srcintf.includes(srcIf)||s.srcintf.includes('any')))continue;if(!(s.dstintf.includes(dstIf)||s.dstintf.includes('any')))continue;
 if(!matches(s.srcaddr||['all'],srcHost,A))continue;if(!matches(s.dstaddr||['all'],dstHost,A))continue;
 if(!(s.service||['ALL']).some(x=>SVC[svc].includes(x)))continue;return p.set.action[0]+' ('+(s.name||[p.id])[0]+')'}return 'implicit-deny'}
module.exports={policies,addrs,verdict};
