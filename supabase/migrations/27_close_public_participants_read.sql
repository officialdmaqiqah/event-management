-- ============================================================
-- 27: Tutup baca publik tabel participants
-- ------------------------------------------------------------
-- Policy "Public can view ticket" (dibuat manual lewat dashboard, tidak ada di
-- migration lain) adalah SELECT TO public USING (true): siapa pun dengan key
-- publik bisa men-dump nama, nomor WA dan kode tiket semua peserta.
--
-- Halaman publik (pendaftaran, absen, tiket, dasbor panitia, scanner) sekarang
-- membaca & check-in lewat server (src/app/actions/publicParticipants.ts),
-- jadi policy ini tidak dibutuhkan lagi. Insert publik tetap diizinkan oleh
-- "Public can insert participants" / "Public can insert internal participants".
-- Staff tetap pakai participants_staff_read / participants_staff_write (migration 26).
--
-- URUTAN DEPLOY: deploy kode aplikasi dulu, BARU jalankan migration ini.
-- ============================================================

DROP POLICY IF EXISTS "Public can view ticket" ON public.participants;

-- Verifikasi (harus 0 baris):
-- SELECT policyname FROM pg_policies
-- WHERE schemaname = 'public' AND tablename = 'participants'
--   AND cmd IN ('SELECT', 'ALL')
--   AND (roles @> ARRAY['public']::name[] OR roles @> ARRAY['anon']::name[]);
