import { randomBytes } from 'node:crypto';
import { currentSite,scopedDb,result,HttpError,digest,limit,hostOf,cookieSettings } from './platform';

const secret=()=>randomBytes(32).toString('base64url');
const now=()=>new Date().toISOString();
const invalid=()=>new HttpError(403,'Token tidak valid, telah dipakai, atau akses berakhir.');
const table=()=>scopedDb().from('app_mail_tokens');
export function feature(reader) {
  if (!currentSite().features?.[reader?'outlook':'mail_tokens']) throw new HttpError(403,'Fitur ini sedang tidak tersedia.');
}

export async function manageTokens({action,id,alias,account}) {
  if (action==='issue') {
    feature(!!account);
    const token=secret();
    const {error}=await table().insert({alias:account?null:String(alias).trim().toLowerCase(),account:account||null,
      fingerprint:digest(token),suffix:token.slice(-4)});
    if (error) throw new HttpError(409,'Periksa batas token dan mode akses penerima.');
    return {token};
  }
  if (action==='revoke') {
    await result(table().update({revoked:now(),session_hash:null}).eq('id',id));
    return {ok:true};
  }
  let query=table().select('id,alias,account,issued,suffix,activated,expires,revoked,delivered').is('revoked',null).gt('expires',now());
  if (account) query=query.eq('account',account);
  if (alias) query=query.eq('alias',alias);
  const items=await result(query.order('issued',{ascending:false}).limit(1000));
  return {items};
}

export async function mailbox(request) {
  const {action,reader,alias,token}=await request.json();
  const site=currentSite();
  const address=String(alias||'').trim().toLowerCase();
  const key=`${site.id}:${hostOf(request.headers)}:${reader?'outlook':address}`;
  const cookie=`${cookieSettings.secure?'__Host-':''}inbox-${digest(key).slice(0,20)}`;
  const reply=(body,value)=>{
    const response=Response.json(body,{headers:{'Cache-Control':'private, no-store'}});
    if (value!==undefined) response.headers.set('Set-Cookie',`${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value?1800:0}${cookieSettings.secure?'; Secure':''}`);
    return response;
  };
  if (typeof reader!=='boolean'||(!reader&&!address)) throw invalid();
  feature(reader);
  if (action==='activate') {
    await limit(`activate:${site.id}`,90);
    if (typeof token!=='string'||!/^[\w-]{43}$/.test(token)) throw invalid();
    const session=secret();
    let query=table().update({activated:now(),session_hash:digest(session)}).eq('fingerprint',digest(token)).is('activated',null).is('revoked',null).gt('expires',now());
    query=reader?query.not('account','is',null):query.eq('alias',address);
    const {data,error}=await query.select('id').maybeSingle();
    if (error||!data) throw invalid();
    return reply({ok:true},session);
  }
  const session=request.cookies.get(cookie)?.value;
  if (!session) return reply({});
  const query=table().select('alias,account,message_id,expires').eq('session_hash',digest(session)).is('revoked',null).gt('expires',now());
  const row=await result((reader?query.not('account','is',null):query.eq('alias',address)).maybeSingle());
  if (!row) return reply({},'');
  if (action==='end') {
    await result(table().update({revoked:now(),session_hash:null}).eq('session_hash',digest(session)));
    return reply({},'');
  }
  const db=scopedDb();
  let target=row.alias,message=null;
  if (reader) {
    const account=await result(db.from('app_outlook').select('address').eq('id',row.account).maybeSingle());
    if (!account) throw invalid();
    target=account.address;
    if (row.message_id) message=await result(db.from('app_outlook_logs').select('sender,subject,received,content').eq('account',row.account).eq('id',row.message_id).maybeSingle());
  } else {
    const live=await result(db.from('app_aliases').select('address').eq('active',true).eq('token_required',true).eq('address',target).maybeSingle());
    if (!live) throw invalid();
    if (row.message_id) message=await result(db.from('app_messages').select('sender:from_email,subject,received:created_at,content:body_text').eq('protected',true).eq('alias',target).eq('id',row.message_id).maybeSingle());
  }
  if (row.message_id&&!message) throw invalid();
  return reply({address:target,expires:row.expires,message});
}
