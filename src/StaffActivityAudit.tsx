import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type ActivityRow = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  section: string | null;
  class_name: string | null;
  details: Record<string, any>;
  created_at: string;
  actor_name?: string;
};

const label = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, char => char.toUpperCase());
const dateTime = (value: string) => new Date(value).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' });
const dateKey = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(typeof value === 'string' ? new Date(value) : value);

export default function StaffActivityAudit() {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [search, setSearch] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [staffReportFilter, setStaffReportFilter] = useState('');
  const [rankingPeriod, setRankingPeriod] = useState<'all' | 'today' | '7days'>('7days');
  const [actionFilter, setActionFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pageSize = 50;

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: queryError } = await supabase
        .from('school_activity_audit_logs')
        .select('id,actor_id,action,entity_type,entity_id,section,class_name,details,created_at')
        .order('created_at', { ascending: false })
        .limit(1000);
      if (queryError) throw queryError;
      const logs = (data || []) as ActivityRow[];
      const actorIds = [...new Set(logs.map(row => row.actor_id).filter(Boolean))] as string[];
      const { data: profiles, error: profilesError } = actorIds.length
        ? await supabase.from('profiles').select('id,full_name,email').in('id', actorIds)
        : { data: [], error: null };
      if (profilesError) throw profilesError;
      const names = new Map((profiles || []).map((profile: any) => [profile.id, profile.full_name || profile.email || 'Unknown staff']));
      setRows(logs.map(row => ({ ...row, actor_name: row.actor_id ? names.get(row.actor_id) || 'Unknown staff' : 'System' })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activity history could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const staffOptions = useMemo(() => [...new Set(rows.map(row => row.actor_name || 'Unknown staff'))].sort(), [rows]);
  const actionOptions = useMemo(() => [...new Set(rows.map(row => row.action))].sort(), [rows]);
  const classOptions = useMemo(() => [...new Set(rows.map(row => row.class_name).filter(Boolean) as string[])].sort(), [rows]);

  const filtered = useMemo(() => rows.filter(row => {
    const day = row.created_at.slice(0, 10);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    if (staffFilter && row.actor_name !== staffFilter) return false;
    if (actionFilter && row.action !== actionFilter) return false;
    if (classFilter && row.class_name !== classFilter) return false;
    const haystack = [row.actor_name, row.action, row.entity_type, row.class_name, row.section, row.details?.subject, row.details?.session, row.details?.term, row.details?.staff_name, row.details?.staff_role, row.details?.payroll_month, row.details?.payment_status, row.details?.effective_from, row.entity_id, ...(row.details?.changed_fields || [])].join(' ').toLowerCase();
    return !search.trim() || haystack.includes(search.trim().toLowerCase());
  }), [rows, search, fromDate, toDate, staffFilter, actionFilter, classFilter]);

  useEffect(() => { setPage(1); }, [search, fromDate, toDate, staffFilter, actionFilter, classFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const summary = useMemo(() => {
    const today = dateKey(new Date());
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      return dateKey(date);
    });
    const dailyCounts = days.map(day => ({
      day,
      label: new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short' }).format(new Date(day + 'T12:00:00')),
      count: rows.filter(row => dateKey(row.created_at) === day).length,
    }));
    const actionCounts = new Map<string, number>();
    rows.forEach(row => actionCounts.set(row.action, (actionCounts.get(row.action) || 0) + 1));
    const topActions = [...actionCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    return {
      total: rows.length,
      today: rows.filter(row => dateKey(row.created_at) === today).length,
      lastSevenDays: dailyCounts.reduce((sum, item) => sum + item.count, 0),
      staff: new Set(rows.map(row => row.actor_id).filter(Boolean)).size,
      dailyCounts,
      topActions,
      peak: Math.max(1, ...dailyCounts.map(item => item.count)),
    };
  }, [rows]);

  const staffReportRows = useMemo(() => rows.filter(row => !staffReportFilter || row.actor_name === staffReportFilter), [rows, staffReportFilter]);
  const staffReportSummary = useMemo(() => {
    const today = dateKey(new Date());
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const start = dateKey(sevenDaysAgo);
    const counts = new Map<string, number>();
    staffReportRows.forEach(row => counts.set(row.action, (counts.get(row.action) || 0) + 1));
    return {
      total: staffReportRows.length,
      today: staffReportRows.filter(row => dateKey(row.created_at) === today).length,
      lastSevenDays: staffReportRows.filter(row => dateKey(row.created_at) >= start).length,
      actions: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
      latest: staffReportRows[0] || null,
    };
  }, [staffReportRows]);

  const staffPerformance = useMemo(() => {
    const today = new Date();
    const currentStartDate = new Date(today);
    currentStartDate.setDate(currentStartDate.getDate() - 6);
    const previousStartDate = new Date(today);
    previousStartDate.setDate(previousStartDate.getDate() - 13);
    const previousEndDate = new Date(today);
    previousEndDate.setDate(previousEndDate.getDate() - 7);
    const currentStart = dateKey(currentStartDate);
    const previousStart = dateKey(previousStartDate);
    const previousEnd = dateKey(previousEndDate);
    const grouped = new Map<string, { id: string; name: string; current: number; previous: number; lastActive: string }>();
    rows.forEach(row => {
      if (!row.actor_id) return;
      const day = dateKey(row.created_at);
      if (day < previousStart) return;
      const item = grouped.get(row.actor_id) || { id: row.actor_id, name: row.actor_name || 'Unknown staff', current: 0, previous: 0, lastActive: row.created_at };
      if (day >= currentStart) item.current += 1;
      else if (day <= previousEnd) item.previous += 1;
      if (new Date(row.created_at).getTime() > new Date(item.lastActive).getTime()) item.lastActive = row.created_at;
      grouped.set(row.actor_id, item);
    });
    return [...grouped.values()].sort((a, b) => b.current - a.current || b.previous - a.previous || a.name.localeCompare(b.name));
  }, [rows]);

  const staffRanking = useMemo(() => {
    const today = dateKey(new Date());
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 6);
    const weekStart = dateKey(startDate);
    const grouped = new Map<string, { id: string; name: string; count: number; lastActive: string }>();
    rows.forEach(row => {
      if (!row.actor_id) return;
      const day = dateKey(row.created_at);
      if (rankingPeriod === 'today' && day !== today) return;
      if (rankingPeriod === '7days' && day < weekStart) return;
      const current = grouped.get(row.actor_id) || {
        id: row.actor_id,
        name: row.actor_name || 'Unknown staff',
        count: 0,
        lastActive: row.created_at,
      };
      current.count += 1;
      if (new Date(row.created_at).getTime() > new Date(current.lastActive).getTime()) current.lastActive = row.created_at;
      grouped.set(row.actor_id, current);
    });
    return [...grouped.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 10);
  }, [rows, rankingPeriod]);

  const clearFilters = () => {
    setSearch(''); setStaffFilter(''); setActionFilter(''); setClassFilter('');
    setFromDate(''); setToDate(''); setExpandedId(null);
  };

  const columns: ExportColumn[] = [
    { label: 'Date & Time', value: row => dateTime(row.created_at) },
    { label: 'Staff Name', value: row => row.actor_name || 'Unknown staff' },
    { label: 'Action', value: row => label(row.action) },
    { label: 'Record Type', value: row => label(row.entity_type) },
    { label: 'Class', value: row => row.class_name || '' },
    { label: 'Section', value: row => row.section || '' },
    { label: 'Details', value: row => [row.details?.staff_name, row.details?.payroll_month, row.details?.payment_status, ...(row.details?.changed_fields || [])].filter(Boolean).join(', ') },
  ];

  return (
    <section className="page-content">
      <div className="section-intro">
        <div><span className="eyebrow">SCHOOL ACCOUNTABILITY</span><h2>Staff Activity Audit Log</h2><p>Review important changes made to school records by staff members.</p></div>
        <span className="count-pill">{filtered.length} MATCHING RECORDS</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12,marginBottom:14}}>
        {[
          { label: 'AUDIT RECORDS LOADED', value: summary.total, note: 'Latest records available' },
          { label: 'ACTIVITY TODAY', value: summary.today, note: 'Nigeria time' },
          { label: 'LAST 7 DAYS', value: summary.lastSevenDays, note: 'Recent activity' },
          { label: 'STAFF MEMBERS', value: summary.staff, note: 'Unique staff accounts' },
        ].map(card => <div key={card.label} className="panel" style={{padding:16}}>
          <span className="eyebrow">{card.label}</span>
          <div style={{fontSize:28,fontWeight:750,lineHeight:1.25,margin:'8px 0 4px'}}>{card.value.toLocaleString()}</div>
          <span className="muted-text" style={{fontSize:12}}>{card.note}</span>
        </div>)}
      </div>
      <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:12,marginBottom:14}}>
        <div className="panel" style={{padding:16}}>
          <div className="panel-heading" style={{marginBottom:12}}><div><span className="eyebrow">ACTIVITY TREND</span><h3>Last 7 days</h3></div></div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(7,minmax(0,1fr))',gap:8,alignItems:'end',minHeight:112}}>
            {summary.dailyCounts.map(item => <div key={item.day} style={{display:'flex',flexDirection:'column',alignItems:'center',gap:6,minWidth:0}}>
              <strong style={{fontSize:12}}>{item.count}</strong>
              <div title={item.day + ': ' + item.count + ' activities'} style={{height:Math.max(5,Math.round((item.count / summary.peak) * 64)),width:'100%',maxWidth:28,borderRadius:'5px 5px 2px 2px',background:'var(--accent, #2563eb)',opacity:item.count ? 0.9 : 0.2}}/>
              <span className="muted-text" style={{fontSize:10}}>{item.label}</span>
            </div>)}
          </div>
        </div>
        <div className="panel" style={{padding:16}}>
          <div className="panel-heading" style={{marginBottom:12}}><div><span className="eyebrow">MOST COMMON ACTIONS</span><h3>Activity breakdown</h3></div></div>
          {summary.topActions.length ? <div style={{display:'grid',gap:12}}>
            {summary.topActions.map(([action,count]) => <div key={action}>
              <div style={{display:'flex',justifyContent:'space-between',gap:10,marginBottom:5}}><span>{label(action)}</span><strong>{count}</strong></div>
              <div style={{height:7,borderRadius:8,background:'var(--border-color, #e5e7eb)',overflow:'hidden'}}><div style={{height:'100%',width:(count / summary.total * 100)+'%',borderRadius:8,background:'var(--accent, #2563eb)'}}/></div>
            </div>)}
          </div> : <p className="muted-text">No activity has been recorded yet.</p>}
        </div>
      </div>
      <div className="panel" style={{padding:16,marginBottom:14}}>
        <div className="panel-heading" style={{marginBottom:12}}>
          <div><span className="eyebrow">STAFF ACTIVITY RANKING</span><h3>Most active staff members</h3><p>Ranked by recorded audit activity, not by work quality.</p></div>
          <select aria-label="Ranking period" value={rankingPeriod} onChange={event => setRankingPeriod(event.target.value as 'all' | 'today' | '7days')} style={{maxWidth:180}}>
            <option value="today">Today</option><option value="7days">Last 7 days</option><option value="all">All loaded records</option>
          </select>
        </div>
        <div className="table-wrap">
          <table><thead><tr><th>Rank</th><th>Staff Member</th><th>Activities</th><th>Last Active</th></tr></thead>
            <tbody>{staffRanking.map((staff,index) => <tr key={staff.id}>
              <td><strong>{index + 1}</strong></td><td>{staff.name}</td><td><strong>{staff.count.toLocaleString()}</strong></td><td>{dateTime(staff.lastActive)}</td>
            </tr>)}
            {!staffRanking.length && <tr><td colSpan={4}>No staff activity is available for this period.</td></tr>}</tbody>
          </table>
        </div>
        <p className="muted-text" style={{fontSize:12,marginTop:10}}>Ranking uses the latest {rows.length.toLocaleString()} audit records currently loaded. System-generated entries are excluded.</p>
      </div>
      <div className="panel" style={{padding:16,marginBottom:14}}>
        <div className="panel-heading" style={{marginBottom:12}}>
          <div><span className="eyebrow">STAFF PERFORMANCE SUMMARY</span><h3>Weekly activity comparison</h3><p>Compare each staff member's recorded activity over the last 7 days with the previous 7 days. This measures audit activity, not work quality.</p></div>
        </div>
        <div className="table-wrap">
          <table><thead><tr><th>Staff Member</th><th>Last 7 Days</th><th>Previous 7 Days</th><th>Change</th><th>Last Active</th></tr></thead>
            <tbody>{staffPerformance.map(staff => {
              const difference = staff.current - staff.previous;
              const change = staff.previous ? Math.round((difference / staff.previous) * 100) : staff.current ? null : 0;
              return <tr key={staff.id}>
                <td><strong>{staff.name}</strong></td>
                <td>{staff.current.toLocaleString()}</td>
                <td>{staff.previous.toLocaleString()}</td>
                <td><strong>{difference > 0 ? '+' : ''}{difference.toLocaleString()}</strong>{change === null ? <span className="muted-text"> · New activity</span> : <span className="muted-text"> · {change > 0 ? '+' : ''}{change}%</span>}</td>
                <td>{dateTime(staff.lastActive)}</td>
              </tr>;
            })}
            {!staffPerformance.length && <tr><td colSpan={5}>No staff activity is available for the last 14 days.</td></tr>}</tbody>
          </table>
        </div>
        <p className="muted-text" style={{fontSize:12,marginTop:10}}>Based on the latest {rows.length.toLocaleString()} audit records loaded. Staff without recorded activity in the last 14 days are not listed.</p>
      </div>
      <div className="panel" style={{padding:16,marginBottom:14}}>
        <div className="panel-heading" style={{marginBottom:12}}>
          <div><span className="eyebrow">INDIVIDUAL STAFF REPORT</span><h3>Staff performance overview</h3><p>Review activity totals and recent actions for one staff member.</p></div>
          <select aria-label="Select staff for report" value={staffReportFilter} onChange={event => setStaffReportFilter(event.target.value)} style={{maxWidth:240}}>
            <option value="">All staff members</option>{staffOptions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
          {[{label:'TOTAL ACTIVITIES',value:staffReportSummary.total},{label:'ACTIVITY TODAY',value:staffReportSummary.today},{label:'LAST 7 DAYS',value:staffReportSummary.lastSevenDays}].map(item =>
            <div key={item.label} style={{padding:12,border:'1px solid var(--border-color, #e5e7eb)',borderRadius:10}}>
              <span className="eyebrow">{item.label}</span><div style={{fontSize:24,fontWeight:750,marginTop:6}}>{item.value.toLocaleString()}</div>
            </div>)}
        </div>
        <div className="fees-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:16,marginTop:14}}>
          <div><strong>Most frequent activities</strong>
            {staffReportSummary.actions.length ? <div style={{display:'grid',gap:9,marginTop:10}}>{staffReportSummary.actions.map(([action,count]) =>
              <div key={action}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><span>{label(action)}</span><strong>{count}</strong></div>
                <div style={{height:6,background:'var(--border-color, #e5e7eb)',borderRadius:8,marginTop:4,overflow:'hidden'}}><div style={{height:'100%',width:(count / Math.max(1,staffReportSummary.total) * 100)+'%',background:'var(--accent, #2563eb)'}}/></div>
              </div>)}</div> : <p className="muted-text">No activity is available for this selection.</p>}
          </div>
          <div><strong>Most recent activity</strong>
            {staffReportSummary.latest ? <div style={{marginTop:10,padding:12,background:'var(--surface-secondary, rgba(127,127,127,.08))',borderRadius:10}}>
              <div><strong>{staffReportSummary.latest.actor_name}</strong> · {label(staffReportSummary.latest.action)}</div>
              <div className="muted-text" style={{fontSize:12,marginTop:5}}>{dateTime(staffReportSummary.latest.created_at)}</div>
              <div style={{marginTop:6}}>{label(staffReportSummary.latest.entity_type)}{staffReportSummary.latest.class_name ? ' · '+staffReportSummary.latest.class_name : ''}</div>
            </div> : <p className="muted-text">No recent activity found.</p>}
          </div>
        </div>
        <div style={{marginTop:14}}>
          <strong>Recent activity timeline</strong>
          {staffReportRows.length ? <div style={{display:'grid',gap:8,marginTop:9}}>
            {staffReportRows.slice(0,8).map(row => <div key={row.id} style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',padding:'8px 0',borderBottom:'1px solid var(--border-color, #e5e7eb)'}}>
              <div><strong>{label(row.action)}</strong><div className="muted-text" style={{fontSize:12}}>{label(row.entity_type)}{row.class_name ? ' · '+row.class_name : ''}</div></div>
              <span className="muted-text" style={{fontSize:12,textAlign:'right'}}>{dateTime(row.created_at)}</span>
            </div>)}
          </div> : <p className="muted-text">No activity has been recorded yet.</p>}
        </div>
      </div>
      <div className="panel form-panel">
        <div className="panel-heading">
          <div><span className="eyebrow">AUDIT HISTORY</span><h3>Staff activity</h3><p>Records are read-only and cannot be edited or deleted from this screen.</p></div>
          <button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>{loading ? 'Loading…' : 'Refresh history'}</button>
        </div>
        <div className="fees-grid">
          <label>Search staff or activity<div className="search-field"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Staff, action, class, subject or session"/></div></label>
          <label>Staff member<select value={staffFilter} onChange={event => setStaffFilter(event.target.value)}><option value="">All staff</option>{staffOptions.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
          <label>Activity type<select value={actionFilter} onChange={event => setActionFilter(event.target.value)}><option value="">All activities</option>{actionOptions.map(action => <option key={action} value={action}>{label(action)}</option>)}</select></label>
          <label>Class<select value={classFilter} onChange={event => setClassFilter(event.target.value)}><option value="">All classes</option>{classOptions.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
          <label>From date<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label>
          <label>To date<input type="date" min={fromDate || undefined} value={toDate} onChange={event => setToDate(event.target.value)}/></label>
        </div>
        <div className="panel-actions" style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:14}}>
          <button type="button" className="quiet-btn" onClick={clearFilters}>Clear filters</button>
          <button type="button" className="quiet-btn" onClick={() => exportRowsCsv('Staff Activity Audit','staff-activity-audit',filtered,columns)} disabled={!filtered.length}><Download size={15}/>Export Excel</button>
          <button type="button" className="quiet-btn" onClick={() => printRowsPdf('Staff Activity Audit',filtered,columns,'Hidayatul Adfal Group of School')} disabled={!filtered.length}>Print / Save PDF</button>
        </div>
        <div className="table-wrap" style={{marginTop:14}}>
          <table><thead><tr><th>Date & Time</th><th>Staff Name</th><th>Action</th><th>Record</th><th>Class</th><th>Details</th><th>More</th></tr></thead>
            <tbody>{pageRows.map(row => <Fragment key={row.id}><tr>
              <td>{dateTime(row.created_at)}</td>
              <td>{row.actor_name}</td><td>{label(row.action)}</td><td>{label(row.entity_type)}</td><td>{row.class_name || '—'}</td>
              <td>{[row.details?.staff_name,row.details?.payroll_month,row.details?.payment_status,row.details?.subject,row.details?.session,row.details?.term,(row.details?.changed_fields || []).join(', ')].filter(Boolean).join(' · ') || 'Record change'}</td>
              <td><button type="button" className="quiet-btn" onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}>{expandedId === row.id ? 'Hide' : 'View'}</button></td>
            </tr>{expandedId === row.id && <tr key={row.id + '-details'}><td colSpan={7}>
              <strong>Activity details</strong>
              {(row.details?.staff_name || row.details?.payroll_month || row.details?.payment_status || row.details?.effective_from) && <div style={{display:'flex',gap:16,flexWrap:'wrap',marginTop:10}}>
                {row.details?.staff_name && <span><strong>Staff:</strong> {row.details.staff_name}</span>}
                {row.details?.staff_role && <span><strong>Role:</strong> {label(row.details.staff_role)}</span>}
                {row.details?.payroll_month && <span><strong>Payroll month:</strong> {row.details.payroll_month.slice(0,7)}</span>}
                {row.details?.payment_status && <span><strong>Payment status:</strong> {row.details.payment_status}</span>}
                {row.details?.effective_from && <span><strong>Effective from:</strong> {row.details.effective_from}</span>}
              </div>}
              <div style={{marginTop:10}}>
                <strong>Changed fields</strong>
                <p className="muted-text" style={{marginTop:6}}>For privacy, this audit view records which fields changed, not the private before-and-after contents.</p>
                <ul style={{margin:'8px 0',paddingLeft:22}}>
                  {(row.details?.changed_fields || []).length
                    ? row.details.changed_fields.map((field: string) => <li key={field}>{label(field)}</li>)
                    : <li>No field-level details are available for this older record.</li>}
                </ul>
              </div>
            </td></tr>}</Fragment>)}{!pageRows.length && <tr><td colSpan={7}>{loading ? 'Loading activity history…' : 'No activity records match these filters.'}</td></tr>}</tbody>
          </table>
        </div>
        <div className="panel-actions" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,marginTop:14}}>
          <span className="muted-text">Showing {filtered.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filtered.length)} of {filtered.length} records · 50 per page</span>
          <div style={{display:'flex',gap:8}}>
            <button type="button" className="quiet-btn" onClick={() => {setPage(value => Math.max(1, value - 1));setExpandedId(null);}} disabled={page <= 1}><ChevronLeft size={15}/>Previous</button>
            <span style={{alignSelf:'center'}}>Page {page} of {pageCount}</span>
            <button type="button" className="quiet-btn" onClick={() => {setPage(value => Math.min(pageCount, value + 1));setExpandedId(null);}} disabled={page >= pageCount}><ChevronRight size={15}/>Next</button>
          </div>
        </div>
      </div>
    </section>
  );
}
