import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@^9";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";
const sectionForClass = (value: string) => {
  const name = value.trim().toLowerCase();
  if (name.startsWith("primary") || name.startsWith("pri")) return "primary";
  if (name.startsWith("js") || name.startsWith("jss") || name.startsWith("junior")) return "junior";
  if (name.startsWith("ss") || name.startsWith("senior")) return "senior";
  return "";
};
const sectionForRole = (role: string) =>
  role === "exam_officer_primary" || role === "headmaster_primary" ? "primary" :
  role === "exam_officer_junior" || role === "principal_junior" ? "junior" :
  role === "exam_officer" || role === "exam_officer_senior" || role === "principal_senior" ? "senior" : "";
const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c] as string));
const dateInLagos = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);
const shiftDate = (dateText: string, days: number) => {
  const date = new Date(dateText + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKeys = [
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  Deno.env.get("SUPABASE_SECRET_KEY"),
].filter((key): key is string => Boolean(key));
const serviceKey = serviceKeys[0]!;
const cronSecret = Deno.env.get("PARENT_NOTIFICATIONS_CRON_SECRET") || "";
const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const areParentEmailsEnabled = async () => {
  // Read the current school-wide setting for each invocation so a warm
  // Edge Function instance never keeps a stale ON/OFF value between requests.
  const { data, error } = await admin.from("school_parent_email_settings")
    .select("email_enabled").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data ? data.email_enabled === true : true;
};

const isSchoolEmailManager = async (userId: string) => {
  const { data, error } = await admin.from("profiles")
    .select("role,is_active").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data?.is_active === true && ["owner", "principal", "headmaster"].includes(String(data.role || ""));
};

const getParentEmailSettings = async (actorId: string) => {
  if (!(await isSchoolEmailManager(actorId))) throw new Error("Only the active Owner, Principal or Headmaster can view parent email settings.");
  const { data: global, error: globalError } = await admin.from("school_parent_email_settings")
    .select("email_enabled").eq("id", 1).single();
  if (globalError) throw globalError;
  const { data: parents, error: parentsError } = await admin.from("profiles")
    .select("id,email,full_name,phone,is_active").eq("role", "parent").order("full_name");
  if (parentsError) throw parentsError;
  const parentIds = (parents || []).map((row: any) => String(row.id));
  const [preferencesResult, linksResult] = await Promise.all([
    parentIds.length
      ? admin.from("school_parent_email_preferences").select("parent_user_id,email_enabled").in("parent_user_id", parentIds)
      : Promise.resolve({ data: [], error: null } as any),
    parentIds.length
      ? admin.from("school_parent_links").select("parent_user_id,student_id").in("parent_user_id", parentIds)
      : Promise.resolve({ data: [], error: null } as any),
  ]);
  if (preferencesResult.error) throw preferencesResult.error;
  if (linksResult.error) throw linksResult.error;
  const studentIds = [...new Set((linksResult.data || []).map((row: any) => String(row.student_id)))];
  const { data: students, error: studentsError } = studentIds.length
    ? await admin.from("school_students").select("id,full_name,class_name").in("id", studentIds)
    : { data: [], error: null } as any;
  if (studentsError) throw studentsError;
  const preferenceMap = new Map((preferencesResult.data || []).map((row: any) => [String(row.parent_user_id), row.email_enabled === true]));
  const studentMap = new Map((students || []).map((row: any) => [String(row.id), row]));
  const childrenByParent = new Map<string, any[]>();
  for (const link of linksResult.data || []) {
    const child = studentMap.get(String(link.student_id));
    if (!child) continue;
    const list = childrenByParent.get(String(link.parent_user_id)) || [];
    list.push({ fullName: child.full_name, className: child.class_name });
    childrenByParent.set(String(link.parent_user_id), list);
  }
  return {
    emailEnabled: global.email_enabled === true,
    parents: (parents || []).map((parent: any) => ({
      id: String(parent.id),
      name: String(parent.full_name || "Parent / Guardian"),
      email: String(parent.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school") ? "" : String(parent.email || ""),
      phone: String(parent.phone || ""),
      emailAvailable: !String(parent.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school") && !!parent.email,
      active: parent.is_active === true,
      emailEnabled: String(parent.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school") || !parent.email ? false : (preferenceMap.has(String(parent.id)) ? preferenceMap.get(String(parent.id)) : true),
      children: childrenByParent.get(String(parent.id)) || [],
    })),
  };
};

const updateParentEmailPreference = async (actorId: string, parentId: string, enabled: boolean) => {
  if (!(await isSchoolEmailManager(actorId))) throw new Error("Only the active Owner, Principal or Headmaster can change parent email settings.");
  if (!parentId || typeof enabled !== "boolean") throw new Error("Choose a parent and an ON/OFF value.");
  const { data: parent, error: parentError } = await admin.from("profiles")
    .select("id,role").eq("id", parentId).maybeSingle();
  if (parentError) throw parentError;
  if (!parent || parent.role !== "parent") throw new Error("The selected parent account could not be found.");
  const { error } = await admin.from("school_parent_email_preferences").upsert({
    parent_user_id: parentId,
    email_enabled: enabled,
    updated_by: actorId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "parent_user_id" });
  if (error) throw error;
  return { ok: true, parentId, emailEnabled: enabled };
};

const isParentEmailEnabled = async (parentId: string) => {
  const { data, error } = await admin.from("school_parent_email_preferences")
    .select("email_enabled").eq("parent_user_id", parentId).maybeSingle();
  if (error) throw error;
  return data ? data.email_enabled === true : true;
};

const sendParentEmail = async (to: string, subject: string, title: string, body: string, details: Record<string, unknown>) => {
  const gmailUser = Deno.env.get("GMAIL_USER");
  const gmailPassword = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!gmailUser || !gmailPassword) throw new Error("Gmail delivery is not configured.");
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: gmailUser, pass: gmailPassword },
  });
  const detailRows = Object.entries(details).filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `<tr><td style="padding:8px;border-bottom:1px solid #eee;color:#555">${escapeHtml(key)}</td><td style="padding:8px;border-bottom:1px solid #eee"><b>${escapeHtml(value)}</b></td></tr>`).join("");
  await transport.sendMail({
    from: `Hidayatul Adfal School <${gmailUser}>`,
    to,
    subject,
    text: title + "\n\n" + body + "\n\nHidayatul Adfal Group of School",
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033"><h2 style="color:#155e4b">Hidayatul Adfal School</h2><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p><table style="width:100%;border-collapse:collapse">${detailRows}</table><p style="margin-top:24px;color:#666">Please sign in to the Parent Portal to view the full details.</p></div>`,
  });
  await transport.close();
};

