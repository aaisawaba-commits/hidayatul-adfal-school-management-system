import { createClient } from '@supabase/supabase-js';
import { enqueueOfflineWrite, listOfflineWrites, readOfflineCache, removeOfflineWrite, updateOfflineWrite, withOfflineSyncLock, writeOfflineCache, type OfflineWrite } from './offlineStore';

const SUPABASE_URL = 'https://kpendnweidrocsnrgjyg.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_KhLZTwN8RIqtxBvJaLjybw_57_12Ggb';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  },
});

type ApiResponse<T = any> = { data: T; updated?: boolean };
type AnyRow = Record<string, any>;

const unwrap = <T,>(data: T, error: { message?: string } | null): T => {
  if (error) throw new Error(error.message || 'Supabase request failed.');
  return data;
};

const getCurrentUser = async () => {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Please sign in again.');
  return data.user;
};

const validateResultMarks = (body: AnyRow): void => {
  const ca1 = Number(body.ca1), ca2 = Number(body.ca2), exam = Number(body.exam);
  if (![ca1, ca2, exam].every(Number.isFinite) || ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || exam < 0 || exam > 60) {
    throw new Error('Enter valid marks: CA1 and CA2 must be 0–20, Exam must be 0–60.');
  }
};

const validateAttendancePayload = (body: AnyRow): void => {
  const date = String(body.date || '');
  const className = String(body.className || '').trim();
  const entries = body.entries;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    (() => { const [y, m, d] = date.split('-').map(Number); const parsed = new Date(Date.UTC(y, m - 1, d)); return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d; })();
  if (!validDate || !className) throw new Error('Choose a valid attendance date and class.');
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('Attendance cannot be saved without student records.');
  const seen = new Set<string>();
  for (const entry of entries) {
    const studentId = String(entry?.studentId || '').trim();
    const status = String(entry?.status || '');
    if (!studentId || seen.has(studentId)) throw new Error('Attendance contains a missing or duplicate student. Review the sheet before saving.');
    if (!['Present', 'Absent', 'Late'].includes(status)) throw new Error('Mark every student as Present, Absent or Late before saving attendance.');
    seen.add(studentId);
  }
};

const normalizeStudentId = (value: any): string => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return String(value.id || '');
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed.id === 'string') return parsed.id;
      } catch {
        // Keep the original value; the UUID validation below will report a clear error.
      }
    }
    return trimmed;
  }
  return String(value || '');
};

const mapStudent = (row: AnyRow) => ({
  id: normalizeStudentId(row.id),
  admissionNo: row.admission_no || '',
  fullName: row.full_name || '',
  className: row.class_name || '',
  gender: row.gender || '',
  guardian: row.guardian || '',
  phone: row.phone || '',
  dateOfBirth: row.date_of_birth || '',
  homeAddress: row.home_address || '',
  archivedAt: row.archived_at || null,
  createdAt: row.created_at || '',
});

const mapResult = (row: AnyRow) => ({
  id: String(row.id),
  studentId: String(row.student_id),
  studentName: row.student_name || '',
  className: row.class_name || '',
  subject: row.subject || '',
  session: row.session || '',
  term: row.term || '1st Term',
  ca1: Number(row.ca1 || 0),
  ca2: Number(row.ca2 || 0),
  exam: Number(row.exam || 0),
  total: Number(row.total || 0),
  published: row.published === true,
});

const mapAssignment = (row: AnyRow) => ({
  id: String(row.id),
  userId: String(row.user_id),
  email: row.email || '',
  className: row.class_name || '',
  subject: row.subject || '',
  kind: row.kind || 'class',
});

