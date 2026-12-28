# UI architecture and design system

This is the contract between the app shell, the feature modules and the shared components. It covers who owns what, how screens read and save data, and how they should look and behave. See [auxiliary workflows](modules.md) for the record rules of each module.

## Ownership

| Area | Owns |
| --- | --- |
| [`src/shell`](../src/shell/Frame.tsx) | Navigation, scrolling, page width, Back and section titles, the selected student, save feedback and save errors |
| [`src/core`](../src/core/types.ts) | Shared types, routes, sign-in state, storage and time helpers |
| [`src/ui`](../src/ui/index.tsx) | Shared components, colours and text direction |
| Feature folders such as `src/family`, `src/teacher`, `src/office` and `src/finance` | Their own screens, forms and rules |
| [`server`](server.md) | Permissions and final validation for connected schools |

Keep a change inside the module that owns it. Discuss changes to `src/core`, `src/ui` and the root configuration first, because every module depends on them.

## Screens and data

- A screen receives `ScreenProps` from [`src/core/types.ts`](../src/core/types.ts). The roles are visitor, parent, teacher, coordinator and manager.
- Treat `data` and `actor` as read-only. Change records only through `save(changes)`. It writes the whole batch or nothing, and each change includes the full record and its key.
- `save` resolves to `false` on failure and the shell keeps the error on screen. Keep whatever the user typed.
- Dates are `YYYY-MM-DD` and times are `HH:mm` in `Africa/Cairo`. `createdAt` is an ISO timestamp. Use the helpers in [`src/core/time.ts`](../src/core/time.ts), including `today`, `plusDays`, `dayLabel`, `timeLabel`, `normalize` for forgiving Arabic search, and `uid` for new IDs.
- Teacher scores run from 0 to 10. An empty score is different from zero.
- Use synthetic data in examples, tests and screenshots. Never commit school records or credentials.
- Show a preview and wait for an explicit action before opening a chat, a payment app, an email or any other outside link.

## Shared components

Import these from [`src/ui/index.tsx`](../src/ui/index.tsx). They follow the current language on their own.

| Component | Use |
| --- | --- |
| `Txt` | All text. Set `heading` for titles and `natural` for content that may be in either language. |
| `Stack`, `Row`, `Split`, `Card` | Layout. `Row` follows the reading direction. `Split` becomes one column on narrow screens. |
| `Button`, `Choice`, `Touch`, `Tile` | Actions. `Button` has the variants `primary`, `outline`, `soft`, `text` and `danger`. |
| `Field` | Text input with a visible label, a hint and an error |
| `Tag`, `NoticeBox`, `Empty`, `Section`, `Line` | Status, messages, empty states and section headings |

Take colours from `c` and `accents` in [`src/ui/palette.ts`](../src/ui/palette.ts). Each accent has one meaning across the app. Keep the word and icon on screen too, so colour is never the only signal. The registered fonts are `Awtad`, `AwtadMedium`, `AwtadBold` and `AwtadQuran`. Import icons by name from `lucide-react-native`.

## Layout and accessibility

- Design for phones from 320 pixels wide, tablets and desktop browsers, with no horizontal overflow. Content is at most 1150 pixels wide. The side menu appears from 1024 pixels.
- Arabic runs right to left and English left to right. React Native keeps a left-to-right base, so use `Row` or `useLayout().dir` rather than a fixed row direction.
- Every field has a visible label and every action has text. Touch targets are at least 44 pixels high.
- Build screens with React Native components. Do not use a WebView.

## Before you submit a change

Run the type check and tests from the project folder.

```bat
cd /d "C:\path\to\awtad-academy"
npm run typecheck
cd /d "C:\path\to\awtad-academy"
npm test
```

Changes to `src`, `packages`, `assets` or the root configuration also need a new [web build](web.md) and [Android build](native-build.md) before a release.