const saveAndSend = async (input: {
  parentId: string; parentEmail: string; studentId: string; type: "result_published" | "weekly_attendance" | "test" | "fee_reminder";
  eventKey: string; title: string; body: string; metadata: Record<string, unknown>; subject: string; details: Record<string, unknown>;
}) => {
  const { data: existing, error: findError } = await admin.from("school_parent_notifications")
    .select("id,email_status").eq("event_key", input.eventKey).maybeSingle();
  if (findError) throw findError;
  let notificationId = existing?.id;
  if (!existing) {
    const { data: inserted, error: insertError } = await admin.from("school_parent_notifications").insert({
      parent_user_id: input.parentId, student_id: input.studentId, notification_type: input.type,
      event_key: input.eventKey, title: input.title, body: input.body, metadata: input.metadata,
    }).select("id").single();
    if (insertError) {
      if (insertError.code !== "23505") throw insertError;
      const { data: raced, error: racedError } = await admin.from("school_parent_notifications")
        .select("id,email_status").eq("event_key", input.eventKey).single();
      if (racedError) throw racedError;
      notificationId = raced.id;
    } else notificationId = inserted.id;
  }
  if (existing?.email_status === "sent" || existing?.email_status === "skipped") return { created: false, emailed: false };
  if (input.parentEmail.toLowerCase().endsWith("@parents.hidayatuladfal.school")) {
    await admin.from("school_parent_notifications").update({
      email_status: "skipped",
      email_error: "This Parent Portal account uses phone and PIN sign-in and has no email address.",
    }).eq("id", notificationId);
    return { created: !existing, emailed: false };
  }
  if (!(await areParentEmailsEnabled())) {
    await admin.from("school_parent_notifications").update({
      email_status: "skipped",
      email_error: "Parent email messages are OFF in school settings.",
    }).eq("id", notificationId);
    return { created: !existing, emailed: false };
  }
  if (!(await isParentEmailEnabled(input.parentId))) {
    await admin.from("school_parent_notifications").update({
      email_status: "skipped",
      email_error: "Email messages are OFF for this parent account.",
    }).eq("id", notificationId);
    return { created: !existing, emailed: false };
  }
  if (!input.parentEmail) {
    await admin.from("school_parent_notifications").update({ email_status: "skipped", email_error: "Parent email address is missing." }).eq("id", notificationId);
    return { created: !existing, emailed: false };
  }
  try {
    await sendParentEmail(input.parentEmail, input.subject, input.title, input.body, input.details);
    const { error } = await admin.from("school_parent_notifications").update({
      email_status: "sent", email_sent_at: new Date().toISOString(), email_error: null,
    }).eq("id", notificationId);
    if (error) throw error;
    return { created: !existing, emailed: true };
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 500);
    await admin.from("school_parent_notifications").update({ email_status: "failed", email_error: message }).eq("id", notificationId);
    console.error("Parent notification email failed:", message);
    return { created: !existing, emailed: false, error: message };
  }
};

