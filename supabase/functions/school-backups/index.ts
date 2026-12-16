import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!supabaseUrl || !serviceKey) throw new Error("Supabase server configuration is incomplete.");

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const exportTables = [
  "school_classes",
  "school_students",
  "school_assignments",
  "school_student_class_history",
  "school_attendance",
  "school_results",
  "school_messages",
  "school_parent_links",
  "school_parent_notifications",
  "school_parent_email_settings",
  "school_parent_email_preferences",
  "school_fee_configurations",
  "school_fee_accounts",
  "school_fee_payments",
  "school_fee_audit_logs",
  "school_score_deletion_audit",
  "school_staff_attendance",
  "school_calendar_closures",
  "school_staff_leave",
  "school_staff_salary",
  "school_staff_payroll",
  "school_staff_expenses",
  "school_staff_monthly_budgets",
  "school_activity_audit_logs",
] as const;

const restoreOrder = [...exportTables];
const primaryKeys: Record<string, string> = {
  school_parent_email_preferences: "parent_user_id",
  school_parent_email_settings: "id",
  school_calendar_closures: "closure_date",
  school_staff_salary: "staff_id",
};
const keyFor = (table: string) => primaryKeys[table] || "id";

const authorizeOwner = async (req: Request) => {
  const header = req.headers.get("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Authentication required. Sign in again.");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Error("Your school account could not be verified.");
  const { data: profile, error: profileError } = await admin
    .from("profiles").select("role,is_active").eq("id", data.user.id).maybeSingle();
  if (profileError) throw profileError;
  if (profile?.role !== "owner" || profile.is_active !== true) {
    throw new Error("Only an active School Owner can create or restore school backups.");
  }
  return data.user;
};

const readAll = async (table: string) => {
  const rows: Record<string, unknown>[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await admin.from(table).select("*")
      .order(keyFor(table), { ascending: true }).range(start, start + 999);
    if (error) throw new Error("Could not back up " + table + ": " + error.message);
    const page = data || [];
    rows.push(...page);
    if (page.length < 1000) break;
    if (rows.length > 50000) throw new Error("Too many records in " + table + " for one backup.");
  }
  return rows;
};

const exportBackup = async () => {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const table of exportTables) tables[table] = await readAll(table);

  const staffDirectory: Record<string, unknown>[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await admin.from("profiles")
      .select("id,email,full_name,phone,role,is_active,created_at")
      .order("created_at", { ascending: true }).range(start, start + 999);
    if (error) throw new Error("Could not create staff directory reference: " + error.message);
    const page = data || [];
    staffDirectory.push(...page);
    if (page.length < 1000) break;
  }

  return {
    format: "hidayatul-adfal-school-backup",
    version: 4,
    createdAt: new Date().toISOString(),
    tables,
    staffDirectory,
    recordCounts: Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length])),
    exclusions: [
      "Supabase Auth accounts, passwords and active login sessions are not included.",
      "Staff and parent profile entries are reference-only; Restore does not create login accounts.",
      "Student portal attempt/rate-limit records are not included.",
    ],
  };
};

const validateBackup = (backup: any) => {
  const version = Number(backup?.version);
  if (
    backup?.format !== "hidayatul-adfal-school-backup" ||
    ![1, 2, 3, 4].includes(version) ||
    !backup?.tables ||
    typeof backup.tables !== "object" ||
    Array.isArray(backup.tables)
  ) throw new Error("Unsupported or invalid Hidayatul Adfal backup file.");

  const allowed = new Set<string>(exportTables);
  for (const name of Object.keys(backup.tables)) {
    if (!allowed.has(name)) throw new Error("The backup contains an unsupported table: " + name);
  }

  // Version 3 backups include a complete manifest. Reject incomplete or
  // truncated files before preview or restore can add any records.
  if (version >= 4) {
    if (!backup.createdAt || !Number.isFinite(Date.parse(backup.createdAt))) {
      throw new Error("The backup is missing a valid creation date. Create a fresh backup before restoring.");
    }
    if (!Array.isArray(backup.staffDirectory)) {
      throw new Error("The backup staff directory is incomplete. Create a fresh backup before restoring.");
    }
    if (!backup.recordCounts || typeof backup.recordCounts !== "object" || Array.isArray(backup.recordCounts)) {
      throw new Error("The backup integrity manifest is missing. Create a fresh backup before restoring.");
    }
    for (const table of exportTables) {
      if (!Object.prototype.hasOwnProperty.call(backup.tables, table)) {
        throw new Error("The backup is incomplete: table " + table + " is missing. No records were restored.");
      }
      const expected = backup.recordCounts[table];
      const actual = backup.tables[table];
      if (!Number.isInteger(expected) || expected < 0 || !Array.isArray(actual) || actual.length !== expected) {
        throw new Error("Backup integrity check failed for " + table + ". Expected " +
          String(expected) + " record(s), but found " + (Array.isArray(actual) ? actual.length : "an invalid table") +
          ". No records were restored.");
      }
    }
    for (const name of Object.keys(backup.recordCounts)) {
      if (!allowed.has(name)) throw new Error("The backup manifest contains an unsupported table: " + name);
    }
  }

  const validated: Record<string, Record<string, unknown>[]> = {};
  for (const table of restoreOrder) {
    const rows = backup.tables[table] ?? [];
    if (!Array.isArray(rows)) throw new Error("Backup table " + table + " is not a valid record list.");
    if (rows.length > 50000) throw new Error("Backup contains too many records in " + table + ".");
    const key = keyFor(table);
    const seenKeys = new Set<string>();
    validated[table] = rows.map((source: unknown, index: number) => {
      if (!source || typeof source !== "object" || Array.isArray(source)) {
        throw new Error("Invalid record " + (index + 1) + " in backup table " + table + ".");
      }
      const row = { ...(source as Record<string, unknown>) };
      const value = row[key];
      if (value === undefined || value === null || String(value).trim() === "") {
        throw new Error("A record in " + table + " is missing its original " + key + ".");
      }
      const normalizedKey = String(value);
      if (seenKeys.has(normalizedKey)) {
        throw new Error("The backup contains a duplicate " + key + " in " + table + ". No records were restored.");
      }
      seenKeys.add(normalizedKey);
      return row;
    });
  }
  return validated;
};

