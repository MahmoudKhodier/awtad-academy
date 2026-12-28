/* Component test. Every request is fulfilled from memory. No server, personal
 * browser profile, third-party audio request or app backend is involved. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const child = require('node:child_process');
if (process.platform === 'win32') {
  // Both esbuild and the headless test browser must start without console windows.
  for (const field of ['spawn', 'spawnSync']) {
    const original = child[field];
    child[field] = (file, args, settings) => original(file, args, { ...settings, windowsHide: true });
  }
}
const { chromium } = require('@playwright/test');
const esbuild = require('esbuild');
const output = process.env.AWTAD_LEARNING_OUTPUT || path.resolve(__dirname, '../.work');
const root = path.resolve(__dirname, '../../..');
const requestLog = [];
const errors = [];
fs.mkdirSync(output, { recursive: true });

async function compile() {
  const result = await esbuild.build({
    stdin: {
      contents: `
      import React from 'react'
      import {createRoot} from 'react-dom/client'
      import {LearningScreen} from './index'
      import {quizQuestions} from './rounds'
      import {View} from 'react-native'
      const params = new URLSearchParams(location.search);
      const lang = params.get('lang') === 'en' ? 'en' : 'ar';
      const studentId = params.get('student') || 'test';
      const initialTab = params.get('tab') || 'mushaf';
      const assignment = params.get('lesson') === 'short' ? {surah:1,from:1,to:1}
        : params.get('lesson') === 'long' ? {surah:2,from:254,to:261}
          : {surah:67,from:1,to:5};
      const teacherMarks = [{surah:67,ayah:2,word:2,status:'practice'},
        {surah:67,ayah:3,word:3,status:'mastered'}];
      if(params.has('mastery')) teacherMarks.push({surah:67,ayah:1,status:'mastered'});
      document.documentElement.lang = lang;
      window.events=[];
      window.planOpens=0;
      window.quizQuestions=quizQuestions;
      window.scrolls=0;
      window.drafts=[];
      const root = createRoot(document.getElementById('root'));
      root.render(<View style={{width:'100%',maxWidth:1150}}>
        <LearningScreen lang={lang} studentId={studentId} initialTab={initialTab}
          assignment={params.has('invalid') ? {surah:67,from:6,to:5} : assignment} teacherMarks={teacherMarks}
          openListening={params.has('listen')} openAssignment={params.has('assigned')}
          planTask={params.has('plan')?{kind:'listen',open:()=>window.planOpens++}:undefined}
          onBack={()=> {}} onProgress={e=>window.events.push(e)}
          onShareDraft={image=>window.drafts.push(image)}
          onScrollTop={()=>{window.scrolls++; window.scrollTo(0, 0)}} />
      </View>);
      `,
      resolveDir: path.resolve(__dirname, '..'), loader: 'tsx',
    },
    platform: 'browser', format: 'iife', write: false, bundle: true,
    alias: { 'react-native': 'react-native-web' },
    mainFields: ['browser', 'module', 'main'],
    define: { __DEV__: 'true', 'process.env.NODE_ENV': '"development"', global: 'globalThis' },
    resolveExtensions: ['.web.tsx', '.tsx', '.web.ts', '.ts', '.web.js', '.js', '.json'],
  });
  return result.outputFiles[0].contents;
}

function shellBinary() {
  if (process.env.AWTAD_HEADLESS_SHELL) return process.env.AWTAD_HEADLESS_SHELL;
  if (!process.env.LOCALAPPDATA) return;
  const dir = path.join(process.env.LOCALAPPDATA, 'ms-playwright');
  if (!fs.existsSync(dir)) return;
  const shell = fs.readdirSync(dir).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse();
  for (const name of shell) {
    const binary = path.join(dir, name, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    if (fs.existsSync(binary)) return binary;
  }
}

function fonts() {
  const list = [
    ['Awtad', 'ibm-plex-sans-arabic/400Regular/IBMPlexSansArabic_400Regular.ttf'],
    ['AwtadMedium', 'ibm-plex-sans-arabic/500Medium/IBMPlexSansArabic_500Medium.ttf'],
    ['AwtadBold', 'ibm-plex-sans-arabic/700Bold/IBMPlexSansArabic_700Bold.ttf'],
    ['AwtadQuran', 'noto-naskh-arabic/400Regular/NotoNaskhArabic_400Regular.ttf'],
  ];
  return list.map(([family, file]) => {
    const data = fs.readFileSync(path.join(root, 'node_modules/@expo-google-fonts', file));
    return '@font-face{font-family:' + family + ';src:url(data:font/ttf;base64,' + data.toString('base64') + ') format("truetype")}';
  }).join('');
}

const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Learning component test</title><style>' + fonts() +
  '*{box-sizing:border-box}body{margin:0;background:#F7F8F4;font-family:Awtad}' +
  '#root{padding:16px;width:100%;display:flex;justify-content:center}' +
  '@media(min-width:1024px){#root{padding:32px 312px 32px 32px}}' +
  '</style></head><body><header><h1 style="position:absolute;left:-3000px;">Quran study</h1></header><main id="root"></main><script src="/bundle.js"></script></body></html>';

async function run() {
  const bytes = Buffer.from(await compile());
  const browser = await chromium.launch({ headless: true, executablePath: shellBinary() });
  let page;
  try {
    const context = await browser.newContext({ locale: 'ar-EG', hasTouch: true, offline: true, serviceWorkers: 'block' });
    await context.route('**/*', async route => {
      const uri = new URL(route.request().url());
      if (uri.origin === 'http://localhost' && uri.pathname === '/learn') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      }
      if (uri.origin === 'http://localhost' && uri.pathname === '/bundle.js') {
        return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: bytes });
      }
      requestLog.push(uri.origin);
      return route.abort('blockedbyclient');
    });
    page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => { console.error(error.stack); errors.push(error.message); });
    page.on('console', msg => {
      if (['warning', 'error'].includes(msg.type())) console.log(msg.type() + ': ' + msg.text().slice(0, 600));
      if (msg.type() === 'error') errors.push(msg.text());
    });
    async function open(width, lang, tab, params = '') {
      await page.setViewportSize({ width, height: width < 600 ? 830 : 900 });
      await page.goto('http://localhost/learn?lang=' + lang + '&tab=' + tab + params);
      await page.getByTestId('learning-screen').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => !document.body.innerText.includes('Opening your notebook') &&
        !document.body.innerText.includes('نفتح دفتر الطالب'));
    }
    async function capture(name) {
      const modal = await page.getByRole('dialog').count();
      await page.screenshot({ path: path.join(output, name + '.png'), fullPage: !modal, animations: 'disabled' });
      if (process.env.AXE) {
        const hasAxe = await page.evaluate(() => !!window.axe);
        if (!hasAxe) await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
        const findings = await page.evaluate(async () => {
          const audit = await window.axe.run({
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
          });
          return audit.violations.map(v => ({
            rule: v.id, impact: v.impact, count: v.nodes.length,
            example: v.nodes[0].html.slice(0, 220), solution: v.nodes[0].failureSummary.slice(0, 260),
          }));
        });
        if (findings.length) {
          console.log('AXE ' + name, findings.map(f => f.rule + '(' + f.count + ')').join(', '));
          fs.writeFileSync(path.join(output, name + '-axe.json'), JSON.stringify(findings, null, 2));
          errors.push(...findings.filter(f => ['critical', 'serious'].includes(f.impact)).map(f => name + ': ' + f.rule));
        } else fs.writeFileSync(path.join(output, name + '-axe.json'), '[]');
      }
      const report = await page.evaluate(() => {
        const bounds = [...document.querySelectorAll('button,input,textarea,[role=button]')].flatMap(el => {
          const r = el.getBoundingClientRect();
          return (r.left < -1 || r.right > innerWidth + 1 || (r.width && r.width < 35 && el.tagName !== 'SPAN'))
            ? [[el.innerText?.slice(0, 32), Math.round(r.left), Math.round(r.width)]] : [];
        });
        return { width: document.documentElement.scrollWidth, height: document.body.scrollHeight, bounds };
      });
      console.log(name, JSON.stringify(report));
      assert.ok(report.width <= page.viewportSize().width + 1, 'Horizontal overflow on ' + name);
      assert.deepEqual(report.bounds, [], 'A control is clipped or too narrow on ' + name);
    }
    for (const width of process.env.FAST ? [] : [390, 1366]) {
      for (const tab of ['mushaf', 'link', 'board', 'games']) {
        await open(width, 'ar', tab);
        await capture(tab + '-' + width);
      }
    }
    for (const lang of process.env.FAST ? [] : ['ar', 'en']) {
      for (const tab of ['mushaf', 'link', 'board', 'games']) {
        await open(320, lang, tab);
        await capture(tab + '-320-' + lang);
        if (tab === 'board') {
          const names = lang === 'ar' ? ['أسود','أخضر','أزرق','بنفسجي','أحمر','ذهبي','فيروزي']
            : ['Black','Green','Blue','Purple','Red','Gold','Teal'];
          const targets = await Promise.all(names.map(name=>page.getByRole('button',{ name,exact:true }).first().boundingBox()));
          assert.ok(targets.every(rect => rect && rect.width>=44 && rect.height>=44));
          assert.equal(new Set(targets.map(rect=>rect.y)).size, 2);
          const dark=page.getByRole('button',{name:names[0],exact:true}).first();
          await dark.focus();
          await page.keyboard.press(lang==='ar'?'ArrowLeft':'ArrowRight');
          assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),names[1]);
          await capture('palette-focus-' + lang);
        }
      }
    }
    await open(390, 'en', 'mushaf', '&lesson=long');
    await capture('reader-long');
    await fullReading(page, open, capture);
    await compactReader(page, open, capture);
    await lessonTools(page, open, capture);
    await answerFeedback(page, open, capture);
    await interactions(page, open, capture);
    assert.deepEqual(errors, []);
    assert.deepEqual(requestLog, []);
    console.log('Learning component web checks passed.');
  } catch (err) {
    if (page) {
      await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
      console.log('Visible text', (await page.locator('body').innerText().catch(() => '')).slice(0, 1200));
    }
    throw err;
  } finally {
    await browser.close();
  }
}

