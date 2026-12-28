import type {T} from '../core/types'
import type {Finding} from './client'

export function findingLabel(finding:Finding,t:T) {
  switch (finding) {
    case 'consistent':return t('لا يوجد تعارض ظاهر','No apparent conflict')
    case 'missingLink':return t('لا يوجد رابط للحصة','Lesson link missing')
    case 'unsupported':return t('الرابط لا يحدد اجتماع زووم','Cannot identify a Zoom meeting')
    case 'noReport':return t('لا يوجد تقرير لهذا الموعد','No report for this time')
    case 'ambiguous':return t('قد ينطبق التقرير على أكثر من حصة','More than one possible meeting')
    case 'unverified':return t('البريد مشترك أو غير ظاهر. راجع المعلّم.','Shared or hidden email. Check with the teacher.')
    case 'missingRecord':return t('لم يسجّل المعلّم الحضور','No teacher record')
    case 'conflict':return t('ظهر دخول والطالب مسجّل غائبًا أو معتذرًا','Join found for an absent or excused student')
    case 'noMatch':return t('الحضور مسجّل ولم نجد بريدًا مطابقًا','Attendance recorded without a matching email')
    case 'unavailable':return t('تعذّرت قراءة التقرير. راجع صلاحية تقارير زووم وأعد المحاولة.','Report unavailable. Check Zoom reporting access and retry.')
  }
}

export function problem(code:string,t:T) {
  switch(code) {
    case 'CONFLICT':
    case 'SHEET_CHANGED':return t('تغيّرت البيانات. حدّث الصفحة وراجع المعاينة من جديد.','Data changed. Refresh and review a new preview.')
    case 'PREVIEW_EXPIRED':return t('انتهت المعاينة. اطلب معاينة جديدة.','Preview expired. Request a new preview.')
    case 'CONNECTION_OFF':return t('الخدمة غير مفعّلة. راجع مسؤول الأكاديمية.','Service disabled. Contact the academy administrator.')
    case 'PROVIDER_ACCESS':return t('راجع صلاحية الحساب واسم الورقة ثم أعد المحاولة.','Check account permissions and the tab name, then retry.')
    case 'PROVIDER_RESPONSE':return t('تعذّرت قراءة الرد. تحقّق من حجم البيانات وتنسيقها.','Could not read the response. Check data size and format.')
    case 'PROVIDER_UNAVAILABLE':return t('الخدمة غير متاحة الآن. حاول لاحقًا.','Service unavailable. Try later.')
    case 'RATE_LIMIT':return t('طلبات كثيرة. انتظر قليلًا ثم أعد المحاولة.','Too many requests. Wait a moment and try again.')
    case 'ZOOM_HOST':return t('اطلب من المسؤول ربط المعلّم بحساب استضافة زووم.','Ask the administrator to assign a Zoom host to the teacher.')
    case 'HOST_MISMATCH':return t('صاحب الاجتماع مختلف. راجع حساب المعلّم.','Meeting host differs. Check the teacher’s Zoom account.')
    case 'LESSON_LOCKED':return t('اختر حصة قادمة بلا تقييم أو تعارض.','Choose a future lesson with no assessment or overlap.')
    case 'LINK_UNSUPPORTED':return t('راجع الرابط ورقم الاجتماع في الجدول أولًا.','Check the link and meeting number in the schedule first.')
    case 'ZOOM_UNCERTAIN':return t('قد يكون الاجتماع أُنشئ. راجع حساب المضيف قبل المحاولة مجددًا.','The meeting may exist. Check the host account before retrying.')
    case 'ZOOM_WAIT':return t('انتظر دقيقتين من وقت الطلب ثم راجع حساب زووم.','Wait two minutes from the request, then check Zoom.')
    case 'SHEET_NOT_ALLOWED':return t('اطلب من المسؤول السماح بهذا الملف ومشاركته للقراءة.','Ask the administrator to allow this file and share it for reading.')
    case 'SHEET_HEADER':return t('راجع أسماء الأعمدة وترتيبها في الصف الأول.','Check the column names and order in the first row.')
    case 'SHEET_SIZE':return t('يلزم صف بيانات واحد على الأقل. الحد ٥٠٠ حصة أو ٢٠٠٠ حركة مالية.','Use 1–500 lessons or 1–2,000 finance rows.')
    case 'SHEET_FORMULA':return t('أزل الصيغ والرموز المخفية. استخدم قيمًا نصية عادية.','Remove formulas and hidden characters. Use plain values.')
    case 'SHEET_DUPLICATE':return t('الرمز مكرر. استخدم رمزًا فريدًا لكل صف.','Duplicate reference. Use a unique key for each row.')
    case 'SHEET_OVERLAP':return t('يتعارض الموعد مع حصة للمعلّم أو أحد الطلاب.','Time overlaps a teacher or student booking.')
    case 'SHEET_LOCKED':return t('الحصة مرتبطة باجتماع أو طلب، أو بدأ الحضور، أو أُغلق التعديل. راجع الجدول.','Lesson has a meeting, request or attendance, or is locked. Review the schedule.')
    case 'SHEET_ROSTER':return t('راجع رموز الطلاب والمعلّم والنشاط. لا يمكن تبديل المشاركين هنا.','Check students, teacher and activity. Keep the same participants for existing lessons.')
    case 'SHEET_TIME':return t('اختر موعدًا قادمًا واضحًا بتوقيت القاهرة.','Choose a future, unambiguous Cairo time.')
    case 'SHEET_ROW':
    case 'SHEET_MONTH':return t('راجع الشهر والتاريخ والحقول المطلوبة وأنواعها.','Check the month, date, required fields and formats.')
    case 'ALREADY_ARCHIVED':return t('حُفظت نسخة هذا الشهر من قبل. افتح الأرشيف.','This month is already saved. Open the archive.')
    case 'INVALID':return t('راجع تفاصيل الطلب ورابط الملف والجدول ثم أعد المعاينة.','Check the details, file link and timetable, then preview again.')
    case 'FORBIDDEN':
    case 'UNAUTHORIZED':return t('راجع صلاحية حساب المدير وسجّل الدخول مجددًا.','Check manager access and sign in again.')
    default:return t('لم نتمكّن من التأكد من النتيجة. حدّث البيانات قبل تكرار العملية.','Could not verify the outcome. Refresh before repeating the action.')
  }
}
