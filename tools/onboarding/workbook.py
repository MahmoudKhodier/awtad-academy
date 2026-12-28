"""Create an Arabic workbook and pass its data to the local importer via stdin."""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[2]
VERSION = 'awtad-academy/v1'
GUIDE = 'دليل البدء'
FORMAT = 'أوتاد  /  نقل بيانات الأكاديمية'
FIRST = 6
LIMIT = 100_000
# Keep English field names stable for exports from other systems.
TABLES = {
    'people': ('الفريق', 'المعلّمون والمنسّقون والإدارة. إضافة الملف الشخصي لا تنشئ حساب دخول.',
               'id name nameEn role active'),
    'students': ('الطلاب', 'لكل طالب معرّف وكود فريد. استخدم معرّف المعلّم من ورقة الفريق واكتب الأكواد كنص.',
                 'id name nameEn code teacherId activity branch level age phone email'),
    'lessons': ('الحصص', 'اكتب معرّفات طلاب المجموعة في خلية واحدة وبينها فاصلة. كل المواعيد بتوقيت القاهرة.',
                'id teacherId studentIds activity date time duration title titleEn status location meetingUrl browserUrl meetingId note'),
    'evaluations': ('التقييمات', 'سطر لكل طالب وحصة. اترك الدرجة غير المسجّلة فارغة. الصفر درجة فعلية. اكتب التاريخ والوقت العالمي بصيغة UTC.',
                    'id lessonId studentId teacherId attendance published createdAt schoolPercent '
                    'quran.memorization quran.revision quran.tajweed quran.commitment quran.manners '
                    'work.memorized work.revised work.curriculum notes assignment.surah assignment.from assignment.to '
                    'review.surah review.from review.to football.skill football.fitness football.teamwork football.conduct'),
    'plan': ('الخطة', 'يُسجّل كل وِرد في صف مستقل. استخدم أرقام السور والآيات، وحدّد هل أُنجز الورد.',
             'id studentId date kind passage.surah passage.from passage.to done note'),
    'subscriptions': ('الاشتراكات', 'فترات الاشتراك وعدد الحصص فقط. لا تكتب أي مبالغ أو أرقام دفع.',
                      'id studentId activity start end sessions status'),
    'availability': ('المواعيد', 'فترة أسبوعية متاحة للحجز. يبدأ ترقيم الأيام من الأحد 0 إلى السبت 6. اكتب المدة بالدقائق.',
                     'id teacherId day time duration active'),
}
NAMES = {
    'id':'المعرّف', 'name':'الاسم بالعربية', 'nameEn':'الاسم بالإنجليزية', 'role':'الدور', 'active':'نشط',
    'code':'كود الطالب', 'teacherId':'معرّف المعلّم', 'studentId':'معرّف الطالب', 'studentIds':'معرّفات الطلاب',
    'lessonId':'معرّف الحصة', 'activity':'النشاط', 'branch':'الفرع', 'level':'المستوى', 'age':'السن',
    'phone':'الهاتف', 'email':'البريد', 'date':'التاريخ', 'time':'وقت البداية', 'duration':'المدة بالدقائق',
    'title':'عنوان الحصة', 'titleEn':'العنوان بالإنجليزية', 'status':'الحالة', 'location':'المكان',
    'meetingUrl':'رابط الاجتماع', 'browserUrl':'رابط المتصفح', 'meetingId':'رقم الاجتماع', 'note':'ملاحظة',
    'attendance':'الحضور', 'published':'منشور للأسرة', 'createdAt':'وقت التسجيل العالمي', 'schoolPercent':'النسبة من ١٠٠',
    'quran.memorization':'الحفظ', 'quran.revision':'المراجعة', 'quran.tajweed':'التجويد',
    'quran.commitment':'الالتزام', 'quran.manners':'الأخلاق', 'work.memorized':'ما تمّ حفظه',
    'work.revised':'ما تمّت مراجعته', 'work.curriculum':'المنهج', 'notes':'ملاحظات المعلّم',
    'football.skill':'المهارة', 'football.fitness':'اللياقة', 'football.teamwork':'التعاون', 'football.conduct':'الانضباط',
    'kind':'نوع الورد', 'done':'تم الإنجاز', 'start':'بداية الفترة', 'end':'نهاية الفترة',
    'sessions':'عدد الحصص', 'day':'رقم اليوم',
}
for field, text in [('assignment','الحفظ'),('review','المراجعة'),('passage','الورد')]:
    for part, desc in [('surah','سورة'),('from','أول آية'),('to','آخر آية')]:
        NAMES[field+'.'+part] = text + ' · ' + desc

