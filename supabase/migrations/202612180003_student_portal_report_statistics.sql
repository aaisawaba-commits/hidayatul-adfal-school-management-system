-- Securely add per-session/term ranking metadata to the Student Result Portal.
-- Only aggregate position and eligible class size are returned; other students' marks and identities are never exposed.
CREATE OR REPLACE FUNCTION public.school_lookup_student_result(
  p_admission_no text,
  p_pin text,
  p_session text DEFAULT NULL::text,
  p_term text DEFAULT NULL::text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_student public.school_students%rowtype;
  v_failed_attempts integer;
  v_ok boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_report_stats jsonb := '[]'::jsonb;
begin
  if trim(coalesce(p_admission_no, '')) = '' or p_pin !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'error', 'Admission number or PIN is incorrect.');
  end if;

  select count(*) into v_failed_attempts
  from public.student_portal_attempts a
  where lower(a.admission_no) = lower(trim(p_admission_no))
    and a.succeeded = false
    and a.attempted_at > now() - interval '15 minutes';
  if v_failed_attempts >= 8 then
    return jsonb_build_object('ok', false, 'error', 'Too many attempts. Please try again later.');
  end if;

  select * into v_student from public.school_students s
  where lower(s.admission_no) = lower(trim(p_admission_no));

  if found and v_student.pin_salt is not null and v_student.pin_hash is not null then
    v_ok := encode(digest(v_student.pin_salt || ':' || p_pin, 'sha256'), 'hex') = v_student.pin_hash;
  end if;
  insert into public.student_portal_attempts (admission_no, succeeded) values (trim(p_admission_no), v_ok);
  if not v_ok then
    return jsonb_build_object('ok', false, 'error', 'Admission number or PIN is incorrect.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'subject', r.subject, 'session', r.session, 'term', r.term,
    'ca1', r.ca1, 'ca2', r.ca2, 'exam', r.exam, 'total', r.total
  ) order by r.term, r.subject), '[]'::jsonb)
  into v_results
  from public.school_results r
  where r.student_id = v_student.id and r.published = true
    and (p_session is null or p_session = '' or r.session = p_session)
    and (p_term is null or p_term = '' or r.term = p_term);

  -- Return only this student's dense rank and the published-result cohort size.
  select coalesce(jsonb_agg(jsonb_build_object(
    'session', chosen.session, 'term', chosen.term,
    'position', stats.position, 'classSize', stats.class_size
  ) order by chosen.session, chosen.term), '[]'::jsonb)
  into v_report_stats
  from (
    select distinct r.session, r.term
    from public.school_results r
    where r.student_id = v_student.id and r.published = true
      and (p_session is null or p_session = '' or r.session = p_session)
      and (p_term is null or p_term = '' or r.term = p_term)
  ) chosen
  cross join lateral (
    with student_averages as (
      select r.student_id, avg(r.total)::numeric as average
      from public.school_results r
      where r.class_name = v_student.class_name
        and r.session is not distinct from chosen.session
        and r.term is not distinct from chosen.term
        and r.published = true
      group by r.student_id
    ),
    my_average as (
      select average from student_averages where student_id = v_student.id
    )
    select count(*)::integer as class_size,
      (count(distinct a.average) filter (where a.average > mine.average) + 1)::integer as position
    from student_averages a cross join my_average mine
  ) stats;

  return jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object(
      'id', v_student.id, 'fullName', v_student.full_name,
      'admissionNo', v_student.admission_no, 'className', v_student.class_name
    ),
    'results', v_results, 'reportStats', v_report_stats
  );
end;
$function$;
