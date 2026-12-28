# اشتراكات الأونلاين ورسومها

## الاستخدام

- من ملف الطالب افتح **الاشتراكات**. للطالب الذي لا يملك مدة حالية اختر **اشتراك أونلاين جديد** ثم اختر شهرًا أو نصف شهر، وتاريخ البداية وعدد الحصص والرسوم والعملة. راجع المدة الأولى والتجديد التالي ثم اختر **حفظ وتفعيل التجديد**.
- للمدة القديمة غير المسعّرة اختر **تفعيل التجديد التلقائي**. يحدد المكتب سعر اليوم وعدد الحصص للمدة القادمة. تظهر أول بداية مناسبة بعد نهاية المدة الحالية، وقد تكون بين المدتين أيام بلا اشتراك. لا تُضاف رسوم بأثر رجعي. تبقى المدة اليدوية بلا تسعير إلى أن يفعّل المكتب التجديد.
- يرى ولي الأمر الرصيد والمراجعات المعلّقة والمدة القادمة. من **إيقاف التجديد التلقائي** يراجع تاريخ التوقف ويؤكده. يمكنه التراجع إلى ما قبل بداية يوم التجديد بتوقيت القاهرة. طلب الإيقاف المؤقت أو الانسحاب من المدة الحالية إجراء منفصل يراجعه المكتب.
- عند تغيير برنامج طالب له اشتراك أونلاين مسعّر ونشط، راجع تواريخ المدة واختر **إيقاف اشتراك الأونلاين مؤقتًا عند الحفظ**. إذا أرادت الأسرة الانسحاب، ألغِ التعديل وأنهِ المدة من **الاشتراكات** أولًا. تبقى الرسوم المسجّلة عند الإيقاف المؤقت. لا يُستأنف التجديد بمجرد العودة للأونلاين. راجع المدة السارية لاستئنافها أو حدّد بداية اشتراك جديد إذا انتهت.
- إذا كان قرار التجديد لا يزال متاحًا للأسرة، اترك طلب التجديد اليدوي قيد المراجعة. يظل هذا الحظر ساريًا خلال مهلة التراجع عن إيقاف التجديد.
- لا تُسحب أموال ولا تُنشأ حصص أو تُرسل رسائل تلقائيًا. قبل أول حلقة يظهر تقدير الاسترداد بعد خصم 10% من المدفوع المعتمد. تراجع الإدارة التسوية يدويًا. بعد بدء الحلقات لا استرداد. الغياب لا يضيف رسومًا ولا يستهلك مهلة السداد ولا يرحّل جزءًا من رسوم المدة.

## ملاحظات للمطوّر

تُحفظ المدة في `subscriptions` ومعها سجل `tuition` مستقل. القيمة `mode=next` تترك المدة القديمة بلا رسوم، و`mode=current` تحدد سعر مدة تقويمية بعينها. يتحقق الخادم من هوية الطالب والفرع والمدة ويمنع ازدواج التسعير وتعديل التاريخ المالي. لا يغيّر ولي الأمر إلا قرار التجديد للمدة التالية. تتعامل الدوال مع أصغر وحدة نقدية بأعداد صحيحة، ويُحفظ المبلغ كنص عشري صحيح.

يثبّت النظام حالة بدء الحلقات والمبلغ المعتمد عند الانسحاب. لا يغيّر تعديل الجدول لاحقًا هذا القرار. تُراجع أي تسوية مع الإدارة يدويًا.

## Calendar and money

