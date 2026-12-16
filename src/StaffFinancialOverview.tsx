import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, ChartNoAxesCombined } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type PayrollMonth={payroll_month:string;staff_count:number;gross_total:number;deduction_total:number;net_total:number;paid_total:number;pending_total:number};
type ExpenseRow={expense_id:string;expense_date:string;amount:number;payment_status:'Pending'|'Paid'};
type MonthRow={month:string;staff_count:number;gross_payroll:number;payroll_paid:number;payroll_pending:number;expenses_paid:number;expenses_pending:number;actual_spending:number;pending_total:number};
const money=(v:number)=>'₦'+Number(v||0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
const currentMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const initialFrom=()=>{const d=new Date();d.setMonth(d.getMonth()-11);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const firstDay=(m:string)=>m+'-01';
const lastDay=(m:string)=>{const [y,mo]=m.split('-').map(Number);return new Date(y,mo,0).toISOString().slice(0,10);};
const label=(m:string)=>new Date(m+'-01T00:00:00').toLocaleDateString('en-NG',{month:'long',year:'numeric'});

export default function StaffFinancialOverview(){
 const [fromMonth,setFromMonth]=useState(initialFrom);
 const [toMonth,setToMonth]=useState(currentMonth);
 const [payroll,setPayroll]=useState<PayrollMonth[]>([]);
 const [expenses,setExpenses]=useState<ExpenseRow[]>([]);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [loaded,setLoaded]=useState(false);
 const run=async()=>{
  if(!fromMonth||!toMonth||fromMonth>toMonth){setError('Choose a valid month range.');return;}
  setLoading(true);setError('');
  try{
   const [p,e]=await Promise.all([
    supabase.rpc('school_payroll_history',{p_from_month:firstDay(fromMonth),p_to_month:firstDay(toMonth)}),
    supabase.rpc('school_staff_expense_list',{p_from_date:firstDay(fromMonth),p_to_date:lastDay(toMonth),p_category:null,p_staff_id:null})
   ]);
   if(p.error)throw p.error;if(e.error)throw e.error;
   setPayroll((p.data||[]) as PayrollMonth[]);setExpenses((e.data||[]) as ExpenseRow[]);setLoaded(true);
  }catch(err){setError(err instanceof Error?err.message:'Staff financial overview could not be loaded.');}
  finally{setLoading(false);}
 };
 const monthly=useMemo(()=>{
  const map=new Map<string,MonthRow>();
  const get=(m:string)=>{let r=map.get(m);if(!r){r={month:m,staff_count:0,gross_payroll:0,payroll_paid:0,payroll_pending:0,expenses_paid:0,expenses_pending:0,actual_spending:0,pending_total:0};map.set(m,r);}return r;};
  payroll.forEach(p=>{const r=get(p.payroll_month.slice(0,7));r.staff_count=Number(p.staff_count||0);r.gross_payroll=Number(p.gross_total||0);r.payroll_paid=Number(p.paid_total||0);r.payroll_pending=Number(p.pending_total||0);});
  expenses.forEach(e=>{const r=get(e.expense_date.slice(0,7));if(e.payment_status==='Paid')r.expenses_paid+=Number(e.amount||0);else r.expenses_pending+=Number(e.amount||0);});
  return [...map.values()].map(r=>({...r,actual_spending:r.payroll_paid+r.expenses_paid,pending_total:r.payroll_pending+r.expenses_pending})).sort((a,b)=>b.month.localeCompare(a.month));
 },[payroll,expenses]);
 const totals=useMemo(()=>monthly.reduce((a,r)=>({gross:a.gross+r.gross_payroll,payrollPaid:a.payrollPaid+r.payroll_paid,payrollPending:a.payrollPending+r.payroll_pending,expensesPaid:a.expensesPaid+r.expenses_paid,expensesPending:a.expensesPending+r.expenses_pending,actual:a.actual+r.actual_spending,pending:a.pending+r.pending_total,staffMonths:a.staffMonths+r.staff_count}),{gross:0,payrollPaid:0,payrollPending:0,expensesPaid:0,expensesPending:0,actual:0,pending:0,staffMonths:0}),[monthly]);
 const columns:ExportColumn[]=[{label:'Month',value:r=>r.month},{label:'Staff Count',value:r=>r.staff_count},{label:'Gross Payroll',value:r=>r.gross_payroll},{label:'Payroll Paid',value:r=>r.payroll_paid},{label:'Payroll Pending',value:r=>r.payroll_pending},{label:'Expenses Paid',value:r=>r.expenses_paid},{label:'Expenses Pending',value:r=>r.expenses_pending},{label:'Total Actual Spending',value:r=>r.actual_spending},{label:'Total Pending',value:r=>r.pending_total}];
 return <div className="panel form-panel" style={{marginTop:16}}>
  <div className="panel-heading"><div><span className="eyebrow">COMBINED STAFF FINANCE</span><h3>Staff Financial Overview</h3><p>One report combining payroll and non-payroll staff expenses, without double counting.</p></div><ChartNoAxesCombined/></div>
  {error&&<div className="error-box">{error}</div>}
  <div className="attendance-controls">
   <label className="field"><span>From Month</span><input type="month" value={fromMonth} max={toMonth} onChange={e=>setFromMonth(e.target.value)}/></label>
   <label className="field"><span>To Month</span><input type="month" value={toMonth} min={fromMonth} onChange={e=>setToMonth(e.target.value)}/></label>
   <button type="button" className="primary-btn" disabled={loading||!fromMonth||!toMonth||fromMonth>toMonth} onClick={run}>{loading?'Loading…':'Run Financial Overview'}</button>
   <button type="button" className="quiet-btn" disabled={loading} onClick={run}><RefreshCw size={16}/> Refresh</button>
  </div>
  {!loaded?<div className="empty-cell">Choose a date range and run the report to view combined staff finances.</div>:<>
   <div className="stats-grid" style={{marginTop:14}}>
    <div className="stat-card"><span className="eyebrow">TOTAL ACTUAL STAFF SPENDING</span><h3>{money(totals.actual)}</h3><small>Payroll paid plus expenses paid</small></div>
    <div className="stat-card"><span className="eyebrow">TOTAL PENDING COMMITMENTS</span><h3>{money(totals.pending)}</h3><small>Unpaid salary plus unpaid expenses</small></div>
    <div className="stat-card"><span className="eyebrow">PAYROLL ACTUALLY PAID</span><h3>{money(totals.payrollPaid)}</h3></div>
    <div className="stat-card"><span className="eyebrow">STAFF EXPENSES PAID</span><h3>{money(totals.expensesPaid)}</h3></div>
   </div>
   <div className="stats-grid" style={{marginTop:12}}>
    <div className="stat-card"><span className="eyebrow">GROSS PAYROLL</span><h3>{money(totals.gross)}</h3><small>Before deductions</small></div>
    <div className="stat-card"><span className="eyebrow">PENDING SALARY</span><h3>{money(totals.payrollPending)}</h3></div>
    <div className="stat-card"><span className="eyebrow">PENDING EXPENSES</span><h3>{money(totals.expensesPending)}</h3></div>
    <div className="stat-card"><span className="eyebrow">STAFF-MONTH RECORDS</span><h3>{totals.staffMonths.toLocaleString('en-NG')}</h3></div>
   </div>
   <p className="form-hint">Actual spending includes only records marked Paid. Pending amounts are shown separately. Gross payroll is shown for reference and is not added again to net salary payments. Salary allowances remain part of payroll, not separate expenses.</p>
   <div className="table-actions" style={{marginTop:14}}><button type="button" className="quiet-btn" disabled={!monthly.length} onClick={()=>exportRowsCsv('Staff Financial Overview','staff-financial-overview-'+fromMonth+'-to-'+toMonth,monthly,columns)}><Download size={16}/> Export Overview CSV</button><button type="button" className="quiet-btn" disabled={!monthly.length} onClick={()=>printRowsPdf('Staff Financial Overview · '+fromMonth+' to '+toMonth,monthly,columns)}><Printer size={16}/> Print / Save PDF</button></div>
   <div className="table-wrap"><table><thead><tr><th>Month</th><th>Staff</th><th>Gross Payroll</th><th>Payroll Paid</th><th>Payroll Pending</th><th>Expenses Paid</th><th>Expenses Pending</th><th>Actual Spending</th><th>Total Pending</th></tr></thead><tbody>{monthly.map(r=><tr key={r.month}><td><b>{label(r.month)}</b></td><td>{r.staff_count}</td><td>{money(r.gross_payroll)}</td><td>{money(r.payroll_paid)}</td><td>{money(r.payroll_pending)}</td><td>{money(r.expenses_paid)}</td><td>{money(r.expenses_pending)}</td><td><b>{money(r.actual_spending)}</b></td><td>{money(r.pending_total)}</td></tr>)}</tbody></table>{!monthly.length&&<div className="empty-cell">No payroll or staff expense records found for this period.</div>}</div>
  </>}
 </div>;
}