const onlineApi = {
  async get(path: string, config?: { params?: Record<string, any> }): Promise<ApiResponse> {
    if (path === '/api/settings/parent-email-parents') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('parent-notifications', {
        body: { action: 'get-parent-email-settings' },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'Parent email settings could not load.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/settings/parent-email') {
      const user = await getCurrentUser();
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,is_active').eq('id', user.id).maybeSingle();
      const actor = unwrap(profile, profileError);
      if (!actor?.is_active || !['owner', 'principal', 'headmaster'].includes(String(actor.role || ''))) {
        throw new Error('Only the active Owner, Principal or Headmaster can view parent email settings.');
      }
      const { data, error } = await supabase.from('school_parent_email_settings').select('email_enabled').eq('id', 1).single();
      const setting = unwrap(data, error);
      if (!setting) throw new Error('Parent email settings were not found.');
      return { data: { emailEnabled: setting.email_enabled === true } };
    }

    if (path === '/api/parent/dashboard') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('parent-portal', {
        body: { action: 'dashboard' },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'Parent Portal could not load.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/backup/session-export') {
      const user = await getCurrentUser();
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,is_active').eq('id', user.id).maybeSingle();
      const owner = unwrap(profile, profileError);
      if (!owner || owner.role !== 'owner' || owner.is_active !== true) throw new Error('Only an active School Owner can create academic session archives.');

      const session = String(config?.params?.session || '').trim();
      const fromDate = String(config?.params?.fromDate || '');
      const toDate = String(config?.params?.toDate || '');
      const validDate = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const [year, month, day] = value.split('-').map(Number);
        const parsed = new Date(Date.UTC(year, month - 1, day));
        return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
      };
      if (!session) throw new Error('Choose an academic session.');
      if (!validDate(fromDate) || !validDate(toDate) || fromDate > toDate) {
        throw new Error('Choose a valid attendance start and end date.');
      }

      const [resultsResult, attendanceResult, classesResult] = await Promise.all([
        supabase.from('school_results').select('*').eq('session', session).order('class_name').order('student_name'),
        supabase.from('school_attendance').select('*').gte('attendance_date', fromDate).lte('attendance_date', toDate).order('attendance_date').order('class_name'),
        supabase.from('school_classes').select('*').order('class_name'),
      ]);
      const results = unwrap(resultsResult.data, resultsResult.error) || [];
      const attendance = unwrap(attendanceResult.data, attendanceResult.error) || [];
      const classes = unwrap(classesResult.data, classesResult.error) || [];

      // Student rows are included as a read-only roster snapshot for future recovery.
      const students: AnyRow[] = [];
      for (let start = 0; ; start += 1000) {
        const { data, error } = await supabase.from('school_students').select('id,admission_no,full_name,class_name,gender,guardian,phone,date_of_birth,home_address,archived_at,created_at').order('id').range(start, start + 999);
        students.push(...(unwrap(data, error) || []));
        if (!data || data.length < 1000) break;
      }

      const tables = {
        school_results: results,
        school_attendance: attendance,
        school_students: students,
        school_classes: classes,
      };
      return {
        data: {
          format: 'hidayatul-adfal-session-archive',
          version: 1,
          archiveType: 'academic-session',
          session,
          attendanceDateRange: { from: fromDate, to: toDate },
          createdAt: new Date().toISOString(),
          tables,
          recordCounts: Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length])),
          safety: 'Export only. No records were closed, moved, updated, or deleted. This archive format is not currently accepted by the general Restore tool.',
        },
      };
    }

    if (path === '/api/backup/export') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('school-backups', {
        body: { action: 'export' },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'School backup could not be created.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/me') {
      const user = await getCurrentUser();
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('id,email,full_name,phone,role,is_active')
        .eq('id', user.id)
        .maybeSingle();
      const profile = unwrap(profileData, profileError);
      return {
        data: {
          user: {
            userId: user.id,
            email: user.user_metadata?.contact_email || profile?.email || user.email || '',
            name: profile?.full_name || user.user_metadata?.full_name || user.email || '',
            phone: profile?.phone || '',
          },
          role: profile?.is_active ? profile.role : null,
        },
      };
    }


    if (path === '/api/students') {
      const { data, error } = await supabase
        .from('school_students')
        .select('id,admission_no,full_name,class_name,gender,guardian,phone,date_of_birth,home_address,archived_at,created_at')
        .is('archived_at', null)
        .order('created_at', { ascending: false });
      return { data: { items: (unwrap(data, error) || []).map(mapStudent) } };
    }

    if (path === '/api/students/class-history') {
      const studentId = normalizeStudentId(config?.params?.studentId);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) {
        throw new Error('The selected student record has an invalid ID.');
      }
      const { data, error } = await supabase.rpc('school_get_student_class_history', { p_student_id: studentId });
      const records = unwrap(data, error);
      return { data: { records: Array.isArray(records) ? records : [] } };
    }

    if (path === '/api/students/archive') {
      const { data, error } = await supabase
        .from('school_students')
        .select('id,admission_no,full_name,class_name,gender,guardian,phone,date_of_birth,home_address,archived_at,created_at')
        .not('archived_at', 'is', null)
        .order('archived_at', { ascending: false });
      return { data: { items: (unwrap(data, error) || []).map(mapStudent) } };
    }

    if (path === '/api/results') {
      const { data, error } = await supabase
        .from('school_results')
        .select('*')
        .order('created_at', { ascending: false });
      return { data: { items: (unwrap(data, error) || []).map(mapResult) } };
    }

    if (path === '/api/classes') {
      const { data, error } = await supabase
        .from('school_classes')
        .select('class_name')
        .order('class_name');
      return { data: { classes: (unwrap(data, error) || []).map((row: AnyRow) => row.class_name) } };
    }

    if (path === '/api/assignments') {
      const { data, error } = await supabase
        .from('school_assignments')
        .select('id,user_id,email,class_name,subject,kind')
        .order('created_at', { ascending: false });
      return { data: { assignments: (unwrap(data, error) || []).map(mapAssignment) } };
    }

    if (path === '/api/team') {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,email,full_name,role,is_active,created_at')
        .order('created_at');
      const members = (unwrap(data, error) || []).map((row: AnyRow) => ({
        userId: String(row.id),
        name: row.full_name || null,
        email: row.email || null,
        role: row.is_active ? row.role : 'inactive',
      }));
      return { data: { members } };
    }

    if (path === '/api/messages') {
      const { data, error } = await supabase
        .from('school_messages')
        .select('id,sender,email,message,status,created_at')
        .order('created_at', { ascending: false });
      return {
        data: {
          messages: (unwrap(data, error) || []).map((row: AnyRow) => ({
            id: String(row.id),
            sender: row.sender || 'Staff',
            email: row.email || '',
            message: row.message || '',
            status: row.status || 'Open',
            createdAt: row.created_at,
          })),
        },
      };
    }

    if (path === '/api/attendance/student-history') {
      const studentId = normalizeStudentId(config?.params?.studentId);
      const fromDate = String(config?.params?.fromDate || '');
      const toDate = String(config?.params?.toDate || '');
      const validDate = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const [year, month, day] = value.split('-').map(Number);
        const parsed = new Date(Date.UTC(year, month - 1, day));
        return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
      };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) {
        throw new Error('The selected student record has an invalid ID. Refresh the page and try again.');
      }
      if ((fromDate && !validDate(fromDate)) || (toDate && !validDate(toDate)) || (fromDate && toDate && fromDate > toDate)) {
        throw new Error('Choose a valid attendance date range.');
      }

      const { data: studentRow, error: studentError } = await supabase
        .from('school_students')
        .select('id,full_name,admission_no,class_name')
        .eq('id', studentId)
        .maybeSingle();
      const student = unwrap(studentRow, studentError);
      if (!student) throw new Error('Student not found or you do not have permission to view this student.');

      const allRows: AnyRow[] = [];
      for (let start = 0; ; start += 1000) {
        let query = supabase
          .from('school_attendance')
          .select('attendance_date,class_name,entries')
          .eq('class_name', student.class_name)
          .order('attendance_date', { ascending: true })
          .range(start, start + 999);
        if (fromDate) query = query.gte('attendance_date', fromDate);
        if (toDate) query = query.lte('attendance_date', toDate);
        const { data, error } = await query;
        const rows = unwrap(data, error) || [];
        allRows.push(...rows);
        if (rows.length < 1000) break;
      }

      const records = allRows.map(row => {
        const entry = (Array.isArray(row.entries) ? row.entries : []).find((item: AnyRow) => String(item.studentId) === studentId);
        return entry ? { date: row.attendance_date, status: entry.status || 'Not Marked' } : null;
      }).filter(Boolean) as { date: string; status: string }[];
      const present = records.filter(record => record.status === 'Present').length;
      const absent = records.filter(record => record.status === 'Absent').length;
      const late = records.filter(record => record.status === 'Late').length;
      const total = records.length;
      return {
        data: {
          student: {
            id: String(student.id),
            fullName: student.full_name || '',
            admissionNo: student.admission_no || '',
            className: student.class_name || '',
          },
          range: { fromDate: fromDate || null, toDate: toDate || null },
          records,
          total,
          present,
          absent,
          late,
          attendanceRate: total ? Math.round(((present + late) / total) * 100) : 0,
        },
      };
    }

    if (path === '/api/attendance/history') {
      const className = String(config?.params?.className || 'all');
      const fromDate = String(config?.params?.fromDate || '');
      const toDate = String(config?.params?.toDate || '');
      let query = supabase
        .from('school_attendance')
        .select('attendance_date,class_name,entries,updated_at')
        .order('attendance_date', { ascending: false })
        .order('class_name')
        .limit(120);
      if (className && className !== 'all') query = query.eq('class_name', className);
      if (fromDate) query = query.gte('attendance_date', fromDate);
      if (toDate) query = query.lte('attendance_date', toDate);
      const { data, error } = await query;
      const rows = unwrap(data, error) || [];
      return {
        data: {
          items: rows.map((row: AnyRow) => ({
            date: row.attendance_date,
            className: row.class_name || '',
            entries: Array.isArray(row.entries) ? row.entries : [],
            updatedAt: row.updated_at || null,
          })),
        },
      };
    }

    if (path === '/api/attendance') {
      const date = String(config?.params?.date || '');
      const className = String(config?.params?.className || '');
      if (!date || !className) throw new Error('Choose a valid date and class.');
      const [sheetResult, rosterResult] = await Promise.all([
        supabase
          .from('school_attendance')
          .select('entries,updated_at')
          .eq('attendance_date', date)
          .eq('class_name', className)
          .maybeSingle(),
        supabase
          .from('school_students')
          .select('id,full_name,admission_no')
          .eq('class_name', className)
          .is('archived_at', null)
          .order('full_name'),
      ]);
      const sheet = unwrap(sheetResult.data, sheetResult.error);
      const roster = unwrap(rosterResult.data, rosterResult.error) || [];
      return {
        data: {
          students: roster.map((row: AnyRow) => ({
            studentId: String(row.id),
            fullName: row.full_name || '',
            admissionNo: row.admission_no || '',
          })),
          entries: sheet?.entries || [],
          updatedAt: sheet?.updated_at || null,
        },
      };
    }

    if (path === '/api/supabase/migration-check') {
      const tableNames = [
        'profiles',
        'school_classes',
        'school_students',
        'school_assignments',
        'school_attendance',
        'school_results',
        'school_messages',
      ] as const;
      const tables = await Promise.all(tableNames.map(async name => {
        const { count, error } = await supabase
          .from(name)
          .select('*', { count: 'exact', head: true });
        return {
          name,
          ready: !error,
          rows: error ? null : count || 0,
          error: error?.message || null,
        };
      }));
      const { data: profiles, error: profileError } = await supabase
        .from('profiles')
        .select('role,is_active');
      const checkedProfiles = unwrap(profiles, profileError) || [];
      return {
        data: {
          connected: tables.every(table => table.ready),
          tables,
          profiles: {
            total: checkedProfiles.length,
            activeOwners: checkedProfiles.filter((row: AnyRow) => row.role === 'owner' && row.is_active === true).length,
          },
        },
      };
    }

    throw new Error('This Supabase read operation is not available: ' + path);
  },

  async post(path: string, body: AnyRow = {}): Promise<ApiResponse> {
    if (path === '/api/account/update') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('account-profile', {
        body,
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) {
        let message = error.message || 'Account details could not be updated.';
        const context = (error as any).context;
        if (context && typeof context.clone === 'function') {
          try {
            const payload = await context.clone().json();
            if (typeof payload?.error === 'string' && payload.error.trim()) message = payload.error;
            else if (typeof payload?.message === 'string' && payload.message.trim()) message = payload.message;
          } catch { /* Keep the original Functions error when no JSON response is available. */ }
        }
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      return { data };
    }
    if (path === '/api/students/promote') {
      const sourceClass = String(body.sourceClass || '').trim();
      const moves = Array.isArray(body.moves) ? body.moves : [];
      if (!sourceClass || !moves.length) throw new Error('Choose a source class and at least one student to promote.');
      if (moves.length > 500) throw new Error('Promote no more than 500 students in one operation.');
      const normalizedMoves = moves.map((move: AnyRow) => ({
        studentId: String(move.studentId || ''),
        targetClass: String(move.targetClass || '').trim(),
      }));
      if (normalizedMoves.some((move: AnyRow) => !move.studentId || !move.targetClass) ||
          new Set(normalizedMoves.map((move: AnyRow) => move.studentId)).size !== normalizedMoves.length) {
        throw new Error('The promotion list contains an invalid or duplicate student.');
      }
      const { data, error } = await supabase.rpc('school_promote_students', {
        p_source_class: sourceClass,
        p_moves: normalizedMoves,
      });
      const result = unwrap(data, error) as AnyRow;
      return { data: { count: Number(result?.count || normalizedMoves.length), message: result?.message || ('Successfully promoted ' + normalizedMoves.length + ' student(s).') } };
    }

    if (path === '/api/settings/parent-email-parent') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('parent-notifications', {
        body: { action: 'set-parent-email-preference', parentId: String(body.parentId || ''), emailEnabled: body.emailEnabled },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'Parent email preference could not be saved.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/settings/parent-email') {
      const user = await getCurrentUser();
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,is_active').eq('id', user.id).maybeSingle();
      const actor = unwrap(profile, profileError);
      if (!actor?.is_active || !['owner', 'principal', 'headmaster'].includes(String(actor.role || ''))) {
        throw new Error('Only the active Owner, Principal or Headmaster can change parent email settings.');
      }
      if (typeof body.emailEnabled !== 'boolean') throw new Error('Choose ON or OFF for parent email messages.');
      const { data, error } = await supabase.from('school_parent_email_settings')
        .update({ email_enabled: body.emailEnabled, updated_by: user.id, updated_at: new Date().toISOString() })
        .eq('id', 1)
        .select('email_enabled')
        .single();
      const setting = unwrap(data, error);
      if (!setting) throw new Error('Parent email settings were not found.');
      return { data: { emailEnabled: setting.email_enabled === true } };
    }
    if (path === '/api/parent/notification/test') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('parent-notifications', {
        body: { action: 'test-parent-notification' },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'Test notification could not be sent.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }
    if (path === '/api/parent/notification/read') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('parent-portal', {
        body: { action: 'mark-read', notificationId: String(body.notificationId || '') },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'Notification could not be updated.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/backup/preview') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('school-backups', {
        body: { action: 'preview', backup: body.backup },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) {
        let detail = error.message || 'Backup restore preview could not be prepared.';
        try {
          const response = (error as any).context;
          if (response && typeof response.clone === 'function') {
            const payload = await response.clone().json();
            if (payload?.error) detail = String(payload.error);
          }
        } catch {
          // Keep the original function error when its response is not readable JSON.
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/backup/restore') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('school-backups', {
        body: { action: 'restore', backup: body.backup },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) throw new Error(error.message || 'School backup could not be restored.');
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    if (path === '/api/supabase/migrate-legacy-attendance') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      throw new Error('Historical attendance migration must be completed in the original school app before switching to GitHub Pages. This one-time AppDeploy data export is not available in the static version.');
    }

    if (path === '/api/students') {
      const localId = String(body.localId || '');
      const requestId = localId.startsWith('offline-student-') ? localId.slice('offline-student-'.length) : '';
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        throw new Error('Student registration request is missing a valid safety ID. Please refresh and try again.');
      }
      const { data, error } = await supabase.rpc('school_register_student_with_request', {
        p_full_name: body.fullName,
        p_class_name: body.className,
        p_gender: body.gender,
        p_guardian: body.guardian || '',
        p_phone: body.phone || '',
        p_date_of_birth: body.dateOfBirth || '',
        p_home_address: body.homeAddress || '',
        p_request_id: requestId,
      });
      const row = unwrap(data, error);
      return { data: { student: mapStudent(row as AnyRow) } };
    }

    if (path === '/api/results') {
      const user = await getCurrentUser();
      const studentId = String(body.studentId || '');
      const className = String(body.className || '');
      const subject = String(body.subject || '').trim();
      const session = String(body.session || '');
      const term = String(body.term || '1st Term');
      const ca1 = Number(body.ca1), ca2 = Number(body.ca2), exam = Number(body.exam);
      if (!studentId || !className || !subject || !session) throw new Error('Choose a student, class, subject and academic session.');
      if (![ca1, ca2, exam].every(Number.isFinite) || ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || exam < 0 || exam > 60) {
        throw new Error('Enter valid marks: CA1 and CA2 must be 0–20, Exam must be 0–60.');
      }

      // A student can have only one record for a subject in a class/session/term.
      // If it already exists, update that record instead of creating a duplicate.
      const { data: existingRows, error: existingError } = await supabase
        .from('school_results')
        .select('*')
        .eq('student_id', studentId)
        .eq('class_name', className)
        .eq('session', session)
        .eq('term', term)
        .order('created_at', { ascending: false });
      const existing = (unwrap(existingRows, existingError) || []).find((row: AnyRow) =>
        String(row.subject || '').trim().toLowerCase() === subject.toLowerCase()
      );

      if (existing) {
        const { data, error } = await supabase
          .from('school_results')
          .update({ ca1, ca2, exam })
          .eq('id', existing.id)
          .select('*')
          .single();
        return { data: { result: mapResult(unwrap(data, error)), updated: true } };
      }

      const { data, error } = await supabase
        .from('school_results')
        .insert({
          student_id: studentId,
          student_name: body.studentName,
          class_name: className,
          subject,
          session,
          term,
          ca1,
          ca2,
          exam,
          created_by: user.id,
        })
        .select('*')
        .single();
      return { data: { result: mapResult(unwrap(data, error)) }, updated: false };
    }

    if (path === '/api/profile') {
      const user = await getCurrentUser();
      const phone = String(body.phone || '').trim();
      if (phone.length > 30) throw new Error('Phone number must be 30 characters or fewer.');
      const { data, error } = await supabase
        .from('profiles')
        .update({ phone: phone || null })
        .eq('id', user.id)
        .select('phone')
        .single();
      const profile = unwrap(data, error);
      return { data: { phone: profile?.phone || '' } };
    }

    
if (path === '/api/parent/invite') {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error('Your session has expired. Sign in again.');
  const { data, error } = await supabase.functions.invoke('parent-portal', {
    body: { action: 'invite', ...body },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (error) throw new Error(error.message || 'Parent invitation failed.');
  if (data?.error) throw new Error(data.error);
  return { data };
}

if (path === '/api/team/invite') {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) throw sessionError;

  const accessToken = sessionData.session?.access_token;


  if (!accessToken) {
    throw new Error('Your session has expired. Sign in again.');
  }

  const { data, error } = await supabase.functions.invoke(
    'staff-invite',
    {
      body: { ...body },
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (error) throw new Error(error.message || 'Staff invitation failed.');

  return { data };
}



    if (path === '/api/classes') {
      const className = String(body.className || '').trim();
      const { data, error } = await supabase
        .from('school_classes')
        .insert({ class_name: className })
        .select('id,class_name')
        .single();
      const row = unwrap(data, error);
      if (!row) throw new Error('Class could not be created.');
      return { data: { id: row.id, className: row.class_name } };
    }

    if (path === '/api/assignments') {
      const userId = String(body.userId || '');
      const className = String(body.className || '');
      const kind = body.kind === 'subject' ? 'subject' : 'class';
      const subject = kind === 'subject' ? String(body.subject || '').trim() : '';
      if (!userId || !className || (kind === 'subject' && !subject)) {
        throw new Error('Choose a staff member, class and subject when required.');
      }
      const { data: previous, error: previousError } = await supabase
        .from('school_assignments')
        .select('id')
        .eq('class_name', className)
        .eq('kind', kind)
        .eq('subject', subject);
      const oldRows = unwrap(previous, previousError) || [];
      if (oldRows.length) {
        const { error } = await supabase
          .from('school_assignments')
          .delete()
          .in('id', oldRows.map((row: AnyRow) => row.id));
        unwrap(null, error);
      }
      const { data, error } = await supabase
        .from('school_assignments')
        .insert({
          user_id: userId,
          email: String(body.email || ''),
          class_name: className,
          subject,
          kind,
        })
        .select('id,user_id,email,class_name,subject,kind')
        .single();
      const row = unwrap(data, error);
      if (!row) throw new Error('Staff assignment could not be saved.');
      return { data: { ...mapAssignment(row), replaced: oldRows.length > 0 } };
    }

    if (path === '/api/messages') {
      const user = await getCurrentUser();
      const { data, error } = await supabase
        .from('school_messages')
        .insert({
          sender: user.user_metadata?.full_name || user.email || 'Staff',
          email: user.email || '',
          message: String(body.message || '').trim(),
          created_by: user.id,
          status: 'Open',
        })
        .select('id')
        .single();
      const message = unwrap(data, error);
      if (!message) throw new Error('Message could not be saved.');
      return { data: { id: message.id, ok: true } };
    }

    const pinMatch = path.match(/^\/api\/students\/([^/]+)\/pin\/generate$/);
    if (pinMatch) {
      const studentId = decodeURIComponent(pinMatch[1]);
      const { data: studentData, error: studentError } = await supabase
        .from('school_students')
        .select('full_name')
        .eq('id', studentId)
        .single();
      const student = unwrap(studentData, studentError);
      if (!student) throw new Error('Student not found.');
      let token = '';
      let saved = false;
      for (let attempt = 0; attempt < 5 && !saved; attempt++) {
        token = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
        const { error } = await supabase.rpc('school_set_student_pin', {
          p_student_id: studentId,
          p_pin: token,
        });
        if (!error) {
          saved = true;
        } else if (error.code !== '23505') {
          throw new Error(error.message);
        }
      }
      if (!saved) throw new Error('A unique six-digit token could not be generated. Please try again.');
      return { data: { ok: true, token, student: { fullName: student.full_name } } };
    }

    const roleMatch = path.match(/^\/api\/team\/([^/]+)\/role$/);
    if (roleMatch) {
      const userId = decodeURIComponent(roleMatch[1]);
      const { error } = await supabase.rpc('school_set_staff_role', {
        p_user_id: userId,
        p_role: body.role,
      });
      unwrap(null, error);
      return { data: { ok: true, role: body.role } };
    }

    if (path === '/api/public/results') {
      const { data, error } = await supabase.rpc('school_lookup_student_result', {
        p_admission_no: String(body.admissionNo || ''),
        p_pin: String(body.pin || ''),
        p_session: String(body.session || ''),
        p_term: String(body.term || ''),
      });
      const result = unwrap(data, error) as AnyRow;
      if (!result?.ok) throw new Error(result?.error || 'Admission number or PIN is incorrect.');
      return { data: result };
    }

    if (path === '/api/exams/publish') {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const session = String(body.session || ''), term = String(body.term || '1st Term');
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,is_active').eq('id', (await getCurrentUser()).id).maybeSingle();
      const actor = unwrap(profile, profileError);
      if (!actor?.is_active) throw new Error('Your school account is inactive.');
      const role = String(actor.role || '');
      const schoolWideManager = ['owner', 'principal', 'headmaster'].includes(role);
      const section = role === 'exam_officer_primary' || role === 'headmaster_primary' ? 'primary' : role === 'exam_officer_junior' || role === 'principal_junior' ? 'junior' : role === 'exam_officer' || role === 'exam_officer_senior' || role === 'principal_senior' ? 'senior' : '';
      if (!schoolWideManager && !section) throw new Error('Only an Exam Officer or authorized school management can publish results.');
      const { data: rows, error: queryError } = await supabase.from('school_results').select('id,class_name,published').eq('session', session).eq('term', term);
      const list = unwrap(rows, queryError) || [];
      const belongs = (name: string) => { const n=String(name||'').trim().toLowerCase(); return section==='primary' ? n.startsWith('primary')||n.startsWith('pri') : section==='junior' ? n.startsWith('js')||n.startsWith('jss')||n.startsWith('junior') : n.startsWith('ss')||n.startsWith('senior'); };
      const ids=list.filter((row:AnyRow)=>row.published!==true&&(schoolWideManager||belongs(row.class_name))).map((row:AnyRow)=>row.id);
      for(let i=0;i<ids.length;i+=200){const {error}=await supabase.from('school_results').update({published:true}).in('id',ids.slice(i,i+200));unwrap(null,error);}
      let notificationSummary: AnyRow | null = null;
      let notificationError = '';
      if (ids.length) {
        const { data: notifyData, error: notifyError } = await supabase.functions.invoke('parent-notifications', {
          body: { action: 'results-published', session, term, resultIds: ids },
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (notifyError || notifyData?.error) notificationError = notifyError?.message || notifyData?.error || 'Parent notifications could not be sent.';
        else notificationSummary = notifyData;
      }
      return {data:{published:ids.length,session,term,section:schoolWideManager?'all':section,notificationSummary,notificationError}};
    }

    throw new Error('This Supabase write operation is not available: ' + path);
  },

  async put(path: string, body: AnyRow = {}): Promise<ApiResponse> {
    const resultMatch = path.match(/^\/api\/results\/([^/]+)$/);
    if (resultMatch) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const ca1=Number(body.ca1),ca2=Number(body.ca2),exam=Number(body.exam);
      if (![ca1,ca2,exam].every(Number.isFinite)||ca1<0||ca1>20||ca2<0||ca2>20||exam<0||exam>60) throw new Error('Enter valid marks: CA1 and CA2 must be 0–20, Exam must be 0–60.');
      const {data,error}=await supabase.from('school_results').update({ca1,ca2,exam}).eq('id',decodeURIComponent(resultMatch[1])).select('*').single();
      return {data:{result:mapResult(unwrap(data,error) as AnyRow)}};
    }

    const restoreMatch = path.match(/^\/api\/students\/([^/]+)\/restore$/);
    if (restoreMatch) {
      const { data, error } = await supabase
        .from('school_students')
        .update({ archived_at: null })
        .eq('id', decodeURIComponent(restoreMatch[1]))
        .select('id,admission_no,full_name,class_name,gender,guardian,phone,date_of_birth,home_address,archived_at,created_at')
        .single();
      return { data: { student: mapStudent(unwrap(data, error) as AnyRow) } };
    }

    const studentMatch = path.match(/^\/api\/students\/([^/]+)$/);
    if (studentMatch) {
      const studentId = decodeURIComponent(studentMatch[1]);
      const { data, error } = await supabase
        .from('school_students')
        .update({
          full_name: String(body.fullName || '').trim(),
          class_name: String(body.className || '').trim(),
          gender: body.gender,
          guardian: String(body.guardian || ''),
          phone: String(body.phone || ''),
          date_of_birth: body.dateOfBirth || null,
          home_address: String(body.homeAddress || '').trim() || null,
        })
        .eq('id', studentId)
        .select('id,admission_no,full_name,class_name,gender,guardian,phone,date_of_birth,home_address,archived_at,created_at')
        .single();
      return { data: { student: mapStudent(unwrap(data, error) as AnyRow) } };
    }

    if (path === '/api/attendance') {
      validateAttendancePayload(body);
      const user = await getCurrentUser();
      const { data, error } = await supabase
        .from('school_attendance')
        .upsert({
          attendance_date: body.date,
          class_name: body.className,
          entries: body.entries || [],
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'attendance_date,class_name' })
        .select('updated_at')
        .single();
      const saved = unwrap(data, error);
      if (!saved) throw new Error('Attendance could not be saved.');
      return { data: { ok: true, updatedAt: saved.updated_at } };
    }

    throw new Error('This Supabase update operation is not available: ' + path);
  },

  async delete(path: string): Promise<ApiResponse> {
    const studentMatch = path.match(/^\/api\/students\/([^/]+)$/);
    if (studentMatch) {
      const { error } = await supabase
        .from('school_students')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', decodeURIComponent(studentMatch[1]));
      return { data: unwrap({ ok: true }, error) };
    }

    const assignmentMatch = path.match(/^\/api\/assignments\/([^/]+)$/);
    if (assignmentMatch) {
      const { error } = await supabase
        .from('school_assignments')
        .delete()
        .eq('id', decodeURIComponent(assignmentMatch[1]));
      return { data: unwrap({ ok: true }, error) };
    }

    const accountMatch = path.match(/^\/api\/accounts\/([^/]+)$/);
    if (accountMatch) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Your session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('account-requests', {
        body: { action: 'delete-account', accountType: 'staff', targetId: decodeURIComponent(accountMatch[1]), confirmation: 'DELETE' },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) {
        const payload = await error.context?.clone?.().json?.().catch(() => null);
        throw new Error(payload?.error || error.message || 'The staff account could not be deleted.');
      }
      if (data?.error) throw new Error(data.error);
      return { data };
    }

    const teamMatch = path.match(/^\/api\/team\/([^/]+)$/);
    if (teamMatch) {
      const userId = decodeURIComponent(teamMatch[1]);
      const { data: actorData, error: actorError } = await supabase.auth.getUser();
      const actor = unwrap(actorData, actorError).user;
      if (!actor || actor.id === userId) throw new Error('You cannot deactivate your own account.');
      const { data: actorProfile, error: actorProfileError } = await supabase
        .from('profiles')
        .select('role,is_active')
        .eq('id', actor.id)
        .maybeSingle();
      const activeRole = unwrap(actorProfile, actorProfileError);
      if (!activeRole?.is_active || !['owner', 'principal', 'headmaster', 'principal_junior', 'principal_senior', 'headmaster_primary'].includes(activeRole.role)) {
        throw new Error('Only authorized school management can deactivate staff accounts.');
      }
      const { error } = await supabase.rpc('school_deactivate_staff', { p_user_id: userId });
      return { data: { ok: true, deactivated: unwrap(true, error) } };
    }

    throw new Error('This Supabase delete operation is not available: ' + path);
  },
};

const isNetworkFailure = (error: unknown): boolean => {
  const message = String((error as Error)?.message || error || '');
  return typeof navigator !== 'undefined' &&
    (!navigator.onLine || error instanceof TypeError || /failed to fetch|network|load failed|offline/i.test(message));
};

const offlineCachePaths = new Set([
  // The signed-in user's own profile is safe to cache under that user's private device key.
  '/api/me',
  '/api/students',
  // Archived student records are read-only and cached only for the signed-in user.
  '/api/students/archive',
  '/api/classes',
  '/api/attendance',
  '/api/results',
  // Read-only academic history screens are safe to reuse from this user's device cache.
  '/api/attendance/history',
  '/api/attendance/student-history',
  '/api/students/class-history',
  // Staff can view their permitted class/subject assignments offline; cache remains user-scoped.
  '/api/assignments',
  // Parent dashboard data is scoped to the signed-in parent and is read-only; cache it for offline viewing.
  '/api/parent/dashboard',
]);

const currentOfflineUserId = async (): Promise<string | null> => {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (!error && data.session?.user?.id) return data.session.user.id;
  } catch (error) {
    console.warn('Could not read the current session through Supabase; checking the saved local session.', error);
  }

  // A failed network request can interrupt session refresh. Use the locally
  // persisted identity only to associate this device's offline queue. The
  // server still verifies the real access token when queued writes are synced.
  try {
    const storageKey = 'sb-kpendnweidrocsnrgjyg-auth-token';
    const rawSession = typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
    if (!rawSession) return null;
    const savedSession = JSON.parse(rawSession);
    const userId = savedSession?.user?.id;
    const accessToken = savedSession?.access_token;
    if (typeof userId === 'string' && userId && typeof accessToken === 'string' && accessToken) return userId;
  } catch (error) {
    console.warn('Could not read the saved local school session.', error);
  }
  return null;
};

const offlineCacheKey = (userId: string, path: string, config?: { params?: Record<string, any> }) =>
  userId + ':' + path + ':' + JSON.stringify(config?.params || {});

// Prevent automatic, manual, and cross-tab sync attempts from processing the same queue at once.
let offlineSyncInFlight: Promise<void> | null = null;

const assertOfflineEditUnchanged = async (write: OfflineWrite): Promise<void> => {
  if (!write.baseSnapshot) return;
  if (write.path.startsWith('/api/students/')) {
    const remote = await onlineApi.get('/api/students');
    const id = decodeURIComponent(write.path.split('/').pop() || '');
    const current = remote.data?.items?.find((item: AnyRow) => String(item.id) === id);
    if (!current) throw new Error('This student is no longer available on the server. The offline edit remains queued for review.');
    const fields = ['fullName', 'className', 'gender', 'guardian', 'phone', 'dateOfBirth', 'homeAddress'];
    if (fields.some(field => JSON.stringify(current[field] ?? null) !== JSON.stringify(write.baseSnapshot?.[field] ?? null))) {
      throw new Error('This student was changed on the server after this device went offline. The offline edit remains queued. Review the latest student record before trying again.');
    }
  } else if (write.path.startsWith('/api/results/')) {
    const remote = await onlineApi.get('/api/results');
    const id = decodeURIComponent(write.path.split('/').pop() || '');
    const current = remote.data?.items?.find((item: AnyRow) => String(item.id) === id);
    if (!current) throw new Error('This result is no longer available on the server. The offline marks edit remains queued for review.');
    if (['ca1', 'ca2', 'exam'].some(field => Number(current[field] || 0) !== Number(write.baseSnapshot?.[field] || 0))) {
      throw new Error('These marks were changed on the server after this device went offline. The offline edit remains queued. Review the latest marks before trying again.');
    }
  }
};

const runOfflineSyncQueue = async (isLockValid: () => boolean = () => true): Promise<void> => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const userId = await currentOfflineUserId();
  if (!userId) return;
  const writes = await listOfflineWrites(userId);
  const syncErrors: string[] = [];
  for (const write of writes.sort((a, b) => a.createdAt - b.createdAt)) {
    if (!navigator.onLine || !isLockValid()) break;
    try {
      // A login can change while the queue is running. Only its owning session
      // may process or remove a queued change.
      const activeUserId = await currentOfflineUserId();
      if (!activeUserId || activeUserId !== userId || write.userId !== userId) break;
      await updateOfflineWrite({ ...write, syncAttempts: (write.syncAttempts || 0) + 1, lastSyncAttemptAt: Date.now() });
      if (write.method === 'PUT' && (write.path.startsWith('/api/students/') || write.path.startsWith('/api/results/'))) await assertOfflineEditUnchanged(write);
      if (write.path === '/api/attendance') {
        const remoteSheet = await onlineApi.get('/api/attendance', {
          params: { date: write.body.date, className: write.body.className },
        });
        if ((remoteSheet.data?.updatedAt || null) !== (write.baseUpdatedAt || null)) {
          throw new Error('Attendance was changed on the server after this device went offline. Review the sheet before syncing.');
        }
      }
      if (write.method === 'POST') {
        const beforePostUserId = await currentOfflineUserId();
        if (!beforePostUserId || beforePostUserId !== write.userId || !isLockValid()) break;
        const synced = await onlineApi.post(write.path, write.body);
        if (write.path === '/api/students') {
          const userIdForCache = write.userId;
          const cacheKey = offlineCacheKey(userIdForCache, '/api/students');
          const localId = String(write.body.localId || '');
          try {
            const cached = await readOfflineCache<ApiResponse>(cacheKey, userIdForCache);
            if (cached?.data?.items) {
              await writeOfflineCache({
                key: cacheKey, userId: userIdForCache,
                value: { data: { ...cached.data, items: cached.data.items.filter((item: AnyRow) => item.id !== localId) } },
                savedAt: Date.now(),
              });
            }
          } catch (cacheError) {
            // The server has accepted the student; cache maintenance must not replay registration.
            console.warn('Student synced, but its offline cache could not be refreshed:', cacheError);
          }
          window.dispatchEvent(new CustomEvent('school-student-synced', { detail: { localId, student: synced.data?.student } }));
        }
        if (write.path === '/api/results' && synced.data?.result) {
          const cacheKey = offlineCacheKey(write.userId, '/api/results');
          try {
            const cached = await readOfflineCache<ApiResponse>(cacheKey, write.userId);
            if (cached?.data?.items) {
              const result = synced.data.result;
              const exists = cached.data.items.some((item: AnyRow) => item.id === result.id);
              await writeOfflineCache({
                key: cacheKey, userId: write.userId,
                value: { data: { ...cached.data, items: exists
                  ? cached.data.items.map((item: AnyRow) => item.id === result.id ? result : item)
                  : [result, ...cached.data.items] } },
                savedAt: Date.now(),
              });
            }
          } catch (cacheError) {
            console.warn('Results synced, but the offline cache could not be refreshed:', cacheError);
          }
          window.dispatchEvent(new CustomEvent('school-result-synced', { detail: { result: synced.data.result } }));
        }
      } else {
        const beforePutUserId = await currentOfflineUserId();
        if (!beforePutUserId || beforePutUserId !== write.userId || !isLockValid()) break;
        const synced = await onlineApi.put(write.path, write.body);
        if (write.path.startsWith('/api/students/')) {
          const cacheKey = offlineCacheKey(write.userId, '/api/students');
          try {
            const cached = await readOfflineCache<ApiResponse>(cacheKey, write.userId);
            if (cached?.data?.items && synced.data?.student) {
              await writeOfflineCache({
                key: cacheKey, userId: write.userId,
                value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => item.id === synced.data.student.id ? synced.data.student : item) } },
                savedAt: Date.now(),
              });
            }
          } catch (cacheError) {
            console.warn('Student edit synced, but the offline cache could not be refreshed:', cacheError);
          }
          window.dispatchEvent(new CustomEvent('school-student-synced', { detail: { localId: String(write.body._offlineLocalId || ''), student: synced.data?.student } }));
        }
        if (write.path.startsWith('/api/results/') && synced.data?.result) {
          const cacheKey = offlineCacheKey(write.userId, '/api/results');
          try {
            const cached = await readOfflineCache<ApiResponse>(cacheKey, write.userId);
            if (cached?.data?.items) {
              await writeOfflineCache({
                key: cacheKey, userId: write.userId,
                value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => item.id === synced.data.result.id ? synced.data.result : item) } },
                savedAt: Date.now(),
              });
            }
          } catch (cacheError) {
            console.warn('Result edit synced, but the offline cache could not be refreshed:', cacheError);
          }
          window.dispatchEvent(new CustomEvent('school-result-synced', { detail: { result: synced.data.result } }));
        }
      }
      await removeOfflineWrite(write.id, write.userId);
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
    } catch (error) {
      console.warn('Offline school data is still waiting to sync:', error);
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      const message = error instanceof Error ? error.message : 'An offline record could not be synced. It remains safely queued.';
      try {
        await updateOfflineWrite({
          ...write,
          syncAttempts: (write.syncAttempts || 0) + 1,
          lastSyncAttemptAt: Date.now(),
          lastSyncError: message.slice(0, 1000),
        });
      } catch (trackingError) {
        console.warn('Could not save the offline sync error details; the original queued record remains:', trackingError);
      }
      syncErrors.push(message);
      // A network interruption should pause the queue. A data conflict or a
      // record-specific validation/permission error should not block unrelated
      // records from syncing; the failed record remains queued for review.
      if (isNetworkFailure(error)) break;
    }
  }
  window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
  if (syncErrors.length) {
    const first = syncErrors[0];
    const additional = syncErrors.length > 1 ? ' (' + (syncErrors.length - 1) + ' other record(s) also need review.)' : '';
    throw new Error(first + additional + ' Failed records remain safely queued; other independent records were synced where possible.');
  }
};

