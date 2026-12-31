import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate'

/** Plain cell text by sheet. Rows keep their Excel numbers, so row 7 is rows[6]. */
export type Sheet = {name:string; rows:string[][]}
export class SheetError extends Error {
  readonly reason:'format'|'size'|'locked'|'quote'
  constructor(reason:'format'|'size'|'locked'|'quote') {super(reason); this.reason = reason}
}
const maxFile = 8*1024*1024, maxPart = 48*1024*1024
const maxRows = 5000, maxColumns = 60

const entities:Record<string,string> = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}
function text(xml:string) {
  return xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[0-9a-f]+|#\d+|\w+);/gi,(all,raw:string|undefined,code:string|undefined) => {
    if (raw!==undefined) return raw
    if (!code) return all
    if (code[0]!=='#') return entities[code] ?? all
    const point = /^#x/i.test(code) ? parseInt(code.slice(2),16) : Number(code.slice(1))
    return point>0 && point<=0x10ffff ? String.fromCodePoint(point) : ''
  }).replace(/_x([0-9a-f]{4})_/gi,(_,code:string) => String.fromCharCode(parseInt(code,16)))
}
const attribute = (tag:string,name:string) => {
  const value = new RegExp('(?:^|\\s)'+name+'\\s*=\\s*("([^"]*)"|\'([^\']*)\')').exec(tag)
  return value ? text(value[2] ?? value[3] ?? '') : undefined
}
// Some exporters prefix every element, for example <x:row>.
const elements = (xml:string,name:string) =>
  xml.matchAll(new RegExp('<(?:\\w+:)?'+name+'(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?'+name+'>)','g'))
function strings(xml:string) {
  // Phonetic guides repeat the text and are not part of the cell.
  const visible = xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g,'')
  return Array.from(elements(visible,'t'),m => text(m[2] ?? '')).join('')
}

function dateStyles(xml:string|undefined) {
  if (!xml) return new Set<number>()
  const custom = new Map(Array.from(elements(xml,'numFmt'),m =>
    [Number(attribute(m[1] ?? '','numFmtId')),attribute(m[1] ?? '','formatCode') ?? '']))
  const isDate = (id:number) => {
    if (id>=14 && id<=17 || id===22 || id>=27 && id<=36 || id>=50 && id<=58) return true
    const code = custom.get(id)?.replace(/"[^"]*"|\\.|\[[^\]]*\]/g,'')
    return !!code && /[yd]/i.test(code)
  }
  const formats = Array.from(elements(xml,'cellXfs'))[0]?.[2] ?? ''
  return new Set(Array.from(formats.matchAll(/<(?:\w+:)?xf(\s[^>]*?)?\/?>/g)).flatMap((m,i) =>
    isDate(Number(attribute(m[1] ?? '','numFmtId'))) ? [i] : []))
}
function serialDay(value:number,from1904:boolean) {
  // Excel counts a 29 February 1900 that never existed, hence the 25569 offset.
  const day = new Date((Math.floor(value)+(from1904?1462:0)-25569)*86400000)
  return Number.isFinite(day.getTime()) ? day.toISOString().slice(0,10) : String(value)
}
function column(reference:string) {
  let index = 0
  for (const letter of /^[A-Z]+/.exec(reference)?.[0] ?? '') index = index*26+letter.charCodeAt(0)-64
  return index-1
}

