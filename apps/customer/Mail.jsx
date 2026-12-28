import {useCallback,useEffect,useState} from 'react';
import {useConfirm} from '../Feedback';

const timestamp=value=>new Date(value).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'});

function SyncStatus({account}) {
  return <div className="small my-2">
    <strong>{account.app_outlook_logs?.[0]?.count??0} pesan</strong> · {account.synced_at?`Terakhir disinkronkan ${timestamp(account.synced_at)}`:'Menunggu sinkronisasi pertama'}
    {account.sync_error&&<div className="text-danger">{account.sync_error}</div>}
  </div>;
}

function History({account,accounts,call}) {
  const [page,setPage]=useState(null);
  const [detail,setDetail]=useState(null);
  const [offset,setOffset]=useState(0);
  const [reload,setReload]=useState(0);
  const id=account?.id;
  const selected=detail?.id;
  const source=detail?.account;
  useEffect(()=>{
    let live=true;
    if (selected) return;
    async function load() {
      if (document.hidden) return;
      const data=await call('history',{id,offset});
      if (live) setPage(data||{failed:true});
    }
    load();
    const timer=offset?null:setInterval(load,30000);
    document.addEventListener('visibilitychange',load);
    return ()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',load);};
  },[id,offset,call,reload,selected,account?.synced_at]);
  useEffect(()=>{
    if (!selected) return;
    let live=true;
    call('history',{id:source,message:selected}).then(data=>{if(live)setDetail(data?{...data,id:selected,account:source,loaded:true}:null);});
    return ()=>{live=false;};
  },[source,selected,call]);
  const address=key=>accounts.find(a=>a.id===key)?.address;
  function move(to) { setPage(null);setOffset(to); }
  return <section className="tm-card p-3">
    {detail?<><button className="tm-secondary" onClick={()=>setDetail(null)}>← Kembali ke daftar</button>
      {!detail.loaded?<p role="status">Membuka pesan…</p>:<>
        <h2 className="h5 fw-bold mt-3">{detail.subject||'(Tanpa subjek)'}</h2>
        <p>Dari: {detail.sender||'Tidak diketahui'}<br/>Kepada: {address(source)}<br/>{timestamp(detail.received)}</p>
        <div className="border-top pt-3" style={{whiteSpace:'pre-wrap'}}>{detail.content||'(Pesan tanpa teks)'}</div></>}</>:<>
      <div className="d-flex flex-wrap justify-content-between gap-2 align-items-center">
        <h2 className="h5 fw-bold m-0">{account?.address||'Semua akun Outlook'}</h2>
        <button className="tm-secondary" onClick={()=>{move(0);setReload(n=>n+1);}}>Muat ulang</button>
      </div>
      <p className="small mt-2">Semua pesan Inbox, termasuk yang tidak lolos filter token. Pesan terbaru tampil paling atas.</p>
      {!page?<p role="status">Memuat pesan…</p>:page.failed?<p>Pesan gagal dimuat. Coba muat ulang.</p>:<>
        {page.messages.map(m=><button key={m.account+':'+m.id} className="btn text-start w-100 border-top py-3 px-0 text-break" onClick={()=>setDetail({id:m.id,account:m.account})}>
          <span className="d-flex flex-wrap justify-content-between gap-1 small"><strong>{m.sender||'Pengirim tidak diketahui'}</strong><time>{timestamp(m.received)}</time></span>
          {!account&&<small className="d-block text-success">Ke: {address(m.account)}</small>}
          <span>{m.subject||'(Tanpa subjek)'}</span></button>)}
        {!page.messages.length&&<p className="text-center py-4">{account&&!account.synced_at?'Sinkronisasi pertama belum selesai.':'Belum ada pesan di Inbox.'}</p>}
        {(offset>0||page.more)&&<div className="d-flex flex-wrap gap-2 align-items-center mt-3">
          <button className="tm-secondary" disabled={!offset} onClick={()=>move(offset-25)}>Sebelumnya</button>
          Halaman {1+offset/25}
          <button className="tm-secondary" disabled={!page.more} onClick={()=>move(offset+25)}>Berikutnya</button></div>}
      </>}
    </>}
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

function TokenPanel({address,account,enabled,quota,call}) {
  const ask=useConfirm();
  const [items,setItems]=useState(null);
  const [token,setToken]=useState('');
  const [feedback,setFeedback]=useState('');
  const [busy,setBusy]=useState(false);
  const path=account?'/outlook':`/${encodeURIComponent(address)}`;
  const link=token?new URL(path,location.origin).href:'';
  const refresh=useCallback(async ()=>{
    const data=await call('tokens',{account,alias:account?undefined:address});
    setItems(data?.items||false);
  },[call,account,address]);
  useEffect(()=>{
    const timer=setTimeout(refresh,0);
    return ()=>clearTimeout(timer);
  },[refresh]);
  async function change(action,id) {
    setBusy(true);setFeedback('');
    try {
      const response=await call(action,{id,account,alias:account?undefined:address});
      if (response?.token) setToken(response.token);
      if (action==='revoke'&&response?.ok) {
        const revoked=items?.find(t=>t.id===id);
        if (revoked&&token.endsWith(revoked.suffix)) setToken('');
        setFeedback('Token dicabut. Akses penerima berakhir.');
      }
      await refresh();
    } finally {setBusy(false);}
  }
  async function copy(value,message) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(message);
    } catch {setFeedback('Gagal menyalin otomatis. Pilih dan salin teks di atas.');}
  }
  return <fieldset disabled={busy} className="mt-3 p-3 rounded-3 border text-start" style={{minWidth:0,background:'var(--wash)'}}>
    <h3 className="h6 fw-bold">Token {account?'Outlook':'TMail'} · {address}</h3>
    <p className="mb-2">Bagikan tautan dan token secara pribadi. Penerima harus mengaktifkan token <strong>sebelum</strong> meminta email. Hanya satu pesan baru yang cocok dengan filter yang akan tampil, sesuai urutan aktivasi.</p>
      <p className="small">Aktifkan dalam 7 hari. Sesi berlaku 30 menit. Maksimal {quota} token menunggu per {account?'akun Outlook':'alias TMail'}.</p>
    {enabled&&!token&&<button className="tm-primary" onClick={()=>change('issue')}><i className="bi bi-key" aria-hidden="true"/>Buat token</button>}
    {token&&<div className="alert alert-info" role="status">
      <strong>Salin sekarang. Token hanya ditampilkan sekali.</strong>
      <div className="my-2">Tautan penerima: <a href={path} target="_blank" rel="noreferrer">{link}</a></div>
      <code className="d-block bg-white rounded p-2 text-break mb-2" style={{userSelect:'all'}}>{token}</code>
      <div className="d-flex flex-wrap gap-2">
        <button className="tm-primary" onClick={()=>copy(link,'Tautan disalin.')}>Salin tautan</button>
        <button className="tm-secondary" onClick={()=>copy(token,'Token disalin.')}>Salin token</button>
        <button className="tm-secondary" onClick={()=>{setToken('');setFeedback('');}}>Selesai</button>
      </div>
    </div>}
    {feedback&&<p className="mt-2" role="status">{feedback}</p>}
    <div className="d-flex flex-wrap justify-content-between align-items-center mt-3 mb-2 gap-2">
      <strong>Token yang belum kedaluwarsa</strong>
      <button className="tm-secondary" onClick={refresh}><i className="bi bi-arrow-clockwise" aria-hidden="true"/>Muat ulang</button>
    </div>
    {items===null&&<p role="status">Memuat token…</p>}
    {items===false&&<p>Daftar token tidak dapat dimuat. Pilih Muat ulang.</p>}
    {items?.length===0&&<p className="mb-0">Belum ada token aktif untuk alamat ini.</p>}
    {items&&items.map(t=><div className="border-top py-2 d-flex flex-wrap justify-content-between align-items-center gap-2" key={t.id}>
      <div><code>••••{t.suffix}</code> · {t.delivered?'Pesan diterima':t.activated?'Menunggu pesan':'Belum diaktifkan'}<br/><small>Berlaku hingga {timestamp(t.expires)}</small></div>
      <button className="btn btn-sm btn-outline-danger" onClick={async()=>{
        if (!await ask({title:'Cabut token?',detail:`Akses penerima token berakhiran ${t.suffix} akan langsung berakhir.`,action:'Cabut token',danger:true})) return;
        change('revoke',t.id);
      }}>Cabut token</button></div>)}
  </fieldset>;
}

