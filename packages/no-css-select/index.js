// react-native-svg lists css-select for its optional 'react-native-svg/css'
// entry point only. The app never imports it, and every published css-select
// release depends on packages with open security advisories. Fail clearly if
// someone starts using CSS in SVG files, then remove the override in package.json.
module.exports = function cssSelect() {
  throw new Error('css-select is not installed. See packages/no-css-select.')
}
module.exports.default = module.exports