async function fullReading(page, open, capture) {
  console.log('Full-screen reading in both languages, active marker, bookmark and page navigation');
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', { name, exact: true });
  const control = name => dialog.getByRole('button', { name, exact: true });
  for (const lang of ['ar', 'en']) {
    const ar = lang === 'ar';
    await open(320, lang, 'mushaf', '&student=full-' + lang + '&mastery=1');
    await page.setViewportSize({width: 320, height: 568});
    await page.getByText(ar ? 'ص ٥٦٢' : 'p. 562', {exact:true}).first().waitFor();
    assert.equal((await page.getByTestId('learn-reciter').innerText()).trim(), ar ? 'الحصري' : 'Al-Husary');
    await button(ar ? 'أدوات' : 'Tools').click();
    const timer = await button(ar ? 'مؤقّت التلاوة' : 'Recitation timer').boundingBox();
    assert.ok(timer && timer.y + timer.height < 568, 'Study tools are reachable without scrolling');
    await button(ar ? 'أدوات' : 'Tools').click();
    const first = page.getByTestId('learn-ayah-67:1');
    const second = page.getByTestId('learn-ayah-67:2');
    const mark = await button(ar ? 'ضع علامة' : 'Bookmark').boundingBox();
    assert.ok(mark && mark.height >= 44 && mark.y < (await first.boundingBox()).y);
    await second.press('Enter');
    assert.equal(await second.getAttribute('aria-pressed'), 'true');
    await first.press('Space');
    assert.equal(await first.getAttribute('aria-pressed'), 'true');
    await page.evaluate(() => window.scrollTo(0, 0));
    await first.getByTestId('learn-mastered-67:1').waitFor();
    assert.equal(await page.getByTestId('learn-mastered-67:3').count(), 0, 'Mastering one word is not a whole ayah');
    const original = await first.innerText();
    const before = await first.boundingBox();
    await button(ar ? 'قراءة بملء الشاشة' : 'Full-screen reading').tap();
    await dialog.waitFor();
    await dialog.getByTestId('learn-ayah-67:1').waitFor();
    assert.equal(await first.innerText(), original);
    const current = await first.boundingBox();
    assert.ok(current.y < before.y - 100 && current.y >= 0, 'Expanded page frees vertical space');
    await capture('reading-full-' + lang);
    await second.click();
    assert.equal(await second.getAttribute('aria-pressed'), 'true');
    await control(ar ? 'ضع علامة' : 'Bookmark').tap();
    await control(ar ? 'إزالة العلامة' : 'Unmark').waitFor();
    await control(ar ? 'تكبير الخط' : 'Larger text').tap();
    for (const name of [ar ? 'إغلاق' : 'Close', ar ? 'استمع من هنا' : 'Play from here']) {
      const box = await control(name).boundingBox();
      assert.ok(box.y >= 0 && box.height >= 44 && box.y + box.height <= 568, name);
    }
    await control(ar ? 'إغلاق' : 'Close').tap();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await second.getAttribute('aria-pressed'), 'true');
    await button(ar ? 'إزالة العلامة' : 'Unmark').waitFor();
    assert.deepEqual(await page.evaluate(() => window.events), []);
  }
  await open(390, 'en', 'mushaf', '&student=fullPages&lesson=long');
  await button('Full-screen reading').click();
  const original = await dialog.getByRole('heading').first().innerText();
  await control('Next page').click();
  assert.notEqual(await dialog.getByRole('heading').first().innerText(), original);
  await page.keyboard.press('ArrowLeft');
  await dialog.getByRole('heading', {name: original, exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}

async function compactReader(page, open, capture) {
  console.log('Largest reader type, long ayah and landscape controls');
  await open(320, 'en', 'mushaf', '&student=compact');
  await page.setViewportSize({ width: 320, height: 568 });
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', { name, exact: true });
  const control = name => dialog.getByRole('button', { name, exact: true });
  await button('Change passage').tap();
  const search = dialog.getByRole('textbox', { name: 'Surah or ayah' });
  await search.fill('٢:٢٨٢');
  await search.press('Enter');
  await dialog.waitFor({ state: 'hidden' });
  await button('Larger text').click();
  await button('Larger text').click();
  await button('Reset size').waitFor();
  await button('One ayah').tap();
  await control('Hide').waitFor();
  await capture('reader-largest');
  await control('Hide').tap();
  await control('Reveal word 1').tap();
  await capture('hidden-longest');
  const words = await dialog.getByRole('button', { name: /^Reveal word / }).count();
  assert.ok(words > 100);
  await page.setViewportSize({ width: 640, height: 360 });
  await control('Tafsir').tap();
  await dialog.getByTestId('learn-tafsir').waitFor();
  await capture('reader-landscape');
  for (const name of ['Next ayah', 'Previous ayah', 'Close']) {
    const box = await control(name).boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 360, name + ' should stay visible');
  }
  await control('Next ayah').tap();
  await dialog.getByText(/Ayah 283/).first().waitFor();
  await control('Close').tap();
  await dialog.waitFor({ state: 'hidden' });
}

