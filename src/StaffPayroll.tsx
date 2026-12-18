import { useEffect, useMemo, useState } from 'react';
import { Download, Printer, RefreshCw, Wallet, ChartNoAxesCombined, TrendingUp } from 'lucide-react';
import { supabase } from './supabase';
import StaffExpenses from './StaffExpenses';
import StaffFinancialOverview from './StaffFinancialOverview';
import StaffFinancialBudgetForecast from './StaffFinancialBudgetForecast';
import { exportRowsCsv, printRowsPdf, type ExportColumn } from './exportUtils';

type StaffSalary = { staff_id:string; staff_name:string; staff_role:string; basic_salary:number; allowance:number; deduction:number; effective_from:string|null };
type PayrollRow = { payroll_id:string; staff_id:string; staff_name:string; staff_role:string; basic_salary:number; allowance:number; deduction:number; net_salary:number; payment_status:'Pending'|'Paid'; paid_at:string|null; payment_reference:string|null; payment_note:string|null };
type PayrollHistoryRow = { payroll_month:string; staff_count:number; gross_total:number; deduction_total:number; net_total:number; paid_total:number; pending_total:number };
const money = (value:number) => '₦' + Number(value||0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
const monthToday = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };
const monthStart = (value:string) => value+'-01';
const monthLabel = (value:string) => new Date(value+'T00:00:00').toLocaleDateString('en-NG',{month:'short',year:'numeric'});

