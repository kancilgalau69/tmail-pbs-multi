'use client';

import { useEffect } from 'react';
import { Brand } from '../Workspace';
import styles from './Landing.module.css';
import { rupiah } from '@/lib/billing';

const highlights = [
  {
    feature: 'tokens', icon: 'key', title: 'Token TMail',
    summary: 'Bagikan akses ke satu pesan baru dari alias TMail.',
    details: [
      'Pilih mode Token TMail pada alias dan buat token dari dashboard.',
      'Bagikan tautan dan token. Penerima mengaktifkannya sebelum meminta email baru.',
      'Token hanya membuka satu pesan baru yang lolos filter. Riwayat tetap di dashboard admin.',
    ],
  },
  {
    feature: 'reader', icon: 'microsoft', title: 'Outlook Reader',
    summary: 'Baca pesan dari beberapa akun Outlook atau Hotmail di satu dashboard.',
    details: [
      'Impor akun sekali untuk menyinkronkan Inbox otomatis, meski dashboard ditutup.',
      'Buka kotak masuk per alamat atau telusuri semua akun lewat Log Pesan Outlook.',
      'Buat atau cabut token langsung dari Akun Outlook. Filter token tidak mengubah riwayat admin.',
    ],
  },
];

const benefits = [
  ['globe2', 'Website dan domain sendiri', 'Pilih subdomain website saat mendaftar. Hubungkan domain email Anda lewat DNS untuk membuat alamat dengan nama domain sendiri.'],
  ['inboxes', 'Alias, kotak masuk, dan log', 'Buat alias untuk tiap kebutuhan, baca pesan per alamat, dan salin kode verifikasi. Admin bisa menelusuri log email dari dashboard.'],
  ['shield-lock', 'PIN dan filter pesan', 'Lindungi kotak masuk alias dengan PIN. Saring pesan yang tampil ke pengunjung berdasarkan pengirim, subjek, atau kata kunci.'],
];

function InboxPreview({domain}) {
  return <div className={styles.preview} aria-label="Contoh kotak masuk Emailqu.ID">
    <div className={styles.orbit}/>
    <svg className={styles.flight} viewBox="0 0 560 450" aria-hidden="true">
      <path d="M18 288C-34 142 168 6 334 64C405 88 498 107 489 55C482 17 407 60 474 92L520 99" stroke="#55b7a3" strokeWidth="2" fill="none" strokeDasharray="6 7"/>
      <g transform="translate(480 33) rotate(12)"><path d="M0 31L70 0 50 61 29 46 17 56 17 38Z" fill="#007e6d"/><path d="M17 38L70 0 29 46 17 56Z" fill="#62d5bb"/></g>
      <path fill="#ffab48" d="M70 68l5 15 15 5-15 5-5 15-5-15-15-5 15-5zM476 365l5 15 15 5-15 5-5 15-5-15-15-5 15-5z"/>
    </svg>
    <div className={styles.window}>
      <div className={styles.bar}><span/><span/><span/><strong><i className="bi bi-lock-fill"/> ruang.{domain}</strong></div>
      <div className={styles.inbox}>
        <small>Alamat email Anda</small>
        <div className={styles.address}>demo@contoh.id <i className="bi bi-copy"/></div>
        <b>Kotak masuk</b>
        {['Verifikasi alamat email','Selamat datang di Ruang'].map((subject,i)=><div key={subject} className={styles.message}>
          <i className={`bi ${i?'bi-envelope-open':'bi-envelope-fill'}`}/>{subject}<small>{i?'09.38':'09.41'}</small>
        </div>)}
      </div>
    </div>
    <div className={styles.notice}><i className="bi bi-check-lg"/><div>Pesan baru diterima<small>Kode verifikasi <b>482 916</b></small></div></div>
  </div>;
}

