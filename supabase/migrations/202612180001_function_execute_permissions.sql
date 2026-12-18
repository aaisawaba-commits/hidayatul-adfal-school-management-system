-- Restrict direct EXECUTE access to internal helper and trigger functions.
-- Keep authenticated/service_role access for application and backend helpers.
-- Keep school_lookup_student_result available to anon/authenticated for the public portal.

BEGIN;

-- Internal authorization and role helper functions.
REVOKE EXECUTE ON FUNCTION public.school_can_access_class(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_access_class(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_access_results(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_access_results(text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_enter_results(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_enter_results(text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_manage_attendance(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_manage_attendance(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_manage_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_manage_profile(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_manage_section(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_manage_section(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_manage_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_manage_staff(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_manage_student(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_manage_student(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_can_publish_results(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_can_publish_results(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_current_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_current_role() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_is_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_class_section(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_class_section(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_role_rank(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_role_rank(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.school_role_section(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_role_section(text) TO authenticated, service_role;

-- Owner-only holiday listing: restore the grants lost when the function was recreated.
REVOKE EXECUTE ON FUNCTION public.school_staff_list_holidays(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_staff_list_holidays(date, date) TO authenticated, service_role;

-- Trigger functions: existing triggers continue to invoke these functions.
-- Direct RPC execution is not required.
REVOKE EXECUTE ON FUNCTION public.handle_new_school_user() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.school_fill_score_deletion_admission_no() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.school_guard_result_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
