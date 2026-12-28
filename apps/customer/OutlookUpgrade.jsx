import {useEffect,useState} from 'react';
import {rupiah} from '@/lib/billing';

export default function OutlookUpgrade({request,upgrade}) {
  const [billing,setBilling]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    request('/api/platform/billing',{signal:controller.signal}).then(data=>{
      if (!controller.signal.aborted) setBilling(data);
    }).catch(()=>{
      if (!controller.signal.aborted) setError('Pilihan upgrade belum dapat dimuat.');
    });
    return ()=>controller.abort();
  },[request]);

  const offers=billing?.packages.filter(p=>p.reader && ['premium','platinum'].includes(p.plan));
  const pending=billing?.invoices.some(row=>row.state==='pending');
  let message=error;
  if (pending) message='Ada tagihan yang belum selesai. Periksa tagihan sebelum mengganti paket.';
  else if (billing&&!offers.length) message='Paket dengan Outlook Reader sedang tidak tersedia.';
  else if (billing&&!billing.subscription.period_end) message='Hubungi super admin untuk mengubah paket tanpa batas waktu.';
  return <section className="tm-card p-3 p-md-4" aria-labelledby="outlook-upgrade">
    <div className="d-flex align-items-center gap-2 mb-3">
      <i className="bi bi-microsoft fs-4" aria-hidden="true"/>
      <strong className="tm-state">Paket Anda: Pro</strong>
    </div>
    <h2 id="outlook-upgrade" className="h4 fw-bold">Outlook Reader belum termasuk dalam paket Pro</h2>
    <p>Hubungkan akun Outlook atau Hotmail untuk menyinkronkan pesan otomatis, membaca kotak masuk per akun, dan menelusuri log pesan. Satu token memberi penerima akses ke satu pesan baru tanpa membuka riwayat Anda.</p>
    {!billing&&!error&&<p role="status">Memuat pilihan upgrade…</p>}
    {message?<>
      <p role="status">{message}</p>
      <button className="tm-secondary" onClick={()=>upgrade(null)}>Buka Langganan</button>
    </>:billing&&<>
        <p className="fw-bold">Pilih paket untuk mengaktifkan Outlook Reader.</p>
        <div className="row g-3">{offers.map(p=><div key={p.id} className="col-12 col-lg-6">
          <div className="border rounded-3 p-3 h-100 d-flex flex-column align-items-start">
            <h3 className="h5 fw-bold">{p.title}</h3>
            <p>{p.normal_amount&&<del className="me-2">{rupiah(p.normal_amount)}</del>}<strong>{rupiah(p.amount)}</strong> / bulan</p>
            <p>{p.accountLimit} akun Outlook · {p.tokenLimit} token menunggu per akun</p>
            <button className="tm-primary mt-auto" onClick={()=>upgrade(p.id)}>Upgrade ke {p.title} <i className="bi bi-arrow-right" aria-hidden="true"/></button>
          </div>
        </div>)}</div>
        <small className="d-block mt-3">Periksa paket dan total di halaman Langganan. Paket berubah setelah pembayaran dikonfirmasi.</small>
      </>}
  </section>;
}
