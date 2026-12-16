import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, Wallet, TrendingUp, ReceiptText } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type FeePayment = { amount_paid: number; paid_at: string; voided_at: string | null };
type FeeAccount = { id: string; student_id: string; student_name_snapshot: string; class_name: string; amount_due: number; is_exempted: boolean; outstanding_balance: number; payments: FeePayment[] };
type PayrollMonth = { activity_month: string; payroll_paid: number; payroll_pending: number };
type ExpenseRow = { expense_id: string; expense_date: string; amount: number; payment_status: 'Pending' | 'Paid'; paid_at: string | null };
type MonthRow = { month: string; fees_collected: number; payroll_paid: number; expenses_paid: number; total_spending: number; net_movement: number; payroll_pending: number; expenses_pending: number };
const money = (v: number) => '₦' + Number(v || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localToday = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthStart = (month: string) => month + '-01';
const monthEnd = (month: string) => { const [year, value] = month.split('-').map(Number); const day = new Date(year, value, 0).getDate(); return year + '-' + String(value).padStart(2, '0') + '-' + String(day).padStart(2, '0'); };
const monthLabel = (month: string) => new Date(month + '-01T00:00:00').toLocaleDateString('en-NG', { month: 'short', year: 'numeric' });
const paidMonth = (value: string) => { const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Africa/Lagos' }).formatToParts(new Date(value)); return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value; };

export default function SchoolWideFinancialDashboard() {
  const today = localToday();
  const [fromMonth, setFromMonth] = useState(today.slice(0, 4) + '-01');
  const [toMonth, setToMonth] = useState(today.slice(0, 7));
  const [session, setSession] = useState('2026/2027');
  const [term, setTerm] = useState('1st Term');
  const [accounts, setAccounts] = useState<FeeAccount[]>([]);
  const [payroll, setPayroll] = useState<PayrollMonth[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const runReport = async () => {
    if (!fromMonth || !toMonth || fromMonth > toMonth || !session.trim()) {
      setError('Choose a valid date range and academic session.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [feeResult, payrollResult, expenseResult] = await Promise.all([
        supabase.functions.invoke('school-fees', { body: { action: 'get-data', academicSession: session.trim(), term } }),
        supabase.rpc('school_financial_payroll_cashflow', { p_from_date: monthStart(fromMonth), p_to_date: monthEnd(toMonth) }),
        supabase.rpc('school_financial_expense_cashflow', { p_from_date: monthStart(fromMonth), p_to_date: monthEnd(toMonth) }),
      ]);
      if (feeResult.error) throw feeResult.error;
      if (feeResult.data?.error) throw new Error(feeResult.data.error);
      if (payrollResult.error) throw payrollResult.error;
      if (expenseResult.error) throw expenseResult.error;
      setAccounts((feeResult.data?.accounts || []) as FeeAccount[]);
      setPayroll((payrollResult.data || []) as PayrollMonth[]);
      setExpenses((expenseResult.data || []) as ExpenseRow[]);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The school financial dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const summary = useMemo(() => {
    const feeAccounts = accounts;
    const feesAssessed = feeAccounts.reduce((sum, a) => sum + (a.is_exempted ? 0 : Number(a.amount_due || 0)), 0);
    const outstandingFees = feeAccounts.reduce((sum, a) => sum + Number(a.outstanding_balance || 0), 0);
    const feesCollected = feeAccounts.reduce((sum, a) => sum + (a.payments || []).reduce((paid, p) => {
      const day = String(p.paid_at || '').slice(0, 10);
      return paid + (!p.voided_at && day >= monthStart(fromMonth) && day <= monthEnd(toMonth) ? Number(p.amount_paid || 0) : 0);
    }, 0), 0);
    const payrollPaid = payroll.reduce((sum, p) => sum + Number(p.payroll_paid || 0), 0);
    const payrollPending = payroll.reduce((sum, p) => sum + Number(p.payroll_pending || 0), 0);
    const expensesPaid = expenses.reduce((sum, e) => sum + (e.payment_status === 'Paid' ? Number(e.amount || 0) : 0), 0);
    const expensesPending = expenses.reduce((sum, e) => sum + (e.payment_status === 'Pending' ? Number(e.amount || 0) : 0), 0);
    return {
      feesAssessed, outstandingFees, feesCollected, payrollPaid, payrollPending, expensesPaid, expensesPending,
      totalSpending: payrollPaid + expensesPaid,
      totalPending: payrollPending + expensesPending,
      studentAccounts: feeAccounts.length,
      studentsWithBalance: feeAccounts.filter(a => Number(a.outstanding_balance || 0) > 0).length,
    };
  }, [accounts, payroll, expenses, fromMonth, toMonth]);

  const monthly = useMemo(() => {
    const map = new Map<string, MonthRow>();
    const get = (month: string) => {
      let row = map.get(month);
      if (!row) {
        row = { month, fees_collected: 0, payroll_paid: 0, expenses_paid: 0, total_spending: 0, net_movement: 0, payroll_pending: 0, expenses_pending: 0 };
        map.set(month, row);
      }
      return row;
    };
    accounts.forEach(account => (account.payments || []).forEach(payment => {
      const day = String(payment.paid_at || '').slice(0, 10);
      if (payment.voided_at || day < monthStart(fromMonth) || day > monthEnd(toMonth)) return;
      get(day.slice(0, 7)).fees_collected += Number(payment.amount_paid || 0);
    }));
    payroll.forEach(row => {
      const m = String(row.activity_month).slice(0, 7);
      get(m).payroll_paid += Number(row.payroll_paid || 0);
      get(m).payroll_pending += Number(row.payroll_pending || 0);
    });
    expenses.forEach(row => {
      if (row.payment_status === 'Paid' && row.paid_at) get(paidMonth(row.paid_at)).expenses_paid += Number(row.amount || 0);
      else if (row.payment_status === 'Pending') get(String(row.expense_date).slice(0, 7)).expenses_pending += Number(row.amount || 0);
    });
    return [...map.values()].map(row => ({
      ...row,
      total_spending: row.payroll_paid + row.expenses_paid,
      net_movement: row.fees_collected - row.payroll_paid - row.expenses_paid,
    })).sort((a, b) => b.month.localeCompare(a.month));
  }, [accounts, payroll, expenses, fromMonth, toMonth]);

  const columns: ExportColumn[] = [
    { label: 'Month', value: r => r.month },
    { label: 'Student Fees Collected', value: r => r.fees_collected },
    { label: 'Payroll Paid', value: r => r.payroll_paid },
    { label: 'Staff Expenses Paid', value: r => r.expenses_paid },
    { label: 'Total Actual Spending', value: r => r.total_spending },
    { label: 'Net Cash Movement', value: r => r.net_movement },
    { label: 'Payroll Pending', value: r => r.payroll_pending },
    { label: 'Expenses Pending', value: r => r.expenses_pending },
  ];

  return <section className="page-content">
    <div className="section-intro">
      <div><span className="eyebrow">SCHOOL FINANCE</span><h2>School-Wide Financial Dashboard</h2><p>Review recorded student fee collections, outstanding balances, staff payroll and non-payroll expenses in one place.</p></div>
      <span className="count-pill">OWNER ONLY</span>
    </div>
    {error && <div className="error-banner">{error}</div>}
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">REPORT FILTERS</span><h3>Financial reporting period</h3><p>Student fee balances cover the selected academic term. Cash receipts and paid staff spending use actual payment dates in the selected full months. Pending commitments are grouped by their payroll or expense month.</p></div><Wallet/></div>
      <div className="attendance-controls">
        <label className="field"><span>Academic Session</span><input value={session} onChange={e => setSession(e.target.value)} placeholder="2026/2027"/></label>
        <label className="field"><span>Term</span><select value={term} onChange={e => setTerm(e.target.value)}><option>1st Term</option><option>2nd Term</option><option>3rd Term</option></select></label>
        <label className="field"><span>From Month</span><input type="month" value={fromMonth} max={toMonth} onChange={e => setFromMonth(e.target.value)}/></label>
        <label className="field"><span>To Month</span><input type="month" value={toMonth} min={fromMonth} onChange={e => setToMonth(e.target.value)}/></label>
        <button type="button" className="primary-btn" disabled={loading || !session.trim() || !fromMonth || !toMonth || fromMonth > toMonth} onClick={runReport}>{loading ? 'Loading…' : 'Run Financial Dashboard'}</button>
        <button type="button" className="quiet-btn" disabled={loading} onClick={runReport}><RefreshCw size={16}/> Refresh</button>
      </div>
      {!loaded ? <div className="empty-cell">Select the academic period and date range, then run the dashboard to load school financial figures.</div> : <>
        <div className="stats-grid" style={{marginTop:16}}>
          <div className="stat-card"><span className="eyebrow">STUDENT FEES COLLECTED</span><h3>{money(summary.feesCollected)}</h3><small>Non-voided receipts recorded within the selected months</small></div>
          <div className="stat-card"><span className="eyebrow">OUTSTANDING STUDENT FEES</span><h3>{money(summary.outstandingFees)}</h3><small>{summary.studentsWithBalance.toLocaleString('en-NG')} fee accounts with a balance</small></div>
          <div className="stat-card"><span className="eyebrow">TOTAL ACTUAL SPENDING</span><h3>{money(summary.totalSpending)}</h3><small>Payroll and staff expenses actually paid in the selected months</small></div>
          <div className="stat-card"><span className="eyebrow">NET CASH MOVEMENT</span><h3>{money(summary.feesCollected - summary.totalSpending)}</h3><small>Fee receipts less staff payments made in the selected months</small></div>
        </div>
        <div className="stats-grid" style={{marginTop:12}}>
          <div className="stat-card"><span className="eyebrow">TOTAL FEES ASSESSED</span><h3>{money(summary.feesAssessed)}</h3><small>Exempted accounts excluded</small></div>
          <div className="stat-card"><span className="eyebrow">PAYROLL PAID</span><h3>{money(summary.payrollPaid)}</h3></div>
          <div className="stat-card"><span className="eyebrow">STAFF EXPENSES PAID</span><h3>{money(summary.expensesPaid)}</h3></div>
          <div className="stat-card"><span className="eyebrow">PENDING COMMITMENTS</span><h3>{money(summary.totalPending)}</h3><small>Unpaid payroll + unpaid staff expenses</small></div>
        </div>
        <p className="form-hint" style={{marginTop:14}}>Important: this dashboard reports student fee receipts recorded in School Fees and staff payroll/expenses recorded in the app. It does not include unrecorded cash, donations, grants, or other income and expenses. Outstanding fees are the current balance for all accounts in the selected term. Receipts and paid spending follow their actual payment dates; pending commitments are shown separately by their payroll or expense month. This is a management summary, not a bank balance.</p>
        <div className="panel-heading" style={{marginTop:22}}><div><span className="eyebrow">MONTHLY BREAKDOWN</span><h3>Collections and spending</h3></div><TrendingUp/></div>
        <div className="table-actions">
          <button type="button" className="quiet-btn" disabled={!monthly.length} onClick={() => exportRowsCsv('School-Wide Financial Dashboard', 'school-wide-financial-dashboard-' + fromMonth + '-to-' + toMonth, monthly, columns)}><Download size={16}/> Export CSV</button>
          <button type="button" className="quiet-btn" disabled={!monthly.length} onClick={() => printRowsPdf('School-Wide Financial Dashboard · ' + fromMonth + ' to ' + toMonth, monthly, columns)}><Printer size={16}/> Print / Save PDF</button>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Month</th><th>Fees Collected</th><th>Payroll Paid</th><th>Staff Expenses Paid</th><th>Total Spending</th><th>Net Cash Movement</th><th>Payroll Pending</th><th>Expenses Pending</th></tr></thead><tbody>
          {monthly.map(row => <tr key={row.month}><td><b>{monthLabel(row.month)}</b></td><td>{money(row.fees_collected)}</td><td>{money(row.payroll_paid)}</td><td>{money(row.expenses_paid)}</td><td><b>{money(row.total_spending)}</b></td><td>{money(row.net_movement)}</td><td>{money(row.payroll_pending)}</td><td>{money(row.expenses_pending)}</td></tr>)}
          {!monthly.length && <tr><td colSpan={8}>No financial records found for the selected period.</td></tr>}
        </tbody></table></div>
        <div className="form-hint" style={{marginTop:12}}><ReceiptText size={15}/> {summary.studentAccounts.toLocaleString('en-NG')} student fee account(s) included for {session} · {term}.</div>
      </>}
    </div>
  </section>;
}
