import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type FeeCategory = 'school_fees' | 'examination_fee' | 'pta_fee';
type FeeAccount = {
  id: string; student_id: string; admission_no_snapshot: string; student_name_snapshot: string;
  class_name: string; fee_category: FeeCategory; amount_due: number; is_exempted: boolean;
  exemption_reason?: string | null; amount_paid: number; outstanding_balance: number;
  payments: any[];
};
type Student = { id: string; admission_no: string; full_name: string; class_name: string };
const categories: { value: FeeCategory; label: string }[] = [
  { value: 'school_fees', label: 'School Fees' },
  { value: 'examination_fee', label: 'Examination Fee' },
  { value: 'pta_fee', label: 'PTA Fee' },
];
const terms = ['1st Term', '2nd Term', '3rd Term'];
const money = (value: number) => '₦' + Number(value || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function SchoolFees({ classOptions, role }: { classOptions: string[]; role: string }) {
  const [session, setSession] = useState('2026/2027');
  const [term, setTerm] = useState('1st Term');
  const roleSection = role === 'accountant_primary' || role === 'headmaster_primary' ? 'primary' : role === 'accountant_junior' || role === 'principal_junior' ? 'junior' : role === 'accountant_senior' || role === 'principal_senior' ? 'senior' : '';
  const [selectedSection, setSelectedSection] = useState(roleSection || 'primary');
  const sectionForClass = (name: string) => { const value = String(name || '').trim().toLowerCase(); return value.startsWith('primary') || value.startsWith('pri') ? 'primary' : value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior') ? 'junior' : value.startsWith('ss') || value.startsWith('senior') ? 'senior' : ''; };
  const sectionClasses = classOptions.filter(name => sectionForClass(name) === selectedSection);
  const sectionLabel = selectedSection === 'primary' ? 'Primary' : selectedSection === 'junior' ? 'Junior' : 'Senior';
  const [feeCategory, setFeeCategory] = useState<FeeCategory>('school_fees');
  const [amount, setAmount] = useState('');
  const [configurations, setConfigurations] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<FeeAccount[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [summaryRows, setSummaryRows] = useState<any[]>([]);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [feeReminderBusy, setFeeReminderBusy] = useState(false);
  const [view, setView] = useState<'accounts' | 'history'>('accounts');
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
  const [exportDateFrom, setExportDateFrom] = useState('');
  const [exportDateTo, setExportDateTo] = useState('');

  const request = useCallback(async (body: Record<string, unknown>) => {
    const { data, error: invokeError } = await supabase.functions.invoke('school-fees', { body });
    if (invokeError) throw new Error(invokeError.message || 'School Fees request failed.');
    if (data?.error) throw new Error(data.error);
    return data;
  }, []);

  const refresh = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const data = await request({ action: 'get-data', academicSession: session, term });
      setConfigurations(data.configurations || []);
      setAccounts(data.accounts || []);
      setStudents(data.students || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load fee records.'); }
    finally { setBusy(false); }
  }, [request, session, term]);

  useEffect(() => { void refresh(); }, [refresh]);

  const loadSessionSummary = async () => {
    setSummaryLoading(true); setError('');
    try {
      const data = await request({ action: 'session-summary', academicSession: session });
      setSummaryRows(data.summary || []);
      setSummaryLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the session collection report.');
    } finally { setSummaryLoading(false); }
  };
  const summaryTotal = (section: string, category: FeeCategory, selectedTerm: string) =>
    Number(summaryRows.find(row => row.section === section && row.fee_category === category && row.term === selectedTerm)?.total || 0);
  const summarySections = ['primary', 'junior', 'senior'].filter(section =>
    summaryRows.some(row => row.section === section)
  );
  const selectedSessionTotal = (section: string, category?: FeeCategory) =>
    terms.reduce((sum, selectedTerm) => sum + (category
      ? summaryTotal(section, category, selectedTerm)
      : categories.reduce((categorySum, item) => categorySum + summaryTotal(section, item.value, selectedTerm), 0)), 0);
  const sectionTermTotal = (section: string, selectedTerm: string) =>
    categories.reduce((sum, category) => sum + summaryTotal(section, category.value, selectedTerm), 0);
  const grandTermTotal = (selectedTerm: string) =>
    summarySections.reduce((sum, section) => sum + sectionTermTotal(section, selectedTerm), 0);

  const selected = accounts.find(a => a.id === selectedAccount);
  const withinExportDateRange = (value: unknown) => {
    if (!exportDateFrom && !exportDateTo) return true;
    if (!value) return false;
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return false;
    const day = date.toISOString().slice(0, 10);
    return (!exportDateFrom || day >= exportDateFrom) && (!exportDateTo || day <= exportDateTo);
  };
  const filteredAuditExport = auditLogs.filter(log => withinExportDateRange(log.created_at));
  const paymentExportRows = accounts.flatMap(account => (account.payments || []).map(payment => ({ ...payment, student: account.student_name_snapshot, admissionNo: account.admission_no_snapshot, className: account.class_name, feeCategory: account.fee_category }))).filter(payment => withinExportDateRange(payment.paid_at));
  const classStudents = students.filter(s => sectionForClass(s.class_name) === selectedSection);
  const filteredAccounts = useMemo(() => accounts.filter(a =>
    sectionForClass(a.class_name) === selectedSection &&
    (a.student_name_snapshot + ' ' + a.admission_no_snapshot).toLowerCase().includes(search.toLowerCase())
  ), [accounts, selectedSection, search]);

  const groupedAccounts = useMemo(() => {
    const groups = new Map<string, { studentId: string; studentName: string; admissionNo: string; accounts: FeeAccount[] }>();
    filteredAccounts.forEach(account => {
      const existing = groups.get(account.student_id);
      if (existing) existing.accounts.push(account);
      else groups.set(account.student_id, {
        studentId: account.student_id,
        studentName: account.student_name_snapshot,
        admissionNo: account.admission_no_snapshot,
        accounts: [account],
      });
    });
    return Array.from(groups.values()).map(group => ({
      ...group,
      accounts: [...group.accounts].sort((a, b) =>
        categories.findIndex(category => category.value === a.fee_category) -
        categories.findIndex(category => category.value === b.fee_category)
      ),
    }));
  }, [filteredAccounts]);

  const runAction = async (body: Record<string, unknown>, success: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await request(body); setNotice(success); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'The action could not be completed.'); }
    finally { setBusy(false); }
  };

  const sendFeeReminders = async () => {
    if (!session.trim() || !terms.includes(term)) { setError('Choose a valid academic session and term.'); return; }
    const targetClasses = sectionClasses;
    if (!targetClasses.length) { setError('No classes were found in this school section.'); return; }
    const confirmed = window.confirm('Send fee reminders to parents of students with outstanding balances in ' + sectionLabel + ' Section, ' + session + ', ' + term + '? Parents may receive an in-app notification and an email if email delivery is enabled.');
    if (!confirmed) return;
    setFeeReminderBusy(true); setError(''); setNotice('');
    try {
      let notifications = 0, emailsSent = 0, emailsNotSent = 0, unlinkedStudents = 0, studentsReminded = 0;
      for (const className of targetClasses) {
        const { data, error: invokeError } = await supabase.functions.invoke('parent-notifications', {
          body: { action: 'fee-reminder', academicSession: session, term, className, feeCategory },
        });
        if (invokeError) throw new Error(invokeError.message || 'Fee reminders could not be sent.');
        if (data?.error) throw new Error(data.error);
        notifications += Number(data?.notifications || 0);
        emailsSent += Number(data?.emailsSent || 0);
        emailsNotSent += Number(data?.emailsNotSent || 0);
        unlinkedStudents += Number(data?.unlinkedStudents || 0);
        studentsReminded += Number(data?.studentsReminded || 0);
      }
      setNotice('Fee reminder run completed. ' + studentsReminded + ' student(s) with outstanding balances; ' + notifications + ' new Parent Portal notification(s); ' + emailsSent + ' email(s) sent; ' + emailsNotSent + ' email(s) not sent. ' + unlinkedStudents + ' student(s) had no linked active parent account.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fee reminders could not be sent.');
    } finally {
      setFeeReminderBusy(false);
    }
  };
  const saveFee = async (e: FormEvent) => {
    e.preventDefault();
    if (!sectionClasses.length) { setError('No classes were found in this school section.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      for (const className of sectionClasses) await request({ action: 'save-fee', academicSession: session, term, className, feeCategory, amountDue: Number(amount) });
      setNotice(`Fee amount saved for all ${sectionLabel} classes.`); setAmount(''); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Fee amount could not be saved for this section.'); }
    finally { setBusy(false); }
  };
  const assess = async () => {
    if (!sectionClasses.length) { setError('No classes were found in this school section.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      for (const className of sectionClasses) await request({ action: 'assess-class', academicSession: session, term, className });
      setNotice(`Student fee accounts assessed for all ${sectionLabel} classes. Existing accounts were preserved.`); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Student fee accounts could not be assessed.'); }
    finally { setBusy(false); }
  };
  const recordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    await runAction({ action: 'record-payment', accountId: selected.id, amount: Number(paymentAmount), paymentMethod, paymentReference, note: paymentNote }, 'Payment recorded successfully. A receipt number has been generated.');
    setPaymentAmount(''); setPaymentReference(''); setPaymentNote(''); setSelectedAccount('');
  };
  const toggleExemption = async (account: FeeAccount) => {
    const explanation = window.prompt(account.is_exempted ? 'Enter reason for removing the exemption:' : 'Enter reason for School Fees exemption:');
    if (!explanation || explanation.trim().length < 5) return;
    await runAction({ action: 'set-exemption', accountId: account.id, exempt: !account.is_exempted, reason: explanation }, 'School Fees exemption updated.');
  };
  const loadAudit = async () => {
    setBusy(true); setError('');
    try { const data = await request({ action: 'audit-history' }); setAuditLogs(data.auditLogs || []); setView('history'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load audit history.'); }
    finally { setBusy(false); }
  };
  const voidPayment = async (payment: any) => {
    const explanation = window.prompt('Enter the reason for voiding receipt ' + payment.receipt_number + ':');
    if (!explanation || explanation.trim().length < 5) return;
    await runAction({ action: 'void-payment', paymentId: payment.id, reason: explanation }, 'Payment voided. The audit history has been retained.');
  };
  const sectionNameForClass = (name: string) => {
    const value = String(name || '').trim().toLowerCase();
    if (value.startsWith('primary') || value.startsWith('pri')) return 'PRIMARY SCHOOL SECTION';
    if (value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior')) return 'JUNIOR SECTION';
    if (value.startsWith('ss') || value.startsWith('senior')) return 'SENIOR SECTION';
    return 'GROUP OF SCHOOL';
  };
  const printReceipt = (payment: any, account: FeeAccount) => {
    const safe = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
    const popup = window.open('', '_blank', 'width=720,height=760');
    if (!popup) { setError('Allow pop-ups to print the receipt.'); return; }
    const logoUrl = new URL(import.meta.env.BASE_URL + 'resources/school-logo.png', window.location.origin).toString();
    const sectionName = sectionNameForClass(account.class_name);
    popup.document.write(`<!doctype html><html><head><title>Receipt ${safe(payment.receipt_number)}</title><style>body{font:15px Arial,sans-serif;color:#182235;padding:28px;max-width:760px;margin:auto}h1{text-align:center;margin:4px 0;font-size:26px}.school-head{text-align:center;border-bottom:2px solid #182235;padding-bottom:14px;margin-bottom:18px}.school-head img{width:76px;height:76px;object-fit:contain}.school-head p{margin:5px 0}.address{font-size:13px;color:#475569}h2{text-align:center;font-size:17px;margin:4px 0 20px}.muted{text-align:center;color:#64748b}.line{display:flex;justify-content:space-between;gap:18px;padding:10px 0;border-bottom:1px solid #ddd}.line span{text-align:right}.total{font-size:20px;font-weight:bold;margin-top:12px}.foot{text-align:center;margin-top:32px;color:#64748b;font-size:12px}@media print{button{display:none}}</style></head><body><header class="school-head"><img src="${safe(logoUrl)}" alt="Hidayatul Adfal School logo"><h1>HIDAYATUL ADFAL</h1><p><b>${safe(sectionName)}</b></p><p class="address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p><p class="address">Phone: 07068300450, 08027273980</p></header><h2>OFFICIAL PAYMENT RECEIPT</h2><p class="muted">${safe(session)} · ${safe(term)}</p><div class="line"><b>Receipt number</b><span>${safe(payment.receipt_number)}</span></div><div class="line"><b>Student</b><span>${safe(account.student_name_snapshot)}</span></div><div class="line"><b>Admission number</b><span>${safe(account.admission_no_snapshot)}</span></div><div class="line"><b>Class</b><span>${safe(account.class_name)}</span></div><div class="line"><b>Fee category</b><span>${safe(categories.find(c => c.value === account.fee_category)?.label || account.fee_category)}</span></div><div class="line"><b>Payment date</b><span>${safe(new Date(payment.paid_at).toLocaleString())}</span></div><div class="line"><b>Payment method</b><span>${safe(payment.payment_method)}</span></div><div class="line"><b>Received by</b><span>${safe(payment.received_by_name || "Unknown staff")}</span></div><div class="line total"><b>Amount received</b><span>${safe(money(payment.amount_paid))}</span></div><p class="foot">Thank you. Please keep this receipt for your records.</p><script>window.onload=()=>window.print()</script></body></html>`);
    popup.document.close();
  };

  return <section className="page-content">
    <div className="section-intro"><div><span className="eyebrow">SCHOOL FINANCE</span><h2>School Fees Management</h2><p>Set section-wide fees, assess students, receive instalments and track outstanding balances.</p></div><span className="count-pill">ACCOUNTANT WORKSPACE</span></div>
    {error && <div className="error-banner">{error}</div>}{notice && <div className="notice-banner">{notice}</div>}
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">ACADEMIC PERIOD</span><h3>Fee setup and student accounts</h3><p>Each term keeps its own fee snapshot and payment history.</p></div></div>
      <div className="fees-grid">
        <label>Academic session<input value={session} onChange={e => setSession(e.target.value)} placeholder="2026/2027" /></label>
        <label>Term<select value={term} onChange={e => setTerm(e.target.value)}>{terms.map(t => <option key={t}>{t}</option>)}</select></label>
        {roleSection ? <label>School section<input value={sectionLabel} readOnly /></label> : <label>School section<select value={selectedSection} onChange={e => setSelectedSection(e.target.value)}><option value="primary">Primary</option><option value="junior">Junior</option><option value="senior">Senior</option></select></label>}
      </div>
      <form onSubmit={saveFee} className="fees-grid" style={{ marginTop: 16 }}>
        <label>Fee category<select value={feeCategory} onChange={e => setFeeCategory(e.target.value as FeeCategory)}>{categories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
        <label>Amount (₦)<input type="number" min="0" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} placeholder="Enter amount" /></label>
        <div style={{ display: 'flex', alignItems: 'end', gap: 8 }}><button className="primary-btn" disabled={busy}>Save fee amount</button></div>
      </form>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}><p className="form-hint" style={{ marginTop: 12 }}>Changing a fee amount does not alter existing student balances. New amounts apply only when creating accounts that do not already exist for this term.</p><button className="quiet-btn" disabled={busy} onClick={assess}>Create missing student accounts</button><button className="quiet-btn" disabled={busy} onClick={refresh}>Refresh records</button><button className="quiet-btn" disabled={busy} onClick={loadAudit}>Audit history</button></div>
      <div className="panel" style={{ marginTop: 18, padding: 16 }}>
        <div className="panel-heading"><div><span className="eyebrow">PARENT COMMUNICATION</span><h3>Automatic Fee Reminders</h3><p>Notify parents of students with unpaid balances for the selected session, term, section and fee category. In-app notifications remain available even when parent emails are turned off.</p></div></div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="form-hint">Category: {categories.find(c => c.value === feeCategory)?.label || feeCategory}</span>
          <button type="button" className="primary-btn" disabled={busy || feeReminderBusy || !sectionClasses.length || !session.trim()} onClick={() => void sendFeeReminders()}>{feeReminderBusy ? 'Sending reminders…' : 'Send Fee Reminders to Parents'}</button>
        </div>
        <p className="form-hint" style={{ marginTop: 10 }}>Only students with an outstanding balance are included. Exempt and fully paid accounts are skipped. Repeated runs on the same day do not create duplicate reminders.</p>
      </div>
      <div className="table-wrap" style={{ marginTop: 18 }}><table><thead><tr><th>Class</th><th>Fee category</th><th>Amount</th></tr></thead><tbody>{configurations.filter(c => sectionForClass(c.class_name) === selectedSection).map(c => <tr key={c.id}><td>{c.class_name}</td><td>{categories.find(x => x.value === c.fee_category)?.label || c.fee_category}</td><td>{money(c.amount_due)}</td></tr>)}{!configurations.some(c => sectionForClass(c.class_name) === selectedSection) && <tr><td colSpan={3}>No fee amounts saved for this section and term yet.</td></tr>}</tbody></table></div>
      <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="primary-btn" disabled={summaryLoading || busy || !session.trim()} onClick={loadSessionSummary}>{summaryLoading ? 'Generating report…' : 'Generate term & session collection report'}</button>
        <span className="form-hint">Shows actual payments received, excluding voided receipts, for all three terms in {session}.</span>
      </div>
      {summaryLoaded && <div className="table-wrap" style={{ marginTop: 16 }}>
        <h3 style={{ margin: '8px 0 12px' }}>Collection summary · {session}</h3>
        <table>
          <thead><tr><th>School section</th><th>Fee category</th><th>1st Term</th><th>2nd Term</th><th>3rd Term</th><th>Session total</th></tr></thead>
          <tbody>
            {summarySections.map(section => <Fragment key={section}>
              {categories.map(category => <tr key={section + '-' + category.value}>
                <td>{section === 'primary' ? 'Primary' : section === 'junior' ? 'Junior' : 'Senior'}</td>
                <td>{category.label}</td>
                {terms.map(selectedTerm => <td key={selectedTerm}>{money(summaryTotal(section, category.value, selectedTerm))}</td>)}
                <td><b>{money(selectedSessionTotal(section, category.value))}</b></td>
              </tr>)}
              <tr key={section + '-total'}><td colSpan={2}><b>{section === 'primary' ? 'Primary' : section === 'junior' ? 'Junior' : 'Senior'} section total · all fees</b></td>{terms.map(selectedTerm => <td key={selectedTerm}><b>{money(sectionTermTotal(section, selectedTerm))}</b></td>)}<td><b>{money(selectedSessionTotal(section))}</b></td></tr>
            </Fragment>)}
            <tr><td colSpan={2}><b>GRAND TOTAL · ALL SECTIONS</b></td>{terms.map(selectedTerm => <td key={selectedTerm}><b>{money(grandTermTotal(selectedTerm))}</b></td>)}<td><b>{money(summarySections.reduce((sum, section) => sum + selectedSessionTotal(section), 0))}</b></td></tr>
            {!summarySections.length && <tr><td colSpan={6}>No payments have been recorded for this academic session yet.</td></tr>}
          </tbody>
        </table>
      </div>}
    </div>
    {view === 'accounts' ? <div className="panel table-panel" style={{ marginTop: 20 }}>
      <div className="panel-heading"><div><span className="eyebrow">STUDENT LEDGER</span><h3>Fee accounts · {sectionLabel} Section</h3><p>{filteredAccounts.length} fee account records for {session}, {term}.</p></div><div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}><input aria-label="Search student" placeholder="Search name or admission no." value={search} onChange={e => setSearch(e.target.value)} /><button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.student_name_snapshot},{label:'Admission No.',value:r=>r.admission_no_snapshot},{label:'Class',value:r=>r.class_name},{label:'Fee Category',value:r=>categories.find(c=>c.value===r.fee_category)?.label || r.fee_category},{label:'Academic Session',value:()=>session},{label:'Term',value:()=>term},{label:'Amount Due',value:r=>r.amount_due},{label:'Exempted',value:r=>r.is_exempted?'Yes':'No'},{label:'Exemption Reason',value:r=>r.exemption_reason || ''},{label:'Amount Paid',value:r=>r.amount_paid},{label:'Outstanding Balance',value:r=>r.outstanding_balance}]; exportRowsCsv('School Fees Ledger','school-fees-ledger',filteredAccounts,cols); setNotice('Fee ledger exported.'); } catch(e) { setError(e instanceof Error?e.message:'Could not export fee records.'); } }} disabled={!filteredAccounts.length}>Export Excel</button><button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Student',value:r=>r.student_name_snapshot},{label:'Admission No.',value:r=>r.admission_no_snapshot},{label:'Class',value:r=>r.class_name},{label:'Fee Category',value:r=>categories.find(c=>c.value===r.fee_category)?.label || r.fee_category},{label:'Academic Session',value:()=>session},{label:'Term',value:()=>term},{label:'Amount Due',value:r=>r.amount_due},{label:'Exempted',value:r=>r.is_exempted?'Yes':'No'},{label:'Amount Paid',value:r=>r.amount_paid},{label:'Outstanding Balance',value:r=>r.outstanding_balance}]; printRowsPdf('School Fees Ledger',filteredAccounts,cols,sectionLabel+' Section · '+session+' · '+term); } catch(e) { setError(e instanceof Error?e.message:'Could not print fee records.'); } }} disabled={!filteredAccounts.length}>Print / Save PDF</button></div></div>
      <div className="student-fee-accordion-list">
        {groupedAccounts.map(group => {
          const isExpanded = expandedStudentId === group.studentId;
          return <section className={`student-fee-accordion ${isExpanded ? 'expanded' : ''}`} key={group.studentId}>
            <button type="button" className="student-fee-accordion-trigger" aria-expanded={isExpanded} onClick={() => setExpandedStudentId(isExpanded ? null : group.studentId)}>
              <span className="student-fee-accordion-identity">
                <b>{group.studentName}</b>
                <small>{group.admissionNo}</small>
              </span>
              <span className="student-fee-accordion-meta">{group.accounts.length} payment categories</span>
              <span className="student-fee-accordion-chevron" aria-hidden="true">{isExpanded ? '−' : '+'}</span>
            </button>
            {isExpanded && <div className="student-fee-accordion-content">
              <p className="student-fee-choose-hint">Choose the fee you want to receive payment for:</p>
              <div className="student-fee-category-grid">
                {group.accounts.map(a => <div className="student-fee-category-card" key={a.id}>
                  <div className="student-fee-category-heading">
                    <b>{categories.find(c => c.value === a.fee_category)?.label || a.fee_category}</b>
                    {a.is_exempted && <span className="student-fee-exempt-label">Exempted</span>}
                  </div>
                  <div className="student-fee-values">
                    <span>Due <b>{money(a.amount_due)}</b></span>
                    <span>Paid <b>{money(a.amount_paid)}</b></span>
                    <span>Balance <b>{money(a.outstanding_balance)}</b></span>
                  </div>
                  <div className="student-fee-actions">
                    {a.fee_category === 'school_fees' && <button className="quiet-btn" onClick={() => void toggleExemption(a)}>{a.is_exempted ? 'Remove exemption' : 'Exempt School Fees'}</button>}
                    {!a.is_exempted && a.outstanding_balance > 0 && <button className="primary-btn" onClick={() => { setSelectedAccount(a.id); setPaymentAmount(String(a.outstanding_balance)); }}>Receive payment</button>}
                    {a.outstanding_balance <= 0 && !a.is_exempted && <span className="student-fee-paid-label">Fully paid</span>}
                  </div>
                </div>)}
              </div>
            </div>}
          </section>;
        })}
        {!groupedAccounts.length && <div className="empty-cell">No student fee accounts found. Save fee amounts, then create student accounts.</div>}
      </div>
      {selected && <form onSubmit={recordPayment} className="panel form-panel" style={{ marginTop: 18 }}>
        <div className="panel-heading"><div><span className="eyebrow">PAYMENT ENTRY</span><h3>{selected.student_name_snapshot}</h3><p>Outstanding: {money(selected.outstanding_balance)}</p></div><button type="button" className="quiet-btn" onClick={() => setSelectedAccount('')}>Close</button></div>
        <div className="fees-grid"><label>Amount (₦)<input type="number" min="0.01" max={selected.outstanding_balance} step="0.01" required value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} /></label><label>Payment method<select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="pos">POS</option><option value="other">Other</option></select></label><label>Reference (optional)<input value={paymentReference} onChange={e => setPaymentReference(e.target.value)} /></label><label>Note (optional)<input value={paymentNote} onChange={e => setPaymentNote(e.target.value)} /></label></div>
        <button className="primary-btn" disabled={busy}>Save payment and generate receipt</button>
      </form>}
    </div> : <div className="panel table-panel" style={{ marginTop: 20 }}><div className="panel-heading"><div><span className="eyebrow">AUDIT TRAIL</span><h3>Recent fee activity</h3><p>Changes, assessments, exemptions and payment corrections.</p></div><div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}><label>Export from date<input type="date" value={exportDateFrom} onChange={e => setExportDateFrom(e.target.value)} /></label><label>Export to date<input type="date" min={exportDateFrom || undefined} value={exportDateTo} onChange={e => setExportDateTo(e.target.value)} /></label></div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Date',value:r=>r.created_at},{label:'Action',value:r=>r.action},{label:'Entity',value:r=>r.entity_type},{label:'Reason',value:r=>r.reason},{label:'Staff Name',value:r=>r.actor_name || 'Unknown staff'}]; exportRowsCsv('School Fees Audit History','school-fees-audit-history',filteredAuditExport,cols); setNotice('Fee audit history exported.'); } catch(e) { setError(e instanceof Error?e.message:'Could not export audit history.'); } }} disabled={!auditLogs.length}>Export Excel</button><button type="button" className="quiet-btn" onClick={() => { try { const cols: ExportColumn[] = [{label:'Date',value:r=>r.created_at},{label:'Action',value:r=>r.action},{label:'Entity',value:r=>r.entity_type},{label:'Reason',value:r=>r.reason},{label:'Staff Name',value:r=>r.actor_name || 'Unknown staff'}]; printRowsPdf('School Fees Audit History',filteredAuditExport,cols,'Fee activity audit trail · '+(exportDateFrom||'Start')+' to '+(exportDateTo||'Present')); } catch(e) { setError(e instanceof Error?e.message:'Could not print audit history.'); } }} disabled={!auditLogs.length}>Print / Save PDF</button><button className="quiet-btn" onClick={() => setView('accounts')}>Back to fee accounts</button></div></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Action</th><th>Entity</th><th>Reason</th><th>Staff name</th></tr></thead><tbody>{auditLogs.map(log => <tr key={log.id}><td>{new Date(log.created_at).toLocaleString()}</td><td>{log.action}</td><td>{log.entity_type}</td><td>{log.reason || '—'}</td><td>{log.actor_name || "Unknown staff"}</td></tr>)}{!auditLogs.length && <tr><td colSpan={5}>No audit entries yet.</td></tr>}</tbody></table></div></div>}
    {accounts.some(a => a.payments?.length) && <div className="panel table-panel" style={{ marginTop: 20 }}><div className="panel-heading"><div><span className="eyebrow">RECEIPTS & PAYMENT HISTORY</span><h3>Payments for this term</h3></div><div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}><label>Export from date<input type="date" value={exportDateFrom} onChange={e => setExportDateFrom(e.target.value)} /></label><label>Export to date<input type="date" min={exportDateFrom || undefined} value={exportDateTo} onChange={e => setExportDateTo(e.target.value)} /></label></div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="quiet-btn" onClick={() => { try { const rows=accounts.flatMap(a=>(a.payments||[]).map(p=>({...p,student:a.student_name_snapshot,admissionNo:a.admission_no_snapshot,className:a.class_name,feeCategory:a.fee_category}))); const cols: ExportColumn[] = [{label:'Receipt',value:r=>r.receipt_number},{label:'Student',value:r=>r.student},{label:'Admission No.',value:r=>r.admissionNo},{label:'Class',value:r=>r.className},{label:'Fee Category',value:r=>categories.find(c=>c.value===r.feeCategory)?.label || r.feeCategory},{label:'Amount',value:r=>r.amount_paid},{label:'Method',value:r=>r.payment_method},{label:'Received By',value:r=>r.received_by_name},{label:'Date',value:r=>r.paid_at},{label:'Status',value:r=>r.voided_at?'Voided':'Valid'}]; exportRowsCsv('Fee Payment History','fee-payment-history',paymentExportRows,cols); setNotice('Payment history exported.'); } catch(e) { setError(e instanceof Error?e.message:'Could not export payment history.'); } }}>Export Excel</button><button type="button" className="quiet-btn" onClick={() => { try { const rows=accounts.flatMap(a=>(a.payments||[]).map(p=>({...p,student:a.student_name_snapshot,admissionNo:a.admission_no_snapshot,className:a.class_name,feeCategory:a.fee_category}))); const cols: ExportColumn[] = [{label:'Receipt',value:r=>r.receipt_number},{label:'Student',value:r=>r.student},{label:'Admission No.',value:r=>r.admissionNo},{label:'Class',value:r=>r.className},{label:'Fee Category',value:r=>categories.find(c=>c.value===r.feeCategory)?.label || r.feeCategory},{label:'Amount',value:r=>r.amount_paid},{label:'Method',value:r=>r.payment_method},{label:'Received By',value:r=>r.received_by_name},{label:'Date',value:r=>r.paid_at},{label:'Status',value:r=>r.voided_at?'Voided':'Valid'}]; printRowsPdf('Fee Payment History',paymentExportRows,cols,sectionLabel+' Section · '+session+' · '+term+' · '+(exportDateFrom||'Start')+' to '+(exportDateTo||'Present')); } catch(e) { setError(e instanceof Error?e.message:'Could not print payment history.'); } }}>Print / Save PDF</button></div></div><div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Student</th><th>Amount</th><th>Method</th><th>Received by</th><th>Date</th><th>Status / action</th></tr></thead><tbody>{accounts.flatMap(a => (a.payments || []).map(p => ({ ...p, student: a.student_name_snapshot }))).map(p => <tr key={p.id}><td><b>{p.receipt_number}</b></td><td>{p.student}</td><td>{money(p.amount_paid)}</td><td>{p.payment_method}</td><td>{p.received_by_name || "Unknown staff"}</td><td>{new Date(p.paid_at).toLocaleString()}</td><td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button className="quiet-btn" onClick={() => printReceipt(p, accounts.find(a => a.payments.some(x => x.id === p.id))!)}>Print receipt</button>{p.voided_at ? 'Voided: ' + (p.void_reason || '') : <button className="quiet-btn" onClick={() => void voidPayment(p)}>Void with reason</button>}</div></td></tr>)}</tbody></table></div></div>}
    <div className="panel" style={{ marginTop: 20, padding: 16 }}><b>{sectionLabel} Section overview</b><p>{classStudents.length} active student(s) in this section. School Fees exemption does not exempt Examination Fee or PTA Fee.</p></div>
  </section>;
}
