const { copyFile, mkdir } = require('node:fs/promises')
const path = require('node:path')
const { AndroidConfig, withAndroidManifest, withAndroidStyles, withMainApplication } = require('expo/config-plugins')

// Awtad switches layout, text alignment and arrow direction inside the app.
// Android's locale-based mirroring would invert them a second time on first
// launch, before a JS call to I18nManager.allowRTL could take effect.
module.exports = function withExplicitDirection(config) {
  config = withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults)
    app.$['android:supportsRtl'] = 'false'

    // RECORD_AUDIO otherwise implies a mandatory microphone in the Play Store.
    // Voice messages are optional. Reading and lessons work without this hardware.
    const manifest = mod.modResults.manifest
    const features = (manifest['uses-feature'] ??= [])
    const name = 'android.hardware.microphone'
    let microphone = features.find(feature => feature.$['android:name'] === name)
    if (!microphone) {
      microphone = { $: { 'android:name': name } }
      features.push(microphone)
    }
    microphone.$['android:required'] = 'false'

    // Expo bundles Firebase even for local reminders. Leave Expo's local alarm
    // receiver, reboot handling and notification tap activity in place.
    if (config.android?.googleServicesFile) return mod
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools'
    for (const [tag, component] of [
      ['provider', 'com.google.firebase.provider.FirebaseInitProvider'],
      ['receiver', 'com.google.firebase.iid.FirebaseInstanceIdReceiver'],
      ['service', 'com.google.firebase.messaging.FirebaseMessagingService'],
      ['service', 'com.google.firebase.components.ComponentDiscoveryService'],
      ['service', 'expo.modules.notifications.service.ExpoFirebaseMessagingService'],
    ]) {
      const entries = (app[tag] ??= [])
      const existing = entries.findIndex(entry => entry.$['android:name'] === component)
      const removal = { $: { 'android:name': component, 'tools:node': 'remove' } }
      if (existing === -1) entries.push(removal)
      else entries[existing] = removal
    }
    return mod
  })

  // From Android 15, TextView wraps by the drawn bounds of the glyphs, but React
  // Native still measures by their advance. The last word of a short Arabic label
  // then moved to a hidden second line: "Sign out" lost a word. Measure both alike.
  config = withAndroidStyles(config, (mod) => {
    const resources = mod.modResults.resources
    resources.$ = { ...resources.$, 'xmlns:tools': 'http://schemas.android.com/tools' }
    const styles = (resources.style ??= [])
    const theme = styles.find(style => style.$.name === 'AppTheme')
    if (!theme) throw new Error('Review the Expo styles template before changing text measurement.')
    const name = 'AwtadText'
    if (!styles.some(style => style.$.name === name)) styles.push({
      $: { name, parent: 'Widget.AppCompat.TextView' },
      item: [{ $: { name: 'android:useBoundsForWidth', 'tools:targetApi': '35' }, _: 'false' }],
    })
    const items = (theme.item ??= [])
    if (!items.some(item => item.$.name === 'android:textViewStyle')) {
      items.push({ $: { name: 'android:textViewStyle' }, _: '@style/' + name })
    }
    return mod
  })

  return withMainApplication(config, async (mod) => {
    const app = mod.modResults
    const marker = 'PackageList(this).packages.apply {'
    const registration = 'add(org.awtad.ink.AwtadInkPackage())'
    if (app.language !== 'kt' || !app.contents.includes(marker)) {
      throw new Error('Review the Expo MainApplication template before installing the handwriting view.')
    }
    if (!app.contents.includes(registration)) {
      app.contents = app.contents.replace(marker, marker + '\n              ' + registration)
    }
    const dir = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java/org/awtad/ink')
    await mkdir(dir, { recursive: true })
    await copyFile(path.join(__dirname, 'AwtadInkPackage.kt'), path.join(dir, 'AwtadInkPackage.kt'))
    return mod
  })
}