ACTIVITIES = 'online,onsite,football,camp,course,nursery'
ENUM = {'activity':ACTIVITIES, 'role':'teacher,coordinator,manager', 'attendance':'present,late,absent,excused',
        'kind':'memorize,revise,listen', 'active':'نعم,لا', 'published':'نعم,لا', 'done':'نعم,لا',
        'lessons.status':'scheduled,complete,cancelled', 'subscriptions.status':'active,paused,expired'}
INTEGER = {'age':(1,120),'duration':(1,720),'day':(0,6),'sessions':(0,10000)}
OPTIONAL = {'nameEn','titleEn','branch','level','email','phone','age','meetingId','meetingUrl','browserUrl',
            'location','note','notes','schoolPercent'}
DEFAULT_EMPTY = {'nameEn','titleEn','branch','level','email','notes'}
HINT = {'code':'نص يحفظ الأصفار الأولى مثل 00071', 'studentIds':'مثال  pupil-01,pupil-02',
        'time':'16:30', 'date':'2027-01-06', 'start':'2027-01-01', 'end':'2027-01-31',
        'createdAt':'2026-11-04T15:00:00Z', 'schoolPercent':'92.75 دون علامة النسبة المئوية',
        'day':'الأحد 0 · الاثنين 1 · الثلاثاء 2 · الأربعاء 3 · الخميس 4 · الجمعة 5 · السبت 6'}
INK='123E37'
PRIMARY='116858'
GOLD='F2CB83'
MINT='EAF5F0'
WHITE='FFFFFF'

class InputError(ValueError):
    pass

def field_type(table,key):
    if key in INTEGER:
        return ('whole',INTEGER[key])
    if key.startswith('football.'):
        return ('whole',(0,10))
    if key.startswith('quran.') or key=='schoolPercent':
        return ('decimal',(0,100 if key=='schoolPercent' else 10))
    if key.endswith(('.surah','.from','.to')):
        return ('whole',(1,114 if key.endswith('.surah') else 286))
    choices=ENUM.get(table+'.'+key,ENUM.get(key))
    return ('list',choices) if choices else ('text',None)

def paint(cell,color,fill,size=12,bold=False,rtl=True):
    cell.font=Font(name='Arial',size=size,bold=bold,color=color)
    cell.fill=PatternFill('solid', fgColor=fill)
    cell.alignment=Alignment(horizontal='right' if rtl else 'left', vertical='center', indent=1, wrap_text=True,
                             readingOrder=2 if rtl else 1)

def line(sheet,row,last,text,background=WHITE,color=INK,size=12,height=28,bold=False):
    sheet.merge_cells(start_row=row,start_column=1,end_row=row,end_column=last)
    cell=sheet.cell(row,1,text)
    paint(cell,color,background,size,bold)
    sheet.row_dimensions[row].height=height