async function lessonTools(page, open, capture) {
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const modal = name => dialog.getByRole('button', { name, exact: typeof name === 'string' });
  const click = name => button(name).click();
  const inside = name => modal(name).click();
  const read = () => page.evaluate(() => {
    const id = new URLSearchParams(location.search).get('student');
    return JSON.parse(localStorage.getItem('@awtad/study/v1/' + id + '/notebook'));
  });
  const closed = () => dialog.waitFor({ state: 'hidden' });
  const close = async () => { await inside('Close'); await closed(); };
  const field = name => dialog.getByRole('textbox', { name, exact: true });
  console.log('Countdown, persistence, custom Arabic digits and reset');
  await open(320, 'en', 'mushaf', '&student=tools');
  await click('Recitation timer');
  await modal('Start timer').waitFor();
  await capture('timer-320');
  await inside('30 sec');
  assert.equal(await page.getByTestId('learn-time').innerText(), '00:30');
  await inside('Start timer');
  await closed();
  assert.equal((await read()).timer.duration, 30);
  await click(/^Recitation timer/);
  await inside('Pause timer');
  await modal('Resume timer').waitFor();
  const paused = (await read()).timer;
  assert.ok(paused.remainingMs > 0 && paused.remainingMs < 30_000);
  assert.equal(paused.endAt, undefined);
  await page.reload();
  await click(/^Recitation timer/);
  await inside('Resume timer');
  await closed();
  assert.ok((await read()).timer.endAt > 0);
  await button('One ayah').tap();
  await inside('Pause timer');
  await modal('Resume timer').waitFor();
  await capture('focused-pause');
  await inside('Resume timer');
  await close();
  await click(/^Recitation timer/);
  await inside('Reset timer');
  await inside('Custom time');
  await field('Minutes').fill('٠');
  await field('Seconds').fill('٦١');
  assert.ok(await modal('Start timer').isDisabled());
  await field('Seconds').fill('١٧');
  await capture('timer-custom');
  await inside('Start timer');
  await closed();
  assert.equal((await read()).timer.duration, 17);
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 90_000;
  });
  await click(/^Recitation timer · Done/);
  await modal('Start again').waitFor();
  await inside('Reset timer');
  assert.deepEqual((await read()).timer, { duration: 17, remainingMs: 17_000 });
  await close();
  console.log('Revealing hidden words and authentic offline tafsir');
  await click('Hide words');
  const mask = page.getByTestId('learn-cover-2');
  const initialBox = await mask.boundingBox();
  await modal('Reveal word 1').tap();
  await modal(/^Hide word 1 · /).waitFor();
  assert.deepEqual(await mask.boundingBox(), initialBox, 'Revealing a word moved another mask');
  await inside('Next word');
  await capture('hide-words-320');
  await inside('Show all');
  assert.equal(await modal(/^Reveal word /).count(), 0);
  await inside('Hide all');
  await inside('Next ayah');
  await modal('Reveal word 1').waitFor();
  await inside('Tafsir');
  const entry = dialog.getByTestId('learn-tafsir');
  const text = await entry.innerText();
  assert.match(text, /[\u0621-\u064a]/);
  const source = dialog.getByRole('link', { name: /QuranEnc.com/ });
  assert.match(await source.getAttribute('href'), /quranenc\.com\/en\/browse\/arabic_moyassar\/67\/2$/);
  assert.match(await source.innerText(), /V\d+\.\d+/);
  await capture('tafsir-320');
  await page.keyboard.press('ArrowRight');
  await dialog.getByText(/Ayah 3/).first().waitFor();
  assert.notEqual(await entry.innerText(), text);
  await close();
  console.log('Fast juz and surah sections, keyboard navigation and return to the page top');
  for (const juz of [28, 29, 30]) {
    await click('Change passage');
    if (juz === 28) await capture('passage-shortcuts');
    await inside('Juz ' + juz);
    await closed();
    assert.equal((await read()).position.passage.juz, juz);
  }
  await click('Change passage');
  await field('Surah or ayah').fill('البقرة');
  await field('Surah or ayah').press('Enter');
  await modal('Open full surah').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await field('Surah or ayah').inputValue(), 'البقرة');
  await field('Surah or ayah').press('Enter');
  await inside(/^Quarter 2/);
  await closed();
  assert.deepEqual((await read()).position.passage, { kind: 'range', surah: 2, from: 73, to: 143 });
  const beforePage = (await read()).position.key;
  await button('Next page').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.scrolls >= 5);
  assert.notEqual((await read()).position.key, beforePage);
  await button('Change passage').focus();
  const previous = (await read()).position.key;
  await page.keyboard.press('ArrowLeft');
  assert.equal((await read()).position.key, previous);
  console.log('Playback failure, retry, pause, completion and stop using local event fixtures');
  await open(320, 'en', 'mushaf', '&student=audio');
  await page.evaluate(() => {
    window.audioLog = [];
    window.Audio = class {
      constructor() { window.testAudio = this; this.ended = false; this.paused = true; }
      play() {
        window.audioLog.push(this.src);
        if (window.audioLog.length === 1) return Promise.reject(new Error('local test rejection'));
        this.paused = this.ended = false;
        this.onplaying?.();
        return Promise.resolve();
      }
      pause() { this.paused = true; this.onpause?.(); }
      finish() { this.ended = true; this.onended?.(); }
      removeAttribute() { this.src = ''; }
      load() {}
    };
  });
  await click('Play passage');
  await button('Retry').waitFor();
  await capture('recording-error');
  await click('Retry');
  await click('Pause');
  await click('Resume');
  await page.evaluate(() => window.testAudio.finish());
  await page.getByText('Al-Mulk · Ayah 2', { exact: true }).first().waitFor();
  assert.equal((await read()).position.key, '67:2');
  const audioLog = await page.evaluate(() => window.audioLog);
  assert.equal(audioLog.length, 4);
  assert.equal(audioLog[0], audioLog[1]);
  assert.equal(audioLog[1], audioLog[2]);
  assert.notEqual(audioLog[2], audioLog[3]);
  await click('Stop');
  await button('Play from here').waitFor();
  console.log('Explicit listening opens the assigned range with no autoplay or saved preference changes');
  await page.getByRole('button', {name: /^Change reciter .+/}).click();
  await dialog.getByRole('radio', { name:'Only the selected ayah' }).click();
  await inside('Plays per ayah 3');
  await inside('Back to reader');
  await closed();
  const preferred = (await read()).audio;
  assert.equal(preferred.mode, 'single');
  assert.equal(preferred.repeat, 3);
  for (const lang of ['en', 'ar']) {
    const ar = lang === 'ar';
    await open(320, lang, 'mushaf', '&student=audio&listen&assigned&plan');
    await dialog.waitFor();
    await page.getByTestId('assigned-listening').waitFor();
    await capture('assigned-listen-' + lang);
    assert.ok((await dialog.innerText()).includes(ar ? 'يحتاج الصوت إلى الإنترنت' : 'Audio needs internet'));
    // Opening does not overwrite the saved bookmark until the learner interacts.
    assert.ok((await dialog.innerText()).includes(ar ? 'الآية ١' : 'Ayah 1'));
    await page.evaluate(() => {
      window.assignedClips = [];
      window.Audio = class {
        play() { window.assignedClips.push(this.src); this.onplaying?.(); return Promise.resolve(); }
        pause() {}
        removeAttribute() {}
        load() {}
        constructor() { window.assignedPlayer = this; }
      };
    });
    const listen = ar ? 'استمع للورد كاملًا' : 'Listen to full passage';
    const plan = ar ? 'تسجيل الإنجاز في الخطة' : 'Go to plan to mark done';
    await inside(ar ? /^القارئ والتكرار/ : /^Reciter & repeats/);
    assert.equal(await dialog.getByRole('radio').count(), 9);
    await inside(ar ? 'العودة للاستماع' : 'Back to listening');
    await modal(listen).waitFor();
    assert.equal(await page.evaluate(() => window.assignedPlayer === undefined), true);
    assert.equal(await modal(plan).count(), 0);
    await inside(listen);
    for (let i = 0; i < 15; ++i) {
      await page.waitForFunction(n => window.assignedClips.length === n, i+1);
      const clip = await page.evaluate(() => window.assignedClips.at(-1).split('/').at(-1));
      assert.equal(clip, '06700' + (Math.floor(i/3)+1) + '.mp3');
      assert.equal(await modal(plan).count(), 0);
      await page.evaluate(() => window.assignedPlayer.onended());
    }
    await modal(listen).waitFor();
    await dialog.getByTestId('assigned-listened').waitFor();
    assert.equal(await page.evaluate(() => window.planOpens), 0);
    await inside(plan);
    assert.equal(await page.evaluate(() => window.planOpens), 1);
    await inside(ar ? 'إغلاق' : 'Close');
    await closed();
    await button(ar ? 'استمع للآية' : 'Listen to this ayah').waitFor();
    assert.deepEqual((await read()).audio, preferred);
    assert.equal(await page.evaluate(() => window.events.length), 0);
  }
  for (const extra of ['&listen', '&assigned', '&listen&assigned&invalid']) {
    await open(320, 'en', 'mushaf', '&student=guard' + extra);
    await page.getByTestId('learn-reader').waitFor();
    assert.equal(await page.getByTestId('assigned-listening').count(), 0);
    assert.equal(await dialog.count(), 0);
  }
  console.log('Match game, mismatch recovery, interrupted round and score');
  await open(320, 'en', 'games', '&student=memory');
  const defaultGame = page.getByRole('radio', { name: 'Missing word' });
  await defaultGame.focus();
  await page.keyboard.press('ArrowDown');
  assert.ok(await page.getByRole('radio', { name: 'Memory match' }).isChecked());
  await click('Read and listen');
  await modal('Next ayah').waitFor();
  await close();
  assert.ok(await page.getByRole('radio', { name: 'Memory match' }).isChecked());
  await click('Start game');
  const card = (side, index) => dialog.getByTestId('learn-match-' + side + '-' + index);
  await card('openings', 0).waitFor();
  await capture('memory-first');
  const memory = (await read()).practice;
  assert.equal(memory.openings.length, 3);
  await card('openings', 0).click();
  await card('endings', memory.endings.findIndex(key => key !== memory.openings[0])).click();
  await modal('Try again').waitFor();
  const ending = 'ABCD'[memory.endings.indexOf(memory.openings[0])];
  assert.ok((await dialog.innerText()).includes('Match opening 1 to ending ' + ending + '.'));
  await capture('memory-miss');
  await close();
  assert.ok((await read()).practice.miss);
  await page.reload();
  await click('Resume');
  await inside('Try again');
  assert.equal(await card('openings', 0).getAttribute('aria-pressed'), 'true');
  for (const [i, key] of memory.openings.entries()) {
    if (i) await card('openings', i).click();
    await card('endings', memory.endings.indexOf(key)).click();
  }
  await modal('Finish game').waitFor();
  await capture('memory-complete');
  assert.equal((await read()).latest.correct, 3);
  assert.equal((await read()).latest.total, 4);
  const completions = await page.evaluate(() => window.events);
  assert.equal(completions.length, 1);
  assert.equal(completions[0].score, 75);
  await inside('Finish game');
  await closed();
  assert.equal((await read()).practice, undefined);
  await open(320, 'ar', 'mushaf', '&student=arabic');
  await click('مؤقّت التلاوة');
  await modal('ابدأ المؤقّت').waitFor();
  await capture('timer-ar');
  await inside('إغلاق');
  await closed();
  await click('التفسير');
  await dialog.getByTestId('learn-tafsir').waitFor();
  await capture('tafsir-ar');
  await inside('إخفاء');
  await inside('اكشف الكلمة ١');
  await capture('hidden-ar');
  await inside('إغلاق');
  await closed();
  await click('الألعاب');
  await page.getByRole('radio', { name: 'بطاقات الذاكرة' }).click();
  await click('٤');
  await click('ابدأ اللعبة');
  await card('openings', 0).click();
  await capture('memory-ar');
}