export function readWorkbook(bytes:Uint8Array):Sheet[] {
  if (bytes.length>maxFile) throw new SheetError('size')
  // An encrypted workbook or an old .xls is an OLE file, not a ZIP.
  if (bytes[0]===0xd0 && bytes[1]===0xcf) throw new SheetError('locked')
  if (bytes[0]!==0x50 || bytes[1]!==0x4b) throw new SheetError('format')
  let total = 0
  let files:Record<string,Uint8Array>
  try {
    files = unzipSync(bytes,{filter:file => {
      if (!/^xl\/(?:workbook|sharedStrings|styles|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/i.test(file.name)) return false
      total += file.originalSize
      if (total>maxPart) throw new SheetError('size')
      return true
    }})
  } catch (error) {throw error instanceof SheetError ? error : new SheetError('format')}
  const part = (name:string) => {
    const key = Object.keys(files).find(k => k.toLowerCase()===name.toLowerCase())
    return key ? strFromU8(files[key]) : undefined
  }
  const book = part('xl/workbook.xml')
  if (!book) throw new SheetError('format')
  const targets = new Map(Array.from((part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<(?:\w+:)?Relationship(\s[^>]*?)\/?>/g),m =>
    [attribute(m[1],'Id'),(attribute(m[1],'Target') ?? '').replace(/^\/?(?:xl\/)?/,'xl/')]))
  const shared = Array.from(elements(part('xl/sharedStrings.xml') ?? '','si'),m => strings(m[2] ?? ''))
  const dates = dateStyles(part('xl/styles.xml'))
  const from1904 = /date1904\s*=\s*["'](?:1|true)/i.test(book)
  return Array.from(book.matchAll(/<(?:\w+:)?sheet(\s[^>]*?)\/?>/g)).flatMap(([,tag]) => {
    if (/hidden/i.test(attribute(tag,'state') ?? '')) return []
    const xml = part(targets.get(attribute(tag,'r:id') ?? attribute(tag,'\\w+:id')) ?? '')
    if (!xml) return []
    const rows:string[][] = []
    let next = 0
    for (const [,rowTag='',cells=''] of elements(xml,'row')) {
      const at = Number(attribute(rowTag,'r') ?? next+1)-1
      if (!Number.isInteger(at) || at<next) throw new SheetError('format')
      if (at>=maxRows) {
        if (/<(?:\w+:)?(?:v|t)[\s>]/.test(cells)) throw new SheetError('size')
        continue
      }
      next = at+1
      const row:string[] = []
      let position = 0
      for (const [,cellTag='',body=''] of elements(cells,'c')) {
        const reference = attribute(cellTag,'r')
        const index = reference ? column(reference) : position
        position = index+1
        if (index<0 || index>=maxColumns) continue
        const raw = text(Array.from(elements(body,'v'))[0]?.[2] ?? '')
        const type = attribute(cellTag,'t')
        const value = type==='s' ? shared[Number(raw)] ?? '' : type==='inlineStr' ? strings(body) :
          type==='b' ? (raw==='1'?'TRUE':'FALSE') :
          // A formula that was never calculated is a mistake to show, not an empty cell.
          !raw && type!=='e' && /<(?:\w+:)?f[\s>]/.test(body) ? '='+text(Array.from(elements(body,'f'))[0]?.[2] ?? '') : type==='str' || type==='e' || type==='d' || !raw ? raw :
          dates.has(Number(attribute(cellTag,'s'))) ? serialDay(Number(raw),from1904) : plain(raw)
        row[index] = value.trim()
      }
      rows[at] = Array.from(row,v => v ?? '')
    }
    return [{name:attribute(tag,'name') ?? '',rows:Array.from(rows,r => r ?? [])}]
  })
}
/** 1.001234567E9 is how some tools store the phone 1001234567. Also hide float noise. */
function plain(raw:string) {
  const value = Number(raw)
  if (!Number.isFinite(value)) return raw
  return Number.isInteger(value) ? BigInt(Math.round(value)).toString() : String(Number(value.toPrecision(15)))
}

/** Cells copied from Excel or Google Sheets arrive as tab separated text. */
export function readPasted(input:string):Sheet[] {
  if (input.length>maxFile) throw new SheetError('size')
  const source = input.replace(/^\ufeff/,'')
  const mark = source.includes('\t') ? '\t' : source.split('\n',1)[0].includes(';') ? ';' : ','
  const rows:string[][] = [[]]
  let cell = '', quoted = false
  const end = () => {rows[rows.length-1].push(cell.trim()); cell = ''}
  for (let i=0;i<source.length;i++) {
    const letter = source[i]
    if (quoted) {
      if (letter!=='"') cell += letter
      else if (source[i+1]==='"') {cell += '"'; i++}
      else quoted = false
    } else if (letter==='"' && !cell) quoted = true
    else if (letter===mark) end()
    else if (letter==='\n') {end(); rows.push([])}
    else if (letter!=='\r') cell += letter
  }
  // Everything after an unclosed quote would silently become one cell.
  if (quoted) throw new SheetError('quote')
  end()
  if (rows.length>maxRows) throw new SheetError('size')
  return [{name:'',rows}]
}

const escape = (value:string) => value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"]/g,s =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[s]!)
const letters = (index:number):string => (index>=26 ? letters(Math.floor(index/26)-1) : '')+String.fromCharCode(65+index%26)
export type NewSheet = {name:string; header:string[]; rows:string[][]; widths?:number[]; lists?:Record<number,string[]>}

/** Every cell is text, so a phone keeps its first zero and no value can run as a formula. */
export function writeWorkbook(sheets:NewSheet[]):Uint8Array {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const packages = 'http://schemas.openxmlformats.org/package/2006/'
  const files:Record<string,Uint8Array> = {}
  const add = (name:string,body:string) => {files[name] = strToU8(xml+body)}
  add('[Content_Types].xml',`<Types xmlns="${packages}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`+
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
    sheets.map((_,i) => `<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>')
  add('_rels/.rels',`<Relationships xmlns="${packages}relationships"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  add('xl/workbook.xml',`<workbook xmlns="${main}" xmlns:r="${relations}"><sheets>`+
    sheets.map((s,i) => `<sheet name="${escape(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')+'</sheets></workbook>')
  add('xl/_rels/workbook.xml.rels',`<Relationships xmlns="${packages}relationships">`+
    sheets.map((_,i) => `<Relationship Id="rId${i+1}" Type="${relations}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')+
    `<Relationship Id="rId${sheets.length+1}" Type="${relations}/styles" Target="styles.xml"/></Relationships>`)
  // Style 1 is a text cell, style 2 the header.
  add('xl/styles.xml',`<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="12"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>`+
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1957B8"/></patternFill></fill></fills>'+
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/>'+
    '<xf numFmtId="49" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>')
  sheets.forEach(({header,rows,widths,lists},i) => {
    const line = (values:string[],at:number,style:number) => `<row r="${at}"${style===2?' ht="34" customHeight="1"':''}>`+values.map((v,j) =>
      v ? `<c r="${letters(j)}${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>` : '').join('')+'</row>'
    const checks = Object.entries(lists ?? {})
    add(`xl/worksheets/sheet${i+1}.xml`,`<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`+
      header.map((_,j) => `<col min="${j+1}" max="${j+1}" width="${widths?.[j] ?? 20}" style="1" customWidth="1"/>`).join('')+'</cols><sheetData>'+
      line(header,1,2)+rows.map((r,j) => line(r,j+2,1)).join('')+'</sheetData>'+
      (checks.length ? `<dataValidations count="${checks.length}">`+checks.map(([j,options]) =>
        `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${letters(Number(j))}2:${letters(Number(j))}${maxRows}"><formula1>"${escape(options.join(','))}"</formula1></dataValidation>`).join('')+'</dataValidations>' : '')+'</worksheet>')
  })
  return zipSync(files,{level:6})
}
