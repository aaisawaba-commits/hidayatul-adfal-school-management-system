-- Allow section principals to correct published marks only within their own section.
-- Keep result identity, ownership, and publication metadata immutable for section principals.
-- Owner, global principal, and headmaster retain their existing administrative correction path.
-- This changes only the result-update guard function; no school records are modified.

CREATE OR REPLACE FUNCTION public.school_guard_result_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.school_current_role();
  v_restricted_publisher boolean := v_role IN (
    'exam_officer_primary',
    'exam_officer_junior',
    'exam_officer',
    'headmaster_primary'
  );
  v_section_principal boolean := v_role IN (
    'principal_junior',
    'principal_senior'
  );
BEGIN
  IF v_restricted_publisher THEN

    IF NOT public.school_can_publish_results(old.class_name)
      OR new.student_id IS DISTINCT FROM old.student_id
      OR new.student_name IS DISTINCT FROM old.student_name
      OR new.class_name IS DISTINCT FROM old.class_name
      OR new.subject IS DISTINCT FROM old.subject
      OR new.session IS DISTINCT FROM old.session
      OR new.term IS DISTINCT FROM old.term
      OR new.created_by IS DISTINCT FROM old.created_by
      OR new.created_at IS DISTINCT FROM old.created_at
      OR (
        old.published IS TRUE
        AND (
          new.ca1 IS DISTINCT FROM old.ca1
          OR new.ca2 IS DISTINCT FROM old.ca2
          OR new.exam IS DISTINCT FROM old.exam
        )
      )
      OR (
        new.published IS DISTINCT FROM old.published
        AND (
          new.published IS DISTINCT FROM true
          OR new.ca1 IS DISTINCT FROM old.ca1
          OR new.ca2 IS DISTINCT FROM old.ca2
          OR new.exam IS DISTINCT FROM old.exam
        )
      )
    THEN
      RAISE EXCEPTION
        'Published marks are locked. Only the owner, principal or headmaster can correct them.';
    END IF;

  ELSIF v_section_principal THEN

    IF NOT public.school_can_manage_section(old.class_name)
      OR new.id IS DISTINCT FROM old.id
      OR new.student_id IS DISTINCT FROM old.student_id
      OR new.student_name IS DISTINCT FROM old.student_name
      OR new.class_name IS DISTINCT FROM old.class_name
      OR new.subject IS DISTINCT FROM old.subject
      OR new.session IS DISTINCT FROM old.session
      OR new.term IS DISTINCT FROM old.term
      OR new.created_by IS DISTINCT FROM old.created_by
      OR new.created_at IS DISTINCT FROM old.created_at
      OR new.published IS DISTINCT FROM old.published
      OR new.published_at IS DISTINCT FROM old.published_at
    THEN
      RAISE EXCEPTION
        'Section principals can correct marks only within their own section.';
    END IF;

  ELSIF NOT public.school_is_admin() THEN
    RAISE EXCEPTION
      'You do not have permission to change examination results.';
  END IF;

  RETURN new;
END;
$function$;