async function answerFeedback(page, open, capture) {
  console.log('Exact correct answers, retry, Arabic and English, narrow and desktop');
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', { name, exact: true });
  const deck = id => page.evaluate(id => {
    const book = JSON.parse(localStorage.getItem('@awtad/study/v1/' + id + '/notebook'));
    return window.quizQuestions(book.practice);
  }, id);
  for (const [lang, width] of [['ar', 320], ['en', 1366]]) {
    const ar = lang === 'ar';
    const id = 'feedback-' + lang;
    await open(width, lang, 'games', '&student=' + id);
    await capture('games-' + lang + '-feedback');
    await button(ar ? '٣' : '3').click();
    await button(ar ? 'ابدأ اللعبة' : 'Start game').click();
    const check = button(ar ? 'تحقّق من الإجابة' : 'Check answer');
    await check.waitFor();
    const questions = await deck(id);
    assert.equal(questions.length, 3);
    const q = questions[0];
    const word = q.options[q.answer[0]];
    const solution = dialog.getByTestId('learn-correct-word');
    const chosen = dialog.getByTestId('learn-chosen-word');
    const wrongWord = q.options[(q.answer[0] + 1) % q.options.length];
    assert.equal(await solution.count(), 0);
    await button(ar ? 'إغلاق' : 'Close').focus();
    await page.keyboard.press(String((q.answer[0] + 1) % q.options.length + 1));
    await page.keyboard.press('Enter');
    await dialog.getByText(ar ? 'الكلمة الصحيحة هي' : 'The correct word is', { exact: true }).waitFor();
    assert.equal(await solution.textContent(), word);
    assert.equal(await chosen.textContent(), wrongWord);
    assert.equal(await dialog.getByTestId('learn-answer-in-ayah').textContent(), word);
    assert.equal(await dialog.getByText(q.explanation, { exact: true }).textContent(), q.explanation);
    await button(ar ? 'استمع للإجابة' : 'Listen to the answer').waitFor();
    await capture('quiz-wrong-' + lang);
    await page.evaluate(() => {
      window.Audio = class {
        play() { window.playedAnswer = this.src; this.onplaying?.(); return Promise.resolve(); }
        pause() {}
        removeAttribute() {}
        load() {}
      };
    });
    await button(ar ? 'استمع للإجابة' : 'Listen to the answer').click();
    const track = q.targetKey.split(':').map(n => n.padStart(3, '0')).join('');
    assert.ok((await page.evaluate(() => window.playedAnswer)).endsWith('/' + track + '.mp3'));
    await button(ar ? 'إيقاف' : 'Stop').click();
    await button(ar ? 'إغلاق' : 'Close').click();
    await page.reload();
    await page.getByText(ar ? 'السؤال ١ من ٣' : 'Question 1 of 3', { exact: true }).waitFor();
    await button(ar ? 'أكمل التدريب' : 'Resume').click();
    assert.equal(await solution.textContent(), word);
    assert.equal(await chosen.textContent(), wrongWord);
    const next = button(ar ? 'السؤال التالي' : 'Next question');
    for (const item of questions.slice(1)) {
      await next.click();
      await check.waitFor();
      await page.keyboard.press(String(item.answer[0] + 1));
      await check.click();
      assert.equal(await solution.textContent(), item.options[item.answer[0]]);
    }
    await button(ar ? 'اعرض النتيجة' : 'See results').click();
    await button(ar ? 'أعد الأسئلة الصعبة' : 'Retry missed questions').click();
    await check.waitFor();
    await page.keyboard.press(String(q.answer[0] + 1));
    await check.click();
    assert.equal(await solution.textContent(), word);
    await button(ar ? 'اعرض النتيجة' : 'See results').click();
    await capture('quiz-retry-complete-' + lang);
    await button(ar ? 'إنهاء اللعبة' : 'Finish game').click();
    assert.deepEqual(await page.evaluate(() => window.events.map(e => e.score)), [67, 100]);
  }
  for (const [id, title] of [['order', 'Put ayahs in order'], ['next', 'What comes next?'], ['listen', 'Listen and continue']]) {
    await open(320, 'en', 'games', '&student=' + id);
    await page.getByRole('radio', { name: title, exact: true }).click();
    await button('Start game').click();
    await button('Check answer').waitFor();
    const [q] = await deck(id);
    const wrong = id === 'order' ? q.answer.slice().reverse() : [(q.answer[0] + 1) % q.options.length];
    for (const i of wrong) await page.keyboard.press(String(i + 1));
    await button('Check answer').click();
    await dialog.getByText(id === 'order' ? 'Check the correct order' : 'The correct answer is', { exact: true }).waitFor();
    const text = await dialog.innerText();
    let last = -1;
    for (const line of q.explanation.split('\n')) {
      const index = text.indexOf(line);
      assert.ok(index > last, id + ' must show the original ayahs in canonical order');
      last = index;
    }
    await capture('quiz-' + id + '-feedback');
    await button('Close').click();
  }
}

