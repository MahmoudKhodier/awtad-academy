import { existsSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { check } from '../../server/errors.ts'
import { privateText } from '../../server/gmailOAuth.ts'
import { listenForConsent, simulate, webClient } from './flow.ts'

async function main([mode,...args]: string[]) {
  if (mode === '--simulate' && !args.length) {
    await simulate()
    console.log('Offline simulation passed. No access to Google, files or mailboxes.')
    return
  }
  if (mode !== '--authorize' || args.length !== 3) {
    console.error('Choose --simulate or --authorize CLIENT_JSON SENDER_TXT NEW_PRIVATE_JSON. Use absolute paths.')
    process.exitCode = 1
    return
  }
  const [input,address,output] = args
  check(isAbsolute(output) && !existsSync(output))
  const client = webClient(JSON.parse(privateText(input)))
  const session = await listenForConsent(client, privateText(address), value => {
    writeFileSync(output, JSON.stringify(value) + '\n', {flag:'wx',mode:0o600})
  }, fetch)
  console.log('Open ' + session.start + ' on this computer within five minutes.')
  console.log('Select the designated Academy mailbox and approve only Gmail sending. No message will be sent.')
  check(await session.finished)
  console.log('Private credentials saved. No message sent. Protect the file and close the browser tab.')
}

main(process.argv.slice(2)).catch(() => {
  console.error('Consent failed. Check the private paths, web client, local redirect, available port and consent settings.')
  process.exitCode = 1
})
