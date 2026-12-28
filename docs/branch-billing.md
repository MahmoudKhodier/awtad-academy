# حساب اشتراكات الفرع

من **مراجعة الإيصالات** اختر **شهر محدد**. يعرض **حساب الاشتراكات** الطالب والمستحق للشهر والمتأخرات السابقة بحسب العملة. افتح **مراجعة الاشتراكات** للتحقق من المدة وقرار التجديد. يعرض الملف إيقاف الدخول بسبب الرسوم وتقدير الاسترداد عند توفره.

- لا يُعدّ رفع الإيصال سدادًا. نعرض مبالغ الإيصالات المعتمدة والمرفوضة وقيد المراجعة منفصلة، حتى عند تصفية سجل الإيصالات حسب القرار.
- تبقى المدة القديمة بلا تسعير عند تحديد سعر التجديد التالي فقط. لا نستنتج ثمنًا من إيصال أو رسالة. نعرض المدة القادمة دون مطالبة مبكرة.
- نعرض الرصيد الزائد عند وجود رسوم محددة للشهر والعملة بعد حجز قيمة المدد القادمة المسعّرة وما خُصّص لتسوية الانسحاب قبل البدء. يراجع المكتب أي تسوية يدويًا. لا تُرحّل الزيادة تلقائيًا ولا تُخصم من متأخرات شهر آخر.
- عند غياب بيانات الفرع اللازمة أو انتهاء صلاحيتها، اختر **تحديث البيانات** أو راجع المدير قبل تأكيد الاسترداد أو حالة الدخول.

## إيقاف التجديد بعد دفع رسوم تغيير الموعد

قبل **تأكيد إيقاف التجديد** تظهر للأسرة تواريخ الحصص التي ستفقد تغطيتها رغم سداد رسوم التغيير. يبقى الإيقاف متاحًا. يمكن للأسرة التراجع من **إدارة الاشتراك** قبل يوم التجديد بتوقيت القاهرة.

بعد الإيقاف راجع التواريخ في اشتراك الطالب أو **مراجعة الإيصالات**. يغطي الاشتراك البديل الساري تواريخه فقط. بعد انتهاء مهلة التراجع، راجع مع الأسرة أي مواعيد ما زالت بلا تغطية وسوِّ رسوم التغيير يدويًا عند الحاجة. لا تطلب سداد الرسوم مرة أخرى. لا يردّ التطبيق أي مبلغ تلقائيًا.

## ملاحظات للمطوّر

يبني الخادم `withBillingView` بعد تحديد طلاب الفرع وتصفية السجلات. يستخدم أسعار الطالب وإيصالاته المصرّح بها مع الحصص والحضور من بيانات المدرسة الكاملة. لا يُرسل أسماء المشاركين أو معرّفات الحصص أو أوقاتها أو التقييمات أو بيانات الدفع الخاصة. لا يُستخدم هذا العرض في الحفظ أو منح الصلاحيات. تبقى قرارات الانسحاب المثبتة في سجل التسعير مرجعًا مستقلًا.

## Session and statement rules

- Only a scoped coordinator receives `actor.billingView`. The optional view is tied to the school revision and server epoch minute. For each relevant assigned child, the unpaid attendance indicator stops at two. Each live quote contains a visible term ID and either a minor-unit string or `null` for a started term. A string of `"0"` means no approved principal before the first lesson.
- A missing or mismatched view never prompts a local estimate from a partial calendar. Positive holds and started terms remain valid for the same revision and Cairo day. Pre-start estimates and counts below two require the original server minute. Refreshing the session obtains a new decision without exposing a hidden lesson time. Frozen withdrawals use the stored decision.
- The monthly check uses the same `dues` and `totals` as the term screen. The chosen month groups fees by term start and receipts by payment month. The hold reflects today's access across all unpaid terms. Earlier unpaid fees remain visible for the current month even if a child has no new term. Earlier balances stay separate from the month's fees.
- Count subscription principal only, including legacy receipts with no period. Exclude additional support, trial lessons, changes and sponsorship. Approved principal without a price in that currency stays identified separately. Excess is a review amount against recorded prices only. No postings, automatic refunds, transfers or currency conversion occur.
- Stopping renewal leaves an approved permanent change fee in income. The family confirmation compares coverage with and without that renewal. The term and receipt show the uncovered dates after stopping, including after expiry. A replacement clears only the dates it covers. An approved change receipt must match the child, request and submitting guardian, plus the frozen price and currency when present.
- Use the actual scheduled dates of the lessons the office moved. For older approvals without a recorded subset, only the original lesson ID is established. Missing lesson details prompt manual review. Other guardians receive only linked visible seats in the revision-bound `bookingView.paidMoves` projection. This display cue grants no permission to read another guardian’s request, access a room or change the ledger.

## Synthetic QA

1. With EGP 30 approved on an EGP 100 term, publish two completed mixed-branch attendances. Verify EGP 70 due, a fee hold and no refund. Inspect the scoped response for absent lessons, evaluations and other children. Repeat at first start, before completion and after full approval.
2. Check expired debt, mixed currencies, half-month dates at Cairo midnight, frozen withdrawals, extra support, approvals, trials, pending and rejected receipts. Change the receipt filter and verify the statement stays the same.
3. Verify both languages and open the student's subscriptions. Remove the view or change the revision and check for manager-review guidance.
4. Apply part of a paid weekly move across a Cairo term boundary. Cancel the stop, then confirm it. Check the affected dates, undo deadline and manual settlement guidance in both languages. Verify the approved fee stays unchanged after stopping, undo, expiry and partial replacement.

```cmd
cd /d "C:\path\to\awtad-academy"
node --import tsx --test server/branchBilling.test.ts src/billing/projection.test.ts src/billing/model.test.ts src/billing/screens.test.ts src/billing/settlement.test.ts
```
