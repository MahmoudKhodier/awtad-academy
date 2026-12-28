import test from 'node:test';
import assert from 'node:assert/strict';
import { getAyah, getRange } from '../../../packages/quran';
import { attachmentInfo, maxBytes } from '../../community/attachment';
import { boardImage } from '../BoardImage';
import { ayahLayout, captionAt, captionLayout, placeCaption, positionCaption, textDirection, withAyah } from '../BoardText';
import {
  addPoint, boardHeight, boardWidth, clearDrawing, erase, hasContent, hasDrawing, labelLimit,
  markers, noInk, palette, papers, pointAt, restoreBoard, strokeLimit, strokePath,
  strokeWidth, textLimit, toggleBrush, widths, type Caption, type Stroke,
} from '../ink';
import { createDocumentStore, studentKey } from '../storage';

const ayah = getAyah(1, 1)!;
const line: Stroke = { ink: 'blue', width: 6, points: [10, 30, 970, 30] };
const dot: Stroke = { ink: 'green', width: 11, points: [140, 600] };

test('Ink coordinates scale independently of device size and clip strokes to the canvas', () => {
  assert.deepEqual(pointAt(120, 60, 240, 120), [boardWidth / 2, boardHeight / 2]);
  assert.deepEqual(pointAt(-5, 400, 200, 124), [0, boardHeight]);
  assert.equal(pointAt(1, 1, 0, 10), undefined);
  assert.equal(pointAt(Infinity, -1, 20, 20), undefined);
  assert.deepEqual(pointAt(200, 124, 200, 124), [boardWidth, boardHeight]);
});

test('Single dots, quick lines, long curves and erasing the middle of a segment are supported', () => {
  let p = addPoint([], [10, 10]);
  assert.equal(addPoint(p, [11, 10]), p);
  assert.equal(strokePath(p), '');
  assert.equal(strokePath(line.points), 'M10 30L970 30');
  for (let i = 0; i < 2000; i++) p = addPoint(p, [i % boardWidth, i % boardHeight]);
  assert.ok(p.length <= 480);
  assert.ok(strokePath(p).includes('Q'));
  assert.ok(Math.hypot(p[p.length - 2] - 999, p[p.length - 1] - 139) < 2.4);
  const strokes = [line, dot];
  assert.equal(erase(strokes, [500, 500]), strokes);
  assert.deepEqual(erase(strokes, [400, 30]), [dot]);
  assert.deepEqual(erase(strokes, [140, 599]), [line]);
  assert.deepEqual(erase(strokes, [450, 500], [450, 0]), [dot]);
  assert.deepEqual(erase(strokes, [900, 600], [0, 600]), [line]);
  assert.equal(erase(strokes, [600, 90], [50, 90]), strokes);
});

test('A saved board round-trips its own verse marks without storing Quran words', () => {
  const blank = restoreBoard(null, ayah);
  assert.equal(hasContent(blank), false);
  const art = toggleBrush(toggleBrush(noInk(), 'covered', 1), 'highlight', 4);
  const board = { ...blank, note: 'راجع المخارج', art: { ...art, strokes: [line, dot] } };
  assert.ok(hasContent(board));
  const encoded = JSON.stringify(board);
  assert.equal(encoded.includes(ayah.text), false);
  assert.deepEqual(restoreBoard(JSON.parse(encoded), ayah), board);
  assert.deepEqual(toggleBrush(art, 'covered', 1).covered, []);
  assert.deepEqual(restoreBoard({
    version: 1, art: {
      highlight: ['x', 1, 1, 500], covered: [0, -99],
      strokes: [null, { ...dot, ink: 'bad' }, { ...line, points: [1, 2, 3] }, line],
    },
  }, ayah), { version: 1, note: '', art: { ...noInk(), highlight: [1], strokes: [line] } });
});

test('Legacy boards restore as lined, with every original pen width and note intact', () => {
  const art = { highlight: [2], covered: [1], strokes: [line, dot] };
  const old = { version: 1, note: 'my old note', art };
  assert.deepEqual(restoreBoard(old, ayah), { ...old, art: { ...noInk(), ...art } });
});

