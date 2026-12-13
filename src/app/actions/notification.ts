"use server"

import { createAdminClient } from "@/lib/supabase/server"
import { requireStaff } from "@/lib/auth-guard"
import { sendWhatsAppNotification as sendWA } from "@/lib/whatsapp"
import type { NotificationPayload } from "@/lib/whatsapp"

// Server action: bisa dipanggil dari browser, jadi WAJIB cek login.
// Kode server (route/cron) pakai langsung `sendWhatsAppNotification` dari "@/lib/whatsapp".
export async function sendWhatsAppNotification(payload: NotificationPayload) {
  try {
    await requireStaff()
  } catch (err: any) {
    return { success: false, error: err.message }
  }
  return sendWA(payload)
}

// -----------------------------------------
// TEMPLATE GENERATORS
// -----------------------------------------

function formatIndonesianDate(isoString: string) {
  try {
    const d = new Date(isoString)
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta'
    }).format(d).replace(/\./g, ':') + ' WIB'
  } catch (e) {
    return isoString
  }
}

export async function tplPengajuanBerhasil(nomor: string, namaEvent: string, url: string) {
  return `*✅ PENGAJUAN BERHASIL TERKIRIM*

Assalamu'alaikum warahmatullahi wabarakatuh

Terima kasih, pengajuan peminjaman fasilitas Masjid Agung Kubah Timah (MAKT) Anda telah berhasil kami terima dengan rincian:

▪️ *No. Tiket:* ${nomor}
▪️ *Nama Kegiatan:* ${namaEvent}

Saat ini pengajuan Anda sedang dalam tahap *Pengecekan Admin* dan akan diteruskan ke Pejabat terkait untuk proses persetujuan.

🔍 *Lacak Status Pengajuan:*
Anda dapat memantau perkembangan status permohonan Anda kapan saja melalui tautan berikut:
${url}

Salam,
Sekretariat MAKT`
}

export async function tplNotifikasiAdmin(nomor: string, namaPemohon: string, namaEvent: string, tglEvent: string, url: string) {
  const formattedDate = formatIndonesianDate(tglEvent)
  return `*⚠️ PENGAJUAN BARU MASUK ⚠️*

Ada pengajuan baru yang membutuhkan pengecekan admin:
- Nomor: *${nomor}*
- Pemohon: *${namaPemohon}*
- Event: *${namaEvent}*
- Tanggal: *${formattedDate}*

Segera periksa dan proses di panel admin:
${url}`
}

export async function tplNotifikasiApprover(namaEvent: string, jenisEvent: string, namaPemohon: string, tglEvent: string, catatanAdmin: string, url: string, namaApprover: string = "Bapak/Ibu") {
  const formattedDate = formatIndonesianDate(tglEvent)
  return `📝 *PERMINTAAN APPROVAL KEGIATAN*

Assalamualaikum Bpk/Ibu *${namaApprover}*
Terdapat pengajuan baru di *Sistem Management Event System Masjid Agung Kubah Timah*.

Mohon review pengajuan kegiatan berikut:
- Event : *${namaEvent}*
- Jenis : *${jenisEvent}*
- Pemohon : *${namaPemohon}*
- Tanggal Event : *${formattedDate}*${catatanAdmin ? `\n- Catatan : _${catatanAdmin}_` : ''}

Silakan berikan persetujuan atau penolakan melalui tautan berikut:
${url}

Terima kasih.`
}

export async function tplPengajuanDisetujui(nomor: string, namaEvent: string, tglEvent: string) {
  const formattedDate = formatIndonesianDate(tglEvent)
  return `*🎉 PENGAJUAN DISETUJUI*

Assalamu'alaikum warahmatullahi wabarakatuh

Kabar baik! Pengajuan peminjaman fasilitas MAKT Anda telah *DISETUJUI* sepenuhnya:

▪️ *No. Tiket:* ${nomor}
▪️ *Nama Kegiatan:* ${namaEvent}
▪️ *Waktu Pelaksanaan:* ${formattedDate}

*Pemberitahuan Tambahan:*
Jika Anda membutuhkan layanan pendaftaran jamaah online (E-Ticket) & absensi terintegrasi untuk acara ini, silakan hubungi Admin MAKT.

Mohon selalu mematuhi tata tertib kebersihan dan keamanan selama menggunakan fasilitas Masjid.

Salam,
Sekretariat MAKT`
}

