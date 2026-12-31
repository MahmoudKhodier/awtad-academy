import { clockAt } from '../src/core/time.ts'
import type { Academy, Actor, Entry } from '../src/core/types.ts'
import type { UsageRow, UsageSnapshot } from '../src/insights/client.ts'
import { activeOffice } from '../src/office/rules.ts'
import { canEditLog, dailyProblem, minutesProblem, visibleLog } from '../src/insights/minutes.ts'
import { allow, check } from './errors.ts'
import type { Store } from './store.ts'

export function canRead(actor:Actor, entry:Entry, data:Academy) {
  return activeOffice(data,actor) && visibleLog(actor,entry)
}

export function authorize(actor:Actor, entry:Entry, old:Entry|undefined, before:Academy, after:Academy) {
  allow(activeOffice(before,actor) && canEditLog(actor,entry))
  allow(!old || (canEditLog(actor,old) && entry.fields.branch === old.fields.branch))
  allow(after.people.some(person => person.id === entry.staffId && person.active &&
    (person.role === 'coordinator' || person.role === 'manager')))
  check(!minutesProblem(entry.fields) && !dailyProblem(after,entry), 'Check this work log and the daily total.')
}

// Restrict joins to current enabled guardian relationships. A successful login
// before a sibling was linked is not evidence of a login after that link.
// The staff approval audit names the reviewer. Use its matching approved ticket
// to recover the guardian instead of attributing the link to the staff member.
const usageQuery = `
WITH links AS (
  SELECT actor AS account, target AS child, seq
    FROM audit WHERE collection='students' AND action IN ('admin.link','guardian.link.verified')
  UNION ALL
  SELECT family.target, a.target, a.seq
    FROM audit a JOIN audit family ON family.seq=a.seq+1 AND family.action='accounts.link' AND family.collection='accounts'
    WHERE a.collection='students' AND a.action='accounts.link'
  UNION ALL
  SELECT json_extract(r.value,'$.submittedBy'), a.target, a.seq
    FROM audit a JOIN audit approval ON approval.revision=a.revision AND approval.actor=a.actor
    JOIN records r ON r.collection='tickets' AND r.id=approval.target
    WHERE a.collection='students' AND a.action='guardian.link' AND approval.action='ticket.approved'
      AND approval.collection='tickets' AND json_extract(r.value,'$.kind')='link'
      AND json_extract(r.value,'$.status')='approved' AND json_extract(r.value,'$.linkedStudentId')=a.target
), linked AS (
  SELECT account,child,MAX(seq) AS seq FROM links GROUP BY account,child
), unnamed AS (
  -- Version 1.1.0 did not record which family an office link was for. Count sign-ins after it only.
  SELECT a.target AS child,MAX(a.seq) AS seq FROM audit a LEFT JOIN audit family ON family.seq=a.seq+1 AND
      family.action='accounts.link' AND family.collection='accounts'
    WHERE a.collection='students' AND a.action='accounts.link' AND family.seq IS NULL GROUP BY a.target
), disabled AS (
  SELECT target,MAX(seq) AS seq FROM audit
    WHERE action IN ('admin.disable','accounts.disable') AND collection='accounts' GROUP BY target
), restored AS (
  SELECT d.target,MIN(a.seq) AS seq FROM disabled d JOIN audit a ON a.target=d.target AND a.seq>d.seq
    WHERE a.action IN ('admin.enable','accounts.enable') AND a.collection='accounts' GROUP BY d.target
), logged AS (
  SELECT actor,MAX(seq) AS seq FROM audit WHERE action IN ('login','google.login','email.login','activate') GROUP BY actor
)
SELECT g.student_id, activation.time AS activated, signin.time AS signed
  FROM guardians g JOIN accounts ac ON ac.id=g.account_id AND ac.role='parent' AND ac.enabled=1
  LEFT JOIN linked l ON l.account=g.account_id AND l.child=g.student_id
  LEFT JOIN unnamed u ON u.child=g.student_id
  LEFT JOIN restored r ON r.target=g.account_id
  LEFT JOIN audit activation ON activation.seq=CASE WHEN COALESCE(l.seq,u.seq) IS NOT NULL
    THEN MAX(COALESCE(l.seq,0),COALESCE(u.seq,0),COALESCE(r.seq,0)) END
  LEFT JOIN logged h ON h.actor=g.account_id AND h.seq>activation.seq
  LEFT JOIN audit signin ON signin.seq=h.seq
`

function cairoDay(value:unknown) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return
  return clockAt(new Date(value)).date
}

// Called in the same read transaction as authorizedSession. No account ids,
// login codes, device details, contact details or raw timestamps are returned.
export function readInsights(store:Store, {actor,data}:{actor:Actor;data:Academy}, now=new Date()):UsageSnapshot {
  allow(actor.role === 'manager' && activeOffice(data,actor))
  const asOf = clockAt(now).date
  const students = new Map<string,UsageRow>(data.students.map(s => [s.id,{studentId:s.id,state:'unlinked'}]))
  for (const row of store.db.prepare(usageQuery).iterate()) {
    const item = students.get(String(row.student_id))
    if (!item) continue
    const activation = cairoDay(row.activated)
    const login = cairoDay(row.signed)
    // Multiple guardians can be linked. Report the earliest known start of
    // current access. One unknown link suppresses the welcome draft entirely.
    if (activation && activation <= asOf) {
      if (item.state === 'unlinked' || (item.activatedOn && activation < item.activatedOn))
        item.activatedOn = activation
      if (login && login >= activation && login <= asOf && (!item.lastLoginOn || login > item.lastLoginOn))
        item.lastLoginOn = login
    } else delete item.activatedOn
    item.state = item.lastLoginOn ? 'signedIn' : item.activatedOn ? 'waiting' : 'unknown'
  }
  return {revision:data.revision,asOf,students:[...students.values()]}
}
