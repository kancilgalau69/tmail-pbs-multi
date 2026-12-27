import crypto from 'node:crypto';
import {platform,currentSite,scopedDb,result,HttpError} from './platform';
import {feature} from './mailbox';

const login='https://login.live.com/oauth20_token.srf';
const graph='https://graph.microsoft.com/v1.0/';
const accounts=db=>db.from('app_outlook');
const date=ms=>new Date(Date.now()+ms).toISOString();

function key() {
  const value=Buffer.from(process.env.OUTLOOK_KEY||'','base64');
  if (value.length!==32) throw new HttpError(503,'Kunci penyimpanan Outlook belum dikonfigurasi.');
  return value;
}

function seal(tenant,value) {
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);
  cipher.setAAD(Buffer.from(tenant));
  return Buffer.concat([iv,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
}

function open(tenant,value) {
  const bytes=Buffer.from(value,'base64');
  const cipher=crypto.createDecipheriv('aes-256-gcm',key(),bytes.subarray(0,12));
  cipher.setAAD(Buffer.from(tenant));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString();
}

async function microsoft(url,options) {
  const res=await fetch(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (!res.ok) throw new HttpError(502,'Koneksi Microsoft gagal.');
  return res.json();
}

async function exchange({clientId,refreshToken}) {
  const fields={client_id:clientId,grant_type:'refresh_token',refresh_token:refreshToken};
  for (const scope of ['https://graph.microsoft.com/Mail.Read offline_access','https://graph.microsoft.com/.default']) {
    const response=await fetch(login,{method:'POST',body:new URLSearchParams({...fields,scope}),
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if (response.ok) {
      const grant=await response.json();
      if (grant.access_token) return grant;
      break;
    }
    if (response.status!==400) break;
  }
  throw new HttpError(400,'Microsoft menolak kredensial. Periksa refresh token dan client ID.');
}

function readGraph(url,token) {
  if (!url.startsWith(graph)) throw new Error('Invalid cursor');
  return microsoft(url,{headers:{Authorization:`Bearer ${token}`,Prefer:'IdType="ImmutableId", outlook.body-content-type="text"'}});
}

async function importAccount(db,input) {
  feature(true);
  const tenant=currentSite().id;
  const address=String(input.address||'').trim().toLowerCase();
  const {clientId,refreshToken}=input;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)||address.length>254 ||
      typeof clientId!=='string'||!/^[-\w]{10,128}$/.test(clientId)||
      typeof refreshToken!=='string'||!/^\S{10,16384}$/.test(refreshToken)) {
    throw new HttpError(400,'Periksa format email, refresh token dan client ID.');
  }
  key();
  const prior=await result(accounts(db).select('id').eq('address',address).maybeSingle());
  const grant=await exchange({clientId,refreshToken});
  await readGraph(graph+'me/mailFolders/inbox/messages?$top=1&$select=id',grant.access_token);
  const credential=seal(tenant,JSON.stringify({clientId,refreshToken:grant.refresh_token||refreshToken}));
  if (prior) await result(accounts(db).update({credential,next_sync:date(0),sync_error:null}).eq('id',prior.id));
  else await result(accounts(db).insert({address,credential}));
  return {ok:true};
}

const inbox=graph+'me/mailFolders/inbox/messages/delta?$select=id,receivedDateTime,from,subject,body';
async function synchronize(row) {
  const db=scopedDb({id:row.tenant_id});
  const update=values=>result(accounts(db).update(values).eq('id',row.id).eq('next_sync',row.next_sync));
  try {
    const credentials=JSON.parse(open(row.tenant_id,row.credential));
    const grant=await exchange(credentials);
    if (grant.refresh_token) {
      credentials.refreshToken=grant.refresh_token;
      await update({credential:seal(row.tenant_id,JSON.stringify(credentials))});
    }
    const page=await readGraph(row.cursor_url||inbox,grant.access_token);
    const messages=page.value.filter(m=>!m['@removed']&&m.receivedDateTime).map(m=>({account:row.id,id:m.id,
      received:m.receivedDateTime,sender:m.from?.emailAddress?.address||'',subject:m.subject||'',content:m.body?.content||''}));
    messages.sort((a,b)=>Date.parse(a.received)-Date.parse(b.received));
    // Insert in receipt order, even if Graph returns a page in reverse order.
    for (const message of messages) {
      await result(db.from('app_outlook_logs').upsert(message,{onConflict:'account,id',ignoreDuplicates:true}));
    }
    const next=page['@odata.nextLink'];
    const cursor=next||page['@odata.deltaLink'];
    if (!cursor?.startsWith(graph)) throw new Error('Invalid cursor');
    await update({cursor_url:cursor,synced_at:date(0),sync_error:null,next_sync:date(next?0:60000)});
  } catch {
    await update({sync_error:'Sinkronisasi gagal. Periksa koneksi Microsoft.',next_sync:date(180000)});
  }
}

export async function syncDue() {
  const db=platform();
  const batch=await result(db.rpc('claim_readers'));
  await Promise.allSettled(batch.map(synchronize));
  return {processed:batch.length};
}

export async function readers({action,id,filters,offset=0,message,...input}) {
  const db=scopedDb();
  const logs=db.from('app_outlook_logs');
  if (action==='import') return importAccount(db,input);
  if (action==='accounts') return {accounts:await result(accounts(db).select('id,address,filters,synced_at,sync_error').order('address'))};
  if (action==='remove') await result(accounts(db).delete().eq('id',id));
  if (action==='filter') {
    if (!Array.isArray(filters)||filters.length>20) throw new HttpError(400,'Maksimal 20 aturan.');
    const rules=filters.map(rule=>Object.fromEntries(['sender','subject','body'].map(k=>[k,String(rule[k]||'').trim().slice(0,200)]))).filter(rule=>Object.values(rule).some(Boolean));
    await result(accounts(db).update({filters:rules}).eq('id',id));
  }
  if (action==='history') {
    if (message) return result(logs.select('received,sender,subject,content').eq('account',id).eq('id',message).single());
    return {messages:await result(logs.select('id,received,sender,subject').eq('account',id).order('received',{ascending:false}).range(offset,offset+24))};
  }
  return {ok:true};
}