def template(destination: Path, sample=False):
    example=json.loads(Path(__file__).with_name('example.json').read_text(encoding='utf-8')) if sample else {}
    book=Workbook()
    guide=book.active
    guide.title=GUIDE
    guide.sheet_view.rightToLeft=True
    guide.sheet_view.showGridLines=False
    guide.sheet_properties.tabColor=GOLD
    for i in range(1,9):
        guide.column_dimensions[get_column_letter(i)].width=15
    line(guide,1,8,FORMAT,INK,WHITE,21,52,True)
    line(guide,2,8,'نموذج توضيحي ببيانات وهمية فقط' if sample else 'قالب فارغ    /    ابدأ من ورقة الفريق ثم الطلاب',
         GOLD if sample else MINT,INK,14,35,True)
    line(guide,3,8,VERSION,WHITE,PRIMARY,11,24,True)
    for pos,text in enumerate([
        'احتفظ بنسخة محليّة في مجلد خاص بالفريق المسؤول. لا تشارك المصنّف بعد تعبئته خارج الأكاديمية.',
        'تبدأ البيانات من الصف السادس. العناوين بعلامة * مطلوبة. اترك الخانات الاختيارية فارغة عند غياب المعلومة.',
        'استخدم معرّفات ثابتة بأحرف إنجليزية وأرقام وشرطة. تكتب الأكواد وأرقام الهاتف كنص للحفاظ على الأصفار.',
        'اختر القيم من القوائم. أدخل التاريخ مثل 2027-01-06 والموعد مثل 16:30. درجات القرآن من صفر إلى عشرة.',
        'لا تضع كلمات مرور أو رموز دخول أو بيانات بنكية أو صيغًا حسابية. استخدم لصق القيم فقط.',
        'شغّل الفحص المحلي أولًا. صحّح الصفوف المرفوضة، ثم أنشئ نسخة جديدة مستقلة وراجعها قبل تشغيل الخدمة.',
    ],4):
        line(guide,pos,8,text,MINT if pos%2 else WHITE,INK,12,34)
    line(guide,11,8,'أوراق البيانات    /    ترتيب التعبئة المقترح',PRIMARY,WHITE,14,34,True)
    for index,(table,(title,hint,columns)) in enumerate(TABLES.items(),1):
        keys=columns.split()
        line(guide,index+11,8,f'{index}    {title}    ·    {hint}',MINT if index%2 else WHITE,INK,11,36)
        sheet=book.create_sheet(title)
        sheet.sheet_view.rightToLeft=True
        sheet.sheet_view.showGridLines=False
        sheet.sheet_properties.tabColor=PRIMARY if index<4 else '5C9588'
        sheet.freeze_panes='C6'
        sheet.sheet_view.zoomScale=90
        line(sheet,1,len(keys),f'أوتاد    /    0{index}    {title}',INK,WHITE,18,44,True)
        line(sheet,2,len(keys),hint,MINT,INK,12,36)
        line(sheet,3,len(keys),'بيانات وهمية للتوضيح' if sample else 'الصف السادس للبيانات    ·    * حقل مطلوب',WHITE,PRIMARY,11,25,True)
        sheet.row_dimensions[4].height=32
        sheet.row_dimensions[5].height=23
        sheet.auto_filter.ref=f'A5:{get_column_letter(len(keys))}{max(30,len(example.get(table,[]))+5)}'
        for column,key in enumerate(keys,1):
            required=key not in OPTIONAL and ('.' not in key or key.startswith('passage.'))
            column_letter=get_column_letter(column)
            width=30 if key in ('name','nameEn','title','titleEn','notes','phone','studentIds','email','note','createdAt') else 23
            sheet.column_dimensions[column_letter].width=width
            head=sheet.cell(4,column,NAMES[key]+(' *' if required else ''))
            paint(head,WHITE,PRIMARY if required else '3F7067',12,True)
            paint(sheet.cell(5,column,key),INK,'DAEAE4',10,True,False)
            if key in HINT:
                head.comment=Comment(HINT[key],'Awtad')
            kind,bounds=field_type(table,key)
            if kind!='text':
                if kind=='list':
                    valid=DataValidation(type='list',formula1='"'+bounds+'"',allow_blank=True)
                else:
                    valid=DataValidation(type=kind,operator='between',formula1=str(bounds[0]),formula2=str(bounds[1]),allow_blank=True)
                valid.errorTitle='قيمة غير مناسبة'
                valid.error='راجع الاختيارات وحدود الحقل.'
                valid.showErrorMessage=True
                sheet.add_data_validation(valid)
                valid.add(f'{column_letter}{FIRST}:{column_letter}{LIMIT+5}')
            cell_format='@' if kind in ('text','list') else 'General'
            sheet.column_dimensions[column_letter].number_format=cell_format
            for i in range(25):
                cell=sheet.cell(FIRST+i,column)
                sheet.row_dimensions[FIRST+i].height=29
                cell.number_format=cell_format
                paint(cell,INK,'F3F9F6' if i%2==0 else WHITE,11,False,key in ('name','branch','title','level','notes','note','location') or key.startswith('work.'))
                cell.border=Border(bottom=Side(style='hair',color='D7E6E0'))
                if i<len(example.get(table,[])):
                    value=example[table][i]
                    for part in key.split('.'):
                        value=value.get(part) if isinstance(value,dict) else None
                    if isinstance(value,bool):
                        value='نعم' if value else 'لا'
                    if isinstance(value,list):
                        value=','.join(value)
                    cell.value=value
    with destination.open('xb') as file:
        book.save(file)
    book.close()