const getParentProfiles = async (parentIds: string[]) => {
  if (!parentIds.length) return new Map<string, string>();
  const { data, error } = await admin.from("profiles").select("id,email").in("id", [...new Set(parentIds)]);
  if (error) throw error;
  return new Map((data || []).map((row: any) => [String(row.id), String(row.email || "")]));
};

const notifyPublishedResults = async (actorId: string, session: string, term: string, resultIds: string[]) => {
  const { data: actor, error: actorError } = await admin.from("profiles").select("role,is_active").eq("id", actorId).maybeSingle();
  if (actorError || !actor?.is_active) throw new Error("Your school account is not active.");
  const role = String(actor.role || "");
  const schoolWide = ["owner", "principal", "headmaster"].includes(role);
  const section = sectionForRole(role);
  if (!schoolWide && !section) throw new Error("You are not authorized to publish results.");
  if (!resultIds.length || resultIds.length > 5000) throw new Error("No valid newly published results were supplied.");
  const allRows: any[] = [];
  for (let start = 0; ; start += 1000) {
    let query = admin.from("school_results")
      .select("id,student_id,student_name,class_name,session,term,total")
      .eq("session", session).eq("term", term).eq("published", true).in("id", resultIds)
      .range(start, start + 999);
    const { data, error } = await query;
    if (error) throw error;
    const rows = data || [];
    allRows.push(...rows);
    if (rows.length < 1000) break;
  }
  const allowedRows = allRows.filter(row => schoolWide || sectionForClass(String(row.class_name || "")) === section);
  const studentIds = [...new Set(allowedRows.map(row => String(row.student_id)).filter(Boolean))];
  if (!studentIds.length) return { notifications: 0, emailsSent: 0, emailsFailed: 0 };
  const { data: links, error: linksError } = await admin.from("school_parent_links")
    .select("parent_user_id,student_id").in("student_id", studentIds);
  if (linksError) throw linksError;
  const parentIds = [...new Set((links || []).map((row: any) => String(row.parent_user_id)))];
  const emails = await getParentProfiles(parentIds);
  let notifications = 0, emailsSent = 0, emailsFailed = 0;
  for (const link of links || []) {
    const rows = allowedRows.filter(row => String(row.student_id) === String(link.student_id));
    const parentEmail = emails.get(String(link.parent_user_id)) || "";
    for (const row of rows) {
      const studentId = String(row.student_id);
      const studentName = String(row.student_name || "Your child");
      const eventKey = [link.parent_user_id, studentId, session, term].join(":") + ":results-published";
      const result = await saveAndSend({
        parentId: String(link.parent_user_id), parentEmail, studentId, type: "result_published",
        eventKey, title: "New examination results published",
        body: `The ${term} results for ${studentName} are now available in the Parent Portal.`,
        metadata: { studentName, className: row.class_name, session, term, total: row.total },
        subject: `Results published: ${studentName}`,
        details: { Student: studentName, Class: row.class_name, Session: session, Term: term },
      });
      if (result.created) notifications++;
      if (result.emailed) emailsSent++;
      if (result.error) emailsFailed++;
    }
  }
  return { notifications, emailsSent, emailsFailed };
};

