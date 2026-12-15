-- Database-side search and pagination for the score deletion audit log.
-- The existing school_get_score_deletion_history function is intentionally preserved.
CREATE OR REPLACE FUNCTION public.school_get_score_deletion_history_page(
    p_search text,
    p_class_name text,
    p_subject text,
    p_session text,
    p_term text,
    p_limit integer,
    p_offset integer
)
RETURNS TABLE(
    id uuid,
    batch_id uuid,
    deleted_by uuid,
    deleted_by_name text,
    deleted_role text,
    deleted_at timestamp with time zone,
    student_id uuid,
    student_name text,
    admission_no text,
    class_name text,
    subject text,
    session text,
    term text,
    ca1 numeric,
    ca2 numeric,
    exam numeric,
    total numeric,
    published boolean,
    total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_role text;
BEGIN
    SELECT role INTO v_role
    FROM public.profiles
    WHERE profiles.id = auth.uid()
      AND is_active = true;

    IF v_role IS NULL THEN
        RAISE EXCEPTION 'Active school account required.';
    END IF;

    IF v_role NOT IN (
        'owner',
        'principal_senior',
        'principal_junior',
        'exam_officer_junior'
    ) THEN
        RAISE EXCEPTION 'You are not authorized to view deletion history.';
    END IF;

    RETURN QUERY
    WITH filtered AS (
        SELECT
            a.id,
            a.batch_id,
            a.deleted_by,
            COALESCE(p.full_name, a.deleted_by::text) AS deleted_by_name,
            a.deleted_role,
            a.deleted_at,
            a.student_id,
            a.student_name,
            a.admission_no,
            a.class_name,
            a.subject,
            a.session,
            a.term,
            NULLIF(a.deleted_record->>'ca1','')::numeric AS ca1,
            NULLIF(a.deleted_record->>'ca2','')::numeric AS ca2,
            NULLIF(a.deleted_record->>'exam','')::numeric AS exam,
            NULLIF(a.deleted_record->>'total','')::numeric AS total,
            COALESCE((a.deleted_record->>'published')::boolean, false) AS published
        FROM public.school_score_deletion_audit a
        LEFT JOIN public.profiles p ON p.id = a.deleted_by
        WHERE
            (NULLIF(btrim(p_search), '') IS NULL OR concat_ws(' ',
                a.student_name,
                a.admission_no,
                a.class_name,
                a.subject,
                a.session,
                a.term,
                p.full_name,
                a.deleted_role,
                a.deleted_by::text
            ) ILIKE '%' || btrim(p_search) || '%')
            AND (p_class_name IS NULL OR a.class_name = p_class_name)
            AND (p_subject IS NULL OR a.subject = p_subject)
            AND (p_session IS NULL OR a.session = p_session)
            AND (p_term IS NULL OR a.term = p_term)
    )
    SELECT
        f.id,
        f.batch_id,
        f.deleted_by,
        f.deleted_by_name,
        f.deleted_role,
        f.deleted_at,
        f.student_id,
        f.student_name,
        f.admission_no,
        f.class_name,
        f.subject,
        f.session,
        f.term,
        f.ca1,
        f.ca2,
        f.exam,
        f.total,
        f.published,
        count(*) OVER() AS total_count
    FROM filtered f
    ORDER BY f.deleted_at DESC, f.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
    OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.school_get_score_deletion_history_page(text, text, text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_get_score_deletion_history_page(text, text, text, text, text, integer, integer) TO authenticated;
