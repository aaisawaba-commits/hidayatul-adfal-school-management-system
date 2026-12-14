import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const escapeText = (value: unknown) => String(value ?? "")
  .replace(/&/g, "&")
  .replace(/\r?\n/g, " ")
  .trim();

const response = (body: string) => new Response(body, {
  status: 200,
  headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  },
});

const message = (title: string, detail: string) =>
  response(`HIDAYATUL ADFAL SCHOOL

${title}

${detail}`);

Deno.serve(async (req) => {
  if (req.method !== "GET") {
    return message("REPORT NOT VERIFIED", "Please scan the QR code printed on the report card.");
  }

  const url = new URL(req.url);
  const studentId = url.searchParams.get("student_id") || "";
  const session = (url.searchParams.get("session") || "").trim().slice(0, 30);
  const term = (url.searchParams.get("term") || "").trim().slice(0, 30);

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId) || !session || !term) {
    return message("REPORT NOT VERIFIED", "The QR code details are incomplete or invalid.");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) {
    return message("VERIFICATION UNAVAILABLE", "Please contact the school.");
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: student, error: studentError } = await admin
    .from("school_students")
    .select("id,admission_no,full_name,class_name")
    .eq("id", studentId)
    .maybeSingle();

  if (studentError || !student) {
    return message("REPORT NOT VERIFIED", "No matching student record was found. Please contact the school.");
  }

  const { data: result, error: resultError } = await admin
    .from("school_results")
    .select("id")
    .eq("student_id", studentId)
    .eq("session", session)
    .eq("term", term)
    .eq("published", true)
    .limit(1)
    .maybeSingle();

  if (resultError || !result) {
    return message("REPORT NOT VERIFIED", "No published result matches this student, session and term. Please contact the school.");
  }

  return response(`HIDAYATUL ADFAL SCHOOL

REPORT CARD VERIFIED

Student: ${escapeText(student.full_name)}
Admission No.: ${escapeText(student.admission_no)}
Class: ${escapeText(student.class_name)}
Session: ${escapeText(session)}
Term: ${escapeText(term)}

This report card is authentic.
Marks and private academic details are not displayed.`);
});
