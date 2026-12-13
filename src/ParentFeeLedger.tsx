import React from 'react';

type FeePayment = {
  id: string;
  receipt_number: string;
  amount_paid: number;
  payment_method: string;
  payment_reference?: string | null;
  note?: string | null;
  paid_at: string;
  received_by_name?: string;
  voided_at?: string | null;
  voided_by_name?: string | null;
  void_reason?: string | null;
};
type FeeRecord = {
  id: string;
  academicSession: string;
  term: string;
  category: string;
  amountDue: number;
  amountPaid: number;
  balance: number;
  exempted: boolean;
  exemptionReason?: string | null;
  payments: FeePayment[];
};

const labels: Record<string, string> = {
  school_fees: 'School Fees',
  examination_fee: 'Examination Fee',
  pta_fee: 'PTA Fee',
};
const money = (value: number) => '₦' + Number(value || 0).toLocaleString('en-NG', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const safe = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char)
);

export default function ParentFeeLedger({
  fees, studentName, admissionNo, className, session, term,
}: {
  fees: FeeRecord[];
  studentName: string;
  admissionNo: string;
  className: string;
  session: string;
  term: string;
}) {
  const records = (fees || []).filter(fee => fee.academicSession === session && fee.term === term);
  const due = records.reduce((sum, fee) => sum + (fee.exempted ? 0 : fee.amountDue), 0);
  const paid = records.reduce((sum, fee) => sum + fee.amountPaid, 0);
  const balance = records.reduce((sum, fee) => sum + fee.balance, 0);
  const payments = records.flatMap(fee => fee.payments.map(payment => ({
    ...payment, category: fee.category,
  }))).sort((a, b) => new Date(b.paid_at).getTime() - new Date(a.paid_at).getTime());

  const sectionNameForClass = (name: string) => {
    const value = String(name || '').trim().toLowerCase();
    if (value.startsWith('primary') || value.startsWith('pri')) return 'HIDAYATUL ADFAL PRIMARY SCHOOL SECTION';
    if (value.startsWith('js') || value.startsWith('jss') || value.startsWith('junior')) return 'HIDAYATUL ADFAL JUNIOR SECTION';
    if (value.startsWith('ss') || value.startsWith('senior')) return 'HIDAYATUL ADFAL SENIOR SECTION';
    return 'HIDAYATUL ADFAL GROUP OF SCHOOL';
  };

  const printReceipt = (payment: FeePayment & { category: string }) => {
    const popup = window.open('', '_blank', 'width=720,height=760');
    if (!popup) return;
    const logoUrl = new URL(import.meta.env.BASE_URL + 'resources/school-logo.png', window.location.origin).toString();
    const sectionName = sectionNameForClass(className);
    popup.document.write(`<!doctype html><html><head><title>Receipt ${safe(payment.receipt_number)}</title><style>body{font:15px Arial,sans-serif;color:#182235;padding:28px;max-width:760px;margin:auto}h1{text-align:center;margin:4px 0;font-size:26px}.school-head{text-align:center;border-bottom:2px solid #182235;padding-bottom:14px;margin-bottom:18px}.school-head img{width:76px;height:76px;object-fit:contain}.school-head p{margin:5px 0}.address{font-size:13px;color:#475569}h2{text-align:center;font-size:17px;margin:4px 0 20px}.muted,.foot{text-align:center;color:#64748b}.line{display:flex;justify-content:space-between;gap:20px;padding:10px 0;border-bottom:1px solid #ddd}.line span{text-align:right}.total{font-size:20px;font-weight:bold;margin-top:12px}.foot{margin-top:32px;font-size:12px}</style></head><body><header class="school-head"><img src="${safe(logoUrl)}" alt="Hidayatul Adfal School logo"><h1>HIDAYATUL ADFAL</h1><p><b>${safe(sectionName)}</b></p><p class="address">Address: Yalwa Lungun Bulala, Madigawa, Dogonnama</p></header><h2>OFFICIAL PAYMENT RECEIPT</h2><p class="muted">${safe(session)} · ${safe(term)}</p><div class="line"><b>Receipt number</b><span>${safe(payment.receipt_number)}</span></div><div class="line"><b>Student</b><span>${safe(studentName)}</span></div><div class="line"><b>Admission number</b><span>${safe(admissionNo)}</span></div><div class="line"><b>Class</b><span>${safe(className)}</span></div><div class="line"><b>Fee category</b><span>${safe(labels[payment.category] || payment.category)}</span></div><div class="line"><b>Payment date</b><span>${safe(new Date(payment.paid_at).toLocaleString('en-GB'))}</span></div><div class="line"><b>Payment method</b><span>${safe(payment.payment_method)}</span></div><div class="line"><b>Received by</b><span>${safe(payment.received_by_name || 'School staff')}</span></div><div class="line total"><b>Amount received</b><span>${safe(money(payment.amount_paid))}</span></div><p class="foot">Thank you. Please keep this receipt for your records.</p><script>window.onload=()=>window.print()</script></body></html>`);
    popup.document.close();
  };

  return <section className="parent-fee-ledger" style={{ marginTop: 20 }}>
    <h4>School fees & payment history</h4>
    <p className="form-hint">{session} · {term}</p>
    {!records.length ? <p className="form-hint">No fee records are available for this child in the selected session and term.</p> : <>
      <div className="fees-grid" style={{ margin: '12px 0' }}>
        <div className="panel" style={{ padding: 12 }}><small>Total due</small><h3>{money(due)}</h3></div>
        <div className="panel" style={{ padding: 12 }}><small>Total paid</small><h3>{money(paid)}</h3></div>
        <div className="panel" style={{ padding: 12 }}><small>Outstanding balance</small><h3>{money(balance)}</h3></div>
      </div>
      <div className="table-wrap"><table><thead><tr><th>Fee category</th><th>Amount due</th><th>Amount paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>
        {records.map(fee => <tr key={fee.id}><td>{labels[fee.category] || fee.category}</td><td>{money(fee.exempted ? 0 : fee.amountDue)}</td><td>{money(fee.amountPaid)}</td><td><b>{money(fee.balance)}</b></td><td>{fee.exempted ? 'Exempted' : fee.balance <= 0 ? 'Paid' : 'Outstanding'}{fee.exempted && fee.exemptionReason ? <small style={{ display: 'block' }}>{fee.exemptionReason}</small> : null}</td></tr>)}
      </tbody></table></div>
      <h5 style={{ marginTop: 18 }}>Payment receipts</h5>
      {!payments.length ? <p className="form-hint">No payments have been recorded for this period.</p> :
        <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Fee</th><th>Amount</th><th>Date</th><th>Received by</th><th>Status</th><th>Receipt</th></tr></thead><tbody>
          {payments.map(payment => <tr key={payment.id}><td><b>{payment.receipt_number}</b></td><td>{labels[payment.category] || payment.category}</td><td>{money(payment.amount_paid)}</td><td>{new Date(payment.paid_at).toLocaleString('en-GB')}</td><td>{payment.received_by_name || 'School staff'}</td><td>{payment.voided_at ? <span>Voided: {payment.void_reason || '—'}{payment.voided_by_name ? ' · by ' + payment.voided_by_name : ''}</span> : 'Valid'}</td><td>{!payment.voided_at && <button type="button" className="quiet-btn" onClick={() => printReceipt(payment)}>Print / Save</button>}</td></tr>)}
        </tbody></table></div>}
    </>}
  </section>;
}
