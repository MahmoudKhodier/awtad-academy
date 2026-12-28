# Student transfer shares in payroll

Managers can open **Payroll → Review splits** even before creating salaries. Open items come first. Each line shows the previous or new teacher, student, effective day, share in its original currency, split reference and any matching salary. The transfer’s Cairo effective month determines the review period. The recorded approval date and the student’s current teacher do not affect that choice.

A manager reviews each side independently and gives a private reason or reference.

| Review result | What it records |
| --- | --- |
| Included in this salary | A manager checked the agreement against a specific pending or approved salary for the same teacher, month and currency. Payment is still unconfirmed. Voiding the salary reopens the share. |
| I verified separate payment | A manager confirmed prior payment outside payroll. No payment is initiated and no expense is posted. |
| Needs separate follow-up | The share remains open. A new version can also correct a previous review. |

A salary by itself gives no evidence of settlement. A matching adjustment amount, employee acknowledgement, wallet, approval or copied transfer list gives no evidence of payment. Compare earned lessons and manual adjustments with the agreement before recording a result. Keep private details in the review. Staff can see their own salary notes, adjustment reasons and management replies.

## Approval and accounting

The form, saved salaries and batch preview flag relevant shares, including other currencies. For affected salaries, single and bulk approval require an explicit on-screen check. Refreshing the data invalidates the check. A manager may approve while a separate follow-up remains open. The acknowledgement is local to that review and does not impose a new server-side salary condition on legacy clients.

Only approved, balanced splits attached to executed transfers enter review. Scheduled, blocked, cancelled, unapproved, duplicate and malformed splits have no payroll effect. The original minor-unit strings are checked with `BigInt`. There is no conversion, automatic credit, deduction, proration, salary rewrite, wallet transfer or inferred payment. Existing lesson evidence and salary approval rules continue to apply.

## ملاحظات للمطوّرين

- يعرض مسار `payroll` مع `sub=splits` المراجعات للمدير فقط. يمرّر سياق الرواتب للمدير خطط النقل والتقسيمات، وتتحقق سياسة `payops` من صلاحية قراءة وحفظ `splitReview` في الخادم والعرض التجريبي.
- لكل طرف سجل مستقل مرتبط برقم التقسيم والطرف والمعلّم والشهر والعملة والمبلغ. يحتفظ كل تصحيح برقم النسخة السابقة ومرجعها، ويُرفض الحفظ المتزامن لنفس النسخة. يظل السجل القديم محفوظًا.
- اعتماد الراتب لا يثبت الدفع. عند إلغاء الراتب المرتبط تعود الحصة للمراجعة ولو سُجّل راتب بديل بالمبلغ نفسه. لا تنتقل بيانات التقسيم أو ملاحظة المدير إلى كشف الموظف.

## QA

Synthetic tests in `tests/transferPayroll.test.ts` cover exact large amounts, invalid links, access control, concurrent revisions, voided and finalized salaries, currency isolation, earned lessons and ledger totals. `tests/transferPayrollScreen.test.ts` uses mounted React screens with inert controls for bilingual review, single and batch acknowledgements, stale actions, legacy data, privacy and salary linking. Device actions and real transfers are outside these tests.
