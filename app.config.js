const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createHash } = require('node:crypto')

// SDK 54 reads this config for both EAS Build and EAS Update. Nothing here
// authenticates a user or publishes a release. Never pass server credentials.
module.exports = ({ config }) => {
  const {
    AWTAD_OTA_CHANNEL: channel, AWTAD_EAS_PROJECT_ID: projectId,
    AWTAD_GOOGLE_SERVICES_JSON: services, EXPO_PUBLIC_AWTAD_API: origin,
    EAS_BUILD_PROFILE: profile, EAS_BUILD: building,
  } = process.env
  if (!channel && !profile && !projectId && !services && !building) return config

  if (!['preview', 'production'].includes(channel) || (profile && profile !== channel)) {
    throw Error('Set AWTAD_OTA_CHANNEL to preview or production, matching the EAS build profile.')
  }
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(projectId)) {
    throw Error('Set AWTAD_EAS_PROJECT_ID to the UUID of the linked Expo project.')
  }
  if (!/^https:\/\/[\w.\[\]:-]+\/?$/i.test(origin) || !URL.canParse(origin) ||
      !new URL(origin).hostname || new URL(origin).port === '0') {
    throw Error('Set EXPO_PUBLIC_AWTAD_API to the academy HTTPS origin for this release.')
  }
  if (config.runtimeVersion || config.android.runtimeVersion || config.ios.runtimeVersion ||
      config.android.updates || config.ios.updates) {
    throw Error('Remove runtime and platform update overrides. Releases require the Expo fingerprint policy.')
  }

  const android = { ...config.android }
  if (services) {
    const path = resolve(__dirname, services)
    let google
    try { google = JSON.parse(readFileSync(path, 'utf8')) } catch {
      throw Error('AWTAD_GOOGLE_SERVICES_JSON must point to a readable google-services.json.')
    }
    if (!google?.project_info?.project_number || !Array.isArray(google.client) ||
        !google.client.some(item => item?.client_info?.android_client_info?.package_name === android.package)) {
      throw Error('No matching Firebase Android client in AWTAD_GOOGLE_SERVICES_JSON.')
    }
    android.googleServicesFile = path
    const permissions = ['android.permission.WAKE_LOCK', 'com.google.android.c2dm.permission.RECEIVE']
    android.blockedPermissions = android.blockedPermissions.filter(name => !permissions.includes(name))
    android.permissions = [...new Set([...(android.permissions ?? []), ...permissions])]
  }

  // Include the external Kotlin bridge and the selected academy in Expo's
  // fingerprint. Neither a native API change nor another school should share it.
  const ink = createHash('sha256').update(readFileSync(resolve(__dirname, 'tools/android/AwtadInkPackage.kt'))).digest('hex')
  const academy = createHash('sha256').update(new URL(origin).origin).digest('hex')
  return {
    ...config, android,
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      enabled: true, url: 'https://u.expo.dev/' + projectId,
      requestHeaders: { 'expo-channel-name': channel },
      checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 2000,
      useEmbeddedUpdate: true, disableAntiBrickingMeasures: false,
    },
    extra: { ...config.extra, eas: { projectId }, awtadAndroidPush: !!services },
    plugins: config.plugins.map(plugin => {
      if (plugin === 'expo-notifications') return [plugin, { mode: 'production' }]
      if (plugin === './tools/android/withExplicitDirection.cjs') return [plugin, { ink, academy }]
      return plugin
    }),
  }
}
