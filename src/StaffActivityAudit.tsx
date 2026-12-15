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
const valueText = (value: any) => value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);

export default function StaffActivityAudit() {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [search, setSearch] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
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
    const haystack = [row.actor_name, row.action, row.entity_type, row.class_name, row.section, row.details?.subject, row.details?.session, row.details?.term, row.entity_id, ...(row.details?.changed_fields || [])].join(' ').toLowerCase();
    return !search.trim() || haystack.includes(search.trim().toLowerCase());
  }), [rows, search, fromDate, toDate, staffFilter, actionFilter, classFilter]);

  useEffect(() => { setPage(1); }, [search, fromDate, toDate, staffFilter, actionFilter, classFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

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
    { label: 'Details', value: row => (row.details?.changed_fields || []).join(', ') },
    { label: 'Old Values', value: row => JSON.stringify(row.details?.old_values || {}) },
    { label: 'New Values', value: row => JSON.stringify(row.details?.new_values || {}) },
  ];

  return (
    <section className="page-content">
      <div className="section-intro">
        <div><span className="eyebrow">SCHOOL ACCOUNTABILITY</span><h2>Staff Activity Audit Log</h2><p>Review important changes made to school records by staff members.</p></div>
        <span className="count-pill">{filtered.length} MATCHING RECORDS</span>
      </div>
      {error && <div className="error-box">{error}</div>}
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
              <td>{[row.details?.subject,row.details?.session,row.details?.term,(row.details?.changed_fields || []).join(', ')].filter(Boolean).join(' · ') || 'Record change'}</td>
              <td><button type="button" className="quiet-btn" onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}>{expandedId === row.id ? 'Hide' : 'View'}</button></td>
            </tr>{expandedId === row.id && <tr key={row.id + '-details'}><td colSpan={7}>
              <strong>Activity details</strong>
              <div style={{marginTop:10,overflowX:'auto'}}>
                <table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
                  <tbody>{[...new Set([...Object.keys(row.details?.old_values || {}), ...Object.keys(row.details?.new_values || {})])].map(field => <tr key={field}>
                    <td><strong>{label(field)}</strong></td>
                    <td>{valueText(row.details?.old_values?.[field])}</td>
                    <td>{valueText(row.details?.new_values?.[field])}</td>
                  </tr>)}
                  {!Object.keys(row.details?.old_values || {}).length && !Object.keys(row.details?.new_values || {}).length && <tr><td colSpan={3}>No before-and-after values are available for this record. New tracking starts after the database update is applied.</td></tr>}
                  </tbody>
                </table>
              </div>
              <details style={{marginTop:10}}><summary>View raw activity data</summary><pre style={{whiteSpace:'pre-wrap',margin:'8px 0',fontSize:12}}>{JSON.stringify({record_id:row.entity_id,section:row.section,...row.details}, null, 2)}</pre></details>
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
