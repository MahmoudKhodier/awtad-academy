"""Local integration tests. All records and workbooks are synthetic."""
import datetime as dt
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from openpyxl import load_workbook
if __package__:
    from .workbook import FIRST, GUIDE, InputError, TABLES, check_file, payload, template
else:
    from workbook import FIRST, GUIDE, InputError, TABLES, check_file, payload, template

class WorkbookTest(unittest.TestCase):
    def setUp(self):
        base=TemporaryDirectory(prefix='awtad-workbook-')
        self.addCleanup(base.cleanup)
        self.folder=Path(base.name)
        self.file=self.folder/'example.xlsx'
        template(self.file,True)

    def edit(self,fn):
        book=load_workbook(self.file)
        try:
            fn(book)
            book.save(self.file)
        finally:
            book.close()

    def test_round_trip_and_first_setup(self):
        example=json.loads(Path(__file__).with_name('example.json').read_text(encoding='utf-8'))
        self.assertEqual(payload(self.file)[0],example)
        dry=check_file(self.file)
        self.assertEqual(dry['mode'],'check')
        self.assertEqual({p.name for p in self.folder.iterdir()},{self.file.name})
        destination=self.folder/'new.sqlite'
        self.assertEqual(check_file(self.file,destination)['mode'],'created')
        with self.assertRaises(InputError):
            check_file(self.file,destination)
        db=sqlite3.connect(destination)
        try:
            rows=db.execute("select value from records where collection='students' order by id").fetchall()
            self.assertEqual(json.loads(rows[0][0])['code'],'00071')
            self.assertEqual(len(rows),2)
            self.assertEqual(db.execute('select count(*) from accounts').fetchone()[0],0)
        finally:
            db.close()
        with self.assertRaises(FileExistsError):
            template(self.file)

    def test_no_formulas_or_rounded_identifiers(self):
        sheet=TABLES['students'][0]
        for value in ['=1+2',71]:
            self.edit(lambda w:w[sheet].cell(FIRST,4).__setattr__('value',value))
            with self.assertRaisesRegex(InputError,'D6'):
                check_file(self.file)

    def test_real_row_numbers_and_private_errors(self):
        def move_row(book):
            sheet=book[TABLES['students'][0]]
            for col,cell in enumerate(sheet[7],1):
                sheet.cell(13,col).value=cell.value
                cell.value=None
            sheet.cell(13,5).value='do-not-print'
        self.edit(move_row)
        with self.assertRaises(InputError) as caught:
            check_file(self.file)
        self.assertIn('13',str(caught.exception))
        self.assertNotIn('do-not-print',str(caught.exception))

    def test_dates_times_and_arabic_digits(self):
        def change(book):
            sheet=book[TABLES['lessons'][0]]
            sheet['E6']=dt.date(2026,11,4)
            sheet['F6']=dt.time(16,0)
            sheet['G6']='٤٥'
            sheet['C6']='pupil-01، pupil-02'
        self.edit(change)
        source=payload(self.file)[0]
        self.assertEqual(source['lessons'][0]['date'],'2026-11-04')
        self.assertEqual(source['lessons'][0]['time'],'16:00')
        self.assertEqual(source['lessons'][0]['duration'],45)
        self.assertEqual(source['lessons'][0]['studentIds'],['pupil-01','pupil-02'])

    def test_unknown_columns_percentages_and_changed_structure(self):
        def percentage(book):
            book[TABLES['evaluations'][0]]['H6'].number_format='0.00%'
        cases=[percentage,lambda w:w[GUIDE].__setitem__('A3','older-format'),
               lambda w:w[TABLES['people'][0]].__setitem__('G5','password'),
               lambda w:w[TABLES['plan'][0]].__setitem__('B5','anotherId')]
        for i,fn in enumerate(cases):
            self.file=self.folder/f'changed-{i}.xlsx'
            template(self.file,True)
            self.edit(fn)
            with self.assertRaises(InputError):
                payload(self.file)

    def test_blank_template_has_no_student_data(self):
        path=self.folder/'blank.xlsx'
        template(path)
        src,_=payload(path)
        self.assertTrue(all(not src[key] for key in TABLES))
        with self.assertRaises(InputError):
            check_file(path)

if __name__=='__main__':
    unittest.main()