const previewBackup = async (backup: any) => {
  const validated = validateBackup(backup);
  const tables: { name: string; total: number; alreadyPresent: number; potentialAdditions: number }[] = [];

  for (const table of restoreOrder) {
    const rows = validated[table];
    const key = keyFor(table);
    const keys = [...new Set(rows.map(row => String(row[key])))];
    const existing = new Set<string>();
    for (let start = 0; start < keys.length; start += 50) {
      const batch = keys.slice(start, start + 50);
      if (!batch.length) continue;
      const { data, error } = await admin.from(table).select(key).in(key, batch);
      if (error) throw new Error("Could not preview " + table + ": " + error.message);
      for (const row of data || []) existing.add(String(row[key]));
    }

    const seen = new Set<string>();
    let alreadyPresent = 0;
    for (const row of rows) {
      const value = String(row[key]);
      if (existing.has(value) || seen.has(value)) alreadyPresent++;
      seen.add(value);
    }
    tables.push({
      name: table,
      total: rows.length,
      alreadyPresent,
      potentialAdditions: rows.length - alreadyPresent,
    });
  }

  return {
    version: Number(backup.version),
    totalRecords: tables.reduce((sum, item) => sum + item.total, 0),
    alreadyPresent: tables.reduce((sum, item) => sum + item.alreadyPresent, 0),
    potentialAdditions: tables.reduce((sum, item) => sum + item.potentialAdditions, 0),
    tables,
    exact: false,
    note: "This is a read-only estimate based on primary-key matches. Restore may skip additional records because a related student or staff account is missing, or another unique constraint is matched. Existing records are never overwritten or deleted.",
  };
};

const restoreBackup = async (backup: any) => {
  const validated = validateBackup(backup);
  const counts: { name: string; count: number; skipped: number }[] = [];
  let inserted = 0;
  let skipped = 0;
  for (const table of restoreOrder) {
    let tableInserted = 0;
    let tableSkipped = 0;
    for (const source of validated[table]) {
      const row = { ...source };
      if (table === "school_results") delete row.total;
      // net_salary is a generated column in PostgreSQL and must be recalculated on restore.
      if (table === "school_staff_payroll") delete row.net_salary;
      const { error } = await admin.from(table).insert(row);
      if (error) {
        if (["23505", "23503"].includes(error.code || "")) {
          skipped++;
          tableSkipped++;
          continue;
        }
        throw new Error("Restore stopped at " + table + ": " + error.message +
          ". " + inserted + " record(s) were already added; rerun the same backup to continue safely.");
      }
      inserted++;
      tableInserted++;
    }
    counts.push({ name: table, count: tableInserted, skipped: tableSkipped });
  }
  return {
    inserted,
    skipped,
    tables: counts,
    staffDirectoryReferenceOnly: Array.isArray(backup.staffDirectory) ? backup.staffDirectory.length : 0,
    note: "Restore only adds missing records. Existing records are not overwritten or deleted. Login accounts and passwords are not recreated.",
  };
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    await authorizeOwner(req);
    const body = await req.json();
    if (body?.action === "export") return reply(await exportBackup());
    if (body?.action === "preview") return reply(await previewBackup(body.backup));
    if (body?.action === "restore") return reply(await restoreBackup(body.backup));
    return reply({ error: "Unsupported school backup action." }, 400);
  } catch (error) {
    console.error("School backup operation failed:", error);
    return reply({ error: error instanceof Error ? error.message : "School backup operation failed." }, 400);
  }
});
