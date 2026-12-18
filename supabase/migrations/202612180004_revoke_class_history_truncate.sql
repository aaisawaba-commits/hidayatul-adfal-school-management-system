-- Restrict destructive table-level privilege on student class history.
-- RLS does not protect against TRUNCATE, so only remove that privilege.
-- Promotion history inserts and authorized reads remain unchanged.
REVOKE TRUNCATE ON TABLE public.school_student_class_history FROM anon, authenticated;
