import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { CheckCircle2, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from './supabase';

type RequestForm = { fullName: string; email: string; requestedType: 'staff' | 'parent'; requestedSection: 'primary' | 'junior' | 'senior' | 'all' };
const invokeAccountRequests = async (body: Record<string, unknown>, publicRequest = false) => {
  const headers: Record<string, string> = {};
  if (!publicRequest) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    const token = data.session?.access_token;
    if (!token) throw new Error('Your session has expired. Sign in again.');
    headers.Authorization = 'Bearer ' + token;
  }
  const { data, error } = await supabase.functions.invoke('account-requests', { body, headers });
  if (error) throw new Error(error.message || 'The request could not be completed.');
  if (data?.error) throw new Error(data.error);
  return data;
};

export function PublicAccountSignup() {
  const [form, setForm] = useState<RequestForm>({ fullName: '', email: '', requestedType: 'staff', requestedSection: 'primary' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try {
      const result = await invokeAccountRequests({ action: 'submit-request', ...form }, true);
      setMessage(result.message || 'Your account request has been submitted.');
      setForm({ fullName: '', email: '', requestedType: 'staff', requestedSection: 'primary' });
    } catch (err) { setError(err instanceof Error ? err.message : 'Your request could not be submitted.'); }
    finally { setBusy(false); }
  };
  return (
    <main className="access-page">
      <div className="access-card account-request-card">
        <div className="brand-mark"><ShieldCheck /></div>
        <span className="eyebrow">HIDAYATUL ADFAL GROUP OF SCHOOL</span>
        <h2>Request an account</h2>
        <p>Submit your details for school management review. You will receive an email with account setup instructions if your request is approved.</p>
        <form onSubmit={submit}>
          <Field label="Full name"><input required minLength={2} maxLength={120} autoComplete="name" value={form.fullName} onChange={e => setForm(v => ({ ...v, fullName: e.target.value }))} placeholder="Enter your full name" /></Field>
          <Field label="Email address"><input required type="email" autoComplete="email" value={form.email} onChange={e => setForm(v => ({ ...v, email: e.target.value }))} placeholder="name@example.com" /></Field>
          <Field label="Account type"><select value={form.requestedType} onChange={e => setForm(v => ({ ...v, requestedType: e.target.value as RequestForm['requestedType'] }))}><option value="staff">Staff</option><option value="parent">Parent</option></select></Field>
          <Field label="School section"><select value={form.requestedSection} onChange={e => setForm(v => ({ ...v, requestedSection: e.target.value as RequestForm['requestedSection'] }))}><option value="primary">Primary</option><option value="junior">Junior</option><option value="senior">Senior</option><option value="all">All Sections</option></select></Field>
          <button className="primary-btn full-btn" disabled={busy || !form.fullName.trim() || !form.email.trim()}>{busy ? 'Submitting request…' : 'Submit account request'}</button>
        </form>
        {message && <div className="notice-banner"><CheckCircle2 size={16} />{message}</div>}
        {error && <div className="error-box">{error}</div>}
        <a href={import.meta.env.BASE_URL} className="quiet-btn">Back to sign in</a>
      </div>
    </main>
  );
}

const sectionRoles: Record<string, { value: string; label: string }[]> = {
  primary: [{ value: 'teacher', label: 'Teacher' }, { value: 'accountant_primary', label: 'Accountant · Primary' }, { value: 'exam_officer_primary', label: 'Exam Officer · Primary' }, { value: 'admission_officer_primary', label: 'Admission Officer · Primary' }, { value: 'headmaster_primary', label: 'Headmaster · Primary' }],
  junior: [{ value: 'teacher', label: 'Teacher' }, { value: 'accountant_junior', label: 'Accountant · Junior' }, { value: 'exam_officer_junior', label: 'Exam Officer · Junior' }, { value: 'admission_officer_junior', label: 'Admission Officer · Junior' }, { value: 'principal_junior', label: 'Principal Junior' }],
  senior: [{ value: 'teacher', label: 'Teacher' }, { value: 'accountant_senior', label: 'Accountant · Senior' }, { value: 'exam_officer', label: 'Exam Officer · Senior' }, { value: 'admission_officer_senior', label: 'Admission Officer · Senior' }, { value: 'principal_senior', label: 'Principal Senior' }],
  all: [{ value: 'teacher', label: 'Teacher' }],
};
const sectionLabel = (value: string) => ({ primary: 'Primary', junior: 'Junior', senior: 'Senior', all: 'All Sections' }[value] || value);
const roleOptionsFor = (request: any, actorRole: string) => {
  const options = sectionRoles[request.requested_section] || sectionRoles.all;
  const rank: Record<string, number> = { owner: 100, principal: 95, headmaster: 90, principal_junior: 85, principal_senior: 85, headmaster_primary: 85, accountant_primary: 75, accountant_junior: 75, accountant_senior: 75, exam_officer_primary: 70, exam_officer_junior: 70, exam_officer: 70, admission_officer_primary: 60, admission_officer_junior: 60, admission_officer_senior: 60, teacher: 10 };
  const actorRank = rank[actorRole] || 0;
  const global = ['owner', 'principal', 'headmaster'].includes(actorRole);
  return options.filter(option => global || (rank[option.value] || 999) < actorRank);
};

export function AccountApprovals({ role }: { role: string }) {
  const [requests, setRequests] = useState<any[]>([]);
  const [approvedStaff, setApprovedStaff] = useState<any[]>([]);
  const [emailDrafts, setEmailDrafts] = useState<Record<string, string>>({});
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const [data, approvedData] = await Promise.all([
        invokeAccountRequests({ action: 'list-requests' }),
        invokeAccountRequests({ action: 'list-approved-staff' }),
      ]);
      setRequests(data.requests || []);
      setApprovedStaff(approvedData.requests || []);
      setEmailDrafts(previous => {
        const next = { ...previous };
        for (const request of approvedData.requests || []) if (!next[request.id]) next[request.id] = request.email;
        return next;
      });
      setAssigned(previous => {
        const next = { ...previous };
        for (const request of data.requests || []) {
          if (!next[request.id]) next[request.id] = roleOptionsFor(request, role)[0]?.value || 'teacher';
        }
        return next;
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'Requests could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [role]);
  const review = async (request: any, decision: 'approve' | 'reject') => {
    setBusyId(request.id); setError(''); setNotice('');
    try {
      await invokeAccountRequests({ action: 'review-request', requestId: request.id, decision, assignedRole: assigned[request.id] || 'teacher' });
      setNotice(decision === 'approve' ? 'Request approved. Account setup instructions have been sent by email.' : 'Request rejected.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'The request could not be reviewed.'); }
    finally { setBusyId(''); }
  };
  const resendInvitation = async (request: any) => {
    const email = (emailDrafts[request.id] || '').trim().toLowerCase();
    setBusyId(request.id); setError(''); setNotice('');
    try {
      await invokeAccountRequests({ action: 'resend-staff-invite', requestId: request.id, email });
      setNotice('Invitation sent to ' + email + '. The previous unaccepted invitation has been replaced.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'The invitation could not be resent.'); }
    finally { setBusyId(''); }
  };
  return (
    <section className="page-content">
      <div className="section-intro"><div><span className="eyebrow">ACCESS CONTROL</span><h2>Account Requests</h2><p>Review new Staff and Parent applications before granting access to school records.</p></div><span className="count-pill">{requests.length} PENDING</span></div>
      <div className="panel form-panel account-approval-panel">
        <div className="panel-heading"><div><span className="eyebrow">PENDING APPROVAL</span><h3>Applications awaiting review</h3><p>Approving a Staff request sends a secure invitation. Parent accounts receive a password setup email.</p></div><button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> {loading ? 'Refreshing…' : 'Refresh'}</button></div>
        {error && <div className="error-box">{error}</div>}
        {notice && <div className="notice-banner">{notice}</div>}
        {requests.length === 0 && !loading ? <p className="form-hint">There are no pending account requests for your section.</p> : requests.map(request => {
          const options = roleOptionsFor(request, role);
          return <article className="account-request-row" key={request.id}>
            <div className="account-request-details">
              <b>{request.full_name}</b><span>{request.email}</span>
              <small>{request.requested_type === 'staff' ? 'Staff' : 'Parent'} · {sectionLabel(request.requested_section)} · {new Date(request.created_at).toLocaleString('en-GB')}</small>
            </div>
            {request.requested_type === 'staff' && <Field label="Assign staff role"><select value={assigned[request.id] || options[0]?.value || 'teacher'} onChange={e => setAssigned(v => ({ ...v, [request.id]: e.target.value }))}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>}
            <div className="account-request-actions">
              <button type="button" className="primary-btn" disabled={busyId === request.id || (request.requested_type === 'staff' && !options.length)} onClick={() => void review(request, 'approve')}>{busyId === request.id ? 'Please wait…' : 'Approve'}</button>
              <button type="button" className="quiet-btn" disabled={busyId === request.id} onClick={() => void review(request, 'reject')}>Reject</button>
            </div>
          </article>;
        })}
        <div className="approved-invitations">
          <div className="panel-heading"><div><span className="eyebrow">STAFF INVITATIONS</span><h3>Approved Staff Accounts</h3><p>Correct a mistyped email and send a replacement invitation. This is available only until the invitation is accepted.</p></div></div>
          {approvedStaff.length === 0 ? <p className="form-hint">There are no approved Staff invitations for your section.</p> : approvedStaff.map(request => (
            <article className="account-request-row" key={request.id}>
              <div className="account-request-details">
                <b>{request.full_name}</b>
                <small>{sectionLabel(request.requested_section)} · {request.assigned_role || 'Staff'} · {request.invited_at ? 'Invited ' + new Date(request.invited_at).toLocaleString('en-GB') : 'Invitation status unavailable'}</small>
              </div>
              <Field label="Correct email address"><input type="email" required value={emailDrafts[request.id] || request.email} onChange={e => setEmailDrafts(v => ({ ...v, [request.id]: e.target.value }))} /></Field>
              <div className="account-request-actions">
                <button type="button" className="primary-btn" disabled={busyId === request.id || !(emailDrafts[request.id] || '').trim() || (emailDrafts[request.id] || '').trim().toLowerCase() === request.email.toLowerCase()} onClick={() => void resendInvitation(request)}>{busyId === request.id ? 'Sending…' : 'Correct Email & Resend'}</button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const isStrongParentPin = (value: string) => /^\d{8}$/.test(value) && new Set(value).size >= 4 && value !== '12345678' && value !== '87654321';

export function ParentLinkManager({ role }: { role: string }) {
  const [parents, setParents] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [parentId, setParentId] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'unlinked' | 'not-linked-to-parent' | 'linked-to-parent' | 'all'>('unlinked');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resetPin, setResetPin] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const data = await invokeAccountRequests({ action: 'management-data' });
      setParents(data.parents || []); setStudents(data.students || []); setLinks(data.links || []);
      const activeParents = (data.parents || []).filter((item: any) => item.isActive !== false);
      setParentId(previous => previous && activeParents.some((item: any) => item.userId === previous) ? previous : activeParents[0]?.userId || '');
      setSelectedIds([]);
    } catch (err) { setError(err instanceof Error ? err.message : 'Parent and student records could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [role]);
  const linkedIds = useMemo(() => new Set(links.filter(item => item.parent_user_id === parentId).map(item => item.student_id)), [links, parentId]);
  const anyLinkedIds = useMemo(() => new Set(links.map(item => item.student_id)), [links]);
  const unlinkedCount = students.filter(student => !anyLinkedIds.has(student.id)).length;
  const linkedCount = students.length - unlinkedCount;
  const filteredStudents = students.filter(student => {
    const matchesSearch = [student.full_name, student.guardian, student.phone, student.class_name, student.admission_no].some(value => String(value || '').toLowerCase().includes(search.trim().toLowerCase()));
    if (!matchesSearch) return false;
    if (filterMode === 'unlinked') return !anyLinkedIds.has(student.id);
    if (filterMode === 'not-linked-to-parent') return !linkedIds.has(student.id);
    if (filterMode === 'linked-to-parent') return linkedIds.has(student.id);
    return true;
  });
  const selectableStudents = filteredStudents.filter(student => !linkedIds.has(student.id));
  const activeParents = parents.filter(parent => parent.isActive !== false);
  const selectedParent = parents.find(parent => parent.userId === parentId);
  const deleteParentAccount = async (targetParent: any) => {
    if (!targetParent || !['owner', 'principal', 'headmaster'].includes(role)) return;
    const confirmation = window.prompt('Permanently delete ' + targetParent.fullName + ' and remove their Parent Portal sign-in? Type DELETE to continue.');
    if (confirmation !== 'DELETE') return;
    setBusyId('delete-parent-' + targetParent.userId); setError(''); setNotice('');
    try {
      const result = await invokeAccountRequests({ action: 'delete-account', accountType: 'parent', targetId: targetParent.userId, confirmation });
      const remainingParents = parents.filter(parent => parent.userId !== targetParent.userId);
      setParents(remainingParents);
      setParentId(previous => previous === targetParent.userId ? (remainingParents[0]?.userId || '') : previous);
      setLinks(previous => previous.filter(link => link.parent_user_id !== targetParent.userId));
      setNotice(result.message || 'Parent Account permanently deleted.');
    } catch (err) { setError(err instanceof Error ? err.message : 'The Parent Account could not be deleted.'); }
    finally { setBusyId(''); }
  };
  const resetParentPin = async () => {
    if (!selectedParent || !isStrongParentPin(resetPin)) { setError('Choose an 8-digit PIN with at least 4 different digits; avoid simple sequences.'); return; }
    setResetBusy(true); setError(''); setNotice('');
    try {
      const result = await invokeAccountRequests({ action: 'reset-parent-pin', parentId, pin: resetPin });
      setResetPin('');
      setNotice(result.message || 'The Parent Portal PIN has been reset. Share it with the parent privately.');
    } catch (err) { setError(err instanceof Error ? err.message : 'The Parent PIN could not be reset.'); }
    finally { setResetBusy(false); }
  };
  const updateLink = async (studentId: string, linked: boolean) => {
    setBusyId(studentId); setError(''); setNotice('');
    try {
      await invokeAccountRequests({ action: linked ? 'unlink-child' : 'link-child', parentId, studentId });
      setLinks(previous => linked ? previous.filter(item => !(item.parent_user_id === parentId && item.student_id === studentId)) : [...previous, { parent_user_id: parentId, student_id: studentId }]);
      setSelectedIds(previous => previous.filter(id => id !== studentId));
      setNotice(linked ? 'Child removed from this Parent Account. The student record was not deleted.' : 'Child successfully linked to this Parent Account.');
    } catch (err) { setError(err instanceof Error ? err.message : 'The parent-child link could not be updated.'); }
    finally { setBusyId(''); }
  };
  const toggleSelected = (studentId: string, checked: boolean) => {
    setSelectedIds(previous => checked ? [...new Set([...previous, studentId])] : previous.filter(id => id !== studentId));
  };
  const toggleAllVisible = (checked: boolean) => {
    setSelectedIds(previous => checked
      ? [...new Set([...previous, ...selectableStudents.map(student => student.id)])]
      : previous.filter(id => !selectableStudents.some(student => student.id === id)));
  };
  const bulkLink = async () => {
    if (!parentId || !selectedIds.length) return;
    setBusyId('bulk'); setError(''); setNotice('');
    const successful: string[] = [];
    const failed: string[] = [];
    for (const studentId of selectedIds) {
      try {
        await invokeAccountRequests({ action: 'link-child', parentId, studentId });
        successful.push(studentId);
      } catch {
        failed.push(studentId);
      }
    }
    if (successful.length) {
      setLinks(previous => [...previous, ...successful.map(studentId => ({ parent_user_id: parentId, student_id: studentId }))]);
    }
    setSelectedIds([]);
    if (successful.length) setNotice(successful.length + ' student(s) successfully linked to ' + (selectedParent?.fullName || 'the selected Parent Account') + '.');
    if (failed.length) setError(failed.length + ' student(s) could not be linked. Refresh the list and try again.');
    setBusyId('');
  };
  return (
    <div className="panel form-panel parent-link-manager">
      <div className="panel-heading"><div><span className="eyebrow">FAMILY RELATIONSHIPS</span><h3>Manage Parent–Child Links</h3><p>Find students without a Parent Account and connect several children to one guardian at once.</p></div><Link2 /></div>
      {error && <div className="error-box">{error}</div>}{notice && <div className="notice-banner">{notice}</div>}
      {loading ? <p className="form-hint">Loading Parent Accounts…</p> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10, marginBottom: 16 }}>
          <div className="stat-card"><span>Active Students</span><strong>{students.length}</strong></div>
          <div className="stat-card"><span>Linked to a Parent</span><strong>{linkedCount}</strong></div>
          <div className="stat-card"><span>Not Yet Linked</span><strong>{unlinkedCount}</strong></div>
        </div>
        {parents.length === 0 ? <p className="form-hint">No Parent Accounts are available yet. Create a parent login above, then return here to link children.</p> : <>
          {activeParents.length === 0 && <p className="form-hint">There are no active Parent Accounts available for linking. Disabled accounts remain visible below for account management.</p>}
          {['owner', 'principal', 'headmaster'].includes(role) && <div className="approved-invitations" style={{ marginBottom: 18 }}>
            <div className="panel-heading"><div><span className="eyebrow">PARENT ACCOUNT MANAGEMENT</span><h3>All Parent Accounts</h3><p>Active and disabled Parent Accounts are listed here. Disabled accounts can also be permanently deleted.</p></div></div>
            {parents.map(parent => <article className="account-request-row" key={parent.userId}>
              <div className="account-request-details">
                <b>{parent.fullName || 'Parent Account'}</b>
                <span>{parent.email || parent.phone || 'Contact details unavailable'}</span>
                <small>{parent.isActive === false ? 'Disabled' : 'Active'}</small>
                <small>{parent.phone && parent.email ? parent.phone : ''}</small>
              </div>
              <div className="account-request-actions">
                <button type="button" className="delete-btn" disabled={busyId === 'delete-parent-' + parent.userId || busyId === 'bulk'} onClick={() => void deleteParentAccount(parent)}>{busyId === 'delete-parent-' + parent.userId ? 'Deleting Account…' : 'Permanently Delete'}</button>
              </div>
            </article>)}
            <p className="form-hint">Deleting a Parent Account removes its sign-in and parent links. Student, result, attendance and fee records are not selected for deletion. This action cannot be undone.</p>
          </div>}
          <Field label="Parent Account"><select value={parentId} onChange={e => { setParentId(e.target.value); setSelectedIds([]); }}>{activeParents.map(parent => <option key={parent.userId} value={parent.userId}>{parent.fullName} · {parent.phone || parent.email}</option>)}</select></Field>
          <p className="form-hint">{selectedParent?.fullName || 'Selected parent'} currently has {linkedIds.size} linked child(ren).</p>
          {selectedParent?.phoneLogin && <div style={{ display: 'flex', alignItems: 'end', gap: 10, flexWrap: 'wrap', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 10, padding: 12, margin: '12px 0' }}>
            <div style={{ minWidth: 180, flex: 1 }}>
              <Field label="Reset Parent PIN (8 digits)">
                <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={resetPin} onChange={event => setResetPin(event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="Enter new 8-digit PIN" />
              </Field>
            </div>
            <button type="button" className="quiet-btn" disabled={resetBusy || !isStrongParentPin(resetPin)} onClick={() => void resetParentPin()}>{resetBusy ? 'Resetting PIN…' : 'Reset Parent PIN'}</button>
            <p className="form-hint" style={{ width: '100%' }}>Share the new PIN with the parent privately. The old PIN will stop working.</p>
          </div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(150px, 220px)', gap: 10, margin: '14px 0' }}>
            <Field label="Find a student"><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student, guardian, phone or admission number" /></Field>
            <Field label="Student status"><select value={filterMode} onChange={e => { setFilterMode(e.target.value as typeof filterMode); setSelectedIds([]); }}><option value="unlinked">Unlinked students</option><option value="not-linked-to-parent">Not linked to this parent</option><option value="linked-to-parent">Linked to this parent</option><option value="all">All students</option></select></Field>
          </div>
          {filterMode !== 'linked-to-parent' && selectableStudents.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={selectableStudents.every(student => selectedIds.includes(student.id))} onChange={event => toggleAllVisible(event.target.checked)} />
                <span>Select all {selectableStudents.length} available student(s)</span>
              </label>
              <button type="button" className="primary-btn" disabled={!selectedIds.length || busyId === 'bulk'} onClick={() => void bulkLink()}>
                {busyId === 'bulk' ? 'Linking students…' : 'Link Selected (' + selectedIds.length + ')'}
              </button>
            </div>
          )}
          <div className="parent-link-list">
            {filteredStudents.map(student => {
              const linked = linkedIds.has(student.id);
              const linkedElsewhere = anyLinkedIds.has(student.id) && !linked;
              return <div className="parent-link-row" key={student.id}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                  {!linked && filterMode !== 'linked-to-parent' && <input type="checkbox" aria-label={'Select ' + student.full_name} checked={selectedIds.includes(student.id)} onChange={event => toggleSelected(student.id, event.target.checked)} disabled={busyId === 'bulk'} />}
                  <div><b>{student.full_name}</b><small>{student.guardian ? 'Guardian: ' + student.guardian + ' · ' : ''}{student.phone ? 'Phone: ' + student.phone + ' · ' : ''}{student.class_name} · {student.admission_no}{linked ? ' · Linked to selected parent' : linkedElsewhere ? ' · Linked to another parent' : ' · No parent linked'}</small></div>
                </div>
                <button type="button" className={linked ? 'quiet-btn' : 'primary-btn'} disabled={busyId === student.id || busyId === 'bulk' || !parentId} onClick={() => void updateLink(student.id, linked)}>{busyId === student.id ? 'Saving…' : linked ? 'Remove Link' : 'Add Child'}</button>
              </div>;
            })}
            {!filteredStudents.length && <p className="form-hint">No students match this filter or search.</p>}
          </div>
        </>}
      </>}
      <button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading || busyId === 'bulk'}><RefreshCw size={15} /> Refresh Parent Accounts</button>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
