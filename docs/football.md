# Football training assessments · تقييم تمارين كرة القدم

## Proposed rubric · معايير مقترحة

The public football programme describes skill, fitness, teamwork, discipline and respect. The four equally weighted scores below are a proposed starting point for academy review. The programme does not specify numerical weights or a grading scale.

هذه معايير مقترحة لمراجعة الأكاديمية. يقيّم المدرب اللاعب حسب سنّه ومستواه، ويعطي لكل جانب درجة صحيحة من ٠ إلى ١٠. تتساوى الجوانب الأربعة في حساب النتيجة. ويمكن للمدرب توضيح ما أجادَه اللاعب وما يحتاج إلى تدريب في ملاحظاته للأسرة.

| Category | المعيار | Examples to observe |
| --- | --- | --- |
| Skill | المهارة | Ball control, receiving, passing and shooting |
| Fitness | اللياقة البدنية | Balance, agility and stamina for the age group |
| Teamwork | روح الفريق | Supporting teammates, communicating and sharing the ball |
| Conduct | الانضباط والاحترام | Listening, following instructions and respecting teammates and opponents |

## Recording a session · تسجيل التمرين

1. Open the football session and record attendance. The existing attendance flow saves private drafts.
2. For a present or late player, enter whole numbers from 0 to 10. Drafts keep missing fields blank and retain an explicit zero. The coach may add a note for the family.
3. Publish after entering all four scores. The linked family sees the attendance, scores and feedback. Corrections to a published report are republished. The attendance list leaves published reports unchanged.
4. For an absent or excused player, save attendance and any note without scores. The absence counts in the attendance summary and contributes no grade.

تظل المسودة خاصة حتى النشر. للحاضر أو المتأخر، يلزم إدخال الدرجات الأربع قبل النشر. الصفر درجة فعلية، ويمكن ترك الخانة فارغة في المسودة. للغائب أو المعتذر، يُسجّل الحضور والملاحظات فقط، ولا يدخل الغياب في متوسط الدرجات.

## Scores and historical reports

- The training percentage is the total out of 40, converted to a percentage and rounded to the nearest whole number. For example, 10, 8, 7 and 7 give 32/40 or 80%. The family summary averages the displayed percentages. Monthly category means and pupil averages use the original scores out of 10, rounded to one decimal place.
- The lesson activity selects the rubric, even if the player's profile later changes. Published attendance and notes on older football records remain visible. Without all four football scores, a session contributes no grade. Quran fields never supply missing football scores. Mixed histories keep category averages separate.
- The optional `Evaluation.football` object stores `skill`, `fitness`, `teamwork` and `conduct`. The original four required numeric fields stay at zero on football writes for schema compatibility. Football writes omit passages and recitation marks. Reading historical data does not rewrite it.
- The server checks the saved lesson in the proposed batch and validates every supplied score. After attendance has been recorded, changing to or from the football rubric is blocked to preserve the meaning of existing reports.

## صور التمرين للأسرة

1. افتح التمرين من حساب المدرب. أمام اللاعب الحاضر أو المتأخر، انشر التقرير ثم اختر «صور التمرين». في التجربة استخدم رسم ملعب دون أشخاص. يمكنك اختيار طالب من نشاط آخر للتمرين عند تجربة السجل المختلط.
2. راجع اسم اللاعب والتاريخ ومعاينة الصورة. يمكنك إضافة وصف من ١٨٠ حرفًا. بعد التحقق من موافقة الأسرة ومن أن الصورة لا تظهر أي طفل آخر، أكّد ذلك واضغط «مشاركة مع الأسرة». يُسجّل البرنامج إقرار المدرب. يتولى فريق الأكاديمية توثيق الموافقة ومراجعة المحتوى وتحديد مدة الاحتفاظ.
3. افتح «التقارير» من حساب الأسرة ثم «صور التمارين»، أو افتح تقريرًا محددًا ثم «صور التمرين». يظهر الزر أيضًا في صفحة اليوم عند متابعة نشاط كرة القدم. لا يستطيع ولي الأمر تصفح صور زملاء اللاعب.
4. يسحب المدرب المكلّف الصورة التي شاركها، أو يسحبها المدير من ملف الطالب. بعد التأكيد يفقد المستلم حق فتحها مجددًا. لا يمحو السحب نسخًا سابقة على أجهزة المستلمين أو في النسخ الاحتياطية. إذا أُلغي التمرين أو تغيّر الحضور لغياب أو اعتذار، تُحجب الصورة عند قراءة الحالة أو فتح الملف حتى يعود الحضور صالحًا أو تُسحب المشاركة نهائيًا.

The [album](../src/community/TrainingAlbum.tsx) recompresses each selected image as a JPEG without the original filename. Each upload receives a fresh file key, separate from all library resources. Its [access policy](../src/community/training.ts) uses published attendance and the linked student. Only the assigned authoring coach, the manager and that player’s linked guardians can open a current photo. Coordinators cannot open these files. On withdrawal the live entry retains its session reference and withdrawal flag, and the unreferenced bytes leave active storage. School administrators must manage old backups and any restored permissions.

## Verification

The focused tests use synthetic records, static Arabic and English rendering and a temporary in-memory API listening on loopback.

```cmd
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 src/teacher/football.test.ts server/football.test.ts server/trainingPhotos.test.ts
```
