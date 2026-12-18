-- Harden Student Result Portal attempt logging and make the per-admission limit concurrency-safe.
-- Existing attempt history is preserved; this migration does not modify student or result records.

CREATE OR REPLACE FUNCTION public.school_lookup_student_result(
  p_admission_no text,
  p_pin text,
  p_session text DEFAULT NULL::text,
  p_term text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_student public.school_students%rowtype;
  v_failed_attempts integer;
  v_ok boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_report_stats jsonb := '[]'::jsonb;
  v_admission_no text := trim(coalesce(p_admission_no, ''));
BEGIN
  -- A blank admission number cannot be associated with a useful attempt record.
  IF v_admission_no = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Admission number or PIN is incorrect.');
  END IF;

  -- Serialize requests for the same admission number so parallel requests
  -- cannot all pass the eight-failure check at the same time.
  PERFORM pg_advisory_xact_lock(hashtextextended(lower(v_admission_no), 0));

  SELECT count(*) INTO v_failed_attempts
  FROM public.student_portal_attempts a
  WHERE lower(a.admission_no) = lower(v_admission_no)
    AND a.succeeded = false
    AND a.attempted_at > now() - interval '15 minutes';

  IF v_failed_attempts >= 8 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Too many attempts. Please try again later.');
  END IF;

  -- Record malformed PIN submissions too, so changing PIN length/characters
  -- cannot bypass the failed-attempt counter.
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN
    INSERT INTO public.student_portal_attempts (admission_no, succeeded)
    VALUES (v_admission_no, false);
    RETURN jsonb_build_object('ok', false, 'error', 'Admission number or PIN is incorrect.');
  END IF;

  SELECT * INTO v_student
  FROM public.school_students s
  WHERE lower(s.admission_no) = lower(v_admission_no);

  IF FOUND AND v_student.pin_salt IS NOT NULL AND v_student.pin_hash IS NOT NULL THEN
    v_ok := encode(digest(v_student.pin_salt || ':' || p_pin, 'sha256'), 'hex') = v_student.pin_hash;
  END IF;

  INSERT INTO public.student_portal_attempts (admission_no, succeeded)
  VALUES (v_admission_no, v_ok);

  IF NOT v_ok THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Admission number or PIN is incorrect.');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'subject', r.subject, 'session', r.session, 'term', r.term,
    'ca1', r.ca1, 'ca2', r.ca2, 'exam', r.exam, 'total', r.total
  ) ORDER BY r.term, r.subject), '[]'::jsonb)
  INTO v_results
  FROM public.school_results r
  WHERE r.student_id = v_student.id AND r.published = true
    AND (p_session IS NULL OR p_session = '' OR r.session = p_session)
    AND (p_term IS NULL OR p_term = '' OR r.term = p_term);

  -- Return only this student's dense rank and the published-result cohort size.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'session', chosen.session, 'term', chosen.term,
    'position', stats.position, 'classSize', stats.class_size
  ) ORDER BY chosen.session, chosen.term), '[]'::jsonb)
  INTO v_report_stats
  FROM (
    SELECT DISTINCT r.session, r.term
    FROM public.school_results r
    WHERE r.student_id = v_student.id AND r.published = true
      AND (p_session IS NULL OR p_session = '' OR r.session = p_session)
      AND (p_term IS NULL OR p_term = '' OR r.term = p_term)
  ) chosen
  CROSS JOIN LATERAL (
    WITH student_averages AS (
      SELECT r.student_id, avg(r.total)::numeric AS average
      FROM public.school_results r
      WHERE r.class_name = v_student.class_name
        AND r.session IS NOT DISTINCT FROM chosen.session
        AND r.term IS NOT DISTINCT FROM chosen.term
        AND r.published = true
      GROUP BY r.student_id
    ),
    my_average AS (
      SELECT average FROM student_averages WHERE student_id = v_student.id
    )
    SELECT count(*)::integer AS class_size,
      (count(DISTINCT a.average) FILTER (WHERE a.average > mine.average) + 1)::integer AS position
    FROM student_averages a CROSS JOIN my_average mine
  ) stats;

  RETURN jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object(
      'id', v_student.id, 'fullName', v_student.full_name,
      'admissionNo', v_student.admission_no, 'className', v_student.class_name
    ),
    'results', v_results, 'reportStats', v_report_stats
  );
END;
$function$;