export default function Landing({domain,paymentsReady,offers}) {
  // Older confirmation emails can return to the site root instead of /login.
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.has('confirm') || params.has('access_token') || params.has('error_code')) {
      window.location.replace(`/login${window.location.hash}`);
    }
  }, []);

  const featured = highlights.filter(({feature}) => offers.some(offer => offer[feature]));
  const hasTokens = featured.some(({feature}) => feature === 'tokens');
  const hasReader = featured.some(({feature}) => feature === 'reader');
  const hasPartnerApi = offers.some(({partnerApi}) => partnerApi);
  const order=['monthly_pro','platinum','premium'];
  const pricing=[...offers].sort((a,b)=>order.indexOf(a.plan)-order.indexOf(b.plan));
  const steps = [
    ['Daftar dan pilih subdomain', `Gunakan email aktif untuk membuat akun. Pilih nama website, misalnya ruang.${domain}, lalu konfirmasikan akun lewat email.`],
    paymentsReady?['Bayar lewat QRIS', 'Setelah verifikasi email, masuk ke dashboard. Periksa durasi dan total tagihan, lalu pindai QRIS. Paket aktif setelah pembayaran terkonfirmasi.']:['Aktifkan langganan', 'Setelah verifikasi email, hubungi pengelola Emailqu.ID untuk mengaktifkan paket yang dipilih.'],
    ['Hubungkan domain email', 'Buka menu Domain dan tambahkan domain khusus untuk email. Ikuti panduan DNS sampai domain aktif, lalu buka website Anda.'],
    ['Pilih alamat sementara', 'Ketik nama alias atau gunakan nama acak yang tersedia. Pilih domain yang sudah aktif untuk melengkapi alamat email.'],
    ['Salin alamat dan terima pesan', 'Klik “Salin Alamat” dan tempel di layanan yang Anda coba. Kembali ke inbox alias yang sama untuk membaca pesan atau menyalin kode verifikasi.'],
  ];
  return <div className={styles.page}>
    <header className={styles.wrap}>
      <Brand/>
      <nav aria-label="Menu utama"><a href="#fitur">Fitur</a><a href="#harga">Harga</a><a href="#panduan">Cara pakai</a><a href="#faq">FAQ</a></nav>
      <div className={styles.actions}><a href="/login">Masuk</a><a className="tm-primary" href="#harga">Pilih paket <i className="bi bi-arrow-up-right"/></a></div>
    </header>
    <main>
      <section className={styles.hero}>
        <div className={styles.wrap}>
          <div className={styles.copy}>
            <span className={styles.tag}><i className="bi bi-envelope-paper"/> Platform email sementara</span>
            <h1>Website email sementara <em>Anda sendiri.</em></h1>
            <p>Hubungkan domain Anda, buat alias untuk menerima email, dan atur siapa yang bisa membacanya dari satu dashboard.</p>
            <div className={styles.actions}><a className="tm-primary" href="#harga">Bandingkan paket <i className="bi bi-arrow-right" aria-hidden="true"/></a><a className="tm-secondary" href="#fitur">Jelajahi fitur</a></div>
            {featured.length > 0 && <p className={styles.heroFeatures}><span>Tersedia sesuai paket:</span>{featured.map(({feature,title})=><a key={feature} href={`#fitur-${feature}`}>{title}</a>)}</p>}
          </div>
          <InboxPreview domain={domain}/>
        </div>
      </section>
      <section className={`${styles.wrap} ${styles.features}`} id="fitur">
        <div className={styles.sectionIntro}>
          <span className={styles.tag}>Fitur Emailqu.ID</span>
          <h2>Kelola alamat, pesan, dan akses</h2>
          <p>Atur cara Anda menerima email dan membagikan aksesnya dari dashboard website Anda.</p>
        </div>
        {featured.length > 0 && <div className={styles.featured}>
          {featured.map(({feature,icon,title,summary,details})=><article className={styles[feature]} key={feature} id={`fitur-${feature}`}>
            <div className={styles.featureHeading}>
              <i className={`bi bi-${icon} ${styles.featureIcon}`} aria-hidden="true"/>
              <span>Sesuai paket</span>
            </div>
            <h3>{title}</h3>
            <p className={styles.featureSummary}>{summary}</p>
            <ul>{details.map(detail=><li key={detail}><i className="bi bi-check2" aria-hidden="true"/>{detail}</li>)}</ul>
          </article>)}
        </div>}
        <div className={styles.benefits}>
          {benefits.map(([icon,title,text])=><article key={icon}>
            <i className={`bi bi-${icon} ${styles.featureIcon}`} aria-hidden="true"/><h3>{title}</h3><p>{text}</p>
          </article>)}
          {hasPartnerApi && <article>
            <i className={`bi bi-code-slash ${styles.featureIcon}`} aria-hidden="true"/><h3>API Partner</h3>
            <p>Gunakan kunci API untuk membuat alias serta membaca pesan atau OTP dari aplikasi yang terintegrasi.</p>
            <a href="/docs/api-partner">Lihat dokumentasi API <i className="bi bi-arrow-up-right" aria-hidden="true"/></a>
          </article>}
        </div>
      </section>
      <section className={`${styles.wrap} ${styles.pricing}`} id="harga">
        <h2>Pilih paket dan masa aktif</h2>
        <p>Harga untuk seluruh masa aktif. Bandingkan fitur dan kapasitas di bawah ini.</p>
        {offers.length === 0 ? <p className={styles.noOffers}>Belum ada paket yang bisa dipilih saat ini.</p> : <>
          <div className={styles.offers}>{pricing.map(({id,plan,title,months,normal_amount,amount,tokens,reader,tokenLimit,accountLimit,domainLimit,partnerApi}) => {
            const platinum=plan==='platinum';
            const included = [
              'Website dengan subdomain sendiri',
              `Hingga ${domainLimit} domain email`,
              'Alias, kotak masuk, PIN, dan filter pesan',
              partnerApi && 'Kunci API Partner',
              tokens && 'Token TMail · satu pesan baru per token',
              reader && `Outlook Reader · hingga ${accountLimit} akun`,
              tokens && `${tokenLimit} token menunggu per alias TMail`,
              reader && `${tokenLimit} token menunggu per akun Outlook`,
            ];
            return <article key={id} className={platinum?styles.platinum:undefined}>
              {platinum&&<span className={styles.recommended}><i className="bi bi-stars" aria-hidden="true"/> Rekomendasi</span>}
              <h3>{title}</h3>{normal_amount&&<del>{rupiah(normal_amount)}</del>} <strong>{rupiah(amount)}</strong>
              <p>Masa aktif {months} bulan</p>
              <ul>{included.filter(Boolean).map(text=><li key={text}><i className="bi bi-check-lg" aria-hidden="true"/>{text}</li>)}</ul>
              <a className={platinum?'tm-primary':'tm-secondary'} href={`/register?paket=${id}`} aria-label={`Pilih paket ${title}, ${months} bulan`}>{platinum?'Pilih Platinum':'Pilih paket'} <i className="bi bi-arrow-right" aria-hidden="true"/></a>
            </article>;
          })}</div>
          <p>{paymentsReady?'Bayar sekali lewat QRIS setelah verifikasi email. Total akhir ditampilkan sebelum pembayaran.':'Pembayaran QRIS belum tersedia. Aktivasi dilakukan secara manual oleh pengelola Emailqu.ID.'} Tidak ada debit otomatis. Domain email disediakan sendiri.</p>
        </>}
      </section>
      <section className={`${styles.wrap} ${styles.guide}`} id="panduan">
        <div><h2>Cara menggunakan Emailqu.ID</h2><p>Dari membuat website hingga membaca pesan pertama.</p><a href="#harga" className="tm-primary">Pilih paket <i className="bi bi-arrow-right"/></a></div>
        <ol>{steps.map(([title,text],index)=><li key={title}><span>{index+1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
      </section>
      <section className={`${styles.wrap} ${styles.faq}`} id="faq">
        <h2>Pertanyaan umum</h2>
        <details><summary>Apa yang terjadi jika masa aktif habis?</summary><p>Inbox, penerimaan email, dan API berhenti sampai Anda memperpanjang lewat menu Langganan. Pesan yang dikirim saat layanan berhenti tidak diterima. Jika diperpanjang lebih awal, masa aktif baru ditambahkan ke sisa masa aktif Anda.</p></details>
        <details><summary>Apa itu alias email?</summary><p>Alias adalah alamat email tambahan untuk menerima pesan. Misalnya, gunakan satu alias untuk menguji pendaftaran dan alias lain untuk mencoba buletin. Setiap alamat memiliki inbox tersendiri.</p></details>
        <details><summary>Apakah saya harus punya domain sendiri?</summary><p>Website Anda mendapat subdomain {domain} saat mendaftar. Untuk menerima email, tambahkan domain email di menu Domain pada dashboard, lalu ikuti petunjuk verifikasi DNS sampai aktif.</p></details>
        <details><summary>Siapa yang bisa membaca pesan saya?</summary><p>Jika akses alias terbuka, siapa pun yang mengetahui alamatnya dapat membaca pesan di kotak masuk publik. Gunakan PIN untuk membatasi akses.{hasTokens && ' Jika paket mendukung Token TMail, pilih mode token untuk memberi akses ke satu pesan baru saja.'}</p></details>
        {hasTokens && <details><summary>Bagaimana cara menggunakan Token TMail?</summary><p>Di dashboard, buka Token TMail, pilih alias, lalu atur akses ke mode token jika belum diaktifkan. Buat token dan bagikan bersama tautan alias. Penerima perlu mengaktifkan token sebelum meminta email; pesan lama tidak dapat dibuka dengan token.</p></details>}
        {hasReader && <details><summary>Folder mana yang dibaca Outlook Reader?</summary><p>Outlook Reader menyinkronkan folder Inbox. Folder Junk dan folder lain tidak ikut dibaca. Admin dapat melihat pesan per akun atau melalui log gabungan di dashboard.</p></details>}
      </section>
    </main>
    <footer className={styles.wrap}><Brand/><a href="#">Kembali ke atas <i className="bi bi-arrow-up"/></a></footer>
  </div>;
}