def cell_value(table,key,cell):
    value=cell.value
    if cell.data_type in ('f','e'):
        raise InputError('استخدم القيم فقط دون صيغ أو أخطاء من الجدول.')
    if value is None or value=='':
        return None
    kind,bounds=field_type(table,key)
    if key in ('active','published','done'):
        boolean={'نعم':True,'لا':False,'true':True,'false':False,'1':True,'0':False}
        text=str(value).lower().strip()
        if text in boolean:
            return boolean[text]
        raise InputError('اختر نعم أو لا.')
    if key in ('date','end','start') and isinstance(value,dt.date):
        if isinstance(value,dt.datetime) and value.time()!=dt.time():
            raise InputError('اكتب التاريخ فقط.')
        return value.strftime('%Y-%m-%d')
    if key=='time' and isinstance(value,dt.time):
        if value.microsecond or value.second:
            raise InputError('استخدم ساعات ودقائق فقط.')
        return value.strftime('%H:%M')
    if kind in ('whole','decimal'):
        if '%' in (cell.number_format or ''):
            raise InputError('اكتب النسبة كرقم من ٠ إلى ١٠٠ دون تنسيق النسبة المئوية.')
        text=str(value).strip().replace('٫','.')
        if re.fullmatch(r'\d+(?:\.\d+)?',text) and len(text)<25:
            n=float(text)
            if bounds[0]<=n<=bounds[1] and (kind=='decimal' or n.is_integer()):
                return int(n) if n.is_integer() else n
        raise InputError('راجع النطاق العددي المسموح.')
    if not isinstance(value,str):
        raise InputError('استخدم صيغة النص حتى لا تضيع الأصفار أو تتغير المعرفات.')
    value=value.strip()
    if kind=='list' and value not in bounds.split(','):
        raise InputError('اختر قيمة من القائمة.')
    if key=='studentIds':
        return [item.strip() for item in re.split('[,،]',value)]
    return value or None

