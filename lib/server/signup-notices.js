import { request } from 'node:https';
import { dateWIB } from '../billing';
import { base, platform, result } from './platform';

function sendNotice(token,chat,notice) {
  const subdomain=/^[a-z][a-z0-9-]{1,28}[a-z0-9]$/.test(notice.slug) ? `${notice.slug}.${base}` : '—';
  const text=[
    'Pendaftar baru Emailqu.ID',
    `Email: ${notice.email}`,
    `Subdomain yang dipilih: ${subdomain}`,
    `Waktu daftar: ${dateWIB(notice.created_at)}`
  ].join('\n');
  const body=JSON.stringify({chat_id:chat,text,link_preview_options:{is_disabled:true},protect_content:true});

  // Telegram embeds credentials in the URL; keep it out of Next.js fetch tracing.
  return new Promise((resolve,reject)=>{
    const req=request({
      hostname:'api.telegram.org',path:`/bot${token}/sendMessage`,method:'POST',
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},
      signal:AbortSignal.timeout(4500)
    },async response=>{
      try {
        let data='';
        response.setEncoding('utf8');
        for await (const chunk of response) data+=chunk;
        resolve(response.statusCode===200 && JSON.parse(data).ok===true);
      } catch (error) {
        reject(error);
      }
    });
    req.on('error',reject);
    req.end(body);
  });
}

export async function notifySignups() {
  const token=process.env.NOTIFY_TELEGRAM_BOT_TOKEN?.trim();
  const chat=process.env.NOTIFY_TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return {sent:0,failed:0};

  const db=platform();
  const notices=await result(db.rpc('claim_signup_notices'));
  let sent=0;
  for (const notice of notices) {
    try {
      if (!await sendNotice(token,chat,notice)) continue;
      await result(db.from('signup_notices').delete().eq('user_id',notice.user_id).eq('retry_at',notice.retry_at));
      sent++;
    } catch {
      // Keep the notice queued for retry when its claim expires.
    }
  }
  return {sent,failed:notices.length-sent};
}
