import { useState } from 'react';
import { rupiah } from '@/lib/billing';

const blank={name:'',months:'',amount:'',active:true,revision:0};

export default function Packages({offers,busy,save,plans,switches,action}) {
  const [draft,setDraft]=useState(null);
  const [notice,setNotice]=useState('');
  const count=offers.filter(p=>p.active).length;
  const lastActive=draft?.active && count===1 && offers.some(p=>p.active && p.plan===draft.plan && p.months===draft.months);
  function edit(item) {
    setNotice('');
    setDraft(item);
  }
  async function submit(event) {
    event.preventDefault();
    const item={...draft,months:Number(draft.months),amount:Number(draft.amount),name:draft.name.trim()};
    if (!item.name) return setNotice('Nama paket wajib diisi.');
    if (!item.revision && offers.some(p=>p.plan===item.plan && p.months===item.months)) return setNotice('Durasi sudah ada. Gunakan tombol Edit pada paket tersebut.');
    setNotice('');
    if (await save(item)) {
      setDraft(null);
      setNotice(`Paket ${item.name} berhasil disimpan.`);
    }
  }
  return <><Features {...{plans,switches,action,busy}}/><section className="tm-card p-3 p-md-4" aria-busy={busy}>
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h2 className="h5 fw-bold mb-0">Durasi & harga <span className="badge text-bg-light">{count} aktif</span></h2>
      {!draft && <button className="tm-primary" disabled={busy} onClick={()=>edit({...blank,plan:'pro'})}><i className="bi bi-plus-lg"/>Tambah paket</button>}
    </div>
    <p>Harga berlaku untuk seluruh durasi. Perubahan hanya berlaku untuk tagihan baru. Pelanggan yang sudah berlangganan tetap memiliki sisa masa aktifnya.</p>
    {notice && <div role="status" className="alert alert-info">{notice}</div>}
    {draft && <form onSubmit={submit} className="border rounded-3 p-3 mb-3" style={{background:'var(--mint)'}}>
      <h3 className="h6 fw-bold">{draft.revision?'Edit paket':'Tambah paket'}</h3>
      <label className="mb-3">Jenis paket<select className="form-select" disabled={!!draft.revision||busy} value={draft.plan} onChange={e=>setDraft({...draft,plan:e.target.value})}>{plans.filter(p=>p.code!=='free').map(p=><option key={p.code} value={p.code}>{p.title}</option>)}</select></label>
      <fieldset disabled={busy} className="row g-3">
        <label className="col-md-5">Nama paket
          <input className="form-control mt-1" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} placeholder="Contoh: Tahunan" required maxLength={48}/></label>
        <label className="col-md-3">Durasi (bulan)
          <input className="form-control mt-1" type="number" min="1" max="36" required disabled={!!draft.revision} value={draft.months} onChange={e=>setDraft({...draft,months:e.target.value})}/></label>
        <label className="col-md-4">Harga total (Rp)
          <input className="form-control mt-1" type="number" min="1000" max="10000000" required value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
        <div className="col-12"><label className="d-flex gap-2 align-items-center"><input className="form-check-input m-0" type="checkbox" checked={draft.active} disabled={lastActive} onChange={e=>setDraft({...draft,active:e.target.checked})}/>Tampilkan untuk pelanggan</label>
          <small>{lastActive?'Minimal satu paket harus aktif.':'Untuk mengganti durasi, buat paket baru dan nonaktifkan paket lama.'}</small></div>
        <div className="col-12 d-flex flex-wrap align-items-center gap-2">
          <button className="tm-primary">{busy?'Menyimpan…':'Simpan paket'}</button>
          <button type="button" className="tm-secondary" onClick={()=>edit(null)}>Batal</button>
          {draft.amount && draft.months && <strong className="ms-md-auto">{rupiah(draft.amount)} / {draft.months} bulan</strong>}
        </div>
      </fieldset>
    </form>}
    {offers.map(p=><article key={p.id} className="d-flex flex-wrap gap-3 align-items-center border-top py-3">
      <div className="flex-grow-1 text-break" style={{flexBasis:180}}><strong>{p.title} · {p.name}</strong><div>{p.months} bulan</div></div>
      <strong style={{minWidth:120}}>{rupiah(p.amount)}</strong>
      <span className={'tm-state '+(p.active?'':'paused')}>{p.active?'Aktif':'Nonaktif'}</span>
      <button className="tm-secondary" disabled={busy||!!draft} aria-label={`Edit ${p.name}`} onClick={()=>edit(p)}><i className="bi bi-pencil"/>Edit</button>
    </article>)}
  </section></>;
}