def payload(source:Path):
    if source.suffix.lower()!='.xlsx' or source.stat().st_size>64*1024*1024:
        raise InputError('اختر مصنف xlsx بحجم لا يتجاوز ٦٤ ميجابايت.')
    with ZipFile(source) as archive:
        if sum(x.file_size for x in archive.infolist())>256*1024*1024:
            raise InputError('حجم بيانات المصنف بعد فك الضغط أكبر من المسموح.')
    book=load_workbook(source,read_only=True,data_only=False,keep_links=False)
    try:
        titles=[GUIDE]+[meta[0] for meta in TABLES.values()]
        if set(book.sheetnames)!=set(titles) or book[GUIDE]['A3'].value!=VERSION:
            raise InputError('تأكد من أن أسماء الأوراق وإصدار القالب لم تتغيّر.')
        result={'format':VERSION}
        refs={}
        for table,(title,_,columns) in TABLES.items():
            keys=columns.split()
            result[table]=[]
            sheet=book[title]
            if sheet.max_row is None or sheet.max_row>LIMIT+5 or sheet.max_column!=len(keys):
                raise InputError(title+' · راجع عدد الصفوف والأعمدة.')
            if [cell.value for cell in sheet[5]]!=keys:
                raise InputError(title+' · ارجع لعناوين الأعمدة الأصلية في الصف الخامس.')
            for index,cells in enumerate(sheet.iter_rows(min_row=FIRST),FIRST):
                if all(c.value is None or c.value=='' for c in cells):
                    continue
                data={}
                for key,cell in zip(keys,cells):
                    try:
                        value=cell_value(table,key,cell)
                    except InputError as error:
                        raise InputError(f'{title} · {cell.coordinate} · {NAMES[key]} · {error}') from None
                    if value is None:
                        if key in DEFAULT_EMPTY:
                            value=''
                        else:
                            continue
                    if '.' in key:
                        parent,part=key.split('.')
                        data.setdefault(parent,{})[part]=value
                    else:
                        data[key]=value
                result[table].append(data)
                refs[f'{table}[{len(result[table])}]']=f'{title} · الصف {index}'
        return result,refs
    finally:
        book.close()

def check_file(source:Path,destination=None):
    data,refs=payload(source)
    cmd=['node','--import','tsx','server/import.ts','-']
    if destination is not None:
        if not destination.is_absolute():
            raise InputError('اكتب المسار الكامل لملف قاعدة جديد بامتداد sqlite.')
        cmd+=['--create',str(destination)]
    proc=subprocess.run(cmd,cwd=ROOT,input=json.dumps(data,ensure_ascii=False,allow_nan=False).encode('utf-8'),
                        capture_output=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if proc.returncode!=0:
        message=proc.stderr.decode('utf-8',errors='replace').strip()
        record=re.match(r'^([A-Za-z]+)\[(\d+)\]',message)
        if record and record[0] in refs:
            table=record[1]
            where=refs[record[0]]
            other=re.search(r'overlaps row (\d+)',message)
            if other:
                target=refs.get(f'{table}[{other[1]}]','')
                raise InputError(f'{where} · تعارض مع {target}.')
            raise InputError(where+' · '+message[record.end():].strip())
        if message.startswith(('Destination exists.', 'Database side files exist.', 'Include staff and students',
                               'Choose a new absolute', 'Maximum input size')):
            raise InputError(message)
        raise InputError('تعذر الفحص. راجع تثبيت Node وملفات المشروع ومجلد الإخراج.')
    return json.loads(proc.stdout)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    action=parser.add_subparsers(dest='action',required=True)
    create=action.add_parser('template')
    create.add_argument('file',type=Path)
    create.add_argument('--example',action='store_true')
    verify=action.add_parser('check')
    verify.add_argument('file',type=Path)
    verify.add_argument('--create',type=Path,metavar='NEW_ABSOLUTE_PATH.sqlite')
    args=parser.parse_args()
    if args.action=='template':
        template(args.file,args.example)
        print('تم إنشاء المصنف.')
        return
    report=check_file(args.file,args.create)
    print('تم إنشاء قاعدة مستقلة.' if args.create else 'نجح الفحص دون إنشاء قاعدة على القرص.')
    for key,count in report['counts'].items():
        print(TABLES[key][0],count)
    print('حسابات دخول',report['accounts'])

if __name__=='__main__':
    for stream in (sys.stdout,sys.stderr):
        if hasattr(stream,'reconfigure'):
            stream.reconfigure(encoding='utf-8')
    try:
        main()
    except InputError as error:
        print(error,file=sys.stderr)
        sys.exit(1)
    except FileExistsError:
        print('الملف موجود بالفعل. اختر اسمًا جديدًا.',file=sys.stderr)
        sys.exit(1)
    except Exception:
        print('تعذر قراءة المصنّف أو حفظ الملف. راجع صيغة الملف والصلاحيات والتثبيت المحلي.',file=sys.stderr)
        sys.exit(1)
