// Read-only preflight for both native platforms. Keep local dotenv files and
// unrelated Expo account state out of release validation.
const { spawnSync } = require('node:child_process')
const { resolve } = require('node:path')
const { getConfig } = require('expo/config')
const profiles = require('../../eas.json').build
const root = resolve(__dirname, '../..')
const channel = process.argv[2]
if (process.argv.length !== 3 || !['preview', 'production'].includes(channel)) {
  throw Error('Usage: npm run ota:check -- preview | production')
}
Object.assign(process.env, { EXPO_NO_DOTENV:'1', EXPO_NO_TELEMETRY:'1', EXPO_OFFLINE:'1', CI:'1' })
const { exp } = getConfig(root, {isPublicConfig:true})
const id = exp.extra?.eas?.projectId
const profile = profiles[channel]
if (!id || !exp.updates?.enabled || exp.updates.url !== 'https://u.expo.dev/' + id ||
    exp.runtimeVersion?.policy !== 'fingerprint' || exp.updates.checkAutomatically !== 'ON_LOAD' ||
    exp.updates.disableAntiBrickingMeasures || !exp.updates.useEmbeddedUpdate ||
    [profile.channel, profile.environment, profile.env.AWTAD_OTA_CHANNEL,
      exp.updates.requestHeaders?.['expo-channel-name']].some(name => name !== channel)) {
  throw Error('Missing or mismatched deployment. Check app.config.js, EAS profile and environment.')
}
console.log('Project', id, 'channel', channel, 'API', process.env.EXPO_PUBLIC_AWTAD_API)
console.log('Android remote notifications', exp.extra.awtadAndroidPush ? 'configured' : 'off')
for (const platform of ['android', 'ios']) {
  const result = spawnSync(process.execPath, ['node_modules/expo-updates/bin/cli.js',
    'runtimeversion:resolve', '--platform', platform], {
    cwd:root, encoding:'utf8', windowsHide:true, maxBuffer:8 * 1024 * 1024,
  })
  if (result.status !== 0) throw Error('Could not resolve ' + platform + ' runtime. ' + result.stderr)
  const {runtimeVersion} = JSON.parse(result.stdout)
  if (!/^[a-f0-9]{40,64}$/.test(runtimeVersion)) throw Error('Missing ' + platform + ' native fingerprint.')
  console.log(platform, 'runtime', runtimeVersion)
}
console.log('Local configuration only. Verify these values against the intended EAS build before publishing.')
