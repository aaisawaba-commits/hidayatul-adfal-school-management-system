-- Add birth date and home address to student records without changing existing rows.
ALTER TABLE public.school_students
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS home_address text;

-- Preserve the existing registration function's role checks and admission-number logic.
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
  v_student public.school_students;
BEGIN
  SELECT * INTO v_student
  FROM public.school_register_student(
    p_full_name,
    p_class_name,
    p_gender,
    COALESCE(p_guardian, ''),
    COALESCE(p_phone, '')
  );

  UPDATE public.school_students
  SET date_of_birth = NULLIF(p_date_of_birth, '')::date,
      home_address = NULLIF(BTRIM(p_home_address), '')
  WHERE id = v_student.id
  RETURNING * INTO v_student;

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) TO authenticated;
