'use server'

import { createAdminClient } from "@/lib/supabase/server"

// ============================================================
// Akses tabel participants untuk halaman PUBLIK (pendaftaran, absen, tiket,
// dasbor panitia, scanner). Tabel ini tidak lagi bisa dibaca anon
// (lihat migration 27), jadi semuanya lewat server (service role) dan
// HANYA mengembalikan kolom yang aman. Nomor WhatsApp peserta tidak pernah
// dikirim ke browser.
// ============================================================

const PANITIA_COLUMNS =
  "id, full_name, organization, ticket_code, status, checked_in_at, check_in_method, created_at"
const TICKET_COLUMNS = "id, full_name, organization, gender, ticket_code, status, checked_in_at"

function normalizeWhatsapp(wa: string) {
  let n = (wa || "").replace(/\D/g, "")
  if (n.startsWith("0")) n = "62" + n.substring(1)
  return n
}

async function getEventIdBySlug(slug: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("events")
    .select("id")
    .eq("registration_slug", slug)
    .maybeSingle()
  return (data?.id as string | undefined) ?? null
}

/** Jumlah pendaftar sebuah event (untuk kuota di form pendaftaran). */
export async function getParticipantCountAction(eventId: string) {
  const supabase = createAdminClient()
  const { count } = await supabase
    .from("participants")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
  return count || 0
}

/** Cek apakah nomor WA sudah terdaftar di event ini. Hanya mengembalikan status, bukan datanya. */
export async function checkWhatsappRegisteredAction(eventId: string, whatsapp: string) {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("participants")
    .select("status")
    .eq("event_id", eventId)
    .eq("whatsapp", normalizeWhatsapp(whatsapp))
    .maybeSingle()
  if (error) return { error: error.message }
  return { registered: !!data, attended: data?.status === "attended" }
}

/** Absen untuk peserta yang sudah daftar tapi belum hadir (dicocokkan dengan nomor WA). */
export async function markAttendedByWhatsappAction(eventId: string, whatsapp: string) {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("participants")
    .update({ status: "attended", checked_in_at: new Date().toISOString() })
    .eq("event_id", eventId)
    .eq("whatsapp", normalizeWhatsapp(whatsapp))
    .neq("status", "attended")
    .select("id")
  if (error) return { error: error.message }
  if (!data || data.length === 0) return { error: "Data pendaftaran tidak ditemukan atau sudah absen." }
  return { success: true }
}

/** Data tiket untuk halaman tiket. Kode tiket berfungsi sebagai kunci akses. */
export async function getTicketAction(eventId: string, ticketCode: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("participants")
    .select(TICKET_COLUMNS)
    .eq("event_id", eventId)
    .eq("ticket_code", ticketCode)
    .maybeSingle()
  return data
}

/** Self check-in dari halaman tiket (validasi GPS & jam dilakukan di halaman). */
export async function selfCheckInByTicketAction(eventId: string, ticketCode: string) {
  const supabase = createAdminClient()
  const checkedInAt = new Date().toISOString()
  const { data, error } = await supabase
    .from("participants")
    .update({ status: "attended", checked_in_at: checkedInAt })
    .eq("event_id", eventId)
    .eq("ticket_code", ticketCode)
    .select("id")
  if (error) return { error: error.message }
  if (!data || data.length === 0) return { error: "Tiket tidak ditemukan." }
  return { success: true, checked_in_at: checkedInAt }
}

/** Daftar peserta untuk dasbor panitia & scanner (tanpa nomor WA). */
export async function getPanitiaParticipantsAction(slug: string) {
  const eventId = await getEventIdBySlug(slug)
  if (!eventId) return []
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("participants")
    .select(PANITIA_COLUMNS)
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
  return data || []
}

/** Check-in oleh panitia dari scanner (peserta harus milik event dengan slug ini). */
export async function panitiaCheckInAction(slug: string, participantId: string) {
  const eventId = await getEventIdBySlug(slug)
  if (!eventId) return { error: "Event tidak ditemukan." }
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("participants")
    .update({ status: "attended", checked_in_at: new Date().toISOString() })
    .eq("id", participantId)
    .eq("event_id", eventId)
    .select("id")
  if (error) return { error: error.message }
  if (!data || data.length === 0) return { error: "Peserta tidak ditemukan di event ini." }
  return { success: true }
}
