import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));

const page = (title: string, content: string, valid = false) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · Hidayatul Adfal</title><style>
  *{box-sizing:border-box}body{margin:0;padding:28px 16px;background:#f3f7f3;color:#183c2c;font:16px Arial,sans-serif}.card{max-width:520px;margin:30px auto;background:#fff;border:1px solid #dbe7dc;border-radius:16px;padding:28px;box-shadow:0 12px 35px #163d2512;text-align:center}.mark{width:58px;height:58px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:${valid?"#e1f3e6":"#fff0ed"};color:${valid?"#17633b":"#a83232"};font-size:30px;font-weight:bold}.eyebrow{font-size:11px;letter-spacing:1.5px;color:#a47b36;font-weight:bold}h1{font-size:23px;margin:10px 0}p{color:#647469;line-height:1.5}.details{margin-top:22px;text-align:left;border-top:1px solid #e6eee7}.details div{display:flex;justify-content:space-between;gap:18px;padding:12px 0;border-bottom:1px solid #edf1ed}.details b{color:#516558;font-size:13px}.details span{font-weight:bold;text-align:right;font-size:13px}.note{font-size:12px;margin-top:20px}
  </style></head><body><main class="card"><div class="mark">${valid?"✓":"!"}</div><div class="eyebrow">HIDAYATUL ADFAL SCHOOL</div><h1>${escapeHtml(title)}</h1>${content}</main></body></html>`,
  { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
);

Deno.serve(async (req) => {
  if (req.method !== "GET") return page("Invalid verification request", "<p>Please scan the QR code printed on the report card.</p>");
  const url = new URL(req.url);
  const studentId = url.searchParams.get("student_id") || "";
  const session = (url.searchParams.get("session") || "").trim().slice(0, 30);
  const term = (url.searchParams.get("term") || "").trim().slice(0, 30);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId) || !session || !term) {
    return page("Report not verified", "<p>The QR code details are incomplete or invalid.</p>");
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) return page("Verification unavailable", "<p>The school verification service is temporarily unavailable. Please contact the school.</p>");
  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: student, error: studentError } = await admin.from("school_students")
    .select("id,admission_no,full_name,class_name").eq("id", studentId).maybeSingle();
  if (studentError || !student) return page("Report not verified", "<p>No matching student record was found. Please contact the school.</p>");
  const { data: result, error: resultError } = await admin.from("school_results")
    .select("id").eq("student_id", studentId).eq("session", session).eq("term", term).eq("published", true).limit(1).maybeSingle();
  if (resultError || !result) return page("Report not verified", "<p>No published result matches this student, session and term. Please contact the school.</p>");
  const details = `<p>This report matches a student record and published result in the school system.</p><div class="details"><div><b>Student</b><span>${escapeHtml(student.full_name)}</span></div><div><b>Admission No.</b><span>${escapeHtml(student.admission_no)}</span></div><div><b>Class</b><span>${escapeHtml(student.class_name)}</span></div><div><b>Session</b><span>${escapeHtml(session)}</span></div><div><b>Term</b><span>${escapeHtml(term)}</span></div></div><p class="note">This page confirms the report record only. It does not display marks or private academic details.</p>`;
  return page("Authentic report record", details, true);
});
