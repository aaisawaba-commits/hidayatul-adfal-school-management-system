import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, History, AlertCircle, BellRing } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type FeePayment = {
  id: string; account_id: string; receipt_number: string; amount_paid: number;
  payment_method: string; payment_reference: string | null; note: string | null;
  paid_at: string; received_by_name: string; voided_at: string | null; void_reason: string | null;
};
type FeeAccount = {
  id: string; student_id: string; admission_no_snapshot: string; student_name_snapshot: string;
  class_name: string; fee_category: string; amount_due: number; is_exempted: boolean;
  payments: FeePayment[];
};
type FeeRow = FeeAccount & { collected: number; balance: number; status: 'Exempt' | 'Fully Paid' | 'Partially Paid' | 'Unpaid' };
const categories = [
  { value: 'school_fees', label: 'School Fees' },
  { value: 'examination_fee', label: 'Examination Fee' },
  { value: 'pta_fee', label: 'PTA Fee' },
];
const money = (value: number) => '₦' + Number(value || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sectionForClass = (name: string) => {
  const value = String(name || '').trim().toLowerCase();
  if (value.startsWith('primary') || value.startsWith('pri')) return 'primary';
  if (value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior')) return 'junior';
  if (value.startsWith('ss') || value.startsWith('senior')) return 'senior';
  return '';
};
const dateLabel = (value: string) => value ? new Date(value).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }) : '—';

