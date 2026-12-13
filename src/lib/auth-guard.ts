import { createClient } from '@/lib/supabase/server'

const ADMIN_ROLES = ['super_admin', 'admin_makt']
// Sama dengan fallback di admin layout & is_super_admin() di DB
const ADMIN_EMAILS = ['officialsiyoyok@gmail.com', 'yahya@example.com']

/**
 * Pastikan request berasal dari user yang login DAN sudah di-approve
 * (atau admin). Lempar error kalau tidak. Dipakai di server actions /
 * route handlers yang memakai admin client (service role).
 */
export async function requireStaff(opts: { allowViewer?: boolean } = {}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const { data } = await supabase
    .from('user_profiles')
    .select('is_approved, system_role')
    .eq('user_id', user.id)
    .maybeSingle()
  // Tipe Database di src/types belum memuat user_profiles, jadi cast manual
  const profile = data as { is_approved: boolean | null; system_role: string | null } | null

  const isAdmin = ADMIN_ROLES.includes(profile?.system_role ?? '') || ADMIN_EMAILS.includes(user.email ?? '')
  if (!isAdmin && !profile?.is_approved) throw new Error('Unauthorized')
  if (!opts.allowViewer && profile?.system_role === 'viewer') {
    throw new Error('Akses ditolak: Mode Guest (Read-Only)')
  }
  return { user, profile }
}

/** true kalau header Authorization = `Bearer ${CRON_SECRET}` (Vercel Cron mengirim ini otomatis). */
export function isCronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`
}
