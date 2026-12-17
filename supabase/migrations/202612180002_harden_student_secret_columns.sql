-- Protect student PIN material at the database boundary.
-- Registration RPCs return the public student profile only; sensitive values are
-- nulled in the returned composite, without changing the stored student row.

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

  -- Do not expose PIN hashes, salts, or exam-token fingerprints in RPC output.
  v_student.pin_salt := NULL;
  v_student.pin_hash := NULL;
  v_student.exam_token_fingerprint := NULL;

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_register_student_with_profile(text, text, text, text, text, text, text) TO authenticated;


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
  ELSE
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
  END IF;

  -- Also sanitize the idempotent retry path before returning the composite.
  v_student.pin_salt := NULL;
  v_student.pin_hash := NULL;
  v_student.exam_token_fingerprint := NULL;

  RETURN v_student;
END;
$function$;

REVOKE ALL ON FUNCTION public.school_register_student_with_request(text, text, text, text, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_register_student_with_request(text, text, text, text, text, text, text, uuid) TO authenticated;


-- Remove table-wide SELECT from client roles, then allow only non-secret columns.
-- service_role and database-owner privileges are intentionally left unchanged.
REVOKE SELECT ON TABLE public.school_students FROM PUBLIC, anon, authenticated;
REVOKE SELECT (pin_salt, pin_hash, exam_token_fingerprint)
  ON TABLE public.school_students FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  id,
  admission_no,
  full_name,
  class_name,
  gender,
  guardian,
  phone,
  created_at,
  updated_at,
  archived_at,
  date_of_birth,
  home_address
)
ON TABLE public.school_students TO authenticated;
