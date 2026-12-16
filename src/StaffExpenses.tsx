import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Printer, RefreshCw, Wallet, Pencil, Trash2 } from 'lucide-react';
import { supabase } from './supabase';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type StaffOption={staff_id:string;staff_name:string;staff_role:string};
type ExpenseRow={expense_id:string;staff_id:string;staff_name:string;staff_role:string;expense_date:string;category:string;amount:number;description:string;payment_status:'Pending'|'Paid';paid_at:string|null;payment_reference:string|null;created_at:string};
const categories=['Transport','Medical Support','Training','Welfare','Other'];
const cash=(v:number)=>'₦'+Number(v||0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Date().toISOString().slice(0,10);
const yearStart=()=>new Date().getFullYear()+'-01-01';

export default function StaffExpenses(){
 const [staff,setStaff]=useState<StaffOption[]>([]);
 const [rows,setRows]=useState<ExpenseRow[]>([]);
 const [fromDate,setFromDate]=useState(yearStart());
 const [toDate,setToDate]=useState(today());
 const [filterCategory,setFilterCategory]=useState('');
 const [filterStaff,setFilterStaff]=useState('');
 const [staffId,setStaffId]=useState('');
 const [date,setDate]=useState(today());
 const [category,setCategory]=useState('Transport');
 const [amount,setAmount]=useState('');
 const [description,setDescription]=useState('');
 const [editing,setEditing]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const loadStaff=async()=>{const {data,error:e}=await supabase.rpc('school_payroll_staff_list');if(e)throw e;setStaff((data||[]) as StaffOption[]);};
 const loadExpenses=async()=>{const {data,error:e}=await supabase.rpc('school_staff_expense_list',{p_from_date:fromDate,p_to_date:toDate,p_category:filterCategory||null,p_staff_id:filterStaff||null});if(e)throw e;setRows((data||[]) as ExpenseRow[]);};
 const refresh=async()=>{setBusy(true);setError('');try{await Promise.all([loadStaff(),loadExpenses()]);}catch(e){setError(e instanceof Error?e.message:'Staff expenses could not be loaded.');}finally{setBusy(false);}};
 useEffect(()=>{void refresh();},[]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({all:a.all+Number(r.amount),paid:a.paid+(r.payment_status==='Paid'?Number(r.amount):0),pending:a.pending+(r.payment_status==='Pending'?Number(r.amount):0)}),{all:0,paid:0,pending:0}),[rows]);
 const columns:ExportColumn[]=[{label:'Date',value:r=>r.expense_date},{label:'Staff Member',value:r=>r.staff_name},{label:'Role',value:r=>r.staff_role},{label:'Category',value:r=>r.category},{label:'Description',value:r=>r.description},{label:'Amount (NGN)',value:r=>r.amount},{label:'Payment Status',value:r=>r.payment_status},{label:'Paid At',value:r=>r.paid_at||'—'},{label:'Payment Reference',value:r=>r.payment_reference||'—'}];
 const reset=()=>{setEditing('');setStaffId('');setDate(today());setCategory('Transport');setAmount('');setDescription('');};
 const save=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_staff_expense_save',{p_expense_id:editing||null,p_staff_id:staffId,p_expense_date:date,p_category:category,p_amount:Number(amount),p_description:description.trim()});if(e)throw e;reset();await loadExpenses();setMessage(editing?'Expense updated.':'Expense recorded.');}catch(e){setError(e instanceof Error?e.message:'Expense could not be saved.');}finally{setBusy(false);}};
 const edit=(r:ExpenseRow)=>{setEditing(r.expense_id);setStaffId(r.staff_id);setDate(r.expense_date);setCategory(r.category);setAmount(String(r.amount));setDescription(r.description);setError('');setMessage('');};
 const markPaid=async(r:ExpenseRow)=>{const reference=window.prompt('Enter payment reference (optional):')||'';setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_staff_expense_mark_paid',{p_expense_id:r.expense_id,p_reference:reference});if(e)throw e;await loadExpenses();setMessage('Expense payment recorded.');}catch(e){setError(e instanceof Error?e.message:'Payment could not be recorded.');}finally{setBusy(false);}};
 const remove=async(r:ExpenseRow)=>{if(!window.confirm('Delete this pending expense record?'))return;setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_staff_expense_delete',{p_expense_id:r.expense_id});if(e)throw e;await loadExpenses();setMessage('Pending expense deleted.');}catch(e){setError(e instanceof Error?e.message:'Expense could not be deleted.');}finally{setBusy(false);}};
 return <div className="panel form-panel" style={{marginTop:18}}>
  <div className="panel-heading"><div><span className="eyebrow">STAFF FINANCE</span><h3>Staff Expenses Management</h3><p>Record non-payroll staff support and expenses. Payroll allowances and salary are kept separate to prevent double counting.</p></div><Wallet/></div>
  {error&&<div className="error-box">{error}</div>}{message&&<div className="notice-banner">{message}</div>}
  <form onSubmit={save}>
   <div className="attendance-controls">
    <label className="field"><span>Staff Member</span><select required value={staffId} onChange={e=>setStaffId(e.target.value)}><option value="">Select staff member</option>{staff.map(s=><option key={s.staff_id} value={s.staff_id}>{s.staff_name} · {s.staff_role}</option>)}</select></label>
    <label className="field"><span>Expense Date</span><input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="field"><span>Category</span><select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
    <label className="field"><span>Amount (₦)</span><input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Enter amount"/></label>
   </div>
   <label className="field"><span>Description</span><input required minLength={2} maxLength={500} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Describe the expense"/></label>
   <div className="table-actions"><button className="primary-btn" disabled={busy||!staffId||!amount||Number(amount)<=0||description.trim().length<2}>{busy?'Saving…':editing?'Update Expense':'Save Expense'}</button>{editing&&<button type="button" className="quiet-btn" onClick={reset}>Cancel Edit</button>}</div>
  </form>
  <div className="panel-heading" style={{marginTop:22}}><div><span className="eyebrow">EXPENSE REPORT</span><h3>Staff Expense Register</h3><p>Filter and review recorded expenses. Only payments marked Paid count as actual spending.</p></div><button type="button" className="quiet-btn" onClick={refresh} disabled={busy}><RefreshCw size={16}/> Refresh</button></div>
  <div className="attendance-controls">
   <label className="field"><span>From Date</span><input type="date" value={fromDate} max={toDate} onChange={e=>setFromDate(e.target.value)}/></label>
   <label className="field"><span>To Date</span><input type="date" value={toDate} min={fromDate} onChange={e=>setToDate(e.target.value)}/></label>
   <label className="field"><span>Category Filter</span><select value={filterCategory} onChange={e=>setFilterCategory(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
   <label className="field"><span>Staff Filter</span><select value={filterStaff} onChange={e=>setFilterStaff(e.target.value)}><option value="">All staff</option>{staff.map(s=><option key={s.staff_id} value={s.staff_id}>{s.staff_name}</option>)}</select></label>
   <button type="button" className="primary-btn" disabled={busy||!fromDate||!toDate||fromDate>toDate} onClick={async()=>{setBusy(true);setError('');try{await loadExpenses();}catch(e){setError(e instanceof Error?e.message:'Expense report could not be loaded.');}finally{setBusy(false);}}}>Run Expense Report</button>
  </div>
  <div className="stats-grid" style={{marginTop:12}}><div className="stat-card"><span className="eyebrow">TOTAL RECORDED</span><h3>{cash(totals.all)}</h3></div><div className="stat-card"><span className="eyebrow">ACTUALLY PAID</span><h3>{cash(totals.paid)}</h3></div><div className="stat-card"><span className="eyebrow">PENDING</span><h3>{cash(totals.pending)}</h3></div><div className="stat-card"><span className="eyebrow">EXPENSE RECORDS</span><h3>{rows.length}</h3></div></div>
  <div className="table-actions"><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>exportRowsCsv('Staff Expenses','staff-expenses-'+fromDate+'-to-'+toDate,rows,columns)}><Download size={16}/> Export CSV</button><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>printRowsPdf('Staff Expenses · '+fromDate+' to '+toDate,rows,columns)}><Printer size={16}/> Print / Save PDF</button></div>
  <div className="table-wrap"><table><thead><tr><th>Date</th><th>Staff Member</th><th>Category</th><th>Description</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.expense_id}><td>{r.expense_date}</td><td><b>{r.staff_name}</b><small>{r.staff_role}</small></td><td>{r.category}</td><td>{r.description}</td><td><b>{cash(r.amount)}</b></td><td><span className="class-tag">{r.payment_status}</span></td><td><div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{r.payment_status==='Pending'?<><button type="button" className="quiet-btn" disabled={busy} onClick={()=>edit(r)}><Pencil size={14}/> Edit</button><button type="button" className="primary-btn" disabled={busy} onClick={()=>markPaid(r)}>Mark as Paid</button><button type="button" className="delete-btn" disabled={busy} onClick={()=>remove(r)} title="Delete pending expense"><Trash2 size={14}/></button></>:<small>{r.paid_at?new Date(r.paid_at).toLocaleDateString('en-NG'):'Paid'}</small>}</div></td></tr>)}</tbody></table>{!rows.length&&<div className="empty-cell">No staff expenses found for this date range.</div>}</div>
 </div>;
}
