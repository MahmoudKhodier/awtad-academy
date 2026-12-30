import { createInterface } from 'node:readline/promises'
import { isAbsolute } from 'node:path'
import { backupSchool, inspectBackup } from './backup.ts'
import { Writable } from 'node:stream'
import { linkGuardian, provision, resetPassword, setEnabled, unlink } from './auth.ts'
import { issueInvite, startManager } from './accounts.ts'
import { groupCode } from '../src/onboarding/activation.ts'
import { phoneKey } from '../src/onboarding/columns.ts'
import { ApiError, check } from './errors.ts'
import { setGuardianEmail } from './email.ts'
import { databasePath, Store } from './store.ts'
import { id, loginRole } from './validation.ts'

const usage = `Usage:
  admin.ts start "Manager name" PHONE_OR_CODE
  admin.ts invite ID
  admin.ts provision ROLE ID CODE "Display name" [STUDENT_ID ...]
  admin.ts password ID
  admin.ts enable ID
  admin.ts disable ID
  admin.ts link PARENT_ID STUDENT_ID
  admin.ts unlink PARENT_ID STUDENT_ID
  admin.ts email PARENT_ID
  admin.ts remove-email PARENT_ID
  admin.ts backup NEW_ABSOLUTE_PATH
  admin.ts verify-backup BACKUP_ABSOLUTE_PATH
start creates a new school or adds a manager to one. start and invite print a one-time activation code.
The manager then adds everyone else inside the app.
Passwords and verified guardian addresses come from a hidden prompt or a single line on stdin.`

async function hiddenInput(label = 'password'): Promise<string> {
  if (!process.stdin.isTTY) {
    let line = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) {
      line += chunk
      check(line.length <= 258, 'Input too long.')
    }
    return line.replace(/\r?\n$/, '')
  }
  const sink = new Writable({write(_chunk, _enc, done) { done() }})
  const input = createInterface({input: process.stdin, terminal: true, output: sink, historySize: 0})
  input.on('SIGINT', () => input.close())
  try {
    process.stderr.write('Enter ' + label + ' (hidden): ')
    const first = await input.question('')
    process.stderr.write('\nRepeat ' + label + ' (hidden): ')
    check(first === await input.question(''), 'Entries differ.')
    return first
  } finally {
    process.stderr.write('\n')
    input.close()
  }
}

function showInvite({login, secret, expires}: {login: string, secret: string, expires: string}) {
  console.log('Sign-in code: ' + login)
  console.log('Activation code: ' + groupCode(secret))
  console.log('Open Activate account in the app before ' + expires.slice(0, 10) + ' and choose a password.')
}

async function main([action, ...args]: string[]) {
  if (action === 'verify-backup') {
    check(args.length === 1 && isAbsolute(args[0]), usage)
    console.log('Backup checked.', JSON.stringify(inspectBackup(args[0])))
    return
  } else if (action === 'backup') {
    check(args.length === 1 && isAbsolute(args[0]), usage)
    const store = new Store(databasePath())
    try {
      const result = await backupSchool(store, args[0])
      console.log('Backup completed and checked.', JSON.stringify(result))
    } finally { store.close() }
    return
  } else if (action === 'start') {
    check(args.length === 2 && args.every(Boolean), usage)
    const store = new Store(databasePath(), {create:true})
    try { showInvite(startManager(store, args[0].trim(), phoneKey(args[1]) ?? args[1].trim())) } finally { store.close() }
    return
  } else if (action === 'invite') {
    check(args.length === 1 && id(args[0]), usage)
    const store = new Store(databasePath())
    try { showInvite(store.transaction(() => issueInvite(store, args[0], store.read(), null))) } finally { store.close() }
    return
  } else if (action === 'provision') {
    const [role, account, code, name, ...studentIds] = args
    check(loginRole(role) && account && code && name, usage)
    const path = databasePath()
    const secret = await hiddenInput()
    const store = new Store(path, {create:true})
    try {
      await provision(store, {role, id: account, code, name, studentIds}, secret)
    } finally { store.close() }
  } else {
    const [account, student] = args
    check(id(account) && (['link','unlink'].includes(action) ? id(student) && args.length === 2 : args.length === 1), usage)
    const store = new Store(databasePath())
    try {
      switch (action) {
        case 'password': await resetPassword(store, account, await hiddenInput()); break
        case 'email': setGuardianEmail(store, account, await hiddenInput('verified guardian address')); break
        case 'remove-email': setGuardianEmail(store, account); break
        case 'disable': case 'enable': setEnabled(store, account, action === 'enable'); break
        case 'unlink': unlink(store, account, student); break
        case 'link':
          store.transaction(() => {
            linkGuardian(store, account, student)
            store.bump()
            store.audit(account, 'admin.link', 'students', student)
          })
          break
        default: throw new ApiError(400, 'INVALID', usage)
      }
    } finally { store.close() }
  }
  console.log('Account operation completed.')
}

main(process.argv.slice(2)).catch(error => {
  const verifying = ['backup', 'verify-backup'].includes(process.argv[2])
  console.error(error instanceof ApiError ? error.message : verifying
    ? 'Backup operation failed. Check file access and the database. Do not use an incomplete copy.'
    : 'Account operation failed. Check database access and account details.')
  process.exitCode = 1
})
