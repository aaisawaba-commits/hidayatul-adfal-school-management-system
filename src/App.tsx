import { useEffect, useMemo, useState } from 'react';
import { api, supabase, syncOfflineWrites } from './supabase';
import { downloadBlobFile, exportRowsCsv, printRowsPdf, printReportElement, type ExportColumn } from './exportUtils';
import { clearUserOfflineCache, countOfflineWrites, getOfflineCacheSummary, getOfflineStorageEstimate, listOfflineWrites, requestPersistentOfflineStorage, restoreOfflineWrites, type OfflineWrite } from './offlineStore';
import { getLatestLocalBackup, listLocalBackups, saveLocalBackup } from './backupStore';
import { downloadCloudBackup, listCloudBackups, saveCloudBackup } from './cloudBackup';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CalendarCheck,
  Check,
  ChevronDown,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Users,
  PieChart,
  X,
  ChartNoAxesCombined,
  TrendingUp,
  UserPlus,
  School,
  Bell,
  Mail,
  Archive,
  RotateCcw,
  Clock3,
  Download,
  FileSpreadsheet,
  Sparkles,
  Database,
  Upload,
  DownloadCloud,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Copy } from 'lucide-react';
import SchoolFees from './SchoolFees';
import ParentFeeLedger from './ParentFeeLedger';
import { AccountApprovals, ParentLinkManager, PublicAccountSignup } from './AccountAccess';
import StaffActivityAudit from './StaffActivityAudit';
import AccountDeletionHistory from './AccountDeletionHistory';
import StaffAttendance from './StaffAttendance';
import StaffPayroll from './StaffPayroll';
import SchoolWideFinancialDashboard from './SchoolWideFinancialDashboard';
import SchoolProfitLossReport from './SchoolProfitLossReport';
import SchoolFeesFinancialAnalysis from './SchoolFeesFinancialAnalysis';
import StudentFeePaymentHistory from './StudentFeePaymentHistory';


function ReportVerificationQr({ studentId, session, term }: { studentId: string; session: string; term: string }) {
  const verificationUrl = new URL('https://kpendnweidrocsnrgjyg.supabase.co/functions/v1/verify-report');
  verificationUrl.searchParams.set('student_id', studentId);
  verificationUrl.searchParams.set('session', session);
  verificationUrl.searchParams.set('term', term);
  const qrImageUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=112x112&margin=1&data=' + encodeURIComponent(verificationUrl.toString());
  return (
    <div className="report-verification">
      <img src={qrImageUrl} alt="QR code to verify this report card" />
      <span><b>REPORT VERIFICATION</b><small>Scan to verify authenticity</small></span>
    </div>
  );
}

type User = { userId: string; email?: string; name?: string; phone?: string };
type Student = {
  id: string;
  admissionNo: string;
  fullName: string;
  className: string;
  gender: string;
  guardian: string;
  phone: string;
  dateOfBirth: string;
  homeAddress: string;
  archivedAt: string | null;
  createdAt?: string;
};
type Entry = {
  studentId: string;
  fullName: string;
  admissionNo: string;
  status: 'Not Marked' | 'Present' | 'Absent' | 'Late';
};
type AttendanceHistoryRecord = {
  date: string;
  className: string;
  entries: Entry[];
  updatedAt: string | null;
};
type Result = {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  subject: string;
  session: string;
  term: string;
  ca1: number;
  ca2: number;
  exam: number;
  total: number;
};
const gradeFor = (score: number) => {
  if (score >= 70) return 'A';
  if (score >= 60) return 'B';
  if (score >= 50) return 'C';
  if (score >= 45) return 'D';
  if (score >= 40) return 'E';
  return 'F';
};
const teacherRemarkFor = (score: number) => {
  if (score >= 70) return 'Excellent performance. Keep it up.';
  if (score >= 60) return 'Very good performance. Work harder.';
  if (score >= 50) return 'Good effort. Aim higher.';
  if (score >= 45) return 'Fair performance. More effort is needed.';
  if (score >= 40) return 'Pass. Give more attention to your studies.';
  return 'Needs serious improvement. Please work harder.';
};
const principalRemarkFor = (score: number) => {
  if (score >= 70) return 'Promoted. Outstanding result.';
  if (score >= 60) return 'Promoted. Very satisfactory.';
  if (score >= 50) return 'Promoted. Satisfactory progress.';
  if (score >= 40) return 'Promoted. Must improve next term.';
  return 'Requires close academic support and monitoring.';
};
const isStrongParentPin = (value: string) => /^\d{8}$/.test(value) && new Set(value).size >= 4 && value !== '12345678' && value !== '87654321';
const classes = [
  'Primary 1',
  'Primary 2',
  'Primary 3',
  'Primary 4',
  'Primary 5',
  'Primary 6',
  'JS1',
  'JS2A',
  'JS2B',
  'JS3',
  'JS3B',
  'SS1A',
  'SS1B',
  'SS2A',
  'SS2B',
  'SS3A',
  'SS3B',
];
const nav = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'profile', label: 'My Profile', icon: UserPlus },
  { id: 'school-fees', label: 'School Fees', icon: FileSpreadsheet },
  { id: 'school-fees-analysis', label: 'School Fees Financial Analysis', icon: ChartNoAxesCombined },
  { id: 'student-fee-payment-history', label: 'Fee Payment History & Defaulters', icon: FileSpreadsheet },
  { id: 'students', label: 'Students', icon: Users },
  { id: 'student-statistics', label: 'Student Statistics', icon: PieChart },
  { id: 'parent-accounts', label: 'Parent Accounts', icon: UserPlus },
  { id: 'account-requests', label: 'Account Approvals', icon: ShieldCheck },
  { id: 'parent-portal-home', label: 'My Children', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'results', label: 'Results & scores', icon: ChartNoAxesCombined },
  { id: 'team', label: 'Staff & teachers', icon: ShieldCheck },
  { id: 'activity-audit', label: 'Staff Activity Audit', icon: Activity },
  { id: 'account-deletion-history', label: 'Account Deletion History', icon: Trash2 },
  { id: 'staff-attendance', label: 'Staff Attendance', icon: CalendarCheck },
  { id: 'payroll', label: 'Staff Payroll', icon: Wallet },
  { id: 'school-finance-dashboard', label: 'School Financial Dashboard', icon: ChartNoAxesCombined },
  { id: 'school-profit-loss', label: 'School Profit & Loss Report', icon: TrendingUp },
  { id: 'classes', label: 'Classes & assignments', icon: School },
  { id: 'exam', label: 'Exam officer', icon: ClipboardList },
  { id: 'score-deletion', label: 'Score deletion & history', icon: Trash2 },
  { id: 'messages', label: 'Staff messages', icon: Bell },
  { id: 'email-settings', label: 'Parent Email Settings', icon: Mail },
  { id: 'student-portal', label: 'Student result portal', icon: GraduationCap },
  { id: 'backup', label: 'Backup & restore', icon: Database },
];

