import {useCallback,useEffect,useState} from 'react';

function History({account,call}) {
  const [rows,setRows]=useState([]);
  const [detail,setDetail]=useState(null);
  const [offset,setOffset]=useState(0);
  useEffect(()=>{
    let live=true;
    call('history',{id:account.id,offset}).then(data=>{if(live&&data)setRows(data.messages);});
    return ()=>{live=false;};
  },[account.id,offset,call]);
  return <section className="border rounded p-3 my-2 text-break">
    <h3 className="h6">Riwayat lengkap · {account.address}</h3>
    {detail?<><button className="tm-secondary" onClick={()=>setDetail(null)}>Kembali</button>
      <h4 className="h6 mt-3">{detail.subject}</h4><p>{detail.sender} · {new Date(detail.received).toLocaleString('id-ID')}</p>
      <div style={{whiteSpace:'pre-wrap'}}>{detail.content}</div></>:<>
      {rows.map(m=><button key={m.id} className="btn text-start w-100 border-bottom" onClick={async()=>setDetail(await call('history',{id:account.id,message:m.id}))}>
        <small>{new Date(m.received).toLocaleString('id-ID')} · {m.sender}</small><br/>{m.subject||'(Tanpa subjek)'}</button>)}
      {!rows.length&&<p>Belum ada pesan.</p>}
      <button className="tm-secondary" disabled={!offset} onClick={()=>setOffset(offset-25)}>Sebelumnya</button>
      <button className="tm-secondary" disabled={rows.length<25} onClick={()=>setOffset(offset+25)}>Berikutnya</button></>}
  </section>;
}

function Filters({account,save}) {
  const [rules,setRules]=useState(account.filters);
  return <details className="py-2"><summary>Filter pengiriman publik ({account.filters.length})</summary>
    <p>Tanpa aturan, semua pesan baru memenuhi syarat. Satu aturan harus cocok di semua kolom yang diisi. Riwayat admin tetap lengkap.</p>
    {rules.map((rule,index)=><div className="row g-2 mb-2" key={index}>
      {Object.entries({sender:'Pengirim',subject:'Subjek',body:'Isi pesan'}).map(([key,label])=><label key={key} className="col-md-3">{label}
        <input className="form-control" maxLength={200} value={rule[key]||''} onChange={e=>setRules(rules.map((item,i)=>i===index?{...item,[key]:e.target.value}:item))}/></label>)}
      <button className="btn text-danger col-md-3" onClick={()=>setRules(rules.filter((_,i)=>i!==index))}>Hapus aturan</button>
    </div>)}
    <button className="tm-secondary" disabled={rules.length>=20} onClick={()=>setRules([...rules,{}])}>Tambah aturan</button>
    <button className="tm-primary" onClick={()=>save(rules)}>Simpan filter</button>
  </details>;
}

