const test = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {join,resolve} = require('node:path')
const {mkdirSync, mkdtempDisposableSync, writeFileSync} = require('node:fs')
const {spawnSync} = require('node:child_process')
const {expo} = require('../../app.json')
const {build} = require('../../eas.json')
const configure = require('../../app.config.js')

const root = resolve(__dirname, '../..')
const release = {
  AWTAD_OTA_CHANNEL:'production', EAS_BUILD_PROFILE:'production',
  AWTAD_EAS_PROJECT_ID:randomUUID(), EXPO_PUBLIC_AWTAD_API:'https://school.invalid',
}
const keys = [...Object.keys(release), 'AWTAD_GOOGLE_SERVICES_JSON', 'EAS_BUILD']
function env(input) {
  const next = {...process.env, CI:'1', EXPO_NO_DOTENV:'1', EXPO_OFFLINE:'1', EXPO_NO_TELEMETRY:'1'}
  for (const key of keys) delete next[key]
  return {...next, ...input}
}
function config(input, overrides) {
  const previous = process.env
  try {
    process.env = env(input)
    return configure({config:{...expo,...overrides}})
  } finally { process.env = previous }
}
function inspect(input) {
  const result = spawnSync(process.execPath, ['node_modules/expo/bin/cli', 'config', '--type', 'introspect', '--json'],
    {cwd:root, env:env(input), encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024})
  assert.equal(result.status, 0, result.stderr)
  const mods = JSON.parse(result.stdout)._internal.modResults
  const app = mods.android.manifest.manifest.application[0]
  return {ios:mods.ios, app, android:Object.fromEntries(app['meta-data'].map(item =>
    [item.$['android:name'].replace(/^expo.modules.updates\./,''),item.$['android:value']]))}
}

test('embedded demo has no project, remote update URL or remote Android messaging', () => {
  const demo = config({})
  assert.equal(demo.updates.enabled,false)
  assert.ok(!demo.extra?.eas && !demo.android.googleServicesFile)
  const {app,android,ios} = inspect({})
  assert.equal(android.ENABLED,'false')
  assert.ok(!android.EXPO_UPDATE_URL && !ios.expoPlist.EXUpdatesURL && !ios.expoPlist.EXUpdatesEnabled)
  assert.ok(app.service.some(item => item.$['android:name'].endsWith('ExpoFirebaseMessagingService') &&
    item.$['tools:node'] === 'remove'))
})

test('EAS profiles require complete matching deployment settings and the fingerprint policy', () => {
  for (const channel of ['preview','production']) {
    const profile = build[channel]
    assert.equal(profile.channel, channel)
    assert.equal(profile.environment,channel)
    const app = config({...release,...profile.env,EAS_BUILD_PROFILE:channel})
    assert.equal(app.updates.requestHeaders['expo-channel-name'],channel)
    assert.equal(app.updates.url,'https://u.expo.dev/' + release.AWTAD_EAS_PROJECT_ID)
    assert.deepEqual(app.runtimeVersion,{policy:'fingerprint'})
    assert.equal(app.updates.disableAntiBrickingMeasures,false)
    assert.equal(app.updates.useEmbeddedUpdate,true)
    assert.equal(app.extra.awtadAndroidPush,false)
    assert.ok(app.android.blockedPermissions.includes('android.permission.WAKE_LOCK'))
  }
  for (const input of [{EAS_BUILD_PROFILE:'production'},{EAS_BUILD:'true'},
    {...release,AWTAD_OTA_CHANNEL:'preview'}, {...release,AWTAD_OTA_CHANNEL:'unknown'},
    {...release,AWTAD_EAS_PROJECT_ID:'not-a-uuid'}, {...release,AWTAD_EAS_PROJECT_ID:''},
    ...['', 'https://school.invalid/path', 'http://school.invalid','https://x:secret@school.invalid',
      'https://school.invalid?secret'].map(value => ({...release,EXPO_PUBLIC_AWTAD_API:value})),
  ]) assert.throws(() => config(input),error => !error.message.includes('secret'))
  assert.throws(() => config(release,{runtimeVersion:'manual'}),/fingerprint/)
  assert.throws(() => config(release,{ios:{runtimeVersion:'manual'}}),/fingerprint/)
  assert.notDeepEqual(config(release).plugins,
    config({...release,EXPO_PUBLIC_AWTAD_API:'https://another.invalid'}).plugins)
})

test('SDK 54 resolves startup, channel, Apple entitlement and conditional FCM manifest', t => {
  const work = join(root, '.work/web-release/otatest')
  mkdirSync(work,{recursive:true})
  const temp = mkdtempDisposableSync(join(work,'config-'))
  t.after(() => temp.remove())
  const file = join(temp.path,'google-services.json')
  const input = {...release,AWTAD_GOOGLE_SERVICES_JSON:file}
  assert.throws(() => config(input),/readable/)
  writeFileSync(file,JSON.stringify({project_info:{project_number:'fixture'},client:[]}))
  assert.throws(() => config(input),/matching/)
  writeFileSync(file,JSON.stringify({project_info:{project_number:'fixture'},
    client:[{client_info:{android_client_info:{package_name:expo.android.package}}}]}))
  const cfg = config(input)
  assert.equal(cfg.extra.awtadAndroidPush,true)
  for (const permission of ['android.permission.WAKE_LOCK','com.google.android.c2dm.permission.RECEIVE']) {
    assert.ok(cfg.android.permissions.includes(permission))
    assert.ok(!cfg.android.blockedPermissions.includes(permission))
  }
  assert.ok(cfg.android.blockedPermissions.includes('android.permission.CAMERA'))
  const {app,ios,android} = inspect(input)
  assert.equal(android.ENABLED,'true')
  assert.equal(android.EXPO_UPDATES_CHECK_ON_LAUNCH,'ALWAYS')
  assert.equal(android.EXPO_UPDATES_LAUNCH_WAIT_MS,'2000')
  assert.equal(android.EXPO_UPDATE_URL, cfg.updates.url)
  assert.deepEqual(JSON.parse(android.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY),cfg.updates.requestHeaders)
  assert.ok(!app.service?.some(item => item.$['android:name'].includes('Firebase') && item.$['tools:node']==='remove'))
  assert.equal(ios.entitlements['aps-environment'],'production')
  assert.equal(ios.expoPlist.EXUpdatesURL,cfg.updates.url)
  assert.equal(ios.expoPlist.EXUpdatesCheckOnLaunch,'ALWAYS')
  assert.equal(ios.expoPlist.EXUpdatesLaunchWaitMs,2000)
  assert.equal(ios.expoPlist.EXUpdatesRuntimeVersion,'file:fingerprint')
})
