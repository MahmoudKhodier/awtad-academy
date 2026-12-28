import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import fontLicenses from './fontLicenses.json'

const packages = {
  'IBM Plex Sans Arabic': 'ibm-plex-sans-arabic',
  'Noto Naskh Arabic': 'noto-naskh-arabic',
} as const

for (const family of Object.keys(packages) as (keyof typeof packages)[]) {
  test(`${family} includes the complete packaged copyright and font license`, () => {
    const path = require.resolve(`@expo-google-fonts/${packages[family]}/LICENSE_FONT`)
    const original = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
    assert.deepEqual(Buffer.from(fontLicenses[family]), Buffer.from(original))
  })
}
