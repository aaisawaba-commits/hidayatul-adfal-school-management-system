import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Clock3, Download, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type AttendanceRow = {
  staff_id: string;
  staff_name: string;
  staff_role: string;
  attendance_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  attendance_status: 'Present' | 'Late' | 'Absent';
};

const localDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const timeText = (value: string | null) => value
  ? new Date(value).toLocaleTimeString('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: true })
  : '—';

export default function StaffAttendance() {
  const [todayRecord, setTodayRecord] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fromDate, setFromDate] = useState(localDate(new Date(Date.now() - 6 * 86400000)));
  const [toDate, setToDate] = useState(localDate());
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [reportLoaded, setReportLoaded] = useState(false);

  const loadToday = async () => {
    const { data: userResult, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!userResult.user) throw new Error('Please sign in again.');
    const { data, error: queryError } = await supabase.from('school_staff_attendance')
      .select('attendance_date,check_in_at,check_out_at')
      .eq('staff_id', userResult.user.id).eq('attendance_date', localDate()).maybeSingle();
    if (queryError) throw queryError;
    setTodayRecord(data || null);
  };

  const refresh = async () => {
    setLoading(true); setError('');
    try { await loadToday(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Attendance could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);

  const runAttendanceAction = async (action: 'school_staff_check_in' | 'school_staff_check_out') => {
    setBusy(true); setError(''); setMessage('');
    try {
      const { data, error: rpcError } = await supabase.rpc(action);
      if (rpcError) throw rpcError;
      setTodayRecord(data);
      setMessage(action === 'school_staff_check_in' ? 'Your attendance has been recorded.' : 'Your check-out time has been recorded.');
    } catch (err) { setError(err instanceof Error ? err.message : 'The attendance action could not be completed.'); }
    finally { setBusy(false); }
  };

  const loadReport = async () => {
    setLoading(true); setError(''); setReportLoaded(false);
    try {
      const { data, error: rpcError } = await supabase.rpc('school_staff_attendance_report', { p_from: fromDate, p_to: toDate });
      if (rpcError) throw rpcError;
      setRows((data || []) as AttendanceRow[]);
      setReportLoaded(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'The attendance report could not be loaded.'); }
    finally { setLoading(false); }
  };

  const totals = useMemo(() => ({
    present: rows.filter(row => row.attendance_status === 'Present').length,
    late: rows.filter(row => row.attendance_status === 'Late').length,
    absent: rows.filter(row => row.attendance_status === 'Absent').length,
  }), [rows]);
  const columns: ExportColumn[] = [
    { label: 'Date', value: row => row.attendance_date },
    { label: 'Staff Member', value: row => row.staff_name },
    { label: 'Role', value: row => row.staff_role },
    { label: 'Check In', value: row => timeText(row.check_in_at) },
    { label: 'Check Out', value: row => timeText(row.check_out_at) },
    { label: 'Status', value: row => row.attendance_status },
  ];

  return <section className="page-content">
    <div className="section-intro">
      <div><span className="eyebrow">STAFF TIMEKEEPING</span><h2>Staff Attendance & Punctuality</h2>
        <p>Official arrival time: 7:30 AM (Nigeria time). Check in when you arrive and check out before leaving.</p></div>
      <span className="count-pill">07:30 AM START</span>
    </div>
    {error && <div className="error-box">{error}</div>}
    {message && <div className="notice-banner">{message}</div>}
    <div className="panel form-panel" style={{marginBottom:14}}>
      <div className="panel-heading"><div><span className="eyebrow">MY DAILY ATTENDANCE</span><h3>{localDate()}</h3>
        <p>{todayRecord?.check_in_at ? 'Your check-in has been saved for today.' : 'Record your arrival when you reach school.'}</p></div>
        <button type="button" className="quiet-btn" onClick={refresh} disabled={loading}><RefreshCw size={16}/> Refresh</button>
      </div>
      <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:12}}>
        <div className="panel" style={{padding:16}}><span className="eyebrow">CHECK-IN</span><h3>{timeText(todayRecord?.check_in_at || null)}</h3></div>
        <div className="panel" style={{padding:16}}><span className="eyebrow">CHECK-OUT</span><h3>{timeText(todayRecord?.check_out_at || null)}</h3></div>
      </div>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:14}}>
        <button className="primary-btn" type="button" onClick={() => runAttendanceAction('school_staff_check_in')} disabled={busy || Boolean(todayRecord?.check_in_at)}><LogIn size={16}/> {busy ? 'Saving…' : 'Check In'}</button>
        <button className="quiet-btn" type="button" onClick={() => runAttendanceAction('school_staff_check_out')} disabled={busy || !todayRecord?.check_in_at || Boolean(todayRecord?.check_out_at)}><LogOut size={16}/> Check Out</button>
      </div>
      <p className="form-hint">The system records the server time, so changing your phone clock will not change your attendance time.</p>
    </div>
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">OWNER REPORT</span><h3>Staff attendance report</h3><p>Weekdays with no check-in are counted as Absent. Arrival after 7:30 AM is Late.</p></div><CalendarCheck size={22}/></div>
      <div className="attendance-controls">
        <label>From <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/></label>
        <label>To <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}/></label>
        <button className="primary-btn" type="button" onClick={loadReport} disabled={loading}><Clock3 size={16}/> {loading ? 'Loading…' : 'Generate Report'}</button>
      </div>
      {reportLoaded && <>
        <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10,margin:'14px 0'}}>
          {[['PRESENT',totals.present],['LATE',totals.late],['ABSENT',totals.absent]].map(([label,value])=><div className="panel" style={{padding:14}} key={String(label)}><span className="eyebrow">{label}</span><div style={{fontSize:26,fontWeight:750,marginTop:6}}>{value}</div></div>)}
        </div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
          <button type="button" className="quiet-btn" onClick={() => exportRowsCsv(rows, columns, 'staff-attendance-report.csv')}><Download size={16}/> Export CSV</button>
          <button type="button" className="quiet-btn" onClick={() => printRowsPdf(rows, columns, 'Staff Attendance & Punctuality Report')}><Download size={16}/> Print / Save PDF</button>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Date</th><th>Staff Member</th><th>Role</th><th>Check In</th><th>Check Out</th><th>Status</th></tr></thead>
          <tbody>{rows.map((row,index)=><tr key={row.staff_id + row.attendance_date + index}><td>{row.attendance_date}</td><td><strong>{row.staff_name}</strong></td><td>{row.staff_role.replaceAll('_',' ')}</td><td>{timeText(row.check_in_at)}</td><td>{timeText(row.check_out_at)}</td><td><strong>{row.attendance_status}</strong></td></tr>)}
          {!rows.length && <tr><td colSpan={6}>No staff records were found for this date range.</td></tr>}</tbody></table></div>
      </>}
      <p className="form-hint">The detailed report is restricted to the School Owner. Other staff members can only view and manage their own daily check-in and check-out.</p>
    </div>
  </section>;
}