export default function StaffPayroll() {
  const [staff,setStaff]=useState<StaffSalary[]>([]);
  const [rows,setRows]=useState<PayrollRow[]>([]);
  const [history,setHistory]=useState<PayrollHistoryRow[]>([]);
  const [financialHistory,setFinancialHistory]=useState<PayrollHistoryRow[]>([]);
  const [financialYear,setFinancialYear]=useState(String(new Date().getFullYear()));
  const [fromMonth,setFromMonth]=useState(()=>{const d=new Date();d.setMonth(d.getMonth()-11);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');});
  const [toMonth,setToMonth]=useState(monthToday());
  const [month,setMonth]=useState(monthToday());
  const [selected,setSelected]=useState('');
  const [basic,setBasic]=useState('');
  const [allowance,setAllowance]=useState('0');
  const [deduction,setDeduction]=useState('0');
  const [effective,setEffective]=useState(new Date().toISOString().slice(0,10));
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const loadStaff=async()=>{const {data,error:e}=await supabase.rpc('school_payroll_staff_list');if(e)throw e;setStaff((data||[]) as StaffSalary[]);};
  const loadPayroll=async()=>{const {data,error:e}=await supabase.rpc('school_payroll_list',{p_month:monthStart(month)});if(e)throw e;setRows((data||[]) as PayrollRow[]);};
  const loadHistory=async()=>{if(!fromMonth||!toMonth||fromMonth>toMonth){setError('Choose a valid history date range.');return;}const {data,error:e}=await supabase.rpc('school_payroll_history',{p_from_month:monthStart(fromMonth),p_to_month:monthStart(toMonth)});if(e)throw e;setHistory((data||[]) as PayrollHistoryRow[]);};
  const loadFinancialSummary=async()=>{const start=financialYear+'-01-01';const end=financialYear+'-12-01';const {data,error:e}=await supabase.rpc('school_payroll_history',{p_from_month:start,p_to_month:end});if(e)throw e;setFinancialHistory((data||[]) as PayrollHistoryRow[]);};
  const refresh=async()=>{setLoading(true);setError('');try{await Promise.all([loadStaff(),loadPayroll(),loadHistory(),loadFinancialSummary()]);}catch(e){setError(e instanceof Error?e.message:'Payroll could not be loaded.');}finally{setLoading(false);}};
  useEffect(()=>{void refresh();},[]);
  useEffect(()=>{const s=staff.find(x=>x.staff_id===selected);if(s){setBasic(String(s.basic_salary||0));setAllowance(String(s.allowance||0));setDeduction(String(s.deduction||0));setEffective(s.effective_from||new Date().toISOString().slice(0,10));}},[selected,staff]);
  const totals=useMemo(()=>rows.reduce((a,r)=>({gross:a.gross+Number(r.basic_salary)+Number(r.allowance),deductions:a.deductions+Number(r.deduction),net:a.net+Number(r.net_salary),paid:a.paid+(r.payment_status==='Paid'?Number(r.net_salary):0),pending:a.pending+(r.payment_status==='Pending'?Number(r.net_salary):0)}),{gross:0,deductions:0,net:0,paid:0,pending:0}),[rows]);
  const analytics=useMemo(()=>history.reduce((a,r)=>({gross:a.gross+Number(r.gross_total||0),deductions:a.deductions+Number(r.deduction_total||0),net:a.net+Number(r.net_total||0),paid:a.paid+Number(r.paid_total||0),pending:a.pending+Number(r.pending_total||0),staffRecords:a.staffRecords+Number(r.staff_count||0)}),{gross:0,deductions:0,net:0,paid:0,pending:0,staffRecords:0}),[history]);
  const financialTotals=useMemo(()=>financialHistory.reduce((a,r)=>({gross:a.gross+Number(r.gross_total||0),deductions:a.deductions+Number(r.deduction_total||0),net:a.net+Number(r.net_total||0),paid:a.paid+Number(r.paid_total||0),pending:a.pending+Number(r.pending_total||0),staffRecords:a.staffRecords+Number(r.staff_count||0)}),{gross:0,deductions:0,net:0,paid:0,pending:0,staffRecords:0}),[financialHistory]);
  const financialColumns:ExportColumn[]=[{label:'Month',value:r=>r.payroll_month.slice(0,7)},{label:'Staff Count',value:r=>r.staff_count},{label:'Gross Payroll',value:r=>r.gross_total},{label:'Deductions',value:r=>r.deduction_total},{label:'Net Payroll',value:r=>r.net_total},{label:'Actually Paid',value:r=>r.paid_total},{label:'Pending',value:r=>r.pending_total}];
  const maxMonthlyNet=Math.max(1,...history.map(r=>Number(r.net_total||0)));
  const columns:ExportColumn[]=[{label:'Staff Member',value:r=>r.staff_name},{label:'Role',value:r=>r.staff_role},{label:'Basic Salary',value:r=>r.basic_salary},{label:'Allowance',value:r=>r.allowance},{label:'Deduction',value:r=>r.deduction},{label:'Net Salary',value:r=>r.net_salary},{label:'Status',value:r=>r.payment_status},{label:'Paid At',value:r=>r.paid_at?new Date(r.paid_at).toLocaleString('en-NG'):'—'},{label:'Payment Reference',value:r=>r.payment_reference||'—'}];
  const historyColumns:ExportColumn[]=[{label:'Payroll Month',value:r=>r.payroll_month.slice(0,7)},{label:'Staff Count',value:r=>r.staff_count},{label:'Gross Salary',value:r=>r.gross_total},{label:'Deductions',value:r=>r.deduction_total},{label:'Net Payroll',value:r=>r.net_total},{label:'Paid',value:r=>r.paid_total},{label:'Pending',value:r=>r.pending_total}];
  const saveSalary=async()=>{if(!selected){setError('Select a staff member.');return;}setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_payroll_save_salary',{p_staff_id:selected,p_basic_salary:Number(basic),p_allowance:Number(allowance),p_deduction:Number(deduction),p_effective_from:effective});if(e)throw e;await loadStaff();setMessage('Salary details saved.');}catch(e){setError(e instanceof Error?e.message:'Salary details could not be saved.');}finally{setBusy(false);}};
  const removeFromFuturePayroll=async()=>{const member=staff.find(s=>s.staff_id===selected);if(!member)return;const confirmed=window.confirm('Remove '+member.staff_name+' from future payroll? Existing monthly payroll records, including pending and paid records, will remain in Payroll History. Staff account and other records will not be deleted.');if(!confirmed)return;setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_payroll_remove_salary',{p_staff_id:selected});if(e)throw e;setSelected('');setBasic('');setAllowance('0');setDeduction('0');await loadStaff();setMessage(member.staff_name+' was removed from future payroll. Existing payroll history was preserved.');}catch(e){setError(e instanceof Error?e.message:'Staff member could not be removed from future payroll.');}finally{setBusy(false);}};
  const generate=async()=>{setBusy(true);setError('');setMessage('');try{const {data,error:e}=await supabase.rpc('school_payroll_generate',{p_month:monthStart(month)});if(e)throw e;await loadPayroll();await loadHistory();setMessage(String(data||0)+' payroll record(s) generated. Existing records were not changed.');}catch(e){setError(e instanceof Error?e.message:'Payroll could not be generated.');}finally{setBusy(false);}};
  const markPaid=async(row:PayrollRow)=>{const ref=window.prompt('Enter payment reference (optional):')||'';const paymentNote=window.prompt('Enter payment note (optional):')||'';setBusy(true);setError('');setMessage('');try{const {error:e}=await supabase.rpc('school_payroll_mark_paid',{p_payroll_id:row.payroll_id,p_reference:ref,p_note:paymentNote});if(e)throw e;await loadPayroll();await loadHistory();setMessage('Payment recorded for '+row.staff_name+'.');}catch(e){setError(e instanceof Error?e.message:'Payment could not be recorded.');}finally{setBusy(false);}};
  return <section className="page-content">
    <div className="section-intro"><div><span className="eyebrow">STAFF FINANCE</span><h2>Staff Payroll Management</h2><p>Manage monthly salary records, allowances, deductions and payment status. All amounts are in Nigerian Naira.</p></div><span className="count-pill">OWNER ONLY</span></div>
    {error&&<div className="error-box">{error}</div>}{message&&<div className="notice-banner">{message}</div>}
    <StaffFinancialOverview />
    <StaffFinancialBudgetForecast />
    <div className="panel form-panel" style={{marginTop:16}}>
      <div className="panel-heading"><div><span className="eyebrow">ANNUAL STAFF FINANCIAL SUMMARY</span><h3>Staff Financial Summary</h3><p>Yearly view of recorded staff payroll costs and payments.</p></div><Wallet/></div>
      <div className="attendance-controls"><label className="field"><span>Financial Year</span><select value={financialYear} onChange={e=>setFinancialYear(e.target.value)}>{Array.from({length:8},(_,i)=>String(new Date().getFullYear()-i)).map(y=><option key={y} value={y}>{y}</option>)}</select></label><button type="button" className="primary-btn" disabled={loading} onClick={async()=>{setLoading(true);setError('');try{await loadFinancialSummary();}catch(e){setError(e instanceof Error?e.message:'Staff financial summary could not be loaded.');}finally{setLoading(false);}}}>Run Annual Summary</button></div>
      <div className="stats-grid" style={{marginTop:12}}>
        <div className="stat-card"><span className="eyebrow">ACTUAL PAYROLL SPENDING</span><h3>{money(financialTotals.paid)}</h3><small>Payments marked as Paid</small></div>
        <div className="stat-card"><span className="eyebrow">PENDING SALARY</span><h3>{money(financialTotals.pending)}</h3><small>Outstanding commitments</small></div>
        <div className="stat-card"><span className="eyebrow">TOTAL GROSS PAYROLL</span><h3>{money(financialTotals.gross)}</h3><small>Before deductions</small></div>
        <div className="stat-card"><span className="eyebrow">TOTAL NET PAYROLL</span><h3>{money(financialTotals.net)}</h3><small>Paid plus pending</small></div>
      </div>
      <div className="stats-grid" style={{marginTop:12}}>
        <div className="stat-card"><span className="eyebrow">TOTAL DEDUCTIONS</span><h3>{money(financialTotals.deductions)}</h3></div>
        <div className="stat-card"><span className="eyebrow">PAYROLL MONTHS</span><h3>{financialHistory.length}</h3><small>Months with payroll records</small></div>
        <div className="stat-card"><span className="eyebrow">STAFF-MONTH RECORDS</span><h3>{financialTotals.staffRecords.toLocaleString('en-NG')}</h3></div>
        <div className="stat-card"><span className="eyebrow">AVERAGE MONTHLY PAID</span><h3>{money(financialHistory.length?financialTotals.paid/financialHistory.length:0)}</h3><small>Across months with payroll</small></div>
      </div>
      <p className="form-hint">Actual spending includes only payroll payments recorded as Paid. Pending salaries are shown separately. This report covers payroll records only; other staff expenses are not included.</p>
      <div className="table-actions" style={{marginTop:14}}><button type="button" className="quiet-btn" disabled={!financialHistory.length} onClick={()=>exportRowsCsv('Staff Financial Summary','staff-financial-summary-'+financialYear,financialHistory,financialColumns)}><Download size={16}/> Export Annual CSV</button><button type="button" className="quiet-btn" disabled={!financialHistory.length} onClick={()=>printRowsPdf('Staff Financial Summary · '+financialYear,financialHistory,financialColumns)}><Printer size={16}/> Print / Save PDF</button></div>
      <div className="table-wrap"><table><thead><tr><th>Month</th><th>Staff</th><th>Gross Payroll</th><th>Deductions</th><th>Net Payroll</th><th>Actually Paid</th><th>Pending</th></tr></thead><tbody>{financialHistory.map(row=><tr key={row.payroll_month}><td><b>{monthLabel(row.payroll_month)}</b></td><td>{row.staff_count}</td><td>{money(row.gross_total)}</td><td>{money(row.deduction_total)}</td><td>{money(row.net_total)}</td><td><b>{money(row.paid_total)}</b></td><td>{money(row.pending_total)}</td></tr>)}</tbody></table>{!financialHistory.length&&<div className="empty-cell">No payroll records found for this year.</div>}</div>
    </div>
    <div className="panel form-panel" style={{marginTop:16}}>
      <div className="panel-heading"><div><span className="eyebrow">PAYROLL ANALYTICS</span><h3>Payroll Analytics Dashboard</h3><p>Financial overview for the selected history period: {fromMonth} to {toMonth}.</p></div><ChartNoAxesCombined/></div>
      <div className="stats-grid" style={{marginTop:12}}>
        <div className="stat-card"><span className="eyebrow">TOTAL GROSS PAYROLL</span><h3>{money(analytics.gross)}</h3><small>Before deductions</small></div>
        <div className="stat-card"><span className="eyebrow">TOTAL NET PAYROLL</span><h3>{money(analytics.net)}</h3><small>Across {history.length} payroll month(s)</small></div>
        <div className="stat-card"><span className="eyebrow">TOTAL PAID</span><h3>{money(analytics.paid)}</h3><small>Payments recorded</small></div>
        <div className="stat-card"><span className="eyebrow">OUTSTANDING</span><h3>{money(analytics.pending)}</h3><small>Pending payment</small></div>
      </div>
      <div className="stats-grid" style={{marginTop:12}}>
        <div className="stat-card"><span className="eyebrow">TOTAL DEDUCTIONS</span><h3>{money(analytics.deductions)}</h3></div>
        <div className="stat-card"><span className="eyebrow">STAFF-MONTH RECORDS</span><h3>{analytics.staffRecords.toLocaleString('en-NG')}</h3><small>Sum of monthly staff counts</small></div>
        <div className="stat-card"><span className="eyebrow">MONTHS WITH PAYROLL</span><h3>{history.length}</h3></div>
        <div className="stat-card"><span className="eyebrow">CURRENT MONTH NET</span><h3>{money(totals.net)}</h3><small>{month}</small></div>
      </div>
      <div style={{marginTop:22}}>
        <div className="panel-heading"><div><span className="eyebrow">MONTH-BY-MONTH</span><h3>Net Payroll Comparison</h3><p>Each bar compares paid and pending amounts for that month.</p></div><TrendingUp/></div>
        {!history.length?<div className="empty-cell">Run a history report to view payroll analytics.</div>:<div style={{display:'grid',gap:16,marginTop:14}}>
          {history.map(item=>{const net=Number(item.net_total||0);const paid=Number(item.paid_total||0);const pending=Number(item.pending_total||0);const width=net/maxMonthlyNet*100;const paidWidth=net>0?paid/net*width:0;return <div key={item.payroll_month} style={{display:'grid',gap:6}}>
            <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><b>{monthLabel(item.payroll_month)}</b><strong>{money(net)}</strong></div>
            <div style={{height:13,background:'var(--border-color, #e5e7eb)',borderRadius:20,overflow:'hidden',width:'100%'}}><div style={{height:'100%',width:width+'%',display:'flex',borderRadius:20,overflow:'hidden'}}><div style={{height:'100%',width:(paidWidth/Math.max(width,0.0001)*100)+'%',background:'#16a34a'}}/><div style={{height:'100%',flex:1,background:'#d97706'}}/></div></div>
            <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><small>Paid: {money(paid)}</small><small>Pending: {money(pending)}</small><small>{item.staff_count} staff</small></div>
          </div>;})}
        </div>}
        <div style={{display:'flex',gap:16,flexWrap:'wrap',marginTop:18}}><span><i style={{display:'inline-block',width:10,height:10,borderRadius:10,background:'#16a34a',marginRight:6}}/>Paid</span><span><i style={{display:'inline-block',width:10,height:10,borderRadius:10,background:'#d97706',marginRight:6}}/>Pending</span></div>
      </div>
      <div className="table-actions" style={{marginTop:18}}><button type="button" className="quiet-btn" disabled={!history.length} onClick={()=>exportRowsCsv('Payroll Analytics','payroll-analytics-'+fromMonth+'-to-'+toMonth,history,historyColumns)}><Download size={16}/> Export Analytics CSV</button><button type="button" className="quiet-btn" disabled={!history.length} onClick={()=>printRowsPdf('Payroll Analytics · '+fromMonth+' to '+toMonth,history,historyColumns)}><Printer size={16}/> Print / Save PDF</button></div>
    </div>
    <div className="panel form-panel">
      <div className="panel-heading"><div><span className="eyebrow">SALARY SETUP</span><h3>Staff Salary Details</h3><p>Save each staff member's monthly salary before generating payroll.</p></div><button type="button" className="quiet-btn" onClick={refresh} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
      <div className="attendance-controls">
        <label className="field"><span>Staff Member</span><select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select staff member</option>{staff.map(s=><option key={s.staff_id} value={s.staff_id}>{s.staff_name} · {s.staff_role}</option>)}</select></label>
        <label className="field"><span>Basic Monthly Salary (₦)</span><input type="number" min="0" step="0.01" value={basic} onChange={e=>setBasic(e.target.value)}/></label>
        <label className="field"><span>Monthly Allowance (₦)</span><input type="number" min="0" step="0.01" value={allowance} onChange={e=>setAllowance(e.target.value)}/></label>
        <label className="field"><span>Monthly Deduction (₦)</span><input type="number" min="0" step="0.01" value={deduction} onChange={e=>setDeduction(e.target.value)}/></label>
        <label className="field"><span>Effective From</span><input type="date" value={effective} onChange={e=>setEffective(e.target.value)}/></label>
      </div>
      {selected&&<p className="form-hint">Estimated net monthly salary: <b>{money(Number(basic||0)+Number(allowance||0)-Number(deduction||0))}</b></p>}
      <button type="button" className="primary-btn" disabled={busy||!selected||!basic||Number(basic)<0||Number(allowance)<0||Number(deduction)<0||Number(deduction)>Number(basic)+Number(allowance)} onClick={saveSalary}>Save Salary Details</button>
      <button type="button" className="quiet-btn" disabled={busy||!selected} onClick={removeFromFuturePayroll}>Remove from Future Payroll</button>
      <p className="form-hint">Removing a staff member here only removes their saved salary setup for future payroll generation. Existing Paid and Pending payroll records remain in Payroll History. Their staff account is not deleted.</p>
    </div>
    <div className="panel form-panel" style={{marginTop:16}}>
      <div className="panel-heading"><div><span className="eyebrow">MONTHLY PAYROLL</span><h3>Generate and Manage Payroll</h3><p>Generation creates a monthly snapshot from saved salary details. It does not overwrite existing payroll or payment records.</p></div><Wallet/></div>
      <div className="attendance-controls"><label>Payroll Month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><button type="button" className="primary-btn" disabled={busy||!month} onClick={generate}>Generate Monthly Payroll</button><button type="button" className="quiet-btn" disabled={loading} onClick={loadPayroll}>Load Payroll</button></div>
      <div className="stats-grid" style={{marginTop:16}}><div className="stat-card"><span className="eyebrow">TOTAL NET PAY</span><h3>{money(totals.net)}</h3></div><div className="stat-card"><span className="eyebrow">PAID</span><h3>{money(totals.paid)}</h3></div><div className="stat-card"><span className="eyebrow">PENDING</span><h3>{money(totals.pending)}</h3></div><div className="stat-card"><span className="eyebrow">STAFF ON PAYROLL</span><h3>{rows.length}</h3></div></div>
      <div className="table-actions" style={{marginTop:14}}><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>exportRowsCsv('Staff Payroll','staff-payroll-'+month,rows,columns)}><Download size={16}/> Export CSV</button><button type="button" className="quiet-btn" disabled={!rows.length} onClick={()=>printRowsPdf('Staff Payroll · '+month,rows,columns)}><Printer size={16}/> Print / Save PDF</button></div>
      <div className="table-wrap"><table><thead><tr><th>Staff Member</th><th>Role</th><th>Basic</th><th>Allowance</th><th>Deduction</th><th>Net Salary</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.payroll_id}><td><b>{row.staff_name}</b></td><td>{row.staff_role}</td><td>{money(row.basic_salary)}</td><td>{money(row.allowance)}</td><td>{money(row.deduction)}</td><td><b>{money(row.net_salary)}</b></td><td><span className="class-tag">{row.payment_status}</span></td><td><div style={{display:'flex',gap:6,flexWrap:'wrap'}}><button type="button" className="quiet-btn" onClick={()=>printRowsPdf('Payslip · '+row.staff_name,[row],columns,'Payroll month: '+month+' · Status: '+row.payment_status)}><Printer size={14}/> Payslip</button>{row.payment_status==='Pending'?<button type="button" className="primary-btn" disabled={busy} onClick={()=>markPaid(row)}>Mark as Paid</button>:<small>{row.paid_at?new Date(row.paid_at).toLocaleDateString('en-NG'):'Paid'}</small>}</div></td></tr>)}</tbody></table>{!rows.length&&<div className="empty-cell">No payroll records for this month. Save staff salary details, then generate payroll.</div>}</div>
    </div>
    <div className="panel form-panel" style={{marginTop:16}}>
      <div className="panel-heading"><div><span className="eyebrow">PAYROLL HISTORY & REPORTS</span><h3>Monthly Payroll Summary</h3><p>Review historical payroll totals, paid amounts and outstanding balances across selected months.</p></div><Wallet/></div>
      <div className="attendance-controls">
        <label className="field"><span>From Month</span><input type="month" value={fromMonth} max={toMonth||undefined} onChange={e=>setFromMonth(e.target.value)}/></label>
        <label className="field"><span>To Month</span><input type="month" value={toMonth} min={fromMonth||undefined} onChange={e=>setToMonth(e.target.value)}/></label>
        <button type="button" className="primary-btn" disabled={loading||!fromMonth||!toMonth||fromMonth>toMonth} onClick={async()=>{setLoading(true);setError('');try{await loadHistory();}catch(e){setError(e instanceof Error?e.message:'Payroll history could not be loaded.');}finally{setLoading(false);}}}>Run History Report</button>
      </div>
      <div className="table-actions" style={{marginTop:14}}>
        <button type="button" className="quiet-btn" disabled={!history.length} onClick={()=>exportRowsCsv('Payroll History','payroll-history-'+fromMonth+'-to-'+toMonth,history,historyColumns)}><Download size={16}/> Export History CSV</button>
        <button type="button" className="quiet-btn" disabled={!history.length} onClick={()=>printRowsPdf('Payroll History · '+fromMonth+' to '+toMonth,history,historyColumns)}><Printer size={16}/> Print / Save PDF</button>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Payroll Month</th><th>Staff</th><th>Gross Salary</th><th>Deductions</th><th>Net Payroll</th><th>Paid</th><th>Pending</th></tr></thead><tbody>{history.map(row=><tr key={row.payroll_month}><td><b>{new Date(row.payroll_month+'T00:00:00').toLocaleDateString('en-NG',{month:'long',year:'numeric'})}</b></td><td>{row.staff_count}</td><td>{money(row.gross_total)}</td><td>{money(row.deduction_total)}</td><td><b>{money(row.net_total)}</b></td><td>{money(row.paid_total)}</td><td>{money(row.pending_total)}</td></tr>)}</tbody></table>{!history.length&&<div className="empty-cell">No payroll history found for this date range.</div>}</div>
    </div>
  <StaffExpenses />
  </section>;
}
