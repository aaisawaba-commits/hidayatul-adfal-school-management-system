import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, ChartNoAxesCombined } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type FeePayment = { amount_paid: number; voided_at: string | null };
type FeeAccount = {
  id: string; student_id: string; admission_no_snapshot: string; student_name_snapshot: string;
  class_name: string; fee_category: string; amount_due: number; is_exempted: boolean;
  amount_paid: number; outstanding_balance: number; payments: FeePayment[];
};
type FeeRow = FeeAccount & { collected: number; balance: number; status: 'Exempt' | 'Fully Paid' | 'Partially Paid' | 'Unpaid' };
type ClassSummary = { class_name: string; accounts: number; students: number; expected: number; collected: number; outstanding: number; exempted: number };
const categories = [
  { value: 'school_fees', label: 'School Fees' },
  { value: 'examination_fee', label: 'Examination Fee' },
  { value: 'pta_fee', label: 'PTA Fee' },
];
const money = (value: number) => '₦' + Number(value || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const statusOptions = ['All Statuses', 'Fully Paid', 'Partially Paid', 'Unpaid', 'Exempt'];
const sectionForClass = (name: string) => {
  const value = String(name || '').trim().toLowerCase();
  if (value.startsWith('primary') || value.startsWith('pri')) return 'primary';
  if (value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior')) return 'junior';
  if (value.startsWith('ss') || value.startsWith('senior')) return 'senior';
  return '';
};

export default function SchoolFeesFinancialAnalysis({ classOptions, role }: { classOptions: string[]; role: string }) {
  const [session, setSession] = useState('2026/2027');
  const [term, setTerm] = useState('1st Term');
  const [className, setClassName] = useState('All Classes');
  const [category, setCategory] = useState('All Categories');
  const [status, setStatus] = useState('All Statuses');
  const [accounts, setAccounts] = useState<FeeAccount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
      setError(e instanceof Error ? e.message : 'The financial analysis could not be loaded.');
    } finally { setLoading(false); }
  };

  const rows = useMemo<FeeRow[]>(() => accounts.map(account => {
    const collected = (account.payments || []).reduce((sum, payment) =>
      sum + (payment.voided_at ? 0 : Number(payment.amount_paid || 0)), 0);
    const balance = account.is_exempted ? 0 : Math.max(0, Number(account.amount_due || 0) - collected);
    const rowStatus: FeeRow['status'] = account.is_exempted ? 'Exempt'
      : balance <= 0.009 ? 'Fully Paid' : collected > 0 ? 'Partially Paid' : 'Unpaid';
    return { ...account, collected, balance, status: rowStatus };
  }), [accounts]);

  const filtered = useMemo(() => rows.filter(row =>
    (className === 'All Classes' || row.class_name === className) &&
    (category === 'All Categories' || row.fee_category === category) &&
    (status === 'All Statuses' || row.status === status)
  ), [rows, className, category, status]);

  const totals = useMemo(() => filtered.reduce((sum, row) => ({
    expected: sum.expected + (row.is_exempted ? 0 : Number(row.amount_due || 0)),
    collected: sum.collected + row.collected,
    outstanding: sum.outstanding + row.balance,
    exempted: sum.exempted + (row.is_exempted ? 1 : 0),
    fullyPaid: sum.fullyPaid + (row.status === 'Fully Paid' ? 1 : 0),
    partiallyPaid: sum.partiallyPaid + (row.status === 'Partially Paid' ? 1 : 0),
    unpaid: sum.unpaid + (row.status === 'Unpaid' ? 1 : 0),
  }), { expected: 0, collected: 0, outstanding: 0, exempted: 0, fullyPaid: 0, partiallyPaid: 0, unpaid: 0 }), [filtered]);

  const classSummary = useMemo<ClassSummary[]>(() => {
    const grouped = new Map<string, ClassSummary & { studentIds: Set<string> }>();
    filtered.forEach(row => {
      let item = grouped.get(row.class_name);
      if (!item) {
        item = { class_name: row.class_name, accounts: 0, students: 0, expected: 0, collected: 0, outstanding: 0, exempted: 0, studentIds: new Set() };
        grouped.set(row.class_name, item);
      }
      item.accounts += 1;
      item.studentIds.add(row.student_id);
      item.expected += row.is_exempted ? 0 : Number(row.amount_due || 0);
      item.collected += row.collected;
      item.outstanding += row.balance;
      item.exempted += row.is_exempted ? 1 : 0;
    });
    return [...grouped.values()].map(({ studentIds, ...item }) => ({ ...item, students: studentIds.size }))
      .sort((a, b) => a.class_name.localeCompare(b.class_name));
  }, [filtered]);

  const categoryLabel = (value: string) => categories.find(item => item.value === value)?.label || value;
  const exportColumns: ExportColumn[] = [
    { label: 'Student Name', value: row => row.student_name_snapshot },
    { label: 'Admission Number', value: row => row.admission_no_snapshot },
    { label: 'Class', value: row => row.class_name },
    { label: 'Fee Category', value: row => categoryLabel(row.fee_category) },
    { label: 'Amount Due', value: row => row.is_exempted ? 0 : row.amount_due },
    { label: 'Amount Collected', value: row => row.collected },
    { label: 'Outstanding Balance', value: row => row.balance },
    { label: 'Status', value: row => row.status },
  ];

  return <section className="page-content">
    <div className="section-intro"><div><span className="eyebrow">SCHOOL FINANCE</span><h2>School Fees Financial Analysis</h2><p>Review assessed fees, collections, outstanding balances and payment status by class and fee category.</p></div><span className="count-pill">FINANCIAL REPORT</span></div>
    {error && <div className="error-banner">{error}</div>}
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">REPORT FILTERS</span><h3>Academic period and account filters</h3><p>Figures use current fee account balances and exclude voided receipts. Exempt accounts are excluded from expected fees and outstanding balances.</p></div><ChartNoAxesCombined/></div>
      <div className="attendance-controls">
        <label className="field"><span>Academic Session</span><input value={session} onChange={e => setSession(e.target.value)} placeholder="2026/2027"/></label>
        <label className="field"><span>Term</span><select value={term} onChange={e => setTerm(e.target.value)}><option>1st Term</option><option>2nd Term</option><option>3rd Term</option></select></label>
        <label className="field"><span>Class</span><select value={className} onChange={e => setClassName(e.target.value)}><option>All Classes</option>{availableClasses.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="field"><span>Fee Category</span><select value={category} onChange={e => setCategory(e.target.value)}><option>All Categories</option>{categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="field"><span>Payment Status</span><select value={status} onChange={e => setStatus(e.target.value)}>{statusOptions.map(item => <option key={item}>{item}</option>)}</select></label>
        <button type="button" className="primary-btn" disabled={loading || !session.trim()} onClick={runReport}>{loading ? 'Loading…' : 'Run Financial Analysis'}</button>
        <button type="button" className="quiet-btn" disabled={loading} onClick={runReport}><RefreshCw size={16}/> Refresh</button>
      </div>
      {!loaded ? <div className="empty-cell">Choose an academic session and term, then run the financial analysis.</div> : <>
        <div className="stats-grid" style={{ marginTop: 16 }}>
          <div className="stat-card"><span className="eyebrow">EXPECTED FEES</span><h3>{money(totals.expected)}</h3><small>Excludes exempt accounts</small></div>
          <div className="stat-card"><span className="eyebrow">FEES COLLECTED</span><h3>{money(totals.collected)}</h3><small>Valid receipts only</small></div>
          <div className="stat-card"><span className="eyebrow">OUTSTANDING BALANCE</span><h3>{money(totals.outstanding)}</h3></div>
          <div className="stat-card"><span className="eyebrow">COLLECTION RATE</span><h3>{totals.expected > 0 ? (totals.collected / totals.expected * 100).toFixed(1) + '%' : '0.0%'}</h3><small>Collected ÷ expected fees</small></div>
        </div>
        <div className="stats-grid" style={{ marginTop: 12 }}>
          <div className="stat-card"><span className="eyebrow">FULLY PAID FEE ACCOUNTS</span><h3>{totals.fullyPaid.toLocaleString('en-NG')}</h3></div>
          <div className="stat-card"><span className="eyebrow">PARTIALLY PAID</span><h3>{totals.partiallyPaid.toLocaleString('en-NG')}</h3></div>
          <div className="stat-card"><span className="eyebrow">UNPAID FEE ACCOUNTS</span><h3>{totals.unpaid.toLocaleString('en-NG')}</h3></div>
          <div className="stat-card"><span className="eyebrow">EXEMPT FEE ACCOUNTS</span><h3>{totals.exempted.toLocaleString('en-NG')}</h3><small>Exemptions are tracked separately</small></div>
        </div>
        <div className="panel-heading" style={{ marginTop: 22 }}><div><span className="eyebrow">CLASS BREAKDOWN</span><h3>Fee collection by class</h3></div></div>
        <div className="table-wrap"><table><thead><tr><th>Class</th><th>Students</th><th>Fee Accounts</th><th>Expected Fees</th><th>Collected</th><th>Outstanding</th><th>Exempt Accounts</th></tr></thead><tbody>
          {classSummary.map(item => <tr key={item.class_name}><td><b>{item.class_name}</b></td><td>{item.students}</td><td>{item.accounts}</td><td>{money(item.expected)}</td><td>{money(item.collected)}</td><td>{money(item.outstanding)}</td><td>{item.exempted}</td></tr>)}
          {!classSummary.length && <tr><td colSpan={7}>No fee accounts found for the selected filters.</td></tr>}
        </tbody></table></div>
        <div className="panel-heading" style={{ marginTop: 22 }}><div><span className="eyebrow">STUDENT FEE ACCOUNTS</span><h3>Payment status details</h3><p>Each row represents one student and one fee category.</p></div></div>
        <div className="table-actions">
          <button type="button" className="quiet-btn" disabled={!filtered.length} onClick={() => exportRowsCsv('School Fees Financial Analysis', 'school-fees-analysis-' + session.replaceAll('/', '-') + '-' + term.toLowerCase().replaceAll(' ', '-'), filtered, exportColumns)}><Download size={16}/> Export CSV</button>
          <button type="button" className="quiet-btn" disabled={!filtered.length} onClick={() => printRowsPdf('School Fees Financial Analysis · ' + session + ' · ' + term, filtered, exportColumns)}><Printer size={16}/> Print / Save PDF</button>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Student</th><th>Admission No.</th><th>Class</th><th>Fee Category</th><th>Amount Due</th><th>Collected</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>
          {filtered.map(row => <tr key={row.id}><td><b>{row.student_name_snapshot}</b></td><td>{row.admission_no_snapshot}</td><td>{row.class_name}</td><td>{categoryLabel(row.fee_category)}</td><td>{money(row.is_exempted ? 0 : Number(row.amount_due || 0))}</td><td>{money(row.collected)}</td><td>{money(row.balance)}</td><td><span className="class-tag">{row.status}</span></td></tr>)}
          {!filtered.length && <tr><td colSpan={8}>No fee accounts found for the selected filters.</td></tr>}
        </tbody></table></div>
      </>}
    </div>
  </section>;
}
