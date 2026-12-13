import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendWhatsAppNotification } from '@/lib/whatsapp'
import { isCronAuthorized, requireStaff } from '@/lib/auth-guard'

export async function GET(req: Request) {
  try {
    if (!isCronAuthorized(req)) {
      try { await requireStaff() } catch {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
    }
    const { searchParams } = new URL(req.url)
    const force = searchParams.get('force') === 'true'
    const targetPhone = searchParams.get('phone')

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    const supabase = createClient(supabaseUrl, supabaseKey)

    // Calculate tomorrow's start and end date bounds in Asia/Jakarta timezone (UTC+7)
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    }).formatToParts(new Date())

    const year = parseInt(parts.find(p => p.type === 'year')!.value)
    const month = parseInt(parts.find(p => p.type === 'month')!.value)
    const day = parseInt(parts.find(p => p.type === 'day')!.value)

    // Tomorrow in Jakarta calendar (UTC+7)
    const tomorrow = new Date(Date.UTC(year, month - 1, day + 1))
    const tYear = tomorrow.getUTCFullYear()
    const tMonth = String(tomorrow.getUTCMonth() + 1).padStart(2, '0')
    const tDay = String(tomorrow.getUTCDate()).padStart(2, '0')

    const tomorrowStartISO = new Date(`${tYear}-${tMonth}-${tDay}T00:00:00+07:00`).toISOString()
    const tomorrowEndISO = new Date(`${tYear}-${tMonth}-${tDay}T23:59:59.999+07:00`).toISOString()

    // 1. Fetch approved pengajuan starting tomorrow
    let query = supabase
      .from('pengajuan_peminjaman')
      .select('id, nomor_pengajuan, status, nama_event, jenis_event, nama_pemohon, nama_lembaga, whatsapp, email, tanggal_mulai, tanggal_selesai, area_fasilitas, estimasi_peserta, nama_ustadz, judul_kajian, deskripsi_kegiatan, is_multi_day_daily, tujuan_peminjaman')
      .eq('status', 'approved')
      
    if (!force) {
      query = query.gte('tanggal_mulai', tomorrowStartISO).lte('tanggal_mulai', tomorrowEndISO)
    } else {
      // If force=true, pick upcoming approved events (next 30 days)
      const nowISO = new Date().toISOString()
      const thirtyDaysLater = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      query = query.gte('tanggal_mulai', nowISO).lte('tanggal_mulai', thirtyDaysLater)
    }

    const { data: approvedPengajuan, error: fetchError } = await query

    if (fetchError) {
      return NextResponse.json({ error: 'Database error', details: fetchError }, { status: 500 })
    }

    if (!approvedPengajuan || approvedPengajuan.length === 0) {
      return NextResponse.json({ message: 'Tidak ada agenda kegiatan disetujui untuk besok' })
    }

    // 2. Filter OUT routine MAKT events
    const targetEvents = approvedPengajuan.filter(ev => {
      const isRutinNum = ev.nomor_pengajuan?.toUpperCase().startsWith('RUTIN-')
      const isRutinTujuan = ev.tujuan_peminjaman?.toLowerCase().includes('kajian rutin')
      const isRutinDesc = ev.deskripsi_kegiatan?.toLowerCase().includes('kajian rutin terjadwal otomatis')
      const isDkmPemohon = ev.nama_pemohon?.trim().toUpperCase() === 'DKM MAKT'
      const isDkmLembaga = ev.nama_lembaga?.trim().toUpperCase() === 'DKM MAKT'
      return !isRutinNum && !isRutinTujuan && !isRutinDesc && !isDkmPemohon && !isDkmLembaga
    })

    if (targetEvents.length === 0) {
      return NextResponse.json({ message: 'Hanya terdapat kegiatan rutin MAKT, tidak ada kegiatan pemohon yang perlu di-reminder.' })
    }

    // 3. Filter out already reminded events unless force is true
    let unremindedEvents = targetEvents
    if (!force) {
      const { data: existingLogs } = await supabase
        .from('pengajuan_timeline')
        .select('pengajuan_id')
        .in('pengajuan_id', targetEvents.map(e => e.id))
        .ilike('catatan', '%[REMINDER_H1_OPERASIONAL]%')

      const alreadyRemindedIds = new Set((existingLogs || []).map(l => l.pengajuan_id))
      unremindedEvents = targetEvents.filter(e => !alreadyRemindedIds.has(e.id))
    }

    if (unremindedEvents.length === 0) {
      return NextResponse.json({ message: 'Semua kegiatan besok sudah pernah dikirimkan reminder H-1.' })
    }

    // 4. Recipient: Ustadz Roni (Manajer Operasional MAKT)
    let managerPhone = targetPhone || '6282175426357'
    let managerName = 'Ust. Roni Wijaya Ningrat'

    if (!targetPhone) {
      const { data: managerProfiles } = await supabase
        .from('user_profiles')
        .select('full_name, whatsapp')
        .or('system_role.eq.admin_makt,jabatan.ilike.%Manajer Operasional%,full_name.ilike.%Roni%')
        .not('whatsapp', 'is', null)
        .limit(1)

      if (managerProfiles && managerProfiles.length > 0 && managerProfiles[0].whatsapp) {
        managerPhone = managerProfiles[0].whatsapp
        managerName = managerProfiles[0].full_name || managerName
      }
    }

    // 5. Build concise message
    const tomorrowDateObj = new Date(`${tYear}-${tMonth}-${tDay}T12:00:00+07:00`)
    const formattedDateStr = new Intl.DateTimeFormat('id-ID', {
      weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta'
    }).format(tomorrowDateObj)

    let messageBody = `🔔 *PENGINGAT AGENDA BESOK (H-1)*\n`
    messageBody += `*Masjid Agung Kubah Timah*\n\n`
    messageBody += `Yth. *${managerName}*,\n`
    messageBody += `Berikut agenda kegiatan non-rutin untuk esok hari (*${formattedDateStr}*):\n\n`

    unremindedEvents.forEach((ev, idx) => {
      let timeStr = '-'
      try {
        const start = new Date(ev.tanggal_mulai)
        const end = new Date(ev.tanggal_selesai)
        const startT = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' }).format(start).replace('.', ':')
        const endT = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' }).format(end).replace('.', ':')
        timeStr = `${startT} - ${endT} WIB`
      } catch (e) {}

      const lokasi = Array.isArray(ev.area_fasilitas) ? ev.area_fasilitas.join(', ') : (ev.area_fasilitas || 'Masjid Agung Kubah Timah')
      const pemohon = ev.whatsapp ? `${ev.nama_pemohon || '-'}${ev.nama_lembaga ? ` (${ev.nama_lembaga})` : ''} (${ev.whatsapp})` : `${ev.nama_pemohon || '-'}${ev.nama_lembaga ? ` (${ev.nama_lembaga})` : ''}`

      messageBody += `📌 *${idx + 1}. ${ev.nama_event}*\n`
      messageBody += `• *Waktu:* ${timeStr}\n`
      messageBody += `• *Lokasi:* ${lokasi}\n`
      messageBody += `• *Pemohon:* ${pemohon}\n\n`
    })

    messageBody += `Detail teknis & kebutuhan lengkap silakan cek di:\n`
    messageBody += `👉 https://event.kubahtimah.com/admin/kalender\n\n`
    messageBody += `_Sistem Event MAKT_`

    // 6. Send WA
    const waResult = await sendWhatsAppNotification({
      recipient_name: managerName,
      recipient_whatsapp: managerPhone,
      message: messageBody
    })

    if (waResult.success) {
      for (const ev of unremindedEvents) {
        await supabase.from('pengajuan_timeline').insert({
          pengajuan_id: ev.id,
          status_lama: 'approved',
          status_baru: 'approved',
          catatan: '[REMINDER_H1_OPERASIONAL] Pengingat H-1 kegiatan dikirim ke Manajer Operasional (Ust. Roni)',
          dibuat_oleh_nama: 'Manual Test H-1 Operasional'
        })
      }
    }

    return NextResponse.json({
      success: waResult.success,
      message: `Pengingat H-1 berhasil diproses untuk ${managerName} (${managerPhone}).`,
      events_count: unremindedEvents.length,
      events: unremindedEvents.map(e => ({ id: e.id, title: e.nama_event, date: e.tanggal_mulai })),
      wa_result: waResult
    })

  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 })
  }
}
