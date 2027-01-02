import { resolveTxt, resolveMx, resolveNs } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { randomUUID } from 'node:crypto';
import { hasAccess } from '../billing';
import { automaticDomainIssues, domainIssue } from '../domain-status';
import { getDomain } from 'tldts';
import { base, currentSite, scopedDb, result, HttpError, limit, platform } from './platform';

const retryLimit=10;
const routingMx=/^route[123]\.mx\.cloudflare\.net\.?$/i;
const markerPattern=/^tmail=[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const issueError=(code,status=409)=>new HttpError(status,domainIssue({domain_issue:code}).title,{code});

export async function adminDomains() {
  const domains = await result(scopedDb().from('app_domains').select('*').order('created_at'));
  return {domains:domains.map(d=>{
    const issue=domainIssue(d);
    return {...d,createdAt:d.created_at,auto_check:!issue || (automaticDomainIssues.includes(issue.code) && d.retries<retryLimit)};
  }), subscription:currentSite().subscriptions};
}

export async function addDomain({name,purpose='both',dedicated}) {
  name = String(name||'').trim().toLowerCase();
  if (getDomain(name,{allowPrivateDomains:true})!==name || !/^[a-z0-9.-]+$/.test(name) || name===base || base.endsWith('.'+name) || name.endsWith('.'+base)) throw new HttpError(400,'Gunakan domain utama khusus, misalnya contoh.id');
  if (!['email','web','both'].includes(purpose)) throw new HttpError(400,'Tujuan tidak valid');
  if (!dedicated) throw new HttpError(400,'Konfirmasi penggunaan domain khusus Emailqu.ID');
  await result(scopedDb().from('app_domains').insert({name,purpose}));
  return {ok:true};
}

async function cf(path,method='GET',body,routeAdmin=false) {
  if (!process.env.CF_API_TOKEN || !process.env.CF_ACCOUNT_ID) throw issueError('service_config',503);
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`,{
    method,cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{...(routeAdmin ? {'X-Auth-Email':process.env.CF_API_EMAIL,'X-Auth-Key':process.env.CF_API_KEY_GLOBAL} : {Authorization:`Bearer ${process.env.CF_API_TOKEN}`}), 'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  const output = await response.json().catch(()=>null);
  if (!response.ok || !output?.success) {
    throw new HttpError(502,'Pemeriksaan DNS atau Cloudflare gagal.',{code:response.status,details:output?.errors?.map(error=>error.code)});
  }
  return output.result;
}

// Only manage the exact apex route of a verified zone on this account.
async function webRoute(root,name,remove=false) {
  if (!process.env.TENANT_PROXY_SECRET) return;
  const path = `${root}/workers/routes`;
  const pattern = `${name}/*`;
  const script = 'tmail-tenant-proxy';
  const routes = await cf(path);
  const route = routes.find(item=>item.pattern===pattern);
  if (route && route.script!==script) {
    if (remove) return;
    throw issueError('worker_conflict');
  }
  if (remove ? !route : route) return;
  const change = admin => remove ? cf(`${path}/${route.id}`,'DELETE',undefined,admin) : cf(path,'POST',{pattern,script},admin);
  try { await change(false); } catch (error) {
    if (error.code!==403 || !process.env.CF_API_EMAIL || !process.env.CF_API_KEY_GLOBAL) throw error;
    await change(true);
  }
}

async function publicDns(name,type) {
  const response=await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,{
    headers:{accept:'application/dns-json'},cache:'no-store',signal:AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new HttpError(502,'Pemeriksaan DNS atau Cloudflare gagal.');
  const answer=await response.json();
  if (answer.Status!==0) return [];
  return (answer.Answer||[]).filter(record=>record.type===type && record.name.toLowerCase().replace(/\.$/,'')===name)
    .map(record=>record.data);
}

// A recursive resolver can retain the previous delegation after a nameserver change.
async function nameserversMatch(name,expected) {
  const matches=servers=>expected.length>0 && expected.length===servers.length &&
    expected.every(ns=>servers.includes(ns.toLowerCase()));
  const local=await dns(resolveNs,name).catch(()=>[]);
  if (matches(local)) return true;
  const servers=await publicDns(name,2);
  return matches(servers.map(server=>server.toLowerCase().replace(/\.$/,'')));
}

async function verificationIssue(name,marker) {
  const txt=await dns(resolveTxt,name).catch(()=>[]);
  if (txt.some(parts=>parts.join('')===marker)) return null;
  const records=await publicDns(name,16);
  if (records.some(record=>record.startsWith('"') && record.endsWith('"') &&
    record.slice(1,-1).replace(/"\s*"/g,'')===marker)) return null;
  return txt.length||records.length?'txt_mismatch':'txt_missing';
}

async function emailRoutingMxMatches(name,expected) {
  const normalize=host=>host.toLowerCase().replace(/\.$/,'');
  if (!expected.length) return false;
  const matches=records=>records.length===expected.length && expected.every(record=>records.some(item=>
    item.priority===record.priority && normalize(item.exchange)===normalize(record.content)));
  const local=await dns(resolveMx,name).catch(()=>[]);
  if (matches(local)) return true;
  const records=await publicDns(name,15);
  return matches(records.map(record=>{
    const [priority,exchange='']=record.trim().split(/\s+/,2);
    return {priority:Number(priority),exchange};
  }));
}

function probeCloudflare(url,address,proof) {
  return new Promise(resolve=>{
    const request=httpsRequest(url,{
      signal:AbortSignal.timeout(4500),family:4,
      lookup:(_host,options,done)=>options.all?done(null,[{address,family:4}]):done(null,address,4)
    },async response=>{
      try {
        let data='';
        response.setEncoding('utf8');
        for await (const chunk of response) {
          data+=chunk;
          if (data.length>4096) break;
        }
        resolve(response.statusCode===200 && JSON.parse(data).proof===proof);
      } catch { resolve(false); }
    });
    request.on('error',()=>resolve(false));
    request.end();
  });
}

async function websiteProbeMatches(name,proof) {
  const url=`https://${name}/api/platform/domain-probe`;
  const normal=(async()=>{
    const probe=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    return probe.ok && (await probe.json()).proof===proof;
  })().catch(()=>false);
  const publicEdge=(async()=>{
    // Keep the domain's TLS name and HTTP host while using a verified Cloudflare IP.
    const [addresses,ranges]=await Promise.all([publicDns(name,1),cf('/ips')]);
    const cloudflareAddress=new BlockList();
    for (const range of ranges.ipv4_cidrs) {
      const [network,prefix]=range.split('/');
      cloudflareAddress.addSubnet(network,Number(prefix),'ipv4');
    }
    const address=addresses.find(ip=>isIPv4(ip)&&cloudflareAddress.check(ip,'ipv4'));
    return address ? probeCloudflare(url,address,proof) : false;
  })().catch(()=>false);
  return await normal || await publicEdge;
}

async function dns(lookup,name) {
  try { return await lookup(name); } catch(e) {
    if (['ENODATA','ENOTFOUND'].includes(e.code)) return [];
    throw e;
  }
}

async function verifyOwnership(row,save) {
  const proof=await verificationIssue(`_tmail.${row.name}`,`tmail=${row.verification}`);
  if (proof) {
    await save({step:'verify',verified_at:null});
    return proof;
  }
  const db=platform();
  const claimed=await result(db.from('app_domains').select('name').eq('name',row.name).neq('tenant_id',row.tenant_id)
    .not('verified_at','is',null).maybeSingle());
  if (claimed) throw issueError('domain_linked');
  return null;
}

async function linkedZone(row) {
  const zone=await cf(`/zones/${row.zone_id}`).catch(async error=>{
    if (error.code===404 || error.details?.includes(1001)) {
      const zones=await cf(`/zones?${new URLSearchParams({name:row.name,'account.id':process.env.CF_ACCOUNT_ID})}`);
      if (!zones.some(item=>item.id===row.zone_id)) return null;
      throw issueError('zone_access');
    }
    throw error;
  });
  if (zone && (zone.name!==row.name || zone.account?.id!==process.env.CF_ACCOUNT_ID)) throw issueError('zone_access');
  return zone;
}

async function prepareExistingZone(row,zone,operator) {
  const root=`/zones/${zone.id}`;
  const name=encodeURIComponent(row.name);
  const marker=`tmail=${row.verification}`;
  const [records,routes,rule]=await Promise.all([
    cf(`${root}/dns_records?name=${name}`),cf(`${root}/workers/routes`),cf(`${root}/email/routing/rules/catch_all`)
  ]);
  const cname=records.find(record=>record.type==='CNAME' && record.proxied && record.content===process.env.CF_WEB_ORIGIN && markerPattern.test(record.comment||''));
  const conflicts=records.some(record=>['CNAME','A','AAAA'].includes(record.type)&&record!==cname || record.type==='MX'&&!routingMx.test(record.content));
  const route=routes.find(item=>item.pattern===`${row.name}/*`);
  const ownRule=markerPattern.test(rule.name||'') && rule.actions?.[0]?.type==='worker' && rule.actions[0].value?.[0]===process.env.CF_EMAIL_WORKER;
  if (conflicts || (route&&route.script!=='tmail-tenant-proxy') || (rule.enabled&&!ownRule)) throw issueError('zone_conflict');
  if (!operator && (cname || route || rule.enabled)) throw issueError('zone_review');

  // Only recover records previously managed by Emailqu.ID; leave unrelated DNS intact.
  if (rule.enabled) await cf(`${root}/email/routing/rules/catch_all`,'PUT',{name:marker,enabled:false,matchers:[{type:'all'}],actions:[{type:'drop'}]});
  if (route) await webRoute(root,row.name,true);
  if (cname) await cf(`${root}/dns_records/${cname.id}`,'DELETE');
}

async function prepareZone(row,save,lock,actor) {
  const proof=await verifyOwnership(row,save);
  if (proof) {
    if (actor) throw issueError(proof);
    return proof;
  }
  const db=platform();
  const query=new URLSearchParams({name:row.name,'account.id':process.env.CF_ACCOUNT_ID});
  const zones=await cf(`/zones?${query}`);
  let [zone]=zones;
  const tracked=zone && await result(db.from('platform_domain_zones').select('zone_id').eq('name',row.name).eq('zone_id',zone.id).maybeSingle());
  if (zones.length>1) throw issueError('zone_conflict');
  const exchange=await dns(resolveMx,row.name);
  if (exchange.length && (!zone || !exchange.every(record=>routingMx.test(record.exchange)) || !await nameserversMatch(row.name,zone.name_servers))) {
    throw issueError('domain_mx');
  }
  if (!row.verified_at) {
    try { await save({verified_at:new Date().toISOString(),step:'zone'}); }
    catch (error) { if (error.status===409) throw issueError('domain_linked'); throw error; }
  }
  if (zone) {
    if (!tracked && !actor) throw issueError('zone_review');
    if (zone.name!==row.name || zone.account?.id!==process.env.CF_ACCOUNT_ID) throw issueError('zone_access');
    const linked=await result(db.from('app_domains').select('name').eq('zone_id',zone.id).limit(1).maybeSingle());
    if (linked) throw issueError('domain_linked');
    await prepareExistingZone(row,zone,actor);
  } else {
    zone=await cf('/zones','POST',{name:row.name,account:{id:process.env.CF_ACCOUNT_ID},type:'full',jump_start:false});
    await result(db.from('platform_domain_zones').upsert({name:row.name,zone_id:zone.id}));
  }
  if (!zone.name_servers?.length) throw issueError('service_config',503);
  const attached=await result(db.rpc('attach_domain_zone',{
    p_site:row.tenant_id,p_name:row.name,p_lease:lock,p_zone:zone.id,p_nameservers:zone.name_servers,p_actor:actor
  }));
  if (!attached) throw issueError('retry',503);
  row.step='nameservers';
  return null;
}

async function provision(row,save,lock,actor) {
  const {name,purpose} = row;
  const marker = `tmail=${row.verification}`;
  if (!row.zone_id) return prepareZone(row,save,lock,actor);
    const root = `/zones/${row.zone_id}`;
  const zone=await linkedZone(row);
  if (!zone) throw issueError('zone_missing');
  if (zone.status!=='active'||!await nameserversMatch(name,zone.name_servers)) {
    await save({step:'nameservers',nameservers:zone.name_servers,active:false,web_ready:false});
    return;
  }
  if (purpose!=='email') {
    const target = process.env.CF_WEB_ORIGIN;
    if (!target || !/^[a-z0-9.-]+$/.test(target)) throw issueError('service_config',503);
    const records = await cf(`${root}/dns_records?name=${name}&type=CNAME`);
    let record = records.find(item=>item.comment===marker && item.content===target && item.proxied);
    if (!record) {
      record=await cf(`${root}/dns_records`,'POST',{type:'CNAME',name,content:target,proxied:true,comment:marker}).catch(error=>{
        if (error.details?.some(code=>[81053,81054,81057,81058].includes(code))) throw issueError('web_dns');
        throw error;
      });
    }
    if (!row.web_ready) await save({record_id:record.id,step:'tls',active:false,web_ready:false});
    await webRoute(root,name);
    const certs = await cf(`${root}/ssl/certificate_packs`);
    if (!certs.some(c=>c.status==='active'&&c.hosts.includes(name))) {
      if (row.web_ready) await save({step:'tls',web_ready:false});
      return 'tls_pending';
    }
    if (!await websiteProbeMatches(name,row.verification)) {
      if (row.web_ready) return 'https_pending';
      throw issueError('https_pending');
    }
    await save({record_id:record.id,web_ready:true});
  }
  if (purpose!=='web') {
    const worker = process.env.CF_EMAIL_WORKER;
    if (!worker) throw issueError('service_config',503);
    let mx = await cf(`${root}/dns_records?type=MX&name=${name}`);
    if (mx.some(item=>!routingMx.test(item.content))) throw issueError('mx_conflict');
    const email = `${root}/email/routing`;
    const rulePath = `${email}/rules/catch_all`;
    const existing = await cf(rulePath);
    if (existing.enabled && existing.name!==marker) throw issueError('catch_all');
    const settings = await cf(email);
    if (!settings.enabled && !mx.length) {
      await cf(`${email}/dns`,'POST');
      mx=await cf(`${root}/dns_records?type=MX&name=${name}`);
      if (mx.some(item=>!routingMx.test(item.content))) throw issueError('mx_conflict');
    }
    if (!existing.enabled || existing.actions?.[0]?.value?.[0]!==worker) {
      const rule = await cf(rulePath,'PUT',{name:marker,enabled:true,matchers:[{type:'all'}],actions:[{type:'worker',value:[worker]}]});
      await save({rule_id:rule.id,step:'routing',active:false});
    }
    const current = await cf(rulePath);
    if (!current.enabled || current.name!==marker || current.actions?.[0]?.value?.[0]!==worker || !await emailRoutingMxMatches(name,mx)) {
      await save({step:'routing',active:false});
      return 'routing_pending';
    }
  }
  await save({active:purpose!=='web',step:'ready',retries:0});
}

async function unlink(row) {
  if (!row.zone_id) return;
  if (!await linkedZone(row)) return;
  const path = `/zones/${row.zone_id}`;
  const marker = `tmail=${row.verification}`;
  if (row.purpose!=='web') {
    const url = `${path}/email/routing/rules/catch_all`;
    const rule = await cf(url);
    if (rule.name===marker && rule.enabled) await cf(url,'PUT',{name:marker,enabled:false,matchers:[{type:'all'}],actions:[{type:'drop'}]});
  }
  if (row.purpose!=='email') {
    await webRoute(path,row.name,true);
    const records = await cf(`${path}/dns_records?type=CNAME&name=${row.name}`);
    for (const record of records.filter(r=>r.comment===marker)) await cf(`${path}/dns_records/${record.id}`,'DELETE');
  }
  await result(platform().from('platform_domain_zones').upsert({name:row.name,zone_id:row.zone_id}));
}

async function checkDomain(site,name,{remove=false,actor=null}={}) {
  const table = () => scopedDb(site).from('app_domains');
  const lock = randomUUID();
  const now = new Date();
  let claim=table().update({leased_by:lock,lease_until:new Date(+now+300000).toISOString(),checked_at:now.toISOString()}).eq('name',name);
  if (!remove) claim=claim.neq('step','ready').neq('step','removing');
  if (actor) claim=claim.eq('step','zone').is('zone_id',null).not('verified_at','is',null);
  const row = await result(claim.or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`).select().maybeSingle());
  if (!row) throw new HttpError(409,'Domain sedang diproses atau statusnya sudah berubah. Muat ulang halaman untuk melihat status terbaru.');
  const save = async values => {
    await result(table().update(values).eq('name',name).eq('leased_by',lock).select('name').single());
    Object.assign(row,values);
  };
  try {
    if (remove || row.step==='removing') {
      await save({active:false,web_ready:false,step:'removing'});
      await unlink(row);
      await result(table().delete().eq('name',name).eq('leased_by',lock));
    } else {
      const issue=await provision(row,save,lock,actor);
      await save({last_error:null,domain_issue:issue||null,retries:0});
    }
    return {ok:true,step:row.step};
  } catch(e) {
    const code=typeof e.code==='string' && /^[a-z_]+$/.test(e.code)?e.code:
      [401,403,404].includes(e.code)?'zone_access':e.code>=400&&e.code<500&&e.code!==429?'service_config':'retry';
    const issue=domainIssue({domain_issue:code});
    await save({last_error:issue.title,domain_issue:code,retries:row.retries+1});
    throw new HttpError(e.status||502,`${issue.title} ${issue.next}`);
  } finally {
    await result(table().update({lease_until:null,leased_by:null}).eq('name',name).eq('leased_by',lock));
  }
}

export async function updateDomain(name,body) {
  await limit(`domains:${currentSite().id}`,12);
  if (body.check) return checkDomain(currentSite(),name);
  if (typeof body.active!=='boolean') throw new HttpError(400,'Status tidak valid');
  const row = await result(scopedDb().from('app_domains').update({active:body.active}).eq('name',name)
    .eq('step','ready').neq('purpose','web').is('leased_by',null).select('name').maybeSingle());
  if (!row) throw new HttpError(409,'Selesaikan verifikasi lebih dahulu');
  return {ok:true};
}

export async function deleteDomain(name) {
  return checkDomain(currentSite(),name,{remove:true});
}

export async function recoverDomain(actor,{id,name}) {
  if (!/^[a-f0-9-]{36}$/i.test(id) || typeof name!=='string' || getDomain(name,{allowPrivateDomains:true})!==name) throw new HttpError(400,'Pilih domain yang akan dipulihkan.');
  const site=await result(platform().from('tenants').select('id,status,subscriptions(status,period_end)').eq('id',id).maybeSingle());
  if (site?.status!=='active' || !site.subscriptions || !hasAccess(site.subscriptions)) throw new HttpError(409,'Aktifkan website dan langganan sebelum memulihkan domain.');
  return checkDomain(site,name,{actor:actor.id});
}

export async function processQueue() {
  const entries = await result(platform().from('app_domains').select('name,tenant_id,tenants!inner(status,subscriptions!inner(status,period_end))').eq('tenants.status','active').neq('tenants.subscriptions.status','expired').not('step','in','(ready,removing)').lt('retries',retryLimit)
    .or(`domain_issue.is.null,domain_issue.in.(${automaticDomainIssues.join(',')})`)
    .or(`checked_at.is.null,checked_at.lt.${new Date(Date.now()-300000).toISOString()}`).order('checked_at',{nullsFirst:true}).limit(10));
  const tasks = entries.filter(row=>hasAccess(row.tenants.subscriptions)).map(row=>checkDomain({id:row.tenant_id},row.name));
  const jobs = await Promise.allSettled(tasks);
  return {processed:jobs.length,failed:jobs.filter(job=>job.status==='rejected').length};
}