export default function StudentFeePaymentHistory({ classOptions, role }: { classOptions: string[]; role: string }) {
  const [session, setSession] = useState('2026/2027');
  const [term, setTerm] = useState('1st Term');
  const [className, setClassName] = useState('All Classes');
  const [category, setCategory] = useState('All Categories');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'defaulters' | 'payments'>('defaulters');
  const [accounts, setAccounts] = useState<FeeAccount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderNotice, setReminderNotice] = useState('');

  const roleSection = role === 'accountant_primary' || role === 'headmaster_primary' ? 'primary'
    : role === 'accountant_junior' || role === 'principal_junior' ? 'junior'
    : role === 'accountant_senior' || role === 'principal_senior' ? 'senior' : '';
  const availableClasses = classOptions.filter(name => !roleSection || sectionForClass(name) === roleSection);

  const runReport = async () => {
    if (!session.trim()) { setError('Enter an academic session.'); return; }
    setLoading(true); setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('school-fees', {
        body: { action: 'get-data', academicSession: session.trim(), term },
      });
      if (invokeError) throw new Error(invokeError.message || 'School Fees request failed.');
      if (data?.error) throw new Error(data.error);
      setAccounts((data?.accounts || []) as FeeAccount[]);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report could not be loaded.');
    } finally { setLoading(false); }
  };

  const sendFeeReminders = async () => {
    if (!loaded || !debtors.length) return;
    const confirmed = window.confirm(
      'Send fee reminders to parents of ' + debtors.length + ' outstanding fee account(s) for ' + session + ' · ' + term + '? Parents with multiple fee categories will receive one combined reminder per child.'
    );
    if (!confirmed) return;
    setSendingReminder(true);
    setError('');
    setReminderNotice('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('parent-notifications', {
        body: {
          action: 'fee-reminder',
          academicSession: session.trim(),
          term,
          className: className === 'All Classes' ? '' : className,
          feeCategory: category === 'All Categories' ? '' : category,
        },
      });
      if (invokeError) throw new Error(invokeError.message || 'Fee reminders could not be sent.');
      if (data?.error) throw new Error(data.error);
      setReminderNotice(
        'Fee reminders created: ' + Number(data?.notifications || 0) +
        '. Emails sent: ' + Number(data?.emailsSent || 0) +
        '. Emails not sent: ' + Number(data?.emailsNotSent || 0) +
        '. Parents without a linked account: ' + Number(data?.unlinkedStudents || 0) + '.'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fee reminders could not be sent.');
    } finally {
      setSendingReminder(false);
    }
  };

  const rows = useMemo<FeeRow[]>(() => accounts.map(account => {
    const collected = (account.payments || []).reduce((sum, payment) =>
      sum + (payment.voided_at ? 0 : Number(payment.amount_paid || 0)), 0);
    const balance = account.is_exempted ? 0 : Math.max(0, Number(account.amount_due || 0) - collected);
    const status: FeeRow['status'] = account.is_exempted ? 'Exempt'
      : balance <= 0.009 ? 'Fully Paid' : collected > 0 ? 'Partially Paid' : 'Unpaid';
    return { ...account, collected, balance, status };
  }), [accounts]);

  const filtered = useMemo(() => rows.filter(row =>
    (className === 'All Classes' || row.class_name === className) &&
    (category === 'All Categories' || row.fee_category === category) &&
    (search.trim() === '' || [row.student_name_snapshot, row.admission_no_snapshot, row.class_name].some(value => value.toLowerCase().includes(search.trim().toLowerCase())))
  ), [rows, className, category, search]);

  const debtors = useMemo(() => filtered.filter(row => !row.is_exempted && row.balance > 0.009)
    .sort((a, b) => b.balance - a.balance), [filtered]);
  const paymentRows = useMemo(() => filtered.flatMap(account => (account.payments || []).map(payment => ({
    ...payment, student_name: account.student_name_snapshot, admission_no: account.admission_no_snapshot,
    class_name: account.class_name, fee_category: account.fee_category,
  }))).sort((a, b) => new Date(b.paid_at).getTime() - new Date(a.paid_at).getTime()), [filtered]);
  const validPayments = paymentRows.filter(payment => !payment.voided_at);
  const totalOutstanding = debtors.reduce((sum, row) => sum + row.balance, 0);
  const categoryLabel = (value: string) => categories.find(item => item.value === value)?.label || value;

  const debtorColumns: ExportColumn[] = [
    { label: 'Student Name', value: row => row.student_name_snapshot },
    { label: 'Admission Number', value: row => row.admission_no_snapshot },
    { label: 'Class', value: row => row.class_name },
    { label: 'Fee Category', value: row => categoryLabel(row.fee_category) },
    { label: 'Amount Due', value: row => row.amount_due },
    { label: 'Amount Paid', value: row => row.collected },
    { label: 'Outstanding Balance', value: row => row.balance },
    { label: 'Status', value: row => row.status },
  ];
  const paymentColumns: ExportColumn[] = [
    { label: 'Payment Date', value: row => dateLabel(row.paid_at) },
    { label: 'Receipt Number', value: row => row.receipt_number },
    { label: 'Student Name', value: row => row.student_name },
    { label: 'Admission Number', value: row => row.admission_no },
    { label: 'Class', value: row => row.class_name },
    { label: 'Fee Category', value: row => categoryLabel(row.fee_category) },
    { label: 'Amount', value: row => row.amount_paid },
    { label: 'Payment Method', value: row => row.payment_method },
    { label: 'Reference', value: row => row.payment_reference || '' },
    { label: 'Received By', value: row => row.received_by_name },
    { label: 'Status', value: row => row.voided_at ? 'Voided' : 'Valid' },
  ];

  return <section className="page-content">
    <div className="section-intro"><div><span className="eyebrow">SCHOOL FINANCE</span><h2>Student Fee Payment History & Defaulters Report</h2><p>Review individual student receipts and identify fee accounts with unpaid balances.</p></div><span className="count-pill">FEE REPORT</span></div>
    {error && <div className="error-banner">{error}</div>}
    {reminderNotice && <div className="success-banner">{reminderNotice}</div>}
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">REPORT FILTERS</span><h3>Academic period and student filters</h3><p>Payment history includes receipt date, receipt number, method and staff receiver. Voided receipts remain visible but are excluded from balances.</p></div><History /></div>
      <div className="attendance-controls">
        <label className="field"><span>Academic Session</span><input value={session} onChange={e => setSession(e.target.value)} placeholder="2026/2027"/></label>
        <label className="field"><span>Term</span><select value={term} onChange={e => setTerm(e.target.value)}><option>1st Term</option><option>2nd Term</option><option>3rd Term</option></select></label>
        <label className="field"><span>Class</span><select value={className} onChange={e => setClassName(e.target.value)}><option>All Classes</option>{availableClasses.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="field"><span>Fee Category</span><select value={category} onChange={e => setCategory(e.target.value)}><option>All Categories</option>{categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="field"><span>Search Student</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or admission number"/></label>
        <button type="button" className="primary-btn" disabled={loading || !session.trim()} onClick={runReport}>{loading ? 'Loading…' : 'Run Fee Report'}</button>
        <button type="button" className="quiet-btn" disabled={loading} onClick={runReport}><RefreshCw size={16}/> Refresh</button>
      </div>
      {!loaded ? <div className="empty-cell">Choose an academic session and term, then run the fee report.</div> : <>
        <div className="stats-grid" style={{ marginTop: 16 }}>
          <div className="stat-card"><span className="eyebrow">OUTSTANDING BALANCE</span><h3>{money(totalOutstanding)}</h3><small>For filtered fee accounts</small></div>
          <div className="stat-card"><span className="eyebrow">FEE ACCOUNTS WITH BALANCE</span><h3>{debtors.length.toLocaleString('en-NG')}</h3></div>
          <div className="stat-card"><span className="eyebrow">VALID RECEIPTS</span><h3>{validPayments.length.toLocaleString('en-NG')}</h3></div>
          <div className="stat-card"><span className="eyebrow">TOTAL RECEIVED</span><h3>{money(validPayments.reduce((sum, payment) => sum + Number(payment.amount_paid || 0), 0))}</h3></div>
        </div>
        <div className="table-actions" style={{ marginTop: 20 }}>
          <button type="button" className={view === 'defaulters' ? 'primary-btn' : 'quiet-btn'} onClick={() => setView('defaulters')}><AlertCircle size={16}/> Defaulters</button>
          <button type="button" className={view === 'payments' ? 'primary-btn' : 'quiet-btn'} onClick={() => setView('payments')}><History size={16}/> Payment History</button>
        </div>
        {view === 'defaulters' ? <>
          <div className="panel-heading" style={{ marginTop: 20 }}><div><span className="eyebrow">OUTSTANDING ACCOUNTS</span><h3>Students with unpaid balances</h3><p>Each row is one student fee category account. Students may appear more than once if they owe multiple fee categories.</p></div></div>
          <div className="table-actions">
            <button type="button" className="primary-btn" disabled={!debtors.length || sendingReminder} onClick={sendFeeReminders}><BellRing size={16}/>{sendingReminder ? 'Sending Reminders…' : 'Send Parent Fee Reminders'}</button>
            <button type="button" className="quiet-btn" disabled={!debtors.length} onClick={() => exportRowsCsv('Student Fee Defaulters', 'student-fee-defaulters-' + session.replaceAll('/', '-') + '-' + term.toLowerCase().replaceAll(' ', '-'), debtors, debtorColumns)}><Download size={16}/> Export Defaulters CSV</button>
            <button type="button" className="quiet-btn" disabled={!debtors.length} onClick={() => printRowsPdf('Student Fee Defaulters · ' + session + ' · ' + term, debtors, debtorColumns)}><Printer size={16}/> Print / Save PDF</button>
          </div>
          <div className="table-wrap"><table><thead><tr><th>Student</th><th>Admission No.</th><th>Class</th><th>Fee Category</th><th>Amount Due</th><th>Amount Paid</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>
            {debtors.map(row => <tr key={row.id}><td><b>{row.student_name_snapshot}</b></td><td>{row.admission_no_snapshot}</td><td>{row.class_name}</td><td>{categoryLabel(row.fee_category)}</td><td>{money(row.amount_due)}</td><td>{money(row.collected)}</td><td>{money(row.balance)}</td><td><span className="class-tag">{row.status}</span></td></tr>)}
            {!debtors.length && <tr><td colSpan={8}>No outstanding fee accounts found for the selected filters.</td></tr>}
          </tbody></table></div>
        </> : <>
          <div className="panel-heading" style={{ marginTop: 20 }}><div><span className="eyebrow">RECEIPT REGISTER</span><h3>Student payment history</h3><p>Newest receipts appear first. Voided receipts are clearly marked and are not included in totals.</p></div></div>
          <div className="table-actions">
            <button type="button" className="quiet-btn" disabled={!paymentRows.length} onClick={() => exportRowsCsv('Student Fee Payment History', 'student-fee-payment-history-' + session.replaceAll('/', '-') + '-' + term.toLowerCase().replaceAll(' ', '-'), paymentRows, paymentColumns)}><Download size={16}/> Export Payment History CSV</button>
            <button type="button" className="quiet-btn" disabled={!paymentRows.length} onClick={() => printRowsPdf('Student Fee Payment History · ' + session + ' · ' + term, paymentRows, paymentColumns)}><Printer size={16}/> Print / Save PDF</button>
          </div>
          <div className="table-wrap"><table><thead><tr><th>Date & Time</th><th>Receipt No.</th><th>Student</th><th>Admission No.</th><th>Class</th><th>Fee Category</th><th>Amount</th><th>Method</th><th>Received By</th><th>Status</th></tr></thead><tbody>
            {paymentRows.map(payment => <tr key={payment.id}><td>{dateLabel(payment.paid_at)}</td><td>{payment.receipt_number}</td><td><b>{payment.student_name}</b></td><td>{payment.admission_no}</td><td>{payment.class_name}</td><td>{categoryLabel(payment.fee_category)}</td><td>{money(payment.amount_paid)}</td><td>{payment.payment_method}</td><td>{payment.received_by_name || 'Unknown staff'}</td><td><span className="class-tag">{payment.voided_at ? 'Voided' : 'Valid'}</span></td></tr>)}
            {!paymentRows.length && <tr><td colSpan={10}>No payment records found for the selected filters.</td></tr>}
          </tbody></table></div>
        </>}
      </>}
    </div>
  </section>;
}
