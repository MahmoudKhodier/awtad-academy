import { randomUUID } from 'node:crypto'
import { uniqueStudentByCode } from '../src/core/codes.ts'
import type { Academy } from '../src/core/types.ts'
import { mailbox } from '../src/guardians/client.ts'
import { canonical } from './auth.ts'
import { guardianAddress } from './email.ts'
import { check } from './errors.ts'
import type { Store } from './store.ts'
import { id, loginCode } from './validation.ts'

export function trustedAddress(store: Store, account: string) {
  const row = store.db.prepare(`SELECT m.address FROM guardian_emails m JOIN accounts a ON a.id=m.account_id
    WHERE m.account_id=? AND a.role='parent' AND a.enabled=1`).get(account)
  const address = mailbox(row?.address)
  if (address && address === row?.address && guardianAddress(address) === address) return address
}

// Local office operation only. Never expose this function through the parent endpoint.
// Office staff have independently verified the relationship and checked the IDs.
export function inviteSibling(store: Store, account: string, anchor: string, student: string, now = Date.now()) {
  check(id(account) && id(anchor) && id(student) && anchor !== student, 'Check account and student IDs.')
  return store.transaction(() => {
    const academy = store.read()
    check(trustedAddress(store, account), 'An enabled guardian with a verified sign-in email is required.')
    check(store.isLinked(account, anchor) && academy.students.some(s => s.id === anchor),
      'Check the existing student and guardian relationship.')
    const target = academy.students.find(s => s.id === student)
    check(target && !store.isLinked(account, student), 'Check the sibling ID and existing relationships.')
    const code = canonical(target.code)
    check(loginCode(code) && uniqueStudentByCode(academy.students, code)?.id === student, 'A unique student code is required.')
    const expires = now + 24 * 60 * 60 * 1000
    // Reissuing cancels any proof in progress for the previous invitation.
    store.db.prepare('DELETE FROM guardian_invites WHERE expires<=? OR (account_id=? AND student_id=?)')
      .run(now, account, student)
    store.db.prepare(`INSERT INTO guardian_invites (id,account_id,anchor_id,student_id,student_code,expires)
      VALUES (?,?,?,?,?,?)`).run(randomUUID(), account, anchor, student, code, expires)
    store.audit(account, 'admin.guardian.invite', 'students', student)
    return expires
  })
}

export function cancelInvite(store: Store, account: string, student: string) {
  check(id(account) && id(student), 'Check account and student IDs.')
  store.transaction(() => {
    check(store.db.prepare('DELETE FROM guardian_invites WHERE account_id=? AND student_id=?')
      .run(account, student).changes, 'No such invitation.')
    store.audit(account, 'admin.guardian.cancel', 'students', student)
  })
}

// Look up only the signed-in family's invitations. A student record, its
// contact address, a registration or an open office ticket is never authority.
export function invitation(store: Store, academy: Academy, account: string, now: number, code?: string) {
  const rows = store.db.prepare(`SELECT i.id,i.anchor_id,i.student_id,i.student_code,i.expires
    FROM guardian_invites i JOIN guardians g ON g.account_id=i.account_id AND g.student_id=i.anchor_id
    WHERE i.account_id=? AND i.expires>?`)
    .all(account, now)
  const key = code === undefined ? undefined : canonical(code)
  for (const row of rows) {
    // Existing invitations may predate digit normalization.
    if (key !== undefined && canonical(String(row.student_code)) !== key) continue
    if (!academy.students.some(s => s.id === row.anchor_id) || store.isLinked(account, String(row.student_id))) continue
    const student = uniqueStudentByCode(academy.students, String(row.student_code))
    if (student && student.id === row.student_id) {
      return {id: String(row.id), student: student.id, expires: Number(row.expires)}
    }
  }
}