export default function Mail({request,aliases,features}) {
  const [items,setItems]=useState([]);
  const [accounts,setAccounts]=useState([]);
  const [token,setToken]=useState('');
  const [target,setTarget]=useState('');
  const [history,setHistory]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const call=useCallback(async (action,input={})=>{
    try {
      return await request('/api/admin/mail',{method:'POST',body:JSON.stringify({action,...input})});
    } catch(e) {setError(e.message);return null;}
  },[request]);
  const refresh=useCallback(async ()=>{
    const [list,readers]=await Promise.all([call('tokens'),call('accounts')]);
    if (list) setItems(list.items);
    if (readers) setAccounts(readers.accounts);
  },[call]);
  useEffect(()=>{
    const timer=setTimeout(refresh,0);
    return ()=>clearTimeout(timer);
  },[refresh]);
  async function run(action,input) {
    setBusy(true);setError('');setToken('');
    try {
      const response=await call(action,input);
      if (response?.token) setToken(response.token);
      await refresh();
      return response;
    } finally {setBusy(false);}
  }
  async function importAccount(event) {
    event.preventDefault();
    const input=event.currentTarget.elements.credential;
    const line=input.value.trim();
    const parts=line.split(line.includes('|')?'|':':');
    if (parts.length!==4) return setError('Gunakan format email:password:refresh_token:client_id atau pemisah |.');
    const [address,,refreshToken,clientId]=parts.map(value=>value.trim());
    input.value='';
    const saved=await run('import',{address,refreshToken,clientId});
    if (saved?.ok) setError('');
  }
  const destinations=aliases.filter(a=>a.active&&a.tokenRequired);
  return <fieldset className="text-break" disabled={busy} style={{minWidth:0}}>
    {error&&<p className="alert alert-warning" role="alert">{error}</p>}
    <section className="tm-card p-3 mb-3">
      <h2 className="h5 fw-bold">Token sekali pakai</h2>
      <p>Token berlaku 7 hari sebelum aktivasi. Sesi berlangsung 30 menit dan hanya menerima satu pesan baru. Batas bersama: {features?.token_limit} token menunggu.</p>
      {!features?.mail_tokens&&!features?.outlook&&<p>Kedua layanan token sedang tidak aktif. Konfigurasi dan riwayat Anda tetap tersedia.</p>}
      <label className="w-100">Penerima<select className="form-select mb-2" value={target} onChange={e=>{setTarget(e.target.value);setToken('');}}>
        <option value="">Pilih alias mode token atau akun Outlook</option>
        {features?.mail_tokens&&destinations.map(a=><option key={a.address} value={a.address}>TMail · {a.address}</option>)}
        {features?.outlook&&accounts.map(a=><option key={a.id} value={a.id}>Outlook · {a.address}</option>)}
      </select></label>
      <button className="tm-primary" disabled={!target} onClick={()=>run('issue',target.includes('@')?{alias:target}:{account:target})}>Buat token</button>
      <button className="tm-secondary ms-2" onClick={()=>run('tokens')}>Muat ulang</button>
      {token&&<div className="alert alert-info mt-2">Salin sekarang, token hanya ditampilkan sekali.<code className="d-block text-break my-2">{token}</code>
        <button className="tm-secondary" onClick={()=>navigator.clipboard.writeText(token)}>Salin token</button> <button className="tm-secondary" onClick={()=>setToken('')}>Tutup</button></div>}
      {items.map(t=><div className="border-top py-2 d-flex flex-wrap justify-content-between gap-2" key={t.id}>
        <div>••••{t.suffix} · {t.alias||accounts.find(a=>a.id===t.account)?.address}<br/><small>{t.delivered?'Pesan diterima':t.activated?'Menunggu pesan':'Belum dipakai'} · sampai {new Date(t.expires).toLocaleString('id-ID')}</small></div>
        <button className="btn btn-outline-danger" onClick={()=>run('revoke',{id:t.id})}>Cabut</button></div>)}
    </section>
    <section className="tm-card p-3">
      <h2 className="h5 fw-bold">Outlook Reader · {accounts.length}/{features?.account_limit}</h2>
      {features?.outlook?<form onSubmit={importAccount} autoComplete="off">
        <label className="w-100">Impor akun Outlook atau Hotmail
          <input name="credential" className="form-control my-2" type="password" required autoComplete="off" maxLength={17000} aria-describedby="reader-format"/>
        </label>
        <p id="reader-format" className="small">Format: <code>email:password:refresh_token:client_id</code> atau gunakan pemisah <code>|</code>. Kolom password boleh kosong dan tidak dikirim ke server. Impor ulang alamat yang sama untuk memperbarui koneksi tanpa menghapus riwayat.</p>
        <button type="submit" className="tm-primary">Impor akun</button>
      </form>:<p>Akses publik Outlook tidak aktif.</p>}
      {accounts.map(a=><div className="border-top mt-3 pt-3" key={a.id}><strong>{a.address}</strong>
        <p>{a.sync_error|| (a.synced_at?`Sinkronisasi terakhir: ${new Date(a.synced_at).toLocaleString('id-ID')}`:'Menunggu sinkronisasi')}</p>
        <button className="tm-secondary" onClick={()=>setHistory(history===a.id?'':a.id)}>Riwayat pesan</button>
        <button className="btn text-danger" onClick={()=>confirm('Hapus akun, token, dan seluruh riwayat akun ini?')&&run('remove',{id:a.id})}>Hapus akun</button>
        <Filters account={a} save={filters=>run('filter',{id:a.id,filters})}/>
        {history===a.id&&<History account={a} call={call}/>}
      </div>)}
    </section>
  </fieldset>;
}
