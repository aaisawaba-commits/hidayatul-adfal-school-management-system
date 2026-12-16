import { useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, Wallet, TrendingUp } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type BudgetRow={budget_month:string;payroll_budget:number;expenses_budget:number;notes:string|null;updated_at:string};
type PayrollRow={payroll_month:string;paid_total:number;pending_total:number};
type ExpenseRow={expense_date:string;amount:number;payment_status:'Paid'|'Pending'};
type MonthView={month:string;payroll_budget:number;expenses_budget:number;total_budget:number;payroll_actual:number;expenses_actual:number;actual:number;remaining:number;pending:number;notes:string};
const cash=(v:number)=>'₦'+Number(v||0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
const monthNow=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const first=(m:string)=>m+'-01';
const last=(m:string)=>{const [y,mo]=m.split('-').map(Number);return new Date(y,mo,0).toISOString().slice(0,10);};
const monthName=(m:string)=>new Date(first(m)+'T00:00:00').toLocaleDateString('en-NG',{month:'long',year:'numeric'});

export default function StaffFinancialBudgetForecast(){
 const today=monthNow();
 const [year,setYear]=useState(String(new Date().getFullYear()));
 const [month,setMonth]=useState(today);
 const [payrollBudget,setPayrollBudget]=useState('');
 const [expensesBudget,setExpensesBudget]=useState('');
 const [notes,setNotes]=useState('');
 const [budgets,setBudgets]=useState<BudgetRow[]>([]);
 const [payroll,setPayroll]=useState<PayrollRow[]>([]);
 const [expenses,setExpenses]=useState<ExpenseRow[]>([]);
 const [loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const from=year+'-01';
 const to=year+'-12';
 const load=async()=>{
  setBusy(true);setError('');setMessage('');
  try{
   const [b,p,e]=await Promise.all([
    supabase.rpc('school_staff_budget_list',{p_from_month:first(from),p_to_month:first(to)}),
    supabase.rpc('school_payroll_history',{p_from_month:first(from),p_to_month:first(to)}),
    supabase.rpc('school_staff_expense_list',{p_from_date:first(from),p_to_date:last(to),p_category:null,p_staff_id:null})
   ]);
   if(b.error)throw b.error;if(p.error)throw p.error;if(e.error)throw e.error;
   setBudgets((b.data||[]) as BudgetRow[]);setPayroll((p.data||[]) as PayrollRow[]);setExpenses((e.data||[]) as ExpenseRow[]);setLoaded(true);
  }catch(err){setError(err instanceof Error?err.message:'The staff budget report could not be loaded.');}
  finally{setBusy(false);}
 };
 const rows=useMemo(()=>{
  const map=new Map<string,MonthView>();
  const get=(m:string)=>{let r=map.get(m);if(!r){r={month:m,payroll_budget:0,expenses_budget:0,total_budget:0,payroll_actual:0,expenses_actual:0,actual:0,remaining:0,pending:0,notes:''};map.set(m,r);}return r;};
  budgets.forEach(b=>{const r=get(b.budget_month.slice(0,7));r.payroll_budget=Number(b.payroll_budget||0);r.expenses_budget=Number(b.expenses_budget||0);r.notes=b.notes||'';});
  payroll.forEach(p=>{const r=get(p.payroll_month.slice(0,7));r.payroll_actual=Number(p.paid_total||0);r.pending+=Number(p.pending_total||0);});
  expenses.forEach(e=>{const r=get(e.expense_date.slice(0,7));if(e.payment_status==='Paid')r.expenses_actual+=Number(e.amount||0);else r.pending+=Number(e.amount||0);});
  return [...map.values()].map(r=>({...r,total_budget:r.payroll_budget+r.expenses_budget,actual:r.payroll_actual+r.expenses_actual,remaining:r.payroll_budget+r.expenses_budget-r.payroll_actual-r.expenses_actual})).sort((a,b)=>a.month.localeCompare(b.month));
 },[budgets,payroll,expenses]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({budget:a.budget+r.total_budget,actual:a.actual+r.actual,pending:a.pending+r.pending}),{budget:0,actual:0,pending:0}),[rows]);
 const currentYear=new Date().getFullYear();
 const elapsed=Number(year)<currentYear?12:Number(year)>currentYear?0:new Date().getMonth()+1;
 const projected=elapsed?totals.actual/elapsed*12:0;
 const yearBudget=totals.budget;
 const variance=yearBudget-projected;
 const save=async()=>{
  if(!month||month.slice(0,4)!==year||payrollBudget===''||expensesBudget===''||Number(payrollBudget)<0||Number(expensesBudget)<0){setError('Enter valid non-negative monthly budget amounts for the selected year.');return;}
  setBusy(true);setError('');setMessage('');
  try{
   const {error:e}=await supabase.rpc('school_staff_budget_save',{p_month:first(month),p_payroll_budget:Number(payrollBudget),p_expenses_budget:Number(expensesBudget),p_notes:notes.trim()||null});
   if(e)throw e;
   await load();setMessage('Monthly staff budget saved.');
  }catch(err){setError(err instanceof Error?err.message:'The monthly budget could not be saved.');setBusy(false);}
 };
 const editMonth=(m:string)=>{setMonth(m);const b=budgets.find(x=>x.budget_month.slice(0,7)===m);setPayrollBudget(b?String(b.payroll_budget):'');setExpensesBudget(b?String(b.expenses_budget):'');setNotes(b?.notes||'');};
 const columns:ExportColumn[]=[{label:'Month',value:r=>r.month},{label:'Payroll Budget',value:r=>r.payroll_budget},{label:'Expenses Budget',value:r=>r.expenses_budget},{label:'Total Budget',value:r=>r.total_budget},{label:'Payroll Actually Paid',value:r=>r.payroll_actual},{label:'Expenses Actually Paid',value:r=>r.expenses_actual},{label:'Actual Spending',value:r=>r.actual},{label:'Budget Remaining',value:r=>r.remaining},{label:'Pending Commitments',value:r=>r.pending},{label:'Notes',value:r=>r.notes}];
 return <div className="panel form-panel" style={{marginTop:16}}>
  <div className="panel-heading"><div><span className="eyebrow">STAFF FINANCE PLANNING</span><h3>Staff Financial Budget & Forecast</h3><p>Set monthly staff budgets and compare them with recorded payroll and staff expenses.</p></div><TrendingUp/></div>
  {error&&<div className="error-box">{error}</div>}{message&&<div className="notice-banner">{message}</div>}
  <div className="attendance-controls">
   <label className="field"><span>Financial Year</span><select value={year} onChange={e=>{setYear(e.target.value);setLoaded(false);}}>{Array.from({length:8},(_,i)=>String(new Date().getFullYear()-i)).map(y=><option key={y}>{y}</option>)}</select></label>
   <button type="button" className="primary-btn" disabled={busy} onClick={load}>{busy?'Loading…':'Load Budget & Forecast'}</button>
   <button type="button" className="quiet-btn" disabled={busy} onClick={load}><RefreshCw size={16}/> Refresh</button>
  </div>
  <div className="panel" style={{padding:16,marginTop:14}}>
   <div className="panel-heading"><div><span className="eyebrow">MONTHLY BUDGET SETUP</span><h3>Set Staff Budget</h3><p>Enter separate payroll and non-payroll staff expense limits.</p></div><Wallet/></div>
   <div className="attendance-controls">
    <label className="field"><span>Budget Month</span><input type="month" min={year+'-01'} max={year+'-12'} value={month} onChange={e=>editMonth(e.target.value)}/></label>
    <label className="field"><span>Payroll Budget (₦)</span><input type="number" min="0" step="0.01" value={payrollBudget} onChange={e=>setPayrollBudget(e.target.value)} placeholder="0.00"/></label>
    <label className="field"><span>Staff Expenses Budget (₦)</span><input type="number" min="0" step="0.01" value={expensesBudget} onChange={e=>setExpensesBudget(e.target.value)} placeholder="0.00"/></label>
   </div>
   <label className="field"><span>Notes (Optional)</span><input maxLength={500} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Budget assumptions or approval notes"/></label>
   <div className="table-actions"><button type="button" className="primary-btn" disabled={busy||payrollBudget===''||expensesBudget===''||Number(payrollBudget)<0||Number(expensesBudget)<0||month.slice(0,4)!==year} onClick={save}>{busy?'Saving…':'Save Monthly Budget'}</button><button type="button" className="quiet-btn" onClick={()=>{setPayrollBudget('');setExpensesBudget('');setNotes('');}}>Clear Form</button></div>
  </div>
  {!loaded?<div className="empty-cell">Load a financial year to view monthly budgets, actual spending and forecasts.</div>:<>
   <div className="stats-grid" style={{marginTop:14}}>
    <div className="stat-card"><span className="eyebrow">ANNUAL BUDGET</span><h3>{cash(yearBudget)}</h3><small>Sum of saved monthly budgets</small></div>
    <div className="stat-card"><span className="eyebrow">ACTUAL SPENDING TO DATE</span><h3>{cash(totals.actual)}</h3><small>Payroll and expenses marked Paid</small></div>
    <div className="stat-card"><span className="eyebrow">PROJECTED YEAR-END SPENDING</span><h3>{cash(projected)}</h3><small>Current actual average × 12 months</small></div>
    <div className="stat-card"><span className="eyebrow">PROJECTED BUDGET BALANCE</span><h3>{cash(variance)}</h3><small>{variance>=0?'Projected amount within budget':'Projected overspend'}</small></div>
   </div>
   <div className="stats-grid" style={{marginTop:12}}>
    <div className="stat-card"><span className="eyebrow">PENDING COMMITMENTS</span><h3>{cash(totals.pending)}</h3><small>Unpaid salary and expenses, separate from actual spending</small></div>
    <div className="stat-card"><span className="eyebrow">MONTHS WITH BUDGET</span><h3>{budgets.length}</h3></div>
    <div className="stat-card"><span className="eyebrow">ANNUAL BUDGET REMAINING</span><h3>{cash(yearBudget-totals.actual)}</h3><small>Budget less paid amounts recorded</small></div>
    <div className="stat-card"><span className="eyebrow">BUDGET UTILISATION</span><h3>{yearBudget>0?(totals.actual/yearBudget*100).toFixed(1)+'%':'—'}</h3></div>
   </div>
   <p className="form-hint">Forecast is an estimate based on average paid spending per month so far; it is not a guaranteed future cost. Only records marked Paid count as actual spending. Pending commitments are shown separately. Salary allowances are already part of payroll and are not counted again as expenses.</p>
   <div className="table-actions" style={{marginTop:14}}><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>exportRowsCsv('Staff Budget & Forecast','staff-budget-forecast-'+year,rows,columns)}><Download size={16}/> Export Budget CSV</button><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>printRowsPdf('Staff Budget & Forecast · '+year,rows,columns)}><Printer size={16}/> Print / Save PDF</button></div>
   <div className="table-wrap"><table><thead><tr><th>Month</th><th>Payroll Budget</th><th>Expenses Budget</th><th>Total Budget</th><th>Payroll Paid</th><th>Expenses Paid</th><th>Actual Spending</th><th>Remaining</th><th>Pending</th><th>Action</th></tr></thead><tbody>{rows.map(r=><tr key={r.month}><td><b>{monthName(r.month)}</b></td><td>{cash(r.payroll_budget)}</td><td>{cash(r.expenses_budget)}</td><td>{cash(r.total_budget)}</td><td>{cash(r.payroll_actual)}</td><td>{cash(r.expenses_actual)}</td><td><b>{cash(r.actual)}</b></td><td>{cash(r.remaining)}</td><td>{cash(r.pending)}</td><td><button type="button" className="quiet-btn" onClick={()=>editMonth(r.month)}>Edit Budget</button></td></tr>)}</tbody></table>{!rows.length&&<div className="empty-cell">No budget or financial records found for this year.</div>}</div>
  </>}
 </div>;
}