const globalSchoolManagers = ['owner', 'principal', 'headmaster'];
const sectionLeadershipRoles = ['principal_junior', 'principal_senior', 'headmaster_primary'];
const examOfficerRoles = ['exam_officer_primary', 'exam_officer_junior', 'exam_officer', 'exam_officer_senior'];
const accountantRoles = ['accountant', 'accountant_primary', 'accountant_junior', 'accountant_senior'];
const accountantSectionForRole = (role: string | null | undefined) => role === 'accountant_primary' ? 'primary' : role === 'accountant_junior' ? 'junior' : role === 'accountant_senior' ? 'senior' : '';
const admissionOfficerRoles = ['admission_officer_primary', 'admission_officer_junior', 'admission_officer_senior'];
const scoreDeletionRoles = ['owner', 'principal_senior', 'principal_junior', 'exam_officer_junior'];
const admissionSectionForRole = (role: string | null | undefined) => role === 'admission_officer_primary' ? 'primary' : role === 'admission_officer_junior' ? 'junior' : role === 'admission_officer_senior' ? 'senior' : '';
const admissionSectionForClassName = (className: string) => {
  const value = String(className || '').trim().toLowerCase();
  if (value.startsWith('primary') || value.startsWith('pri')) return 'primary';
  if (value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior')) return 'junior';
  if (value.startsWith('ss') || value.startsWith('senior')) return 'senior';
  return '';
};
const reportSectionNameForClass = (className: string) => {
  const section = admissionSectionForClassName(className);
  if (section === 'primary') return 'PRIMARY SCHOOL SECTION';
  if (section === 'junior') return 'JUNIOR SECTION';
  if (section === 'senior') return 'SENIOR SECTION';
  return 'GROUP OF SCHOOL';
};
const isManagementRole = (role: string | null | undefined) =>
  Boolean(role && [...globalSchoolManagers, ...sectionLeadershipRoles].includes(role));
const managementSectionForRole = (role: string | null | undefined) =>
  role === 'principal_junior' ? 'junior'
    : role === 'principal_senior' ? 'senior'
      : role === 'headmaster_primary' ? 'primary' : '';
const roleLabelFor = (role: string) => ({
  owner: 'School Owner',
  accountant: 'Accountant · Legacy school-wide access',
  accountant_primary: 'Accountant · Primary',
  accountant_junior: 'Accountant · Junior',
  accountant_senior: 'Accountant · Senior',
  principal: 'Principal · Legacy school-wide access',
  headmaster: 'Headmaster · Legacy school-wide access',
  principal_junior: 'Principal Junior',
  principal_senior: 'Principal Senior',
  headmaster_primary: 'Headmaster · Primary',
  exam_officer_primary: 'Exam Officer · Primary',
  exam_officer_junior: 'Exam Officer · Junior',
  exam_officer: 'Exam Officer · Senior',
  exam_officer_senior: 'Exam Officer · Senior',
  admission_officer_primary: 'Admission Officer · Primary',
  admission_officer_junior: 'Admission Officer · Junior',
  admission_officer_senior: 'Admission Officer · Senior',
  teacher: 'Teacher',
  inactive: 'Inactive',
  parent: 'Parent / Guardian',
} as Record<string, string>)[role] || role.replaceAll('_', ' ');
const staffRoleOptionsFor = (actorRole: string | null) => {
  const allOptions = [
    ...(actorRole === 'owner' ? [{ value: 'owner', label: 'School Owner' }] : []),
    { value: 'accountant_primary', label: 'Accountant · Primary' },
    { value: 'accountant_junior', label: 'Accountant · Junior' },
    { value: 'accountant_senior', label: 'Accountant · Senior' },
    { value: 'principal_junior', label: 'Principal Junior' },
    { value: 'principal_senior', label: 'Principal Senior' },
    { value: 'headmaster_primary', label: 'Headmaster · Primary' },
    { value: 'exam_officer_primary', label: 'Exam Officer · Primary' },
    { value: 'exam_officer_junior', label: 'Exam Officer · Junior' },
    { value: 'exam_officer', label: 'Exam Officer · Senior' },
    { value: 'admission_officer_primary', label: 'Admission Officer · Primary' },
    { value: 'admission_officer_junior', label: 'Admission Officer · Junior' },
    { value: 'admission_officer_senior', label: 'Admission Officer · Senior' },
    { value: 'teacher', label: 'Teacher' },
  ];
  if (globalSchoolManagers.includes(actorRole || '')) return allOptions;
  const section = managementSectionForRole(actorRole);
  if (!section) return [{ value: 'teacher', label: 'Teacher' }];
  return allOptions.filter(option =>
    option.value === 'teacher' ||
    (section === 'junior' && ['exam_officer_junior', 'admission_officer_junior'].includes(option.value)) ||
    (section === 'senior' && ['exam_officer', 'admission_officer_senior'].includes(option.value)) ||
    (section === 'primary' && ['exam_officer_primary', 'admission_officer_primary'].includes(option.value))
  );
};

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState('overview');
  const [mobileNav, setMobileNav] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [archivedStudents, setArchivedStudents] = useState<Student[]>([]);
  const [showArchivedStudents, setShowArchivedStudents] = useState(false);
  const [studentRegisterExpanded, setStudentRegisterExpanded] = useState(true);
  const [studentRegisterClass, setStudentRegisterClass] = useState('');
  const [promotionSourceClass, setPromotionSourceClass] = useState('');
  const [promotionTargetClass, setPromotionTargetClass] = useState('');
  const [promotionSelectedIds, setPromotionSelectedIds] = useState<string[]>([]);
  const [promotionDestinations, setPromotionDestinations] = useState<Record<string, string>>({});
  const [promotionReview, setPromotionReview] = useState(false);
  const [promotionBusy, setPromotionBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [resultExportSession, setResultExportSession] = useState('');
  const [resultExportTerm, setResultExportTerm] = useState('');
  const [resultExportClass, setResultExportClass] = useState('');
  const [scoreListSize, setScoreListSize] = useState<'compact' | 'normal' | 'full'>('normal');
  const [deleteSelection, setDeleteSelection] = useState({ session: '', term: '', className: '', studentId: '', subject: '' });
  const [deletePreviewRows, setDeletePreviewRows] = useState<any[]>([]);
  const [deleteConfirmWord, setDeleteConfirmWord] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteHistory, setDeleteHistory] = useState<any[]>([]);
  const [deleteHistorySearch, setDeleteHistorySearch] = useState('');
  const [deleteHistoryExportFrom, setDeleteHistoryExportFrom] = useState('');
  const [deleteHistoryExportTo, setDeleteHistoryExportTo] = useState('');
  const [deleteHistoryLoading, setDeleteHistoryLoading] = useState(false);
  const [deleteHistoryExporting, setDeleteHistoryExporting] = useState(false);
  const [deleteHistoryPage, setDeleteHistoryPage] = useState(0);
  const [deleteHistoryTotal, setDeleteHistoryTotal] = useState(0);
  const [deletePreviewReady, setDeletePreviewReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [pendingOfflineWrites, setPendingOfflineWrites] = useState(0);
  const [pendingOfflineBreakdown, setPendingOfflineBreakdown] = useState('');
  const [offlineSyncIssues, setOfflineSyncIssues] = useState<OfflineWrite[]>([]);
  const [showOfflineSyncDetails, setShowOfflineSyncDetails] = useState(false);
  const [offlineCacheSummary, setOfflineCacheSummary] = useState<{ count: number; latestSavedAt: number | null }>({ count: 0, latestSavedAt: null });
  const [offlineStoragePersistent, setOfflineStoragePersistent] = useState<boolean | null>(null);
  const [offlineStorageEstimate, setOfflineStorageEstimate] = useState<{ usage: number | null; quota: number | null; percentUsed: number | null } | null>(null);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [errorText, setErrorText] = useState('');
  useEffect(() => {
    if (user?.userId) {
      requestPersistentOfflineStorage().then(setOfflineStoragePersistent);
      getOfflineStorageEstimate().then(setOfflineStorageEstimate);
    } else {
      setOfflineStorageEstimate(null);
    }
    const updateConnection = () => setIsOnline(navigator.onLine);
    const updateCacheSummary = () => {
      if (!user?.userId) { setOfflineCacheSummary({ count: 0, latestSavedAt: null }); return; }
      getOfflineCacheSummary(user.userId).then(setOfflineCacheSummary).catch(() => setOfflineCacheSummary({ count: 0, latestSavedAt: null }));
    };
    const handleOfflineCacheUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId || detail.userId === user?.userId) updateCacheSummary();
    };
    const updatePending = () => {
      if (!user?.userId) {
        setPendingOfflineWrites(0);
        return;
      }
      listOfflineWrites(user.userId).then(writes => {
        setPendingOfflineWrites(writes.length);
        setOfflineSyncIssues(writes.filter(write => Boolean(write.lastSyncError)).sort((a, b) => (b.lastSyncAttemptAt || 0) - (a.lastSyncAttemptAt || 0)));
        const labels: Record<string, string> = {
          '/api/students': 'Students',
          '/api/results': 'Results',
          '/api/attendance': 'Attendance',
        };
        const counts = writes.reduce((summary, write) => {
          const label = labels[write.path] || 'Other';
          summary[label] = (summary[label] || 0) + 1;
          return summary;
        }, {} as Record<string, number>);
        setPendingOfflineBreakdown(Object.entries(counts).map(([label, count]) => label + ': ' + count).join(' · '));
      }).catch(() => {
        setPendingOfflineWrites(0);
        setPendingOfflineBreakdown('');
      });
    };
    const syncWhenOnline = () => {
      updateConnection();
      if (!user?.userId) return;
      setSyncingOffline(true);
      void syncOfflineWrites().then(updatePending).catch(error => {
        console.warn('Automatic offline sync is waiting for a stable connection:', error);
        updatePending();
      }).finally(() => setSyncingOffline(false));
    };
    const resumeSyncWhenVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) syncWhenOnline();
    };
    window.addEventListener('online', syncWhenOnline);
    window.addEventListener('offline', updateConnection);
    window.addEventListener('focus', resumeSyncWhenVisible);
    window.addEventListener('pageshow', resumeSyncWhenVisible);
    document.addEventListener('visibilitychange', resumeSyncWhenVisible);
    window.addEventListener('school-offline-sync-progress', updatePending);
    window.addEventListener('school-offline-cache-updated', handleOfflineCacheUpdated);
    updateConnection();
    updatePending();
    updateCacheSummary();
    if (navigator.onLine && user?.userId) syncWhenOnline();
    return () => {
      window.removeEventListener('online', syncWhenOnline);
      window.removeEventListener('offline', updateConnection);
      window.removeEventListener('focus', resumeSyncWhenVisible);
      window.removeEventListener('pageshow', resumeSyncWhenVisible);
      document.removeEventListener('visibilitychange', resumeSyncWhenVisible);
      window.removeEventListener('school-offline-sync-progress', updatePending);
      window.removeEventListener('school-offline-cache-updated', handleOfflineCacheUpdated);
    };
  }, [user?.userId]);
  useEffect(() => {
    const handleStudentSynced = (event: Event) => {
      const detail = (event as CustomEvent<{ localId: string; student?: Student }>).detail;
      if (!detail?.localId || !detail.student) return;
      setStudents(previous => {
        const index = previous.findIndex(student => student.id === detail.localId || student.id === detail.student?.id);
        if (index < 0) return [detail.student as Student, ...previous];
        return previous.map((student, rowIndex) => rowIndex === index ? detail.student as Student : student);
      });
    };
    window.addEventListener('school-student-synced', handleStudentSynced);
    return () => window.removeEventListener('school-student-synced', handleStudentSynced);
  }, []);

  const [query, setQuery] = useState('');
  const [studentForm, setStudentForm] = useState({
    fullName: '',
    className: 'JS1',
    gender: 'Male',
    guardian: '',
    phone: '',
    dateOfBirth: '',
    homeAddress: '',
  });
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [profileAttendance, setProfileAttendance] = useState<any>(null);
  const [profileClassHistory, setProfileClassHistory] = useState<any[]>([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [attendanceDate, setAttendanceDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [attendanceClass, setAttendanceClass] = useState('');
  const [attendance, setAttendance] = useState<Entry[]>([]);
  const [attendanceStep, setAttendanceStep] = useState(0);
  const [showFullAttendanceList, setShowFullAttendanceList] = useState(false);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceHistoryRecord[]>([]);
  const [attendanceHistoryClass, setAttendanceHistoryClass] = useState('all');
  const [attendanceHistoryFrom, setAttendanceHistoryFrom] = useState('');
  const [attendanceHistoryTo, setAttendanceHistoryTo] = useState('');
  const [attendanceHistoryLoading, setAttendanceHistoryLoading] = useState(false);
  const [selectedAttendanceHistory, setSelectedAttendanceHistory] = useState<AttendanceHistoryRecord | null>(null);
  const [attendanceStudentSearch, setAttendanceStudentSearch] = useState('');
  const [attendanceStudentId, setAttendanceStudentId] = useState('');
  const [attendanceStudentFrom, setAttendanceStudentFrom] = useState('');
  const [attendanceStudentTo, setAttendanceStudentTo] = useState('');
  const [attendanceStudentReport, setAttendanceStudentReport] = useState<any>(null);
  const [attendanceStudentReportLoading, setAttendanceStudentReportLoading] = useState(false);
  const [legacyAttendanceFrom, setLegacyAttendanceFrom] = useState('');
  const [legacyAttendanceTo, setLegacyAttendanceTo] = useState('');
  const [legacyAttendanceClass, setLegacyAttendanceClass] = useState('all');
  const [legacyAttendanceBusy, setLegacyAttendanceBusy] = useState(false);
  const [legacyAttendanceResult, setLegacyAttendanceResult] = useState<any>(null);
  const [resultForm, setResultForm] = useState({
    studentId: '',
    subject: '',
    session: '2026/2027',
    term: '1st Term',
    ca1: '0',
    ca2: '0',
    exam: '0',
  });
  const [editingResultId, setEditingResultId] = useState<string | null>(null);
  const [inviteForm, setInviteForm] = useState({ fullName: '', email: '', role: 'teacher' });
  const [team, setTeam] = useState<
    {
      userId: string;
      name: string | null;
      email: string | null;
      role: string;
    }[]
  >([]);
  const [parentForm, setParentForm] = useState({ fullName: '', email: '', phone: '', pin: '', studentIds: [] as string[] });
  const [parentLoginMethod, setParentLoginMethod] = useState<'phone' | 'email'>('phone');
  const [parentStudentSearch, setParentStudentSearch] = useState('');
  const [parentDashboard, setParentDashboard] = useState<any[]>([]);
  const [parentChildSearch, setParentChildSearch] = useState('');
  const [parentSelectedChildId, setParentSelectedChildId] = useState<string | null>(null);
  const [parentAttendanceRanges, setParentAttendanceRanges] = useState<Record<string, { from: string; to: string }>>({});
  const [parentNotifications, setParentNotifications] = useState<any[]>([]);
  const [parentTestBusy, setParentTestBusy] = useState(false);
  const [parentReportSession, setParentReportSession] = useState('2026/2027');
  const [parentReportTerm, setParentReportTerm] = useState('1st Term');
  const [parentEmailEnabled, setParentEmailEnabled] = useState(true);
  const [parentEmailParents, setParentEmailParents] = useState<any[]>([]);
  const [parentEmailSearch, setParentEmailSearch] = useState('');
  const [emailSettingsLoading, setEmailSettingsLoading] = useState(false);
  const [emailSettingsSaving, setEmailSettingsSaving] = useState(false);
  const [emailSettingsSavingParentId, setEmailSettingsSavingParentId] = useState('');

  const [classList, setClassList] = useState<string[]>(classes);
  const [newClass, setNewClass] = useState('');
  const [assignments, setAssignments] = useState<any[]>([]);
  const [assignmentForm, setAssignmentForm] = useState({ userId: '', email: '', className: 'JS1', subject: '', kind: 'class' });
  const [messageText, setMessageText] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [portalStudent, setPortalStudent] = useState({ admissionNo: '', pin: '' });
  const [portalResults, setPortalResults] = useState<any>(null);
  const [publicPortalResult, setPublicPortalResult] = useState<any>(null);
  const [publicPortalError, setPublicPortalError] = useState('');
  const [publicPortalForm, setPublicPortalForm] = useState({ admissionNo: '', pin: '' });
  const [publicReportSession, setPublicReportSession] = useState('');
  const [publicReportTerm, setPublicReportTerm] = useState('');
  const [pinStudentId, setPinStudentId] = useState('');
  const [pinValue, setPinValue] = useState('');
  const [pinStudentDetails, setPinStudentDetails] = useState<{ fullName: string; admissionNo: string } | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinCopied, setPinCopied] = useState(false);
  const [publishSession, setPublishSession] = useState('2026/2027');
  const [publishTerm, setPublishTerm] = useState('1st Term');
  const [reportStudentId, setReportStudentId] = useState('');
  const [reportSession, setReportSession] = useState('2026/2027');
  const [reportTerm, setReportTerm] = useState('1st Term');
  const [supabaseCheck, setSupabaseCheck] = useState<any>(null);
  const [checkingSupabase, setCheckingSupabase] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupReport, setBackupReport] = useState<any>(null);
  const [restorePreview, setRestorePreview] = useState<any>(null);
  const [localBackupHistory, setLocalBackupHistory] = useState<any[]>([]);
  const [autoBackupStatus, setAutoBackupStatus] = useState('Waiting for Owner sign-in.');
  const [cloudBackupStatus, setCloudBackupStatus] = useState('Waiting for Owner sign-in.');
  const [cloudBackupHistory, setCloudBackupHistory] = useState<any[]>([]);
  const [cloudRestoreBusy, setCloudRestoreBusy] = useState(false);
  const [sessionArchiveBusy, setSessionArchiveBusy] = useState(false);
  const [archiveSession, setArchiveSession] = useState('2026/2027');
  const [archiveFromDate, setArchiveFromDate] = useState('');
  const [archiveToDate, setArchiveToDate] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');
  const [profileNewPassword, setProfileNewPassword] = useState('');
  const [profileConfirmPassword, setProfileConfirmPassword] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginMode, setLoginMode] = useState<'staff' | 'parent'>('staff');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [passwordRecovery, setPasswordRecovery] = useState(
    () => new URLSearchParams(window.location.search).get('auth') === 'recovery'
  );
  const [recoverySessionReady, setRecoverySessionReady] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [passwordResetRequested, setPasswordResetRequested] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordResetNotice, setPasswordResetNotice] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const inviteCode = new URLSearchParams(window.location.search).get('invite_code') || new URLSearchParams(window.location.hash.split('?')[1] || '').get('invite_code') || '';

  useEffect(() => {
    if (!user?.userId || role !== 'owner') {
      setLocalBackupHistory([]);
      setCloudBackupHistory([]);
      setAutoBackupStatus('Automatic backups are available to the School Owner.');
      setCloudBackupStatus('Cloud backups are available to the School Owner.');
      return;
    }
    let active = true;
    let running = false;
    const refreshHistory = async () => {
      try {
        const backups = await listLocalBackups(user.userId);
        if (active) setLocalBackupHistory(backups);
      } catch (error) {
        console.warn('Local backup history could not be loaded:', error);
      }
    };
    const refreshCloudHistory = async () => {
      try {
        const backups = await listCloudBackups(user.userId);
        if (active) {
          setCloudBackupHistory(backups);
          setCloudBackupStatus(backups.length
            ? 'Cloud backup is connected. Your latest copy is stored privately in Supabase.'
            : 'Cloud backup is ready. Waiting for the first upload.');
        }
      } catch (error) {
        console.warn('Cloud backup history could not be loaded:', error);
        if (active) setCloudBackupStatus(error instanceof Error ? error.message : 'Cloud backup is not configured yet.');
      }
    };
    const createDailyBackup = async () => {
      if (!navigator.onLine || running || !active) return;
      running = true;
      const today = new Date().toLocaleDateString();
      let localIsCurrent = false;
      let cloudIsCurrent = false;
      let localReady = true;
      let cloudReady = true;
      try {
        try {
          const latestLocal = await getLatestLocalBackup(user.userId);
          localIsCurrent = Boolean(
            latestLocal &&
            new Date(latestLocal.createdAt).toLocaleDateString() === today &&
            Number(latestLocal.payload?.version) >= 4
          );
        } catch (localError) {
          localReady = false;
          console.warn('Local backup storage is unavailable; cloud backup will still be attempted:', localError);
          if (active) setAutoBackupStatus('Device backup is unavailable. Private cloud backup will still be attempted.');
        }

        try {
          const cloudBackups = await listCloudBackups(user.userId);
          const todayCloudBackup = cloudBackups.find(item => new Date(item.createdAt).toLocaleDateString() === today);
          if (todayCloudBackup) {
            const existingCloudBackup = await downloadCloudBackup(user.userId, todayCloudBackup.path);
            cloudIsCurrent = Number(existingCloudBackup?.version) >= 4;
          }
        } catch (cloudError) {
          cloudReady = false;
          console.warn('Cloud backup is unavailable; local backup will still be attempted:', cloudError);
          if (active) setCloudBackupStatus(cloudError instanceof Error ? cloudError.message : 'Cloud backup is not configured yet.');
        }

        if (localIsCurrent && active) setAutoBackupStatus('Today’s automatic backup is saved on this device.');
        if (cloudIsCurrent && active) setCloudBackupStatus('Today’s automatic cloud backup is saved privately in Supabase.');
        if ((localIsCurrent || !localReady) && (cloudIsCurrent || !cloudReady)) {
          await refreshHistory();
          if (cloudReady) await refreshCloudHistory();
          return;
        }

        if (active && localReady && !localIsCurrent) setAutoBackupStatus('Creating today’s secure local backup…');
        if (active && cloudReady && !cloudIsCurrent) setCloudBackupStatus('Preparing today’s private cloud backup…');

        let backupData: any = null;
        try {
          const response = await api.get('/api/backup/export');
          backupData = response.data;
        } catch (exportError) {
          const message = exportError instanceof Error ? exportError.message : 'Please try again.';
          if (active && localReady && !localIsCurrent) setAutoBackupStatus('Device backup is waiting: ' + message);
          if (active && cloudReady && !cloudIsCurrent) setCloudBackupStatus('Cloud backup is waiting: ' + message);
          return;
        }

        if (localReady && !localIsCurrent) {
          try {
            await saveLocalBackup(user.userId, backupData);
            if (active) setAutoBackupStatus('Today’s automatic backup was saved on this device.');
          } catch (localError) {
            console.warn('Local backup failed; cloud backup will still be attempted:', localError);
            if (active) setAutoBackupStatus('Device backup failed. Check device storage; private cloud backup is being attempted separately.');
          }
        }

        if (cloudReady && !cloudIsCurrent) {
          try {
            await saveCloudBackup(user.userId, backupData);
            if (active) setCloudBackupStatus('Today’s automatic cloud backup is saved privately in Supabase.');
          } catch (cloudError) {
            console.warn('Cloud backup failed; the local backup remains available where saved:', cloudError);
            if (active) setCloudBackupStatus('Cloud backup is waiting: ' + (cloudError instanceof Error ? cloudError.message : 'Please try again.'));
          }
        }

        await refreshHistory();
        if (cloudReady) await refreshCloudHistory();
      } catch (error) {
        console.warn('Automatic backup check could not be completed:', error);
        if (active) setAutoBackupStatus('Automatic backup check is waiting. Open the app online again to retry.');
      } finally {
        running = false;
      }
    };
    void refreshHistory();
    void refreshCloudHistory();
    void createDailyBackup();
    window.addEventListener('online', createDailyBackup);
    return () => {
      active = false;
      window.removeEventListener('online', createDailyBackup);
    };
  }, [user?.userId, role]);
  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3200);
  };
  const downloadOfflineSafetyBackup = async () => {
    if (!user?.userId) return;
    try {
      const writes = await listOfflineWrites(user.userId);
      if (!writes.length) { flash('There is no pending offline data to back up.'); return; }
      const backup = {
        format: 'hidayatul-adfal-pending-offline-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        pendingWrites: writes,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      downloadBlobFile(blob, 'hidayatul-adfal-offline-backup-' + new Date().toISOString().slice(0, 10) + '.json');
      flash('The pending offline data backup has been downloaded. Save it in a secure location.');
    } catch (err) { fail(err); }
  };
  const restoreOfflineSafetyBackup = () => {
    if (!user?.userId) return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'application/json,.json';
    picker.onchange = async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        const backup = JSON.parse(await file.text());
        if (backup?.format !== 'hidayatul-adfal-pending-offline-backup' || backup?.version !== 1 || !Array.isArray(backup.pendingWrites)) {
          throw new Error('This is not a valid Hidayatul Adfal offline backup.');
        }
        if (!window.confirm("Restore " + backup.pendingWrites.length + " records to this account's sync queue. Continue?")) return;
        const restored = await restoreOfflineWrites(user.userId, backup.pendingWrites);
        const remaining = await countOfflineWrites(user.userId);
        setPendingOfflineWrites(remaining);
        flash('Restored ' + restored + ' records to the sync queue. Select Sync Now when you are online.');
      } catch (err) { fail(err); }
    };
    picker.click();
  };
  const syncNow = async () => {
    if (!user?.userId || !navigator.onLine || syncingOffline) return;
    setSyncingOffline(true);
    setErrorText('');
    try {
      await syncOfflineWrites();
      const remaining = await countOfflineWrites(user.userId);
      setPendingOfflineWrites(remaining);
      if (remaining === 0) flash('All offline changes have been synced to the server.');
      else flash('Some changes are still pending. Check your internet connection or review any data conflicts.');
    } catch (err) {
      fail(err);
    } finally {
      setSyncingOffline(false);
    }
  };
  const fail = (err: unknown) =>
    setErrorText(
      err instanceof Error
        ? err.message
        : 'Something went wrong. Please try again.'
    );
  const loadParentEmailSetting = async () => {
    setEmailSettingsLoading(true);
    try {
      const { data } = await api.get('/api/settings/parent-email-parents');
      setParentEmailEnabled(data.emailEnabled !== false);
      setParentEmailParents(data.parents || []);
    } catch (err) { fail(err); }
    finally { setEmailSettingsLoading(false); }
  };
  const saveParentEmailSetting = async (enabled: boolean) => {
    setEmailSettingsSaving(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/settings/parent-email', { emailEnabled: enabled });
      setParentEmailEnabled(data.emailEnabled === true);
      flash(data.emailEnabled ? 'Parent email messages are now ON.' : 'Parent email messages are now OFF.');
    } catch (err) { fail(err); }
    finally { setEmailSettingsSaving(false); }
  };
  const saveParentEmailPreference = async (parentId: string, enabled: boolean) => {
    setEmailSettingsSavingParentId(parentId);
    setErrorText('');
    try {
      const { data } = await api.post('/api/settings/parent-email-parent', { parentId, emailEnabled: enabled });
      setParentEmailParents(current => current.map(parent =>
        parent.id === parentId ? { ...parent, emailEnabled: data.emailEnabled === true } : parent
      ));
      const parent = parentEmailParents.find(item => item.id === parentId);
      flash('Email for ' + (parent?.name || 'this parent') + ' is now ' + (data.emailEnabled ? 'ON.' : 'OFF.'));
    } catch (err) { fail(err); }
    finally { setEmailSettingsSavingParentId(''); }
  };
  const downloadSchoolBackup = async () => {
    setBackupBusy(true);
    setErrorText('');
    setBackupReport(null);
    try {
      const { data } = await api.get('/api/backup/export');
      if (user?.userId) {
        await saveLocalBackup(user.userId, data);
        setLocalBackupHistory(await listLocalBackups(user.userId));
        setAutoBackupStatus('Your latest backup is saved on this device.');
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      downloadBlobFile(blob, 'hidayatul-adfal-backup-' + new Date().toISOString().slice(0, 10) + '.json');
      setBackupReport({ title: 'Backup prepared successfully', message: 'Your version ' + data.version + ' backup has been downloaded. It includes a staff directory reference (' + (data.staffDirectory?.length || 0) + ' staff record(s)); login accounts and passwords are not included. Store the file securely.', tables: Object.entries(data.tables || {}).map(([name, rows]:any) => ({ name, count: rows.length })) });
      flash('School backup downloaded successfully.');
    } catch (err) { fail(err); } finally { setBackupBusy(false); }
  };
  const prepareBackupRestore = async (backup: any, sourceLabel: string) => {
    setRestoreBusy(true);
    setErrorText('');
    setBackupReport(null);
    try {
      const { data } = await api.post('/api/backup/preview', { backup });
      setRestorePreview({ ...data, backup, sourceLabel });
    } catch (error) {
      fail(error);
    } finally {
      setRestoreBusy(false);
    }
  };

  const restoreLatestLocalBackup = async () => {
    if (!user?.userId) return;
    try {
      const backup = await getLatestLocalBackup(user.userId);
      if (!backup?.payload) {
        flash('No saved automatic backup was found on this device.');
        return;
      }
      await prepareBackupRestore(backup.payload, 'Latest device backup · ' + new Date(backup.createdAt).toLocaleString());
    } catch (error) {
      fail(error);
    }
  };

  const restoreLatestCloudBackup = async () => {
    if (!user?.userId) return;
    setCloudRestoreBusy(true);
    try {
      const latest = cloudBackupHistory[0];
      if (!latest) {
        flash('No cloud backup was found for this School Owner.');
        return;
      }
      const backup = await downloadCloudBackup(user.userId, latest.path);
      await prepareBackupRestore(backup, 'Latest private cloud backup · ' + new Date(latest.createdAt).toLocaleString());
    } catch (error) {
      fail(error);
    } finally {
      setCloudRestoreBusy(false);
    }
  };

  const confirmBackupRestore = async () => {
    if (!restorePreview?.backup) return;
    setRestoreBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/backup/restore', { backup: restorePreview.backup });
      setRestorePreview(null);
      setBackupReport({
        title: 'Restore finished',
        message: 'Added ' + data.inserted + ' record(s); skipped ' + data.skipped + ' existing record(s). Existing records were not overwritten or deleted.',
        tables: (data.tables || []).map((item: any) => ({ name: item.name, count: item.count, skipped: item.skipped })),
      });
      await loadCore(role);
      flash('Backup restore finished. ' + data.inserted + ' record(s) were added. Existing records were not overwritten or deleted.');
    } catch (error) {
      fail(error);
    } finally {
      setRestoreBusy(false);
    }
  };

  const downloadSessionArchive = async () => {
    if (!archiveSession || !archiveFromDate || !archiveToDate || archiveFromDate > archiveToDate) {
      fail(new Error('Choose the academic session and a valid attendance date range first.'));
      return;
    }
    setSessionArchiveBusy(true);
    setErrorText('');
    setBackupReport(null);
    try {
      const { data } = await api.get('/api/backup/session-export', {
        params: { session: archiveSession, fromDate: archiveFromDate, toDate: archiveToDate },
      });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      downloadBlobFile(blob, 'hidayatul-adfal-session-archive-' + archiveSession.replace('/', '-') + '.json');
      setBackupReport({
        title: 'Academic session archive prepared',
        message: 'A separate archive file for ' + archiveSession + ' has been downloaded. No school records were closed, moved, or deleted.',
        tables: Object.entries(data.tables || {}).map(([name, rows]:any) => ({ name, count: rows.length })),
      });
      flash('Academic session archive downloaded. Live records remain unchanged.');
    } catch (err) { fail(err); } finally { setSessionArchiveBusy(false); }
  };
  const restoreSchoolBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.format !== 'hidayatul-adfal-school-backup' || ![1, 2, 3, 4].includes(Number(parsed?.version)) || !parsed?.tables || typeof parsed.tables !== 'object' || Array.isArray(parsed.tables)) {
        throw new Error('This file is not a supported Hidayatul Adfal backup (version 1, 2, 3 or 4).');
      }
      await prepareBackupRestore(parsed, file.name);
    } catch (err) {
      fail(err);
    }
  };

  const checkSupabaseConnection = async () => {
    setCheckingSupabase(true);
    setErrorText('');
    try {
      const { data } = await api.get('/api/supabase/migration-check');
      setSupabaseCheck(data);
      if (data.connected && data.profiles?.activeOwners > 0) {
        flash('Supabase connection and Owner profile verified.');
      } else if (data.connected) {
        setErrorText('Supabase tables are reachable, but no active Owner profile was found. Check the Owner role in public.profiles.');
      } else {
        setErrorText('Supabase diagnostic finished. Review the detailed error messages below the button.');
      }
    } catch (err) {
      fail(err);
    } finally {
      setCheckingSupabase(false);
    }
  };
  const loadCore = async (activeRole: string | null = role) => {
    if (activeRole === 'parent') {
      const { data } = await api.get('/api/parent/dashboard');
      setParentDashboard(data.students || []);
      setParentNotifications(data.notifications || []);
      setStudents([]);
      setArchivedStudents([]);
      setResults([]);
      setClassList([]);
      setAssignments([]);
      setTab('parent-portal-home');
      return;
    }
    if (accountantRoles.includes(activeRole || '')) {
      // Accountants need only class names for the fee workspace; student and ledger data
      // are loaded by the School Fees Edge Function under its own role check.
      try {
        const { data } = await api.get('/api/classes');
        const accountantSection = accountantSectionForRole(activeRole);
        const availableClasses = data.classes || classes;
        setClassList(accountantSection ? availableClasses.filter((name: string) => admissionSectionForClassName(name) === accountantSection) : availableClasses);
      } catch {
        const accountantSection = accountantSectionForRole(activeRole);
        setClassList(accountantSection ? classes.filter(name => admissionSectionForClassName(name) === accountantSection) : classes);
      }
      setStudents([]);
      setArchivedStudents([]);
      setResults([]);
      setAssignments([]);
      setTab('school-fees');
      return;
    }
    const [s, archived, r, c, a] = await Promise.all([
      api.get('/api/students'),
      api.get('/api/students/archive'),
      activeRole?.startsWith('admission_officer_') ? Promise.resolve({ data: { items: [] } }) : api.get('/api/results'),
      api.get('/api/classes'),
      api.get('/api/assignments'),
    ]);
    setStudents(s.data.items || []);
    setArchivedStudents(archived.data.items || []);
    setResults(r.data.items || []);
    setClassList(c.data.classes || []);
    setAssignments(a.data.assignments || []);
    if (accountantRoles.includes(activeRole || '')) setTab('school-fees');
    if (activeRole === 'teacher') {
      const teacherAssignments = a.data.assignments || [];
      const classAssignments = teacherAssignments.filter((x: any) => x.className && x.kind === 'class');
      const classAssignment = classAssignments[0];
      setAttendanceClass(classAssignment?.className || '');
      if (classAssignment) {
        setStudentForm(prev => ({ ...prev, className: classAssignment.className }));
      }
    } else if (isManagementRole(activeRole)) {
      const accessibleClasses = c.data.classes || [];
      setAttendanceClass(accessibleClasses[0] || '');
      if (accessibleClasses[0]) {
        setStudentForm(prev => ({ ...prev, className: accessibleClasses[0] }));
      }
      const subjectAssignment = (a.data.assignments || []).find((x: any) => x.kind === 'subject');
      if (subjectAssignment) setResultForm(prev => ({ ...prev, subject: subjectAssignment.subject }));
    } else if (admissionOfficerRoles.includes(activeRole || '')) {
      const sectionClasses = (c.data.classes || []).filter((className: string) => admissionSectionForClassName(className) === admissionSectionForRole(activeRole));
      setStudentForm(prev => ({ ...prev, className: sectionClasses[0] || studentClassOptions[0] || 'JS1' }));
      setShowArchivedStudents(false);
      setTab('students');
    }
  };
  const refreshAttendance = async (
    date = attendanceDate,
    className = attendanceClass
  ) => {
    const { data } = await api.get('/api/attendance', {
      params: { date, className },
    });
    const saved: Entry[] = data.entries || [];
    const roster: Student[] = (data.students || []).map((student: any) => ({ id: student.studentId, fullName: student.fullName, admissionNo: student.admissionNo, className, gender: '', guardian: '', phone: '', dateOfBirth: '', homeAddress: '', archivedAt: null }));
    const savedById = new Map(saved.map(entry => [entry.studentId, entry]));
    const nextEntries = roster.map(
      student =>
        savedById.get(student.id) || {
          studentId: student.id,
          fullName: student.fullName,
          admissionNo: student.admissionNo,
          status: 'Not Marked' as const,
        }
    );
    setAttendance(nextEntries);
    const firstUnmarked = nextEntries.findIndex(entry => entry.status === 'Not Marked');
    setAttendanceStep(firstUnmarked >= 0 ? firstUnmarked : 0);
    setShowFullAttendanceList(false);
  };
  const searchStudentAttendance = async () => {
    if (!attendanceStudentId) {
      setErrorText('Search and choose a student first.');
      return;
    }
    if (attendanceStudentFrom && attendanceStudentTo && attendanceStudentFrom > attendanceStudentTo) {
      setErrorText('The start date cannot be after the end date.');
      return;
    }
    setAttendanceStudentReportLoading(true);
    setErrorText('');
    try {
      const { data } = await api.get('/api/attendance/student-history', {
        params: { studentId: attendanceStudentId, fromDate: attendanceStudentFrom, toDate: attendanceStudentTo },
      });
      setAttendanceStudentReport(data);
    } catch (err) {
      fail(err);
    } finally {
      setAttendanceStudentReportLoading(false);
    }
  };
  const loadAttendanceHistory = async () => {
    const { data } = await api.get('/api/attendance/history', {
      params: {
        className: attendanceHistoryClass,
        fromDate: attendanceHistoryFrom,
        toDate: attendanceHistoryTo,
      },
    });
    setAttendanceHistory(data.items || []);
  };
  const migrateLegacyAttendance = async () => {
    setErrorText('');
    setLegacyAttendanceResult(null);
    if (!legacyAttendanceFrom || !legacyAttendanceTo) {
      setErrorText('Choose the start date and end date for the old attendance records.');
      return;
    }
    const start = new Date(legacyAttendanceFrom + 'T00:00:00');
    const end = new Date(legacyAttendanceTo + 'T00:00:00');
    const days = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || days < 1) {
      setErrorText('Choose a valid date range.');
      return;
    }
    if (days > 31) {
      setErrorText('Choose 31 days or fewer. Import one month at a time.');
      return;
    }
    const classLabel = legacyAttendanceClass === 'all' ? 'all classes' : legacyAttendanceClass;
    if (!window.confirm('Copy old attendance for ' + classLabel + ' from ' + legacyAttendanceFrom + ' to ' + legacyAttendanceTo + '? Existing Supabase attendance sheets will not be overwritten.')) return;
    setLegacyAttendanceBusy(true);
    try {
      const { data } = await api.post('/api/supabase/migrate-legacy-attendance', {
        fromDate: legacyAttendanceFrom,
        toDate: legacyAttendanceTo,
        className: legacyAttendanceClass,
      });
      setLegacyAttendanceResult(data);
      await loadAttendanceHistory();
      flash('Legacy attendance scan completed. Imported ' + Number(data.imported || 0) + ' record(s) were deleted.');
    } catch (err) {
      fail(err);
    } finally {
      setLegacyAttendanceBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        
if (inviteCode) {
  const { data: inviteSession, error: inviteSessionError } = await supabase.auth.getSession();
  if (inviteSessionError) throw inviteSessionError;

  if (inviteSession.session?.user) {
    setInviteEmail(inviteSession.session.user.email || '');
    setInviteName(String(inviteSession.session.user.user_metadata?.full_name || ''));
  }

  return;
}

if (passwordRecovery) {
  const { data: recoveryData, error: recoveryError } = await supabase.auth.getSession();
  if (recoveryError) throw recoveryError;
  if (!recoveryData.session) {
    setErrorText('This password reset link is invalid or has expired. Return to sign in and request a new link.');
  } else {
    setRecoverySessionReady(true);
    setLoginEmail(recoveryData.session.user.email || '');
  }
  return;
}
        if (passwordRecovery) {
          const { data: recoveryData, error: recoveryError } = await supabase.auth.getSession();
          if (recoveryError) throw recoveryError;
          if (!recoveryData.session) {
            setErrorText('This password reset link is invalid or has expired. Return to sign in and request a new link.');
          } else {
            setRecoverySessionReady(true);
            setLoginEmail(recoveryData.session.user.email || '');
          }
          return;
        }
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        const current = authData.user;
        if (!active) return;
        const currentUser = current
          ? {
              userId: current.id,
              email: current.email || '',
              name: current.user_metadata?.full_name || current.user_metadata?.name || current.email || '',
            }
          : null;
        setUser(currentUser);
        if (currentUser) {
          const { data } = await api.get('/api/me');
          if (!active) return;
          setUser(data.user || currentUser);
          setProfilePhone(data.user?.phone || '');
          setProfileName(data.user?.name || currentUser.name || '');
          setProfileEmail(String(data.user?.email || currentUser.email || '').endsWith('@parents.hidayatuladfal.school') ? '' : (data.user?.email || currentUser.email || ''));
          setRole(data.role);
          if (data.role) {
            await loadCore(data.role);
            if (!active) return;
          }
        }
      } catch (err) {
        if (active) fail(err);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (user && role && attendanceClass && attendanceClasses.includes(attendanceClass)) {
      refreshAttendance().catch(err => { setAttendance([]); fail(err); });
    } else if (role && (!attendanceClass || !attendanceClasses.includes(attendanceClass))) {
      setAttendance([]);
    }
  }, [students, attendanceDate, attendanceClass, user, role, assignments]);
  const studentSummary = useMemo(() => {
    const canSeeClass = (student: Student) =>
      !admissionOfficerRoles.includes(role || '') ||
      admissionSectionForClassName(student.className) === admissionSectionForRole(role);
    const active = students.filter(canSeeClass);
    const archived = archivedStudents.filter(canSeeClass);
    const classCounts = (classList.length ? classList : classes)
      .filter(className => !admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(className) === admissionSectionForRole(role))
      .map(className => ({ className, count: active.filter(student => student.className === className).length }))
      .filter(item => item.count > 0);
    return {
      active: active.length,
      archived: archived.length,
      male: active.filter(student => String(student.gender || '').toLowerCase() === 'male').length,
      female: active.filter(student => String(student.gender || '').toLowerCase() === 'female').length,
      classCounts,
    };
  }, [students, archivedStudents, classList, role]);
  const studentRegistrationTrend = useMemo(() => {
    const allStudents = [...students, ...archivedStudents].filter(student =>
      !admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(student.className) === admissionSectionForRole(role)
    );
    const byYear = new Map<string, { total: number; active: number; archived: number }>();
    allStudents.forEach(student => {
      const date = student.createdAt ? new Date(student.createdAt) : null;
      if (!date || Number.isNaN(date.getTime())) return;
      const year = String(date.getFullYear());
      const current = byYear.get(year) || { total: 0, active: 0, archived: 0 };
      current.total += 1;
      if (student.archivedAt) current.archived += 1;
      else current.active += 1;
      byYear.set(year, current);
    });
    return [...byYear.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([year, counts]) => ({ year, ...counts }));
  }, [students, archivedStudents, role]);
  const filteredStudents = useMemo(
    () =>
      (showArchivedStudents ? archivedStudents : students).filter(s =>
        (!admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(s.className) === admissionSectionForRole(role)) &&
        (!studentRegisterClass || s.className === studentRegisterClass) &&
        (s.fullName + ' ' + s.admissionNo + ' ' + s.className)
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [students, archivedStudents, showArchivedStudents, query, role, studentRegisterClass]
  );
  const attendanceClasses = role === 'teacher'
    ? [...new Set(assignments.filter(a => a.className && a.kind === 'class').map(a => String(a.className).trim()).filter(Boolean))]
    : classList;
  const studentClassOptions = (classList.length ? classList : classes).filter(className =>
    !admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(className) === admissionSectionForRole(role)
  );
  const promotionClassOptions = (classList.length ? classList : classes).filter(className => {
    const section = managementSectionForRole(role);
    return !section || admissionSectionForClassName(className) === section;
  });
  const promotionStudents = students.filter(student => student.className === promotionSourceClass);
  const promotionMoves = promotionStudents
    .filter(student => promotionSelectedIds.includes(student.id))
    .map(student => ({ studentId: student.id, targetClass: promotionSourceClass === 'JS1' ? (promotionDestinations[student.id] || 'JS2A') : promotionTargetClass }));
  const promotionReady = Boolean(promotionSourceClass && promotionMoves.length && promotionMoves.every(move => move.targetClass && move.targetClass !== promotionSourceClass));
  const defaultStudentClass = role === 'teacher'
    ? (assignments.find(a => a.kind === 'class')?.className || studentForm.className)
    : admissionOfficerRoles.includes(role || '') ? (studentClassOptions[0] || 'JS1') : 'JS1';
  useEffect(() => {
    if (tab !== 'attendance' || !user || !role) return;
    setAttendanceHistoryLoading(true);
    setSelectedAttendanceHistory(null);
    loadAttendanceHistory()
      .catch(fail)
      .finally(() => setAttendanceHistoryLoading(false));
  }, [tab, user, role, attendanceHistoryClass, attendanceHistoryFrom, attendanceHistoryTo]);
  const presentCount = attendance.filter(a => a.status === 'Present').length;
  const absentCount = attendance.filter(a => a.status === 'Absent').length;
  const unmarkedCount = attendance.filter(a => a.status === 'Not Marked').length;
  const totalScore =
    Number(resultForm.ca1 || 0) +
    Number(resultForm.ca2 || 0) +
    Number(resultForm.exam || 0);
  const selectedStudent = students.find(s => s.id === resultForm.studentId);
  const reportStudent = students.find(s => s.id === reportStudentId);
  const filteredResultRows = results.filter(r =>
    (!resultExportSession || r.session === resultExportSession) &&
    (!resultExportTerm || (r.term || '1st Term') === resultExportTerm) &&
    (!resultExportClass || r.className === resultExportClass)
  );
  const reportRows = results.filter(r =>
    r.studentId === reportStudentId &&
    r.session === reportSession &&
    (r.term || '1st Term') === reportTerm
  );
  const reportTotal = reportRows.reduce((sum, r) => sum + r.total, 0);
  const reportAverage = reportRows.length ? reportTotal / reportRows.length : 0;
  const classTotals = new Map<string, number>();
  results.filter(r =>
    r.session === reportSession &&
    (r.term || '1st Term') === reportTerm &&
    r.className === reportStudent?.className
  ).forEach(r => classTotals.set(r.studentId, (classTotals.get(r.studentId) || 0) + r.total));
  const classSubjectCounts = new Map<string, number>();
  results.filter(r =>
    r.session === reportSession &&
    (r.term || '1st Term') === reportTerm &&
    r.className === reportStudent?.className
  ).forEach(r => classSubjectCounts.set(r.studentId, (classSubjectCounts.get(r.studentId) || 0) + 1));
  const rankedStudents = [...classTotals.entries()]
    .map(([studentId, total]) => ({ studentId, average: total / (classSubjectCounts.get(studentId) || 1) }))
    .sort((a, b) => b.average - a.average);
  const reportStudentRanking = rankedStudents.find(x => x.studentId === reportStudentId);
  // Dense ranking: students with equal averages share a position, and the next
  // distinct average receives the next consecutive position (1st, 1st, 2nd).
  const reportPosition = reportStudentRanking
    ? new Set(rankedStudents.filter(x => x.average > reportStudentRanking.average).map(x => x.average)).size + 1
    : 0;
  const printReport = () => printReportElement('print-report', 'Student Academic Report');

  const requestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = loginEmail.trim().toLowerCase();
    if (!email) {
      setErrorText('Enter your account email address first.');
      return;
    }
    setBusy(true);
    setErrorText('');
    setPasswordResetRequested(false);
    try {
      const redirectUrl = new URL(window.location.href);
      redirectUrl.search = '?auth=recovery';
      redirectUrl.hash = '';
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: redirectUrl.toString(),
      });
      if (error) throw error;
      setPasswordResetRequested(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const completePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    if (newPassword.length < 8) {
      setErrorText('Use a new password with at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorText('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session || !recoverySessionReady) {
        throw new Error('Your reset session is no longer valid. Request a new password reset link.');
      }
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) throw updateError;
      const email = sessionData.session.user.email || loginEmail;
      try {
        await clearUserOfflineCache(sessionData.session.user.id);
      } catch (cacheError) {
        console.warn('Could not clear this account offline cache during password reset:', cacheError);
      }
      await supabase.auth.signOut();
      setUser(null);
      setRole(null);
      setLoginEmail(email);
      setLoginPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setRecoverySessionReady(false);
      setPasswordRecovery(false);
      setShowForgotPassword(false);
      setPasswordResetRequested(false);
      setPasswordResetNotice('Your password has been changed. Sign in with your new password.');
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const returnToSignIn = () => {
    window.history.replaceState({}, document.title, window.location.pathname);
    setPasswordRecovery(false);
    setRecoverySessionReady(false);
    setErrorText('');
    setShowForgotPassword(true);
    setPasswordResetRequested(false);
  };
  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorText('');
    try {
      let email = loginEmail.trim().toLowerCase();
      if (loginMode === 'parent') {
        let digits = loginPhone.replace(/\D/g, '');
        if (digits.startsWith('0') && digits.length === 11) digits = '234' + digits.slice(1);
        else if (digits.length === 10) digits = '234' + digits;
        if (!/^234[789]\d{9}$/.test(digits)) throw new Error('Enter a valid Nigerian phone number.');
        if (!/^\d{8}$/.test(loginPassword)) throw new Error('Enter your 8-digit Parent PIN.');
        email = 'parent-' + digits + '@parents.hidayatuladfal.school';
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password: loginPassword });
      if (error) throw error;
      window.location.reload();
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };
  const signOut = async () => {
    if (user?.userId) {
      try {
        await clearUserOfflineCache(user.userId);
      } catch (cacheError) {
        console.warn('Could not clear this account offline cache during sign out:', cacheError);
      }
    }
    await supabase.auth.signOut();
    setUser(null);
    setRole(null);
    setStudents([]);
    setResults([]);
  };
  const completeStaffSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setInviteMessage('');
    setErrorText('');
    try {
      if (!inviteCode) throw new Error('This invitation link is missing its secure invitation code.');
      if (!inviteName.trim() || !inviteEmail.trim() || invitePassword.length < 8) {
        throw new Error('Enter your full name, invited email and a password of at least 8 characters.');
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      if (sessionData.session) {
        const currentEmail = sessionData.session.user.email?.trim().toLowerCase();
        if (currentEmail !== inviteEmail.trim().toLowerCase()) {
          throw new Error('Use the same email address that received this invitation.');
        }
        const { error: updateError } = await supabase.auth.updateUser({
          password: invitePassword,
          data: { full_name: inviteName.trim() },
        });
        if (updateError) throw updateError;
        try {
          await clearUserOfflineCache(sessionData.session.user.id);
        } catch (cacheError) {
          console.warn('Could not clear this account offline cache after invitation acceptance:', cacheError);
        }
        await supabase.auth.signOut();
        setInviteMessage('Invitation accepted. Your password has been saved. Select “Back to staff login” and sign in with your invited email and new password.');
      } else {
        const { error: signupError } = await supabase.auth.signUp({
          email: inviteEmail.trim().toLowerCase(),
          password: invitePassword,
          options: {
            data: {
              full_name: inviteName.trim(),
              invite_code: inviteCode,
            },
          },
        });
        if (signupError) throw signupError;
        setInviteMessage('Your staff account has been created. Check your email to confirm the account, then sign in here.');
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const getStudentPayload = () => ({
    ...studentForm,
    fullName: studentForm.fullName.trim().replace(/\\s+/g, ' '),
    guardian: studentForm.guardian.trim().replace(/\\s+/g, ' '),
    phone: studentForm.phone.trim(),
    homeAddress: studentForm.homeAddress.trim(),
  });
  const saveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const studentPayload = getStudentPayload();
    if (!studentPayload.fullName) {
      setErrorText('Enter the student’s full name before saving.');
      return;
    }
    setBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/students', studentPayload);
      setStudents(prev => [data.student, ...prev]);
      setStudentForm({
        fullName: '',
        className: defaultStudentClass,
        gender: 'Male',
        guardian: '',
        phone: '',
        dateOfBirth: '',
        homeAddress: '',
      });
      flash(data.queued ? 'The new student has been saved on this device. It will sync when your internet connection is restored.' : 'Student registered successfully.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const startStudentEdit = (student: Student) => {
    setEditingStudentId(student.id);
    setStudentForm({
      fullName: student.fullName,
      className: student.className,
      gender: student.gender,
      guardian: student.guardian || '',
      phone: student.phone || '',
      dateOfBirth: student.dateOfBirth || '',
      homeAddress: student.homeAddress || '',
    });
    setErrorText('');
  };
  const openStudentProfile = async (student: Student) => {
    const rawId: any = (student as any).id;
    let studentId = typeof rawId === 'string' ? rawId.trim() : String(rawId?.id || '');
    if (studentId.startsWith('{')) {
      try { studentId = String(JSON.parse(studentId)?.id || ''); } catch { /* handled by the API validation */ }
    }
    const safeStudent = { ...student, id: studentId };
    setProfileStudent(safeStudent);
    setProfileAttendance(null);
    setProfileClassHistory([]);
    setProfileLoading(true);
    try {
      const attendanceResponse = await api.get('/api/attendance/student-history', { params: { studentId } });
      setProfileAttendance(attendanceResponse.data);
      if (isManagementRole(role)) {
        try {
          const historyResponse = await api.get('/api/students/class-history', { params: { studentId } });
          setProfileClassHistory(historyResponse.data.records || []);
        } catch (historyError) {
          fail(historyError);
        }
      }
    } catch (err) {
      fail(err);
    } finally {
      setProfileLoading(false);
    }
  };
  const cancelStudentEdit = () => {
    setEditingStudentId(null);
    setStudentForm({ fullName: '', className: defaultStudentClass, gender: 'Male', guardian: '', phone: '', dateOfBirth: '', homeAddress: '' });
    setErrorText('');
  };
  const saveStudentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudentId) return;
    const studentPayload = getStudentPayload();
    if (!studentPayload.fullName) {
      setErrorText('Enter the student’s full name before saving.');
      return;
    }
    setBusy(true);
    setErrorText('');
    try {
      const { data } = await api.put('/api/students/' + encodeURIComponent(editingStudentId), studentPayload);
      setStudents(prev => prev.map(s => s.id === editingStudentId ? data.student : s));
      setEditingStudentId(null);
      setStudentForm({ fullName: '', className: defaultStudentClass, gender: 'Male', guardian: '', phone: '', dateOfBirth: '', homeAddress: '' });
      flash(data.queued ? 'Student changes have been saved on this device. They will sync when your internet connection is restored.' : 'Student information updated successfully.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const reviewStudentPromotion = () => {
    setErrorText('');
    if (!promotionSourceClass || !promotionStudents.length) {
      setErrorText('Choose a source class that has active students.');
      return;
    }
    if (!promotionReady) {
      setErrorText('Choose a valid destination class for every selected student.');
      return;
    }
    setPromotionReview(true);
  };
  const confirmStudentPromotion = async () => {
    if (!promotionReady) return;
    setPromotionBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/students/promote', {
        sourceClass: promotionSourceClass,
        moves: promotionMoves,
      });
      const destinationById = new Map(promotionMoves.map(move => [move.studentId, move.targetClass]));
      setStudents(previous => previous.map(student => destinationById.has(student.id)
        ? { ...student, className: destinationById.get(student.id) || student.className }
        : student));
      flash(data.message || ('Successfully promoted ' + promotionMoves.length + ' student(s).'));
      setPromotionSourceClass('');
      setPromotionTargetClass('');
      setPromotionSelectedIds([]);
      setPromotionDestinations({});
      setPromotionReview(false);
    } catch (err) {
      fail(err);
    } finally {
      setPromotionBusy(false);
    }
  };
  const removeStudent = async (student: Student) => {
    if (!window.confirm('Move ' + student.fullName + ' to the student archive? Their attendance and results will be kept.')) return;
    try {
      await api.delete('/api/students/' + encodeURIComponent(student.id));
      setStudents(prev => prev.filter(s => s.id !== student.id));
      setArchivedStudents(prev => [{ ...student, archivedAt: new Date().toISOString() }, ...prev]);
      flash('Student moved to archive. Existing records were kept.');
    } catch (err) {
      fail(err);
    }
  };
  const restoreStudent = async (student: Student) => {
    if (!window.confirm('Restore ' + student.fullName + ' to the active student register?')) return;
    try {
      await api.put('/api/students/' + encodeURIComponent(student.id) + '/restore', {});
      setArchivedStudents(prev => prev.filter(s => s.id !== student.id));
      setStudents(prev => [{ ...student, archivedAt: null }, ...prev]);
      flash('Student restored to the active register.');
    } catch (err) {
      fail(err);
    }
  };
  const saveAttendance = async () => {
    if (unmarkedCount > 0) {
      setErrorText('Please mark every learner as Present, Absent or Late before saving. ' + unmarkedCount + ' learner(s) are still Not Marked.');
      return;
    }
    setBusy(true);
    setErrorText('');
    try {
      const saved = await api.put('/api/attendance', {
        date: attendanceDate,
        className: attendanceClass,
        entries: attendance,
      });
      if (saved.data?.queued) {
        flash('Attendance saved on this device. It will upload automatically when internet returns.');
      } else {
        await refreshAttendance(attendanceDate, attendanceClass);
        await loadAttendanceHistory();
        flash('Attendance saved for ' + attendanceClass + '.');
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const saveResult = async (e: React.FormEvent) => {
    e.preventDefault();
    const currentStudentIndex = students.findIndex(student => student.id === resultForm.studentId);
    const nextStudent = currentStudentIndex >= 0 ? students[currentStudentIndex + 1] : undefined;
    const advanceAfterSave = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('data-advance') === 'true';
    setBusy(true);
    setErrorText('');
    try {
      const payload = {
        ...resultForm,
        ca1: Number(resultForm.ca1),
        ca2: Number(resultForm.ca2),
        exam: Number(resultForm.exam),
        total: totalScore,
        studentName: selectedStudent?.fullName,
        className: selectedStudent?.className,
      };
      if (editingResultId) {
        const { data } = await api.put('/api/results/' + encodeURIComponent(editingResultId), payload);
        setResults(prev => prev.map(item => item.id === editingResultId ? data.result : item));
        setEditingResultId(null);
        flash('Assessment marks updated successfully.');
        setResultForm({ studentId: '', subject: '', session: '2026/2027', term: '1st Term', ca1: '0', ca2: '0', exam: '0' });
      } else {
        const { data } = await api.post('/api/results', payload);
        if (data?.queued) {
          flash('These marks have been saved on this device. They will sync when your internet connection is restored.');
        } else if (data.updated) {
          setResults(prev => [data.result, ...prev.filter(item => item.id !== data.result.id)]);
          flash('This subject already existed. Its marks have been updated; no duplicate was created.');
        } else {
          setResults(prev => [data.result, ...prev]);
          flash('Score saved successfully.');
        }
        if (advanceAfterSave && nextStudent) {
          setResultForm(prev => ({ ...prev, studentId: nextStudent.id, ca1: '0', ca2: '0', exam: '0' }));
        } else if (advanceAfterSave) {
          setResultForm(prev => ({ ...prev, studentId: '', ca1: '0', ca2: '0', exam: '0' }));
          flash('All students have been completed for this subject.');
        } else {
          setResultForm(prev => ({ ...prev, ca1: '0', ca2: '0', exam: '0' }));
        }
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const inviteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorText('');
    setInviteLink('');
    try {
      const { data } = await api.post('/api/team/invite', inviteForm);
      setInviteForm({ fullName: '', email: '', role: 'teacher' });
      if (data.emailed) {
        if (data.auditWarning) setErrorText('Invitation email was sent, but its audit entry could not be saved. Please ask the School Owner to apply the audit append-permission migration before inviting another Owner.');
        flash('Invitation email sent to ' + data.email + '.');
      } else {
        setErrorText(data.deliveryError || 'Email could not be sent. Share the secure link manually.');
        setInviteLink(data.joinUrl || '');
        flash('Invitation code created. Use the link shown below.');
      }
      const { data: teamData } = await api.get('/api/team');
      setTeam(teamData.members || []);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const inviteParent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parentLoginMethod === 'phone' && !isStrongParentPin(parentForm.pin)) {
      setErrorText('Choose an 8-digit PIN with at least 4 different digits. Avoid simple sequences such as 12345678.');
      return;
    }
    if (parentLoginMethod === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentForm.email.trim())) {
      setErrorText('Enter a valid parent email address.');
      return;
    }
    setBusy(true);
    setErrorText('');
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Your session has expired. Sign in again.');
      const functionName = parentLoginMethod === 'phone' ? 'account-requests' : 'parent-portal';
      const body = parentLoginMethod === 'phone'
        ? { action: 'create-parent-phone', fullName: parentForm.fullName, phone: parentForm.phone, pin: parentForm.pin, studentIds: parentForm.studentIds }
        : { action: 'invite', fullName: parentForm.fullName, email: parentForm.email.trim(), studentIds: parentForm.studentIds };
      const { data, error } = await supabase.functions.invoke(functionName, {
        body,
        headers: { Authorization: 'Bearer ' + token },
      });
      if (error) throw new Error(error.message || 'The Parent Portal account could not be created.');
      if (data?.error) throw new Error(data.error);
      setParentForm({ fullName: '', email: '', phone: '', pin: '', studentIds: [] });
      setParentStudentSearch('');
      flash(data.message || 'Parent Portal account created.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const sendParentNotificationTest = async () => {
    setParentTestBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/parent/notification/test');
      const { data: dashboard } = await api.get('/api/parent/dashboard');
      setParentDashboard(dashboard.students || []);
      setParentNotifications(dashboard.notifications || []);
      if (data.emailSent) flash('Test notification appeared in the Parent Portal and the test email was sent.');
      else {
        flash('Test notification appeared in the Parent Portal.');
        if (data.emailError) setErrorText('Email delivery failed: ' + data.emailError);
        else setErrorText('Email was not sent. The in-app Parent Portal notification is still available.');
      }
    } catch (err) { fail(err); }
    finally { setParentTestBusy(false); }
  };
  const goToParentSection = (section: 'results' | 'attendance' | 'fees') => {
    if (!parentSelectedChildId && parentDashboard.length) {
      setParentSelectedChildId(parentDashboard[0].id);
      setParentChildSearch('');
      window.setTimeout(() => document.getElementById('parent-' + section + '-' + parentDashboard[0].id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 180);
      return;
    }
    if (parentSelectedChildId) window.setTimeout(() => document.getElementById('parent-' + section + '-' + parentSelectedChildId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 180);
  };
  const markParentNotificationRead = async (notificationId: string) => {
    try {
      await api.post('/api/parent/notification/read', { notificationId });
      setParentNotifications(previous => previous.map(item => item.id === notificationId ? { ...item, read_at: new Date().toISOString() } : item));
    } catch (err) { fail(err); }
  };
  const loadClasses = async () => { const { data } = await api.get('/api/classes'); setClassList(data.classes || classes); };
  const loadAssignments = async () => { const { data } = await api.get('/api/assignments'); setAssignments(data.assignments || []); };
  const loadMessages = async () => { const { data } = await api.get('/api/messages'); setMessages(data.messages || []); };
  const addClass = async (e: React.FormEvent) => { e.preventDefault(); const { data } = await api.post('/api/classes', { className: newClass }); setClassList(prev => [...prev, data.className]); setNewClass(''); flash('Class added successfully.'); };
  const renameClass = async (className: string) => {
    if (role !== 'owner') return;
    const nextName = window.prompt('Enter the new name for ' + className + ':', className)?.trim();
    if (!nextName || nextName === className) return;
    if (!window.confirm('Rename ' + className + ' to ' + nextName + '? Current student, result, attendance, assignment and fee records will keep their data under the new class name.')) return;
    setBusy(true);
    try {
      await api.put('/api/classes/' + encodeURIComponent(className), { newClassName: nextName });
      setClassList(previous => previous.map(item => item === className ? nextName : item).sort((x, y) => x.localeCompare(y)));
      setAssignments(previous => previous.map(item => item.className === className ? { ...item, className: nextName } : item));
      setAssignmentForm(previous => ({ ...previous, className: previous.className === className ? nextName : previous.className }));
      flash('Class renamed successfully. Existing records were preserved.');
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  };
  const deleteClass = async (className: string) => {
    if (role !== 'owner') return;
    if (!window.confirm('Delete class ' + className + '? This is allowed only when no students, results, attendance, assignments or fee records use it.')) return;
    const confirmation = window.prompt('Type DELETE to confirm removal of ' + className + ':');
    if (confirmation !== 'DELETE') return;
    setBusy(true);
    try {
      await api.delete('/api/classes/' + encodeURIComponent(className));
      setClassList(previous => previous.filter(item => item !== className));
      await loadAssignments();
      setAssignmentForm(previous => ({ ...previous, className: previous.className === className ? '' : previous.className }));
      flash('Class deleted successfully.');
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  };
  const saveAssignment = async (e: React.FormEvent) => { e.preventDefault(); const { data } = await api.post('/api/assignments', assignmentForm);
      await loadAssignments();
      flash(data.replaced ? 'Teacher changed for this class/subject.' : 'Teacher assignment saved.'); };
  const sendMessage = async (e: React.FormEvent) => { e.preventDefault(); await api.post('/api/messages', { message: messageText }); setMessageText(''); await loadMessages(); flash('Message sent to school management.'); };
  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileCurrentPassword) { setErrorText('Enter your current password to confirm account changes.'); return; }
    if (profileNewPassword && profileNewPassword.length < 8) { setErrorText('A new password must contain at least 8 characters.'); return; }
    if (profileNewPassword !== profileConfirmPassword) { setErrorText('The new passwords do not match.'); return; }
    setBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/account/update', {
        currentPassword: profileCurrentPassword,
        fullName: profileName.trim(),
        email: profileEmail.trim(),
        phone: profilePhone.trim(),
        newPassword: profileNewPassword,
      });
      setProfilePhone(data.phone || '');
      setProfileName(data.fullName || profileName.trim());
      setProfileEmail(data.email || profileEmail.trim());
      setUser(prev => prev ? { ...prev, name: data.fullName || profileName.trim(), email: data.loginEmail || prev.email, phone: data.phone || '' } : prev);
      setProfileCurrentPassword('');
      setProfileNewPassword('');
      setProfileConfirmPassword('');
      flash('Your account details have been updated successfully.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const generateStudentPin = async () => {
    if (!pinStudentId) return;
    setBusy(true);
    setErrorText('');
    try {
      const selected = students.find(student => student.id === pinStudentId);
      const { data } = await api.post('/api/students/' + encodeURIComponent(pinStudentId) + '/pin/generate', {});
      setPinValue(String(data.token || ''));
      setPinStudentDetails({
        fullName: data.student?.fullName || selected?.fullName || 'Student',
        admissionNo: data.student?.admissionNo || selected?.admissionNo || '',
      });
      setPinCopied(false);
      setShowPinModal(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const copyGeneratedPin = async () => {
    if (!pinValue) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pinValue);
      } else {
        const temporaryInput = document.createElement('textarea');
        temporaryInput.value = pinValue;
        temporaryInput.setAttribute('readonly', '');
        temporaryInput.style.position = 'fixed';
        temporaryInput.style.opacity = '0';
        document.body.appendChild(temporaryInput);
        temporaryInput.select();
        const copied = document.execCommand('copy');
        temporaryInput.remove();
        if (!copied) throw new Error('Copy was blocked. Select the PIN and copy it manually.');
      }
      setPinCopied(true);
      flash('Exam PIN copied successfully.');
    } catch (err) {
      fail(err);
    }
  };
  const closePinModal = () => {
    setShowPinModal(false);
    setPinValue('');
    setPinStudentDetails(null);
    setPinCopied(false);
  };
  const changeStaffRole = async (member: any, nextRole: string) => { if (!nextRole || nextRole === member.role) return; if (!window.confirm('Change ' + (member.name || member.email) + ' from ' + member.role + ' to ' + nextRole + '?')) return; setBusy(true); setErrorText(''); try { await api.post('/api/team/' + encodeURIComponent(member.userId) + '/role', { role: nextRole }); await loadTeam(); flash('Staff role updated successfully.'); } catch (err) { fail(err); await loadTeam(); } finally { setBusy(false); } };
  const lookupPortal = async (e: React.FormEvent) => { e.preventDefault(); const { data } = await api.post('/api/public/results', portalStudent); setPortalResults(data); };
  const lookupPublicPortal = async (e: React.FormEvent) => { e.preventDefault(); setPublicPortalError(''); setPublicPortalResult(null); try { const { data } = await api.post('/api/public/results', publicPortalForm); setPublicPortalResult(data); setPublicReportSession(data.results?.[0]?.session || ''); setPublicReportTerm(data.results?.[0]?.term || '1st Term'); } catch (err) { setPublicPortalError(err instanceof Error ? err.message : 'Unable to find results. Check your details.'); } };
  const publishResults = async () => {
    setBusy(true);
    setErrorText('');
    try {
      const { data } = await api.post('/api/exams/publish', {
        session: publishSession,
        term: publishTerm,
      });
      const publishedCount = Number(data?.published || 0);
      const notificationInfo = data?.notificationSummary;
      const notificationMessage = data?.notificationError
        ? ' Parent email notifications need attention.'
        : notificationInfo
          ? ' Parent notifications: ' + Number(notificationInfo.notifications || 0) + ' created, ' + Number(notificationInfo.emailsSent || 0) + ' emails sent.'
          : '';
      flash((publishedCount > 0
        ? publishedCount + ' ' + publishTerm + ' results published successfully.'
        : 'No unpublished results were found for this session and term.') + notificationMessage);
      if (data?.notificationError) setErrorText('Results were published, but parent notifications could not be completed: ' + data.notificationError);
      await loadCore();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const previewScoreDeletion = async () => {
    const { session, term, className, studentId, subject } = deleteSelection;
    if (!session || !term || !className || !studentId || !subject) {
      fail(new Error('Select a session, term, class, student, and subject before previewing.'));
      return;
    }
    setDeleteBusy(true);
    setErrorText('');
    setDeletePreviewReady(false);
    setDeleteConfirmWord('');
    try {
      const { data, error } = await supabase.from('school_results')
        .select('id,student_id,student_name,class_name,subject,session,term,ca1,ca2,exam,total,published')
        .eq('student_id', studentId).eq('class_name', className)
        .eq('session', session).eq('term', term).eq('subject', subject);
      if (error) throw error;
      setDeletePreviewRows(data || []);
      setDeletePreviewReady(true);
      if (!data?.length) flash('No score records match the selected criteria.');
    } catch (err) { fail(err); } finally { setDeleteBusy(false); }
  };

  const deleteSelectedScores = async () => {
    if (deleteConfirmWord.trim() !== 'DELETE' || !deletePreviewRows.length) return;
    if (!window.confirm('Are you sure you want to permanently delete ' + deletePreviewRows.length + ' matching score record(s)?')) return;
    setDeleteBusy(true);
    setErrorText('');
    try {
      const { data, error } = await supabase.rpc('school_delete_student_subject_scores', {
        p_student_id: deleteSelection.studentId,
        p_class_name: deleteSelection.className,
        p_session: deleteSelection.session,
        p_term: deleteSelection.term,
        p_subject: deleteSelection.subject,
      });
      if (error) throw error;
      const deleted = Number(data || 0);
      setDeletePreviewRows([]);
      setDeletePreviewReady(false);
      setDeleteConfirmWord('');
      await loadCore();
      flash('Deletion completed. The database confirmed that ' + deleted + ' record(s) were deleted.');
    } catch (err) { fail(err); } finally { setDeleteBusy(false); }
  };

  const loadScoreDeletionHistory = async (requestedPage = deleteHistoryPage) => {
    setDeleteHistoryLoading(true);
    setErrorText('');
    try {
      const { data, error } = await supabase.rpc('school_get_score_deletion_history_page', {
        p_search: deleteHistorySearch.trim() || null,
        p_class_name: null,
        p_subject: null,
        p_session: null,
        p_term: null,
        p_limit: 50,
        p_offset: requestedPage * 50,
      });
      if (error) throw error;
      const rows = data || [];
      setDeleteHistory(rows);
      setDeleteHistoryTotal(Number(rows[0]?.total_count || 0));
      setDeleteHistoryPage(requestedPage);
    } catch (err) { fail(err); } finally { setDeleteHistoryLoading(false); }
  };

  const exportScoreDeletionHistory = async (format: 'csv' | 'pdf') => {
    const popup = format === 'pdf' ? window.open('', '_blank') : null;
    if (format === 'pdf' && !popup) {
      fail(new Error('Please allow pop-ups to print or save the PDF.'));
      return;
    }
    setDeleteHistoryExporting(true);
    setErrorText('');
    try {
      const search = deleteHistorySearch.trim() || null;
      const allRows: any[] = [];
      let total = 0;
      let offset = 0;
      do {
        const { data, error } = await supabase.rpc('school_get_score_deletion_history_page', {
          p_search: search,
          p_class_name: null,
          p_subject: null,
          p_session: null,
          p_term: null,
          p_limit: 100,
          p_offset: offset,
        });
        if (error) throw error;
        const rows = data || [];
        if (offset === 0) total = Number(rows[0]?.total_count || 0);
        allRows.push(...rows);
        offset += rows.length;
        if (!rows.length) break;
      } while (offset < total);

      const dateFilteredRows = allRows.filter(row => {
        if (!row.deleted_at) return !deleteHistoryExportFrom && !deleteHistoryExportTo;
        const date = new Date(row.deleted_at).toISOString().slice(0, 10);
        return (!deleteHistoryExportFrom || date >= deleteHistoryExportFrom) && (!deleteHistoryExportTo || date <= deleteHistoryExportTo);
      });
      if (!dateFilteredRows.length) throw new Error('There are no deletion records in the selected date range.');
      const columns = [
        ['Date', 'deleted_at'], ['Student', 'student_name'], ['Admission No.', 'admission_no'],
        ['Class', 'class_name'], ['Subject', 'subject'], ['Session', 'session'], ['Term', 'term'],
        ['CA1', 'ca1'], ['CA2', 'ca2'], ['Exam', 'exam'], ['Total', 'total'],
        ['Deleted By', 'deleted_by_name'], ['Role', 'deleted_role'], ['Published', 'published'],
        ['Batch ID', 'batch_id'], ['Record ID', 'id'],
      ];
      const cell = (value: unknown) => {
        const raw = value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
        return '"' + raw.replace(/"/g, '""') + '"';
      };
      if (format === 'csv') {
        const csv = '\uFEFF' + [columns.map(([label]) => cell(label)).join(','), ...dateFilteredRows.map(row =>
          columns.map(([, key]) => cell(key === 'deleted_at' && row[key] ? new Date(row[key]).toLocaleString() : row[key])).join(',')
        )].join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'score-deletion-history-' + (deleteHistoryExportFrom || 'all') + '-to-' + (deleteHistoryExportTo || 'all') + '.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        flash('Exported ' + dateFilteredRows.length + ' deletion record(s). Open the CSV file in Excel.');
      } else if (popup) {
        const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[char] || char));
        const heading = columns.map(([label]) => '<th>' + escapeHtml(label) + '</th>').join('');
        const body = dateFilteredRows.map(row => '<tr>' + columns.map(([, key]) => {
          const value = key === 'deleted_at' && row[key] ? new Date(row[key]).toLocaleString() : row[key];
          return '<td>' + escapeHtml(value == null ? '' : value) + '</td>';
        }).join('') + '</tr>').join('');
        popup.document.open();
        popup.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Score Deletion History</title><style>body{font:11px Arial,sans-serif;color:#111;padding:18px}h1{font-size:18px}p{font-size:11px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:5px;text-align:left;overflow-wrap:anywhere}th{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{size:landscape;margin:10mm}@media print{body{padding:0}}</style></head><body><h1>HIDAYATUL ADFAL GROUP OF SCHOOL</h1><h2>Score Deletion History</h2><p>Search: ' + escapeHtml(search || 'All records') + ' · Date range: ' + escapeHtml(deleteHistoryExportFrom || 'Start') + ' to ' + escapeHtml(deleteHistoryExportTo || 'Present') + ' · Records: ' + dateFilteredRows.length + ' · Generated: ' + escapeHtml(new Date().toLocaleString()) + '</p><table><thead><tr>' + heading + '</tr></thead><tbody>' + body + '</tbody></table></body></html>');
        popup.document.close();
        popup.focus();
        popup.onload = () => popup.print();
        flash('PDF print view is ready. Choose Save as PDF in the print options.');
      }
    } catch (err) {
      if (popup && !popup.closed) popup.close();
      fail(err);
    } finally {
      setDeleteHistoryExporting(false);
    }
  };

  const loadTeam = async () => {
    try {
      const { data } = await api.get('/api/team');
      setTeam(data.members || []);
    } catch (err) {
      fail(err);
    }
  };
  const removeAssignment = async (assignment: any) => {
    if (!window.confirm('Remove this teacher assignment from ' + assignment.className + '?')) return;
    try {
      await api.delete('/api/assignments/' + encodeURIComponent(assignment.id));
      await loadAssignments();
      flash('Teacher assignment removed.');
    } catch (err) { fail(err); }
  };
  const removeStaff = async (member: any) => {
    if (!['owner', 'principal', 'headmaster'].includes(role || '') || !member?.userId || member.userId === user?.userId || member.role === 'owner' || member.role === 'parent') {
      fail(new Error('Only the Owner, Principal or Headmaster can permanently delete eligible staff accounts.'));
      return;
    }
    const confirmation = window.prompt('Permanently delete the staff sign-in for ' + (member.name || member.email) + '? Type DELETE to continue. Historical records will be retained where linked records permit.');
    if (confirmation !== 'DELETE') return;
    try {
      await api.delete('/api/accounts/' + encodeURIComponent(member.userId));
      await loadTeam();
      flash('Staff account permanently deleted from school sign-in.');
    } catch (err) { fail(err); await loadTeam(); }
  };
  useEffect(() => {
    if (tab === 'email-settings' && ['owner', 'principal', 'headmaster'].includes(role || '')) loadParentEmailSetting();
    if (tab === 'team' && role && role !== 'teacher') loadTeam();
    if (tab === 'classes' && role) { loadClasses().catch(fail); loadAssignments().catch(fail); loadTeam().catch(fail); }
    if (tab === 'messages' && role) loadMessages().catch(fail);
  }, [tab, role]);

  useEffect(() => {
    if (!inviteCode) return;
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setInviteEmail(data.user.email || '');
        setInviteName(String(data.user.user_metadata?.full_name || ''));
      }
    }).catch(() => undefined);
  }, [inviteCode]);

  if (new URLSearchParams(window.location.search).get('signup') === '1') return <PublicAccountSignup />;
  if (window.location.hash.startsWith('#/join') || Boolean(new URLSearchParams(window.location.search).get('invite_code'))) {
    return (
      <main className="access-page">
        <div className="access-card">
          <div className="brand-mark"><ShieldCheck /></div>
          <h2>Join Hidayatul Adfal staff</h2>
          <p>Complete your staff account using the invitation email or secure invitation link from school management.</p>
          {!inviteCode && <div className="error-box">This invitation link is incomplete. Ask the school administrator for a new invitation.</div>}
          <form onSubmit={completeStaffSignup}>
            <Field label="Full name">
              <input required value={inviteName} onChange={e => setInviteName(e.target.value)} />
            </Field>
            <Field label="Invited email address">
              <input type="email" required value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} />
            </Field>
            <Field label="Create password">
              <input type="password" minLength={8} required value={invitePassword} onChange={e => setInvitePassword(e.target.value)} />
            </Field>
            <button className="primary-btn full-btn" disabled={!inviteCode || busy}>
              {busy ? 'Creating account…' : 'Create staff account'}
            </button>
          </form>
          {inviteMessage && <div className="notice-banner">{inviteMessage}</div>}
          {errorText && <div className="error-box">{errorText}</div>}
          <a href={import.meta.env.BASE_URL} className="quiet-btn">Back to staff login</a>
        </div>
      </main>
    );
  }
  if (window.location.hash.startsWith('#/student-results')) {
    const publishedRows = publicPortalResult?.results || [];
    const reportSessions = [...new Set(publishedRows.map((row: any) => row.session || '—'))] as string[];
    const reportTerms = [...new Set(publishedRows.filter((row: any) => (row.session || '—') === publicReportSession).map((row: any) => row.term || '1st Term'))] as string[];
    const reportRows = publishedRows.filter((row: any) => (row.session || '—') === publicReportSession && (row.term || '1st Term') === publicReportTerm);
    const reportTotal = reportRows.reduce((sum: number, row: any) => sum + Number(row.total || 0), 0);
    const reportAverage = reportRows.length ? reportTotal / reportRows.length : 0;
    const publicReportStats = (publicPortalResult?.reportStats || []).find((item: any) => item.session === publicReportSession && item.term === publicReportTerm);
    return (
      <main className="access-page">
        <div className="access-card">
          <div className="brand-mark"><GraduationCap /></div>
          <h2>Student result portal</h2>
          <p>Enter your admission number and private six-digit PIN to view published results.</p>
          <form onSubmit={lookupPublicPortal}>
            <Field label="Admission number"><input required value={publicPortalForm.admissionNo} onChange={e => setPublicPortalForm({ ...publicPortalForm, admissionNo: e.target.value })} /></Field>
            <Field label="Six-digit PIN"><input required type="password" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" value={publicPortalForm.pin} onChange={e => setPublicPortalForm({ ...publicPortalForm, pin: e.target.value })} /></Field>
            <button className="primary-btn full-btn">Check my result</button>
          </form>
          {publicPortalError && <div className="error-box">{publicPortalError}</div>}
          {publicPortalResult && (
            <div className="panel table-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">PUBLISHED ACADEMIC RECORD</span><h3>{publicPortalResult.student.fullName}</h3><p>{publicPortalResult.student.className} · {publicPortalResult.student.admissionNo}</p></div>
                <GraduationCap />
              </div>
              {publishedRows.length ? (
                <>
                  <div className="report-controls">
                    <Field label="Academic session">
                      <select value={publicReportSession} onChange={e => { setPublicReportSession(e.target.value); const nextTerm = publishedRows.find((row: any) => (row.session || '—') === e.target.value)?.term || '1st Term'; setPublicReportTerm(nextTerm); }}>
                        {reportSessions.map(session => <option key={session} value={session}>{session}</option>)}
                      </select>
                    </Field>
                    <Field label="Term">
                      <select value={publicReportTerm} onChange={e => setPublicReportTerm(e.target.value)}>
                        {reportTerms.map(term => <option key={term} value={term}>{term}</option>)}
                      </select>
                    </Field>
                  </div>
                  <div className="panel-heading" style={{ marginTop: 16 }}>
                    <div><h4>Student report sheet</h4><p>{publicReportSession} · {publicReportTerm}</p></div>
                    <button type="button" className="primary-btn" disabled={!reportRows.length} onClick={() => printReportElement('print-report', 'Student Academic Report · ' + publicPortalResult.student.fullName)}><Download size={15} /> Print / Save PDF</button>
                  </div>
                  {reportRows.length ? (
                    <div className="report-sheet" id="print-report">
                      <div className="report-school-heading">
                        <img className="report-school-logo" src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal School crest" />
                        <div>
                          <h2>HIDAYATUL ADFAL</h2>
                          <p>{reportSectionNameForClass(publicPortalResult.student.className)}</p>
                          <p className="report-school-address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p>
                          <p className="report-school-phones">Phone: 07068300450, 08027273980</p>
                          <p>STUDENT ACADEMIC REPORT SHEET</p>
                        </div>
                      </div>
                      <div className="report-student-meta">
                        <span><b>Student:</b> {publicPortalResult.student.fullName}</span>
                        <span><b>Admission No:</b> {publicPortalResult.student.admissionNo}</span>
                        <span><b>Class:</b> {publicPortalResult.student.className}</span>
                        <span><b>Session:</b> {publicReportSession}</span>
                        <span><b>Term:</b> {publicReportTerm}</span>

                        <span><b>Number of Students:</b> {publicReportStats?.classSize ?? 'Not available'}</span>
                      </div>
                      <div className="table-wrap">
                        <table>
                          <thead><tr><th>SUBJECT</th><th>CA 1</th><th>CA 2</th><th>EXAM</th><th>TOTAL</th><th>GRADE</th><th>REMARK</th></tr></thead>
                          <tbody>{reportRows.map((row: any, index: number) => <tr key={row.id || index}><td>{row.subject}</td><td>{row.ca1}</td><td>{row.ca2}</td><td>{row.exam}</td><td>{row.total}</td><td>{gradeFor(Number(row.total || 0))}</td><td>{teacherRemarkFor(Number(row.total || 0))}</td></tr>)}</tbody>
                        </table>
                      </div>
                      <div className="report-summary">
                        <span><b>Total:</b> {reportTotal}</span>
                        <span><b>Average:</b> {reportAverage.toFixed(1)}%</span>
                        <span><b>Position:</b> {publicReportStats?.position ? publicReportStats.position + (publicReportStats.position === 1 ? 'st' : publicReportStats.position === 2 ? 'nd' : publicReportStats.position === 3 ? 'rd' : 'th') : 'Not available'}</span>
                        <span><b>Overall Grade:</b> {gradeFor(reportAverage)}</span>
                      </div>
                      <div className="report-remarks">
                        <p><b>Class Teacher's Remark:</b> {teacherRemarkFor(reportAverage)}</p>
                        <p><b>Principal's Remark:</b> {principalRemarkFor(reportAverage)}</p>
                      </div>
                      <div className="report-signatures"><span>Class Teacher's Signature: __________________</span><span>Principal's Signature: __________________</span></div>
                      <ReportVerificationQr studentId={publicPortalResult.student.id} session={publicReportSession} term={publicReportTerm} />
                    </div>
                  ) : <p>No published results are available for this session and term.</p>}
                </>
              ) : <p>No published results are available for this student yet.</p>}
            </div>
          )}
          <a href="/" className="quiet-btn">Staff login</a>
        </div>
      </main>
    );
  }
  if (!ready)
    return (
      <div className="loading-screen">
        <div className="brand-mark">
          <School size={25} />
        </div>
        <span>Preparing your school workspace…</span>
      </div>
    );
  if (passwordRecovery)
    return (
      <main className="access-page">
        <div className="access-card password-reset-card">
          <div className="brand-mark"><ShieldCheck /></div>
          <span className="eyebrow">HIDAYATUL ADFAL STAFF ACCESS</span>
          <h2>Choose a new password</h2>
          <p>Enter your new password below. You will return to the staff sign-in page when it has been updated.</p>
          {recoverySessionReady ? (
            <form onSubmit={completePasswordReset}>
              <Field label="New password">
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </Field>
              <Field label="Confirm new password">
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={e => setConfirmNewPassword(e.target.value)}
                  placeholder="Enter the new password again"
                />
              </Field>
              <button className="primary-btn full-btn" disabled={busy}>
                {busy ? 'Updating password…' : 'Update password'}
              </button>
            </form>
          ) : (
            <div className="error-box">
              {errorText || 'This reset link cannot be verified. Please request a new one.'}
            </div>
          )}
          {errorText && recoverySessionReady && <div className="error-box">{errorText}</div>}
          <button type="button" className="quiet-btn" onClick={returnToSignIn}>
            Return to sign in
          </button>
        </div>
      </main>
    );
  if (!user)
    return (
      <main className="login-page">
        <div className="login-art">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-copy">
            <span className="eyebrow">LEARN • GROW • EXCEL</span>
            <h1>
              Every learner.
              <br />
              <em>Every possibility.</em>
            </h1>
            <p>
              A calmer, clearer way to run your school day — from admission to
              achievement.
            </p>
            <div className="art-footer">
              <span>HIDAYATUL ADFAL</span>
              <span>EST. WITH PURPOSE</span>
            </div>
          </div>
        </div>
        <section className="login-panel">
          <div className="login-brand">
            <div className="brand-mark login-brand-mark">
              <img src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal school logo" />
            </div>
            <div>
              <b>Hidayatul Adfal</b>
              <small>School Management</small>
            </div>
          </div>
          <div className="login-content">
            {showForgotPassword ? (
              <>
                <span className="eyebrow">ACCOUNT RECOVERY</span>
                <h2>Reset password.</h2>
                <p>Enter your account email address. We will send a secure password reset link if an account matches it.</p>
                {passwordResetRequested ? (
                  <div className="notice-banner">
                    If an account matches this email, a reset link has been sent. Check your inbox and spam folder.
                  </div>
                ) : (
                  <form onSubmit={requestPasswordReset}>
                    <Field label="Account email address">
                      <input
                        type="email"
                        autoComplete="email"
                        required
                        value={loginEmail}
                        onChange={e => {
                          setLoginEmail(e.target.value);
                          setPasswordResetRequested(false);
                        }}
                        placeholder="name@example.com"
                      />
                    </Field>
                    <button className="primary-btn full-btn" disabled={busy}>
                      {busy ? 'Sending reset link…' : 'Send reset link'} <ArrowUpRight size={17} />
                    </button>
                  </form>
                )}
                <button type="button" className="quiet-btn password-back-btn" onClick={() => {
                  setShowForgotPassword(false);
                  setPasswordResetRequested(false);
                  setErrorText('');
                }}>
                  Back to staff sign in
                </button>
              </>
            ) : (
              <>
                <span className="eyebrow">YOUR SCHOOL, IN ONE PLACE</span>
                <h2>Welcome back.</h2>
                <p>
                  Staff can manage school records, while parents can view their children’s results and school updates.
                </p>
                <div className="login-mode-switch" role="group" aria-label="Choose sign-in type">
                  <button type="button" className={loginMode === 'staff' ? 'active' : ''} onClick={() => { setLoginMode('staff'); setLoginPassword(''); setErrorText(''); }} >Email Login</button>
                  <button type="button" className={loginMode === 'parent' ? 'active' : ''} onClick={() => { setLoginMode('parent'); setLoginPassword(''); setErrorText(''); }}>Parent Login</button>
                </div>
                <form onSubmit={signIn}>
                  {loginMode === 'staff' ? (
                    <Field label="Email address">
                      <input type="email" autoComplete="username" required value={loginEmail} onChange={e => setLoginEmail(e.target.value)} placeholder="name@example.com" />
                    </Field>
                  ) : (
                    <Field label="Parent phone number">
                      <input type="tel" inputMode="tel" autoComplete="tel" required value={loginPhone} onChange={e => setLoginPhone(e.target.value)} placeholder="08012345678" />
                    </Field>
                  )}
                  <Field label={loginMode === 'parent' ? '8-digit Parent PIN' : 'Password'}>
                    <input
                      type="password"
                      inputMode={loginMode === 'parent' ? 'numeric' : undefined}
                      autoComplete="current-password"
                      required
                      minLength={loginMode === 'parent' ? 8 : undefined}
                      maxLength={loginMode === 'parent' ? 8 : undefined}
                      value={loginPassword}
                      onChange={e => setLoginPassword(loginMode === 'parent' ? e.target.value.replace(/\D/g, '').slice(0, 8) : e.target.value)}
                      placeholder={loginMode === 'parent' ? 'Enter 8-digit PIN' : 'Enter your password'}
                    />
                  </Field>
                  <button className="primary-btn full-btn" disabled={busy}>
                    {busy ? 'Signing in…' : loginMode === 'parent' ? 'Sign in to Parent Portal' : 'Sign in to your workspace'} <ArrowUpRight size={17} />
                  </button>
                </form>
                {loginMode === 'staff' && <>
                  <a href="?signup=1" className="forgot-password-link">Request an account</a>
                  <button type="button" className="forgot-password-link" onClick={() => {
                    setShowForgotPassword(true);
                    setErrorText('');
                    setPasswordResetRequested(false);
                  }}>
                    Forgot password?
                  </button>
                </>}
                {errorText && <div className="error-box">{errorText}</div>}
                {passwordResetNotice && <div className="notice-banner">{passwordResetNotice}</div>}
                <div className="login-note">
                  <ShieldCheck size={16} /> Secure school account access powered by Supabase Auth
                </div>
              </>
            )}
            {errorText && showForgotPassword && <div className="error-box">{errorText}</div>}
          </div>
          <div className="login-bottom">
            Hidayatul Adfal Group of School <span>•</span> Kano, Nigeria
          </div>
        </section>
      </main>
    );
  if (!role)
    return (
      <main className="access-page">
        <div className="access-card">
          <div className="brand-mark">
            <ShieldCheck />
          </div>
          <h2>Workspace access pending</h2>
          <p>
            Your account is signed in, but it has not yet been assigned a school
            staff role. Ask the school owner or an administrator to invite you
            using this email:
          </p>
          <b>{user.email || user.name || 'Signed-in account'}</b>
          <button className="quiet-btn" onClick={signOut}>
            Sign out
          </button>
        </div>
      </main>
    );

  const pageTitle = nav.find(n => n.id === tab)?.label || 'Overview';
  const setStatus = (studentId: string, status: Entry['status']) =>
    setAttendance(prev =>
      prev.map(e => (e.studentId === studentId ? { ...e, status } : e))
    );
  const currentAttendanceEntry = attendance[attendanceStep];
  return (
    <div className="app-shell">
      <aside className={'sidebar ' + (mobileNav ? 'sidebar-open' : '')}>
        <div className="side-brand">
          <div className="brand-mark sidebar-brand-mark">
            <img src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal school logo" />
          </div>
          <div className="side-brand-name">
            <strong>Hidayatul Adfal</strong>
            <small>GROUP OF SCHOOL</small>
          </div>
          <button className="mobile-close" onClick={() => setMobileNav(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="school-chip">
          <span className="school-dot" /> SCHOOL WORKSPACE{' '}
          <ChevronDown size={14} />
        </div>
        <div className="nav-caption">MAIN MENU</div>
        <nav>
          {nav
            .filter(n =>
              (accountantRoles.includes(role || '') ? ['profile', 'school-fees', 'school-fees-analysis', 'student-fee-payment-history'].includes(n.id) : true) &&
              (role === 'parent'
                ? ['parent-portal-home', 'profile'].includes(n.id)
                : (!admissionOfficerRoles.includes(role || '') || n.id === 'students' || n.id === 'student-statistics' || n.id === 'parent-accounts')) &&
              (n.id !== 'parent-portal-home' || role === 'parent') &&
              (n.id !== 'staff-attendance' || (role !== 'parent' && !accountantRoles.includes(role || ''))) &&
              (n.id !== 'overview' || !accountantRoles.includes(role || '')) &&
              (n.id !== 'school-fees' || [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '')) &&
              (n.id !== 'school-fees-analysis' || [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '')) &&
              (n.id !== 'student-fee-payment-history' || [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '')) &&
              (n.id !== 'parent-accounts' || isManagementRole(role) || admissionOfficerRoles.includes(role || '')) &&
              (n.id !== 'account-requests' || isManagementRole(role)) &&
              (n.id !== 'team' || isManagementRole(role)) &&
              (n.id !== 'activity-audit' || role === 'owner') &&
              (n.id !== 'account-deletion-history' || ['owner', 'principal', 'headmaster'].includes(role || '')) &&
              (n.id !== 'payroll' || role === 'owner') &&
              (n.id !== 'school-finance-dashboard' || role === 'owner') &&
              (n.id !== 'school-profit-loss' || role === 'owner') &&
              (n.id !== 'students' || isManagementRole(role) || examOfficerRoles.includes(role || '') || admissionOfficerRoles.includes(role || '') || role === 'teacher') &&
              (n.id !== 'student-statistics' || isManagementRole(role) || examOfficerRoles.includes(role || '') || admissionOfficerRoles.includes(role || '') || role === 'teacher') &&
              (n.id !== 'classes' || isManagementRole(role)) &&
              (n.id !== 'exam' || isManagementRole(role) || examOfficerRoles.includes(role || '')) &&
              (n.id !== 'student-portal' || isManagementRole(role) || examOfficerRoles.includes(role || '') || admissionOfficerRoles.includes(role || '')) &&
              (n.id !== 'backup' || role === 'owner') &&
              (n.id !== 'email-settings' || ['owner', 'principal', 'headmaster'].includes(role || '')) &&
              (n.id !== 'score-deletion' || scoreDeletionRoles.includes(role || '')) &&
              (n.id !== 'attendance' || isManagementRole(role) || (role === 'teacher' && assignments.some(a => a.kind === 'class'))) &&
              (n.id !== 'results' || isManagementRole(role) || role === 'teacher')
            )
            .map(item => (
              <button
                key={item.id}
                className={'nav-item ' + (tab === item.id ? 'active' : '')}
                onClick={() => {
                  setTab(item.id);
                  setMobileNav(false);
                }}
              >
                <item.icon size={18} />
                <span>{item.label}</span>
                {item.id === 'students' && <small>{students.length}</small>}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="term-card">
            <div className="term-icon">
              <BookOpen size={17} />
            </div>
            <div>
              <small>ACTIVE SESSION</small>
              <b>2026 / 2027</b>
            </div>
          </div>
          <div className="profile-mini">
            <div className="avatar">
              {(user.name || user.email || 'S').slice(0, 1).toUpperCase()}
            </div>
            <div className="profile-text">
              <b>{user.name || 'School staff'}</b>
              <small>
{roleLabelFor(role || 'teacher')}
              </small>
            </div>
            <button title="Sign out" onClick={signOut}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          className="nav-scrim"
          onClick={() => setMobileNav(false)}
          aria-label="Close menu"
        />
      )}
      <nav className="mobile-bottom-nav" aria-label="Primary navigation">
        {role === 'parent' ? (
          <>
            <button className={tab === 'parent-portal-home' ? 'active' : ''} onClick={() => setTab('parent-portal-home')}>
              <Users size={18} /><span>My Children</span>
            </button>
            <button onClick={() => { setTab('parent-portal-home'); goToParentSection('results'); }}><ChartNoAxesCombined size={18} /><span>Results</span></button>
            <button onClick={() => { setTab('parent-portal-home'); goToParentSection('attendance'); }}><CalendarCheck size={18} /><span>Attendance</span></button>
            <button onClick={() => { setTab('parent-portal-home'); goToParentSection('fees'); }}><Wallet size={18} /><span>School Fees</span></button>
            <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}><UserPlus size={18} /><span>Account</span></button>
          </>
        ) : (
          <>
            {!accountantRoles.includes(role || '') && (
              <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
                <LayoutDashboard size={19} /><span>Dashboard</span>
              </button>
            )}
            {(isManagementRole(role) || examOfficerRoles.includes(role || '') || admissionOfficerRoles.includes(role || '') || role === 'teacher') && (
              <button className={tab === 'students' ? 'active' : ''} onClick={() => setTab('students')}>
                <Users size={19} /><span>Students</span>
              </button>
            )}
            {(isManagementRole(role) || role === 'teacher') && (
              <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>
                <ChartNoAxesCombined size={19} /><span>Results</span>
              </button>
            )}
            {(isManagementRole(role) || (role === 'teacher' && assignments.some(a => a.kind === 'class'))) && (
              <button className={tab === 'attendance' ? 'active' : ''} onClick={() => setTab('attendance')}>
                <CalendarCheck size={19} /><span>Attendance</span>
              </button>
            )}
          </>
        )}
        <button className={mobileNav ? 'active' : ''} onClick={() => setMobileNav(true)}>
          <Menu size={19} /><span>More</span>
        </button>
      </nav>
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="menu-btn" onClick={() => setMobileNav(true)}>
              <Menu />
            </button>
            <div>
              <span className="breadcrumb">
                SCHOOL WORKSPACE <span>/</span>
              </span>
              <h1>{pageTitle}</h1>
              <div className="account-status-chip" role="status" aria-label={"Account status: Active. Role: " + roleLabelFor(role || 'teacher')}>
                <span className="account-status-indicator" />
                <span className="account-status-caption">ACCOUNT STATUS</span>
                <strong>ACTIVE</strong>
                <span className="account-status-divider" />
                <span className="account-status-role">{roleLabelFor(role || 'teacher')}</span>
              </div>
            </div>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className="sync-now-button refresh-app-button"
              onClick={() => {
                if (window.confirm('Refresh the school app now? Any information not yet saved may be lost.')) {
                  window.location.reload();
                }
              }}
              title="Refresh the school app"
            >
              <RotateCcw size={15} /> Refresh
            </button>
            <button type="button" className="sync-now-button" onClick={restoreOfflineSafetyBackup} title="Restore data from backup">
              <Upload size={15} /> Restore
            </button>
            {pendingOfflineWrites > 0 && (
              <button type="button" className="sync-now-button" onClick={downloadOfflineSafetyBackup} title="Download pending changes backup">
                <Download size={15} /> Backup
              </button>
            )}
            <button
              type="button"
              className="sync-now-button"
              onClick={syncNow}
              disabled={!isOnline || pendingOfflineWrites === 0 || syncingOffline}
              title={!isOnline ? 'Connect to the internet before syncing' : pendingOfflineWrites === 0 ? 'There are no pending changes to sync' : 'Sync offline changes to the server'}
            >
              <RotateCcw size={15} className={syncingOffline ? 'sync-spinning' : ''} />
              {syncingOffline ? 'Syncing...' : 'Sync Now'}
              {pendingOfflineWrites > 0 ? <span>{pendingOfflineWrites}</span> : null}
            </button>
            <div
              className={`sync-status-chip ${!isOnline ? 'is-offline' : syncingOffline ? 'is-syncing' : pendingOfflineWrites > 0 ? 'has-pending' : 'is-synced'}`}
              role="status"
              aria-live="polite"
              title={!isOnline ? 'Connect to the internet to sync pending changes' : syncingOffline ? 'Syncing changes to the server' : pendingOfflineWrites > 0 ? 'Changes not yet synced to the server: ' + pendingOfflineBreakdown : 'No changes are pending sync'}
            >
              <span className={`connection-dot ${!isOnline ? 'offline' : 'online'}`} />
              {!isOnline
                ? 'OFFLINE MODE'
                : syncingOffline
                  ? 'Syncing changes...'
                  : pendingOfflineWrites > 0
                    ? pendingOfflineWrites + ' changes pending sync'
                    : 'All data synced'}
            </div>
            {pendingOfflineWrites > 0 && <div className="date-chip" title="Pending changes by category">{pendingOfflineBreakdown}</div>}
            {offlineCacheSummary.count > 0 && <div className="date-chip" title={'Offline data saved: ' + offlineCacheSummary.count + ' on this device' + (offlineCacheSummary.latestSavedAt ? ' · Last updated: ' + new Date(offlineCacheSummary.latestSavedAt).toLocaleString('en-GB') : '')}><Database size={14} /> Offline data saved: {offlineCacheSummary.count}</div>}
            {offlineStoragePersistent === true && <div className="date-chip" title="The browser has agreed to protect this app's local offline data from automatic storage cleanup"><ShieldCheck size={14} /> Data protected</div>}
            {offlineStoragePersistent === false && <div className="date-chip" title="The browser may clear locally saved offline data when device storage is low. Sync pending records regularly and keep a separate backup." style={{ color: '#b45309' }}><AlertTriangle size={14} /> Offline backup advised</div>}
            {offlineStorageEstimate?.percentUsed !== null && offlineStorageEstimate?.percentUsed !== undefined && <div className="date-chip" title="Estimated browser storage use across this site on this device. This is not limited to school data."><Database size={14} /> Device storage: {offlineStorageEstimate.percentUsed}% used</div>}
            {offlineStorageEstimate?.percentUsed !== null && offlineStorageEstimate?.percentUsed !== undefined && offlineStorageEstimate.percentUsed >= 85 && <div className="date-chip" title="Device storage is getting low. Sync pending changes and create a separate backup. The app will not delete your offline data automatically." style={{ color: '#b45309' }}><AlertTriangle size={14} /> Storage nearly full</div>}
            <div className="date-chip">
              <Clock3 size={15} />
              {new Date().toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </div>
            <button type="button" className="topbar-signout-button" onClick={signOut} title="Sign out of your account">
              <LogOut size={16} />
              <span>Sign Out</span>
            </button>
            <div className="top-avatar" aria-hidden="true">
              {(user.name || user.email || 'S').slice(0, 1).toUpperCase()}
            </div>
          </div>
        </header>
        {pendingOfflineWrites > 0 && (
          <section className="offline-sync-monitor" aria-label="Offline sync monitoring">
            <div className="offline-sync-monitor-heading">
              <div>
                <strong>{offlineSyncIssues.length ? 'Sync needs attention' : 'Offline changes waiting'}</strong>
                <span>{pendingOfflineWrites} record(s) remain on this device. They are kept safely until sync succeeds.</span>
              </div>
              <button type="button" className="offline-sync-details-toggle" onClick={() => setShowOfflineSyncDetails(value => !value)}>
                {showOfflineSyncDetails ? 'Hide details' : 'View details'}
              </button>
            </div>
            {showOfflineSyncDetails && (
              <div className="offline-sync-monitor-details">
                {offlineSyncIssues.length === 0 ? (
                  <p>No recorded sync errors yet. Connect to the internet and select Sync Now.</p>
                ) : offlineSyncIssues.map(write => (
                  <article className="offline-sync-issue" key={write.id}>
                    <div>
                      <strong>{write.path === '/api/students' || write.path.startsWith('/api/students/') ? 'Student record' : write.path === '/api/results' || write.path.startsWith('/api/results/') ? 'Result record' : write.path === '/api/attendance' ? 'Attendance record' : 'School record'}</strong>
                      <span>{write.syncAttempts || 0} attempt(s) · {write.lastSyncAttemptAt ? new Date(write.lastSyncAttemptAt).toLocaleString('en-GB') : 'Not attempted yet'}</span>
                    </div>
                    <p>{write.lastSyncError}</p>
                  </article>
                ))}
                <button type="button" className="sync-now-button" onClick={syncNow} disabled={!isOnline || syncingOffline}>
                  <RotateCcw size={14} className={syncingOffline ? 'sync-spinning' : ''} /> {syncingOffline ? 'Retrying...' : 'Retry Sync'}
                </button>
              </div>
            )}
          </section>
        )}
        {errorText && (
          <div className="error-banner">
            <span>{errorText}</span>
            <button onClick={() => setErrorText('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div className="notice-banner">
            <Check size={16} />
            <span>{notice}</span>
            <button onClick={() => setNotice('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {tab === 'school-fees' && [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '') && (
          <SchoolFees classOptions={classList.length ? classList : classes} role={role || ''} />
        )}
        {tab === 'school-fees-analysis' && [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '') && (
          <SchoolFeesFinancialAnalysis classOptions={classList.length ? classList : classes} role={role || ''} />
        )}
        {tab === 'student-fee-payment-history' && [...accountantRoles, ...globalSchoolManagers, ...sectionLeadershipRoles].includes(role || '') && (
          <StudentFeePaymentHistory classOptions={classList.length ? classList : classes} role={role || ''} />
        )}
        {tab === 'activity-audit' && role === 'owner' && <StaffActivityAudit />}
        {tab === 'account-deletion-history' && ['owner', 'principal', 'headmaster'].includes(role || '') && <AccountDeletionHistory />}
        {tab === 'payroll' && role === 'owner' && <StaffPayroll />}
        {tab === 'school-finance-dashboard' && role === 'owner' && <SchoolWideFinancialDashboard />}
        {tab === 'school-profit-loss' && role === 'owner' && <SchoolProfitLossReport />}
        {tab === 'staff-attendance' && role !== 'parent' && !accountantRoles.includes(role || '') && <StaffAttendance isOwner={role === 'owner'} />}
        {tab === 'overview' && (
          <section className="page-content">
            <div className="dashboard-school-brand">
              <img src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal school logo" />
              <div><strong>HIDAYATUL ADFAL GROUP OF SCHOOL</strong><span>School Management Dashboard</span></div>
            </div>
            <div className="welcome-row">
              <div>
                <span className="eyebrow">{new Date().toLocaleDateString('en-NG', { weekday: 'long', timeZone: 'Africa/Lagos' }).toUpperCase()} • SCHOOL ADMINISTRATION</span>
                <h2>A good day to make progress.</h2>
                <p>Here’s what’s happening across your school today.</p>
              </div>
              <div className="session-pill">
                <span /> 2026 / 2027 SESSION
              </div>
            </div>
            {role === 'owner' && (
              <div className="panel form-panel" style={{ marginBottom: 20 }}>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">SUPABASE DATABASE</span>
                    <h3>Database status</h3>
                    <p>Check the live tables and the active Owner profile in Supabase.</p>
                  </div>
                  <button
                    type="button"
                    className="quiet-btn"
                    onClick={checkSupabaseConnection}
                    disabled={checkingSupabase}
                  >
                    {checkingSupabase ? 'Checking…' : 'Refresh database status'}
                  </button>
                </div>
                {supabaseCheck && (
                  <div className="migration-check-results">
                    <p>
                      <b>{supabaseCheck.connected ? 'Supabase is connected' : 'Some Supabase tables need attention'}</b>
                      {' · '}
                      Active Owner profiles: {supabaseCheck.profiles?.activeOwners ?? 0}
                    </p>
                    <div className="class-list">
                      {(supabaseCheck.tables || []).map((table: any) => (
                        <span className="class-tag" key={table.name}>
                          {table.ready ? '✓ ' : '✕ '}{table.name}
                          {table.ready ? ' · ' + table.rows + ' rows' : ''}
                        </span>
                      ))}
                    </div>
                    <p className="form-hint">These counts show records currently stored in Supabase. The legacy AppDeploy database remains untouched until attendance, staff accounts and final cutover checks are complete.</p>
                  </div>
                )}
              </div>
            )}
            <div className="stats-grid">
              <Stat
                icon={<Users />}
                label="Registered students"
                value={students.length.toString()}
                note="Across all classes"
                tone="green"
              />
              <Stat
                icon={<CalendarCheck />}
                label="Present today"
                value={
                  attendanceDate === new Date().toISOString().slice(0, 10)
                    ? presentCount.toString()
                    : '—'
                }
                note="Selected class roster"
                tone="gold"
              />
              <Stat
                icon={<ClipboardList />}
                label="Scores recorded"
                value={results.length.toString()}
                note="Assessment entries"
                tone="blue"
              />
              <Stat
                icon={<Activity />}
                label="Classes"
                value={classes.length.toString()}
                note="Primary & senior section"
                tone="rose"
              />
            </div>
            <div className="dashboard-grid">
              <div className="panel quick-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">GET THINGS DONE</span>
                    <h3>Quick actions</h3>
                  </div>
                  <Sparkles size={19} />
                </div>
                <div className="quick-actions">
                  <button onClick={() => setTab('students')}>
                    <span className="quick-icon green">
                      <UserPlus />
                    </span>
                    <span>
                      <b>Register a student</b>
                      <small>Add a new learner to your school</small>
                    </span>
                    <ArrowUpRight />
                  </button>
                  <button onClick={() => setTab('attendance')}>
                    <span className="quick-icon gold">
                      <CalendarCheck />
                    </span>
                    <span>
                      <b>Take attendance</b>
                      <small>Record today’s class attendance</small>
                    </span>
                    <ArrowUpRight />
                  </button>
                  <button onClick={() => setTab('results')}>
                    <span className="quick-icon blue">
                      <FileSpreadsheet />
                    </span>
                    <span>
                      <b>Enter examination scores</b>
                      <small>Record CA and exam marks</small>
                    </span>
                    <ArrowUpRight />
                  </button>
                </div>
              </div>
              <div className="panel snapshot-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">SCHOOL SNAPSHOT</span>
                    <h3>Student distribution</h3>
                  </div>
                  <GraduationCap size={20} />
                </div>
                {classes.slice(0, 6).map(c => (
                  <div className="distribution-row" key={c}>
                    <span>{c}</span>
                    <div className="bar-track">
                      <div
                        style={{
                          width:
                            (students.filter(s => s.className === c).length
                              ? Math.max(
                                  6,
                                  (students.filter(s => s.className === c)
                                    .length /
                                    Math.max(1, students.length)) *
                                    100
                                )
                              : 0) + '%',
                        }}
                      />
                    </div>
                    <b>{students.filter(s => s.className === c).length}</b>
                  </div>
                ))}
                <small className="snapshot-foot">
                  Primary section ·{' '}
                  {
                    students.filter(s => s.className.startsWith('Primary'))
                      .length
                  }{' '}
                  learners
                </small>
              </div>
            </div>
            <div className="bottom-note">
              <div className="note-seal">
                <ShieldCheck />
              </div>
              <div>
                <b>Your school records stay organized.</b>
                <p>
                  Student, attendance and assessment records are saved to your
                  secure school workspace.
                </p>
              </div>
            </div>
          </section>
        )}
        {tab === 'account-requests' && isManagementRole(role) && <AccountApprovals role={role || ''} />}
        {tab === 'parent-accounts' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">FAMILY ACCESS</span>
                <h2>Parent Accounts</h2>
                <p>Create a secure login for a parent and connect all their children in this school.</p>
              </div>
              <span className="count-pill">PARENT PORTAL</span>
            </div>
            <form className="panel form-panel parent-account-panel" onSubmit={inviteParent}>
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">NEW FAMILY ACCOUNT</span>
                  <h3>Create Parent Portal Login</h3>
                  <p>Choose whether the parent will sign in with a phone number and PIN or an email address and password.</p>
                </div>
                <UserPlus />
              </div>
              <Field label="Parent / guardian full name">
                <input required minLength={2} maxLength={120} value={parentForm.fullName} onChange={e => setParentForm(prev => ({ ...prev, fullName: e.target.value }))} placeholder="Parent full name" />
              </Field>
              <Field label="Parent login method">
                <select value={parentLoginMethod} onChange={e => setParentLoginMethod(e.target.value as 'phone' | 'email')}>
                  <option value="phone">Phone number + PIN</option>
                  <option value="email">Email address + password</option>
                </select>
              </Field>
              {parentLoginMethod === 'phone' ? (
                <>
                  <Field label="Parent phone number">
                    <input type="tel" inputMode="tel" required value={parentForm.phone} onChange={e => setParentForm(prev => ({ ...prev, phone: e.target.value }))} placeholder="08012345678" />
                  </Field>
                  <Field label="Create 8-digit Parent PIN">
                    <input type="password" inputMode="numeric" autoComplete="new-password" required minLength={8} maxLength={8} value={parentForm.pin} onChange={e => setParentForm(prev => ({ ...prev, pin: e.target.value.replace(/\D/g, '').slice(0, 8) }))} placeholder="Enter 8 digits" />
                  </Field>
                  <p className="form-hint">Use at least 4 different digits. Avoid repeated digits or simple sequences. Share the PIN privately.</p>
                </>
              ) : (
                <>
                  <Field label="Parent email address">
                    <input type="email" autoComplete="email" required value={parentForm.email} onChange={e => setParentForm(prev => ({ ...prev, email: e.target.value }))} placeholder="parent@example.com" />
                  </Field>
                  <p className="form-hint">A secure password setup email will be sent to this address.</p>
                </>
              )}
              <Field label="Search student by name or admission number">
                <input type="search" value={parentStudentSearch} onChange={e => setParentStudentSearch(e.target.value)} placeholder="Type student name, admission number, class or guardian" />
              </Field>
              <div style={{ border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 10, maxHeight: 300, overflowY: 'auto', padding: 8 }}>
                {students
                  .filter(student => !admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(student.className) === admissionSectionForRole(role))
                  .filter(student => [student.fullName, student.admissionNo, student.className, student.guardian, student.phone].some(value => String(value || '').toLowerCase().includes(parentStudentSearch.trim().toLowerCase())))
                  .map(student => (
                    <label key={student.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 6px', borderBottom: '1px solid var(--border-color, #e5e7eb)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={parentForm.studentIds.includes(student.id)}
                        disabled={parentForm.studentIds.length >= 20 && !parentForm.studentIds.includes(student.id)}
                        onChange={e => setParentForm(prev => ({ ...prev, studentIds: e.target.checked ? [...prev.studentIds, student.id] : prev.studentIds.filter(id => id !== student.id) }))}
                      />
                      <span><b>{student.fullName}</b><small style={{ display: 'block', color: 'var(--muted-text, #64748b)' }}>{student.className} · {student.admissionNo}{student.guardian ? ' · Guardian: ' + student.guardian : ''}</small></span>
                    </label>
                  ))}
                {!students.some(student => (!admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(student.className) === admissionSectionForRole(role)) && [student.fullName, student.admissionNo, student.className, student.guardian, student.phone].some(value => String(value || '').toLowerCase().includes(parentStudentSearch.trim().toLowerCase()))) && (
                  <p className="form-hint">No students match your search.</p>
                )}
              </div>
              <p className="form-hint">{parentForm.studentIds.length} of 20 child(ren) selected. Selected children remain selected when you change the search.</p>
              <button className="primary-btn" disabled={busy || parentForm.fullName.trim().length < 2 || (parentLoginMethod === 'phone' ? !parentForm.phone.trim() || !isStrongParentPin(parentForm.pin) : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentForm.email.trim())) || !parentForm.studentIds.length}>
                {busy ? 'Creating parent account…' : 'Create Parent Account'}
              </button>
            </form>
            <ParentLinkManager role={role || ''} />
          </section>
        )}
        {tab === 'parent-portal-home' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">FAMILY DASHBOARD</span>
                <h2>My Children</h2>
                <p>View published results and attendance for the children linked to your account.</p>
              </div>
              <span className="count-pill">{parentDashboard.length} CHILDREN</span>
            </div>
            <div className="panel form-panel">
              <div className="panel-heading"><div><span className="eyebrow">REPORT SHEET FILTER</span><h3>Choose academic period</h3><p>Select a session and term to view the complete published school results.</p></div><GraduationCap /></div>
              <div className="report-controls">
                <Field label="Academic session"><input value={parentReportSession} onChange={e => setParentReportSession(e.target.value)} placeholder="2026/2027" /></Field>
                <Field label="Term"><select value={parentReportTerm} onChange={e => setParentReportTerm(e.target.value)}><option value="1st Term">1st Term</option><option value="2nd Term">2nd Term</option><option value="3rd Term">3rd Term</option></select></Field>
              </div>
            </div>
            <div className="panel parent-notifications-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">FAMILY UPDATES</span>
                  <h3>Notifications</h3>
                  <p>{parentNotifications.filter(item => !item.read_at).length} unread notification(s)</p>
                </div>
                <button type="button" className="quiet-btn" disabled={parentTestBusy || parentDashboard.length === 0} onClick={sendParentNotificationTest}>
                  {parentTestBusy ? 'Sending test…' : 'Send test notification'}
                </button>
                <Bell />
              </div>
              {parentNotifications.length ? parentNotifications.map((item: any) => (
                <div className={'parent-record-row parent-notification-row' + (item.read_at ? '' : ' unread')} key={item.id}>
                  <div>
                    <b>{item.title}</b>
                    <p>{item.body}</p>
                    <small>{new Date(item.created_at).toLocaleString('en-GB')}</small>
                  </div>
                  {!item.read_at && <button type="button" className="quiet-btn" onClick={() => markParentNotificationRead(item.id)}>Mark read</button>}
                </div>
              )) : <p className="form-hint">You have no notifications yet.</p>}
            </div>
            {parentDashboard.length === 0 ? (
              <div className="panel"><p>No active student has been linked to this parent account yet. Please contact the school.</p></div>
            ) : (
              <>
                <div className="panel form-panel">
                  <Field label="Search Children">
                    <input
                      value={parentChildSearch}
                      onChange={e => setParentChildSearch(e.target.value)}
                      placeholder="Search by child name, class or admission number"
                    />
                  </Field>
                  {parentSelectedChildId ? (
                    <button type="button" className="quiet-btn" onClick={() => { setParentSelectedChildId(null); setParentChildSearch(''); }}>
                      Back to children
                    </button>
                  ) : (
                    <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                      {parentDashboard.filter((child: any) => {
                        const query = parentChildSearch.trim().toLowerCase();
                        return !query || [child.fullName, child.className, child.admissionNo].some(value => String(value || '').toLowerCase().includes(query));
                      }).map((child: any) => (
                        <button
                          type="button"
                          key={child.id}
                          className="parent-record-row"
                          style={{ width: '100%', textAlign: 'left', background: 'transparent', border: '1px solid var(--border-color, #e5e7eb)', cursor: 'pointer', margin: 0 }}
                          onClick={() => setParentSelectedChildId(child.id)}
                        >
                          <span><b>{child.fullName}</b><br /><small>{child.className} · {child.admissionNo}</small></span>
                          <b>Open</b>
                        </button>
                      ))}
                      {!parentDashboard.some((child: any) => {
                        const query = parentChildSearch.trim().toLowerCase();
                        return !query || [child.fullName, child.className, child.admissionNo].some(value => String(value || '').toLowerCase().includes(query));
                      }) && <p className="form-hint">No children match your search.</p>}
                    </div>
                  )}
                </div>
                {parentSelectedChildId && parentDashboard.filter((child: any) => child.id === parentSelectedChildId).map((child: any) => (
              <div className="panel parent-child-card" key={child.id}>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">{child.className}</span>
                    <h3>{child.fullName}</h3>
                    <p>Admission No: {child.admissionNo}</p>
                  </div>
                  <GraduationCap />
                </div>
                <div className="panel-heading" id={'parent-results-' + child.id} style={{ marginTop: 18, scrollMarginTop: 90 }}>
                  <div><span className="eyebrow">PUBLISHED ACADEMIC RECORD</span><h4>Student report sheet</h4><p>{parentReportSession} · {parentReportTerm}</p></div>
                  <button type="button" className="primary-btn" disabled={!child.results?.some((result: any) => result.session === parentReportSession && (result.term || '1st Term') === parentReportTerm)} onClick={() => printReportElement('print-report', 'Student Academic Report · ' + child.fullName)}><Download size={15} /> Print / Save PDF</button>
                </div>
                {(() => {
                  const rows = (child.results || []).filter((result: any) => result.session === parentReportSession && (result.term || '1st Term') === parentReportTerm);
                  const total = rows.reduce((sum: number, result: any) => sum + Number(result.total || 0), 0);
                  const average = rows.length ? total / rows.length : 0;
                  const position = Number(child.positions?.[parentReportSession + '|' + parentReportTerm] || 0);
                   const classSize = Number(child.classSizes?.[parentReportSession + '|' + parentReportTerm] || 0);
                  return rows.length ? (
                    <div className="report-sheet" id="print-report">
                      <div className="report-school-heading">
                        <img className="report-school-logo" src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal School crest" />
                        <div>
                          <h2>HIDAYATUL ADFAL</h2>
                          <p>{reportSectionNameForClass(child.className)}</p>
                          <p className="report-school-address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p>
                          <p className="report-school-phones">Phone: 07068300450, 08027273980</p>
                          <p>STUDENT ACADEMIC REPORT SHEET</p>
                        </div>
                      </div>
                      <div className="report-student-meta">
                        <span><b>Student:</b> {child.fullName}</span>
                        <span><b>Admission No:</b> {child.admissionNo}</span>
                        <span><b>Class:</b> {child.className}</span>
                        <span><b>Session:</b> {parentReportSession}</span>
                        <span><b>Term:</b> {parentReportTerm}</span>

                        <span><b>Number of Students:</b> {classSize || 'Not available'}</span>
                      </div>
                      <div className="table-wrap">
                        <table>
                          <thead><tr><th>SUBJECT</th><th>CA 1</th><th>CA 2</th><th>EXAM</th><th>TOTAL</th><th>GRADE</th><th>REMARK</th></tr></thead>
                          <tbody>{rows.map((result: any) => <tr key={result.id}><td>{result.subject}</td><td>{result.ca1}</td><td>{result.ca2}</td><td>{result.exam}</td><td>{result.total}</td><td>{gradeFor(Number(result.total || 0))}</td><td>{teacherRemarkFor(Number(result.total || 0))}</td></tr>)}</tbody>
                        </table>
                      </div>
                      <div className="report-summary">
                        <span><b>Total:</b> {total}</span>
                        <span><b>Average:</b> {average.toFixed(1)}%</span>
                        <span><b>Position:</b> {position ? position + (position === 1 ? 'st' : position === 2 ? 'nd' : position === 3 ? 'rd' : 'th') : 'Not available'}</span>
                        <span><b>Overall Grade:</b> {gradeFor(average)}</span>
                      </div>
                      <div className="report-remarks">
                        <p><b>Class Teacher's Remark:</b> {teacherRemarkFor(average)}</p>
                        <p><b>Principal's Remark:</b> {principalRemarkFor(average)}</p>
                      </div>
                      <div className="report-signatures"><span>Class Teacher's Signature: __________________</span><span>Principal's Signature: __________________</span></div>
                      <ReportVerificationQr studentId={child.id} session={parentReportSession} term={parentReportTerm} />
                    </div>
                  ) : <p className="form-hint">No published results are available for this student in the selected session and term.</p>;
                })()}
                <h4 id={'parent-attendance-' + child.id} style={{ scrollMarginTop: 90 }}>Attendance history</h4>
                {(() => {
                  const range = parentAttendanceRanges[child.id] || { from: '', to: '' };
                  const records = (child.attendance || []).filter((row: any) =>
                    (!range.from || row.date >= range.from) && (!range.to || row.date <= range.to)
                  );
                  return (
                    <>
                      <div className="report-controls">
                        <Field label="From date (optional)">
                          <input type="date" value={range.from} onChange={e => setParentAttendanceRanges(prev => ({ ...prev, [child.id]: { ...range, from: e.target.value } }))} />
                        </Field>
                        <Field label="To date (optional)">
                          <input type="date" value={range.to} onChange={e => setParentAttendanceRanges(prev => ({ ...prev, [child.id]: { ...range, to: e.target.value } }))} />
                        </Field>
                      </div>
                      {records.length ? (
                        <>
                          <div className="parent-record-row">
                            <span>{records.length} attendance record(s) in this date range</span>
                            <b>{records.filter((row: any) => row.status === 'Present').length} Present · {records.filter((row: any) => row.status === 'Absent').length} Absent · {records.filter((row: any) => row.status === 'Late').length} Late</b>
                          </div>
                          {records.map((row: any, index: number) => (
                            <div className="parent-record-row" key={child.id + '-' + row.date + '-' + index}>
                              <span>{new Date(row.date + 'T00:00:00').toLocaleDateString('en-GB')}</span>
                              <b>{row.status}</b>
                            </div>
                          ))}
                        </>
                      ) : <p className="form-hint">No attendance records are available in the selected date range.</p>}
                    </>
                  );
                })()}
                <div id={'parent-fees-' + child.id} style={{ scrollMarginTop: 90 }}>
                <ParentFeeLedger
                  fees={child.fees || []}
                  studentName={child.fullName}
                  admissionNo={child.admissionNo}
                  className={child.className}
                  session={parentReportSession}
                  term={parentReportTerm}
                />
                </div>
              </div>
                ))}
              </>
            )}
          </section>
        )}
        {tab === 'student-statistics' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">SCHOOL INSIGHTS</span>
                <h2>Student Statistics</h2>
                <p>Review student numbers, gender balance, class distribution and registration growth without crowding the Student Register.</p>
              </div>
              <span className="count-pill">{studentSummary.active} ACTIVE STUDENTS</span>
            </div>
            <div className="stats-grid">
              <Stat icon={<Users />} label="Active students" value={String(studentSummary.active)} note="Currently enrolled" tone="green" />
              <Stat icon={<Archive />} label="Archived students" value={String(studentSummary.archived)} note="Kept for reference" tone="gold" />
              <Stat icon={<Users />} label="Male students" value={String(studentSummary.male)} note="Active student records" tone="blue" />
              <Stat icon={<Users />} label="Female students" value={String(studentSummary.female)} note="Active student records" tone="rose" />
            </div>
            <div className="panel" style={{padding:16,marginBottom:16}}>
              <div className="panel-heading"><div><span className="eyebrow">GENDER DISTRIBUTION</span><h3>Male and female students</h3><p>Based on active student records currently available to your account.</p></div><PieChart size={20}/></div>
              {studentSummary.active ? (() => {
                const genderTotal = studentSummary.male + studentSummary.female;
                const malePercent = genderTotal ? Math.round(studentSummary.male / genderTotal * 100) : 0;
                const femalePercent = genderTotal ? 100 - malePercent : 0;
                return <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:20,alignItems:'center'}}>
                  <div style={{display:'flex',justifyContent:'center',padding:12}}>
                    <div role="img" aria-label={malePercent + ' percent male and ' + femalePercent + ' percent female'} style={{width:190,height:190,borderRadius:'50%',background:'conic-gradient(#2563eb 0 ' + malePercent + '%, #d97706 ' + malePercent + '% 100%)',display:'grid',placeItems:'center'}}>
                      <div style={{width:112,height:112,borderRadius:'50%',background:'var(--panel-bg, #fff)',display:'grid',placeItems:'center',alignContent:'center'}}>
                        <strong style={{fontSize:28,lineHeight:1.1}}>{genderTotal}</strong><small>Gender recorded</small>
                      </div>
                    </div>
                  </div>
                  <div style={{display:'grid',gap:16}}>
                    <div><div style={{display:'flex',justifyContent:'space-between',gap:12,marginBottom:7}}><span><span style={{display:'inline-block',width:10,height:10,borderRadius:3,background:'#2563eb',marginRight:8}}/>Male</span><b>{studentSummary.male} · {malePercent}%</b></div><div className="bar-track"><div style={{width:malePercent+'%',background:'#2563eb'}}/></div></div>
                    <div><div style={{display:'flex',justifyContent:'space-between',gap:12,marginBottom:7}}><span><span style={{display:'inline-block',width:10,height:10,borderRadius:3,background:'#d97706',marginRight:8}}/>Female</span><b>{studentSummary.female} · {femalePercent}%</b></div><div className="bar-track"><div style={{width:femalePercent+'%',background:'#d97706'}}/></div></div>
                    <p className="form-hint">Percentages are calculated only from active students whose gender is recorded as Male or Female.</p>
                  </div>
                </div>;
              })() : <p className="form-hint">No active student records are available yet.</p>}
            </div>
            <div className="panel" style={{padding:16,marginBottom:16}}>
              <div className="panel-heading"><div><span className="eyebrow">CLASS DISTRIBUTION</span><h3>Active students by class</h3></div><GraduationCap size={20}/></div>
              {studentSummary.classCounts.length ? <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:10}}>
                {studentSummary.classCounts.map(item => <div key={item.className} style={{display:'flex',justifyContent:'space-between',gap:8,padding:'10px 12px',border:'1px solid var(--border-color, #e5e7eb)',borderRadius:10}}><span>{item.className}</span><b>{item.count}</b></div>)}
              </div> : <p className="form-hint">No active students are registered yet.</p>}
            </div>
            <div className="panel" style={{padding:16,marginBottom:16}}>
              <div className="panel-heading"><div><span className="eyebrow">STUDENT GROWTH</span><h3>Student registration growth</h3><p>Year-by-year total registrations, based on each student's original registration date.</p></div><ChartNoAxesCombined size={20}/></div>
              {studentRegistrationTrend.length ? <>
                <div style={{width:'100%',overflowX:'auto',margin:'8px 0 18px'}}>
                  <svg viewBox="0 0 680 250" role="img" aria-label="Line chart showing total student registrations by calendar year" style={{display:'block',width:'100%',minWidth:Math.max(320,studentRegistrationTrend.length*72),height:'auto'}}>
                    {Array.from({length:5},(_,i)=>{
                      const maxValue=Math.max(1,...studentRegistrationTrend.map(item=>item.total));
                      const y=190-i*42;
                      const value=Math.round(maxValue*i/4);
                      return <g key={i}><line x1="48" y1={y} x2="650" y2={y} stroke="var(--border-color, #e5e7eb)" strokeDasharray="4 5"/><text x="38" y={y+4} textAnchor="end" fontSize="11" fill="currentColor">{value}</text></g>;
                    })}
                    <polyline fill="none" stroke="var(--accent-color, #2563eb)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" points={studentRegistrationTrend.map((item,i)=>{
                      const maxValue=Math.max(1,...studentRegistrationTrend.map(row=>row.total));
                      const x=58+(studentRegistrationTrend.length===1?0:i*580/(studentRegistrationTrend.length-1));
                      const y=190-(item.total/maxValue)*168;
                      return x+','+y;
                    }).join(' ')}/>
                    {studentRegistrationTrend.map((item,i)=>{
                      const maxValue=Math.max(1,...studentRegistrationTrend.map(row=>row.total));
                      const x=58+(studentRegistrationTrend.length===1?0:i*580/(studentRegistrationTrend.length-1));
                      const y=190-(item.total/maxValue)*168;
                      return <g key={item.year}><circle cx={x} cy={y} r="5.5" fill="var(--accent-color, #2563eb)" stroke="var(--panel-bg, #fff)" strokeWidth="2"/><text x={x} y={y-12} textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{item.total}</text><text x={x} y="216" textAnchor="middle" fontSize="11" fill="currentColor">{item.year}</text></g>;
                    })}
                  </svg>
                </div>
                <div className="table-wrap"><table><thead><tr><th>YEAR</th><th>TOTAL REGISTERED</th><th>ACTIVE</th><th>ARCHIVED</th></tr></thead><tbody>{studentRegistrationTrend.map(item=><tr key={item.year}><td>{item.year}</td><td><b>{item.total}</b></td><td>{item.active}</td><td>{item.archived}</td></tr>)}</tbody></table></div>
              </> : <p className="form-hint">Registration dates are not available for the loaded student records.</p>}
            </div>
          </section>
        )}
        {tab === 'students' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">ADMISSIONS & RECORDS</span>
                <h2>Student register</h2>
                <p>Keep every learner’s details accurate and up to date. Archived records are preserved for future reference.</p>
              </div>
              <span className="count-pill">{showArchivedStudents ? archivedStudents.length + ' ARCHIVED' : students.length + ' ACTIVE STUDENTS'}</span>
            </div>
            {isManagementRole(role) && (
              <div className="panel promotion-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">ACADEMIC PROGRESSION</span>
                    <h3>Automatic Student Promotion</h3>
                    <p>Move a whole class to its next class, or split JS1 students between JS2A and JS2B.</p>
                  </div>
                  <GraduationCap size={25} />
                </div>
                <div className="promotion-controls">
                  <Field label="Current / source class">
                    <select value={promotionSourceClass} onChange={event => {
                      const nextClass = event.target.value;
                      const roster = students.filter(student => student.className === nextClass);
                      setPromotionSourceClass(nextClass);
                      setPromotionSelectedIds(roster.map(student => student.id));
                      setPromotionTargetClass('');
                      setPromotionDestinations(Object.fromEntries(roster.map(student => [student.id, 'JS2A'])));
                      setPromotionReview(false);
                      setErrorText('');
                    }}>
                      <option value="">Choose source class</option>
                      {promotionClassOptions.map(className => <option key={className} value={className}>{className}</option>)}
                    </select>
                  </Field>
                  {promotionSourceClass !== 'JS1' && (
                    <Field label="Promote selected students to">
                      <select value={promotionTargetClass} onChange={event => { setPromotionTargetClass(event.target.value); setPromotionReview(false); }}>
                        <option value="">Choose destination class</option>
                        {promotionClassOptions.filter(className => className !== promotionSourceClass).map(className => <option key={className} value={className}>{className}</option>)}
                      </select>
                    </Field>
                  )}
                  {promotionSourceClass === 'JS1' && (
                    <div className="promotion-split-note">JS1 students can be assigned individually to JS2A or JS2B below.</div>
                  )}
                </div>
                {promotionSourceClass && (
                  <div className="promotion-roster">
                    <div className="promotion-roster-heading">
                      <b>{promotionSourceClass} students</b>
                      <span>{promotionStudents.length} active · {promotionSelectedIds.length} selected</span>
                    </div>
                    {promotionStudents.length ? promotionStudents.map(student => (
                      <div className="promotion-student-row" key={student.id}>
                        <label className="promotion-student-check">
                          <input type="checkbox" checked={promotionSelectedIds.includes(student.id)} onChange={event => {
                            setPromotionSelectedIds(previous => event.target.checked
                              ? [...previous, student.id]
                              : previous.filter(id => id !== student.id));
                            setPromotionReview(false);
                          }} />
                          <span><b>{student.fullName}</b><small>{student.admissionNo}</small></span>
                        </label>
                        {promotionSourceClass === 'JS1' && promotionSelectedIds.includes(student.id) && (
                          <select aria-label={'Destination for ' + student.fullName} value={promotionDestinations[student.id] || 'JS2A'} onChange={event => {
                            setPromotionDestinations(previous => ({ ...previous, [student.id]: event.target.value }));
                            setPromotionReview(false);
                          }}>
                            <option value="JS2A">JS2A</option>
                            <option value="JS2B">JS2B</option>
                          </select>
                        )}
                      </div>
                    )) : <p className="form-hint">There are no active students in this class.</p>}
                  </div>
                )}
                {promotionSourceClass && promotionStudents.length > 0 && (
                  <div className="promotion-actions">
                    <button type="button" className="secondary-btn" onClick={() => {
                      setPromotionSelectedIds(promotionSelectedIds.length === promotionStudents.length ? [] : promotionStudents.map(student => student.id));
                      setPromotionReview(false);
                    }}>{promotionSelectedIds.length === promotionStudents.length ? 'Deselect all' : 'Select all students'}</button>
                    <button type="button" className="primary-btn" disabled={!promotionReady || promotionBusy} onClick={reviewStudentPromotion}>Review promotion</button>
                  </div>
                )}
                {promotionReview && (
                  <div className="promotion-review">
                    <b>Confirm student promotion</b>
                    <p>{promotionMoves.length} student(s) will move from {promotionSourceClass}. {promotionSourceClass === 'JS1' ? 'Review each student’s JS2A / JS2B assignment above.' : 'Destination: ' + promotionTargetClass + '.'}</p>
                    <small>Only each student’s current class will change. Existing attendance and examination records will remain unchanged.</small>
                    <div className="promotion-actions">
                      <button type="button" className="secondary-btn" onClick={() => setPromotionReview(false)}>Go back</button>
                      <button type="button" className="primary-btn" disabled={promotionBusy} onClick={confirmStudentPromotion}>{promotionBusy ? 'Promoting…' : 'Confirm & promote students'}</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="panel" style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap',padding:14,marginBottom:14}}>
              <div><span className="eyebrow">OFFICIAL STUDENT RECORDS</span><h3 style={{margin:'4px 0 0'}}>Student Register</h3><p className="form-hint" style={{margin:'4px 0 0'}}>Expand when you need to register, search or manage student records.</p></div>
              <button type="button" className="secondary-btn" aria-expanded={studentRegisterExpanded} onClick={() => setStudentRegisterExpanded(value => !value)}><ChevronDown size={16} style={{transform:studentRegisterExpanded?'rotate(180deg)':'rotate(0deg)',transition:'transform .2s'}} /> {studentRegisterExpanded ? 'Collapse Register' : 'Expand Register'}</button>
            </div>
            {studentRegisterExpanded && <div className="students-layout">
              <form className="panel form-panel" onSubmit={editingStudentId ? saveStudentEdit : saveStudent}>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">{editingStudentId ? 'UPDATE STUDENT' : 'NEW ADMISSION'}</span>
                    <h3>{editingStudentId ? 'Edit student information' : 'Register student'}</h3>
                  </div>
                  {editingStudentId ? <button type="button" className="delete-btn" onClick={cancelStudentEdit} title="Cancel edit"><X size={15} /></button> : <Plus />}
                </div>
                {!editingStudentId && <div className="admission-auto-note">
                  <b>Admission / Registration Number</b>
                  <span>Generated automatically after selecting the student's section and saving the registration.</span>
                  <small>Primary: HAP · Junior Secondary: HAJ · Senior Secondary: HAS</small>
                </div>}
                <Field label="Student full name">
                  <input
                    required
                    maxLength={120}
                    value={studentForm.fullName}
                    onChange={e =>
                      setStudentForm({
                        ...studentForm,
                        fullName: e.target.value,
                      })
                    }
                    placeholder="Enter full name"
                  />
                </Field>
                <div className="form-two">
                  <Field label="Class">
                    <select
                      value={studentForm.className}
                      onChange={e =>
                        setStudentForm({
                          ...studentForm,
                          className: e.target.value,
                        })
                      }
                    >
                      {studentClassOptions.map(c => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Gender">
                    <select
                      value={studentForm.gender}
                      onChange={e =>
                        setStudentForm({
                          ...studentForm,
                          gender: e.target.value,
                        })
                      }
                    >
                      <option>Male</option>
                      <option>Female</option>
                    </select>
                  </Field>
                </div>
                <Field label="Parent / guardian">
                  <input
                    maxLength={120}
                    value={studentForm.guardian}
                    onChange={e =>
                      setStudentForm({
                        ...studentForm,
                        guardian: e.target.value,
                      })
                    }
                    placeholder="Guardian’s name"
                  />
                </Field>
                <div className="form-two">
                  <Field label="Date of birth">
                    <input type="date" value={studentForm.dateOfBirth} onChange={e => setStudentForm({ ...studentForm, dateOfBirth: e.target.value })} />
                  </Field>
                  <Field label="Guardian phone">
                    <input
                      type="tel"
                      inputMode="tel"
                      maxLength={30}
                      autoComplete="tel"
                      value={studentForm.phone}
                      onChange={e => setStudentForm({ ...studentForm, phone: e.target.value })}
                      placeholder="080…"
                    />
                  </Field>
                </div>
                <Field label="Home address">
                  <textarea rows={2} value={studentForm.homeAddress} onChange={e => setStudentForm({ ...studentForm, homeAddress: e.target.value })} placeholder="Enter the student's home address" />
                </Field>
                <button className="primary-btn full-btn" disabled={busy}>
                  {busy ? 'Saving…' : editingStudentId ? 'Update student details' : 'Save student record'}{' '}
                  <ArrowUpRight size={16} />
                </button>
                {editingStudentId && <button type="button" className="secondary-btn full-btn" onClick={cancelStudentEdit}>Cancel editing</button>}
              </form>
              <div className="panel table-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">OFFICIAL RECORDS</span>
                    <h3>{showArchivedStudents ? 'Archived students' : 'Active students'}</h3>
                    <div className="student-actions">
                      <button type="button" className={showArchivedStudents ? 'edit-btn' : 'secondary-btn'} onClick={() => setShowArchivedStudents(false)}>Active</button>
                      <button type="button" className={showArchivedStudents ? 'secondary-btn' : 'edit-btn'} onClick={() => setShowArchivedStudents(true)}><Archive size={14} /> Archive ({archivedStudents.length})</button>
                    </div>
                  </div>
                  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
                    <button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Class',value:r=>r.className},{label:'Gender',value:r=>r.gender},{label:'Guardian',value:r=>r.guardian},{label:'Phone',value:r=>r.phone},{label:'Date of Birth',value:r=>r.dateOfBirth},{label:'Home Address',value:r=>r.homeAddress},{label:'Status',value:r=>r.archivedAt?'Archived':'Active'}]; exportRowsCsv(showArchivedStudents?'Archived Students':'Student Register',showArchivedStudents?'archived-students':'student-register',filteredStudents,cols); flash('Student records exported.'); } catch(err) { fail(err); } }} disabled={!filteredStudents.length}>Export Excel</button>
                    <button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Class',value:r=>r.className},{label:'Gender',value:r=>r.gender},{label:'Guardian',value:r=>r.guardian},{label:'Phone',value:r=>r.phone},{label:'Date of Birth',value:r=>r.dateOfBirth},{label:'Home Address',value:r=>r.homeAddress},{label:'Status',value:r=>r.archivedAt?'Archived':'Active'}]; const criteria = [studentRegisterClass ? 'Class: '+studentRegisterClass : '', query ? 'Search: '+query : ''].filter(Boolean).join(' · ') || 'All matching records'; printRowsPdf(showArchivedStudents?'Archived Students':'Student Register',filteredStudents,cols,criteria); } catch(err) { fail(err); } }} disabled={!filteredStudents.length}>Print / Save PDF</button>
                  </div>
                  <div className="search-box">
                    <Search size={15} />
                    <input
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                      placeholder={showArchivedStudents ? 'Search archived students' : 'Search active students'}
                    />
                  </div>
                  <div className="student-register-filters" style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginTop:10}}>
                    <select aria-label="Filter students by class" value={studentRegisterClass} onChange={event => setStudentRegisterClass(event.target.value)}>
                      <option value="">All classes</option>
                      {studentClassOptions.map(className => <option key={className} value={className}>{className}</option>)}
                    </select>
                    {(query || studentRegisterClass) && <button type="button" className="quiet-btn" onClick={() => { setQuery(''); setStudentRegisterClass(''); }}>Clear filters</button>}
                    <span className="form-hint">Showing {filteredStudents.length} of {(showArchivedStudents ? archivedStudents : students).filter(s => !admissionOfficerRoles.includes(role || '') || admissionSectionForClassName(s.className) === admissionSectionForRole(role)).length} {showArchivedStudents ? 'archived' : 'active'} students</span>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>STUDENT</th>
                        <th>ADMISSION NO.</th>
                        <th>CLASS</th>
                        <th>GENDER</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStudents.map(s => (
                        <tr key={s.id}>
                          <td>
                            <div className="student-cell">
                              <div className="student-avatar">
                                {s.fullName.slice(0, 1).toUpperCase()}
                              </div>
                              <div>
                                <b>{s.fullName}</b>
                                <small>
                                  {s.guardian || 'Guardian not added'}
                                </small>
                              </div>
                            </div>
                          </td>
                          <td>{s.admissionNo}</td>
                          <td>
                            <span className="class-tag">{s.className}</span>
                          </td>
                          <td>{s.gender}</td>
                          <td>
                            <div className="student-actions">
                              {showArchivedStudents ? (
                                <>
                                  <button type="button" className="secondary-btn" onClick={() => openStudentProfile(s)} title="View student profile">View profile</button>
                                  <button type="button" className="edit-btn" onClick={() => restoreStudent(s)} title="Restore student"><RotateCcw size={14} /> Restore</button>
                                </>
                              ) : (
                                <>
                                  <button type="button" className="secondary-btn" onClick={() => openStudentProfile(s)} title="View student profile">View profile</button>
                                  <button type="button" className="edit-btn" onClick={() => startStudentEdit(s)} title="Edit student information">Edit</button>
                                  <button type="button" className="delete-btn" onClick={() => removeStudent(s)} title="Move student to archive"><Archive size={15} /></button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredStudents.length === 0 && (
                        <tr>
                          <td colSpan={5} className="empty-cell">
                            {showArchivedStudents ? 'No archived students found.' : 'No students found. Register your first learner to get started.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>}
            {profileStudent && (
              <div className="student-profile-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setProfileStudent(null); }}>
                <section className="student-profile-modal" role="dialog" aria-modal="true" aria-label="Student profile">
                  <div className="student-profile-heading">
                    <div><span className="eyebrow">STUDENT RECORD</span><h2>Student profile</h2></div>
                    <button type="button" className="quiet-btn" onClick={() => setProfileStudent(null)}><X size={17} /> Close</button>
                  </div>
                  <div className="student-profile-identity">
                    <div className="student-avatar attendance-large-avatar">{profileStudent.fullName.slice(0, 1).toUpperCase()}</div>
                    <div><h3>{profileStudent.fullName}</h3><p>{profileStudent.admissionNo} · {profileStudent.className}</p></div>
                  </div>
                  <div className="student-profile-details">
                    <div><span>Gender</span><b>{profileStudent.gender || 'Not provided'}</b></div>
                    <div><span>Date of birth</span><b>{profileStudent.dateOfBirth ? new Date(profileStudent.dateOfBirth + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Not provided'}</b></div>
                    <div><span>Parent / guardian</span><b>{profileStudent.guardian || 'Not provided'}</b></div>
                    <div><span>Guardian phone</span><b>{profileStudent.phone || 'Not provided'}</b></div>
                    <div className="student-profile-address"><span>Home address</span><b>{profileStudent.homeAddress || 'Not provided'}</b></div>
                  </div>
                  <div className="student-profile-section">
                    <h3>Academic results</h3>
                    {results.filter(result => result.studentId === profileStudent.id).length ? (
                      <div className="student-profile-results">
                        {results.filter(result => result.studentId === profileStudent.id).map(result => (
                          <div key={result.id}><b>{result.subject}</b><span>{result.session} · {result.term}</span><strong>{result.total}/100</strong></div>
                        ))}
                      </div>
                    ) : <p className="form-hint">No examination results are recorded for this student yet.</p>}
                  </div>
                  <div className="student-profile-section">
                    <h3>Attendance history</h3>
                    {profileLoading ? <p className="form-hint">Loading attendance history…</p> : profileAttendance ? (
                      <>
                        <div className="student-profile-attendance-stats">
                          <span><b>{profileAttendance.present || 0}</b> Present</span>
                          <span><b>{profileAttendance.absent || 0}</b> Absent</span>
                          <span><b>{profileAttendance.late || 0}</b> Late</span>
                          <span><b>{profileAttendance.attendanceRate || 0}%</b> Attendance rate</span>
                        </div>
                        <div className="student-profile-attendance-list">
                          {(profileAttendance.records || []).length ? profileAttendance.records.map((record: any) => (
                            <div key={record.date}>
                              <span>{new Date(record.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
                              <b className={'history-status ' + String(record.status).toLowerCase()}>{record.status}</b>
                            </div>
                          )) : <p className="form-hint">No attendance history recorded.</p>}
                        </div>
                      </>
                    ) : <p className="form-hint">Attendance history could not be loaded.</p>}
                  </div>
                  <div className="student-profile-section">
                    <h3>Class promotion history</h3>
                    {profileLoading ? <p className="form-hint">Loading class history…</p> : profileClassHistory.length ? (
                      <div className="student-profile-results">
                        {profileClassHistory.map((record: any) => (
                          <div key={record.id}><b>{record.previousClass} → {record.newClass}</b><span>{new Date(record.promotedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span><strong>Promoted</strong></div>
                        ))}
                      </div>
                    ) : <p className="form-hint">No class promotion has been recorded for this student yet.</p>}
                  </div>
                  <p className="history-footnote">Previous class movements are recorded whenever a student is promoted using this tool. The class shown above is the student's current class.</p>
                </section>
              </div>
            )}
          </section>
        )}
        {tab === 'attendance' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">DAILY CLASS RECORD</span>
                <h2>Attendance register</h2>
                <p>Every learner starts as Not Marked. Choose Present, Absent or Late before saving.</p>
              </div>
              <span className="count-pill">DAILY ATTENDANCE</span>
            </div>
            <div className="panel attendance-panel">
              <div className="attendance-controls">
                <Field label="Attendance date">
                  <input
                    type="date"
                    value={attendanceDate}
                    onChange={e => setAttendanceDate(e.target.value)}
                  />
                </Field>
                <Field label="Select class">
                  <select
                    value={attendanceClass}
                    onChange={e => setAttendanceClass(e.target.value)}
                    disabled={role === 'teacher' && attendanceClasses.length === 0}
                  >
                    {attendanceClasses.length === 0 && <option value="">No class assigned</option>}
                    {attendanceClasses.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <div className="attendance-totals">
                  <span className="present-total">{presentCount} Present</span>
                  <span className="absent-total">{absentCount} Absent</span>
                  <span className="late-total">
                    {attendance.filter(a => a.status === 'Late').length} Late
                  </span>
                  <span className="late-total">{unmarkedCount} Not Marked</span>
                </div>
              </div>
              <div className="attendance-heading">
                <div>
                  <h3>{attendanceClass ? attendanceClass + ' class list' : 'No class assigned'}</h3>
                  <p>
                    {new Date(attendanceDate + 'T12:00:00').toLocaleDateString(
                      'en-GB',
                      {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      }
                    )}{' '}
                    · {attendance.length} learners
                  </p>
                </div>
                <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                  <button type="button" className="quiet-btn" onClick={() => { try { exportRowsCsv('Attendance Register', 'attendance-register', attendance, [{label:'Date',value:() => attendanceDate},{label:'Class',value:() => attendanceClass},{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Status',value:r=>r.status}]); flash('Attendance register exported.'); } catch(err) { fail(err); } }} disabled={!attendance.length}>Export Excel</button>
                  <button type="button" className="quiet-btn" onClick={() => { try { printRowsPdf('Attendance Register', attendance, [{label:'Date',value:() => attendanceDate},{label:'Class',value:() => attendanceClass},{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Status',value:r=>r.status}], attendanceDate + ' · ' + attendanceClass); } catch(err) { fail(err); } }} disabled={!attendance.length}>Print / Save PDF</button>
                </div>
                <button
                  className="primary-btn"
                  onClick={saveAttendance}
                  disabled={busy || attendance.length === 0 || unmarkedCount > 0 || (role === 'teacher' && !attendanceClasses.includes(attendanceClass))}
                >
                  {busy ? 'Saving…' : 'Save attendance'} <Check size={16} />
                </button>
                </div>
              </div>
              <div className="attendance-stepper">
                <div className="attendance-stepper-top">
                  <span className="eyebrow">STUDENT {attendance.length ? attendanceStep + 1 : 0} OF {attendance.length}</span>
                  <span className="attendance-progress-label">{attendance.filter(entry => entry.status !== 'Not Marked').length} marked</span>
                </div>
                <div className="attendance-progress-track">
                  <div style={{ width: (attendance.length ? (attendance.filter(entry => entry.status !== 'Not Marked').length / attendance.length) * 100 : 0) + '%' }} />
                </div>
                {currentAttendanceEntry ? (
                  <div className="attendance-student-card">
                    <div className="attendance-student-number">{String(attendanceStep + 1).padStart(2, '0')}</div>
                    <div className="student-avatar attendance-large-avatar">{currentAttendanceEntry.fullName.slice(0, 1).toUpperCase()}</div>
                    <div className="attendance-student-identity">
                      <span className="eyebrow">STUDENT NAME</span>
                      <h3>{currentAttendanceEntry.fullName}</h3>
                      <p>{currentAttendanceEntry.admissionNo}</p>
                    </div>
                    <div className="attendance-mark-actions">
                      <button
                        type="button"
                        className={'attendance-mark-btn present-mark' + (currentAttendanceEntry.status === 'Present' ? ' selected' : '')}
                        onClick={() => setStatus(currentAttendanceEntry.studentId, 'Present')}
                      >
                        <Check size={18} /> Present
                      </button>
                      <button
                        type="button"
                        className={'attendance-mark-btn absent-mark' + (currentAttendanceEntry.status === 'Absent' ? ' selected' : '')}
                        onClick={() => setStatus(currentAttendanceEntry.studentId, 'Absent')}
                      >
                        <X size={18} /> Absent
                      </button>
                    </div>
                    <div className="attendance-stepper-navigation">
                      <button type="button" className="quiet-btn" onClick={() => setAttendanceStep(index => Math.max(0, index - 1))} disabled={attendanceStep === 0}>
                        Previous
                      </button>
                      {currentAttendanceEntry.status !== 'Not Marked' && attendanceStep < attendance.length - 1 && (
                        <button type="button" className="primary-btn" onClick={() => setAttendanceStep(index => Math.min(attendance.length - 1, index + 1))}>
                          Next <ArrowUpRight size={16} />
                        </button>
                      )}
                      {currentAttendanceEntry.status !== 'Not Marked' && attendanceStep === attendance.length - 1 && (
                        <span className="attendance-finished"><Check size={15} /> Class list completed</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="empty-state">
                    <Users size={27} />
                    <b>{attendanceClass ? 'No learners in ' + attendanceClass : 'Attendance is unavailable'}</b>
                    <p>Register students in this class before taking attendance.</p>
                    <button className="quiet-btn" onClick={() => setTab('students')}>Go to student register <ArrowUpRight size={15} /></button>
                  </div>
                )}
                <div className="attendance-list-toggle">
                  <button type="button" className="quiet-btn" onClick={() => setShowFullAttendanceList(value => !value)}>
                    {showFullAttendanceList ? 'Hide full class list' : 'View full class list'}
                  </button>
                </div>
                {showFullAttendanceList && (
                  <div className="attendance-list attendance-full-list">
                    {attendance.map((entry, i) => (
                      <div className="attendance-row" key={entry.studentId}>
                        <span className="row-number">{String(i + 1).padStart(2, '0')}</span>
                        <div className="student-avatar">{entry.fullName.slice(0, 1).toUpperCase()}</div>
                        <div className="attendance-name">
                          <b>{entry.fullName}</b>
                          <small>{entry.admissionNo}</small>
                        </div>
                        <div className="status-options">
                          {(['Not Marked', 'Present', 'Absent', 'Late'] as const).map(status => (
                            <button
                              key={status}
                              className={'status-btn ' + status.toLowerCase() + (entry.status === status ? ' selected' : '')}
                              onClick={() => setStatus(entry.studentId, status)}
                            >
                              {entry.status === status && <Check size={13} />}{' '}{status}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {role === 'owner' && (
              <div className="panel legacy-attendance-panel">
                <div className="attendance-history-heading">
                  <div>
                    <span className="eyebrow">OLD DATABASE RECOVERY</span>
                    <h3>Copy previous attendance into Supabase</h3>
                    <p>Find attendance saved in the previous AppDeploy database and copy it into the new school records.</p>
                  </div>
                  <span className="history-count">OWNER ONLY</span>
                </div>
                <div className="legacy-attendance-controls">
                  <Field label="From date">
                    <input type="date" value={legacyAttendanceFrom} onChange={e => setLegacyAttendanceFrom(e.target.value)} />
                  </Field>
                  <Field label="To date">
                    <input type="date" value={legacyAttendanceTo} onChange={e => setLegacyAttendanceTo(e.target.value)} />
                  </Field>
                  <Field label="Class">
                    <select value={legacyAttendanceClass} onChange={e => setLegacyAttendanceClass(e.target.value)}>
                      <option value="all">All classes</option>
                      {classList.map(className => <option key={className} value={className}>{className}</option>)}
                    </select>
                  </Field>
                  <button type="button" className="primary-btn" onClick={migrateLegacyAttendance} disabled={legacyAttendanceBusy}>
                    {legacyAttendanceBusy ? 'Checking and copying…' : 'Find and copy old records'} <ArrowUpRight size={16} />
                  </button>
                </div>
                <p className="legacy-attendance-note">Choose up to 31 days at a time. You can repeat this month by month. The operation copies records only: it does not delete old data or replace attendance already saved in Supabase.</p>
                {legacyAttendanceResult && (
                  <div className="legacy-attendance-result">
                    <b>Migration summary · {legacyAttendanceResult.range?.fromDate} to {legacyAttendanceResult.range?.toDate}</b>
                    <div className="legacy-attendance-stats">
                      <span><strong>{legacyAttendanceResult.scannedTables ?? 0}</strong><small>Tables checked</small></span>
                      <span><strong>{legacyAttendanceResult.recordsFound ?? 0}</strong><small>Old sheets found</small></span>
                      <span><strong>{legacyAttendanceResult.imported ?? 0}</strong><small>Copied to Supabase</small></span>
                      <span><strong>{legacyAttendanceResult.alreadyPresent ?? 0}</strong><small>Already existed / skipped</small></span>
                      <span><strong>{legacyAttendanceResult.unmatchedEntries ?? 0}</strong><small>Names not matched to current students</small></span>
                    </div>
                    {legacyAttendanceResult.scanWarnings?.length > 0 && (
                      <p className="legacy-attendance-warning">Some old attendance tables could not be checked. The scan reported {legacyAttendanceResult.scanWarnings.length} warning(s).</p>
                    )}
                    <p>{legacyAttendanceResult.note}</p>
                  </div>
                )}
              </div>
            )}
            <div className="panel attendance-student-search-panel">
              <div className="attendance-history-heading">
                <div>
                  <span className="eyebrow">INDIVIDUAL LEARNER REPORT</span>
                  <h3>Search student attendance</h3>
                  <p>Find one learner and see their attendance totals for any date range.</p>
                </div>
                <span className="history-count">STUDENT SEARCH</span>
              </div>
              <div className="attendance-student-search-controls">
                <Field label="Search student by name or admission number">
                  <input value={attendanceStudentSearch} onChange={e => { setAttendanceStudentSearch(e.target.value); setAttendanceStudentId(''); setAttendanceStudentReport(null); }} placeholder="Type student name or admission number…" />
                </Field>
                <Field label="Choose matching student">
                  <select value={attendanceStudentId} onChange={e => { setAttendanceStudentId(e.target.value); setAttendanceStudentReport(null); }}>
                    <option value="">Select student</option>
                    {students
                      .filter(student => attendanceClasses.includes(student.className))
                      .filter(student => !attendanceStudentSearch.trim() || (student.fullName + ' ' + student.admissionNo).toLowerCase().includes(attendanceStudentSearch.trim().toLowerCase()))
                      .slice(0, 100)
                      .map(student => <option key={student.id} value={student.id}>{student.fullName} · {student.admissionNo} · {student.className}</option>)}
                  </select>
                </Field>
                <Field label="From date (optional)">
                  <input type="date" value={attendanceStudentFrom} onChange={e => setAttendanceStudentFrom(e.target.value)} />
                </Field>
                <Field label="To date (optional)">
                  <input type="date" value={attendanceStudentTo} onChange={e => setAttendanceStudentTo(e.target.value)} />
                </Field>
                <button type="button" className="primary-btn attendance-student-search-button" onClick={searchStudentAttendance} disabled={attendanceStudentReportLoading || !attendanceStudentId}>
                  {attendanceStudentReportLoading ? 'Searching…' : 'Search attendance'} <Search size={16} />
                </button>
              </div>
              {attendanceStudentReport && (
                <div className="attendance-student-report">
                  <div className="attendance-student-report-heading">
                    <div>
                      <b>{attendanceStudentReport.student?.fullName}</b>
                      <span>{attendanceStudentReport.student?.admissionNo} · {attendanceStudentReport.student?.className}</span>
                      <small>{attendanceStudentReport.range?.fromDate || 'All available dates'} — {attendanceStudentReport.range?.toDate || 'Latest date'}</small>
                    </div>
                    <span className="history-count">{attendanceStudentReport.total || 0} DAYS RECORDED</span>
                  </div>
                  <div className="attendance-student-stats">
                    <div><strong>{attendanceStudentReport.present || 0}</strong><span>Present</span></div>
                    <div><strong>{attendanceStudentReport.absent || 0}</strong><span>Absent</span></div>
                    <div><strong>{attendanceStudentReport.late || 0}</strong><span>Late</span></div>
                    <div><strong>{attendanceStudentReport.attendanceRate || 0}%</strong><span>Attendance rate</span></div>
                  </div>
                  <div className="attendance-date-breakdown">
                    {[
                      { status: 'Present', className: 'present', title: 'Present dates' },
                      { status: 'Absent', className: 'absent', title: 'Absent dates' },
                      { status: 'Late', className: 'late', title: 'Late dates' },
                    ].map(group => {
                      const dates = (attendanceStudentReport.records || [])
                        .filter((record: any) => record.status === group.status)
                        .map((record: any) => record.date);
                      return (
                        <section className={`attendance-date-group ${group.className}`} key={group.status}>
                          <div className="attendance-date-group-heading">
                            <b>{group.title}</b>
                            <span>{dates.length}</span>
                          </div>
                          {dates.length ? (
                            <ul>
                              {dates.map((date: string) => (
                                <li key={date}>{new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</li>
                              ))}
                            </ul>
                          ) : <p>No dates recorded.</p>}
                        </section>
                      );
                    })}
                  </div>
                  <p className="history-footnote">Totals and dates include every matching saved attendance record in the selected period.</p>
                </div>
              )}
            </div>
            <div className="panel attendance-history-panel">
              <div className="attendance-history-heading">
                <div>
                  <span className="eyebrow">PAST CLASS RECORDS</span>
                  <h3>Previous attendance</h3>
                  <p>Review saved attendance sheets and open the full learner list for any date.</p>
                </div>
                <span className="history-count">{attendanceHistory.length} RECORDS</span>
              </div>
              <div className="history-filters">
                <Field label="Class">
                  <select value={attendanceHistoryClass} onChange={e => setAttendanceHistoryClass(e.target.value)}>
                    <option value="all">All assigned classes</option>
                    {attendanceClasses.map(className => <option key={className} value={className}>{className}</option>)}
                  </select>
                </Field>
                <Field label="From date">
                  <input type="date" value={attendanceHistoryFrom} onChange={e => setAttendanceHistoryFrom(e.target.value)} />
                </Field>
                <Field label="To date">
                  <input type="date" value={attendanceHistoryTo} onChange={e => setAttendanceHistoryTo(e.target.value)} />
                </Field>
              </div>
              <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:12}}>
                <button type="button" className="quiet-btn" onClick={() => { try { const rows=attendanceHistory.flatMap(record=>(record.entries||[]).map(entry=>({...entry,date:record.date,className:record.className}))); const cols: ExportColumn[] = [{label:'Date',value:r=>r.date},{label:'Class',value:r=>r.className},{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Status',value:r=>r.status}]; exportRowsCsv('Attendance History','attendance-history',rows,cols); flash('Attendance history exported.'); } catch(err) { fail(err); } }} disabled={!attendanceHistory.length || attendanceHistoryLoading}>Export Excel</button>
                <button type="button" className="quiet-btn" onClick={() => { try { const rows=attendanceHistory.flatMap(record=>(record.entries||[]).map(entry=>({...entry,date:record.date,className:record.className}))); const cols: ExportColumn[] = [{label:'Date',value:r=>r.date},{label:'Class',value:r=>r.className},{label:'Student',value:r=>r.fullName},{label:'Admission No.',value:r=>r.admissionNo},{label:'Status',value:r=>r.status}]; printRowsPdf('Attendance History',rows,cols,'Class filter: '+attendanceHistoryClass+' · '+(attendanceHistoryFrom||'Start')+' to '+(attendanceHistoryTo||'Present')); } catch(err) { fail(err); } }} disabled={!attendanceHistory.length || attendanceHistoryLoading}>Print / Save PDF</button>
              </div>
              {attendanceHistoryLoading ? (
                <div className="history-empty">Loading previous attendance…</div>
              ) : attendanceHistory.length === 0 ? (
                <div className="history-empty">
                  <CalendarCheck size={24} />
                  <b>No saved attendance found</b>
                  <span>Records will appear here after attendance has been saved for a class and date.</span>
                </div>
              ) : (
                <div className="history-table-wrap">
                  <table className="history-table">
                    <thead>
                      <tr>
                        <th>DATE</th>
                        <th>CLASS</th>
                        <th>PRESENT</th>
                        <th>ABSENT</th>
                        <th>LATE</th>
                        <th>LEARNERS</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendanceHistory.map(record => {
                        const entries = record.entries || [];
                        const present = entries.filter(entry => entry.status === 'Present').length;
                        const absent = entries.filter(entry => entry.status === 'Absent').length;
                        const late = entries.filter(entry => entry.status === 'Late').length;
                        return (
                          <tr key={record.className + '-' + record.date}>
                            <td>{new Date(record.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                            <td><span className="class-tag">{record.className}</span></td>
                            <td><span className="history-status present">{present}</span></td>
                            <td><span className="history-status absent">{absent}</span></td>
                            <td><span className="history-status late">{late}</span></td>
                            <td>{entries.length}</td>
                            <td><button className="history-view-btn" type="button" onClick={() => setSelectedAttendanceHistory(record)}>View list</button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {selectedAttendanceHistory && (
                <div className="history-detail">
                  <div className="history-detail-heading">
                    <div>
                      <b>{selectedAttendanceHistory.className} · Attendance detail</b>
                      <span>{new Date(selectedAttendanceHistory.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                    </div>
                    <button type="button" className="quiet-btn" onClick={() => setSelectedAttendanceHistory(null)}>Close</button>
                  </div>
                  <div className="history-detail-list">
                    {selectedAttendanceHistory.entries.map((entry, index) => (
                      <div className="history-detail-row" key={entry.studentId || entry.admissionNo || index}>
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <div><b>{entry.fullName}</b><small>{entry.admissionNo}</small></div>
                        <strong className={'history-status ' + entry.status.toLowerCase()}>{entry.status}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="history-footnote">Showing up to the latest 120 saved attendance sheets available to your account.</p>
            </div>
          </section>
        )}
        {tab === 'results' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">ASSESSMENT & PERFORMANCE</span>
                <h2>Results and scores</h2>
                <p>Record continuous assessment and examination marks.</p>
              </div>
              <span className="count-pill">{results.length} ENTRIES</span>
            </div>
            <div className="results-layout">
              <form className="panel form-panel" onSubmit={saveResult}>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">ASSESSMENT ENTRY</span>
                    <h3>{editingResultId ? 'Edit assessment marks' : 'Enter student score'}</h3>
                  </div>
                  <FileSpreadsheet />
                </div>
                <Field label="Student">
                  <select
                    required
                    value={resultForm.studentId}
                    onChange={e => setResultForm({ ...resultForm, studentId: e.target.value })}
                    disabled={busy}
                  >
                    <option value="">Choose student</option>
                    {students.map(s => (
                      <option value={s.id} key={s.id}>
                        {s.fullName} · {s.className}
                      </option>
                    ))}
                  </select>
                </Field>
                {!editingResultId && resultForm.studentId && (
                  <div className="result-step-progress">
                    <div className="result-step-copy">
                      <b>Student {students.findIndex(s => s.id === resultForm.studentId) + 1} of {students.length}</b>
                      <span>{students.findIndex(s => s.id === resultForm.studentId) === students.length - 1 ? 'Last student' : 'Save this score to continue to the next student'}</span>
                    </div>
                    <div className="result-step-track"><span style={{ width: (((students.findIndex(s => s.id === resultForm.studentId) + 1) / Math.max(students.length, 1)) * 100) + '%' }} /></div>
                  </div>
                )}
                <Field label="Subject">
                  {role === 'teacher' ? (
                    <select required value={resultForm.subject} onChange={e => setResultForm({ ...resultForm, subject: e.target.value })}>
                      <option value="">Choose assigned subject</option>
                      {[...new Set(assignments.filter(a => a.kind === 'subject' && (!selectedStudent || a.className === selectedStudent.className)).map(a => a.subject))].map(subject => <option key={subject} value={subject}>{subject}</option>)}
                    </select>
                  ) : (
                    <input required value={resultForm.subject} onChange={e => setResultForm({ ...resultForm, subject: e.target.value })} placeholder="e.g. Mathematics" />
                  )}
                </Field>
                <Field label="Term">
                  <select
                    required
                    value={resultForm.term}
                    onChange={e => setResultForm({ ...resultForm, term: e.target.value })}
                  >
                    <option value="1st Term">1st Term</option>
                    <option value="2nd Term">2nd Term</option>
                    <option value="3rd Term">3rd Term</option>
                  </select>
                </Field>
                <Field label="Academic session">
                  <input
                    required
                    value={resultForm.session}
                    onChange={e =>
                      setResultForm({ ...resultForm, session: e.target.value })
                    }
                  />
                </Field>
                <div className="form-three">
                  <Field label="CA 1">
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={resultForm.ca1}
                      onChange={e =>
                        setResultForm({ ...resultForm, ca1: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="CA 2">
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={resultForm.ca2}
                      onChange={e =>
                        setResultForm({ ...resultForm, ca2: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Exam">
                    <input
                      type="number"
                      min="0"
                      max="60"
                      value={resultForm.exam}
                      onChange={e =>
                        setResultForm({ ...resultForm, exam: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <div className="score-total">
                  <span>Calculated total</span>
                  <b>
                    {totalScore}
                    <small> / 100</small>
                  </b>
                </div>
                <button
                  className="primary-btn full-btn"
                  disabled={busy || !students.length || !resultForm.studentId}
                  data-advance={!editingResultId ? 'true' : 'false'}
                >
                  {busy ? 'Saving…' : editingResultId ? 'Update assessment marks' : students.findIndex(s => s.id === resultForm.studentId) === students.length - 1 ? 'Save final score' : 'Save & Next student'}{' '}
                  <ArrowUpRight size={16} />
                </button>
                {editingResultId && <button type="button" className="quiet-btn full-btn" onClick={() => { setEditingResultId(null); setResultForm({ studentId: '', subject: '', session: '2026/2027', term: '1st Term', ca1: '0', ca2: '0', exam: '0' }); }}>Cancel editing</button>}
              </form>
              <div className="panel table-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">RECENT ASSESSMENTS</span>
                    <h3>Recorded scores</h3>
                  </div>
                  <div className="score-list-controls" aria-label="Adjust recorded scores list size">
                    <button type="button" className={scoreListSize === 'compact' ? 'quiet-btn active-size' : 'quiet-btn'} onClick={() => setScoreListSize('compact')}>Compact</button>
                    <button type="button" className={scoreListSize === 'normal' ? 'quiet-btn active-size' : 'quiet-btn'} onClick={() => setScoreListSize('normal')}>Medium</button>
                    <button type="button" className={scoreListSize === 'full' ? 'quiet-btn active-size' : 'quiet-btn'} onClick={() => setScoreListSize('full')}>Expand All</button>
                  </div>
                  <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12,alignItems:'end'}}>
                    <Field label="Academic session">
                      <select value={resultExportSession} onChange={e => setResultExportSession(e.target.value)}>
                        <option value="">All sessions</option>
                        {[...new Set(results.map(r => r.session).filter(Boolean))].sort().map(session => <option key={session} value={session}>{session}</option>)}
                      </select>
                    </Field>
                    <Field label="Term">
                      <select value={resultExportTerm} onChange={e => setResultExportTerm(e.target.value)}>
                        <option value="">All terms</option>
                        {[...new Set(results.map(r => r.term || '1st Term'))].map(term => <option key={term} value={term}>{term}</option>)}
                      </select>
                    </Field>
                    <Field label="Class">
                      <select value={resultExportClass} onChange={e => setResultExportClass(e.target.value)}>
                        <option value="">All classes</option>
                        {[...new Set(results.map(r => r.className).filter(Boolean))].sort().map(className => <option key={className} value={className}>{className}</option>)}
                      </select>
                    </Field>
                    <button type="button" className="quiet-btn" onClick={() => { setResultExportSession(''); setResultExportTerm(''); setResultExportClass(''); }}>Clear filters</button>
                  </div>
                  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                    <button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.studentName},{label:'Admission No.',value:r=>students.find(st=>st.id===r.studentId)?.admissionNo || ''},{label:'Class',value:r=>r.className},{label:'Subject',value:r=>r.subject},{label:'Session',value:r=>r.session},{label:'Term',value:r=>r.term || '1st Term'},{label:'CA1',value:r=>r.ca1},{label:'CA2',value:r=>r.ca2},{label:'Exam',value:r=>r.exam},{label:'Total',value:r=>r.total}]; exportRowsCsv('Results and Scores','results-scores',filteredResultRows,cols); flash('Filtered results exported.'); } catch(err) { fail(err); } }} disabled={!filteredResultRows.length}>Export Excel</button>
                    <button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.studentName},{label:'Admission No.',value:r=>students.find(st=>st.id===r.studentId)?.admissionNo || ''},{label:'Class',value:r=>r.className},{label:'Subject',value:r=>r.subject},{label:'Session',value:r=>r.session},{label:'Term',value:r=>r.term || '1st Term'},{label:'CA1',value:r=>r.ca1},{label:'CA2',value:r=>r.ca2},{label:'Exam',value:r=>r.exam},{label:'Total',value:r=>r.total}]; printRowsPdf('Results and Scores',filteredResultRows,cols,filteredResultRows.length+' score records · '+[resultExportSession,resultExportTerm,resultExportClass].filter(Boolean).join(' · ')); } catch(err) { fail(err); } }} disabled={!filteredResultRows.length}>Print / Save PDF</button>
                  </div>
                  <span className="count-pill">{filteredResultRows.length} OF {results.length} SCORES</span>
                </div>
                <div className={'table-wrap results-table-scroll results-table-scroll-' + scoreListSize}>
                  <table>
                    <thead>
                      <tr>
                        <th>STUDENT</th>
                        <th>SUBJECT</th>
                        <th>SESSION</th>
                        <th>TERM</th>
                        <th>CA 1</th>
                        <th>CA 2</th>
                        <th>EXAM</th>
                        <th>TOTAL</th>
                        {([...globalSchoolManagers, ...sectionLeadershipRoles, ...examOfficerRoles].includes(role || '')) && <th>ACTION</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredResultRows.map(r => (
                        <tr key={r.id}>
                          <td>
                            <b>{r.studentName}</b>
                            <small className="table-sub">{r.className}</small>
                          </td>
                          <td>{r.subject}</td>
                          <td>{r.session}</td>
                          <td>{r.term || '1st Term'}</td>
                          <td>{r.ca1}</td>
                          <td>{r.ca2}</td>
                          <td>{r.exam}</td>
                          <td>
                            <b className="score-value">{r.total}</b>
                          </td>
                          {([...globalSchoolManagers, ...sectionLeadershipRoles, ...examOfficerRoles].includes(role || '')) && <td><button type="button" className="quiet-btn" onClick={() => { setEditingResultId(r.id); setResultForm({ studentId: r.studentId, subject: r.subject, session: r.session, term: r.term || '1st Term', ca1: String(r.ca1), ca2: String(r.ca2), exam: String(r.exam) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit marks</button></td>}
                        </tr>
                      ))}
                      {filteredResultRows.length === 0 && (
                        <tr>
                          <td colSpan={([...globalSchoolManagers, ...sectionLeadershipRoles, ...examOfficerRoles].includes(role || '')) ? 9 : 8} className="empty-cell">
                            No scores have been recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <div className="panel table-panel report-builder">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">ACADEMIC SUMMARY</span>
                  <h3>Student report sheet</h3>
                  <p>Select a learner, academic session and term to prepare a printable report.</p>
                </div>
                <button type="button" className="primary-btn" onClick={printReport} disabled={!reportStudent || !reportRows.length}>
                  <Download size={15} /> Print / Save PDF
                </button>
              </div>
              <div className="report-controls">
                <Field label="Student">
                  <select value={reportStudentId} onChange={e => setReportStudentId(e.target.value)}>
                    <option value="">Choose student</option>
                    {students.map(s => <option key={s.id} value={s.id}>{s.fullName} · {s.className}</option>)}
                  </select>
                </Field>
                <Field label="Academic session">
                  <input value={reportSession} onChange={e => setReportSession(e.target.value)} />
                </Field>
                <Field label="Term">
                  <select value={reportTerm} onChange={e => setReportTerm(e.target.value)}>
                    <option value="1st Term">1st Term</option>
                    <option value="2nd Term">2nd Term</option>
                    <option value="3rd Term">3rd Term</option>
                  </select>
                </Field>
              </div>
              {reportStudent && reportRows.length > 0 && (
                <div className="report-sheet" id="print-report">
                  <div className="report-school-heading">
                    <img className="report-school-logo" src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal School crest" />
                    <div>
                      <h2>HIDAYATUL ADFAL</h2>
                      <p>{reportSectionNameForClass(reportStudent.className)}</p>
                      <p className="report-school-address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p>
                          <p className="report-school-phones">Phone: 07068300450, 08027273980</p>
                      <p>STUDENT ACADEMIC REPORT SHEET</p>
                    </div>
                  </div>
                  <div className="report-student-meta">
                    <span><b>Student:</b> {reportStudent.fullName}</span>
                    <span><b>Admission No:</b> {reportStudent.admissionNo}</span>
                    <span><b>Class:</b> {reportStudent.className}</span>
                    <span><b>Session:</b> {reportSession}</span>
                    <span><b>Term:</b> {reportTerm}</span>
                    <span><b>Number of Students:</b> {students.filter(s => s.className === reportStudent.className).length}</span>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>SUBJECT</th><th>CA 1</th><th>CA 2</th><th>EXAM</th><th>TOTAL</th><th>GRADE</th><th>REMARK</th></tr></thead>
                      <tbody>{reportRows.map(r => <tr key={r.id}><td>{r.subject}</td><td>{r.ca1}</td><td>{r.ca2}</td><td>{r.exam}</td><td>{r.total}</td><td>{gradeFor(r.total)}</td><td>{teacherRemarkFor(r.total)}</td></tr>)}</tbody>
                    </table>
                  </div>
                  <div className="report-summary">
                    <span><b>Total:</b> {reportTotal}</span>
                    <span><b>Average:</b> {reportAverage.toFixed(1)}%</span>
                    <span><b>Position:</b> {reportPosition}{reportPosition ? (reportPosition === 1 ? 'st' : reportPosition === 2 ? 'nd' : reportPosition === 3 ? 'rd' : 'th') : ''}</span>
                    <span><b>Overall Grade:</b> {gradeFor(reportAverage)}</span>
                  </div>
                  <div className="report-remarks">
                    <p><b>Class Teacher's Remark:</b> {teacherRemarkFor(reportAverage)}</p>
                    <p><b>Principal's Remark:</b> {principalRemarkFor(reportAverage)}</p>
                  </div>
                  <div className="report-signatures"><span>Class Teacher's Signature: __________________</span><span>Principal's Signature: __________________</span></div>
                  <ReportVerificationQr studentId={reportStudent.id} session={reportSession} term={reportTerm} />
                </div>
              )}
              {reportStudent && reportRows.length === 0 && <p className="form-hint">No scores found for this student in the selected session.</p>}
            </div>
          </section>
        )}
        {tab === 'classes' && ( <section className="page-content"><div className="section-intro"><div><span className="eyebrow">CLASSROOM ORGANISATION</span><h2>Classes & teacher assignments</h2><p>Create classes and link teachers to their classes or subjects.</p></div></div><div className="team-layout"><form className="panel form-panel" onSubmit={addClass}><h3>Add a class</h3><Field label="Class name"><input required value={newClass} onChange={e=>setNewClass(e.target.value)} placeholder="e.g. JS4 or Primary 7" /></Field><button className="primary-btn full-btn">Add class <Plus size={16}/></button><div className="class-list">{classList.map(c=><span className="class-tag" key={c}>{c}{role === 'owner' && <span className="class-actions"><button type="button" className="quiet-btn" disabled={busy} onClick={() => void renameClass(c)} title={'Rename ' + c}>Rename</button><button type="button" className="delete-btn" disabled={busy} onClick={() => void deleteClass(c)} title={'Delete ' + c}><Trash2 size={14}/></button></span>}</span>)}</div></form><form className="panel form-panel" onSubmit={saveAssignment}><h3>Assign a teacher</h3><Field label="Choose teacher"><select required value={assignmentForm.userId} onChange={e=>{const m=team.find(x=>x.userId===e.target.value);setAssignmentForm({...assignmentForm,userId:e.target.value,email:m?.email||''});}}><option value="">Select a staff member</option>{team.filter(m=>m.role==='teacher').map(m=><option key={m.userId} value={m.userId}>{m.name||m.email} · {m.email}</option>)}</select></Field><Field label="Teacher email"><input type="email" value={assignmentForm.email} onChange={e=>setAssignmentForm({...assignmentForm,email:e.target.value})}/></Field><Field label="Class"><select value={assignmentForm.className} onChange={e=>setAssignmentForm({...assignmentForm,className:e.target.value})}>{classList.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Assignment type"><select value={assignmentForm.kind} onChange={e=>setAssignmentForm({...assignmentForm,kind:e.target.value})}><option value="class">Class teacher</option><option value="subject">Subject teacher</option></select></Field>{assignmentForm.kind==='subject' && <Field label="Subject"><input required value={assignmentForm.subject} onChange={e=>setAssignmentForm({...assignmentForm,subject:e.target.value})}/></Field>}<button className="primary-btn full-btn">Save assignment</button></form></div><div className="panel table-panel"><h3>Current assignments</h3>{assignments.map((x,i)=><div className="assignment-row" key={x.id||i}><span>{x.email||x.userId} — {x.kind==='class'?'Class teacher':'Subject teacher'} — {x.className} {x.subject}</span><button type="button" className="delete-btn" onClick={()=>removeAssignment(x)} title="Remove assignment"><X size={15}/></button></div>)}</div></section> )}
        {tab === 'score-deletion' && scoreDeletionRoles.includes(role || '') && (
          <section className="page-content">
            <div className="section-intro">
              <div><span className="eyebrow">CONTROLLED DATA REMOVAL</span><h2>Score deletion & history</h2><p>Select a student and one subject, review the scores before deletion, then confirm by typing DELETE.</p></div>
              <span className="count-pill">AUTHORIZED ROLES ONLY</span>
            </div>
            <div className="panel form-panel">
              <div className="panel-heading"><div><span className="eyebrow">STEP 1 · SELECT</span><h3>Select score records</h3></div><Trash2 /></div>
              <div className="deletion-grid">
                <Field label="Academic session"><select value={deleteSelection.session} onChange={e=>{setDeleteSelection({...deleteSelection,session:e.target.value,studentId:'',subject:''});setDeletePreviewRows([]);setDeletePreviewReady(false);}}><option value="">Select session</option>{[...new Set(results.map(r=>r.session).filter(Boolean))].sort().reverse().map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
                <Field label="Term"><select value={deleteSelection.term} onChange={e=>{setDeleteSelection({...deleteSelection,term:e.target.value,studentId:'',subject:''});setDeletePreviewRows([]);setDeletePreviewReady(false);}}><option value="">Select term</option>{[...new Set(results.map(r=>r.term).filter(Boolean))].sort().map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
                <Field label="Class"><select value={deleteSelection.className} onChange={e=>{setDeleteSelection({...deleteSelection,className:e.target.value,studentId:'',subject:''});setDeletePreviewRows([]);setDeletePreviewReady(false);}}><option value="">Select class</option>{[...new Set(results.filter(r=>(!deleteSelection.session||r.session===deleteSelection.session)&&(!deleteSelection.term||r.term===deleteSelection.term)).map(r=>r.className).filter(Boolean))].sort().map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
                <Field label="Student"><select value={deleteSelection.studentId} onChange={e=>{setDeleteSelection({...deleteSelection,studentId:e.target.value,subject:''});setDeletePreviewRows([]);setDeletePreviewReady(false);}} disabled={!deleteSelection.className}><option value="">Select student</option>{students.filter(s=>s.className===deleteSelection.className).map(s=><option key={s.id} value={s.id}>{s.fullName} · {s.admissionNo}</option>)}</select></Field>
                <Field label="Subject"><select value={deleteSelection.subject} onChange={e=>{setDeleteSelection({...deleteSelection,subject:e.target.value});setDeletePreviewRows([]);setDeletePreviewReady(false);}} disabled={!deleteSelection.studentId}><option value="">Select subject</option>{[...new Set(results.filter(r=>r.studentId===deleteSelection.studentId&&r.className===deleteSelection.className&&(!deleteSelection.session||r.session===deleteSelection.session)&&(!deleteSelection.term||r.term===deleteSelection.term)).map(r=>r.subject).filter(Boolean))].sort().map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
              </div>
              <button type="button" className="primary-btn" onClick={previewScoreDeletion} disabled={deleteBusy}>{deleteBusy?'Checking…':'Preview matching scores'} <Search size={16}/></button>
              <p className="form-hint">This uses a role-checked Supabase RPC. Records are not deleted directly from the browser.</p>
            </div>
            {deletePreviewReady && <div className="panel table-panel">
              <div className="panel-heading"><div><span className="eyebrow">STEP 2 · REVIEW</span><h3>Preview before deletion</h3><p>{deletePreviewRows.length} matching record(s) found.</p></div></div>
              {deletePreviewRows.some(r=>r.published===true)&&<div className="notice-banner">WARNING: A published result exists. Deleting it will remove this subject from the student's report sheet.</div>}
              {deletePreviewRows.length>0&&<div className="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Subject</th><th>Session</th><th>Term</th><th>CA1</th><th>CA2</th><th>Exam</th><th>Total</th><th>Published</th></tr></thead><tbody>{deletePreviewRows.map(r=><tr key={r.id}><td>{r.student_name}</td><td>{r.class_name}</td><td>{r.subject}</td><td>{r.session}</td><td>{r.term}</td><td>{r.ca1}</td><td>{r.ca2}</td><td>{r.exam}</td><td>{r.total}</td><td>{r.published?'YES':'NO'}</td></tr>)}</tbody></table></div>}
              {deletePreviewRows.length>0&&<div className="form-panel"><Field label="Type DELETE to confirm"><input value={deleteConfirmWord} onChange={e=>setDeleteConfirmWord(e.target.value)} autoComplete="off" placeholder="DELETE"/></Field><button type="button" className="deletion-danger-btn" onClick={deleteSelectedScores} disabled={deleteBusy||deleteConfirmWord.trim()!=='DELETE'}>{deleteBusy?'Deleting…':'Permanently delete selected scores'} <Trash2 size={16}/></button><p className="form-hint">This action is permanent. A complete audit history is stored in the database.</p></div>}
            </div>}
            <div className="panel table-panel">
              <div className="panel-heading"><div><span className="eyebrow">AUDIT LOG</span><h3>Deletion history</h3><p>Review all deleted score records across classes, sessions and terms.</p></div><button type="button" className="primary-btn" onClick={() => loadScoreDeletionHistory(0)} disabled={deleteHistoryLoading}>{deleteHistoryLoading?'Loading…':'Load history'} <RotateCcw size={15}/></button></div>
              <Field label="Search all deletion records"><input value={deleteHistorySearch} onChange={e=>setDeleteHistorySearch(e.target.value)} placeholder="Search student, admission no., class, subject, session, term or staff role/name"/></Field>
              <button type="button" className="quiet-btn" onClick={() => loadScoreDeletionHistory(0)} disabled={deleteHistoryLoading}>Search history</button>
              <div className="fees-grid" style={{ marginTop: 12 }}><Field label="Export from date"><input type="date" value={deleteHistoryExportFrom} onChange={e => setDeleteHistoryExportFrom(e.target.value)} /></Field><Field label="Export to date"><input type="date" value={deleteHistoryExportTo} min={deleteHistoryExportFrom || undefined} onChange={e => setDeleteHistoryExportTo(e.target.value)} /></Field></div>
              <p className="form-hint">The selected date range applies to Excel and PDF exports. Leave both dates empty to export all matching records.</p>
              <div className="action-row" style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:12}}>
                <button type="button" className="quiet-btn" onClick={() => exportScoreDeletionHistory('csv')} disabled={deleteHistoryExporting || deleteHistoryLoading || deleteHistoryTotal===0}>
                  <FileSpreadsheet size={15}/> {deleteHistoryExporting ? 'Preparing export…' : 'Export Excel (CSV)'}
                </button>
                <button type="button" className="quiet-btn" onClick={() => exportScoreDeletionHistory('pdf')} disabled={deleteHistoryExporting || deleteHistoryLoading || deleteHistoryTotal===0}>
                  <Download size={15}/> Print / Save PDF
                </button>
              </div>
              <p className="form-hint">Exports include every record matching the current search, not only the records on the visible page.</p>
              {deleteHistoryTotal>0&&<p className="form-hint">Found {deleteHistoryTotal} matching record(s). Showing page {deleteHistoryPage + 1} of {Math.ceil(deleteHistoryTotal / 50)}.</p>}
              {deleteHistory.length>0&&<div className="table-wrap"><table><thead><tr><th>Date</th><th>Student</th><th>Admission No.</th><th>Class</th><th>Subject</th><th>Session</th><th>Term</th><th>Total</th><th>Deleted By</th><th>Role</th><th>Published</th></tr></thead><tbody>{deleteHistory.map((r,i)=><tr key={r.id||i}><td>{r.deleted_at?new Date(r.deleted_at).toLocaleString():'—'}</td><td>{r.student_name}</td><td>{r.admission_no}</td><td>{r.class_name}</td><td>{r.subject}</td><td>{r.session}</td><td>{r.term}</td><td>{r.total}</td><td>{r.deleted_by_name}</td><td>{r.deleted_role}</td><td>{r.published?'YES':'NO'}</td></tr>)}</tbody></table></div>}
              {deleteHistory.length===0&&!deleteHistoryLoading&&<p className="form-hint">No deletion records found. Select Load history or change your search.</p>}
              {deleteHistoryTotal>50&&<div className="action-row" style={{display:'flex',gap:10,alignItems:'center',marginTop:14}}>
                <button type="button" className="quiet-btn" onClick={() => loadScoreDeletionHistory(Math.max(0,deleteHistoryPage-1))} disabled={deleteHistoryLoading||deleteHistoryPage===0}>Previous</button>
                <button type="button" className="quiet-btn" onClick={() => loadScoreDeletionHistory(deleteHistoryPage+1)} disabled={deleteHistoryLoading||(deleteHistoryPage+1)*50>=deleteHistoryTotal}>Next</button>
              </div>}
            </div>
          </section>
        )}
        {tab === 'exam' && ( <section className="page-content"><div className="section-intro"><div><span className="eyebrow">EXAMINATION CONTROL</span><h2>Exam officer</h2><p>Review recorded marks and publish approved results to the student portal.</p></div></div><div className="panel form-panel">
              <Field label="Academic session to publish">
                <input value={publishSession} onChange={e => setPublishSession(e.target.value)} />
              </Field>
              <Field label="Term to publish">
                <select value={publishTerm} onChange={e => setPublishTerm(e.target.value)}>
                  <option value="1st Term">1st Term</option>
                  <option value="2nd Term">2nd Term</option>
                  <option value="3rd Term">3rd Term</option>
                </select>
              </Field>
              <p>{results.filter(r => r.session === publishSession && (r.term || '1st Term') === publishTerm).length} score entries for {publishTerm} in this session.</p>
              <button className="primary-btn" onClick={publishResults} disabled={busy}>{busy ? 'Publishing…' : 'Publish ' + publishTerm + ' results'} <Check size={16}/></button>
            </div>
            <div className="panel table-panel">
              <h3>Scores awaiting publication</h3>
              {results.filter(r => r.session === publishSession && (r.term || '1st Term') === publishTerm).map(r =>
                <p key={r.id}>{r.studentName} · {r.className} · {r.subject} · {r.total}/100</p>
              )}
            </div>
            <div className="panel table-panel report-builder">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">ACADEMIC SUMMARY</span>
                  <h3>Student report sheet</h3>
                  <p>Select a learner, academic session and term to prepare a printable report.</p>
                </div>
                <button type="button" className="primary-btn" onClick={printReport} disabled={!reportStudent || !reportRows.length}>
                  <Download size={15} /> Print / Save PDF
                </button>
              </div>
              <div className="report-controls">
                <Field label="Student">
                  <select value={reportStudentId} onChange={e => setReportStudentId(e.target.value)}>
                    <option value="">Choose student</option>
                    {students.map(s => <option key={s.id} value={s.id}>{s.fullName} · {s.className}</option>)}
                  </select>
                </Field>
                <Field label="Academic session">
                  <input value={reportSession} onChange={e => setReportSession(e.target.value)} />
                </Field>
                <Field label="Term">
                  <select value={reportTerm} onChange={e => setReportTerm(e.target.value)}>
                    <option value="1st Term">1st Term</option>
                    <option value="2nd Term">2nd Term</option>
                    <option value="3rd Term">3rd Term</option>
                  </select>
                </Field>
              </div>
              {reportStudent && reportRows.length > 0 && (
                <div className="report-sheet" id="print-report">
                  <div className="report-school-heading">
                    <img className="report-school-logo" src={import.meta.env.BASE_URL + 'resources/school-logo.png'} alt="Hidayatul Adfal School crest" />
                    <div>
                      <h2>HIDAYATUL ADFAL</h2>
                      <p>{reportSectionNameForClass(reportStudent.className)}</p>
                      <p className="report-school-address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p>
                          <p className="report-school-phones">Phone: 07068300450, 08027273980</p>
                      <p>STUDENT ACADEMIC REPORT SHEET</p>
                    </div>
                  </div>
                  <div className="report-student-meta">
                    <span><b>Student:</b> {reportStudent.fullName}</span>
                    <span><b>Admission No:</b> {reportStudent.admissionNo}</span>
                    <span><b>Class:</b> {reportStudent.className}</span>
                    <span><b>Session:</b> {reportSession}</span>
                    <span><b>Term:</b> {reportTerm}</span>
                    <span><b>Number of Students:</b> {students.filter(s => s.className === reportStudent.className).length}</span>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>SUBJECT</th><th>CA 1</th><th>CA 2</th><th>EXAM</th><th>TOTAL</th><th>GRADE</th><th>REMARK</th></tr></thead>
                      <tbody>{reportRows.map(r => <tr key={r.id}><td>{r.subject}</td><td>{r.ca1}</td><td>{r.ca2}</td><td>{r.exam}</td><td>{r.total}</td><td>{gradeFor(r.total)}</td><td>{teacherRemarkFor(r.total)}</td></tr>)}</tbody>
                    </table>
                  </div>
                  <div className="report-summary">
                    <span><b>Total:</b> {reportTotal}</span>
                    <span><b>Average:</b> {reportAverage.toFixed(1)}%</span>
                    <span><b>Position:</b> {reportPosition}{reportPosition ? (reportPosition === 1 ? 'st' : reportPosition === 2 ? 'nd' : reportPosition === 3 ? 'rd' : 'th') : ''}</span>
                    <span><b>Overall Grade:</b> {gradeFor(reportAverage)}</span>
                  </div>
                  <div className="report-remarks">
                    <p><b>Class Teacher's Remark:</b> {teacherRemarkFor(reportAverage)}</p>
                    <p><b>Principal's Remark:</b> {principalRemarkFor(reportAverage)}</p>
                  </div>
                  <div className="report-signatures"><span>Class Teacher's Signature: __________________</span><span>Principal's Signature: __________________</span></div>
                  <ReportVerificationQr studentId={reportStudent.id} session={reportSession} term={reportTerm} />
                </div>
              )}
              {reportStudent && reportRows.length === 0 && <p className="form-hint">No scores found for this student in the selected session and term.</p>}
            </div>
          </section>
        )}
        {tab === 'backup' && role === 'owner' && (
          <section className="page-content">
            <div className="section-intro"><div><span className="eyebrow">DATA PROTECTION</span><h2>Backup & restore</h2><p>Download a copy of your school records and safely merge records back when needed.</p></div><span className="count-pill"><Database size={14} /> OWNER ONLY</span></div>
            <div className="backup-grid">
              <div className="panel backup-card"><div className="backup-icon"><DownloadCloud size={22} /></div><span className="eyebrow">CREATE A BACKUP</span><h3>Download school backup</h3><p>Save students (including archived records), classes, class-promotion history, attendance, results, teacher assignments, staff messages, School Fees records and Parent Portal links, notifications and email settings as one JSON file.</p><button type="button" className="primary-btn full-btn" disabled={backupBusy || restoreBusy || sessionArchiveBusy} onClick={downloadSchoolBackup}>{backupBusy ? 'Preparing backup…' : 'Download backup file'} <Download size={16} /></button></div>
              <div className="panel backup-card"><div className="backup-icon restore"><Upload size={22} /></div><span className="eyebrow">RESTORE A BACKUP</span><h3>Import backup file</h3><p>Choose a backup created by this app. Restore adds missing records only; it will not overwrite existing records or delete anything.</p><label className="backup-file-label"><span>Select backup JSON file</span><input type="file" accept=".json,application/json" disabled={restoreBusy || backupBusy || sessionArchiveBusy} onChange={restoreSchoolBackup} /></label></div>
            </div>
            <div className="panel backup-card" style={{ marginTop: 18 }}>
              <div className="backup-icon"><ShieldCheck size={22} /></div>
              <span className="eyebrow">AUTOMATIC DEVICE BACKUP</span>
              <h3>Daily backup protection</h3>
              <p>{autoBackupStatus}</p>
              <p className="form-hint">Automatic backup runs when the School Owner opens this app with internet access, at most once per day. The latest 7 daily copies are kept in this browser on this device. It cannot run while the app is closed, and it is not a cloud backup.</p>
              <p className="form-hint">Saved copies on this device: {localBackupHistory.length} / 7{localBackupHistory[0] ? ' · Latest: ' + new Date(localBackupHistory[0].createdAt).toLocaleString() : ''}</p>
              <button type="button" className="secondary-btn full-btn" disabled={restoreBusy || backupBusy || localBackupHistory.length === 0} onClick={restoreLatestLocalBackup}>Restore latest device backup <RotateCcw size={16} /></button>
            </div>
            <div className="panel backup-card" style={{ marginTop: 18 }}>
              <div className="backup-icon"><ShieldCheck size={22} /></div>
              <span className="eyebrow">AUTOMATIC CLOUD BACKUP</span>
              <h3>Private off-device protection</h3>
              <p>{cloudBackupStatus}</p>
              <p className="form-hint">When the School Owner opens the app online, a daily copy is uploaded to a private Supabase Storage bucket. The latest 30 daily copies are retained in the cloud. Only the active School Owner account can access its backups.</p>
              <p className="form-hint">Saved cloud copies: {cloudBackupHistory.length} / 30{cloudBackupHistory[0] ? ' · Latest: ' + new Date(cloudBackupHistory[0].createdAt).toLocaleString() : ''}</p>
              <button type="button" className="secondary-btn full-btn" disabled={restoreBusy || backupBusy || cloudRestoreBusy || cloudBackupHistory.length === 0} onClick={restoreLatestCloudBackup}>{cloudRestoreBusy ? 'Preparing preview…' : 'Restore latest cloud backup'} <RotateCcw size={16} /></button>
              <p className="form-hint">Cloud backup is separate from this device’s local copies. It requires the one-time private Storage setup in Supabase.</p>
            </div>
            <div className="panel backup-card" style={{ marginTop: 18 }}>
              <div className="backup-icon"><Archive size={22} /></div>
              <span className="eyebrow">PREPARE FOR FUTURE YEARS</span>
              <h3>Academic session archive</h3>
              <p>Create a separate, downloadable copy of one academic session's results and attendance. Attendance is selected by date range because attendance records are stored by date, not by academic session.</p>
              <div className="form-grid">
                <Field label="Academic session">
                  <select value={archiveSession} onChange={e => setArchiveSession(e.target.value)}>
                    {[...new Set(['2026/2027', ...results.map(r => r.session).filter(Boolean)])].sort().reverse().map(session => <option key={session} value={session}>{session}</option>)}
                  </select>
                </Field>
                <Field label="Attendance start date">
                  <input type="date" value={archiveFromDate} onChange={e => setArchiveFromDate(e.target.value)} />
                </Field>
                <Field label="Attendance end date">
                  <input type="date" value={archiveToDate} onChange={e => setArchiveToDate(e.target.value)} min={archiveFromDate || undefined} />
                </Field>
              </div>
              <button type="button" className="primary-btn full-btn" disabled={backupBusy || restoreBusy || sessionArchiveBusy} onClick={downloadSessionArchive}>{sessionArchiveBusy ? 'Preparing session archive…' : 'Download session archive'} <Download size={16} /></button>
              <p className="form-hint">This is preparation only: it does not close the session, change the active session, move records, or delete anything. Downloading an archive does not reduce Supabase storage by itself.</p>
            </div>
            <div className="panel backup-warning"><ShieldCheck size={19} /><div><b>Important protection notes</b><p>Keep the downloaded file somewhere private and secure. It contains student and academic information, including exam-token verification data. Staff login accounts and passwords are not included; restoring staff assignments requires the same staff accounts to exist in Supabase. Restore skips duplicates and may report records it cannot add because a linked staff account or student is missing.</p></div></div>
            {backupReport && <div className="panel backup-report"><h3>{backupReport.title}</h3><p>{backupReport.message}</p>{backupReport.tables?.map((item:any)=><div className="backup-report-row" key={item.name}><span>{item.name.replace('school_', '').replaceAll('_', ' ')}{item.skipped !== undefined ? ' · skipped ' + item.skipped : ''}</span><b>{item.count}</b></div>)}</div>}
            {restorePreview && (
              <div className="backup-preview-backdrop" role="presentation">
                <section className="backup-preview-modal" role="dialog" aria-modal="true" aria-labelledby="backup-preview-title">
                  <div className="backup-preview-heading">
                    <div><span className="eyebrow">READ-ONLY CHECK</span><h2 id="backup-preview-title">Review backup before restore</h2><p>{restorePreview.sourceLabel}</p></div>
                    <button type="button" className="quiet-btn" onClick={() => setRestorePreview(null)} disabled={restoreBusy}>Cancel</button>
                  </div>
                  <div className="backup-preview-stats">
                    <div><span>Records in file</span><b>{restorePreview.totalRecords}</b></div>
                    <div><span>Potential additions</span><b>{restorePreview.potentialAdditions}</b></div>
                    <div><span>Already present / duplicate IDs</span><b>{restorePreview.alreadyPresent}</b></div>
                  </div>
                  <div className="backup-preview-table-wrap">
                    <table className="backup-preview-table">
                      <thead><tr><th>School records</th><th>In backup</th><th>Already present</th><th>Potential additions</th></tr></thead>
                      <tbody>{restorePreview.tables?.map((item:any) => (
                        <tr key={item.name}><td>{item.name.replace('school_', '').replaceAll('_', ' ')}</td><td>{item.total}</td><td>{item.alreadyPresent}</td><td>{item.potentialAdditions}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="backup-preview-note"><ShieldCheck size={17} /><p>{restorePreview.note} This preview does not change your school records.</p></div>
                  <div className="backup-preview-actions">
                    <button type="button" className="quiet-btn" onClick={() => setRestorePreview(null)} disabled={restoreBusy}>Cancel</button>
                    <button type="button" className="primary-btn" onClick={confirmBackupRestore} disabled={restoreBusy}>{restoreBusy ? 'Restoring…' : 'Confirm and restore'} <RotateCcw size={16} /></button>
                  </div>
                </section>
              </div>
            )}
          </section>
        )}
        {tab === 'email-settings' && ['owner', 'principal', 'headmaster'].includes(role || '') && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">PARENT COMMUNICATION</span>
                <h2>Parent Email Messages</h2>
                <p>Turn all parent email messages on or off. In-app Parent Portal notifications will continue working.</p>
              </div>
              <span className="count-pill"><Mail size={14} /> SCHOOL-WIDE SETTING</span>
            </div>
            <div className="panel form-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">EMAIL DELIVERY</span>
                  <h3>{parentEmailEnabled ? 'Email Messages: ON' : 'Email Messages: OFF'}</h3>
                  <p>{parentEmailEnabled ? 'Parents can receive attendance, published-result and test emails.' : 'No parent emails will be sent. In-app notifications remain available in the Parent Portal.'}</p>
                </div>
                <span className={'class-tag ' + (parentEmailEnabled ? 'status-present' : 'status-absent')}>{parentEmailEnabled ? 'ON' : 'OFF'}</span>
              </div>
              <div className="action-row" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="primary-btn" disabled={emailSettingsLoading || emailSettingsSaving || parentEmailEnabled} onClick={() => saveParentEmailSetting(true)}>
                  {emailSettingsSaving && parentEmailEnabled ? 'Saving…' : 'Turn Email ON'}
                </button>
                <button type="button" className="quiet-btn" disabled={emailSettingsLoading || emailSettingsSaving || !parentEmailEnabled} onClick={() => saveParentEmailSetting(false)}>
                  {emailSettingsSaving && !parentEmailEnabled ? 'Saving…' : 'Turn Email OFF'}
                </button>
                <button type="button" className="quiet-btn" disabled={emailSettingsLoading || emailSettingsSaving} onClick={loadParentEmailSetting}>
                  Refresh status
                </button>
              </div>
              {emailSettingsLoading && <p className="form-hint">Loading current email setting…</p>}
              <p className="form-hint">This is the master switch. When OFF, no parent receives email. Individual parent OFF settings are also respected when the master switch is ON. Parent Portal notifications continue working.</p>
            </div>
            <div className="panel table-panel" style={{ marginTop: 18 }}>
              <div className="panel-heading" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <div>
                  <span className="eyebrow">INDIVIDUAL EMAIL CONTROL</span>
                  <h3>Parent email preferences</h3>
                  <p>Turn email ON or OFF for a specific parent without affecting other parents.</p>
                </div>
                <span className="count-pill">{parentEmailParents.length} PARENT ACCOUNT(S)</span>
              </div>
              <div style={{ margin: '12px 0 18px' }}>
                <input
                  value={parentEmailSearch}
                  onChange={event => setParentEmailSearch(event.target.value)}
                  placeholder="Search parent name, phone or email..."
                  aria-label="Search parent name or email"
                  style={{ width: '100%', maxWidth: 420 }}
                />
              </div>
              {emailSettingsLoading ? <p className="form-hint">Loading parent accounts...</p> :
                parentEmailParents.filter(parent => {
                  const term = parentEmailSearch.trim().toLowerCase();
                  return !term || String(parent.name || '').toLowerCase().includes(term) || String(parent.email || '').toLowerCase().includes(term) || String(parent.phone || '').toLowerCase().includes(term);
                }).length === 0 ? <p className="form-hint">No parent accounts found.</p> :
                <div style={{ display: 'grid', gap: 12 }}>
                  {parentEmailParents.filter(parent => {
                    const term = parentEmailSearch.trim().toLowerCase();
                    return !term || String(parent.name || '').toLowerCase().includes(term) || String(parent.email || '').toLowerCase().includes(term) || String(parent.phone || '').toLowerCase().includes(term);
                  }).map(parent => (
                    <div key={parent.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 12, padding: 14 }}>
                      <div style={{ minWidth: 220, flex: 1 }}>
                        <strong>{parent.name}</strong>
                        <div className="form-hint">{parent.email || (parent.phone ? 'Phone: ' + parent.phone : 'No email address')} · {parent.children?.length || 0} linked child(ren)</div>
                        {parent.children?.length > 0 && <div className="form-hint">{parent.children.map((child:any) => child.fullName + ' (' + child.className + ')').join(', ')}</div>}
                        {!parent.active && <span className="class-tag status-absent">INACTIVE ACCOUNT</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className={'class-tag ' + (parent.emailEnabled ? 'status-present' : 'status-absent')}>{parent.emailAvailable === false ? 'PORTAL ONLY' : parent.emailEnabled ? 'EMAIL ON' : 'EMAIL OFF'}</span>
                        <button
                          type="button"
                          className={parent.emailEnabled ? 'quiet-btn' : 'primary-btn'}
                          disabled={!parent.active || parent.emailAvailable === false || emailSettingsLoading || emailSettingsSaving || emailSettingsSavingParentId === parent.id}
                          onClick={() => saveParentEmailPreference(parent.id, !parent.emailEnabled)}
                        >
                          {parent.emailAvailable === false ? 'No email' : emailSettingsSavingParentId === parent.id ? 'Saving…' : parent.emailEnabled ? 'Turn OFF' : 'Turn ON'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              }
              <p className="form-hint" style={{ marginTop: 16 }}>An individual OFF setting blocks only that parent's attendance, published-result, and test emails. Their in-app Parent Portal notifications remain available.</p>
            </div>
          </section>
        )}
        {tab === 'messages' && ( <section className="page-content"><div className="section-intro"><div><span className="eyebrow">STAFF COMMUNICATION</span><h2>Messages & complaints</h2><p>Send a message, complaint or correction request to school management.</p></div></div><form className="panel form-panel" onSubmit={sendMessage}><Field label="Your message"><textarea required rows={5} value={messageText} onChange={e=>setMessageText(e.target.value)} placeholder="Write your complaint, correction or message..."/></Field><button className="primary-btn">Send message</button></form><div className="panel table-panel"><h3>Staff messages</h3>{messages.map(m=><div key={m.id} className="message-row"><b>{m.sender}</b><small>{m.email} · {new Date(m.createdAt).toLocaleString()}</small><p>{m.message}</p><span className="class-tag">{m.status}</span></div>)}</div></section> )}
        {tab === 'profile' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">YOUR ACCOUNT</span>
                <h2>Account Settings</h2>
                <p>Update your own name, email address, phone number or password. Your current password is required to confirm changes.</p>
              </div>
            </div>
            <form className="panel form-panel" onSubmit={saveProfile}>
              <div className="panel-heading">
                <div><span className="eyebrow">PERSONAL ACCOUNT</span><h3>Personal information</h3></div>
                <UserPlus />
              </div>
              <Field label="Full name">
                <input required minLength={2} maxLength={120} autoComplete="name" value={profileName} onChange={e => setProfileName(e.target.value)} />
              </Field>
              <Field label="Email address">
                <input type="email" autoComplete="email" value={profileEmail} onChange={e => setProfileEmail(e.target.value)} placeholder="Enter your email address" />
              </Field>
              <Field label="Phone number">
                <input type="tel" autoComplete="tel" maxLength={30} value={profilePhone} onChange={e => setProfilePhone(e.target.value)} placeholder="Enter your phone number" />
              </Field>
              <div className="panel-heading" style={{ marginTop: 12 }}><div><span className="eyebrow">SECURITY</span><h3>Change password</h3></div><ShieldCheck /></div>
              <Field label="New password (optional)">
                <input type="password" autoComplete="new-password" minLength={8} value={profileNewPassword} onChange={e => setProfileNewPassword(e.target.value)} placeholder="At least 8 characters" />
              </Field>
              <Field label="Confirm new password">
                <input type="password" autoComplete="new-password" value={profileConfirmPassword} onChange={e => setProfileConfirmPassword(e.target.value)} placeholder="Re-enter new password" />
              </Field>
              <Field label="Current password (required)">
                <input type="password" autoComplete="current-password" required value={profileCurrentPassword} onChange={e => setProfileCurrentPassword(e.target.value)} placeholder="Confirm it's you" />
              </Field>
              <button className="primary-btn" disabled={busy || profileName.trim().length < 2}>
                {busy ? 'Saving…' : 'Save account changes'} <Check size={16}/>
              </button>
              <p className="form-hint">For phone-based Parent Portal accounts, the phone number remains the sign-in ID. An email entered here is saved as a contact email; it does not replace phone sign-in.</p>
            </form>
          </section>
        )}
        {tab === 'student-portal' && ( <section className="page-content"><div className="section-intro"><div><span className="eyebrow">STUDENT SELF SERVICE</span><h2>Student result portal</h2><p>Students can check published results using admission number and six-digit exam token.</p></div></div><div className="panel form-panel"><h3>Generate exam token automatically</h3><Field label="Select student by name"><select required value={pinStudentId} onChange={e=>setPinStudentId(e.target.value)}><option value="">Choose student</option>{students.map(s=><option key={s.id} value={s.id}>{s.fullName} · {s.className} · {s.admissionNo}</option>)}</select></Field><button type="button" className="primary-btn" disabled={!pinStudentId || busy} onClick={generateStudentPin}>{busy ? 'Generating…' : 'Generate exam token automatically'} <Sparkles size={16}/></button><p className="form-hint">The token is saved securely as a hash. Copy the six-digit token from the confirmation message and share it with the student or guardian.</p><p>Student portal link: {window.location.origin}/#/student-results</p></div><form className="panel form-panel" onSubmit={lookupPortal}><h3>Preview student result lookup</h3><Field label="Select student by name"><select required value={portalStudent.admissionNo} onChange={e=>setPortalStudent({...portalStudent,admissionNo:e.target.value})}><option value="">Choose student</option>{students.map(s=><option key={s.id} value={s.admissionNo}>{s.fullName} · {s.className} · {s.admissionNo}</option>)}</select></Field><Field label="Six-digit exam token"><input required maxLength={6} inputMode="numeric" value={portalStudent.pin} onChange={e=>setPortalStudent({...portalStudent,pin:e.target.value})}/></Field><button className="primary-btn">Check result</button></form>{portalResults && <div className="panel table-panel"><h3>{portalResults.student.fullName} · {portalResults.student.className}</h3>{portalResults.results.map((r:any,i:number)=><p key={i}>{r.term || '1st Term'} · {r.subject}: {r.total}/100 (CA1 {r.ca1}, CA2 {r.ca2}, Exam {r.exam})</p>)}</div>}</section> )}
        {tab === 'team' && (
          <section className="page-content">
            <div className="section-intro">
              <div>
                <span className="eyebrow">PEOPLE & PERMISSIONS</span>
                <h2>Staff and teachers</h2>
                <p>Invite trusted colleagues to your school workspace.</p>
              </div>
              <span className="count-pill">{team.length} MEMBERS</span>
            </div>
            <div className="team-layout">
              <form className="panel form-panel" onSubmit={inviteStaff}>
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">TEAM INVITATION</span>
                    <h3>Invite a colleague</h3>
                  </div>
                  <UserPlus />
                </div>
                <Field label="Staff full name">
                  <input
                    required
                    value={inviteForm.fullName}
                    onChange={e =>
                      setInviteForm({ ...inviteForm, fullName: e.target.value })
                    }
                    placeholder="Teacher full name"
                  />
                </Field>
                <Field label="Staff email address">
                  <input
                    type="email"
                    required
                    value={inviteForm.email}
                    onChange={e =>
                      setInviteForm({ ...inviteForm, email: e.target.value })
                    }
                    placeholder="teacher@example.com"
                  />
                </Field>
                <Field label="Access level">
                  <select
                    value={inviteForm.role}
                    onChange={e =>
                      setInviteForm({ ...inviteForm, role: e.target.value })
                    }
                  >
                    <option value="teacher">Teacher</option>
                    {staffRoleOptionsFor(role).map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </Field>
                <button className="primary-btn full-btn" disabled={busy}>
                  {busy ? 'Sending…' : 'Send invitation'}{' '}
                  <ArrowUpRight size={16} />
                </button>
                <p className="form-hint">
                  A secure invitation email is sent to the address above. The invited staff member must open that email, set a password and sign in with the same email. Only an active School Owner can invite another School Owner.
                </p>
                {inviteLink && (
                  <div className="notice-banner">
                    <b>Email was not delivered. Share this invitation link with the staff member:</b>
                    <p><a href={inviteLink} target="_blank" rel="noreferrer">{inviteLink}</a></p>
                  </div>
                )}
              </form>
              <div className="panel table-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">SCHOOL WORKSPACE</span>
                    <h3>Team members</h3>
                  </div>
                  <button className="quiet-btn" onClick={loadTeam}>
                    Refresh
                  </button>
                </div>
                <div className="team-list">
                  {team.map(m => (
                    <div className="team-row" key={m.userId}>
                      <div className="student-avatar">
                        {(m.name || m.email || 'S').slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <b>{m.name || 'School colleague'}</b>
                        <small>{m.email || 'No email available'}</small>
                      </div>
                      {m.role !== 'owner' && m.userId !== user.userId && isManagementRole(role) ? (
                        <select
                          aria-label={'Change role for ' + (m.name || m.email)}
                          value={m.role}
                          disabled={busy}
                          onChange={e => changeStaffRole(m, e.target.value)}
                        >
                          <option value={m.role}>{roleLabelFor(m.role)}</option>
                          {staffRoleOptionsFor(role)
                            .filter(option => option.value !== m.role)
                            .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      ) : <span className="class-tag">{roleLabelFor(m.role)}</span>}
                      {['owner', 'principal', 'headmaster'].includes(role || '') && m.role !== 'owner' && m.role !== 'parent' && m.role !== 'inactive' && m.userId !== user.userId && <button type="button" className="delete-btn" onClick={() => removeStaff(m)} title="Permanently delete staff account"><Trash2 size={15}/></button>}
                    </div>
                  ))}
                  {team.length === 0 && (
                    <div className="empty-cell">No staff members found.</div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
        {showPinModal && (
          <div className="pin-modal-backdrop">
            <section
              className="pin-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="generated-pin-title"
            >
              <button type="button" className="pin-modal-close" onClick={closePinModal} aria-label="Close PIN dialog">
                <X size={20} />
              </button>
              <div className="pin-modal-symbol"><ShieldCheck size={27} /></div>
              <span className="eyebrow">STUDENT RESULT ACCESS</span>
              <h2 id="generated-pin-title">Exam PIN generated</h2>
              <p className="pin-modal-student">
                {pinStudentDetails?.fullName || 'Student'}
                {pinStudentDetails?.admissionNo ? ' · ' + pinStudentDetails.admissionNo : ''}
              </p>
              <div className="pin-value">{pinValue}</div>
              <p className="pin-modal-hint">This PIN is shown only now. Copy it and share it privately with the student or guardian. Closing this window will hide it.</p>
              <button type="button" className="primary-btn full-btn pin-copy-btn" onClick={copyGeneratedPin}>
                {pinCopied ? <Check size={17} /> : <Copy size={17} />}
                {pinCopied ? 'Copied to clipboard' : 'Copy PIN'}
              </button>
              <button type="button" className="quiet-btn full-btn" onClick={closePinModal}>Close</button>
            </section>
          </div>
        )}
        <footer className="app-footer">
          <span>© 2026 Hidayatul Adfal Group of School</span>
          <span>
            MADE FOR BETTER SCHOOL DAYS <span className="footer-star">✳</span>
          </span>
        </footer>
      </main>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  note,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <div className="stat-card">
      <div className={'stat-icon ' + tone}>{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export default App;
