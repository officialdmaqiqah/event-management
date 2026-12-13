-- ============================================================
-- 26: Tutup kebocoran data pemohon & akses penuh user baru daftar
-- ------------------------------------------------------------
-- Masalah 1: pengajuan_peminjaman, pengajuan_timeline dan approval_logs
--   punya policy SELECT `TO public USING (true)`: siapa pun dengan anon key
--   bisa men-dump whatsapp, email, alamat pemohon.
--   -> Halaman publik sekarang membaca lewat server (src/app/actions/
--      publicPengajuan.ts, service role, kolom aman saja). Policy publik dihapus.
--
-- Masalah 2: /signup terbuka, dan banyak policy `TO authenticated USING (true)`.
--   User yang baru daftar (belum di-approve) bisa baca/tulis semua tabel itu
--   lewat REST API, termasuk settings (API key WhatsApp). Selain itu policy
--   "Users can manage own profile" membolehkan user meng-update is_approved /
--   system_role miliknya sendiri.
--   -> Akses authenticated sekarang butuh profil yang di-approve (atau admin),
--      dan kolom hak akses di user_profiles hanya bisa diubah admin.
--
-- URUTAN DEPLOY: deploy kode aplikasi dulu, BARU jalankan migration ini.
-- (Kode baru tetap jalan dengan policy lama; kode lama akan rusak di
--  halaman publik kalau migration ini dijalankan lebih dulu.)
-- ============================================================

-- ============================================================
-- 1. Helper
-- ============================================================

-- Staff = super admin, admin_makt, atau user yang sudah di-approve.
-- Sama dengan requireStaff({ allowViewer: true }) di src/lib/auth-guard.ts.
CREATE OR REPLACE FUNCTION public.is_approved_staff()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF public.is_super_admin() THEN RETURN TRUE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND (system_role IN ('super_admin', 'admin_makt') OR is_approved = TRUE)
  );
END;
$$;

-- Staff yang boleh menulis = staff, kecuali role 'viewer' (Mode Guest read-only).
-- Sama dengan requireStaff() tanpa allowViewer.
CREATE OR REPLACE FUNCTION public.is_staff_writer()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_approved_staff() THEN RETURN FALSE; END IF;
  IF public.is_super_admin() THEN RETURN TRUE; END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid() AND system_role = 'viewer'
  );
END;
$$;

-- Admin penuh (untuk tabel settings).
CREATE OR REPLACE FUNCTION public.is_makt_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  IF public.is_super_admin() THEN RETURN TRUE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE user_id = auth.uid() AND system_role = 'admin_makt'
  );
END;
$$;

-- ============================================================
-- 2. user_profiles: user tidak boleh menaikkan hak aksesnya sendiri
-- ------------------------------------------------------------
-- Policy "Users can manage own profile" tetap (user boleh edit nama/WA),
-- tapi kolom hak akses hanya boleh diubah admin atau server (service role /
-- trigger handle_new_user, yang berjalan tanpa auth.uid()).
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_user_profile_privileges()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Server / SQL editor / trigger auth (tanpa JWT user) dan admin: bebas
  IF auth.uid() IS NULL OR public.is_makt_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_approved := FALSE;
    NEW.system_role := NULL;
    NEW.is_premium := FALSE;
    NEW.jabatan := NULL;
    NEW.primary_organization_id := NULL;
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.is_approved IS DISTINCT FROM OLD.is_approved
     OR NEW.system_role IS DISTINCT FROM OLD.system_role
     OR NEW.is_premium IS DISTINCT FROM OLD.is_premium
     OR NEW.jabatan IS DISTINCT FROM OLD.jabatan
     OR NEW.primary_organization_id IS DISTINCT FROM OLD.primary_organization_id
  THEN
    RAISE EXCEPTION 'Tidak diizinkan mengubah hak akses profil sendiri'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_user_profile_privileges ON public.user_profiles;
CREATE TRIGGER guard_user_profile_privileges
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_profile_privileges();

-- ============================================================
-- 3. pengajuan_peminjaman
-- ------------------------------------------------------------
-- Submit publik lewat RPC submit_pengajuan (SECURITY DEFINER), jadi INSERT
-- langsung oleh anon tidak dibutuhkan (dan dulu memungkinkan anon membuat
-- baris berstatus 'approved' yang langsung tampil di beranda).
-- ============================================================
DROP POLICY IF EXISTS "Public dapat cek status pengajuan" ON public.pengajuan_peminjaman;
DROP POLICY IF EXISTS "Public dapat submit pengajuan" ON public.pengajuan_peminjaman;
DROP POLICY IF EXISTS "Admin dapat kelola semua pengajuan" ON public.pengajuan_peminjaman;

DROP POLICY IF EXISTS "pengajuan_staff_read" ON public.pengajuan_peminjaman;
CREATE POLICY "pengajuan_staff_read" ON public.pengajuan_peminjaman
  FOR SELECT TO authenticated USING (public.is_approved_staff());

DROP POLICY IF EXISTS "pengajuan_staff_write" ON public.pengajuan_peminjaman;
CREATE POLICY "pengajuan_staff_write" ON public.pengajuan_peminjaman
  FOR ALL TO authenticated
  USING (public.is_staff_writer()) WITH CHECK (public.is_staff_writer());

-- ============================================================
-- 4. pengajuan_timeline
-- ============================================================
DROP POLICY IF EXISTS "Public dapat lihat timeline" ON public.pengajuan_timeline;
DROP POLICY IF EXISTS "Admin dapat kelola timeline" ON public.pengajuan_timeline;

