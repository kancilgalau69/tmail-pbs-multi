import { useState } from 'react';
import { Workspace } from '../Workspace';
import {useConfirm} from '../Feedback';
import {dateWIB} from '@/lib/billing';
import {domainIssue,domainStages} from '@/lib/domain-status';
import Packages from './Packages';
import Payments from './Payments';

const menu=[
  {key:'sites',label:'Website',icon:'bi-window-stack',group:'Platform'},
  {key:'domains',label:'Domain',icon:'bi-globe2'},
  {key:'payments',label:'Pembayaran',icon:'bi-credit-card'},
  {key:'packages',label:'Paket & Harga',icon:'bi-tags'},
  {key:'history',label:'Riwayat aktivitas',icon:'bi-clock-history',group:'Pemantauan'}
];

export default function Console({sites,events,page,load,change,busy,error,session,logout,domain,payments,billingAction,paymentPage,loadPayments}) {
  const ask=useConfirm();
  const [section,setSection]=useState('sites');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('');
  const term=query.trim().toLowerCase();
  const active=s=>s.status==='active' && s.billing_status!=='expired' && (!s.periodEnd || Date.parse(s.periodEnd)>Date.now());
  const matchingSites=sites.filter(site=>!filter||site.status===filter||site.plan===filter);
  const matches=(...values)=>values.some(value=>value?.toLowerCase().includes(term));
  const visible=matchingSites.filter(site=>matches(`${site.slug}.${domain}`,site.email,...site.domains.map(d=>d.name)));
  const domains=matchingSites.flatMap(site=>site.domains.filter(d=>matches(d.name,site.slug,site.email)).map(d=>({...d,site})));
  const history=section==='history';
  const showSites=section==='sites';
  const invoices=section==='payments';
  const catalog=section==='packages';
  const metrics=[['Website','bi-window-stack',sites.length],['Bisa diakses','bi-check-circle',sites.filter(active).length],['Paket bulanan','bi-gem',sites.filter(s=>payments.packages.some(p=>p.plan===s.plan)).length],['Domain khusus','bi-globe2',sites.reduce((n,s)=>n+s.domains.length,0)]];
  return <Workspace admin items={menu} section={section} setSection={setSection} email={session.user.email} logout={logout} refresh={()=>load(page)} busy={busy}>
    <div className="tm-heading"><div><h1>{catalog?'Paket & Harga':invoices?'Pembayaran':history?'Riwayat aktivitas':showSites?'Website & Langganan':'Domain pelanggan'}</h1>
      <p>{catalog?'Atur jenis paket, fitur, dan harga untuk pelanggan baru dan perpanjangan.':invoices?'Temukan tagihan, verifikasi dana masuk, dan kelola metode pembayaran.':history?'Hingga 20 perubahan terakhir.':showSites?'Lihat status akses, akhir langganan, dan perpanjang paket pelanggan.':'Periksa progres aktivasi dan kendala DNS pelanggan.'}</p></div></div>
    {error && <div className="alert alert-warning" role="alert">{error}</div>}
    {catalog ? <Packages plans={payments.plans} switches={payments.switches} action={billingAction} offers={payments.packages} busy={busy} save={body=>billingAction('save-package',body)}/>:invoices ?
      <Payments {...{payments,busy,domain,paymentPage,loadPayments,billingAction}}/>:history ? <section className="tm-card">{events.length===0 && <p className="tm-empty">Belum ada perubahan.</p>}
      {events.map(e=><article className="tm-event" key={e.id}><i className="bi bi-clock-history"/><div><strong>{e.action==='manage'?'Perubahan website':e.action}</strong>
        <p>{sites.find(s=>s.id===e.tenant_id)?.slug||e.tenant_id||'Platform'} · {Object.entries(e.detail||{}).map(([k,v])=>`${k}: ${typeof v==='object'?JSON.stringify(v):v}`).join(' · ')}</p></div>
        <small>{new Date(e.created_at).toLocaleString('id-ID')}</small></article>)}
    </section>:<>
      {showSites && <div className="tm-metrics" aria-label="Ringkasan website di halaman ini">{metrics.map(([name,icon,total])=><article className="tm-card" key={name}><i className={`bi ${icon}`}/><span>{name}</span><strong>{total}</strong></article>)}</div>}
      <section className="tm-card tm-directory" aria-busy={busy}>
        <div className="tm-tools"><div className="tm-field"><i className="bi bi-search"/><input aria-label="Cari di halaman ini" type="search" placeholder="Cari website, email, atau domain" value={query} onChange={e=>setQuery(e.target.value)}/></div>
          <select className="form-select" aria-label="Filter website" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">Semua website</option><option value="active">Aktif</option><option value="suspended">Nonaktif</option>{payments.plans.map(p=><option key={p.code} value={p.code}>Paket {p.title}</option>)}
          </select></div>
        <p className="tm-scroll-hint">Geser tabel ke samping untuk melihat semua kolom.</p>
        <div className="table-responsive" tabIndex={0} role="region" aria-label={showSites?'Tabel website':'Tabel domain'}><table className="table align-middle mb-0"><thead><tr>{(showSites?['Website / Pemilik','Domain','Aktivitas','Status','Paket','Durasi']:['Domain','Website','Tahap','Keterangan']).map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{showSites?visible.map(s=><tr key={s.id}><td><a href={s.url} target="_blank" rel="noreferrer">{s.slug}.{domain} <i className="bi bi-arrow-up-right"/></a><small>{s.email}</small></td>
            <td>{s.domains.length?s.domains.map(d=><div key={d.name}>{d.name}<small>{d.last_error||d.step}</small></div>):'—'}</td>
            <td>{s.aliases} alias<small>{s.messages} pesan</small></td>
            <td><select className="form-select" aria-label={`Status ${s.slug}`} disabled={busy} value={s.status} onChange={e=>change(s,e.target.value,null)}><option value="active">Aktif</option><option value="suspended">Nonaktif</option></select></td>
            <td><select aria-label={`Paket ${s.slug}`} className="form-select" value={s.plan} disabled={busy} onChange={e=>change(s,null,e.target.value)}>
              {!payments.packages.some(p=>p.plan===s.plan)&&<option disabled value={s.plan}>{payments.plans.find(p=>p.code===s.plan)?.title}</option>}
              {payments.packages.map(p=><option key={p.plan} value={p.plan} disabled={!p.active}>{p.title}</option>)}</select></td>
            <td>{s.periodEnd?`${Date.parse(s.periodEnd)>Date.now()?'Hingga':'Berakhir'} ${dateWIB(s.periodEnd)}`:s.billing_status==='active'?'Tanpa batas':'Belum bayar'}
              {(s.periodEnd || s.billing_status==='expired') && <select className="form-select mt-2" value="" disabled={busy} aria-label={`Tambah masa aktif ${s.slug}`} onChange={async e=>{
                const {months,plan,title}=payments.packages.find(p=>p.id===Number(e.target.value));
                if (await ask({title:'Tambah masa aktif?',detail:`Paket ${title} untuk ${s.slug}.${domain} akan diperpanjang ${months} bulan secara manual tanpa transaksi QRIS.`,action:'Tambah masa aktif'})) billingAction('grant',{id:s.id,months,plan});
              }}><option value="" disabled>Tambah 1 bulan</option>{payments.packages.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.title} · 1 bulan</option>)}</select>}
            </td>
          </tr>):domains.map(d=>{
            const issue=domainIssue(d);
            const recoverable=d.step==='zone' && d.verified_at && ['zone_review','zone_conflict'].includes(issue?.code);
            return <tr key={`${d.site.id}:${d.name}`}><td>{d.name}</td><td><a href={d.site.url}>{d.site.slug}</a></td><td>{domainStages[d.step]||d.step}</td><td>
              {issue ? <><strong>{issue.title}</strong><small>{issue.next}</small></> : '—'}
              {recoverable && <button type="button" className="tm-secondary mt-2" disabled={busy||!active(d.site)} onClick={async()=>{
                if (!await ask({title:'Pulihkan zona Cloudflare?',action:'Pulihkan zona',detail:`Emailqu.ID akan memverifikasi TXT ${d.name} lagi dan memeriksa konfigurasi. Jika aman, zona akan ditautkan ke ${d.site.slug}.${domain} dan konfigurasi lama milik Emailqu.ID akan disiapkan ulang.`})) return;
                await billingAction('recover-domain',{id:d.site.id,name:d.name});
              }}>Pulihkan zona</button>}
            </td></tr>;
          })}</tbody>
        </table></div>
        {!(showSites?visible:domains).length && <div className="tm-empty"><i className="bi bi-search"/> Tidak ada {showSites?'website':'domain'} yang cocok di halaman ini.</div>}
        <div className="tm-pages"><span>Halaman {page+1} · {sites.length} website</span>
          <button aria-label="Halaman sebelumnya" className="tm-secondary" disabled={!page||busy} onClick={()=>load(page-1)}><i className="bi bi-chevron-left"/></button>
          <button aria-label="Halaman berikutnya" className="tm-secondary" disabled={busy||sites.length<50} onClick={()=>load(page+1)}><i className="bi bi-chevron-right"/></button>
        </div>
      </section>
    </>}
  </Workspace>;
}
