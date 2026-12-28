import assert from 'node:assert/strict'
import test from 'node:test'
import {checkNative, pendingNative} from './state'

test('a fast startup download that is already running does not require a second restart', () => {
  const current = {updateId:'6c30c7c7-73F4-42e1-ab81-a1a3c314dd8f'}
  const sdk = {isUpdatePending:true, currentlyRunning:current,
    downloadedUpdate:{type:'new' as const,updateId:current.updateId.toUpperCase()}}
  assert.equal(pendingNative(sdk),undefined)
  assert.equal(pendingNative({...sdk, currentlyRunning:{}}),'ready')
  assert.equal(pendingNative({...sdk, currentlyRunning:{updateId:'different'}}),'ready')
  assert.equal(pendingNative({...sdk, downloadedUpdate:undefined}),'ready')
  assert.equal(pendingNative({...sdk, downloadedUpdate:{type:'rollback'}}),'rollback')
  assert.equal(pendingNative({...sdk, currentlyRunning:{isEmbeddedLaunch:true},
    downloadedUpdate:{type:'rollback'}}),undefined)
  assert.equal(pendingNative({...sdk, isUpdatePending:false, downloadedUpdate:{type:'rollback'}}),undefined)
})

const candidate = {isAvailable:true, isRollBackToEmbedded:false, manifest:{runtimeVersion:'compatible'}}
const client = {
  runtimeVersion:'compatible',
  async checkForUpdateAsync() { return candidate },
  async fetchUpdateAsync() { return {isNew:true, isRollBackToEmbedded:false} },
}

test('a compatible manual download is staged without restarting the session', async () => {
  let downloads = 0
  assert.equal(await checkNative({...client, async fetchUpdateAsync() {
    assert.equal(downloads, 1)
    return client.fetchUpdateAsync()
  }}, () => downloads++), 'ready')
  assert.equal(downloads, 1)
})

test('incompatible, missing, previously failed and absent updates are never fetched', async () => {
  const unused = async ():Promise<never> => { throw Error('Unexpected fetch') }
  const noop = () => assert.fail('Unexpected download')
  assert.equal(await checkNative({...client, runtimeVersion:null, checkForUpdateAsync:unused}, noop), 'rejected')
  for (const manifest of [undefined, {}, {runtimeVersion:'incompatible'}]) {
    assert.equal(await checkNative({...client, fetchUpdateAsync:unused,
      async checkForUpdateAsync() { return {...candidate,manifest} },
    }, noop), 'rejected')
  }
  for (const reason of ['updatePreviouslyFailed','rollbackNoEmbeddedConfiguration','noUpdateAvailableOnServer']) {
    assert.equal(await checkNative({...client, fetchUpdateAsync:unused,
      async checkForUpdateAsync() { return {isAvailable:false,isRollBackToEmbedded:false,reason} },
    }, noop), reason === 'noUpdateAvailableOnServer' ? 'current' : 'rejected')
  }
})

test('Expo rollback directives are fetched even when no new manifest exists', async () => {
  let downloads = 0
  const rollback = {...client,
    async checkForUpdateAsync() { return {isAvailable:false,isRollBackToEmbedded:true} },
    async fetchUpdateAsync() { return {isNew:false,isRollBackToEmbedded:true} },
  }
  assert.equal(await checkNative(rollback, () => downloads++), 'rollback')
  assert.equal(await checkNative({...rollback,isEmbeddedLaunch:true}, () => downloads++), 'current')
  assert.equal(downloads, 2)
})

test('offline checks and failed or interrupted downloads return safe errors', async () => {
  const broken = async ():Promise<never> => { throw Error('private exception detail') }
  const full=async()=>{throw Object.assign(new Error('private path'),{code:'ENOSPC'})}
  assert.equal(await checkNative({...client, fetchUpdateAsync:full}, () => {}), 'storage')
  assert.equal(await checkNative({...client, checkForUpdateAsync:broken}, () => {}), 'failed')
  assert.equal(await checkNative({...client, fetchUpdateAsync:broken}, () => {}), 'failed')
  assert.equal(await checkNative({...client, async fetchUpdateAsync() {
    return {isNew:false,isRollBackToEmbedded:false}
  }}, () => {}), 'failed')
})
