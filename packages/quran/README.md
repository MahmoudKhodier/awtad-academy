# Awtad Quran reader and practice

This TypeScript package contains the complete Arabic Quran, Al-Muyassar commentary, a local index and practice logic for the web and native clients. Import through `packages/quran/index.ts`. Reading, looking up a passage or its tafsir, searching and practising require no network access after the bundle is loaded. Audio uses EveryAyah when the learner chooses to listen.

## Text and attribution

The displayed text is [Tanzil Project](https://tanzil.net/) Uthmani 1.1 with pause marks, sajdah signs and tatweel under superscript alefs. Search accepts both that spelling and the Tanzil Simple Clean 1.1 edition. Both datasets retain the original Unicode strings and full copyright notices. The structural index is based on [Tanzil Quran metadata 1.0](https://tanzil.net/docs/quran_metadata), © 2008–2009 Tanzil.info, CC BY.

Keep a visible link to [Tanzil Project](https://tanzil.net/) wherever the text is read. A suitable Arabic label is «النص القرآني من مشروع تنزيل». Preserve the notices in both JSON files and follow the [Tanzil terms of use](https://tanzil.net/docs/text_license). Check [published updates](https://tanzil.net/updates/) before changing editions.

- Render `Ayah.text` verbatim. The controls, verse number, translation labels and learner notes belong outside that text.
- Render `Ayah.bismillah` as a separate, unnumbered opening when present. It is absent for Al-Fatiha, whose first numbered ayah already contains it, and At-Tawba. Keep the source spellings for At-Tin and Al-Qadr.
- The 604 page numbers identify Madinah mushaf boundaries. Responsive line wrapping is determined by the reader and font.
- In exercises a covered word is shown as an ellipsis. Show the full correct verse after the response and keep incorrect options separate.
- Nine recording choices cover Mahmoud Khalil Al-Husary (standard, Mujawwad and teaching), Muhammad Siddiq Al-Minshawy, Mishary Rashid Alafasy, Abdul Basit Abdus Samad, Maher Al-Muaiqly, Abdul Rahman Al-Sudais and Muhammad Ayyoub. Only external stream references are provided. Availability depends on [EveryAyah](https://everyayah.com/).

### Arabic tafsir

The [Arabic Al-Muyassar edition](https://quranenc.com/ar/browse/arabic_moyassar) comes from the King Fahd Complex for Printing the Holy Quran in Madinah, via **QuranEnc.com, V1.0.1**. QuranEnc lists `arabic_moyassar` in its translations catalog. The [published terms](https://quranenc.com/en/home#terms) permit downloading and republishing this content unchanged. The original edition metadata and terms accompany all 6,236 entries in `data/muyassar.json`.

Display each full entry as returned. Some explanations cover multiple verses and repeat across the corresponding entries. Keep the publisher, source and version next to the text. Open the source page only at the reader’s request. Report any concerns about the publication to QuranEnc through its feedback channel without sharing learner information. Keep the edition up to date with the publisher’s releases. Do not display inappropriate advertising alongside the text.

## Public functions

Numbers start at 1, except choice indices and search offsets. Verse keys have the form `2:255`. Search accepts Western, Arabic-Indic and Persian digits. Invalid lookups return `undefined`. Invalid or reversed ranges return an empty array. All returned verse and surah records are frozen. List functions create a new array so a UI can sort, filter or paginate it without changing the source.

| Function | Result |
| --- | --- |
| `getSurah(id)`, `surahs` | Arabic name, English transliteration and meaning, size, first page, first juz and revelation type |
| `getAyah(surah, ayah)`, `getAyahByKey(key)`, `getAyahById(id)` | One of 6,236 verses with source text, global ID and location |
| `getTafsir(surah, ayah, lang?)` | Full Arabic commentary, localized title and attribution, version and a link to the specific verse. The source page language defaults to Arabic |
| `getAyahs(surah, from?, to?)`, `getRange(fromKey, toKey)` | Inclusive range within a surah or across chapters |
| `getPage(n)`, `getJuz(n)`, `getHizb(n)`, `getQuarter(n)` | A complete section in reading order. There are 604 pages, 30 juz, 60 hizb and 240 quarters |
| `searchSurahs(query)` | Exact, prefix and substring matches. Empty input returns all chapters |
| `searchAyahs(query, {surah?, juz?, offset?, limit?})` | Phrase or reference in Quran order. Supports آية الكرسي, البقرة ٢٥٥ and 2:255. Default limit 50, empty input returns no passages |
| `recitationUrl(surah, ayah, reciterId?)` | Validated HTTPS audio URL. Defaults to Husary. Invalid references and unknown reciters throw `RangeError` |
| `spokenWords(verse)`, `spokenWordCount(text)` | Keep standalone pause and sajdah signs in the display. Number only the spoken words, starting at 1 |
| `createQuestions(verses, mode, {count?, seed?, wordNumbers?})` | Up to five exercises by default. Reuse a seed and selection to reproduce their order |
| `checkAnswer(question, indices)` | Exact zero-based answer sequence |
| `createReview(keys)`, `rateReview(state, rating)` | JSON-safe study state. `pending[0]` is current. `again` records a mistake and moves it to the back, `good` marks it mastered |

The modes are `next`, `missing` and `order`. Linking and ordering require adjacent verses from one surah. Repeated cues include a `promptKey` for the reference and exclude other valid continuations from the distractors. If a short linking assignment has no usable distractor, other verses from the same surah supply choices. A one-word verse has no missing-word exercise. Empty selections yield no questions.

By default `missing` chooses one random word per eligible verse. Pass `wordNumbers: { '2:2': [2, 7], '2:3': [3] }` to practise the learner's specific marks. Only distinct valid positions in the selected verses are included. Multiple marks in the same verse can produce multiple questions. An empty mapping yields no questions. `Question.wordNumber` identifies the spoken word for marking the result. Distractors use words from the same surah, excluding visible words and other valid completions in that surah.

## Verification and updates

The following offline checks use Node 26 and the project's installed `tsx`. They round-trip both stored editions against SHA-256 digests of the original numbered downloads, check the 112 unnumbered openings and all section boundaries, and exercise every valid same-surah transition, ordering start and eligible missing-word verse.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node --import tsx --test tests/*.test.ts
```

Before a release, the extended offline audit tests every eligible spoken word as a target and searches for all 6,236 verses in both editions.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node --import tsx scripts/verify_exercises.ts
```

This optional read-only network check compares all chapter counts, page, juz, quarter and sajdah positions to [AlQuran.cloud](https://api.alquran.cloud/v1/meta). It compares seven tafsir samples with QuranEnc’s single-ayah API and the Arabic and English source pages. It also compares the EveryAyah manifest and checks audio headers at 1:1, 2:255 and 114:6 per reciter. This confirms availability at test time without downloading or evaluating the recordings.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node --use-system-ca --import tsx scripts/verify_sources.ts
```

To compare the package with the exact upstream editions, review the Tanzil terms first, then use Python 3.9 or later. The importer verifies pinned raw digests before parsing and checks the XML against separate numbered-text exports. It stores the source files under the ignored `.work/sources` folder.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
python scripts/import_quran.py --download --check
```

Omit `--download` to check against the local cache. Omit `--check` only when intentionally regenerating the three JSON files. A changed source hash requires review of the edition, notices and data before updating the pins. Do not edit verses by hand.

### Updating Al-Muyassar

Before distributing the app, check the local edition fingerprint and compare the publisher, version and terms against the current QuranEnc catalog.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node --use-system-ca scripts/import_tafsir.mjs --check-version
```

When a new edition is published, review the terms and update the version in the import script. Fetch a candidate through the [QuranEnc API](https://quranenc.com/en/home/api). The importer confirms each reference against the Tanzil index, keeps the original explanation and any notes, and checks the release again after downloading all 114 chapters.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node --use-system-ca scripts/import_tafsir.mjs --download
```

Review `.work/muyassar.json` and the reported digest before changing the pin and test fixtures. Update the bundled edition only after the review, then repeat the offline and live checks above.

```bat
cd /d "C:\path\to\awtad-academy\packages\quran"
node scripts/import_tafsir.mjs --install
```
