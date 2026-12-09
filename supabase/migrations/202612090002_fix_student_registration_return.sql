-- Fix student registration: the legacy registration RPC returns a JSON object,
-- not a school_students composite row. Extract its UUID before updating profile fields.
CREATE OR REPLACE FUNCTION public.school_register_student_with_profile(
  p_full_name text,
  p_class_name text,
  p_gender text,
  p_guardian text DEFAULT '',
  p_phone text DEFAULT '',
  p_date_of_birth text DEFAULT '',
  p_home_address text DEFAULT ''
)
RETURNS public.school_students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_registered jsonb;
  v_student public.school_students;
  v_student_id uuid;
BEGIN
  v_registered := to_jsonb(public.school_register_student(
    p_full_name,
    p_class_name,
    p_gender,
    COALESCE(p_guardian, ''),
    COALESCE(p_phone, '')
  ));

  v_student_id := NULLIF(v_registered->>'id', '')::uuid;

  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Student registration did not return a valid student ID.';
  END IF;

  UPDATE public.school_students
  SET date_of_birth = NULLIF(p_date_of_birth, '')::date,
      home_address = NULLIF(BTRIM(p_home_address), '')
  WHERE id = v_student_id
  RETURNING * INTO v_student;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The newly registered student record could not be found.';
  END IF;

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) TO authenticated;
