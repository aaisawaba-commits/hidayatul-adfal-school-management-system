-- Make student registration safe to retry after an interrupted network response.
-- A request key is scoped to the signed-in staff member and committed atomically
-- with the student row, so a retry returns the original student instead of
-- creating another admission record.

CREATE TABLE IF NOT EXISTS public.school_student_registration_requests (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  student_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_student_registration_requests_pkey PRIMARY KEY (actor_id, request_id)
);

ALTER TABLE public.school_student_registration_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.school_student_registration_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.school_register_student_idempotent(
  p_request_id uuid,
  p_full_name text,
  p_class_name text,
  p_gender text,
  p_guardian text,
  p_phone text,
  p_date_of_birth text,
  p_home_address text
)
RETURNS public.school_students
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor_id uuid;
  v_existing_student_id uuid;
  v_student public.school_students;
BEGIN
  v_actor_id := auth.uid();

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Please sign in before registering a student.';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'A valid student registration request key is required.';
  END IF;

  -- Serialize identical keys for this staff account, including concurrent retries.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_actor_id::text || ':' || p_request_id::text, 0)
  );

  SELECT request.student_id
  INTO v_existing_student_id
  FROM public.school_student_registration_requests AS request
  WHERE request.actor_id = v_actor_id
    AND request.request_id = p_request_id;

  IF FOUND THEN
    SELECT student.*
    INTO v_student
    FROM public.school_students AS student
    WHERE student.id = v_existing_student_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'This registration was already completed, but its student record is no longer available. Contact the school administrator before retrying.';
    END IF;

    RETURN v_student;
  END IF;

  -- Keep all existing admission-number generation and role checks in the
  -- established registration function.
  v_student := public.school_register_student_with_profile(
    p_full_name,
    p_class_name,
    p_gender,
    COALESCE(p_guardian, ''),
    COALESCE(p_phone, ''),
    COALESCE(p_date_of_birth, ''),
    COALESCE(p_home_address, '')
  );

  INSERT INTO public.school_student_registration_requests (
    actor_id, request_id, student_id
  ) VALUES (
    v_actor_id, p_request_id, v_student.id
  );

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_idempotent(uuid, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_register_student_idempotent(uuid, text, text, text, text, text, text, text) TO authenticated;
