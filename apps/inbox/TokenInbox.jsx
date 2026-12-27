"use client";
import {useCallback,useEffect,useState,useRef} from 'react';

export default function TokenInbox({reader=false,alias=''}) {
  const [state,setState]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [tick,setTick]=useState(0);
  const timer=useRef(null);
  const request=useCallback(async (action,token)=>{
    const res=await fetch('/api/mailbox',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({reader,alias,action,token})});
    const data=await res.json();
    if (!res.ok) throw new Error(data.error||'Sesi tidak tersedia.');
    return data;
  },[reader,alias]);
  useEffect(()=>{
    let live=true;
    async function check() {
      try {
        const data=await request('read');
        if (!live) return;
        setState(data);setError('');
        if (data.address) timer.current=setTimeout(check,data.message?15000:5000);
      } catch(e) {
        if (live) {setState({});setError(e.message);}
      }
    }
    check();
    return ()=>{live=false;clearTimeout(timer.current);};
  },[request,tick]);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);setError('');clearTimeout(timer.current);
    try {
      const token=new FormData(event.currentTarget).get('token');
      await request(state?.address?'end':'activate',token?.trim());
      setState(null);setTick(n=>n+1);
    } catch(e) {setError(e.message);}
    finally {setBusy(false);}
  }
  const message=state?.message;
  return <section className="tm-card p-3 p-md-4 my-3 text-break" style={{background:'var(--bs-body-bg)',color:'var(--bs-body-color)'}}>
    {error && <p role="alert" className="alert alert-warning">{error}</p>}
    {!state?<p role="status">Memeriksa sesi…</p>:!state.address?<form onSubmit={submit}>
      <h2 className="h5 fw-bold">Masukkan token</h2><p>{alias||'Gunakan token dari pengelola website.'} Satu token membuka satu pesan baru sesuai urutan aktivasi. Sesi berlaku 30 menit.</p>
      <label className="w-100">Token akses<input className="form-control my-2" type="password" autoComplete="off" required name="token" maxLength={64}/></label>
      <button disabled={busy} className="tm-primary">Gunakan token</button>
    </form>:<form onSubmit={submit}>
      <small>Alamat penerima</small><h2 className="h5 fw-bold">{state.address}</h2>
      <button type="button" className="tm-secondary" onClick={()=>navigator.clipboard.writeText(state.address)}>Salin alamat</button>
      <hr/>{message?<article><h3 className="h5">{message.subject||'(Tanpa subjek)'}</h3>
        <p>{message.sender} · {new Date(message.received).toLocaleString('id-ID')}</p>
        <div style={{whiteSpace:'pre-wrap',maxHeight:'55vh',overflow:'auto'}}>{message.content}</div></article>:
        <p role="status"><i className="spinner-border spinner-border-sm me-2"/>Menunggu satu pesan baru…</p>}
      <p className="small mt-3">Sesi berakhir pukul {new Date(state.expires).toLocaleTimeString('id-ID')}. Token tidak dapat dipakai kembali.</p>
      <button className="tm-secondary" disabled={busy}>Akhiri sesi</button>
    </form>}
  </section>;
}
