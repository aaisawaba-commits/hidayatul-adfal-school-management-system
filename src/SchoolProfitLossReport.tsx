import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, TrendingUp } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type FeePayment = { amount_paid: number; paid_at: string; voided_at: string | null };
type FeeAccount = { payments: FeePayment[] };
type PayrollMonth = { activity_month: string; payroll_paid: number; payroll_pending: number };
type ExpenseRow = { expense_date: string; amount: number; payment_status: 'Pending' | 'Paid'; paid_at: string | null };
type MonthRow = { month: string; income: number; payroll: number; expenses: number; total_costs: number; net_result: number; pending_payroll: number; pending_expenses: number };
const money = (v: number) => '₦' + Number(v || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const firstDay = (m: string) => m + '-01';
const lastDay = (m: string) => { const [y,n] = m.split('-').map(Number); return y + '-' + String(n).padStart(2, '0') + '-' + String(new Date(y,n,0).getDate()).padStart(2, '0'); };
const monthOf = (value: string) => { const parts = new Intl.DateTimeFormat('en-CA', { year:'numeric', month:'2-digit', timeZone:'Africa/Lagos' }).formatToParts(new Date(value)); return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value; };
const monthName = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-NG', { month:'long', year:'numeric' });

export default function SchoolProfitLossReport() {
  const current = todayMonth();
  const [fromMonth,setFromMonth] = useState(current.slice(0,4) + '-01');
  const [toMonth,setToMonth] = useState(current);
  const [session,setSession] = useState('2026/2027');
  const [term,setTerm] = useState('1st Term');
  const [accounts,setAccounts] = useState<FeeAccount[]>([]);
  const [payroll,setPayroll] = useState<PayrollMonth[]>([]);
  const [expenses,setExpenses] = useState<ExpenseRow[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');

  const runReport = async () => {
    if (!session.trim() || !fromMonth || !toMonth || fromMonth > toMonth) { setError('Choose a valid academic session and reporting period.'); return; }
    setLoading(true); setError('');
    try {
      const [feeResult,payrollResult,expenseResult] = await Promise.all([
        supabase.functions.invoke('school-fees',{body:{action:'get-data',academicSession:session.trim(),term}}),
        supabase.rpc('school_financial_payroll_cashflow',{p_from_date:firstDay(fromMonth),p_to_date:lastDay(toMonth)}),
        supabase.rpc('school_financial_expense_cashflow',{p_from_date:firstDay(fromMonth),p_to_date:lastDay(toMonth)}),
      ]);
      if (feeResult.error) throw feeResult.error;
      if (feeResult.data?.error) throw new Error(feeResult.data.error);
      if (payrollResult.error) throw payrollResult.error;
      if (expenseResult.error) throw expenseResult.error;
      setAccounts((feeResult.data?.accounts || []) as FeeAccount[]);
      setPayroll((payrollResult.data || []) as PayrollMonth[]);
      setExpenses((expenseResult.data || []) as ExpenseRow[]);
      setLoaded(true);
    } catch(e) { setError(e instanceof Error ? e.message : 'The report could not be loaded.'); }
    finally { setLoading(false); }
  };

  const monthly = useMemo(() => {
    const rows = new Map<string,MonthRow>();
    const get = (m:string) => {
      let r = rows.get(m);
      if (!r) { r={month:m,income:0,payroll:0,expenses:0,total_costs:0,net_result:0,pending_payroll:0,pending_expenses:0}; rows.set(m,r); }
      return r;
    };
    accounts.forEach(a => (a.payments || []).forEach(p => {
      if (!p.voided_at && p.paid_at) {
        const day = new Date(p.paid_at);
        const localDay = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(day);
        if (localDay >= firstDay(fromMonth) && localDay <= lastDay(toMonth)) get(monthOf(p.paid_at)).income += Number(p.amount_paid || 0);
      }
    }));
    payroll.forEach(p => {
      const m=String(p.activity_month).slice(0,7);
      get(m).payroll += Number(p.payroll_paid || 0);
      get(m).pending_payroll += Number(p.payroll_pending || 0);
    });
    expenses.forEach(e => {
      if (e.payment_status==='Paid' && e.paid_at) get(monthOf(e.paid_at)).expenses += Number(e.amount || 0);
      else if (e.payment_status==='Pending') get(String(e.expense_date).slice(0,7)).pending_expenses += Number(e.amount || 0);
    });
    return [...rows.values()].map(r=>({...r,total_costs:r.payroll+r.expenses,net_result:r.income-r.payroll-r.expenses})).sort((a,b)=>b.month.localeCompare(a.month));
  },[accounts,payroll,expenses,fromMonth,toMonth]);

  const totals = useMemo(()=>monthly.reduce((a,r)=>({
    income:a.income+r.income,payroll:a.payroll+r.payroll,expenses:a.expenses+r.expenses,
    pendingPayroll:a.pendingPayroll+r.pending_payroll,pendingExpenses:a.pendingExpenses+r.pending_expenses
  }),{income:0,payroll:0,expenses:0,pendingPayroll:0,pendingExpenses:0}),[monthly]);
  const costs=totals.payroll+totals.expenses;
  const columns: ExportColumn[] = [
    {label:'Month',value:r=>r.month},{label:'Recorded Fee Income',value:r=>r.income},
    {label:'Payroll Paid',value:r=>r.payroll},{label:'Staff Expenses Paid',value:r=>r.expenses},
    {label:'Total Costs Paid',value:r=>r.total_costs},{label:'Net Result',value:r=>r.net_result},
    {label:'Pending Payroll',value:r=>r.pending_payroll},{label:'Pending Staff Expenses',value:r=>r.pending_expenses},
  ];

  return <section className="page-content">
    <div className="section-intro"><div><span className="eyebrow">SCHOOL FINANCE</span><h2>School Profit &amp; Loss Report</h2><p>Compare recorded student fee income with payroll and staff expenses paid during a selected period.</p></div><span className="count-pill">OWNER ONLY</span></div>
    {error && <div className="error-banner">{error}</div>}
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">REPORT FILTERS</span><h3>Reporting period</h3><p>Paid income and costs are assigned to their actual payment dates in Nigeria time. Unpaid commitments are shown separately.</p></div><TrendingUp/></div>
      <div className="attendance-controls">
        <label className="field"><span>Academic Session</span><input value={session} onChange={e=>setSession(e.target.value)} placeholder="2026/2027"/></label>
        <label className="field"><span>Term</span><select value={term} onChange={e=>setTerm(e.target.value)}><option>1st Term</option><option>2nd Term</option><option>3rd Term</option></select></label>
        <label className="field"><span>From Month</span><input type="month" value={fromMonth} max={toMonth} onChange={e=>setFromMonth(e.target.value)}/></label>
        <label className="field"><span>To Month</span><input type="month" value={toMonth} min={fromMonth} onChange={e=>setToMonth(e.target.value)}/></label>
        <button type="button" className="primary-btn" disabled={loading || !session.trim() || fromMonth>toMonth} onClick={runReport}>{loading?'Loading…':'Run Profit & Loss Report'}</button>
        <button type="button" className="quiet-btn" disabled={loading} onClick={runReport}><RefreshCw size={16}/> Refresh</button>
      </div>
      {!loaded ? <div className="empty-cell">Choose the academic session, term and date range, then run the report.</div> : <>
        <div className="stats-grid" style={{marginTop:16}}>
          <div className="stat-card"><span className="eyebrow">RECORDED FEE INCOME</span><h3>{money(totals.income)}</h3><small>Non-voided student fee receipts</small></div>
          <div className="stat-card"><span className="eyebrow">PAYROLL PAID</span><h3>{money(totals.payroll)}</h3></div>
          <div className="stat-card"><span className="eyebrow">STAFF EXPENSES PAID</span><h3>{money(totals.expenses)}</h3></div>
          <div className="stat-card"><span className="eyebrow">NET RESULT</span><h3>{money(totals.income-costs)}</h3><small>Recorded fee income less recorded paid costs</small></div>
        </div>
        <div className="stats-grid" style={{marginTop:12}}>
          <div className="stat-card"><span className="eyebrow">TOTAL COSTS PAID</span><h3>{money(costs)}</h3><small>Payroll + staff expenses</small></div>
          <div className="stat-card"><span className="eyebrow">PENDING PAYROLL</span><h3>{money(totals.pendingPayroll)}</h3></div>
          <div className="stat-card"><span className="eyebrow">PENDING STAFF EXPENSES</span><h3>{money(totals.pendingExpenses)}</h3></div>
          <div className="stat-card"><span className="eyebrow">TOTAL PENDING</span><h3>{money(totals.pendingPayroll+totals.pendingExpenses)}</h3><small>Unpaid commitments; not deducted from net result</small></div>
        </div>
        <p className="form-hint" style={{marginTop:14}}>Important accounting note: this is a cash-basis management report using only student fee receipts recorded in School Fees and payroll/staff expenses recorded in this app. It excludes other income (such as donations, grants or other charges) and expenses not entered in the app. It is not an audited or full accrual-basis accounting statement. Pending commitments are displayed separately and are not included in paid costs.</p>
        <div className="panel-heading" style={{marginTop:22}}><div><span className="eyebrow">MONTHLY BREAKDOWN</span><h3>Income and expenditure</h3></div><TrendingUp/></div>
        <div className="table-actions">
          <button type="button" className="quiet-btn" disabled={!monthly.length} onClick={()=>exportRowsCsv('School Profit and Loss Report','school-profit-loss-'+fromMonth+'-to-'+toMonth,monthly,columns)}><Download size={16}/> Export CSV</button>
          <button type="button" className="quiet-btn" disabled={!monthly.length} onClick={()=>printRowsPdf('School Profit & Loss Report · '+fromMonth+' to '+toMonth,monthly,columns)}><Printer size={16}/> Print / Save PDF</button>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Month</th><th>Recorded Fee Income</th><th>Payroll Paid</th><th>Staff Expenses Paid</th><th>Total Costs Paid</th><th>Net Result</th><th>Payroll Pending</th><th>Expenses Pending</th></tr></thead><tbody>
          {monthly.map(r=><tr key={r.month}><td><b>{monthName(r.month)}</b></td><td>{money(r.income)}</td><td>{money(r.payroll)}</td><td>{money(r.expenses)}</td><td><b>{money(r.total_costs)}</b></td><td>{money(r.net_result)}</td><td>{money(r.pending_payroll)}</td><td>{money(r.pending_expenses)}</td></tr>)}
          {!monthly.length && <tr><td colSpan={8}>No financial records found for the selected period.</td></tr>}
        </tbody></table></div>
      </>}
    </div>
  </section>;
}
