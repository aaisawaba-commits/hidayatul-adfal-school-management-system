import { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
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

export default function StaffActivityAudit() {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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

  const filtered = useMemo(() => rows.filter(row => {
    const day = row.created_at.slice(0, 10);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    const haystack = [row.actor_name, row.action, row.entity_type, row.class_name, row.section, row.details?.subject, row.details?.session, row.details?.term, row.entity_id, ...(row.details?.changed_fields || [])].join(' ').toLowerCase();
    return !search.trim() || haystack.includes(search.trim().toLowerCase());
  }), [rows, search, fromDate, toDate]);

  const columns: ExportColumn[] = [
    { label: 'Date', value: row => row.created_at },
    { label: 'Staff Name', value: row => row.actor_name || 'Unknown staff' },
    { label: 'Action', value: row => label(row.action) },
    { label: 'Record Type', value: row => label(row.entity_type) },
    { label: 'Class', value: row => row.class_name || '' },
    { label: 'Section', value: row => row.section || '' },
    { label: 'Details', value: row => (row.details?.changed_fields || []).join(', ') },
  ];

  return (
    <section className="page-content">
      <div className="section-intro">
        <div><span className="eyebrow">SCHOOL ACCOUNTABILITY</span><h2>Staff Activity Audit Log</h2><p>Review important changes made to school records by staff members.</p></div>
        <span className="count-pill">{filtered.length} ACTIVITY RECORDS</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <div className="panel form-panel">
        <div className="panel-heading">
          <div><span className="eyebrow">AUDIT HISTORY</span><h3>Staff activity</h3><p>Records are read-only and cannot be edited or deleted from this screen.</p></div>
          <button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>{loading ? 'Loading…' : 'Refresh history'}</button>
        </div>
        <div className="fees-grid">
          <label>Search staff or activity<div className="search-field"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Staff, action, class, subject or session"/></div></label>
          <label>From date<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label>
          <label>To date<input type="date" min={fromDate || undefined} value={toDate} onChange={event => setToDate(event.target.value)}/></label>
        </div>
        <div className="panel-actions" style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:14}}>
          <button type="button" className="quiet-btn" onClick={() => exportRowsCsv('Staff Activity Audit','staff-activity-audit',filtered,columns)} disabled={!filtered.length}><Download size={15}/>Export Excel</button>
          <button type="button" className="quiet-btn" onClick={() => printRowsPdf('Staff Activity Audit',filtered,columns,'Hidayatul Adfal Group of School')} disabled={!filtered.length}>Print / Save PDF</button>
        </div>
        <div className="table-wrap" style={{marginTop:14}}>
          <table><thead><tr><th>Date & Time</th><th>Staff Name</th><th>Action</th><th>Record</th><th>Class</th><th>Details</th></tr></thead>
            <tbody>{filtered.map(row => <tr key={row.id}>
              <td>{new Date(row.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</td>
              <td>{row.actor_name}</td><td>{label(row.action)}</td><td>{label(row.entity_type)}</td><td>{row.class_name || '—'}</td>
              <td>{[row.details?.subject,row.details?.session,row.details?.term,(row.details?.changed_fields || []).join(', ')].filter(Boolean).join(' · ') || 'Record change'}</td>
            </tr>)}{!filtered.length && <tr><td colSpan={6}>{loading ? 'Loading activity history…' : 'No activity records match this search.'}</td></tr>}</tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
