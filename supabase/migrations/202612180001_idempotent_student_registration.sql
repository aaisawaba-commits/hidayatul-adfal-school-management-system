-- Idempotent student registration for online/offline retries.
-- Each signed-in staff account may safely retry the same registration request ID.
CREATE TABLE IF NOT EXISTS public.school_student_registration_requests (
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.school_students(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, request_id)
);

ALTER TABLE public.school_student_registration_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.school_student_registration_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.school_register_student_with_request(
  p_full_name text,
  p_class_name text,
  p_gender text,
  p_guardian text DEFAULT '',
  p_phone text DEFAULT '',
  p_date_of_birth text DEFAULT '',
  p_home_address text DEFAULT '',
  p_request_id uuid DEFAULT NULL
)
RETURNS public.school_students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_student_id uuid;
  v_student public.school_students;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to register a student.';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'A valid student registration request ID is required.';
  END IF;

  -- Serialize duplicate deliveries of the same request from this account.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor_id::text || ':' || p_request_id::text, 0));

  SELECT student_id INTO v_student_id
  FROM public.school_student_registration_requests
  WHERE actor_id = v_actor_id AND request_id = p_request_id;

  IF v_student_id IS NOT NULL THEN
    SELECT * INTO v_student
    FROM public.school_students
    WHERE id = v_student_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The student linked to this registration request could not be found.';
    END IF;

    RETURN v_student;
  END IF;

  -- Reuse the existing registration routine so its current role checks and
  -- admission-number generation rules remain authoritative.
  v_student := public.school_register_student_with_profile(
    p_full_name,
    p_class_name,
    p_gender,
    COALESCE(p_guardian, ''),
    COALESCE(p_phone, ''),
    COALESCE(p_date_of_birth, ''),
    COALESCE(p_home_address, '')
  );

  INSERT INTO public.school_student_registration_requests (actor_id, request_id, student_id)
  VALUES (v_actor_id, p_request_id, v_student.id);

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_with_request(text, text, text, text, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_register_student_with_request(text, text, text, text, text, text, text, uuid) TO authenticated;
