# حساب الأسرة وربط الأبناء

## لولي الأمر

- **ربط أخ أو أخت** من حساب الأسرة. إذا كانت لك دعوة، اكتب رمز الطالب الذي أعطته لك الأكاديمية واضغط «إرسال رمز للبريد الحالي». أدخل الأرقام الستة من بريد الدخول ثم أكّد الربط. افتح حساب الأسرة لاختيار الطالب. تخرج الأجهزة الأخرى من الحساب عند الربط.
- **بدون دعوة** استخدم طلب الربط للإدارة. تتحقّق الإدارة من صلتك بالطالب قبل إتاحة ملفه. معرفة رمز الطالب أو تطابق بريد التواصل وحدهما لا يكفيان.
- **تغيير بريد الدخول** يخص حساب الأسرة كله. اكتب البريد الجديد، ثم اطلب رمزًا للبريد الحالي. أدخله واضغط «تحقّق وأرسل رمزًا للبريد الجديد». افتح البريد الجديد، وأدخل الرمز الثاني ثم أكّد التغيير. ستخرج من الحساب على كل الأجهزة. ادخل من جديد برمز أحد أبنائك والبريد الجديد، وفعّل التنبيهات التي تريدها على أجهزتك. عند استخدام Google اختر حسابًا مؤهّلًا بنفس البريد الجديد.
- **إذا تعذّر فتح البريد الحالي** اختر «لا أستطيع فتح بريدي الحالي» واطلب المساعدة من الإدارة. تغيير بريد التواصل للطالب يخص مراسلات ذلك الطالب فقط. لا تكتب أي رمز تحقّق في طلب المساعدة.
- الرمز صالح لخمس دقائق كحد أقصى. استخدم آخر رسالة فقط. يمكنك طلب رمز آخر بعد دقيقة. إذا لم تصل رسالة البريد الجديد، ابدأ مرة أخرى من البريد الحالي. لا تشارك الرموز مع أحد. في التجربة لا تُرسل رسائل ولا تتغيّر بيانات الدخول.

## إجراءات الإدارة

تحقّق من هوية ولي الأمر وصلاحيته للاطلاع على ملف كل طالب من سجلات موثوقة قبل إصدار الدعوة. راجع المعرّفات الداخلية للحساب والطالب المرتبط والطالب المطلوب معًا. لا تعتمد على تشابه الأسماء أو رقم هاتف أو عنوان يكتبه مقدم الطلب. عند تعذّر التحقق اترك الربط للمراجعة اليدوية. إذا فقد ولي الأمر الوصول إلى بريده، يتولى المشرف المحلي مراجعة الهوية وتحديث بريد الدخول الموثّق وفق إجراءات الأكاديمية. تعديل طلب بريد التواصل لا يغيّر صلاحيات الدخول.

شغّل أداة الإدارة على خادم الأكاديمية الموثوق بعد تحديد قاعدة البيانات الخاصة الموجودة في متغير `AWTAD_DB`. الأمثلة لمعرّفات افتراضية فقط. استخدم معرّفات السجلات الداخلية بعد التحقّق، بالترتيب الموضح. لا تضف بريدًا أو كلمة مرور أو رمزًا للأمر.

**إنشاء دعوة صالحة ٢٤ ساعة** بالترتيب حساب ولي الأمر ثم طالب مرتبط به ثم الأخ أو الأخت.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx server/guardiansAdmin.ts invite PARENT_ID CURRENT_STUDENT_ID SIBLING_ID
```

تُعرض نهاية الصلاحية بتوقيت القاهرة. إنشاء الدعوة لا يرسل رسالة ولا يفتح الملف. يستخدم ولي الأمر رمز الطالب المعروف للأسرة من التطبيق. إعادة إصدار الدعوة تلغي الرمز السابق لتلك الدعوة.

**إلغاء دعوة معلّقة** بالترتيب حساب ولي الأمر ثم الأخ أو الأخت.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx server/guardiansAdmin.ts cancel PARENT_ID SIBLING_ID
```

إلغاء الدعوة لا يفصل طالبًا تم ربطه بالفعل. استخدم إجراء الإدارة المعتاد لفصل الطالب ومراجعة جلسات الدخول عند الحاجة.

## Developer notes

- A parent session and at least one existing student relationship are required. The service reads only the verified `guardian_emails` association for the current mailbox. The local office command requires an active guardian, an existing linked child and a unique sibling code. An invitation is bound to that account, its verified email association, the existing child and the target record. It grants no access by itself. The server checks those relationships and the canonical code again at confirmation, then adds the link atomically. Student records, contact edits, registrations, pending tickets and the public student code never establish trust.
- Enable the normal email login mailer on the server with `AWTAD_EMAIL_LOGIN=1` and the configured provider. The generic HTTPS mailer receives `to`, `otp`, `expiresInSeconds` and `purpose`. Use distinct templates for `sibling`, `change-current` and `change-new`, name the requested action and tell recipients to ignore unsolicited messages and keep codes private. The optional Gmail adapter handles these purposes. Do not enable client-side delivery or put provider credentials in the app. Until delivery is configured the office path remains available.
- `POST /api/guardians` accepts an authenticated request. `status` returns mail availability, a masked address when usable, and an invitation flag. `request-link` and `confirm-link` use the student code. `request-email`, `verify-current` and `confirm-email` require the same normalized proposed mailbox. Each verification includes the opaque challenge and the six-digit code. `cancel` takes only the current challenge. A sibling request cannot specify any address. A new destination receives a code only after authorization through the current inbox. Uniqueness is checked after both proofs inside the write transaction.
- One active proof per account, bound to session, purpose, invitation or proposed address, current address and nonce. Each expires after five minutes or at the earlier invitation deadline. Five failed attempts consume it. The service records only a keyed digest and metadata. Restart invalidates outstanding codes. For delivery failures, request a fresh code. Per-account, address and IP limits apply. Never log request bodies, mailer errors or codes. Audit actions contain identifiers and operation names.
- Sibling confirmation retains only the initiating session. Email replacement revokes every session, outstanding login and guardian challenges, pending invitations, session push registrations, queued device deliveries and prior reminder consent. It preserves passwords and student contact details. Google login checks the live association after signature verification. Capture `guardianStamp` before asynchronous password or Google sign-in and require `guardianUnchanged` before issuing a session so a change during sign-in invalidates that attempt. Remove invitations from backup copies alongside sessions and login proofs.
- On the client, mount `GuardianSettings` in Family and wrap the existing link and email request pages with the matching mode. The `office` subroute goes straight to manual review. Refresh the authorized snapshot after a link. After email replacement clear stored sign-in and notification state before returning to sign-in. No flows run in the demo.

## QA

Run the two isolated suites with synthetic SQLite records and an in-memory mailer.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test server/guardians.test.ts src/guardians/guardians.test.ts
```

Check both languages and a narrow phone layout. Exercise a missing invitation, an expired or cancelled invitation, a foreign session, wrong codes, a duplicate email and a failed delivery. Verify a successful link appears after refresh and a changed email signs out old devices. Use only synthetic accounts and an injected test provider. Do not connect a live mailbox for this check.