test('All pigments, marker and pen sizes, papers and positioned text survive storage', () => {
  assert.equal(palette.length, 7);
  assert.equal(widths.length, 4);
  assert.deepEqual(papers, ['plain', 'lined', 'grid']);
  const strokes = palette.flatMap(ink => widths.flatMap(width => {
    const pen = { ...line, ink, width };
    const marker: Stroke = { ...pen, marker: true };
    assert.ok(markers[ink]);
    assert.ok(strokeWidth(marker) > strokeWidth(pen));
    return [pen, marker];
  }));
  const labels: Caption[] = [{ text: 'تدريب ١', ink: 'violet', at: [400, 260] }];
  for (const paper of papers) {
    const board = { ...restoreBoard(null, ayah), art: { ...noInk(), strokes, paper, labels, ayah: '2:255' } };
    const json = JSON.stringify(board);
    assert.ok(!json.includes(getAyah(2, 255)!.text));
    assert.deepEqual(restoreBoard(JSON.parse(json), ayah), board);
  }
  const broad: Stroke = { ...line, width: 18, marker: true };
  assert.deepEqual(erase([line, broad], [90, 67]), [line]);
  assert.deepEqual(erase([{ ...dot, marker: true }], [160, 580]), []);
});

test('A board containing just a label or verse is saved. Clear leaves paper, word marks and notes intact', () => {
  const blank = restoreBoard(null, ayah);
  const labels: Caption[] = [{ text: 'Review', ink: 'black', at: [100, 300] }];
  assert.ok(hasContent({ ...blank, art: { ...noInk(), labels } }));
  assert.ok(hasContent({ ...blank, art: { ...noInk(), ayah: '1:2' } }));
  const art = { ...noInk(), paper: 'grid' as const, highlight: [1], covered: [2], strokes: [dot], labels, ayah: '1:2' };
  const board = { ...blank, note: 'private', art };
  const cleared = { ...board, art: clearDrawing(board.art) };
  assert.equal(hasDrawing(cleared.art), false);
  assert.equal(hasContent(cleared), true);
  assert.deepEqual(cleared, { ...blank, note: 'private', art: { ...noInk(), paper: 'grid', highlight: [1], covered: [2] } });
  assert.ok(hasDrawing(board.art), 'undo snapshot is untouched');
});

test('Corrupt or excessive drawing data is discarded and unknown properties do not accumulate', () => {
  const label = { text: 'okay', ink: 'blue', at: [120, 80] };
  const board = restoreBoard({ version: 1, art: {
    paper: 'invalid', ayah: '2:287',
    strokes: [{ ...dot, width: 4 }, { ...dot, marker: 'yes' }, { ...dot, ink: '__proto__' },
      { ...dot, points: [1001, 70] }, { ...dot, points: [1, -1] }, { ...dot, points: Array(482).fill(2) },
      ...Array(strokeLimit + 2).fill({ ...line, extra: 'discard me' })],
    labels: [null, {}, { ...label, text: ' ' }, { ...label, text: 'a'.repeat(textLimit + 1) },
      { ...label, ink: 'constructor' }, { ...label, at: [NaN, 4] }, { ...label, at: [1, 2, 3] },
      ...Array(labelLimit + 9).fill({ ...label, extra: 'discard me' })],
  } }, ayah);
  assert.deepEqual(board.art, {
    ...noInk(), strokes: Array(strokeLimit).fill(line), labels: Array(labelLimit).fill(label),
  });
});

test('Labels remain inside the board after moving to its corners. The top label takes the tap', () => {
  assert.equal(textDirection('١ · مراجعة — Review'), 'rtl');
  assert.equal(textDirection('1 · Review — مراجعة'), 'ltr');
  assert.equal(textDirection('2:255 · Tanzil.net'), 'ltr');
  const original: Caption = { text: 'مراجعة يومية · Daily practice', ink: 'teal', at: [300, 250] };
  for (const x of [0, boardWidth]) for (const y of [0, boardHeight]) {
    const moved = positionCaption(original, [x, y]);
    const box = captionLayout(moved);
    assert.ok(box.x - box.halfWidth >= 0 && box.x + box.halfWidth <= boardWidth);
    assert.ok(box.y - box.halfHeight >= 0 && box.y + box.halfHeight <= boardHeight);
    assert.equal(captionAt([moved, moved], moved.at), 1);
    assert.equal(captionAt([moved], [boardWidth - x, boardHeight - y]), -1);
    assert.deepEqual(original.at, [300, 250]);
  }
  for (const text of ['WWWWWWWWW '.repeat(8).trim(), 'م'.repeat(textLimit), 'M'.repeat(textLimit)]) {
    const box = captionLayout({ ...original, text, at: [0, boardHeight] });
    assert.ok(box.x - box.halfWidth >= 0 && box.x + box.halfWidth <= boardWidth);
    assert.ok(box.y - box.halfHeight >= 0 && box.y + box.halfHeight <= boardHeight);
    assert.equal(box.lines.join(' '), text);
  }
});

