export const domainStages = {
  verify:'Verifikasi kepemilikan', zone:'Menyiapkan konfigurasi DNS', nameservers:'Menunggu nameserver',
  tls:'Menunggu HTTPS', routing:'Menyiapkan perutean email', ready:'Terhubung', removing:'Sedang dilepas'
};

const issues = {
  txt_missing: ['TXT _tmail belum terlihat.', 'Di penyedia DNS yang aktif saat ini, pastikan nama record adalah _tmail. Jika baru disimpan, tunggu pembaruan DNS.', 'wait'],
  txt_mismatch: ['TXT _tmail terbaca, tetapi kodenya berbeda.', 'Ganti nilai TXT lama dengan kode yang tampil di bawah, lalu pilih Periksa DNS.', 'customer'],
  domain_linked: ['Domain sudah terverifikasi di website lain.', 'Lepas domain dari dashboard website lama, lalu pilih Periksa DNS di sini. Jika tidak bisa mengakses website lama, hubungi pengelola.', 'customer'],
  domain_mx: ['DNS saat ini masih memiliki record MX.', 'Jika domain masih dipakai untuk email, gunakan domain kosong lain. Jika MX lama sudah tidak dipakai, hapus di penyedia DNS yang aktif lalu pilih Periksa DNS.', 'customer'],
  zone_review: ['Zona Cloudflare sudah ada dan perlu ditautkan oleh pengelola.', 'Hubungi pengelola Emailqu.ID. Pengelola dapat memeriksa zona lewat Konsol → Domain → Pulihkan zona. TXT dan nameserver belum perlu diubah.', 'operator'],
  zone_conflict: ['Zona Cloudflare memiliki konfigurasi yang belum bisa dipakai ulang.', 'Pengelola perlu memeriksa record DNS, Worker, dan perutean email di Cloudflare sebelum menautkan zona. Kirim nama domain ke pengelola.', 'operator'],
  zone_missing: ['Zona Cloudflare yang tertaut sudah tidak ditemukan.', 'Pilih Lepas domain, lalu tambahkan kembali untuk memperoleh kode TXT dan konfigurasi baru.', 'customer'],
  zone_access: ['Emailqu.ID belum bisa mengakses zona Cloudflare.', 'Hubungi pengelola untuk memeriksa akses akun Cloudflare. Tidak perlu mengubah DNS atau menambah domain lagi.', 'operator'],
  web_dns: ['Record website pada zona belum bisa dipasang.', 'Hubungi pengelola untuk memeriksa record A, AAAA, atau CNAME di Cloudflare.', 'operator'],
  worker_conflict: ['Rute website masih digunakan Worker lain.', 'Hubungi pengelola untuk memeriksa rute Worker di Cloudflare.', 'operator'],
  tls_pending: ['Nameserver aktif. Sertifikat HTTPS sedang disiapkan.', 'Tunggu Cloudflare menerbitkan sertifikat. Emailqu.ID akan memeriksa kembali secara otomatis.', 'wait'],
  https_pending: ['HTTPS belum mencapai website Emailqu.ID.', 'Pemeriksaan akan dicoba ulang. Jika tetap gagal, kirim nama domain ke pengelola untuk memeriksa rute HTTPS.', 'retry'],
  mx_conflict: ['Zona Cloudflare masih memiliki MX dari layanan lain.', 'Hubungi pengelola untuk memeriksa MX yang masih dipakai sebelum perutean Emailqu.ID diaktifkan.', 'operator'],
  catch_all: ['Perutean email masih memakai aturan catch-all lain.', 'Hubungi pengelola untuk memeriksa aturan tersebut di Cloudflare.', 'operator'],
  routing_pending: ['Emailqu.ID sedang menunggu MX dan perutean email aktif.', 'Tidak perlu menambah MX sendiri. Jika status tidak berubah, kirim nama domain ke pengelola.', 'wait'],
  service_config: ['Integrasi Cloudflare perlu diperiksa pengelola.', 'Hubungi pengelola dengan menyertakan nama domain. Pengaturan registrar belum perlu diubah.', 'operator'],
  retry: ['Pemeriksaan DNS atau Cloudflare belum berhasil.', 'Emailqu.ID akan mencoba lagi. Jika masih gagal, pilih Periksa DNS atau hubungi pengelola.', 'retry'],
  unknown: ['Pemeriksaan domain memerlukan bantuan pengelola.', 'Kirim nama domain dan tahap yang tampil agar pengelola bisa memeriksa penyebabnya.', 'operator']
};

export const automaticDomainIssues = Object.keys(issues).filter(code=>code==='txt_mismatch'||['wait','retry'].includes(issues[code][2]));

export function domainIssue(domain) {
  if (domain.step==='ready') return null;
  let code=domain.domain_issue;
  const error=domain.last_error||'';
  if (!code && error) {
    if (error.startsWith('Zona sudah ada')) code='zone_review';
    else if (error.startsWith('Domain memiliki MX')) code='domain_mx';
    else if (error.startsWith('Nama sudah dipakai')) code='domain_linked';
    else if (error.startsWith('TXT belum ditemukan')) code='txt_missing';
    else if (/^(HTTPS belum mencapai|Domain belum dapat diakses melalui HTTPS)/.test(error)) code='https_pending';
    else if (error.startsWith('Konflik MX')) code='mx_conflict';
    else if (error.startsWith('Catch-all milik')) code='catch_all';
    else if (error.startsWith('Rute website')) code='worker_conflict';
    else if (error.startsWith('Zona tidak cocok') || /^Cloudflare (401|403|404)/.test(error)) code='zone_access';
    else if (/^(Pemeriksaan DNS atau Cloudflare gagal|Cloudflare (429|5\d\d))/.test(error)) code='retry';
    else code='unknown';
  }
  if (!code) return null;
  const [title,next,who]=issues[code]||issues.unknown;
  return {code,title,next,who};
}
