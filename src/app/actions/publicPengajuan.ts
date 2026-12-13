'use server'

import { createAdminClient } from "@/lib/supabase/server"

// ============================================================
// Pembacaan pengajuan_peminjaman untuk halaman PUBLIK.
// Tabel ini tidak lagi bisa dibaca anon (lihat migration 26), jadi semua
// halaman publik membaca lewat fungsi di sini (service role di server) dan
// HANYA menerima kolom yang aman ditampilkan. Kolom kontak pemohon
// (whatsapp, email, alamat) dan lampiran tidak pernah ikut kecuali lewat
// cekStatusPengajuanAction setelah pemohon membuktikan kepemilikan.
// ============================================================

// Kolom aman untuk kalender & agenda publik
const PUBLIC_EVENT_COLUMNS =
  "id, nama_event, jenis_event, tanggal_mulai, tanggal_selesai, area_fasilitas, privacy_event, " +
  "nama_pemohon, nama_lembaga, deskripsi_kegiatan, nama_ustadz, judul_kajian, status, url_flyer, updated_at"

/** Agenda mendatang untuk beranda (hanya yang sudah approved & tidak rahasia). */
export async function getUpcomingPublicAgenda(limit = 6) {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("pengajuan_peminjaman")
    .select(PUBLIC_EVENT_COLUMNS)
    .in("status", ["approved"])
    .in("privacy_event", ["detail_publik", "umum_saja", "publik_terbatas"])
    .gte("tanggal_mulai", new Date().toISOString())
    .order("tanggal_mulai", { ascending: true })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as any[]
}

/** Semua pengajuan yang tampil di kalender publik (tidak termasuk rahasia). */
export async function getPublicCalendarPengajuan() {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("pengajuan_peminjaman")
    .select(PUBLIC_EVENT_COLUMNS)
    .in("status", ["approved", "submitted", "under_review", "revision_requested"])
    .neq("privacy_event", "rahasia")
  if (error) throw new Error(error.message)
  return (data ?? []) as any[]
}

/** Data untuk metadata share link kalender (?event=<id>). */
export async function getPengajuanShareMeta(id: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("pengajuan_peminjaman")
    .select("nama_event, deskripsi_kegiatan, url_flyer, updated_at")
    .eq("id", id)
    .neq("privacy_event", "rahasia")
    .maybeSingle()
  return data as { nama_event: string; deskripsi_kegiatan: string | null; url_flyer: string | null; updated_at: string | null } | null
}

/** Info minimal untuk halaman absen rapat (link dibagikan ke peserta rapat). */
export async function getRapatForAbsen(id: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("pengajuan_peminjaman")
    .select("id, nama_event, area_fasilitas")
    .eq("id", id)
    .maybeSingle()
  return data as { id: string; nama_event: string; area_fasilitas: string[] | null } | null
}

/**
 * Info pengajuan untuk laporan rapat publik. Hanya dikembalikan kalau notulennya
 * memang publik, dipublikasikan, dan final.
 */
export async function getPublicLaporanPengajuan(id: string) {
  const supabase = createAdminClient()
  const { data: mn } = await supabase
    .from("meeting_minutes")
    .select("status, privacy_level, is_published")
    .eq("pengajuan_id", id)
    .maybeSingle()
  if (!mn || mn.privacy_level !== "public" || !mn.is_published || mn.status !== "finalized") return null

  const { data } = await supabase
    .from("pengajuan_peminjaman")
    .select("id, nama_event, jenis_event, tanggal_mulai, tanggal_selesai, area_fasilitas")
    .eq("id", id)
    .maybeSingle()
  return data as any
}

/** Normalisasi nomor WA ke format 62xxxx (sama dengan submitRevisiAction). */
function normalizeWA(kontak: string) {
  let wa = kontak.trim().replace(/\D/g, "")
  if (wa.startsWith("0")) wa = "62" + wa.substring(1)
  else if (wa.startsWith("8")) wa = "62" + wa
  return wa
}

/**
 * Cek status pengajuan oleh pemohon. Data lengkap (termasuk kontak) dan timeline
 * hanya dikembalikan kalau nomor pengajuan + WA/email cocok.
 */
export async function cekStatusPengajuanAction(nomor: string, kontak: string) {
  const cleanNum = (nomor || "").toUpperCase().trim()
  const cleanKontak = (kontak || "").trim()
  if (!cleanNum || !cleanKontak) return { error: "not_found" as const }

  const supabase = createAdminClient()
  const { data: pData, error: pError } = await supabase
    .from("pengajuan_peminjaman")
    .select("*")
    .eq("nomor_pengajuan", cleanNum)
    .maybeSingle()
  if (pError) return { error: "db" as const }

  const waMatch = !!pData && (pData.whatsapp === normalizeWA(cleanKontak) || pData.whatsapp === cleanKontak)
  const emailMatch = !!pData?.email && pData.email.toLowerCase() === cleanKontak.toLowerCase()
  // Pesan sama untuk "tidak ada" dan "kontak salah" agar nomor tidak bisa dienumerasi
  if (!pData || (!waMatch && !emailMatch)) return { error: "not_found" as const }

  const { data: timeline, error: tError } = await supabase
    .from("pengajuan_timeline")
    .select("*")
    .eq("pengajuan_id", pData.id)
    .order("created_at", { ascending: false })
  if (tError) return { error: "db" as const }

  return { pengajuan: pData as any, timeline: (timeline ?? []) as any[] }
}