const sendWeeklyAttendance = async () => {
  const today = dateInLagos(new Date());
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const monday = shiftDate(today, -((weekday + 6) % 7));
  const { data: links, error: linksError } = await admin.from("school_parent_links").select("parent_user_id,student_id");
  if (linksError) throw linksError;
  const studentIds = [...new Set((links || []).map((row: any) => String(row.student_id)))];
  if (!studentIds.length) return { notifications: 0, emailsSent: 0, emailsFailed: 0, weekStart: monday, weekEnd: today };
  const { data: students, error: studentsError } = await admin.from("school_students")
    .select("id,full_name,class_name,admission_no").in("id", studentIds).is("archived_at", null);
  if (studentsError) throw studentsError;
  const { data: sheets, error: sheetsError } = await admin.from("school_attendance")
    .select("attendance_date,class_name,entries").gte("attendance_date", monday).lte("attendance_date", today)
    .order("attendance_date");
  if (sheetsError) throw sheetsError;
  const parentIds = [...new Set((links || []).map((row: any) => String(row.parent_user_id)))];
  const emails = await getParentProfiles(parentIds);
  let notifications = 0, emailsSent = 0, emailsFailed = 0;
  for (const link of links || []) {
    const student = (students || []).find((row: any) => String(row.id) === String(link.student_id));
    if (!student) continue;
    const records = (sheets || []).flatMap((sheet: any) =>
      sheet.class_name === student.class_name && Array.isArray(sheet.entries)
        ? sheet.entries.filter((entry: any) => String(entry.studentId) === String(student.id))
          .map((entry: any) => ({ date: sheet.attendance_date, status: String(entry.status || "Not Marked") }))
        : []
    );
    if (!records.length) continue;
    const counts = {
      Present: records.filter(row => row.status === "Present").length,
      Absent: records.filter(row => row.status === "Absent").length,
      Late: records.filter(row => row.status === "Late").length,
    };
    const eventKey = [link.parent_user_id, student.id, monday].join(":") + ":weekly-attendance";
    const result = await saveAndSend({
      parentId: String(link.parent_user_id), parentEmail: emails.get(String(link.parent_user_id)) || "",
      studentId: String(student.id), type: "weekly_attendance", eventKey,
      title: "Weekly attendance summary",
      body: `Here is this week's attendance summary for ${student.full_name}.`,
      metadata: { studentName: student.full_name, className: student.class_name, weekStart: monday, weekEnd: today, ...counts, recordedDays: records.length },
      subject: `Weekly attendance: ${student.full_name}`,
      details: { Student: student.full_name, Class: student.class_name, "Week starting": monday, "Week ending": today, Present: counts.Present, Absent: counts.Absent, Late: counts.Late, "Days recorded": records.length },
    });
    if (result.created) notifications++;
    if (result.emailed) emailsSent++;
    if (result.error) emailsFailed++;
  }
  return { notifications, emailsSent, emailsFailed, weekStart: monday, weekEnd: today };
};