export default function Mail({request,aliases,features,section,navigate,tokenAlias,selectAlias,configureAlias}) {
  const ask=useConfirm();
  const [accounts,setAccounts]=useState(null);
  const [expanded,setExpanded]=useState('');
  const [selected,setSelected]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const call=useCallback(async (action,input={})=>{
    try {
      return await request('/api/admin/mail',{method:'POST',body:JSON.stringify({action,...input})});
    } catch(e) {setError(e.message);return null;}
  },[request]);
  const refresh=useCallback(async ()=>{
    if (section==='mail') return;
    const readers=await call('accounts');
    if (readers) setAccounts(readers.accounts);
  },[call,section]);
  useEffect(()=>{
    const timer=setTimeout(refresh,0);
    const interval=section==='mail'?null:setInterval(()=>{if(!document.hidden) refresh();},30000);
    return ()=>{clearTimeout(timer);clearInterval(interval);};
  },[refresh,section]);
  async function run(action,input) {
    setBusy(true);setError('');setNotice('');
    try {
      const response=await call(action,input);
      if (response&&['sync','import'].includes(action)) {
        setNotice(!response.ok?'Sinkronisasi belum berhasil. Lihat status akun di bawah.':response.more?'Pesan dimuat bertahap. Sinkronisasi akan dilanjutkan otomatis.':'Sinkronisasi selesai.');
      }
      if (action==='filter'&&response?.ok) setNotice('Filter disimpan.');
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
    if (saved?.ok) setSelected('');
  }
  if (section!=='mail'&&!accounts) return error?<p className="alert alert-warning" role="alert">{error} <button className="tm-secondary" onClick={refresh}>Coba lagi</button></p>:<p role="status">Memuat akun…</p>;
  const account=accounts?.find(a=>a.id===selected)||accounts?.[0];
  function openInbox(id) {
    setSelected(id);setNotice('');setError('');navigate('reader-inbox');
  }
  function syncButton(a) {
    return a.enabled&&<button className="tm-secondary" onClick={()=>run('sync',{id:a.id})}><i className="bi bi-arrow-repeat"/>Sinkronkan sekarang</button>;
  }
  const chosen=aliases.find(a=>a.active!==false&&a.address===tokenAlias);
  const destination=chosen?.address||'';
  return <fieldset className="text-break" disabled={busy} style={{minWidth:0}}>
    {error&&<p className="alert alert-warning" role="alert">{error}</p>}
    {busy&&<p role="status">Memproses permintaan…</p>}
    {notice&&<p className="alert alert-info" role="status">{notice}</p>}
    {section==='mail'&&<section className="tm-card p-3 mb-3">
      <h2 className="h5 fw-bold">Akses satu pesan untuk alias TMail</h2>
      <p>Pilih alias, buat token, lalu bagikan tautan dan token ke penerima.</p>
      {!features?.mail_tokens&&<p className="alert alert-warning">Token TMail belum aktif. Periksa paket di menu Langganan atau hubungi super admin. Alias yang dilindungi tetap terkunci.</p>}
      <label className="w-100 fw-bold">1. Pilih alias TMail<select className="form-select my-2" value={destination} onChange={e=>selectAlias(e.target.value)}>
        <option value="">Pilih alamat email</option>
        {aliases.filter(a=>a.active!==false).map(a=><option key={a.address} value={a.address}>{a.address} ({a.tokenRequired?'Token TMail':a.hasPin?'PIN':'Terbuka'})</option>)}
      </select></label>
      {features?.mail_tokens&&<>
        <button className="tm-secondary" onClick={()=>configureAlias()}><i className="bi bi-plus-lg" aria-hidden="true"/>Buat alias dengan token</button>
        {chosen&&!chosen.tokenRequired&&<div className="mt-3 border-top pt-3"><p>Alias ini masih menggunakan akses {chosen.hasPin?'PIN':'terbuka'}. Periksa filter dan simpan perubahan ke mode token. {chosen.hasPin&&'PIN lama akan dihapus.'}</p>
          <button className="tm-primary" onClick={()=>configureAlias(chosen)}>Atur akses Token TMail</button></div>}
        {!chosen&&<p className="mt-3 mb-0">Belum ada alias? Buat alamat, pilih aturan email, lalu klik <strong>Simpan &amp; kelola token</strong>.</p>}
      </>}
      {chosen?.tokenRequired&&<><h3 className="h6 fw-bold mt-4">2. Buat dan bagikan token</h3>
        <TokenPanel key={chosen.address} address={chosen.address} enabled={features?.mail_tokens} quota={features?.token_limit} call={call}/></>}
    </section>}
    {section!=='mail'&&<nav className="d-flex flex-wrap gap-2 mb-3" aria-label="Outlook Reader">
      {[['reader','Akun'],['reader-inbox','Kotak Masuk'],['reader-log','Log Pesan']].map(([key,label])=><button key={key}
        className={`text-start justify-content-start ${section===key?'tm-primary':'tm-secondary'}`} aria-current={section===key?'page':undefined}
        onClick={()=>{setNotice('');setError('');navigate(key);}}>{label}</button>)}
    </nav>}
    {section==='reader'&&<section className="tm-card p-3">
      <h2 className="h5 fw-bold">Akun terhubung · {accounts.length}/{features?.account_limit}</h2>
      <p>Impor akun, periksa kotak masuk, lalu pilih <strong>Kelola token</strong> di alamat yang ingin dibagikan. Riwayat lengkap hanya bisa dibaca admin.</p>
      {features?.outlook?<details open={!accounts.length}><summary className="fw-bold">Impor atau perbarui akun</summary><form className="mt-2" onSubmit={importAccount} autoComplete="off">
        <label className="w-100">Impor akun Outlook atau Hotmail
          <input name="credential" className="form-control my-2" type="password" required autoComplete="off" maxLength={17000} aria-describedby="reader-format"/>
        </label>
        <p id="reader-format" className="small">Format: <code>email:password:refresh_token:client_id</code> atau gunakan pemisah <code>|</code>. Kolom password boleh kosong dan tidak dikirim ke server. Impor ulang alamat yang sama untuk memperbarui koneksi tanpa menghapus riwayat.</p>
        <button type="submit" className="tm-primary">Impor akun</button>
      </form></details>:<p>Outlook tidak aktif. Riwayat tetap bisa dibaca.</p>}
      {accounts.map(a=><div className="border-top mt-3 pt-3" key={a.id}><strong>{a.address}</strong>
        <SyncStatus account={a}/>
        <div className="d-flex flex-wrap gap-2">
        <button className="tm-secondary text-start" onClick={()=>openInbox(a.id)}><i className="bi bi-inbox" aria-hidden="true"/>Buka kotak masuk</button>
        {a.enabled?<button className="tm-primary" aria-expanded={expanded===a.id} onClick={()=>setExpanded(expanded===a.id?'':a.id)}><i className="bi bi-key" aria-hidden="true"/>{expanded===a.id?'Tutup panel token':'Kelola token'}</button>:<small>Riwayat saja · di luar akses paket</small>}
        {syncButton(a)}
        <button className="btn text-danger" onClick={async()=>{
          if (await ask({title:'Hapus akun Outlook?',detail:`Akun ${a.address}, semua token, dan riwayat pesannya akan dihapus dari website ini. Tindakan ini tidak dapat dibatalkan.`,action:'Hapus akun',danger:true})) run('remove',{id:a.id});
        }}>Hapus akun</button>
        </div>
        {a.enabled&&expanded===a.id&&<TokenPanel address={a.address} account={a.id} enabled={features?.outlook} quota={features?.token_limit} call={call}/>}
        <Filters account={a} save={filters=>run('filter',{id:a.id,filters})}/>
      </div>)}
    </section>}
    {section.startsWith('reader-')&&(!account?<section className="tm-card p-3"><p>Belum ada akun Outlook. Impor akun untuk mulai membaca pesan.</p>
      <button className="tm-primary" onClick={()=>navigate('reader')}>Kelola akun</button></section>:<>
      {section==='reader-inbox'&&<section className="tm-card p-3 mb-3">
        <label className="w-100 fw-bold">Pilih alamat email<select className="form-select mt-2" value={account.id} onChange={e=>openInbox(e.target.value)}>
          {accounts.map(a=><option key={a.id} value={a.id}>{a.address}</option>)}</select></label>
        <SyncStatus account={account}/>
        {syncButton(account)}
        {features?.outlook&&<small className="d-block mt-2">Pemeriksaan otomatis setiap menit, termasuk saat dashboard ditutup.</small>}
      </section>}
      <History key={section==='reader-log'?'all':account.id} account={section==='reader-log'?null:account} accounts={accounts} call={call}/>
    </>)}
  </fieldset>;
}