async function interactions(page, open, capture) {
  await open(390, 'en', 'mushaf');
  const source = page.getByRole('link', { name: 'Quran text by Tanzil Project' });
  assert.match(await source.getAttribute('href'), /^https:\/\/tanzil\.net/);
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const click = name => button(name).click();
  const dialog = page.getByRole('dialog');
  const modal = name => dialog.getByRole('button', { name, exact: typeof name === 'string' });
  const radio = name => page.getByRole('radio', { name, exact: true });
  const notebook = () => page.evaluate(() => JSON.parse(localStorage.getItem('@awtad/study/v1/test/notebook')));
  const board = () => page.evaluate(() => JSON.parse(localStorage.getItem('@awtad/study/v1/test/board/67:1')));
  const events = () => page.evaluate(() => window.events);
  const escape = async () => { await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); };
  const expectText = text => page.getByText(text, { exact: true }).first().waitFor();
  console.log('Reader settings and chosen ayah');
  await page.getByRole('button', {name: /^Change reciter .+/}).click();
  await modal('Back to reader').waitFor();
  await capture('audio-settings');
  await radio('Only the selected ayah').click();
  await modal('Plays per ayah 5').click();
  await modal('Back to reader').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await notebook()).audio.repeat, 5);
  await page.getByTestId('learn-ayah-67:2').click();
  assert.equal((await notebook()).position.key, '67:2');
  await click('Bookmark');
  await click('Mark words');
  await modal('Back to reader').waitFor();
  await capture('mark-words');
  await modal(/^3 ·/).click();
  await modal('Back to reader').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual((await notebook()).bookmarks, ['67:2']);
  assert.equal((await notebook()).words[0].word, 3);
  await click('One ayah');
  await click('Next ayah');
  assert.equal((await notebook()).position.key, '67:3');
  await capture('single-view');
  await escape();
  await click('Mark passage read');
  assert.equal((await events())[0].type, 'read');
  assert.equal((await notebook()).read.length, 5);
  await click('Change passage');
  const search = page.getByRole('textbox', { name: 'Surah or ayah' });
  await search.fill('٢:٢٥٥');
  await capture('search-reference');
  await search.press('Enter');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await notebook()).position.key, '2:255');
  await click('Change passage');
  await search.fill('الفاتحة');
  await search.press('ArrowDown');
  await search.press('Enter');
  await modal('Open full surah').waitFor();
  await capture('range-picker');
  const from = page.getByRole('textbox', { name: 'From ayah' });
  const to = page.getByRole('textbox', { name: 'To ayah' });
  await from.fill('٧');
  await to.fill('٢');
  assert.ok(await modal('Open selected ayahs').isDisabled());
  await from.fill('١');
  await modal('Open selected ayahs').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual((await notebook()).position.passage, { kind: 'range', surah: 1, from: 1, to: 2 });
  await click('Change passage');
  await modal('Index').click();
  await page.getByRole('textbox', { name: 'Page number from 1 to 604' }).fill('604');
  await modal('Open').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await notebook()).position.passage.page, 604);
  await click('My lesson');
  assert.equal((await notebook()).position.key, '67:1');
  console.log('Board gestures, Undo, persistent notes, marks and per-student storage');
  await click('Board');
  const area = page.getByTestId('learn-ink');
  await area.scrollIntoViewIfNeeded();
  const bounds = await area.boundingBox();
  assert.ok(bounds);
  await page.mouse.move(bounds.x + 50, bounds.y + 30);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 150, bounds.y + 98, { steps: 12 });
  await page.mouse.move(bounds.x + 197, bounds.y + 25, { steps: 13 });
  await page.mouse.up();
  await capture('board-drawn');
  assert.equal((await board()).art.strokes.length, 1);
  await click('Undo');
  assert.equal((await board()).art.strokes.length, 0);
  await click('Redo');
  await click('Clear drawing');
  await modal('Keep drawing').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await board()).art.strokes.length, 1);
  await click('Hide practice words');
  assert.ok((await board()).art.covered.length > 0);
  await click('Reveal word 1');
  const note = page.getByRole('textbox', { name: 'My notes on this ayah' });
  await note.fill('Private synthetic note');
  await click('Next ayah');
  await note.waitFor();
  assert.equal(await note.inputValue(), '');
  await click('Previous ayah');
  await note.waitFor();
  assert.equal(await note.inputValue(), 'Private synthetic note');
  await click('Grid');
  await click('Text');
  await click('Add text');
  await dialog.getByRole('textbox', { name: 'Text on the board' }).fill('مراجعة');
  await modal('Place text').click();
  await dialog.waitFor({ state: 'hidden' });
  await click('Insert ayah');
  await modal(/^Insert Al-Mulk · Ayah 2/).click();
  await dialog.waitFor({ state: 'hidden' });
  const art = (await board()).art;
  assert.equal(art.ayah, '67:2');
  assert.equal(art.labels[0].text, 'مراجعة');
  assert.equal(art.paper, 'grid');
  await click('Draft for teacher');
  await page.waitForFunction(() => window.drafts.length === 1, undefined, { timeout: 12000 });
  const png = await page.evaluate(async () => {
    const image = new Image();
    image.src = window.drafts[0];
    await image.decode();
    return { prefix: image.src.slice(0, 30), width: image.naturalWidth, height: image.naturalHeight };
  });
  assert.match(png.prefix, /^data:image\/png;base64,iVBOR/);
  assert.ok(png.width >= 700 && png.height > 400);
  assert.equal((await events()).length, 1);
  await click('Enlarge');
  await modal('Close').waitFor();
  await capture('board-full');
  await escape();
  await open(360, 'en', 'board', '&student=other');
  await note.waitFor();
  assert.equal(await note.inputValue(), '');
  await open(1366, 'en', 'link');
  console.log('Linking two ayahs with the lantern path');
  await click('Reciter & repeats');
  await radio('Play once per tap').click();
  await modal('Back to practice').click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await button('Listen once').waitFor();
  const pairMode = radio('Link to the next ayah');
  assert.equal(await pairMode.getAttribute('aria-checked'), 'true');
  await radio('One ayah').click();
  await click('I recited it');
  assert.equal((await notebook()).lanterns.counts['67:1'], 1);
  await pairMode.click();
  assert.equal((await notebook()).lanterns.counts['67:1+'], undefined);
  await click('I recited it');
  await click('I recited it');
  assert.equal((await notebook()).lanterns.counts['67:1+'], 2);
  await click('Undo');
  await click('I recited it');
  await click('I recited it');
  await expectText('You made it!');
  await capture('mosque-complete');
  assert.equal((await events())[0].type, 'review');
  await click('Continue to next ayah');
  assert.equal((await notebook()).position.key, '67:2');
  console.log('Quiz, pause, resume and results');
  await open(390, 'en', 'games');
  await click('3');
  await click('Start game');
  await modal('Check answer').waitFor();
  await capture('quiz-begin');
  await page.keyboard.press('1');
  await modal('Check answer').click();
  await modal('Next question').click();
  await escape();
  assert.equal((await notebook()).practice.answers.length, 1);
  await page.reload();
  await click('Resume');
  for (let i = 1; i < 3; ++i) {
    await modal('Check answer').waitFor();
    await page.keyboard.press('1');
    await modal('Check answer').click();
    await modal(i === 1 ? 'Next question' : 'See results').click();
  }
  await capture('quiz-result');
  await modal('Finish game').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await events())[0].type, 'quiz');
  assert.equal((await notebook()).latest.total, 3);
  assert.equal((await notebook()).practice, undefined);
  await click('Review passage');
  await modal('Reveal ayah').click();
  await modal('Try again').click();
  await escape();
  assert.equal((await notebook()).practice.attempts, 1);
  await click('Resume');
  for (let i = 0; i < 5; i++) {
    await modal('Reveal ayah').click();
    await modal('I know it').click();
  }
  await modal('Finish review').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await events())[1].type, 'review');
  await open(320, 'ar', 'mushaf', '&lesson=short');
  await click('تغيير الورد');
  await modal('دفتري').click();
  await capture('saved-tabs');
  await escape();
}

run().catch(err => { console.error(err.stack); process.exitCode = 1; });
