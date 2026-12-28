import React, {useState} from 'react'
import {Plus} from 'lucide-react-native'
import type {Entry} from '../core/types'
import {Button, Card, Choice, Empty, Field, Row, Section, Stack, Tag, Txt} from '../ui'
import {Cancel, ListRow, Meta, SaveError, useFinance, useRecord} from './common'
import {create, edit, optional} from './model'
import {validText} from './policy'
import {formats, formatLabel, isNetwork, networkName, networks, normalizeDestination, validDestination,
  validTransferSettings, type Network} from './transfer'

function Destination({method}:{method:Entry}) {
  const {t} = useFinance()
  const f = method.fields
  if (!isNetwork(f.network) || !validTransferSettings(f)) return null
  return <Stack gap={4}>
    <Meta>{networkName(f.network,t)} · EGP</Meta>
    <Txt weight="bold" selectable style={{writingDirection:'ltr'}}>{f.destination}</Txt>
  </Stack>
}

export function AvailableMethods({prepareTransfer,allowNetworks=true}:{prepareTransfer?:(method:Entry)=>void; allowNetworks?:boolean}) {
  const {data,t} = useFinance()
  const methods = data.entries.filter(e=>e.kind==='paymentMethod' && e.fields.active==='1' && (allowNetworks || !e.fields.network))
  if (!methods.length) return null
  return <Card>
    <Section title={t('طرق الدفع','Payment methods')}/>
    {methods.map(m=><ListRow key={m.id}>
      <Txt weight="medium">{m.fields.name}</Txt>
      <Destination method={m}/>
      {!!m.fields.instructions && <Meta>{m.fields.instructions}</Meta>}
      {prepareTransfer && isNetwork(m.fields.network) && validTransferSettings(m.fields) &&
        <Button compact variant="outline" label={t('تجهيز التحويل','Prepare transfer')+' · '+m.fields.name} onPress={()=>prepareTransfer(m)}/>}
    </ListRow>)}
  </Card>
}

