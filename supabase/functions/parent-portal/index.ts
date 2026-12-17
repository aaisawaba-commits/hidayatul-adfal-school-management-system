import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const sectionForClass = (value: string) => {
  const name = value.trim().toLowerCase();
  if (name.startsWith("primary") || name.startsWith("pri")) return "primary";
  if (name.startsWith("js") || name.startsWith("jss") || name.startsWith("junior")) return "junior";
  if (name.startsWith("ss") || name.startsWith("senior")) return "senior";
  return "";
};
const sectionForRole = (role: string) =>
  role === "admission_officer_primary" || role === "headmaster_primary" ? "primary" :
  role === "admission_officer_junior" || role === "principal_junior" ? "junior" :
  role === "admission_officer_senior" || role === "principal_senior" ? "senior" : "";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  let createdUserId = "";
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Your session has expired. Sign in again." }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    if (!serviceKey) return reply({ error: "Server authentication is not configured." }, 500);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your school account could not be verified. Sign in again." }, 401);

    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("role,is_active").eq("id", authData.user.id).maybeSingle();
    if (actorError || !actor?.is_active) return reply({ error: "Your school account is not active." }, 403);

    const body = await req.json();
    const action = clean(body.action, 30);

    if (action === "invite") {
      const actorRole = String(actor.role || "");
      const globalAccess = ["owner", "principal", "headmaster"].includes(actorRole);
      const actorSection = sectionForRole(actorRole);
      const canCreateParents = globalAccess || ["principal_junior", "principal_senior", "headmaster_primary"].includes(actorRole) || actorRole.startsWith("admission_officer_");
      if (!canCreateParents) return reply({ error: "You do not have permission to create Parent Portal accounts." }, 403);

      const email = clean(body.email, 200).toLowerCase();
      const fullName = clean(body.fullName, 120);
      const studentIds = Array.isArray(body.studentIds)
        ? [...new Set(body.studentIds.map((id: unknown) => clean(id, 80)).filter(Boolean))]
        : [];
      if (!email.includes("@") || !fullName || !studentIds.length || studentIds.length > 20) {
        return reply({ error: "Enter the parent’s full name, a valid email address and select at least one child (maximum 20)." }, 400);
      }
      if (studentIds.some((id: string) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) {
        return reply({ error: "The selected student list contains an invalid record." }, 400);
      }

      const { data: students, error: studentsError } = await admin.from("school_students")
        .select("id,full_name,class_name,archived_at").in("id", studentIds);
      if (studentsError) return reply({ error: "The selected students could not be verified." }, 400);
      const selected = students || [];
      if (selected.length !== studentIds.length || selected.some((student: any) => student.archived_at)) {
        return reply({ error: "One or more selected students are missing or archived. Refresh the student list and try again." }, 400);
      }
      if (actorSection && selected.some((student: any) => sectionForClass(String(student.class_name || "")) !== actorSection)) {
        return reply({ error: "You can create parent accounts only for students in your own school section." }, 403);
      }

      const appUrl = (Deno.env.get("APP_URL") || "https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/").replace(/\/$/, "");
      const redirectTo = appUrl + "/";
      const temporaryPassword = crypto.randomUUID() + "Aa1!";
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, account_type: "parent" },
      });
      if (createError || !created.user) {
        const msg = String(createError?.message || "");
        if (/already registered|already exists|user already/i.test(msg)) {
          return reply({ error: "This email already has an account. Use a different email or contact the School Owner." }, 409);
        }
        return reply({ error: "The parent account could not be created. Check the email address and try again." }, 400);
      }
      createdUserId = created.user.id;

      const { error: profileError } = await admin.from("profiles").upsert({
        id: createdUserId,
        email,
        full_name: fullName,
        role: "parent",
        is_active: true,
      }, { onConflict: "id" });
      if (profileError) throw profileError;

      const links = studentIds.map((studentId: string) => ({
        parent_user_id: createdUserId,
        student_id: studentId,
        linked_by: authData.user.id,
      }));
      const { error: linksError } = await admin.from("school_parent_links").insert(links);
      if (linksError) throw linksError;

      const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
      if (!anonKey) throw new Error("Email setup is not configured.");
      const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
      const { error: resetError } = await anon.auth.resetPasswordForEmail(email, { redirectTo: redirectTo + "?auth=recovery" });
      if (resetError) throw resetError;

      createdUserId = "";
      return reply({ created: true, email, linkedChildren: selected.length, message: "Parent account created. A secure email has been sent so the parent can set a password." });
    }

    if (action === "mark-read") {
      if (actor.role !== "parent" || actor.is_active !== true) return reply({ error: "This account is not authorized for the Parent Portal." }, 403);
      const notificationId = clean(body.notificationId, 80);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)) {
        return reply({ error: "Invalid notification." }, 400);
      }
      const { error } = await admin.from("school_parent_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId).eq("parent_user_id", authData.user.id);
      if (error) throw error;
      return reply({ updated: true });
    }

    if (action === "dashboard") {
      if (actor.role !== "parent" || actor.is_active !== true) {
        return reply({ error: "This account is not authorized for the Parent Portal." }, 403);
      }
      const { data: links, error: linksError } = await admin.from("school_parent_links")
        .select("student_id").eq("parent_user_id", authData.user.id);
      if (linksError) throw linksError;
      const ids = (links || []).map((row: any) => row.student_id);
      if (!ids.length) return reply({ students: [], notifications: [] });

      const { data: students, error: studentsError } = await admin.from("school_students")
        .select("id,admission_no,full_name,class_name,gender,guardian,phone")
        .in("id", ids).is("archived_at", null).order("full_name");
      if (studentsError) throw studentsError;
      const activeStudents = students || [];
      if (!activeStudents.length) return reply({ students: [] });

      const { data: results, error: resultsError } = await admin.from("school_results")
        .select("id,student_id,student_name,class_name,subject,session,term,ca1,ca2,exam,total,published,created_at")
        .in("student_id", activeStudents.map((student: any) => student.id))
        .eq("published", true).order("created_at", { ascending: false });
      if (resultsError) throw resultsError;

      const classNames = [...new Set(activeStudents.map((student: any) => student.class_name))];

      // Calculate class positions on the server and return only each linked child's
      // own position. Other students' marks and identities are never sent to parents.
      const { data: classResults, error: classResultsError } = await admin.from("school_results")
        .select("student_id,class_name,session,term,total")
        .in("class_name", classNames).eq("published", true);
      if (classResultsError) throw classResultsError;
      const groupedScores = new Map<string, { total: number; count: number }>();
      for (const row of classResults || []) {
        const key = [row.student_id, row.class_name, row.session || "—", row.term || "1st Term"].join("|");
        const current = groupedScores.get(key) || { total: 0, count: 0 };
        current.total += Number(row.total || 0);
        current.count += 1;
        groupedScores.set(key, current);
      }
      const rankings = new Map<string, number>();
      const rankingGroups = new Map<string, Array<{ studentId: string; average: number }>>();
      for (const [key, score] of groupedScores) {
        const [studentId, className, session, term] = key.split("|");
        const groupKey = [className, session, term].join("|");
        const group = rankingGroups.get(groupKey) || [];
        group.push({ studentId, average: score.total / Math.max(1, score.count) });
        rankingGroups.set(groupKey, group);
      }
      for (const [groupKey, group] of rankingGroups) {
        const distinctAverages = [...new Set(group.map(item => item.average))].sort((a, b) => b - a);
        for (const item of group) {
          rankings.set(groupKey + "|" + item.studentId, distinctAverages.indexOf(item.average) + 1);
        }
      }
      const positionsByStudent = new Map<string, Record<string, number>>();
      const classSizesByStudent = new Map<string, Record<string, number>>();
      for (const student of activeStudents) {
        const positions: Record<string, number> = {};
        const classSizes: Record<string, number> = {};
        for (const [groupKey, group] of rankingGroups) {
          if (!group.some(item => item.studentId === student.id)) continue;
          const [, session, term] = groupKey.split("|");
          const position = rankings.get(groupKey + "|" + student.id);
          if (position) positions[session + "|" + term] = position;
          classSizes[session + "|" + term] = group.length;
        }
        positionsByStudent.set(student.id, positions);
        classSizesByStudent.set(student.id, classSizes);
      }

      const { data: attendanceRows, error: attendanceError } = await admin.from("school_attendance")
        .select("attendance_date,class_name,entries").in("class_name", classNames)
        .order("attendance_date", { ascending: false });
      if (attendanceError) throw attendanceError;

      const studentIds = activeStudents.map((student: any) => student.id);
      const { data: feeAccounts, error: feeAccountsError } = await admin.from("school_fee_accounts")
        .select("id,student_id,academic_session,term,fee_category,amount_due,is_exempted,exemption_reason,student_name_snapshot,class_name")
        .in("student_id", studentIds).order("academic_session", { ascending: false });
      if (feeAccountsError) throw feeAccountsError;
      const feeAccountIds = (feeAccounts || []).map((account: any) => account.id);
      const { data: feePayments, error: feePaymentsError } = feeAccountIds.length
        ? await admin.from("school_fee_payments")
            .select("id,account_id,receipt_number,amount_paid,payment_method,payment_reference,note,paid_at,received_by,voided_at,voided_by,void_reason")
            .in("account_id", feeAccountIds).order("paid_at", { ascending: false })
        : { data: [], error: null } as any;
      if (feePaymentsError) throw feePaymentsError;
      const receiverIds = [...new Set((feePayments || []).flatMap((payment: any) =>
        [payment.received_by, payment.voided_by].filter(Boolean)
      ))];
      const { data: receiverProfiles, error: receiverError } = receiverIds.length
        ? await admin.from("profiles").select("id,full_name").in("id", receiverIds)
        : { data: [], error: null } as any;
      if (receiverError) throw receiverError;
      const receiverNames = new Map((receiverProfiles || []).map((profile: any) =>
        [profile.id, profile.full_name || "School staff"]
      ));
      const paymentsWithNames = (feePayments || []).map((payment: any) => ({
        id: payment.id,
        account_id: payment.account_id,
        receipt_number: payment.receipt_number,
        amount_paid: Number(payment.amount_paid || 0),
        payment_method: payment.payment_method,
        payment_reference: payment.payment_reference,
        note: payment.note,
        paid_at: payment.paid_at,
        received_by_name: receiverNames.get(payment.received_by) || "School staff",
        voided_at: payment.voided_at,
        voided_by_name: payment.voided_by ? (receiverNames.get(payment.voided_by) || "School staff") : null,
        void_reason: payment.void_reason,
      }));
      const feesByStudent = new Map<string, any[]>();
      for (const account of feeAccounts || []) {
        const accountPayments = paymentsWithNames.filter((payment: any) => payment.account_id === account.id);
        const paid = accountPayments.filter((payment: any) => !payment.voided_at)
          .reduce((sum: number, payment: any) => sum + payment.amount_paid, 0);
        const fee = {
          id: account.id,
          academicSession: account.academic_session,
          term: account.term,
          category: account.fee_category,
          amountDue: Number(account.amount_due || 0),
          amountPaid: paid,
          balance: account.is_exempted ? 0 : Math.max(0, Number(account.amount_due || 0) - paid),
          exempted: account.is_exempted === true,
          exemptionReason: account.exemption_reason || null,
          payments: accountPayments,
        };
        const current = feesByStudent.get(account.student_id) || [];
        current.push(fee);
        feesByStudent.set(account.student_id, current);
      }
      const studentsWithRecords = activeStudents.map((student: any) => {
        const attendance = (attendanceRows || []).flatMap((sheet: any) =>
          sheet.class_name === student.class_name && Array.isArray(sheet.entries)
            ? sheet.entries.filter((entry: any) => entry.studentId === student.id).map((entry: any) => ({
                date: sheet.attendance_date, status: entry.status,
              }))
            : []
        );
        return {
          id: student.id,
          admissionNo: student.admission_no,
          fullName: student.full_name,
          className: student.class_name,
          gender: student.gender,
          positions: positionsByStudent.get(student.id) || {},
          classSizes: classSizesByStudent.get(student.id) || {},
          results: (results || []).filter((row: any) => row.student_id === student.id),
          attendance,
          fees: feesByStudent.get(student.id) || [],
        };
      });
      const { data: notifications, error: notificationsError } = await admin.from("school_parent_notifications")
        .select("id,notification_type,title,body,metadata,created_at,read_at,email_status")
        .eq("parent_user_id", authData.user.id)
        .order("created_at", { ascending: false }).limit(50);
      if (notificationsError) throw notificationsError;
      return reply({ students: studentsWithRecords, notifications: notifications || [] });
    }

    return reply({ error: "Unsupported Parent Portal request." }, 400);
  } catch (error) {
    console.error("Parent Portal request failed:", error);
    if (createdUserId) {
      try {
        const url = Deno.env.get("SUPABASE_URL")!;
        const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY")!;
        const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
        await admin.from("school_parent_links").delete().eq("parent_user_id", createdUserId);
        await admin.from("profiles").delete().eq("id", createdUserId);
        await admin.auth.admin.deleteUser(createdUserId);
      } catch (cleanupError) { console.error("Parent account rollback failed:", cleanupError); }
    }
    return reply({ error: "The Parent Portal request could not be completed. Please check the details and try again." }, 500);
  }
});
