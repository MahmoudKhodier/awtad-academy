# Community screens

Render the named `CommunityScreen` export from `src/community` for `messages` and `library`. Pass the normal `ScreenProps` inside the app's language provider and scrolling content area. The shell supplies Back, the route title, persistent save errors and feedback. The student experience is the linked family account (`role === 'parent'`). The selected child defaults the family library and composer. All linked children remain available.

## Mandatory messages

Import `pendingAcknowledgements` from `src/community/model` for the shell or from the screen module. It takes `(data, actor)` and returns the outstanding mandatory messages for that account, oldest first, across all linked children. Only an explicit **I have read this message** saves an acknowledgement. Opening a route or viewing an attachment never confirms reading.

For an application-wide gate, use the first pending item to render the messages screen in place of the normal route, retaining sign-out, language selection, feedback and retry. Keep the real navigation stack intact by checking this in the authenticated route renderer.

```tsx
const required = pendingAcknowledgements(props.data, props.actor)[0]
if (required) {
  return <CommunityScreen {...props} route={{ name: 'messages', id: required.id }} />
}
```

The community screens also gate themselves. The next snapshot after a successful save advances to the next message or restores the current route. A shell with its own full-message view may instead save `acknowledge(data, actor, message.id, uid)` from the same module on explicit confirmation. Check for a nonempty batch first. The API validates the acknowledgement, but enforcing a gate across other screens is the shell's responsibility.

## Navigation

| Route | Parameters | Result |
| --- | --- | --- |
| messages | none | Inbox, family conversations and office notices |
| messages | `{ id: messageId }` | Open a message or the relevant teacher and family conversation |
| messages | `{ sub: 'compose' }` | New message. Optional `id` can preselect a student or the recipient of an existing message |
| messages | `{ sub: 'reply', id: messageId }` | Reply to the current teacher or family |
| messages | `{ sub: 'archive' }`, `{ sub: 'received' }` or `{ sub: 'sent' }` | Filter individual messages by direction, category, medium and search text |
| messages | `{ sub: 'item', id: messageId }` | Read one archive item and optionally open its conversation |
| messages | `{ sub: 'assignments', id?: studentId }` | Family inbox of teacher assignments |
| messages | `{ sub: 'threadAssignments', id: messageId }` | Assignments for the conversation's child and current teacher. The message and active contact are checked again on opening. |
| messages | `{ sub: 'answer', id: sharedId }` | Start an answer for the linked child and teacher with the resource title |
| messages | `{ sub: 'board', id?: studentId }` | Start a reviewed image draft from the active whiteboard |
| messages | `{ sub: 'templates' }` or `{ sub: 'template', id? }` | Staff saved replies or editor |
| library | none, `{ sub: 'academy' }` or `{ sub: 'shared' }` | Browse collections or assigned study materials |
| library | `{ id: resourceOrSharedId }` | View the material, destination or attachment controls |
| library | `{ sub: 'edit', id? }` | New or existing staff material |
| library | `{ sub: 'assign', id? }` | Assign materials, optionally preselecting an eligible resource |
| library | `{ sub: 'assignStudent', id: studentId }` | Start from a teacher’s family conversation with that student selected. The student must still be on the teacher’s roster. |

Open with `go('messages', { id: entry.id })` or `go('library', { id: entry.id })`. The parent rescheduling action selects the relevant child and calls `go('change')`. The schedule prompt recognizes common requests and allows the user to clarify an unrelated question. Chat never writes a schedule or ticket.

## Study plan and whiteboard

Render `<AssignedReadings {...props} studentId={child.id} />` from the same module inside the family study plan. It defaults to the selected student. It displays up to three assigned resources and a link to the full list when more exist. Selecting a resource opens its scoped library detail with the teacher’s note, link or attachment controls. The plan and assigned resources share the student ID. The plan schema has no individual attachment reference.

In the learning screen's `onShareDraft`, keep the PNG or JPEG data URI in temporary shell state and call `go('messages', { sub: 'board', id: student.id })`. Omit the ID only when the board belongs to the selected student. Pass the image at mount.

```tsx
<CommunityScreen {...props} boardImage={boardImage} onBoardConsumed={() => setBoardImage(undefined)} />
```

The composer snapshots the draft for one linked student and teacher before clearing the incoming value. The callback also clears invalid images. Clear pending shell state on account changes, sign-out or abandoning navigation. Keep image data out of route parameters, persistent navigation and logs. Opening the draft never sends it. The sender can add a caption, then reviews the full image and recipient before confirming. See [voice and image messages](../../docs/voice.md) for formats and permission details.

## Data and file handling

- Messages use individual addresses and fields `title`, `body`, `required`, `senderName` and `category`. A message may contain an image or a voice clip, with an optional caption. Mandatory items are office-only and require text. Acknowledgements contain `messageId`. Saved replies use `title` and `body`.
- Resources use `type` (book, file, link, recording or exam), `title`, `description`, `url` or private file metadata (older records may carry `attachment` with `fileName`), and `approved`. Only the office approves. A teacher copy or edit clears approval. An approved academy original can be assigned immediately.
- `materials.ts` exports the validation and public-copy helpers also used by the server. Shared records contain the exact public fields plus `note` for one student and their assigned teacher. Assignments contain one to six approved items. Exams stay with staff. Existing shared copies are snapshots. Opening an assignment selects its own student. Reopening a link for another child prompts for a switch. Completing an assignment and answering it are separate actions. Replies reference the shared item and stay scoped to that student and staff member.
- [Private library files](../../docs/library-files.md) can be PDF, JPEG or PNG up to 20 MiB decoded. The service checks access to a visible entry before returning its file. Message attachments keep their 1.5 MiB limit and ordinary saves must fit 6 MiB including Base64 and JSON. Larger documents, recordings and other formats use HTTPS links. Links display the full destination before opening. Images require explicit preview. PDFs use browser download or the native system sheet. Native copies use the app cache.
- Demo saves use the same batch shape and do not contact recipients. External links still open a third-party site on explicit request. Failed saves keep the draft available for editing and explicit retry.
- Family and teacher conversations keep up to eight recent drafts in memory for the current authenticated snapshot. Drafts include completed attachments and are separate for each student and teacher, reply and assignment answer. Switching a recipient restores that recipient’s own draft. A new account snapshot or login starts with a fresh cache. Office broadcasts and whiteboard images stay local to their editor. Assignment notes stay separate per student while the form is open.

Community tests are in `src/community/community.test.ts`, `src/community/assignments.test.ts` and `src/community/voice.test.ts`. The connected service covers conversations and material copies in `server/api.test.ts` and recording validation and scoping in `server/voice.test.ts`.
