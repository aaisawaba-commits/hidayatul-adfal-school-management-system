import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from './supabase';

type DeletionRecord = {
  id: string;
  account_type: 'staff' | 'parent';
  deleted_account_name: string;
  deleted_account_email: string | null;
  deleted_account_role: string | null;
  deleted_account_id: string;
  actor_name: string;
  deleted_at: string;
};

export default function AccountDeletionHistory() {
  const [records, setRecords] = useState<DeletionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Your session has expired. Sign in again.');
      const { data, error: invokeError } = await supabase.functions.invoke('account-requests', {
        body: { action: 'list-deletion-history' },
        headers: { Authorization: 'Bearer ' + token },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setRecords(data?.history || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account deletion history could not be loaded.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <section className="page-content">
      <div className="section-intro">
        <div><span className="eyebrow">SECURITY & ACCOUNTABILITY</span><h2>Account Deletion History</h2><p>Review permanently deleted Staff and Parent Accounts, who deleted them, and when.</p></div>
        <span className="count-pill">{records.length} RECORDS</span>
      </div>
      <div className="panel form-panel">
        <div className="panel-heading">
          <div><span className="eyebrow">AUDIT LOG</span><h3>Recent account deletions</h3><p>History is retained separately from the deleted sign-in account.</p></div>
          <button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>{loading ? 'Refreshing…' : 'Refresh'}</button>
        </div>
        {error && <div className="error-box">{error}</div>}
        {loading && records.length === 0 ? <p className="form-hint">Loading deletion history…</p> : records.length === 0 ? <p className="form-hint">No permanent account deletions have been recorded yet.</p> : (
          <div className="parent-link-list">
            {records.map(record => (
              <article className="account-request-row" key={record.id}>
                <div className="account-request-details">
                  <b>{record.deleted_account_name}</b>
                  <span>{record.deleted_account_email || 'Email unavailable'} · {record.account_type === 'parent' ? 'Parent Account' : 'Staff Account'}</span>
                  <small>{record.deleted_account_role || 'Role unavailable'} · Account ID: {record.deleted_account_id}</small>
                </div>
                <div className="account-request-details">
                  <b>Deleted by: {record.actor_name}</b>
                  <small>{new Date(record.deleted_at).toLocaleString('en-GB')}</small>
                </div>
                <Trash2 size={18}/>
              </article>
            ))}
          </div>
        )}
        <p className="form-hint">This log is visible only to the Owner, Principal and Headmaster. It does not restore deleted accounts.</p>
      </div>
    </section>
  );
}
