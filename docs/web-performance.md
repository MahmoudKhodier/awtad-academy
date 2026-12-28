# Production web bundle

The [web release command](web.md) applies two optimizations to both the demo and connected exports. Android, iOS and the Expo development server keep their existing Metro settings.

* The exporter sets `AWTAD_WEB_RELEASE=1` privately for its web-only child process. Leave it unset in the shell and dotenv files. Metro keeps its regular minifier options and switches `output.ascii_only` to `false`. Serve the JavaScript as UTF-8. The complete Quran, search edition, metadata, commentary and fonts remain available offline.
* For web, Metro resolves the bare `lucide-react-native` import to [a generated list of re-exports](../tools/web/icons.generated.js). Each name points to the original package module. For example, `AlertCircle` and `CircleAlert` share the same component. All other requests use the regular resolver.

Each build uses a fresh temporary cache. The web cache key also includes the optimization version, generated file contents and normalized public API origin. The release checks the requested origin in the packaged client before publishing. The existing packager computes asset revisions, integrity hashes and the worker version from the final files.

## Updating icons

Use named imports from `lucide-react-native`. Mark type imports explicitly, for example `import { Camera, type LucideIcon } from 'lucide-react-native'`. After adding or removing an icon or updating Lucide, regenerate the file in Windows Command Prompt and include it with the change.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/icons.mjs --write
```

[The generator](../tools/web/icons.mjs) reads named value imports and re-exports in `index.ts`, `App.tsx`, `src` and `packages`, skipping tests, scripts and native-specific files. It looks up aliases in the installed package's ESM entry, sorts and groups names, and includes the package license. The strict-mode directive keeps the license attached when Metro transforms re-exports. Review the generated diff when upgrading Lucide or Expo.

Every release checks the file before Metro starts. Unknown value names, namespace access, dynamic imports and stale output fail the build. Run these checks without exporting or replacing the published site.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/icons.mjs
cd /d "C:\path\to\awtad-academy"
node --test --test-concurrency=1 tools/web/icons.test.mjs tools/web/build.test.mjs tools/web/package.test.mjs
```

For a local demo export in a separate directory, clear the school origin for this shell.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_PUBLIC_AWTAD_API=" && node tools/web/build.mjs --demo --dist .work/web-release/performance/dist
```

## Local measurements

These Expo SDK 54 demo exports were built on 26 December 2026 with Node 26.13.0 and one Metro worker. The table compares packaged releases `bd37e771e16fd9e7f51f` and `bbe0d32075d0168a6244`. Sizes vary with application edits. Compression figures use Node on the local entry file and depend on the host's compression settings in production.

| Metric | Before | Optimized |
| --- | ---: | ---: |
| JavaScript bytes | 16,619,968 | 6,236,089 |
| JavaScript gzip level 6 bytes | 2,060,529 | 1,479,671 |
| JavaScript Brotli quality 5 bytes | 2,175,409 | 1,323,498 |
| All 11 offline files in bytes | 17,601,159 | 7,217,280 |
| Metro modules | 2,102 | 618 |
| Distinct Lucide components | 1,611 | 129 |

Local median time to decode, compile and run the entry through root registration fell from 314 ms to 116 ms. The test alternated 13 runs per release after two warmups in fresh Node VM contexts on a Core Ultra 9 275HX with compilation caching disabled and explicit garbage collection. It excludes browser rendering, network, font loading and service-worker installation.

The emitted demo and synthetic connected entries were executed locally. Checks covered the inlined API, all four Quran payloads against local sources, all 6,236 verses and commentary lookups including footnotes, all 133 Lucide names and alias identities, the license, four byte-identical fonts and all 11 offline integrity hashes. Two subsequent demo builds on unchanged source produced the same entry hash and worker release.