export async function tplPengajuanDitolak(nomor: string, namaEvent: string, catatan: string) {
  return `*❌ PENGAJUAN DITOLAK*

Assalamu'alaikum warahmatullahi wabarakatuh

Mohon maaf, pengajuan peminjaman fasilitas MAKT Anda terpaksa kami *TOLAK* dengan rincian berikut:

▪️ *No. Tiket:* ${nomor}
▪️ *Nama Kegiatan:* ${namaEvent}

*Alasan Penolakan:* 
_${catatan || 'Tidak memenuhi syarat dan ketentuan penggunaan fasilitas masjid.'}_

Kami memohon maaf atas ketidaknyamanan ini. Terima kasih atas partisipasi Anda.

Salam,
Sekretariat MAKT`
}

export async function tplPengajuanRevisi(nomor: string, namaEvent: string, catatan: string, url: string) {
  return `*⚠️ PENGAJUAN BUTUH REVISI*

Assalamu'alaikum warahmatullahi wabarakatuh

Pengajuan peminjaman fasilitas MAKT Anda memerlukan sedikit *PERBAIKAN / REVISI* dengan rincian:

▪️ *No. Tiket:* ${nomor}
▪️ *Nama Kegiatan:* ${namaEvent}
▪️ *Catatan Revisi:* 
_${catatan}_

*Langkah-langkah Perbaikan:*
1. Klik tautan status pengajuan di bawah ini.
2. Temukan dan klik tombol *"Mulai Revisi"* pada kotak peringatan berwarna oranye.
3. Perbaiki data jadwal/pemateri atau unggah ulang dokumen terbaru (Proposal, Surat, Flyer) sesuai Catatan Revisi.
4. Jangan lupa tambahkan balasan catatan untuk Reviewer (jika perlu).
5. Klik *"Kirim Ulang Revisi"* untuk menyelesaikan perbaikan Anda.

Silakan lakukan perbaikan secepatnya melalui tautan di bawah ini:
${url}

Terima kasih.

Salam,
Sekretariat MAKT`
}

export async function getApproverInfo(nextStep: any) {
  await requireStaff()
  const supabaseAdmin = createAdminClient()
  let approverPhone = "081234567890"
  let approverName = "Approver MAKT"
  
  if (!nextStep) return { approverPhone, approverName }

  let query = supabaseAdmin.from('user_profiles').select('full_name, whatsapp').not('whatsapp', 'is', null).neq('whatsapp', '')
  if (nextStep.user_id) {
    query = query.eq('user_id', nextStep.user_id)
  } else if (nextStep.jabatan) {
    query = query.ilike('jabatan', nextStep.jabatan)
  } else {
    query = query.eq('system_role', 'super_admin')
  }
  
  const { data: approvers } = await query.limit(1)
  if (approvers && approvers.length > 0 && approvers[0].whatsapp) {
    approverPhone = approvers[0].whatsapp
    approverName = approvers[0].full_name || nextStep.jabatan || approverName
  }

  return { approverPhone, approverName }
}

export async function getSuperAdminTemplate(type: 'request' | 'result' | 'reminder' | 'minutes') {
  await requireStaff()
  const supabaseAdmin = createAdminClient()
  const { data: sysAdmin } = await supabaseAdmin.from('user_profiles')
    .select('*')
    .eq('system_role', 'super_admin')
    .limit(1)
    
  if (sysAdmin && sysAdmin.length > 0) {
    if (type === 'request') return sysAdmin[0].wa_approval_request_template
    if (type === 'result') return sysAdmin[0].wa_approval_result_template
    if (type === 'reminder') return sysAdmin[0].wa_reminder_template
    if (type === 'minutes') return sysAdmin[0].wa_minutes_template
  }
  return null
}