export const syncOfflineWrites = async (): Promise<void> => {
  if (offlineSyncInFlight) return offlineSyncInFlight;

  const run = async () => {
    if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
      await navigator.locks.request(
        'hidayatul-adfal-offline-sync',
        { mode: 'exclusive', ifAvailable: true },
        async lock => {
          if (lock) await runOfflineSyncQueue();
        }
      );
      return;
    }
    const acquired = await withOfflineSyncLock(isLockValid => runOfflineSyncQueue(isLockValid));
    if (!acquired) return;
  };

  offlineSyncInFlight = run();
  try {
    await offlineSyncInFlight;
  } finally {
    offlineSyncInFlight = null;
  }
};

export const api = {
  async get(path: string, config?: { params?: Record<string, any> }): Promise<ApiResponse> {
    const userId = await currentOfflineUserId();
    const cacheable = offlineCachePaths.has(path) && Boolean(userId);
    try {
      const result = await onlineApi.get(path, config);
      if (cacheable && userId) {
        try {
          await writeOfflineCache({
            key: offlineCacheKey(userId, path, config),
            userId,
            value: result,
            savedAt: Date.now(),
          });
        } catch (cacheError) {
          // The live server response is still valid when local storage is full or unavailable.
          console.warn('Could not refresh the offline cache; the online response will still be returned:', cacheError);
        }
      }
      return result;
    } catch (error) {
      if (isNetworkFailure(error)) {
        if (cacheable && userId) {
          const cached = await readOfflineCache<ApiResponse>(offlineCacheKey(userId, path, config), userId);
          if (cached) return cached;
          throw new Error('This information has not been saved on this device for offline use yet. Connect to the internet and open it once, then try again offline.');
        }
        throw new Error('This page needs an internet connection. Reconnect and try again.');
      }
      throw error;
    }
  },

  async post(path: string, body: AnyRow = {}): Promise<ApiResponse> {
    if (path === '/api/results') validateResultMarks(body);
    if (path === '/api/students') {
      const localId = String(body.localId || ('offline-student-' + crypto.randomUUID()));
      body = { ...body, localId };
    }
    if (path === '/api/students' && typeof navigator !== 'undefined' && !navigator.onLine) {
      const userId = await currentOfflineUserId();
      if (!userId) throw new Error('Sign in while connected to the internet before registering students offline.');
      const localId = String(body.localId);
      const student = {
        id: localId, admissionNo: 'PENDING SYNC', fullName: String(body.fullName || '').trim(),
        className: String(body.className || '').trim(), gender: String(body.gender || 'Male'),
        guardian: String(body.guardian || ''), phone: String(body.phone || ''),
        dateOfBirth: String(body.dateOfBirth || ''), homeAddress: String(body.homeAddress || ''),
        archivedAt: null,
      };
      const queuedBody = { ...body, localId };
      await enqueueOfflineWrite({ id: 'student-register:' + localId, userId, method: 'POST', path, body: queuedBody, createdAt: Date.now() });
      const cacheKey = offlineCacheKey(userId, '/api/students');
      const cached = await readOfflineCache<ApiResponse>(cacheKey, userId);
      if (cached?.data?.items) {
        await writeOfflineCache({ key: cacheKey, userId, value: { data: { ...cached.data, items: [student, ...cached.data.items] } }, savedAt: Date.now() });
      }
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      return { data: { student, queued: true } };
    }
    if (path === '/api/results' && typeof navigator !== 'undefined' && !navigator.onLine) {
      const userId = await currentOfflineUserId();
      if (!userId) throw new Error('Sign in while connected to the internet before saving marks offline.');
      const studentId = String(body.studentId || '');
      const subject = String(body.subject || '').trim().toLowerCase();
      const session = String(body.session || '');
      const term = String(body.term || '1st Term');
      if (!studentId || !subject || !session || !body.className) {
        throw new Error('Choose a student, class, subject and academic session before saving offline.');
      }
      const stableKey = [userId, studentId, String(body.className), subject, session, term].join(':');
      await enqueueOfflineWrite({
        id: 'result:' + stableKey,
        userId,
        method: 'POST',
        path: '/api/results',
        body,
        createdAt: Date.now(),
      });
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      return { data: { ok: true, queued: true } };
    }
    try {
      return await onlineApi.post(path, body);
    } catch (error) {
      if (path === '/api/students' && isNetworkFailure(error)) {
        const userId = await currentOfflineUserId();
        if (!userId) throw error;
        const localId = String(body.localId || '');
        const student = {
          id: localId, admissionNo: 'PENDING SYNC', fullName: String(body.fullName || '').trim(),
          className: String(body.className || '').trim(), gender: String(body.gender || 'Male'),
          guardian: String(body.guardian || ''), phone: String(body.phone || ''),
          dateOfBirth: String(body.dateOfBirth || ''), homeAddress: String(body.homeAddress || ''),
          archivedAt: null,
        };
        await enqueueOfflineWrite({ id: 'student-register:' + localId, userId, method: 'POST', path, body: { ...body, localId }, createdAt: Date.now() });
        const cacheKey = offlineCacheKey(userId, '/api/students');
        const cached = await readOfflineCache<ApiResponse>(cacheKey, userId);
        if (cached?.data?.items) {
          await writeOfflineCache({ key: cacheKey, userId, value: { data: { ...cached.data, items: [student, ...cached.data.items] } }, savedAt: Date.now() });
        }
        window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
        return { data: { student, queued: true } };
      }
      if (path !== '/api/results' || !isNetworkFailure(error)) throw error;
      const userId = await currentOfflineUserId();
      if (!userId) throw error;
      const studentId = String(body.studentId || '');
      const subject = String(body.subject || '').trim().toLowerCase();
      const session = String(body.session || '');
      const term = String(body.term || '1st Term');
      if (!studentId || !subject || !session || !body.className) throw error;
      const stableKey = [userId, studentId, String(body.className), subject, session, term].join(':');
      await enqueueOfflineWrite({
        id: 'result:' + stableKey,
        userId,
        method: 'POST',
        path: '/api/results',
        body,
        createdAt: Date.now(),
      });
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      return { data: { ok: true, queued: true } };
    }
  },

  async put(path: string, body: AnyRow = {}): Promise<ApiResponse> {
    const classRenameMatch = path.match(/^\/api\/classes\/([^/]+)$/);
    if (classRenameMatch) {
      const oldClassName = decodeURIComponent(classRenameMatch[1]);
      const newClassName = String(body.newClassName || '').trim();
      if (!newClassName) throw new Error('Enter a valid new class name.');
      const { data, error } = await supabase.rpc('school_rename_class', {
        p_old_class_name: oldClassName,
        p_new_class_name: newClassName,
      });
      return { data: unwrap(data, error) };
    }
    if (path === '/api/attendance') validateAttendancePayload(body);
    if (/^\/api\/results\/[^/]+$/.test(path)) validateResultMarks(body);
    const studentPathMatch = path.match(/^\/api\/students\/([^/]+)$/);
    if (studentPathMatch && typeof navigator !== 'undefined' && !navigator.onLine) {
      const userId = await currentOfflineUserId();
      if (!userId) throw new Error('Sign in while connected to the internet before editing students offline.');
      const studentId = decodeURIComponent(studentPathMatch[1]);
      const cached = await readOfflineCache<ApiResponse>(offlineCacheKey(userId, '/api/students'), userId);
      const existing = cached?.data?.items?.find((item: AnyRow) => item.id === studentId);
      if (!existing) throw new Error('This student is not available in the offline cache. Open the student list while online first.');
      if (studentId.startsWith('offline-student-')) {
        const queued = await listOfflineWrites(userId);
        const registration = queued.find(write => write.path === '/api/students' && write.body.localId === studentId);
        if (!registration) throw new Error('This new student is waiting to sync. Try again after internet returns.');
        await enqueueOfflineWrite({ ...registration, body: { ...registration.body, ...body } });
      } else {
        const queued = await listOfflineWrites(userId);

        const previous = queued.find(write => write.id === 'student-edit:' + userId + ':' + studentId);

        const baseSnapshot = previous?.baseSnapshot || {

          fullName: existing.fullName, className: existing.className, gender: existing.gender,

          guardian: existing.guardian, phone: existing.phone, dateOfBirth: existing.dateOfBirth,

          homeAddress: existing.homeAddress,

        };

        await enqueueOfflineWrite({

          id: 'student-edit:' + userId + ':' + studentId, userId, method: 'PUT', path,

          body: { ...body, _offlineLocalId: studentId }, createdAt: previous?.createdAt || Date.now(), baseSnapshot,

        });
      }
      const updatedStudent = { ...existing, ...body };
      if (cached?.data?.items) {
        await writeOfflineCache({
          key: offlineCacheKey(userId, '/api/students'), userId,
          value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => item.id === studentId ? updatedStudent : item) } },
          savedAt: Date.now(),
        });
      }
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      return { data: { student: updatedStudent, queued: true } };
    }
    const resultPathMatch = path.match(/^\/api\/results\/([^/]+)$/);
    if (resultPathMatch && typeof navigator !== 'undefined' && !navigator.onLine) {
      const userId = await currentOfflineUserId();
      if (!userId) throw new Error('Sign in while connected to the internet before editing marks offline.');
      const resultId = decodeURIComponent(resultPathMatch[1]);
      const cached = await readOfflineCache<ApiResponse>(offlineCacheKey(userId, '/api/results'), userId);
      if (!cached || !cached.data?.items) throw new Error('Open the results list while online before editing marks offline.');
      const existing = cached.data.items.find((item: AnyRow) => String(item.id) === resultId);
      const ca1 = Number(body.ca1), ca2 = Number(body.ca2), exam = Number(body.exam);
      if (![ca1, ca2, exam].every(Number.isFinite) || ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || exam < 0 || exam > 60) {
        throw new Error('Enter valid marks: CA1 and CA2 must be 0–20, Exam must be 0–60.');
      }
      const updatedResult = { ...(existing || {}), ...body, id: resultId, ca1, ca2, exam, total: ca1 + ca2 + exam };
      const queued = await listOfflineWrites(userId);

      const previous = queued.find(write => write.id === 'result-edit:' + userId + ':' + resultId);

      if (!existing && !previous?.baseSnapshot) throw new Error('Open this result while online before editing it offline so its original marks can be protected.');

      const baseSnapshot = previous?.baseSnapshot || { ca1: existing?.ca1, ca2: existing?.ca2, exam: existing?.exam };

      await enqueueOfflineWrite({

        id: 'result-edit:' + userId + ':' + resultId,

        userId, method: 'PUT', path, body: { ca1, ca2, exam },

        createdAt: previous?.createdAt || Date.now(), baseSnapshot,

      });
      if (cached?.data?.items) {
        if (cached?.data?.items) {
          await writeOfflineCache({
            key: offlineCacheKey(userId, '/api/results'), userId,
            value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => String(item.id) === resultId ? updatedResult : item) } },
            savedAt: Date.now(),
          });
        }
      }
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      return { data: { result: updatedResult, queued: true } };
    }
    if (path === '/api/attendance' && typeof navigator !== 'undefined' && !navigator.onLine) {
      const userId = await currentOfflineUserId();
      if (!userId) throw new Error('Sign in while connected to the internet before saving attendance offline.');
      const write: OfflineWrite = {
        id: 'attendance:' + userId + ':' + String(body.date) + ':' + String(body.className),
        userId,
        method: 'PUT' as const,
        path: '/api/attendance' as const,
        body,
        createdAt: Date.now(),
      };
      const config = { params: { date: body.date, className: body.className } };
      const key = offlineCacheKey(userId, '/api/attendance', config);
      const cached = await readOfflineCache<ApiResponse>(key, userId);
      write.baseUpdatedAt = cached?.data?.updatedAt || null;
      await enqueueOfflineWrite(write);
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      if (cached?.data) {
        await writeOfflineCache({
          key,
          userId,
          value: { data: { ...cached.data, entries: body.entries || [] } },
          savedAt: Date.now(),
        });
      }
      return { data: { ok: true, queued: true } };
    }
    try {
      return await onlineApi.put(path, body);
    } catch (error) {
      const resultPathMatch = path.match(/^\/api\/results\/([^/]+)$/);
      if (resultPathMatch && isNetworkFailure(error)) {
        const userId = await currentOfflineUserId();
        if (!userId) throw error;
        const resultId = decodeURIComponent(resultPathMatch[1]);
        const cached = await readOfflineCache<ApiResponse>(offlineCacheKey(userId, '/api/results'), userId);
        if (!cached?.data?.items) throw new Error('Open the results list while online before editing marks offline.');
        const existing = cached.data.items.find((item: AnyRow) => String(item.id) === resultId);
        const ca1 = Number(body.ca1), ca2 = Number(body.ca2), exam = Number(body.exam);
        if (![ca1, ca2, exam].every(Number.isFinite) || ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || exam < 0 || exam > 60) throw error;
        const updatedResult = { ...(existing || {}), ...body, id: resultId, ca1, ca2, exam, total: ca1 + ca2 + exam };
        const queued = await listOfflineWrites(userId);

        const previous = queued.find(write => write.id === 'result-edit:' + userId + ':' + resultId);

        if (!existing && !previous?.baseSnapshot) throw new Error('Open this result while online before editing it offline so its original marks can be protected.');

        const baseSnapshot = previous?.baseSnapshot || { ca1: existing?.ca1, ca2: existing?.ca2, exam: existing?.exam };

        await enqueueOfflineWrite({

          id: 'result-edit:' + userId + ':' + resultId,

          userId, method: 'PUT', path, body: { ca1, ca2, exam },

          createdAt: previous?.createdAt || Date.now(), baseSnapshot,

        });
        await writeOfflineCache({
          key: offlineCacheKey(userId, '/api/results'), userId,
          value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => String(item.id) === resultId ? updatedResult : item) } },
          savedAt: Date.now(),
        });
        window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
        return { data: { result: updatedResult, queued: true } };
      }
      if (studentPathMatch && isNetworkFailure(error)) {
        const userId = await currentOfflineUserId();
        if (!userId) throw error;
        const studentId = decodeURIComponent(studentPathMatch[1]);
        const cached = await readOfflineCache<ApiResponse>(offlineCacheKey(userId, '/api/students'), userId);
        const existing = cached?.data?.items?.find((item: AnyRow) => item.id === studentId);
        if (!existing) throw new Error('This student is not available in the offline cache. Open the student list while online first.');
        if (studentId.startsWith('offline-student-')) {
          const queued = await listOfflineWrites(userId);
          const registration = queued.find(write => write.path === '/api/students' && write.body.localId === studentId);
          if (!registration) throw error;
          await enqueueOfflineWrite({ ...registration, body: { ...registration.body, ...body } });
        } else {
          const queued = await listOfflineWrites(userId);

          const previous = queued.find(write => write.id === 'student-edit:' + userId + ':' + studentId);

          const baseSnapshot = previous?.baseSnapshot || {

            fullName: existing.fullName, className: existing.className, gender: existing.gender,

            guardian: existing.guardian, phone: existing.phone, dateOfBirth: existing.dateOfBirth,

            homeAddress: existing.homeAddress,

          };

          await enqueueOfflineWrite({

            id: 'student-edit:' + userId + ':' + studentId, userId, method: 'PUT', path,

            body: { ...body, _offlineLocalId: studentId }, createdAt: previous?.createdAt || Date.now(), baseSnapshot,

          });
        }
        const updatedStudent = { ...existing, ...body };
        if (cached?.data?.items) {
          await writeOfflineCache({
            key: offlineCacheKey(userId, '/api/students'), userId,
            value: { data: { ...cached.data, items: cached.data.items.map((item: AnyRow) => item.id === studentId ? updatedStudent : item) } },
            savedAt: Date.now(),
          });
        }
        window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
        return { data: { student: updatedStudent, queued: true } };
      }
      if (path !== '/api/attendance' || !isNetworkFailure(error)) throw error;
      const userId = await currentOfflineUserId();
      if (!userId) throw error;
      const config = { params: { date: body.date, className: body.className } };
      const key = offlineCacheKey(userId, '/api/attendance', config);
      const cached = await readOfflineCache<ApiResponse>(key, userId);
      await enqueueOfflineWrite({
        id: 'attendance:' + userId + ':' + String(body.date) + ':' + String(body.className),
        userId,
        method: 'PUT',
        path: '/api/attendance',
        body,
        createdAt: Date.now(),
        baseUpdatedAt: cached?.data?.updatedAt || null,
      });
      window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
      if (cached?.data) {
        await writeOfflineCache({
          key,
          userId,
          value: { data: { ...cached.data, entries: body.entries || [] } },
          savedAt: Date.now(),
        });
      }
      return { data: { ok: true, queued: true } };
    }
  },

  async delete(path: string): Promise<ApiResponse> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('This action needs an internet connection. No changes were made. Reconnect to the internet and try again.');
    }
    const classDeleteMatch = path.match(/^\/api\/classes\/([^/]+)$/);
    if (classDeleteMatch) {
      const className = decodeURIComponent(classDeleteMatch[1]);
      const { data, error } = await supabase.rpc('school_delete_class', { p_class_name: className });
      return { data: unwrap(data, error) };
    }
    try {
      return await onlineApi.delete(path);
    } catch (error) {
      if (isNetworkFailure(error)) {
        throw new Error('The connection was interrupted. This action was not saved. Check the record before trying again.');
      }
      throw error;
    }
  },
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void syncOfflineWrites(); });
  window.addEventListener('load', () => { if (navigator.onLine) void syncOfflineWrites(); });
}
