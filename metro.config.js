const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')
const config = getDefaultConfig(__dirname)
const escaped = path.resolve(__dirname).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\/g, '[\\\\/]')
config.resolver.blockList = new RegExp('^' + escaped + '[\\\\/](?:\\.work|artifacts|dist|server|test-results)[\\\\/]', 'i')

// Only the dedicated single-platform web exporter sets this private flag.
if (process.env.AWTAD_WEB_RELEASE === '1') {
  const icons = path.join(__dirname, 'tools/web/icons.generated.js')
  const key = require('node:crypto').createHash('sha256')
    .update(require('node:fs').readFileSync(icons))
    .update('\0' + (process.env.EXPO_PUBLIC_AWTAD_API || '')).digest('hex')
  config.cacheVersion += '-awtad-web-utf8-v1-' + key
  const minifier = config.transformer.minifierConfig
  config.transformer.minifierConfig = { ...minifier, output: { ...minifier.output, ascii_only: false } }
  const resolve = config.resolver.resolveRequest
  config.resolver.resolveRequest = (context, name, platform) => {
    if (platform === 'web' && name === 'lucide-react-native') return { type: 'sourceFile', filePath: icons }
    return (resolve ?? context.resolveRequest)(context, name, platform)
  }
}
module.exports = config