function MethodForm({old,close}: {old?:Entry; close:()=>void}) {
  const {actor,t} = useFinance()
  const {id,error,setError,submit,busy,transition} = useRecord()
  const [name,setName] = useState(old?.fields.name ?? '')
  const [instructions,setInstructions] = useState(old?.fields.instructions ?? '')
  const [active,setActive] = useState(old?.fields.active!=='0')
  const [network,setNetwork] = useState<Network|undefined>(old?.fields.network && isNetwork(old.fields.network) ? old.fields.network : undefined)
  const [destination,setDestination] = useState(old?.fields.destination ?? '')
  const [format,setFormat] = useState(old?.fields.dialFormat ?? '')
  function chooseNetwork(value?:Network) {
    if (value===network) return
    setNetwork(value)
    setFormat('')
    setDestination('')
    setError('')
    if (!name.trim() || network && (name===networkName(network,ar=>ar) || name===networkName(network,(_,en)=>en)))
      setName(value ? networkName(value,t) : '')
  }
  const dirty = network!==old?.fields.network || destination!==(old?.fields.destination ?? '') || format!==(old?.fields.dialFormat ?? '') ||
    name!==(old?.fields.name ?? '') || instructions!==(old?.fields.instructions ?? '') || active!==(old?.fields.active!=='0')
  async function save() {
    if (!validText(name.trim(),60) || (instructions.trim() && !validText(instructions.trim(),300)))
      return setError(t('اكتب اسمًا واضحًا دون روابط أو أرقام حسابات.', 'Enter a clear name without links or account numbers.'))
    const target = normalizeDestination(destination)
    if (network && !validDestination(network,target)) return setError(network==='instapay' ?
      t('اكتب عنوانًا ينتهي بـ ‎@instapay أو رقم محمول مصري.', 'Enter an address ending in @instapay or an Egyptian mobile number.') :
      t('اكتب رقم محفظة مصريًا من ١١ رقمًا.', 'Enter an 11-digit Egyptian wallet number.'))
    const fields:Entry['fields'] = {name:name.trim(),active:active?'1':'0',...optional('instructions',instructions),
      ...(network && {network,destination:target,...optional('dialFormat',format)})}
    if (!validTransferSettings(fields)) return setError(t('اكتب تعليمات قصيرة بدون أكواد أو أرقام أو عناوين إضافية.',
      'Use short instructions without codes, numbers or extra addresses.'))
    const next = old ? edit(old,fields) : create(id,actor,'paymentMethod',fields)
    if (await submit(next,t('حُفظت طريقة الدفع','Payment method saved'),old)) close()
  }
  return <Card>
    <Section title={old?t('تعديل طريقة الدفع','Edit payment method'):t('إضافة طريقة دفع','New payment method')}
      subtitle={t('تظهر وجهة الأكاديمية للمسجلين. لا تُدخل بيانات شخصية أو أرقامًا سرية.',
        'Signed-in users see the academy destination. Leave out personal data and secrets.')}/>
    <Row wrap>
      <Choice label={t('طريقة أخرى','Other method')} selected={!network} onPress={()=>chooseNetwork()}/>
      {networks.map(n=><Choice key={n} label={networkName(n,t)} selected={network===n} onPress={()=>chooseNetwork(n)}/>)}
    </Row>
    {network && <Stack gap={8}>
      <Field label={network==='instapay' ? t('عنوان إنستا باي أو رقم المحمول','InstaPay address or mobile number') :
        t('رقم محفظة الأكاديمية','Academy wallet number')} value={destination} maxLength={55} autoCapitalize="none"
        keyboardType={network==='instapay'?'email-address':'phone-pad'} autoComplete="off" autoCorrect={false}
        onChangeText={setDestination}/>
      {network!=='instapay' && <>
        <Meta>{t('اختر الكود بعد مراجعته مع الشبكة. يمكن إيقافه في أي وقت.',
          'Choose a code after checking it with the operator. You can disable it anytime.')}</Meta>
        <Row wrap>{['',...formats(network)].map(value=><Choice key={value} label={formatLabel(network,value,t)}
          selected={format===value} onPress={()=>setFormat(value)}/>)}</Row>
      </>}
    </Stack>}
    <Field label={t('اسم الطريقة','Method name')} value={name} maxLength={60} onChangeText={setName}/>
    <Field label={t('تعليمات عامة (اختياري)','General instructions (optional)')} value={instructions} maxLength={300}
      onChangeText={setInstructions}/>
    {old && <Row wrap>
      <Choice label={t('متاحة','Active')} selected={active} onPress={()=>setActive(true)}/>
      <Choice label={t('موقوفة','Inactive')} selected={!active} onPress={()=>setActive(false)}/>
    </Row>}
    <SaveError text={error}/>
    <Row wrap>
      <Button label={t('حفظ الطريقة','Save method')} onPress={save} disabled={busy}/>
      <Cancel dirty={dirty} close={()=>transition(close)}/>
    </Row>
  </Card>
}

export function Methods({close}: {close:()=>void}) {
  const {data,t} = useFinance()
  const [editing,setEditing] = useState<Entry | 'new'>()
  const rows = data.entries.filter(e=>e.kind==='paymentMethod')
  if (editing) return <MethodForm old={editing==='new'?undefined:editing} close={()=>setEditing(undefined)}/>
  return <Card>
    <Section title={t('طرق الدفع','Payment methods')} subtitle={t('تظهر الطرق المتاحة للأسر عند تسجيل الإيصال.',
      'Families can choose active methods when recording receipts.')}/>
    <Row wrap>
      <Button icon={Plus} label={t('إضافة طريقة دفع','New payment method')} onPress={()=>setEditing('new')}/>
      <Button label={t('العودة للمالية','Back to finance')} variant="outline" onPress={close}/>
    </Row>
    {!rows.length && <Empty title={t('لم تُضف طرق دفع بعد','No payment methods yet')}/>}
    {rows.map(e=><ListRow key={e.id}>
      <Row wrap style={{justifyContent:'space-between'}}>
        <Txt weight="bold">{e.fields.name}</Txt>
        {e.fields.active==='1'?<Tag label={t('متاحة','Active')}/>:<Tag label={t('موقوفة','Inactive')} tone="gray"/>}
        <Button compact label={t('تعديل الطريقة','Edit method')} variant="outline" onPress={()=>setEditing(e)}/>
      </Row>
      <Destination method={e}/>
      {!!e.fields.instructions && <Meta>{e.fields.instructions}</Meta>}
    </ListRow>)}
  </Card>
}
