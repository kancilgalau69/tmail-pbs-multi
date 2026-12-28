import {useState} from 'react';
import {rupiah} from '@/lib/billing';
import {useConfirm} from '../Feedback';

function Tier({offer,plan,busy,save}) {
  const ask=useConfirm();
  const [edit,setEdit]=useState(false);
  const [draft,setDraft]=useState({...offer,tokens:plan.mail_tokens,reader:plan.outlook});
  const [promo,setPromo]=useState(!!offer.normal_amount);
  const [saved,setSaved]=useState(false);
  const check=(key,label)=><label className="d-block my-2"><input className="form-check-input me-2" type="checkbox" checked={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.checked})}/>{label}</label>;
  const number=(key,label,max,min=1)=><label className="d-block mb-2">{label}<input className="form-control mt-1" type="number" required min={min} max={max} value={draft[key]??''} onChange={e=>setDraft({...draft,[key]:e.target.value?e.target.valueAsNumber:null})}/></label>;
  async function submit(e) {
    e.preventDefault();
    if (!await ask({title:`Simpan perubahan ${offer.title}?`,detail:'Perubahan fitur berlaku untuk semua pelanggan paket ini. Penurunan batas dapat mencabut token dan menghentikan sinkronisasi akun berlebih.',action:'Simpan perubahan'})) return;
    if (await save({...draft,normal_amount:promo?draft.normal_amount:null})) {
      setEdit(false);
      setSaved(true);
    }
  }
  return <article className="tm-card p-3 p-lg-4">
    <div className="d-flex justify-content-between align-items-center"><h2 className="h4 fw-bold">{offer.title}</h2><span className={'tm-state '+(offer.active?'':'paused')}>{offer.active?'Dijual':'Disembunyikan'}</span></div>
    {offer.normal_amount&&<del className="text-muted">{rupiah(offer.normal_amount)}</del>}
    <p><strong className="fs-5">{rupiah(offer.amount)}</strong> / bulan</p>
    {edit?<form onSubmit={submit}><fieldset disabled={busy}>
      {check('active','Tampilkan di katalog')}
      {number('amount',promo?'Harga promo (Rp)':'Harga bulanan (Rp)',promo&&draft.normal_amount?draft.normal_amount-1:10000000,1000)}
      <label><input className="form-check-input me-2" type="checkbox" checked={promo} onChange={e=>setPromo(e.target.checked)}/>Gunakan harga promo</label>
      {promo&&number('normal_amount','Harga normal yang dicoret (Rp)',10000000,1001)}
      <hr/><b>TMail reguler</b>
      {number('domainLimit','Batas domain',100)}
      {check('partnerApi','API Partner')}
      {check('tokens','Token TMail')}
      {check('reader','Outlook Reader')}
      {draft.reader&&number('accountLimit','Akun Outlook per website',500)}
      {(draft.reader||draft.tokens)&&number('tokenLimit','Token menunggu per akun atau alias',100000)}
      <div className="d-flex gap-2 flex-wrap mt-3"><button className="tm-primary">Simpan paket</button><button className="tm-secondary" type="button" onClick={()=>setEdit(false)}>Batal</button></div>
    </fieldset></form>:<>
      <ul className="list-unstyled lh-lg">
        <li>TMail reguler · {plan.domain_limit} domain</li>
        <li>{plan.partner_api?'Dengan':'Tanpa'} API Partner</li>
        <li>{plan.mail_tokens?`Token TMail · ${plan.token_limit} per alias`:'Tanpa Token TMail'}</li>
        <li>{plan.outlook?`Outlook Reader · ${plan.account_limit} akun`:'Tanpa Outlook Reader'}</li>
        {plan.outlook&&<li>{plan.token_limit} token per akun Outlook</li>}
      </ul>
      <button className="tm-secondary" disabled={busy} onClick={()=>{setDraft({...offer,tokens:plan.mail_tokens,reader:plan.outlook});setPromo(!!offer.normal_amount);setEdit(true);setSaved(false);}}>Atur {offer.title}</button>
      {saved&&<p role="status">Paket tersimpan.</p>}
    </>}
  </article>;
}

export default function Packages({plans,switches,action,offers,busy,save}) {
  const ask=useConfirm();
  return <div className="d-grid gap-3">
    <section className="tm-card p-3"><h2 className="h5 fw-bold">Akses seluruh platform</h2>
      <p>Sakelar ini berlaku untuk semua paket. Mematikan fitur mencabut token terkait. Alias yang dilindungi tetap terkunci.</p>
      <div className="d-flex flex-wrap gap-2">{[['mail_tokens','Token TMail'],['outlook','Outlook Reader']].map(([key,title])=>
        <button key={key} className="tm-secondary" disabled={busy} aria-pressed={switches[key]} onClick={async()=>{
          const label=switches[key]?'Nonaktifkan':'Aktifkan';
          if (await ask({title:`${label} ${title}?`,detail:switches[key]?'Fitur akan dinonaktifkan di seluruh platform. Semua token terkait akan dicabut.':'Fitur akan tersedia untuk semua website yang paketnya mendukung fitur ini.',action:label,danger:switches[key]})) action('save-switches',{...switches,[key]:!switches[key]});
        }}>{title}: {switches[key]?'Aktif':'Nonaktif'}</button>)}</div>
    </section>
    <div className="row g-3">{offers.map(offer=><div className="col-12 col-md-6 col-xl-4" key={offer.id}>
      <Tier {...{offer,busy,save}} plan={plans.find(p=>p.code===offer.plan)}/>
    </div>)}</div>
  </div>;
}