- Cairo calendar days govern the cutoff. Monthly terms run from the first through the last day. Half-month terms run from the 1st through the 14th and from the 15th through month-end, matching the academy’s stop and schedule forms. Payment is due on the first day of the selected term.
- The office enters the actual price of a new first term. Legacy opt-in quotes the rate on the setup day. Each subsequent 1 July increases the last applicable rate by 10%, rounded half up in minor units at each boundary. A second half in July keeps the July price. An amount outside the existing 18-digit limit cannot renew automatically.
- Within a student, receipt month and currency, apply approved subscription principal to the oldest term first. Half and full proofs and older proofs without a period qualify. Sponsorship, additional support, trials, changes and rejected proofs do not. Excess never moves to another month or currency. Pending proofs only reduce the suggested amount for another upload.
- A flat fee remains due for its term. Two completed online lessons with published present or late attendance in outstanding terms trigger a financial hold. These can span terms. A corrected attendance record or approved payment changes the computed result immediately. Unpublished, absent, excused, scheduled, cancelled and future-day lessons never count. Attendance holds stay independent.
- The refund cutoff is the first non-cancelled online lesson’s start time in Cairo, or the end of the term if no lesson is recorded. Before the first start, deduct 10% rounded half up from approved principal allocated to the term. An office withdrawal freezes that principal in `cancelledPaid` before the start or `startedPaid` at or after the start. Zero is a valid snapshot. Both outcomes stop renewal. Pre-start principal remains reserved for manual settlement. After the start the fee stays due, the refund stays zero and later approved payments reduce the outstanding balance. Neither outcome posts an expense, pays a refund or alters a receipt.
- Existing `cancelledPaid` remains authoritative. For an unmarked withdrawal still within its calendar span, the first full-school maintenance pass records the outcome from the available schedule and payments. Historical terms past their end date stay untouched. Calendar changes cannot correct a frozen decision. Refer corrections to the office for manual review.

## Integration and checks

Run `maintenance(data, now)` on the full school in the same transaction as other internal transitions and on the local demo. It expires completed instructions, catches up missed terms and writes deterministic, collision-safe term and price IDs. Run it before reads and on the clock and after saves. An unchanged snapshot after applying the batch yields no more writes. A paused term, a later manual placement, a non-online student or an unpriced legacy term cannot silently create a new charge. Do not run maintenance on filtered client snapshots.

Route `tuition` through the ordinary entry preparation, then the billing read and write checks. Call `checkSubscription` on ordinary office term saves. Use `paymentHold(data, studentId, day)` alongside the existing attendance check for online links and reminders. The family summary uses the selected linked student. Only the office and linked guardians receive pricing records.

Call `checkStudentActivity` against the complete proposed batch and `assertDemoBilling` before demo maintenance. A program change and its confirmed pause save together. Old non-online profiles with an active instruction also require review on return, even after the original end date. A lapsed term cannot resume. Regular catch-up still runs for students who stayed online. The office form, ticket decisions, demo and server share the renewal check in `src/billing/guards.ts`.

### Synthetic QA

1. Create a half-month term starting 15 June. Check the fee on 1 July, again on 15 July and once more after reloading. Repeat with a legacy term ending on an irregular date. Confirm the legacy balance stays empty.
2. Stop renewal, cancel once, confirm and undo before the next due day. Check the renewal date in Cairo across UTC midnight. Try a second guardian and a coordinator from a different branch.
3. Approve partial proofs and leave one pending. Verify that a trial, sponsorship and a proof in another currency do not reduce the balance. Publish a present lesson and a late lesson, then settle the remaining amount. Check access and the separate absence state.
4. Check the estimate before lesson time, at lesson time and after a pre-start withdrawal. Confirm no outgoing transfer or extra ledger posting.
5. End a term at its first lesson start. Cancel the lesson the following day and approve another payment. Verify zero refundable, an unchanged withdrawal quote and a reduced outstanding balance.
6. Switch away from online in June. Confirm the pause and return in September. Check that no skipped months appear. Repeat with an uninterrupted online plan and verify July through September renew normally.
7. Review a manual July renewal during June, with auto-renewal on and after opting out. Confirm approval stays blocked through the undo window in both languages. After the stopped term expires, verify a manual July term is allowed.

The model, mounted bilingual screens and server tests use synthetic data, including an in-memory SQLite store. In Windows Command Prompt, run the targeted suite from the checkout.

```cmd
cd /d "C:\path\to\awtad-academy"
node --import tsx --test src/billing/disposition.test.ts src/billing/model.test.ts src/billing/screens.test.ts src/office/office.test.ts server/billing.test.ts
```
