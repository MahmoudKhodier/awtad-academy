# Whiteboard

## Using the board

Each student has a local board for each ayah. Previous ayah, Next ayah and Saved boards switch between them. Pen and marker settings stay separate while moving through the current passage.

- **Pen** and **Marker** each offer seven colors and four widths. The marker is translucent. A tap leaves a dot. Drag the eraser across a stroke to remove the whole stroke.
- **Text** lets the student tap a position, type a label and choose a color. Tap an existing label to edit or delete it, or drag it to move it. **Add text** places a label automatically and also works from a keyboard. Automatic labels move below a new ayah when space allows. Dragging pins a label in place. Enter places the text. In a browser the arrow keys move through tools, colors and widths in their visible order.
- **Insert ayah** opens the current passage, with the active ayah first. Search by ayah number or Arabic text. Inserting, replacing or removing this reference leaves the current board and reading position in place. The board displays one reference at a time, with the opening basmala on its own line when applicable. The text comes from the bundled [Tanzil Project](https://tanzil.net/) edition.
- **Plain**, **Lined** and **Grid** change the paper. **Enlarge** uses the same board and history. **Close** returns to the lesson.
- **Undo** and **Redo** cover drawing, text, the inserted ayah, paper changes and word practice. **Clear drawing** asks before removing strokes, placed text and the inserted ayah. Paper, private notes and word practice stay intact. Undo also restores a cleared drawing.

## Saving an image and preparing a draft

The exported PNG contains the paper, inserted ayah and source, strokes and placed text. Notes, word practice, account details, lesson controls and the toolbar stay outside the image. Saving an image or preparing a draft requires at least one stroke, placed label or inserted ayah.

| Action | Result |
| --- | --- |
| Save image on the web | Starts a PNG download. |
| Save image on Android | Opens the system folder picker and writes a PNG to the chosen folder. Cancelling leaves the board intact. |
| Save image on iOS | Opens the system sheet with a temporary PNG. Choose Save to Files to keep a copy. |
| Draft for teacher | Passes a PNG data URI to the optional `onShareDraft` callback. The host opens a draft for the active student and their teacher. The learner adds a note, reviews the recipient and image, then chooses whether to send. |

The draft action appears only when the host supplies `onShareDraft?: (imageDataUri: string) => void`. The board performs no message writes or uploads. The host must check the student, teacher and access rights when creating a draft. An export finishing after the user has left that board does not open a draft.

For the [community composer](../src/community/README.md), keep the image in temporary state. Open `messages` with `sub: 'board'` and `id` set to the student who owns the board. Pass the image as `boardImage` when the composer mounts, then clear the temporary state in `onBoardConsumed`. An inactive teacher or unlinked student must leave the draft unavailable.

## Implementation notes

- `Whiteboard.tsx` owns the per-ayah document and up to 30 undo steps. `BoardCanvas.tsx` coordinates the drawing tools, dialogs and image actions.
- Existing version 1 records retain their storage key and restore with lined paper if no paper was stored. The document stores normalized coordinates on a 1000 × 620 board, up to 280 strokes of 240 points, 48 labels of 80 characters each, a 2,000-character note and separate word indices. An inserted ayah is a validated Quran key. Images are generated on demand and kept out of the local board record.
- `NativeInkGuard` wraps the drawing surface alone. The [standalone Android build](native-build.md) reserves touches before the first JavaScript frame. Expo Go falls back to the ordinary React Native responder. The focusable `learn-ink` responder also returns true when granted. Other content can scroll normally. Web uses `touch-action: none` on the drawing area.
- `BoardScene.ts` defines shared drawing geometry. Native export uses `react-native-svg` and `toDataURL`. On the web, a detached SVG can lose the page's Arabic fonts, so the web adapter draws the same shapes using the document's loaded fonts and a canvas. Native text uses a shaped line for each SVG span to keep Arabic letters joined.
- The image starts at approximately 1,600 pixels wide. Oversized PNGs are retried at smaller dimensions. The attachment validator enforces a 1.5 MiB decoded limit before a draft is opened.

## Offline verification

Run the board tests from Windows Command Prompt.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test src/learning/tests/board.test.ts
```

Run the project typecheck separately.

```bat
cd /d "C:\path\to\awtad-academy"
node node_modules/typescript/bin/tsc --noEmit
```

For a browser or emulator check, use synthetic students and a local draft callback. Test both languages at 320 pixels, rotate the enlarged board, and draw a quick diagonal on a scrolled page. The stroke should reach the intended endpoint without moving the page. Insert an ayah, highlight part of it, place and move a bilingual label, then cancel a clear and undo a confirmed clear. Change ayahs and students and reopen the original board. Verify that the saved PNG and draft show the same drawing after editing only the private note. Stop at the preview.
