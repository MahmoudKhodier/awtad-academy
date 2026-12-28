# Voice and image messages

The family, teacher and office composers support comments, answers and requests. The composer displays the authenticated sender and accepts an optional subject. Sending requires opening a review with the recipients, full text and media, then confirming the save. Changing the school revision invalidates an open review. Demo saves stay local. The sent and received archive can filter individual messages by format, category and text.

## Recording and playback

1. **Record voice** requests microphone permission and starts recording when granted. **Stop recording** ends capture and creates a local draft. The draft also stops at 40 seconds.
2. **Listen** starts playback. **Stop playback** or starting another clip stops it. **Discard recording** removes the unsent clip. Playback never starts automatically.
3. Add an optional caption or subject and review. Mandatory office messages require written text even with a recording. The confirmation button uses the existing scoped save path.

Blur, page hide, backgrounding or leaving the composer cancels active capture. The session also ignores late permission grants or conversions after cancellation. Some systems temporarily remove focus for a permission dialog. If the app reports an interruption after permission was granted, tap Record again. Denial or unavailable recording leaves written messages available.

### Native

The Expo app requires iOS `NSMicrophoneUsageDescription` and Android `RECORD_AUDIO`. The `expo-audio` plugin should enable Android recording and disable background recording. Rebuild native clients after changing permissions. No camera access is needed. Use the photo-library usage description for image selection.

The native recorder uses Expo Audio for mono AAC in M4A. The draft reads the recording from app cache, then requests removal of the cache copy. Playback writes a temporary app-cache file and removes it when closed. File removal is best effort, so an interrupted process or storage error can leave a cached copy. The UI never exports a voice note to a public file location.

### Web

Use a secure context such as HTTPS or localhost. The browser must support microphone access, MediaRecorder, OfflineAudioContext and FileReader. The web adapter owns the stream so it can stop every track on failed initialization, interrupted capture or a late permission grant. It decodes locally and writes mono signed 16-bit PCM at 16 kHz to WAV for cross-platform playback. A browser unable to decode its own recording reports a recording error. Restrictive browser policies may also block microphone use or data-URL playback.

## Message fields and limits

- `senderName` comes from the authenticated account. The service rejects a different supplied name and stamps the canonical value. Old messages fall back to their existing author or role.
- `category` is `comment`, `answer` or `request`. Missing categories display as comments. The subject uses `title` up to 160 characters. The text uses `body` up to 4,000 characters.
- A voice message contains `voice` as an exact `data:audio/mp4;base64,` or `data:audio/wav;base64,` value. The service derives `voiceSeconds` from WAV samples or MP4 audio track metadata. The MP4 parser allows one second of AAC packet padding and caps the displayed length at 40 seconds. It checks container structure and the single audio track, without decoding compressed samples.
- An image message contains `attachment` and `fileName`. The caption is optional unless the office requires acknowledgement. Removing the only image leaves an empty draft ineligible for review. Device photo selection uses Expo Image Picker and re-encodes to JPEG with a generic filename. A whiteboard draft accepts a PNG or JPEG data URI. Existing PDF messages remain readable. Voice and file attachments cannot be combined.
- Each clip or attachment may be up to 1.5 MiB decoded. A save must fit 6 MiB including all recipients, repeated Base64 and JSON. The service retains one message per recipient and returns media only in authorized snapshots. There is no public media endpoint. Treat received files as untrusted.
- A family answer to an assignment resolves the student and teacher from a visible shared item. It requires a current matching contact. A whiteboard draft is also restricted to a linked student and current teacher. Both require explicit review. See [community integration](../src/community/README.md) for shell props and routes.

## Verification

The community tests simulate permission, cancellation, timeout, stale roster, archive and draft handling. The service tests use generated silence, synthetic container headers and an isolated local API with in-memory data. They cover sender identity, scope, malformed formats, size, duration and rejection of mixed media. These checks do not exercise physical microphones, native audio routing, browser permission prompts or actual device codecs.