const sendFeeReminders = async (actorId: string, session: string, term: string, classNameFilter: string, feeCategoryFilter: string) => {
  const { data: actor, error: actorError } = await admin.from("profiles")
    .select("role,is_active").eq("id", actorId).maybeSingle();
  if (actorError || actor?.is_active !== true) throw new Error("Your school account is not active.");
  const role = String(actor.role || "");
  const allowedRoles = ["accountant", "accountant_primary", "accountant_junior", "accountant_senior", "owner", "principal", "headmaster", "principal_junior", "principal_senior", "headmaster_primary"];
  if (!allowedRoles.includes(role)) throw new Error("You are not authorized to send School Fees reminders.");
  if (!session || !["1st Term", "2nd Term", "3rd Term"].includes(term)) throw new Error("Choose a valid academic session and term.");
  if (feeCategoryFilter && !["school_fees", "examination_fee", "pta_fee"].includes(feeCategoryFilter)) throw new Error("Choose a valid fee category.");
  const actorSection = role === "accountant_primary" || role === "headmaster_primary" ? "primary"
    : role === "accountant_junior" || role === "principal_junior" ? "junior"
    : role === "accountant_senior" || role === "principal_senior" ? "senior" : "";
  if (classNameFilter && actorSection && sectionForClass(classNameFilter) !== actorSection) {
    throw new Error("You can send reminders only for your assigned school section.");
  }
  const { data: accounts, error: accountsError } = await admin.from("school_fee_accounts")
    .select("id,student_id,student_name_snapshot,class_name,fee_category,amount_due,is_exempted")
    .eq("academic_session", session).eq("term", term);
  if (accountsError) throw accountsError;
  const scopedAccounts = (accounts || []).filter((account: any) =>
    (!actorSection || sectionForClass(String(account.class_name || "")) === actorSection) &&
    (!classNameFilter || account.class_name === classNameFilter) &&
    (!feeCategoryFilter || account.fee_category === feeCategoryFilter)
  );
  const accountIds = scopedAccounts.map((account: any) => String(account.id));
  if (!accountIds.length) return { notifications: 0, emailsSent: 0, emailsNotSent: 0, unlinkedStudents: 0, studentsReminded: 0 };
  const payments: any[] = [];
  for (let offset = 0; offset < accountIds.length; offset += 200) {
    const { data, error } = await admin.from("school_fee_payments")
      .select("account_id,amount_paid,voided_at").in("account_id", accountIds.slice(offset, offset + 200));
    if (error) throw error;
    payments.push(...(data || []));
  }
  const paidByAccount = new Map<string, number>();
  for (const payment of payments) {
    if (payment.voided_at) continue;
    const id = String(payment.account_id);
    paidByAccount.set(id, (paidByAccount.get(id) || 0) + Number(payment.amount_paid || 0));
  }
  const byStudent = new Map<string, { name: string; className: string; balances: { category: string; balance: number }[] }>();
  for (const account of scopedAccounts) {
    if (account.is_exempted) continue;
    const balance = Math.max(0, Number(account.amount_due || 0) - (paidByAccount.get(String(account.id)) || 0));
    if (balance <= 0.009) continue;
    const studentId = String(account.student_id);
    const item = byStudent.get(studentId) || {
      name: String(account.student_name_snapshot || "Student"),
      className: String(account.class_name || ""),
      balances: [],
    };
    item.balances.push({ category: String(account.fee_category), balance });
    byStudent.set(studentId, item);
  }
  const studentIds = [...byStudent.keys()];
  if (!studentIds.length) return { notifications: 0, emailsSent: 0, emailsNotSent: 0, unlinkedStudents: 0, studentsReminded: 0 };
  const { data: links, error: linksError } = await admin.from("school_parent_links")
    .select("parent_user_id,student_id").in("student_id", studentIds);
  if (linksError) throw linksError;
  const parentIds = [...new Set((links || []).map((link: any) => String(link.parent_user_id)))];
  const { data: parentProfiles, error: profilesError } = parentIds.length
    ? await admin.from("profiles").select("id,email,role,is_active").in("id", parentIds)
    : { data: [], error: null } as any;
  if (profilesError) throw profilesError;
  const parents = new Map((parentProfiles || [])
    .filter((parent: any) => parent.role === "parent" && parent.is_active === true)
    .map((parent: any) => [String(parent.id), String(parent.email || "")]));
  const today = dateInLagos(new Date());
  let notifications = 0, emailsSent = 0, emailsNotSent = 0;
  const remindedStudents = new Set<string>();
  const linkedStudents = new Set<string>();
  for (const link of links || []) {
    const studentId = String(link.student_id);
    const parentId = String(link.parent_user_id);
    const student = byStudent.get(studentId);
    const parentEmail = parents.get(parentId);
    if (!student || parentEmail === undefined) continue;
    linkedStudents.add(studentId);
    const totalOutstanding = student.balances.reduce((sum, item) => sum + item.balance, 0);
    const breakdown = student.balances.map(item =>
      (item.category === "school_fees" ? "School Fees" : item.category === "examination_fee" ? "Examination Fee" : "PTA Fee") + ": ₦" +
      item.balance.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    ).join("; ");
    const eventKey = [parentId, studentId, session, term, today, "fee-reminder"].join(":");
    const result = await saveAndSend({
      parentId, parentEmail, studentId, type: "fee_reminder", eventKey,
      title: "Outstanding school fees reminder",
      body: student.name + " has an outstanding balance of ₦" +
        totalOutstanding.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
        " for " + term + " (" + session + "). Please sign in to the Parent Portal to review the fee ledger.",
      metadata: {
        studentName: student.name, className: student.className, session, term, reminderDate: today,
        totalOutstanding, feeBreakdown: student.balances,
      },
      subject: "School fees reminder: " + student.name,
      details: {
        Student: student.name, Class: student.className, Session: session, Term: term,
        "Outstanding balance": "₦" + totalOutstanding.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        "Fee breakdown": breakdown,
      },
    });
    if (result.created) notifications++;
    if (result.emailed) emailsSent++;
    if (!result.emailed) emailsNotSent++;
    remindedStudents.add(studentId);
  }
  return {
    notifications, emailsSent, emailsNotSent,
    unlinkedStudents: Math.max(0, studentIds.length - linkedStudents.size),
    studentsReminded: remindedStudents.size,
  };
};