function Features({plans,switches,action,busy}) {
  const [draft,setDraft]=useState(null);
  const global=draft?.singleton===true;
  const add={revision:0,title:'',token_limit:100,account_limit:5,mail_tokens:false,outlook:false};
  return <section className="tm-card p-3 p-md-4 mb-3">
    <h2 className="h5 fw-bold">Fitur seluruh platform</h2>
    <p>Mematikan fitur menghentikan akses dan mencabut token terkait di semua website. Alias tetap terkunci dan riwayat tetap tersimpan.</p>
    <div className="d-flex flex-wrap gap-2 mb-4">
      <span className="tm-state">Token TMail: {switches.mail_tokens?'Aktif':'Mati'}</span>
      <span className="tm-state">Outlook Reader: {switches.outlook?'Aktif':'Mati'}</span>
      <button className="tm-secondary" disabled={busy} onClick={()=>setDraft(switches)}>Atur sakelar global</button>
    </div>
    <div className="d-flex justify-content-between align-items-center gap-2"><h2 className="h5 fw-bold">Jenis paket</h2>
      <button className="tm-secondary" disabled={busy} onClick={()=>setDraft(add)}>Jenis baru</button></div>
    <p>Fitur perlu aktif di platform dan paket. Perubahan hak berlaku langsung. Batas token dihitung bersama untuk dua layanan per website.</p>
    {draft && <form className="border rounded-3 p-3 mb-3" onSubmit={async event=>{
      event.preventDefault();
      if (window.confirm('Terapkan perubahan fitur sekarang? Sesi fitur yang dinonaktifkan akan berakhir.') && await action(global?'save-switches':'save-plan',draft)) setDraft(null);
    }}><fieldset className="row g-3" disabled={busy}>
      <legend className="h6">{global?'Sakelar global':draft.revision?'Edit jenis paket':'Jenis paket baru'}</legend>
      {!global && <><label className="col-md-4">Nama paket<input required maxLength={32} className="form-control" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      {[['token_limit','Token aktif',100000],['account_limit','Akun Outlook',500]].map(([key,label,max])=><label className="col-md-4" key={key}>{label}<input required min={1} max={max} type="number" className="form-control" value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}/></label>)}</>}
      {[['mail_tokens','Token TMail'],['outlook','Outlook Reader']].map(([key,label])=><label key={key} className="col-sm-6"><input type="checkbox" className="form-check-input me-2" checked={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.checked})}/>{label}</label>)}
      <div className="d-flex gap-2"><button className="tm-primary">Simpan fitur</button><button type="button" className="tm-secondary" onClick={()=>setDraft(null)}>Batal</button></div>
    </fieldset></form>}
    {plans.map(plan=><div key={plan.code} className="d-flex align-items-center gap-2 flex-wrap py-2 border-top"><div className="flex-grow-1"><b>{plan.title}</b><div>{[plan.mail_tokens&&'Token TMail',plan.outlook&&`Outlook Reader (${plan.account_limit} akun)`].filter(Boolean).join(' · ')||'Fitur dasar'} · Batas {plan.token_limit} token</div></div><button className="tm-secondary" disabled={busy} onClick={()=>setDraft(plan)}>Atur fitur</button></div>)}
  </section>;
}
