-- ============================================================
-- 25: Tutup RPC yang membocorkan API key WhatsApp
-- ------------------------------------------------------------
-- get_wa_config() dan get_user_profile_by_event() adalah SECURITY DEFINER
-- dan secara default bisa dieksekusi PUBLIC (termasuk role anon).
-- Siapa pun dengan anon key bisa membaca api_key XSender & seluruh baris
-- user_profiles. Sekarang hanya service_role (server) yang boleh memanggil.
-- Aplikasi sudah diubah untuk memanggil keduanya lewat admin client.
-- ============================================================

REVOKE EXECUTE ON FUNCTION public.get_wa_config() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_wa_config() TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_user_profile_by_event(UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_user_profile_by_event(UUID) TO service_role;
