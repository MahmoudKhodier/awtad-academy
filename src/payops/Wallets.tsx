import React, {useState} from 'react'
import type {Entry, T} from '../core/types'
import {Button, Card, Empty, Field, Row, Section, Stack, Choice} from '../ui'
import {Cancel, Detail, ListRow, Meta, personLabel, ReviewChanged, SaveError, stamp, useFinance, useRecord, useReview} from '../finance/common'
import {create, edit, pendingFirst} from '../finance/model'
import {networkName, networks, normalizeDestination, validDestination, type Network} from '../finance/transfer'
import {latestWallet, nextVersion} from './policy'

export function maskedDestination(value:string) {
  return value.includes('@') ? value.slice(0,1)+'•••@instapay' : '•••• '+value.slice(-4)
}

function WalletDetails({entry,reveal=false}:{entry:Entry;reveal?:boolean}) {
  const {t} = useFinance()
  const {network,destination,status} = entry.fields
  return <Stack gap={6}>
    <Detail title={networkName(network as Network,t)}>{reveal ? destination : maskedDestination(destination)}</Detail>
    <Meta>{walletStatus(status,t)} · {stamp(entry.updatedAt ?? entry.createdAt)}</Meta>
  </Stack>
}
function walletStatus(status:string,t:T) {
  return status==='verified' ? t('تحقّق المدير من الوجهة','Verified by management') :
    status==='rejected' ? t('تحتاج إلى تصحيح','Needs correction') : t('بانتظار تحقق المدير','Awaiting verification')
}

function MyWallet({close}:{close:()=>void}) {
  const {actor,t,data} = useFinance()
  const {id,busy,submit,error,setError,transition} = useRecord()
  const old = latestWallet(data.entries,actor.id)
  const [preview,review,changed] = useReview<Entry>()
  const [network,choose] = useState<Network|undefined>()
  const [value,type] = useState('')
  function check() {
    const destination = normalizeDestination(value)
    if (!network || !validDestination(network,destination)) return setError(t('اختر الطريقة وأدخل رقم محفظة مصريًا صحيحًا أو عنوان إنستا باي.',
      'Choose a method and enter an Egyptian mobile wallet number or an InstaPay address.'))
    if (old?.fields.status==='verified' && network===old.fields.network && destination===old.fields.destination)
      return setError(t('هذه الوجهة موثقة بالفعل.', 'This destination is already verified.'))
    transition(()=>{
      setError('')
      review(create(id,actor,'payWallet',{network,destination,status:'pending',version:nextVersion(old)},{staffId:actor.id}))
    })
  }
  return <Card>
    <Section title={t('طريقة استلام راتبي','Salary destination')}
      subtitle={t('يراها المدير وأنت فقط. لا تكتب رمز تحقق أو رقمًا سريًا.', 'Only you and management can see this. Never enter a PIN or code.')}/>
    {old && <WalletDetails entry={old}/>}
    {changed && <ReviewChanged/>}
    {preview ? <>
      <WalletDetails entry={preview} reveal/>
      <Meta>{t('تحلّ هذه الوجهة محلّ السابقة فورًا. لا تدخل كشف التحويلات حتى يراجعها المدير.',
        'This replaces the previous destination immediately. It stays off the transfer list until verified.')}</Meta>
      <Row wrap>
        <Button label={t('حفظ لمراجعة المدير','Save for manager review')} disabled={busy} onPress={async()=>{
          if (await submit(preview,t('حُفظت الوجهة للمراجعة','Destination saved for review'))) close()
        }}/>
        <Button label={t('تعديل','Edit')} variant="outline" onPress={()=>transition(()=>review())}/>
      </Row>
    </> : <>
      <Row wrap>{networks.map(n=><Choice key={n} selected={network===n} label={networkName(n,t)}
        onPress={()=>choose(n)}/>)}</Row>
      <Field label={network==='instapay' ? t('رقم الهاتف أو عنوان إنستا باي','Mobile or InstaPay address') :
        t('رقم محفظتك','Your wallet number')} value={value} onChangeText={type}
        keyboardType={network==='instapay' ? 'email-address' : 'phone-pad'} autoCapitalize="none"
        autoComplete="off" autoCorrect={false} maxLength={50} style={{writingDirection:'ltr',textAlign:'left'}}/>
      <Row wrap>
        <Button label={t('مراجعة الوجهة','Review destination')} onPress={check}/>
        <Cancel close={()=>transition(close)} dirty={!!value}/>
      </Row>
    </>}
    <SaveError text={error}/>
  </Card>
}

export function Wallets({close}:{close:()=>void}) {
  const {actor,t,data,lang} = useFinance()
  const {submit,busy,error,transition} = useRecord()
  const [preview,review,changed] = useReview<Entry>()
  if (actor.role!=='manager') return <MyWallet close={close}/>
  const rows = data.people.flatMap(p=>{
    const wallet = p.active && latestWallet(data.entries,p.id)
    return wallet ? [wallet] : []
  }).sort(pendingFirst)
  async function decide(status:'verified'|'rejected') {
    if (!preview) return
    const next = edit(preview,{...preview.fields,status,reviewerId:actor.id})
    if (await submit(next,walletStatus(status,t),preview)) review()
  }
  return <Card>
    <Section title={t('مراجعة المحافظ','Review wallets')}
      subtitle={t('تحقّق من هوية الموظف وملكية الوجهة معه قبل التوثيق.', 'Check identity and account ownership directly with the staff member before verifying.')}/>
    {changed && <ReviewChanged/>}
    {!rows.length && <Empty title={t('لم يسجّل أحد وجهة بعد','No destinations submitted yet')}/>}
    {rows.filter(e=>!preview || e.id===preview.id).map(e=><ListRow key={e.id} highlight={!!preview}>
      <Detail title={t('الموظف','Staff member')}>{personLabel(data.people.find(p=>p.id===e.staffId),lang)} · {e.staffId}</Detail>
      <WalletDetails entry={e} reveal={!!preview}/>
      {e.fields.status==='pending' && (preview ? <Row wrap>
        <Button label={t('تحقّقت من الملكية','I verified ownership')} onPress={()=>decide('verified')} disabled={busy}/>
        <Button label={t('إرجاع للتصحيح','Return for correction')} variant="outline" onPress={()=>decide('rejected')} disabled={busy}/>
      </Row> : <Button label={t('عرض للتحقق','Reveal for verification')} variant="outline"
        onPress={()=>transition(()=>review(e))}/>)}
    </ListRow>)}
    <SaveError text={error}/>
    <Button label={t('رجوع','Back')} variant="outline" disabled={busy} onPress={()=>transition(()=>preview ? review() : close())}/>
  </Card>
}