const sendParentTestNotification = async (parentId: string) => {
  const { data: parent, error: parentError } = await admin.from("profiles")
    .select("role,is_active,email").eq("id", parentId).maybeSingle();
  if (parentError) throw parentError;
  if (!parent || parent.role !== "parent" || parent.is_active !== true) {
    throw new Error("Only an active Parent Portal account can request a test notification.");
  }
  const { data: link, error: linkError } = await admin.from("school_parent_links")
    .select("student_id").eq("parent_user_id", parentId).limit(1).maybeSingle();
  if (linkError) throw linkError;
  if (!link?.student_id) throw new Error("No student is linked to this parent account yet.");
  const { data: student, error: studentError } = await admin.from("school_students")
    .select("id,full_name,class_name").eq("id", link.student_id).maybeSingle();
  if (studentError) throw studentError;
  if (!student) throw new Error("The linked student record could not be found.");
  const studentName = String(student.full_name || "your child");
  const eventKey = "parent-test:" + parentId + ":" + crypto.randomUUID();
  const result = await saveAndSend({
    parentId, parentEmail: String(parent.email || ""), studentId: String(student.id),
    type: "test", eventKey,
    title: "Test notification from Hidayatul Adfal School",
    body: "This is a test message. Your Parent Portal notifications are working. No examination result was published or changed.",
    metadata: { test: true, studentName, className: student.class_name },
    subject: "Parent Portal notification test",
    details: { Student: studentName, Class: student.class_name, Purpose: "Notification delivery test" },
  });
  return { ok: true, notificationCreated: result.created, emailSent: result.emailed, emailError: result.error || null };
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const suppliedCronSecret = req.headers.get("x-cron-secret") || "";
    if (cronSecret.length >= 32 && suppliedCronSecret === cronSecret) {
      return reply({ ok: true, ...(await sendWeeklyAttendance()) });
    }
    const body = await req.json();
    const action = clean(body.action, 40);
    const authorizationHeader = req.headers.get("Authorization") || "";
    const bearerKey = authorizationHeader.replace(/^Bearer\s+/i, "");
    const token = bearerKey;
    if (!token) return reply({ error: "Authentication required." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your school account could not be verified." }, 401);
    if (action === "get-parent-email-settings") {
      return reply(await getParentEmailSettings(authData.user.id));
    }
    if (action === "set-parent-email-preference") {
      const parentId = clean(body.parentId, 80);
      if (typeof body.emailEnabled !== "boolean") return reply({ error: "Choose ON or OFF." }, 400);
      return reply(await updateParentEmailPreference(authData.user.id, parentId, body.emailEnabled));
    }
    if (action === "test-parent-notification") {
      return reply(await sendParentTestNotification(authData.user.id));
    }
    if (action === "fee-reminder") {
      const session = clean(body.academicSession, 40);
      const term = clean(body.term, 30);
      const className = clean(body.className, 100);
      const feeCategory = clean(body.feeCategory, 40);
      return reply({ ok: true, ...(await sendFeeReminders(authData.user.id, session, term, className, feeCategory)) });
    }
    if (action === "results-published") {
      const session = clean(body.session, 40);
      const term = clean(body.term, 30);
      if (!session || !term) return reply({ error: "Academic session and term are required." }, 400);
      const resultIds = Array.isArray(body.resultIds) ? [...new Set(body.resultIds.map((id: unknown) => clean(id, 80)).filter(Boolean))] : [];
      return reply({ ok: true, ...(await notifyPublishedResults(authData.user.id, session, term, resultIds)) });
    }
    return reply({ error: "Unsupported notification action." }, 400);
  } catch (error) {
    console.error("Parent notifications failed:", error);
    return reply({ error: error instanceof Error ? error.message : "Notification processing failed." }, 500);
  }
});
