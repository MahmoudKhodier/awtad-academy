# أوتاد | Awtad Academy

| | الرابط · Link |
| --- | --- |
| صفحة العرض والتنزيلات · Showcase and downloads | <https://mahmoudkhodier.github.io/awtad-academy/> |
| تطبيق الويب المباشر · Live web app (PWA) | <https://mahmoudkhodier.github.io/awtad-academy/app/> |
| الفيديو التعريفي · Showcase video (0:55 HD) | <https://mahmoudkhodier.github.io/awtad-academy/#video> |
| أحدث إصدار: أندرويد APK، ونسخة الكمبيوتر دون إنترنت، وحزمة المطوّر، والفيديو · Latest release: Android APK, offline PC ZIP, developer handover ZIP & video | <https://github.com/MahmoudKhodier/awtad-academy/releases/latest> |

[English quick start](#english-quick-start)

تطبيق عربي وإنجليزي للأسرة والمعلّمين وإدارة الأكاديمية، مبني على Expo وReact Native لأندرويد والويب وiOS. تعمل التجربة محليًا. تحتاج الحسابات المشتركة بين الأجهزة إلى خادم Node.js بقاعدة SQLite لمدرسة واحدة.

## الفيديو التعريفي · Showcase Video

[![أكاديمية أوتاد — الفيديو التعريفي (0:55 HD)](docs/media/showcase-poster.webp)](https://mahmoudkhodier.github.io/awtad-academy/#video)

[▶ شاهد الفيديو مباشرة على البوابة (1080p) · Watch online](https://mahmoudkhodier.github.io/awtad-academy/#video) · [⬇ تحميل الفيديو MP4 (20.2 MB)](https://github.com/MahmoudKhodier/awtad-academy/releases/latest/download/Awtad-Showcase.mp4)

## لقطات من التطبيق · Screenshots

### الطالب والمصحف وألعاب الحفظ (الموبايل)

| المصحف الشريف أوفلاين | التفسير الميسّر أوفلاين | ألعاب الحفظ التفاعلية | تقرير الحلقة للأسرة (96%) |
| :---: | :---: | :---: | :---: |
| ![المصحف الشريف](docs/media/mushaf.webp) | ![التفسير الميسر](docs/media/tafsir.webp) | ![ألعاب الحفظ](docs/media/games.webp) | ![تقرير الحلقة](docs/media/family-report.webp) |

### المعلّم والإدارة والنسخة الإنجليزية (الكمبيوتر والويب)

| تسجيل الحضور والدرجات (المعلّم) | مراجعة طلبات الأسر (الإداري) |
| :---: | :---: |
| ![تقييم المعلّم](docs/media/teacher-grading.webp) | ![طلبات الأسر](docs/media/office-requests.webp) |

| متابعة المالية والميزانية (الإدارة) | واجهة إنجليزية كاملة (AR / EN) |
| :---: | :---: |
| ![المالية](docs/media/admin-finance.webp) | ![الواجهة الإنجليزية](docs/media/bilingual.webp) |

## استلام الحزمة

- **للتجربة** اتبع [دليل الأكاديمية](ابدأ%20هنا.txt) حسب ما تسلّمته من ملفات العرض أو رابط الويب. راجع [نطاق الوظائف وما يحتاج إلى اعتماد](docs/coverage.ar.md).
- **للتطوير** اتبع [دليل استلام المصدر](docs/source-handoff.md). طابق بصمة SHA-256 مع المرسل عبر قناة موثوقة قبل فكّ الضغط في مجلّد جديد. احتفظ بالمشروع كاملًا، فالخادم يستخدم ملفات مشتركة من `src` و`packages`. لا يتضمّن أرشيف المصدر نسخ العرض الجاهزة أو مصنّفات Excel.

## جرّب المسار الكامل

1. من «الطالب ووليّ الأمر» افتح وِرد اليوم، واقرأ التفسير ثم سجّل الإنجاز من الخطة. بدّل الطالب للتحقّق من استقلال تقدّم الإخوة.
2. من «المعلّم» ابحث عن «يونس طارق» في جدول الحصص. سجّل حضوره في حصة قرآن، وأدخل الدرجات وانشر التقرير. افتح «آخر تقييم» من ملف يونس في حساب الأسرة.
3. قدّم طلبًا من الأسرة وراجعه من «الإداري». من «الإدارة» راجع الإيصالات والميزانية والرواتب. لا يُنفّذ التطبيق تحويلات مالية.
4. تصفّح كزائر وقدّم طلب التحاق تجريبيًا. بعد القبول تظل تهيئة دخول الأسرة وتسجيل الاشتراك والحجز خطوات مستقلة.

التجربة ببيانات وهمية. تظل التغييرات على الجهاز وفي المتصفّح أو التطبيق الذي أجريتها فيه. لا ترفع مستندات حقيقية إلى العرض التجريبي. تعمل القراءة والتفسير محليًا على أندرويد، وعلى الويب بعد اكتمال تحميل ملفات العمل دون اتصال. يحتاج الاستماع للتلاوات والاجتماعات والروابط إلى الإنترنت.

## التطوير على Windows

ثبّت **Node.js 26** مع npm، وهو الإصدار المكتوب في [`.nvmrc`](.nvmrc). استخدم موجّه أوامر Windows، واستبدل `C:\path\to\awtad-academy` في كل مثال بمسار المشروع على جهازك. استخدم بيئة خالية من إعدادات الإنتاج وتوقّف عند أي خطأ.

ثبّت Python 3.11 أو أحدث وأتح أمر `python` في مسار النظام قبل تشغيل الاختبارات، فهي تفحص إنشاء ملفات الدليل أيضًا. ثبّت اعتماديات التطبيق والخادم من ملفَي القفل حتى لو كنت ستشغّل التجربة وحدها.

```bat
cd /d "C:\path\to\awtad-academy"
npm ci
cd /d "C:\path\to\awtad-academy"
npm --prefix server ci
cd /d "C:\path\to\awtad-academy"
npm run typecheck
cd /d "C:\path\to\awtad-academy"
npm test
```

**على macOS وLinux** شغّل أوامر npm نفسها من مجلد المشروع. يستدعي `npm test` الأمر `python` وليس `python3`، فتأكّد أن `python --version` يعرض 3.11 أو أحدث. إن لم يكن متاحًا، فعّل بيئة افتراضية قبل الاختبارات.

```sh
python3 -m venv .venv
source .venv/bin/activate
```

لتشغيل الويب أثناء التطوير، شغّل Expo بوضع التجربة. لا تضع بيانات دخول أو إعدادات خاصة في متغيّرات Expo العامة.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_NO_DOTENV=1" && set "EXPO_PUBLIC_AWTAD_API=" && npm run web
```

### اعتماديات مثبّتة لأسباب أمنية

يثبّت قسم `overrides` في [package.json](package.json) إصدارات مصلّحة من أدوات بناء Expo 54، فتكون نتيجة `npm audit` صفرًا دون ترقية Expo. حزمتان محليتان جزء من ذلك: [no-css-select](packages/no-css-select/index.js) بديل لمكتبة لا يستخدمها التطبيق، و[tar-for-expo](packages/tar-for-expo/index.js) تصل Expo CLI بالإصدار الآمن من `tar`. عند ترقية Expo، احذف القسم والحزمتين ثم أعد `npm install` و`npm audit`، ولا تُبقِ إلا ما يلزم.

## بناء نسخة تجريبية

### الويب والملف المستقل

ابنِ موقع التجربة أولًا. تأكّد من نجاح البناء بوضع `demo`، فقد يبقى مجلّد `dist` من بناء سابق عند الفشل.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_PUBLIC_AWTAD_API=" && npm run build:web -- --demo
```

للموقع، قدّم محتويات `dist` كاملة عبر HTTPS أو `localhost`. افتح الصفحة متصلًا وانتظر اكتمال تثبيت عامل الخدمة قبل [اختبار العمل دون اتصال](docs/installed.md). فتح `index.html` مباشرة من القرص لا يثبّت الموقع.

للكمبيوتر، شغّل [المولّد](tools/web/portable.mjs) على المجلّد التجريبي نفسه. يطبع مسار ملف HTML المستقل وبصمته. يفحص الأمر الأخير القراءة والتفسير وحفظ الإنجاز بعد إعادة الفتح بلا شبكة. يحتاج الفحص إلى Chromium الخاص بـ Playwright أو متصفّح متوافق تحدّد مساره في `AWTAD_CHROMIUM_PATH`.

```bat
cd /d "C:\path\to\awtad-academy"
node tools\web\portable.mjs
cd /d "C:\path\to\awtad-academy"
node tools\web\portable-check.mjs
```

### صفحة العرض على GitHub Pages

بعد بناء الويب التجريبي، ينسخ الأمر التالي `dist` إلى `.work\gh-pages\app` ويضيف صفحة العرض. ينشر [مسار Pages](.github/workflows/pages.yml) الناتج عند كل دفع إلى `main`، ويشغّل [مسار CI](.github/workflows/ci.yml) الفحوص.

```bat
cd /d "C:\path\to\awtad-academy"
npm run build:pages
```

### الهاتف

بعد تجهيز Python وJDK وAndroid SDK وفق [دليل بناء أندرويد](docs/native-build.md)، ينتج الأمر التالي حزمة تجريبية محليّة التوقيع وملف بصمتها داخل `artifacts`. تحتاج نسخة المتجر إلى إعداد توقيع إصدار مستقل.

```bat
cd /d "C:\path\to\awtad-academy"
npm run build:android
```

يمكن اختبار تصدير JavaScript وأصول iOS على Windows. يتطلب التطبيق القابل للتثبيت بناءً أصليًا وتوقيعًا واختبارًا على أجهزة Apple.

```bat
cd /d "C:\path\to\awtad-academy"
npm run export:ios
```

## كيف تصل التحديثات؟

- **الويب وPWA** بعد أول تثبيت ينتظر التطبيق عند الفتح مع الإنترنت حتى ثانيتين. إذا اكتمل فحص التحديث في المهلة، يفتح الإصدار الجديد تلقائيًا. وإلّا يبدأ الإصدار المحفوظ ويستمر التنزيل في الخلفية. عند ظهور «التحديث جاهز» احفظ عملك ثم افتح الصفحة مجددًا. دون اتصال يبدأ الإصدار المحفوظ مباشرة. قد تحتاج النسخ الأقدم إلى فتح الموقع مرة إضافية لاعتماد آلية البدء الجديدة.
- **ملف HTML المستقل وAPK المحلي** افتح الملف الأحدث أو ثبّت حزمة أحدث يدويًا. يسري ذلك أيضًا على APK المحلي المتصل بخادم اختبار. لتحديث التطبيق المثبّت دون فقد بياناته يلزم نفس معرّف الحزمة ومفتاح التوقيع. ينشئ البناء المحلي الأول على جهاز مطوّر جديد مفتاحًا مختلفًا، ولن يثبّت أندرويد نسخته فوق نسخة التسليم. اختبرها على جهاز أو محاكي منفصل. إزالة التطبيق تحذف بيانات التجربة المحلية.
- **الهاتف المجهّز لـ EAS** يفحص التحديثات المتوافقة عند التشغيل الكامل. عند تغيّر البصمة الأصلية يلزم بناء جديد وتثبيته. اتبع [دليل القنوات والاختبار والرجوع](docs/updates.ar.md).

## الحسابات والطلاب بيد الأكاديمية

يرفع المدير ملف Excel واحدًا فيه الطلاب وأولياء الأمور والمعلمون والأرصدة السابقة، ويراجع النتيجة، ثم يرسل لكل أسرة دعوة على واتساب. يفتح ولي الأمر الرابط ويختار كلمة المرور بنفسه. لا تحتاج هذه الخطوات إلى أوامر على الخادم. [الدليل المصوّر](docs/accounts.ar.md).

لتجربة النسخة المتصلة كاملة على جهاز واحد ببيانات وهمية:

```bat
cd /d "C:\path\to\awtad-academy"
npm run school
```

## ربط الأكاديمية وتسليم التشغيل

1. اتفق مع المالك على [الخدمات والصلاحيات](docs/connections.ar.md). تحتفظ الأكاديمية بحسابات الخدمات ومفاتيح التوقيع وتمنح المطوّر الصلاحيات اللازمة دون مشاركة كلمات المرور أو الرموز.
2. جرّب [فحص المثال وتوليد قوالب Excel والاستيراد](docs/import.ar.md). طابق السجلات في قاعدة خاصة جديدة، ثم جهّز [الخادم والحسابات وربط الطلاب](docs/server.md) و[نطاقات الفروع](docs/branches.md). احفظ قاعدة البيانات و[الملفات الخاصة](docs/library-files.md) والأسرار خارج المصدر ومجلّد النشر.
3. حدّد أصل واجهة الويب في `AWTAD_ORIGINS` على الخادم. عند [بناء الويب المتصل](docs/web.md) بوضع `--connected` استخدم أصل الخدمة العام عبر HTTPS دون `/api` في `EXPO_PUBLIC_AWTAD_API`. تحتاج الحسابات إلى الشبكة للدخول والقراءة والحفظ. لا تتزامن بيانات التجربة ولا تُرسل تعديلات مؤجّلة.
4. [دخول وليّ الأمر بجوجل](docs/google-setup.ar.md) اختياري للويب المتصل فقط ويتطلّب ربط الطالب وتوثيق البريد. يحتاج إرسال البريد إلى مزوّد مستقل. جهّز [الإشعارات](docs/push.md) و[زووم وجداول Google](docs/connections.md) حسب موافقة الأكاديمية.
5. اختبر الأدوار و[استعادة النسخة الاحتياطية](docs/recovery.ar.md) في بيئة معزولة. سلّم المالك عناوين التشغيل ومعرّف الإصدار والخدمات المفعّلة ونتائج الفحص وما بقي وخطة الرجوع. الفحوص المحلية لا تثبت وصول تحديث EAS أو عمل الحسابات والخدمات الفعلية.

## مراجع التنفيذ والاختبار

| الموضوع | الدليل |
| --- | --- |
| ما تنفّذه النسخة وما ينتظر الاعتماد | [نطاق الوظائف](docs/coverage.ar.md) |
| حقوق المحتوى والهوية | [مصادر النص والتفسير والصوت والخطوط](docs/content-sources.ar.md) |
| التسجيل والقبول وأول حصة | [طلب الالتحاق](docs/registration-flow.md) · [تسليم الملف](docs/handover.md) · [تحديد المستوى](docs/placement.md) |
| الأسرة والفريق | [الجدولة](docs/scheduling.md) · [التنبيهات](docs/reminders.md) · [رسائل الصوت](docs/voice.md) · [الفروع](docs/branches.md) |
| التعلّم | [نص المصحف ومصادره](packages/quran/README.md) · [السبورة](docs/whiteboard.md) · [اختبار القراءة والتدريب](docs/learning-qa.md) |
| المراجعة المالية | [الضوابط والعملات والقيود](docs/finance.md) |
| النشر التجريبي | [الويب](docs/web.md) · [اختبار العمل دون اتصال](docs/installed.md) · [دليل الاستخدام المصوّر](tools/guide/README.md) |
| حماية السجلات | [فحص النسخة الاحتياطية واستعادة المدرسة](docs/recovery.ar.md) |
| اختبار الأدوار | [تجربة خطوات الدليل](docs/guide-journeys.md) · [رحلات الاستخدام](docs/journeys.md) · [خادم تجريبي معزول](docs/connected-qa.md) |

## الملكية وحقوق المحتوى

كود المشروع متاح برخصة [MIT-0](LICENSE)، فيمكنك استخدامه وتعديله ونشره وبيعه دون أي شرط. لا يلزم ذكر المصدر أو الإبقاء على ملف الرخصة. لا تشمل الرخصة اسم الأكاديمية وهويتها ومحتواها ولا المواد والمكتبات الخارجية الموضّحة أدناه.

هذا عرض تجريبي مقترح وغير رسمي، وليس إصدارًا معتمدًا من أكاديمية أوتاد. اسم الأكاديمية وهويتها ومحتواها ملك لها، ويحتاج استخدامها في إصدار عام إلى موافقتها الرسمية. الأيقونات والرسوم في هذه النسخة مقترحة لحين الاعتماد.

يخضع نص المصحف والتفسير والتلاوات والخطوط والمكتبات البرمجية لشروط أصحابها. راجع [مصادر المحتوى ومتطلبات النشر](docs/content-sources.ar.md) قبل إعادة النشر أو الإطلاق.

## English quick start

Awtad Academy is an Arabic and English app for families, teachers and academy staff. It covers Quran reading and memorization, lessons, attendance, reports, family requests and finance records. It is built with Expo and React Native for Android, web and iOS. The demo runs locally on sample data. Shared accounts need the optional Node.js and SQLite [server](docs/server.md), one per school.

You need Node.js 26 (see [`.nvmrc`](.nvmrc)) and Python 3.11 or later.

On macOS and Linux, `npm test` calls `python`, not `python3`. Check that `python --version` prints 3.11 or later. If it does not, create and activate a virtual environment first: `python3 -m venv .venv && source .venv/bin/activate`.

```sh
git clone https://github.com/MahmoudKhodier/awtad-academy.git
cd awtad-academy
npm ci
npm --prefix server ci
npm run typecheck
npm test
```

| Task | Command |
| --- | --- |
| Run the demo in a browser | `npm run web` |
| Build the demo web app into `dist` | `npm run build:web -- --demo` |
| Build the showcase site from `dist` | `npm run build:pages` |
| Build the demo APK ([setup](docs/native-build.md)) | `npm run build:android` |
| Run the Python tool tests | `python -m pip install -r tools/onboarding/requirements.txt`, then `python -m unittest discover -s tools -p "test_*.py"` |

Leave `EXPO_PUBLIC_AWTAD_API` unset for the demo. Set it to the school server's HTTPS origin only for a [connected build](docs/web.md). Never commit school data, keys or `.env` files.

### Accounts and students

A manager uploads one Excel file with students, guardians, teachers and previous balances, reviews it, and sends each family a WhatsApp invitation. Guardians open the link and choose their own password. After installing dependencies here and in `server`, run `npm run school` to try the whole connected flow on one computer with made-up records. The [illustrated guide](docs/accounts.ar.md) is in Arabic.

### Ownership and third-party content

The project's own code is available under the [MIT-0](LICENSE) (MIT No Attribution). Use, change, share or sell it freely. No credit is needed and you may remove the licence file. The licence does not cover the academy's name, branding and content, or the third-party material listed below.

This is an unofficial demo proposal, not a release approved by Awtad Academy. The academy's name, branding and content belong to the academy, and public use needs its official approval. The Quran text, tafsir, recitations, fonts and libraries keep their owners' terms. Read [content sources and publishing requirements](docs/content-sources.ar.md) (Arabic) before you republish or launch.

Read next: [source handover](docs/source-handoff.md) (Arabic), [feature coverage and open decisions](docs/coverage.ar.md) (Arabic), [server](docs/server.md), [web releases](docs/web.md) and [data import](docs/import.ar.md) (Arabic).
