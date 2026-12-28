import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { test } from 'node:test'
import { checkApk, designDirectory, destinations, reviewInventory } from './delivery.mjs'
import { reportIndex } from './installed.mjs'

const host = 'http://127.0.0.1:4700'
const app = host + '/2028-02-29-awtad/index.html'

test('delivery links stay on the local demo origin and use the same publication date', () => {
  for (const origin of [host, 'http://localhost:4700']) for (const version of ['', '-v2']) {
    const stem = origin + '/2028-02-29-awtad' + version
    const url = stem + '/index.html'
    const expected = { app:url, guide:stem + '-guide/index.html', decisions:stem + '-design/index.html',
      download:stem + '-guide/Awtad-demo.apk', design:false }
    assert.equal(reportIndex([url]), url)
    assert.equal(designDirectory(url), version ? '.ui-climb/v2/decide/site' : '.ui-climb/decide/site')
    assert.deepEqual(destinations([url]), expected)
    assert.deepEqual(destinations([url, '--design']), {...expected, design:true})
  }
})

test('reject the wrong report, invalid dates, other hosts and ambiguous arguments before any download', () => {
  for (const args of [
    [], [app, '--design', '--design'], [app, 'another'], [app + '#login'], [app + '?trial=true'],
    [app.replace('2028', '2027')], [app.replace('-awtad/', '-awtad-guide/'), '--design'],
    [app.replace('127.0.0.1', 'demo.invalid')], [app.replace('4700', '4701')], [app.replace('http:', 'https:')],
    [app.replace('-awtad/', '-awtad/../2028-02-29-awtad/')],
  ]) assert.throws(() => destinations(args), /Expected one PC URL/)
})

test('both checks reject other report names, disguised URLs and invalid v2 dates', () => {
  const v2 = app.replace('-awtad/', '-awtad-v2/')
  for (const url of [
    ...['awtad-v1', 'awtad-v20', 'awtad-V2', 'awtad-v2-guide', 'awtad-v2-design', 'awtad-v2-extra',
      'awtad%2Dv2', 'awtad-v2/..', 'demo-awtad-v2'].map(name => app.replace('awtad', name)),
    v2.replace('2028', '0000'), v2.replace('2028', '2027'), v2.replace('02-29', '13-01'),
    v2.replace(host, 'http://user@localhost:4700'), v2.replace(host, 'http://localhost.example:4700'),
    v2.replace(host, 'http://127.1:4700'), v2.replace('4700', '4701'), v2.replace(host, host + '/demo/..'),
    v2.replace('index.html', ''), v2 + '#login', v2 + '?v=2', v2 + '\n',
  ]) {
    assert.throws(() => reportIndex([url]), /Expected one PC URL/)
    assert.throws(() => destinations([url, '--design']), /Expected one PC URL/)
  }
  assert.throws(() => reportIndex([v2, '--design']), /Expected one PC URL/)
})

const review = [
  '<script>',
  'const QUICK = [{"id":"staff-8"},{"id":"family-4","nopic":true}];',
  'const SKIP = [{"key":"staff-r1-3","kind":"gone"},{"key":"family-r2-5","kind":"small"}];',
  'const CALLS = [{"id":"timing-2","o":["٦ ساعات","١٢ ساعة"]},{"id":"refund","o":["yes","no"]}];',
  '</script>',
].join('\r\n')

test('read exact card IDs, selectable small changes and policy options from the design HTML', () => {
  assert.deepEqual(reviewInventory(review), {
    cards:['family-4', 'staff-8'], small:['family-r2-5'],
    choices:[
      {id:'timing-2', index:'0', label:'٦ ساعات'}, {id:'timing-2', index:'1', label:'١٢ ساعة'},
      {id:'refund', index:'0', label:'yes'}, {id:'refund', index:'1', label:'no'},
    ],
  })
  const legacy = review.replace(/\r/g, '').replace(/const SKIP = .+;/, 'const SKIP = [];').replace('timing-2', 'notice')
  assert.deepEqual(reviewInventory(legacy).small, [])
  assert.equal(reviewInventory(legacy).choices[0].id, 'notice')
})

test('reject incomplete, duplicate or executable design inventories', () => {
  for (const html of [
    review.replace('QUICK', 'OTHER'), review + '\nconst QUICK = [];',
    review.replace('family-4', 'staff-8'), review.replace('timing-2', 'refund'),
    review.replace('family-r2-5', 'staff-r1-3'), review.replace('staff-8', ''),
    review.replace(/const QUICK = .+;/, 'const QUICK = [];'),
    review.replace(/const CALLS = .+;/, 'const CALLS = [];'),
    review.replace('["yes","no"]', '[]'), review.replace('["yes","no"]', '["yes",null]'),
  ]) assert.throws(() => reviewInventory(html), /QUICK|CALLS|SKIP|policy choices/)
  assert.throws(() => reviewInventory(review.replace(/const QUICK = .+;/, 'const QUICK = compute();')), SyntaxError)
})

test('delivery requires the exact APK bytes and filename in the original build checksum', () => {
  const file = Buffer.from('PK\x03\x04artificial APK')
  const digest = hash('sha256', file)
  const checksum = digest + '  Awtad-demo.apk\r\n'
  assert.equal(checkApk(file, checksum), digest)
  assert.throws(() => checkApk(Buffer.from('error'), checksum), /header/)
  assert.throws(() => checkApk(file.subarray(0, -1), checksum), /checksum mismatch/)
  assert.throws(() => checkApk(file, checksum.replace('demo', 'other')), /checksum mismatch/)
})