DROP POLICY IF EXISTS "timeline_staff_read" ON public.pengajuan_timeline;
CREATE POLICY "timeline_staff_read" ON public.pengajuan_timeline
  FOR SELECT TO authenticated USING (public.is_approved_staff());

DROP POLICY IF EXISTS "timeline_staff_write" ON public.pengajuan_timeline;
CREATE POLICY "timeline_staff_write" ON public.pengajuan_timeline
  FOR ALL TO authenticated
  USING (public.is_staff_writer()) WITH CHECK (public.is_staff_writer());

-- ============================================================
-- 5. approval_logs (tidak dibaca halaman publik mana pun)
-- ============================================================
DROP POLICY IF EXISTS "Public bisa lihat approval logs" ON public.approval_logs;
DROP POLICY IF EXISTS "Admin bisa kelola approval logs" ON public.approval_logs;

DROP POLICY IF EXISTS "approval_logs_staff_read" ON public.approval_logs;
CREATE POLICY "approval_logs_staff_read" ON public.approval_logs
  FOR SELECT TO authenticated USING (public.is_approved_staff());

DROP POLICY IF EXISTS "approval_logs_staff_write" ON public.approval_logs;
CREATE POLICY "approval_logs_staff_write" ON public.approval_logs
  FOR ALL TO authenticated
  USING (public.is_staff_writer()) WITH CHECK (public.is_staff_writer());

-- ============================================================
-- 6. participants
-- ------------------------------------------------------------
-- Policy INSERT publik (registrasi event & absen rapat) TIDAK diubah.
-- ============================================================
DROP POLICY IF EXISTS "Admin can manage all participants" ON public.participants;

DROP POLICY IF EXISTS "participants_staff_read" ON public.participants;
CREATE POLICY "participants_staff_read" ON public.participants
  FOR SELECT TO authenticated USING (public.is_approved_staff());

DROP POLICY IF EXISTS "participants_staff_write" ON public.participants;
CREATE POLICY "participants_staff_write" ON public.participants
  FOR ALL TO authenticated
  USING (public.is_staff_writer()) WITH CHECK (public.is_staff_writer());

-- ============================================================
-- 7. settings (berisi API key WhatsApp) — hanya admin.
-- Server membaca lewat get_wa_config() dengan service role.
-- ============================================================
DROP POLICY IF EXISTS "Enable full access for authenticated users only" ON public.settings;

DROP POLICY IF EXISTS "settings_admin_all" ON public.settings;
CREATE POLICY "settings_admin_all" ON public.settings
  FOR ALL TO authenticated
  USING (public.is_makt_admin()) WITH CHECK (public.is_makt_admin());

-- ============================================================
-- 8. Sapu bersih: semua policy lain di schema public yang masih
--    `TO authenticated USING (true)` / `WITH CHECK (true)` diubah agar
--    butuh staff yang di-approve. Mencakup tabel modul baru (jenis_event,
--    workflow_approval, organizations, event_requests, meeting_*, events, ...)
--    termasuk policy yang dibuat langsung di dashboard tanpa migration.
--    - SELECT          -> is_approved_staff()
--    - INSERT/UPDATE/DELETE -> is_staff_writer()
--    - ALL             -> is_staff_writer(), plus policy SELECT terpisah
--                         "<nama> (staff read)" agar role viewer tetap bisa baca.
-- ============================================================
DO $$
DECLARE
  p RECORD;
  read_name TEXT;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND roles = ARRAY['authenticated']::name[]
      AND COALESCE(qual, 'true') = 'true'
      AND COALESCE(with_check, 'true') = 'true'
  LOOP
    IF p.cmd = 'SELECT' THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (public.is_approved_staff())',
                     p.policyname, p.schemaname, p.tablename);
    ELSIF p.cmd = 'INSERT' THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK (public.is_staff_writer())',
                     p.policyname, p.schemaname, p.tablename);
    ELSIF p.cmd = 'DELETE' THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (public.is_staff_writer())',
                     p.policyname, p.schemaname, p.tablename);
    ELSE -- UPDATE / ALL
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (public.is_staff_writer()) WITH CHECK (public.is_staff_writer())',
                     p.policyname, p.schemaname, p.tablename);
      IF p.cmd = 'ALL' THEN
        read_name := left(p.policyname, 48) || ' (staff read)';
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', read_name, p.schemaname, p.tablename);
        EXECUTE format('CREATE POLICY %I ON %I.%I FOR SELECT TO authenticated USING (public.is_approved_staff())',
                       read_name, p.schemaname, p.tablename);
      END IF;
    END IF;
    RAISE NOTICE 'Diperketat: %.% "%" (%)', p.schemaname, p.tablename, p.policyname, p.cmd;
  END LOOP;
END $$;

-- ============================================================
-- Verifikasi setelah dijalankan (harus 0 baris):
--
-- SELECT tablename, policyname, roles, cmd, qual
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename IN ('pengajuan_peminjaman','pengajuan_timeline','approval_logs','participants','settings')
--   AND (roles @> ARRAY['public']::name[] OR roles @> ARRAY['anon']::name[])
--   AND cmd IN ('SELECT','ALL');
--
-- SELECT tablename, policyname, cmd FROM pg_policies
-- WHERE schemaname = 'public' AND roles @> ARRAY['authenticated']::name[]
--   AND (qual = 'true' OR with_check = 'true');
-- ============================================================