test('Adding text without tapping uses the space below an inserted ayah and previous labels', () => {
  const art = { ...noInk(), ayah: '67:1' };
  const label: Caption = { text: 'Practice', at: [500, 310], ink: 'green' };
  const first = placeCaption(art, label);
  const second = placeCaption({ ...art, labels: [first] }, label);
  const height = captionLayout(first).halfHeight;
  assert.ok(first.at[1] - height >= ayahLayout(getAyah(67, 1)!).bottom);
  assert.ok(second.at[1] - height > first.at[1] + height);
  assert.ok(second.at[1] + height < 570);
});

test('Inserting a verse after adding text repositions only automatic labels, even after a reload', () => {
  const blank = noInk();
  const label = placeCaption(blank, { text: 'مراجعة', ink: 'green', at: [500, 310] });
  const pinned = positionCaption(label, [120, 130]);
  assert.equal(pinned.auto, undefined);
  const initial = { ...blank, labels: [label, pinned], strokes: [line] };
  const board = restoreBoard({ version: 1, art: initial }, ayah);
  const inserted = withAyah(board.art, '67:2');
  const layout = captionLayout(inserted.labels[0]);
  assert.ok(layout.y - layout.halfHeight >= ayahLayout(getAyah(67, 2)!).bottom);
  assert.equal(inserted.labels[0].auto, true);
  assert.deepEqual(inserted.labels[1], pinned);
  assert.deepEqual(inserted.strokes, [line]);
  assert.deepEqual(board.art, initial);
  assert.deepEqual(withAyah(inserted).labels, inserted.labels);
});

test('All 6,236 inserted ayahs fit above the source line with original words and diacritics', () => {
  const verses = getRange('1:1', '114:6');
  assert.equal(verses.length, 6236);
  for (const verse of verses) {
    const layout = ayahLayout(verse);
    assert.equal(layout.lines.join(' '), verse.text, verse.key);
    assert.ok(layout.bottom <= boardHeight - 58, verse.key);
    assert.ok(layout.first > (verse.bismillah ? 92 : 20), verse.key);
  }
});

test('PNG export scales down to fit the message limit and rejects missing or invalid images', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const attempts: number[] = [];
  const result = await boardImage({
    toDataURL(send, options) {
      assert.equal(options.height / options.width, boardHeight / boardWidth);
      attempts.push(options.width);
      send(attempts.length === 1 ? png + 'A'.repeat(maxBytes * 4 / 3) : '\n' + png + '\n');
    },
  }, 2);
  assert.deepEqual(attempts, [800, 500]);
  assert.equal(result, 'data:image/png;base64,' + png);
  assert.equal(attachmentInfo(result)?.mime, 'image/png');
  await assert.rejects(boardImage({ toDataURL: send => send('') }));
  await assert.rejects(boardImage({ toDataURL: send => send('iVBORw0KGgo?') }));
  await assert.rejects(boardImage({ toDataURL: () => { throw new Error('Unavailable'); } }));
});

test('Rapid saves are ordered, coalesced and isolated across pupils and ayahs', async () => {
  const first = studentKey('test/one') + 'board/2:2';
  const second = studentKey('test') + 'board/2:2';
  const third = studentKey('test/one') + 'board/2:3';
  assert.notEqual(first, second);
  assert.notEqual(first, third);
  const values = new Map<string, string>();
  const writes: string[] = [];
  let allow: () => void = () => {};
  const gate = new Promise<void>(resolve => { allow = resolve; });
  const store = createDocumentStore({
    getItem: async k => values.get(k) ?? null,
    setItem: async (k, v) => {
      writes.push(v);
      if (v === 'first') await gate;
      values.set(k, v);
    },
  });
  const a = store.put(first, 'first');
  await Promise.resolve();
  const b = store.put(first, 'intermediate');
  const c = store.put(first, 'latest');
  await Promise.all([store.put(second, 'other student'), store.put(third, 'other ayah')]);
  assert.equal((await store.get(first)).value, 'latest');
  assert.equal((await store.get(second)).value, 'other student');
  assert.equal((await store.get(third)).value, 'other ayah');
  allow();
  await Promise.all([a, b, c]);
  assert.equal(values.get(first), 'latest');
  assert.ok(!writes.includes('intermediate'));
});

test('Failed writes stay recoverable during the current app session', async () => {
  let fail = true;
  let latest: string | null = 'earlier';
  const memory = createDocumentStore({
    getItem: async () => latest,
    setItem: async (_, v) => {
      if (fail) throw new Error('full');
      latest = v;
    },
  });
  assert.equal(await memory.put('test', 'recent'), false);
  const unsaved = await memory.get('test');
  assert.equal(unsaved.value, 'recent');
  assert.equal(unsaved.unsaved, true);
  fail = false;
  assert.equal(await memory.put('test', unsaved.value!), true);
  assert.equal((await memory.get('test')).unsaved, false);
  assert.equal(latest, 'recent');
});
