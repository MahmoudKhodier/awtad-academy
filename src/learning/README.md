# Learning screen

Pass a stable `studentId` scoped to the environment, signed-in account and selected pupil. Siblings can have the same assignment. Each pupil has one notebook and a separate whiteboard per ayah.

## Opening a passage

| Entry | Props | Opening position |
| --- | --- | --- |
| Mushaf | Omit `openAssignment` | Resume the pupil’s saved passage and selected ayah for the same assignment, including a page chosen independently. A new assignment starts at its first ayah. |
| Plan or report | Pass the requested `assignment` and `openAssignment={true}` | Start at the first ayah of that exact range, even if this pupil last read another page under the same assignment. |

Use `initialTab="games"` for Practise. New games use the opening passage. A paused round stays available through Resume. The reader and games share the same notebook.

An explicit listening task uses `openListening` with `openAssignment` and a valid range. The pupil starts playback. The player plays every ayah in the assignment with the selected reciter and repeat count, preserving the reader’s single-ayah preference. Only the last completed repeat finishes the listen. The family can then return to the plan through `planTask.open` to mark the task done. Listening alone leaves the reading marks and task status unchanged.

Link practice stores the choice between automatic repetition and one play per tap in `lanterns.auto`. Older notebooks default to automatic repetition. The reader’s separate repeat count stays unchanged.

The opening choice applies during restoration. Changing tabs, language or teacher feedback leaves the pupil free to continue from the current position. Opening a passage alone does not write to storage. A later navigation or edit saves the current notebook. If the pupil changes while a read is pending, the old session ignores the result.

The shell supplies `teacherMarks` for the selected pupil in chronological order. The latest valid mark at a given ayah or spoken word takes precedence in the reader. The pupil’s own marks stay in the notebook. Board notes, highlights and drawings remain attached to their original ayah.

## Saving from two browser tabs

Each notebook and ayah board has its own storage key. On save, the browser compares the exact stored text with the version that tab last read or successfully saved. The comparison and write run under a Web Lock for the key when available. On origins without Web Locks the browser checks and writes synchronously. That fallback detects an already changed copy but cannot guarantee exclusion between simultaneous writes in separate browser processes. Native saves keep the existing asynchronous queue.

If another tab saved a different version, the first save stays on disk and the other tab shows a warning. Its edits remain in memory when the pupil leaves and reopens the passage within that tab. Copy any work you want to keep before choosing **Open saved notebook** or **Open saved board**, refreshing the page or closing the tab. Opening the saved copy discards the draft only after a successful read. The next edit uses the newly loaded version. There is no automatic merge.
