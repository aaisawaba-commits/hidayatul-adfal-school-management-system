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
  attendance_status: 'Present' | 'Late' | 'No Check-In' | 'Approved Leave' | 'School Holiday';
};

const localDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const timeText = (value: string | null) => value
  ? new Date(value).toLocaleTimeString('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: true })
  : '—';

export default function StaffAttendance({ isOwner }: { isOwner: boolean }) {
  const [todayRecord, setTodayRecord] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fromDate, setFromDate] = useState(localDate(new Date(Date.now() - 6 * 86400000)));
  const [toDate, setToDate] = useState(localDate());
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [reportLoaded, setReportLoaded] = useState(false);
  const [summaryMonth, setSummaryMonth] = useState(localDate().slice(0,7));
  const [monthlyRows, setMonthlyRows] = useState<AttendanceRow[]>([]);
  const [monthlyLoaded, setMonthlyLoaded] = useState(false);
  const [staffDirectory, setStaffDirectory] = useState<{staff_id:string;staff_name:string;staff_role:string}[]>([]);
  const [holidays, setHolidays] = useState<{holiday_date:string;holiday_end_date:string;holiday_title:string}[]>([]);
  const [leaveRows, setLeaveRows] = useState<{leave_id:string;staff_id:string;staff_name:string;start_date:string;end_date:string;reason:string|null}[]>([]);
  const [holidayFrom, setHolidayFrom] = useState(localDate());
  const [holidayTo, setHolidayTo] = useState(localDate());
  const [holidayTitle, setHolidayTitle] = useState('');
  const [leaveStaffId, setLeaveStaffId] = useState('');
  const [leaveFrom, setLeaveFrom] = useState(localDate());
  const [leaveTo, setLeaveTo] = useState(localDate());
  const [leaveReason, setLeaveReason] = useState('');
  const [requestFrom, setRequestFrom] = useState(localDate());
  const [requestTo, setRequestTo] = useState(localDate());
  const [requestReason, setRequestReason] = useState('');
  const [leaveRequests, setLeaveRequests] = useState<{leave_id:string;staff_id:string;staff_name:string;start_date:string;end_date:string;reason:string|null;status:string;requested_at:string;review_note:string|null}[]>([]);

  const loadToday = async () => {
    const { data: userResult, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!userResult.user) throw new Error('Please sign in again.');
    const { data, error: queryError } = await supabase.rpc('school_staff_today_attendance');
    if (queryError) throw queryError;
    setTodayRecord(data || null);
  };

  const refresh = async () => {
    setLoading(true); setError('');
    try { await loadToday(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Attendance could not be loaded.'); }
    finally { setLoading(false); }
  };
  const loadLeaveRequests = async () => {
    const { data, error: requestError } = await supabase.rpc('school_staff_list_leave_requests');
    if (requestError) throw requestError;
    setLeaveRequests(data || []);
  };
  const loadManagementData = async () => {
    const [staffResult, holidayResult, leaveResult] = await Promise.all([
      supabase.rpc('school_staff_directory'),
      supabase.rpc('school_staff_list_holidays', { p_from: localDate(new Date(Date.now()-90*86400000)), p_to: localDate(new Date(Date.now()+365*86400000)) }),
      supabase.rpc('school_staff_list_leave'),
    ]);
    if (staffResult.error) throw staffResult.error;
    if (holidayResult.error) throw holidayResult.error;
    if (leaveResult.error) throw leaveResult.error;
    setStaffDirectory(staffResult.data || []);
    setHolidays(holidayResult.data || []);
    setLeaveRows(leaveResult.data || []);
    await loadLeaveRequests();
    if (!leaveStaffId && staffResult.data?.length) setLeaveStaffId(staffResult.data[0].staff_id);
  };
  useEffect(() => { void refresh(); void loadLeaveRequests().catch(err => setError(err instanceof Error ? err.message : 'Leave requests could not be loaded.')); if (isOwner) void loadManagementData().catch(err => setError(err instanceof Error ? err.message : 'Attendance settings could not be loaded.')); }, []);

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

  const loadMonthlySummary = async () => {
    setLoading(true); setError(''); setMonthlyLoaded(false);
    try {
      const [year, month] = summaryMonth.split('-').map(Number);
      const start = `${summaryMonth}-01`;
      const end = `${year}-${String(month).padStart(2,'0')}-${String(new Date(year, month, 0).getDate()).padStart(2,'0')}`;
      const { data, error: rpcError } = await supabase.rpc('school_staff_attendance_report', { p_from: start, p_to: end });
      if (rpcError) throw rpcError;
      setMonthlyRows((data || []) as AttendanceRow[]); setMonthlyLoaded(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'The monthly attendance summary could not be loaded.'); }
    finally { setLoading(false); }
  };
  const monthlySummary = useMemo(() => {
    const grouped = new Map<string, {staff_id:string;staff_name:string;staff_role:string;present:number;late:number;noCheckIn:number;leave:number;holiday:number}>();
    monthlyRows.forEach(row => {
      const item = grouped.get(row.staff_id) || {staff_id:row.staff_id,staff_name:row.staff_name,staff_role:row.staff_role,present:0,late:0,noCheckIn:0,leave:0,holiday:0};
      if (row.attendance_status === 'Present') item.present++; else if (row.attendance_status === 'Late') item.late++; else if (row.attendance_status === 'No Check-In') item.noCheckIn++; else if (row.attendance_status === 'Approved Leave') item.leave++; else if (row.attendance_status === 'School Holiday') item.holiday++;
      grouped.set(row.staff_id,item);
    });
    return Array.from(grouped.values()).sort((a,b)=>a.staff_name.localeCompare(b.staff_name));
  }, [monthlyRows]);
  const monthlyColumns: ExportColumn[] = [
    {label:'Staff Member',value:row=>row.staff_name},{label:'Role',value:row=>row.staff_role},{label:'Present',value:row=>row.present},{label:'Late',value:row=>row.late},{label:'No Check-In',value:row=>row.noCheckIn},{label:'Approved Leave',value:row=>row.leave},{label:'School Holiday',value:row=>row.holiday},{label:'Scheduled Weekdays',value:row=>row.present+row.late+row.noCheckIn+row.leave+row.holiday},
  ];

  const totals = useMemo(() => ({
    present: rows.filter(row => row.attendance_status === 'Present').length,
    late: rows.filter(row => row.attendance_status === 'Late').length,
    noCheckIn: rows.filter(row => row.attendance_status === 'No Check-In').length,
    leave: rows.filter(row => row.attendance_status === 'Approved Leave').length,
    holiday: rows.filter(row => row.attendance_status === 'School Holiday').length,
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
    <div className="panel form-panel" style={{marginBottom:14}}>
      <div className="panel-heading"><div><span className="eyebrow">STAFF LEAVE</span><h3>Request Leave</h3><p>Submit your leave dates and reason. The School Owner will review your request.</p></div></div>
      <div className="attendance-controls">
        <label>From Date <input type="date" value={requestFrom} min={localDate()} onChange={e=>setRequestFrom(e.target.value)}/></label>
        <label>To Date <input type="date" value={requestTo} min={requestFrom} onChange={e=>setRequestTo(e.target.value)}/></label>
        <label>Reason <input value={requestReason} onChange={e=>setRequestReason(e.target.value)} placeholder="Reason for leave"/></label>
        <button className="primary-btn" type="button" disabled={busy || !requestFrom || !requestTo || requestFrom>requestTo || !requestReason.trim()} onClick={async()=>{setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_staff_request_leave',{p_from:requestFrom,p_to:requestTo,p_reason:requestReason});if(e)throw e;setRequestReason('');await loadLeaveRequests();setMessage('Leave request submitted for approval.');}catch(e){setError(e instanceof Error?e.message:'Leave request could not be submitted.');}finally{setBusy(false);}}}>Submit Leave Request</button>
      </div>
      <div className="table-wrap"><table><thead><tr><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Review Note</th></tr></thead><tbody>
        {leaveRequests.map(l=><tr key={l.leave_id}><td>{l.start_date}</td><td>{l.end_date}</td><td>{l.reason||'—'}</td><td><strong>{l.status}</strong></td><td>{l.review_note||'—'}</td></tr>)}
        {!leaveRequests.length&&<tr><td colSpan={5}>No leave requests yet.</td></tr>}
      </tbody></table></div>
    </div>
    {isOwner && <div className="panel form-panel" style={{marginBottom:14}}>
      <div className="panel-heading"><div><span className="eyebrow">MONTHLY OVERVIEW</span><h3>Staff Monthly Attendance Summary</h3><p>Review each staff member's attendance totals for a selected month.</p></div></div>
      <div className="attendance-controls"><label>Month <input type="month" value={summaryMonth} onChange={e=>{setSummaryMonth(e.target.value);setMonthlyLoaded(false);}}/></label><button className="primary-btn" type="button" onClick={loadMonthlySummary} disabled={loading || !summaryMonth}><CalendarCheck size={16}/> {loading ? 'Loading…' : 'Generate Monthly Summary'}</button></div>
      {monthlyLoaded && <>
        <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10,margin:'14px 0'}}>
          {[['PRESENT',monthlySummary.reduce((n,r)=>n+r.present,0)],['LATE',monthlySummary.reduce((n,r)=>n+r.late,0)],['NO CHECK-IN',monthlySummary.reduce((n,r)=>n+r.noCheckIn,0)],['APPROVED LEAVE',monthlySummary.reduce((n,r)=>n+r.leave,0)],['SCHOOL HOLIDAY',monthlySummary.reduce((n,r)=>n+r.holiday,0)]].map(([label,value])=><div className="panel" style={{padding:14}} key={String(label)}><span className="eyebrow">{label}</span><div style={{fontSize:26,fontWeight:750,marginTop:6}}>{value}</div></div>)}
        </div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}><button type="button" className="quiet-btn" onClick={()=>exportRowsCsv('Staff Monthly Attendance Summary','staff-monthly-attendance-summary',monthlySummary,monthlyColumns)}><Download size={16}/> Export CSV</button><button type="button" className="quiet-btn" onClick={()=>printRowsPdf('Staff Monthly Attendance Summary',monthlySummary,monthlyColumns,summaryMonth)}><Download size={16}/> Print / Save PDF</button></div>
        <div className="table-wrap"><table><thead><tr><th>Staff Member</th><th>Role</th><th>Present</th><th>Late</th><th>No Check-In</th><th>Approved Leave</th><th>School Holiday</th><th>Scheduled Weekdays</th></tr></thead><tbody>
          {monthlySummary.map(row=><tr key={row.staff_id}><td><strong>{row.staff_name}</strong></td><td>{row.staff_role.replaceAll('_',' ')}</td><td>{row.present}</td><td>{row.late}</td><td>{row.noCheckIn}</td><td>{row.leave}</td><td>{row.holiday}</td><td>{row.present+row.late+row.noCheckIn+row.leave+row.holiday}</td></tr>)}
          {!monthlySummary.length&&<tr><td colSpan={8}>No staff records were found for this month.</td></tr>}
        </tbody></table></div>
      </>}
      <p className="form-hint">Only Monday–Friday are included. No Check-In means no attendance check-in was recorded; it is not automatically treated as a confirmed absence.</p>
    </div>}
    {isOwner && <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">OWNER REPORT</span><h3>Staff attendance report</h3><p>Missing check-ins are shown separately. Approved leave and school holidays are excluded from absence counts.</p></div><CalendarCheck size={22}/></div>
      <div className="attendance-controls">
        <label>From <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/></label>
        <label>To <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}/></label>
        <button className="primary-btn" type="button" onClick={loadReport} disabled={loading}><Clock3 size={16}/> {loading ? 'Loading…' : 'Generate Report'}</button>
      </div>
      {reportLoaded && <>
        <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10,margin:'14px 0'}}>
          {[['PRESENT',totals.present],['LATE',totals.late],['NO CHECK-IN',totals.noCheckIn],['APPROVED LEAVE',totals.leave],['SCHOOL HOLIDAY',totals.holiday]].map(([label,value])=><div className="panel" style={{padding:14}} key={String(label)}><span className="eyebrow">{label}</span><div style={{fontSize:26,fontWeight:750,marginTop:6}}>{value}</div></div>)}
        </div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
          <button type="button" className="quiet-btn" onClick={() => exportRowsCsv('Staff Attendance Report', 'staff-attendance-report', rows, columns)}><Download size={16}/> Export CSV</button>
          <button type="button" className="quiet-btn" onClick={() => printRowsPdf('Staff Attendance & Punctuality Report', rows, columns, 'Official start time: 7:30 AM Nigeria time')}><Download size={16}/> Print / Save PDF</button>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Date</th><th>Staff Member</th><th>Role</th><th>Check In</th><th>Check Out</th><th>Status</th></tr></thead>
          <tbody>{rows.map((row,index)=><tr key={row.staff_id + row.attendance_date + index}><td>{row.attendance_date}</td><td><strong>{row.staff_name}</strong></td><td>{row.staff_role.replaceAll('_',' ')}</td><td>{timeText(row.check_in_at)}</td><td>{timeText(row.check_out_at)}</td><td><strong>{row.attendance_status}</strong></td></tr>)}
          {!rows.length && <tr><td colSpan={6}>No staff records were found for this date range.</td></tr>}</tbody></table></div>
      </>}
      <p className="form-hint">Only Monday–Friday are included. A missing check-in is not a confirmed absence. Approved leave and recorded school holidays are identified separately.</p>
      <div className="panel" style={{padding:16,marginTop:18}}>
        <div className="panel-heading"><div><span className="eyebrow">SCHOOL CALENDAR</span><h3>Record a school holiday</h3><p>Dates recorded here will be marked School Holiday in the report.</p></div></div>
        <div className="attendance-controls">
          <label>From Date <input type="date" value={holidayFrom} onChange={e=>setHolidayFrom(e.target.value)}/></label>
          <label>To Date <input type="date" value={holidayTo} min={holidayFrom} onChange={e=>setHolidayTo(e.target.value)}/></label>
          <label>Holiday name <input value={holidayTitle} onChange={e=>setHolidayTitle(e.target.value)} placeholder="e.g. Public Holiday"/></label>
          <button className="primary-btn" type="button" disabled={busy || !holidayFrom || !holidayTo || holidayFrom>holidayTo || !holidayTitle.trim()} onClick={async()=>{setBusy(true);setError('');try{const {error:e}=await supabase.rpc('school_staff_add_holiday_range',{p_from:holidayFrom,p_to:holidayTo,p_title:holidayTitle});if(e)throw e;setHolidayTitle('');await loadManagementData();if(reportLoaded)await loadReport();setMessage('School holiday saved.');}catch(e){setError(e instanceof Error?e.message:'Holiday could not be saved.');}finally{setBusy(false);}}}>Save Holiday</button>
        </div>
        {holidays.length>0&&<div className="table-wrap"><table><thead><tr><th>From Date</th><th>To Date</th><th>Holiday</th><th>Action</th></tr></thead><tbody>{holidays.map(h=><tr key={h.holiday_date}><td>{h.holiday_date}</td><td>{h.holiday_end_date}</td><td>{h.holiday_title}</td><td><button className="quiet-btn" type="button" onClick={async()=>{setBusy(true);try{const {error:e}=await supabase.rpc('school_staff_remove_holiday',{p_date:h.holiday_date});if(e)throw e;await loadManagementData();if(reportLoaded)await loadReport();}catch(e){setError(e instanceof Error?e.message:'Holiday could not be removed.');}finally{setBusy(false);}}}>Remove</button></td></tr>)}</tbody></table></div>}
      </div>
      <div className="panel" style={{padding:16,marginTop:14}}>
        <div className="panel-heading"><div><span className="eyebrow">LEAVE APPROVAL</span><h3>Staff Leave Requests</h3><p>Review requests submitted by staff members.</p></div></div>
        <div className="table-wrap"><table><thead><tr><th>Staff Member</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {leaveRequests.map(l=><tr key={l.leave_id}><td>{l.staff_name}</td><td>{l.start_date}</td><td>{l.end_date}</td><td>{l.reason||'—'}</td><td><strong>{l.status}</strong>{l.review_note&&<div>{l.review_note}</div>}</td><td>{l.status==='Pending'?<div style={{display:'flex',gap:6,flexWrap:'wrap'}}><button className="primary-btn" type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const {error:e}=await supabase.rpc('school_staff_review_leave',{p_leave_id:l.leave_id,p_decision:'Approved',p_note:null});if(e)throw e;await loadManagementData();if(reportLoaded)await loadReport();setMessage('Leave request approved.');}catch(e){setError(e instanceof Error?e.message:'Request could not be approved.');}finally{setBusy(false);}}}>Approve</button><button className="quiet-btn" type="button" disabled={busy} onClick={async()=>{const note=window.prompt('Reason for rejection (optional):')||null;setBusy(true);setError('');try{const {error:e}=await supabase.rpc('school_staff_review_leave',{p_leave_id:l.leave_id,p_decision:'Rejected',p_note:note});if(e)throw e;await loadManagementData();setMessage('Leave request rejected.');}catch(e){setError(e instanceof Error?e.message:'Request could not be rejected.');}finally{setBusy(false);}}}>Reject</button></div>:'—'}</td></tr>)}
          {!leaveRequests.length&&<tr><td colSpan={6}>No leave requests found.</td></tr>}
        </tbody></table></div>
      </div>
      <div className="panel" style={{padding:16,marginTop:14}}>
        <div className="panel-heading"><div><span className="eyebrow">STAFF LEAVE</span><h3>Record approved staff leave</h3><p>Approved leave will appear separately instead of No Check-In.</p></div></div>
        <div className="attendance-controls">
          <label>Staff member <select value={leaveStaffId} onChange={e=>setLeaveStaffId(e.target.value)}><option value="">Select staff</option>{staffDirectory.map(st=><option key={st.staff_id} value={st.staff_id}>{st.staff_name} · {st.staff_role.replaceAll('_',' ')}</option>)}</select></label>
          <label>From <input type="date" value={leaveFrom} onChange={e=>setLeaveFrom(e.target.value)}/></label>
          <label>To <input type="date" value={leaveTo} onChange={e=>setLeaveTo(e.target.value)}/></label>
          <label>Reason <input value={leaveReason} onChange={e=>setLeaveReason(e.target.value)} placeholder="Optional"/></label>
          <button className="primary-btn" type="button" disabled={busy || !leaveStaffId || !leaveFrom || !leaveTo || leaveFrom>leaveTo} onClick={async()=>{setBusy(true);setError('');try{const {error:e}=await supabase.rpc('school_staff_record_leave',{p_staff_id:leaveStaffId,p_from:leaveFrom,p_to:leaveTo,p_reason:leaveReason||null});if(e)throw e;setLeaveReason('');await loadManagementData();if(reportLoaded)await loadReport();setMessage('Approved staff leave saved.');}catch(e){setError(e instanceof Error?e.message:'Staff leave could not be saved.');}finally{setBusy(false);}}}>Save Approved Leave</button>
        </div>
        {leaveRows.length>0&&<div className="table-wrap"><table><thead><tr><th>Staff Member</th><th>From</th><th>To</th><th>Reason</th><th>Action</th></tr></thead><tbody>{leaveRows.map(l=><tr key={l.leave_id}><td>{l.staff_name}</td><td>{l.start_date}</td><td>{l.end_date}</td><td>{l.reason||'—'}</td><td><button className="quiet-btn" type="button" onClick={async()=>{setBusy(true);try{const {error:e}=await supabase.rpc('school_staff_remove_leave',{p_leave_id:l.leave_id});if(e)throw e;await loadManagementData();if(reportLoaded)await loadReport();}catch(e){setError(e instanceof Error?e.message:'Leave could not be removed.');}finally{setBusy(false);}}}>Remove</button></td></tr>)}</tbody></table></div>}
      </div>
    </div>}
  </section>;
}
