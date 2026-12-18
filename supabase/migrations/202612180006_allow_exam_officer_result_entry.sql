-- Allow section exam officers to insert results within their authorized section.
-- Their existing publish permission is reused so section boundaries stay enforced.
-- This changes only the permission function; no school records are modified.

CREATE OR REPLACE FUNCTION public.school_can_enter_results(p_class_name text, p_subject text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.school_current_role();
BEGIN
  IF public.school_can_manage_section(p_class_name) THEN
    RETURN true;
  END IF;

  IF v_role IN (
    'exam_officer_primary',
    'exam_officer_junior',
    'exam_officer'
  ) THEN
    RETURN public.school_can_publish_results(p_class_name);
  END IF;

  IF v_role = 'teacher' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.school_assignments a
      WHERE a.user_id = auth.uid()
        AND a.class_name = p_class_name
        AND a.kind = 'subject'
        AND lower(a.subject) = lower(p_subject)
    );
  END IF;

  RETURN false;
END;
$function$;
