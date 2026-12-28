import crypto from 'node:crypto';
import {platform,currentSite,scopedDb,result,HttpError,limit} from './platform';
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
  if (res.status===410) throw new HttpError(410,'Posisi sinkronisasi kedaluwarsa. Inbox akan dibaca ulang.');
  if (res.status===429) throw new HttpError(429,'Microsoft membatasi permintaan. Coba lagi beberapa menit lagi.');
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

async function enabled(tenant,id) {
  return result(platform().from('enabled_readers').select('id').eq('tenant_id',tenant).eq('id',id).maybeSingle());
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
  if (prior&&!await enabled(currentSite().id,prior.id)) throw new HttpError(409,'Akun di luar batas paket.');
  const grant=await exchange({clientId,refreshToken});
  await readGraph(graph+'me/mailFolders/inbox/messages?$top=1&$select=id',grant.access_token);
  const credential=seal(tenant,JSON.stringify({clientId,refreshToken:grant.refresh_token||refreshToken}));
  const query=prior?accounts(db).update({credential,next_sync:date(0),sync_error:null}).eq('id',prior.id):accounts(db).insert({address,credential});
  const row=await result(query.select('id,next_sync').single());
  return syncAccount(db,row);
}

async function syncAccount(db,row) {
  feature(true);
  if (!await enabled(currentSite().id,row.id)) throw new HttpError(409,'Akun di luar batas paket.');
  // Compete with the scheduler for the same lease, scoped to this website.
  const claimed=await result(accounts(db).update({next_sync:date(120000)}).eq('id',row.id)
    .eq('next_sync',row.next_sync).select('tenant_id,id,credential,next_sync,cursor_url').maybeSingle());
  if (!claimed) throw new HttpError(409,'Sinkronisasi sedang berjalan. Muat ulang sebentar lagi.');
  return synchronize(claimed);
}

const inbox=graph+'me/mailFolders/inbox/messages/delta?$select=id,receivedDateTime,from,subject,body';
async function synchronize(row) {
  if (!await enabled(row.tenant_id,row.id)) return {ok:false};
  const db=scopedDb({id:row.tenant_id});
  const update=values=>result(accounts(db).update(values).eq('id',row.id).eq('next_sync',row.next_sync).select('id').maybeSingle());
  try {
    const credentials=JSON.parse(open(row.tenant_id,row.credential));
    const grant=await exchange(credentials);
    if (grant.refresh_token) {
      credentials.refreshToken=grant.refresh_token;
      if (!await update({credential:seal(row.tenant_id,JSON.stringify(credentials))})) return {ok:false};
    }
    const page=await readGraph(row.cursor_url||inbox,grant.access_token);
    const messages=page.value.filter(m=>!m['@removed']&&m.receivedDateTime).map(m=>({account:row.id,id:m.id,
      received:m.receivedDateTime,sender:m.from?.emailAddress?.address||'',subject:m.subject||'',content:m.body?.content||''}));
    messages.sort((a,b)=>Date.parse(a.received)-Date.parse(b.received));
    // Preserve receipt order for the allocation trigger without a round trip per message.
    for (let i=0;i<messages.length;i+=25) {
      await result(db.from('app_outlook_logs').upsert(messages.slice(i,i+25),{onConflict:'account,id',ignoreDuplicates:true}));
    }
    const next=page['@odata.nextLink'];
    const cursor=next||page['@odata.deltaLink'];
    if (!cursor?.startsWith(graph)) throw new Error('Invalid cursor');
    const saved=await update({cursor_url:cursor,synced_at:date(0),sync_error:null,next_sync:date(next?0:60000)});
    return {ok:!!saved,more:!!next};
  } catch (error) {
    const sync_error=error instanceof HttpError && [400,410,429].includes(error.status)?error.message:'Sinkronisasi gagal. Coba lagi atau impor ulang akun.';
    const reset=error.status===410?{cursor_url:null}:{};
    await update({...reset,sync_error,next_sync:date(error.status===410?0:180000)});
    return {ok:false};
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
  if (action==='accounts') {
    const [rows,allowed]=await Promise.all([
      result(accounts(db).select('id,address,filters,synced_at,sync_error,app_outlook_logs(count)').order('address')),
      result(platform().from('enabled_readers').select('id').eq('tenant_id',currentSite().id))
    ]);
    const ids=new Set(allowed.map(row=>row.id));
    return {accounts:rows.map(row=>({...row,enabled:ids.has(row.id)}))};
  }
  if (action==='sync') {
    feature(true);
    await limit(`outlook-sync:${currentSite().id}`,20);
    const row=await result(accounts(db).select('id,next_sync').eq('id',id).maybeSingle());
    if (!row) throw new HttpError(404,'Akun tidak ditemukan.');
    if (Date.parse(row.next_sync)>Date.now()+65000) throw new HttpError(409,'Sinkronisasi sedang berjalan atau dalam masa tunggu. Coba lagi nanti.');
    return syncAccount(db,row);
  }
  if (action==='remove') await result(accounts(db).delete().eq('id',id));
  if (action==='filter') {
    if (!Array.isArray(filters)||filters.length>20) throw new HttpError(400,'Maksimal 20 aturan.');
    const rules=filters.map(rule=>Object.fromEntries(['sender','subject','body'].map(k=>[k,String(rule[k]||'').trim().slice(0,200)]))).filter(rule=>Object.values(rule).some(Boolean));
    await result(accounts(db).update({filters:rules}).eq('id',id));
  }
  if (action==='history') {
    if (message) return result(logs.select('received,sender,subject,content').eq('account',id).eq('id',message).single());
    if (!Number.isSafeInteger(offset)||offset<0) throw new HttpError(400,'Halaman tidak valid.');
    let query=logs.select('account,id,received,sender,subject');
    if (id) query=query.eq('account',id);
    const rows=await result(query.order('received',{ascending:false}).order('account').order('id').range(offset,offset+25));
    return {messages:rows.slice(0,25),more:rows.length>25};
  }
  return {ok:true};
}
