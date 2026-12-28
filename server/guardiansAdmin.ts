import { clockAt } from '../src/core/time.ts'
import { ApiError, check } from './errors.ts'
import { cancelInvite, inviteSibling } from './guardiansInvites.ts'
import { databasePath, Store } from './store.ts'
import { id } from './validation.ts'

const usage = `After independently verifying guardianship, use one of
  guardiansAdmin.ts invite PARENT_ID CURRENT_STUDENT_ID SIBLING_ID
  guardiansAdmin.ts cancel PARENT_ID SIBLING_ID
No email is sent. Do not supply names, addresses or verification codes.`

function main([action, ...args]: string[]) {
  check(args.every(id) && ((action === 'invite' && args.length === 3) ||
    (action === 'cancel' && args.length === 2)), usage)
  const store = new Store(databasePath())
  try {
    if (action === 'cancel') {
      cancelInvite(store, args[0], args[1])
      console.log('Invitation cancelled.')
    } else {
      const until = clockAt(new Date(inviteSibling(store, args[0], args[1], args[2])))
      console.log('Invitation ready until', until.date, until.time, 'Cairo. The guardian can now request a code in Family.')
    }
  } finally {
    store.close()
  }
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof ApiError ? error.message : 'Could not update invitation. Check the database and account details.')
  process.exitCode = 1
}
