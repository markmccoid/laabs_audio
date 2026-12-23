---
status: accepted
---

# Downloaded listening is recorded as local sessions

Downloaded audio plays without an Audiobookshelf session, so its listening time was never reported.
LAABS now records it on the device as local sessions and uploads them through
`POST /api/session/local-all`. Listening stats are computed on the device from every session, local
and server, in the `listening_sessions` table.

- Each session has its own UUID. The upload sends running totals and the server replaces the session
  with that id, so a retry cannot count time twice.
- A session ends after a 10-minute pause, at local midnight, or when the book or listener changes.
- The queue is in MMKV because its writes finish before iOS suspends the app. SQLite is only the read
  model, so clearing it loses no unsent listening.
- The upload also moves the server's Listening Position when the session is newer than it. A session
  therefore waits until its book's Progress Sync Intent has been sent (ADR-0005, ADR-0041), and one
  ended by marking the book finished ends at the end of the book, so it cannot reopen the book.
- Imported Audiobooks are never recorded, because they never reach the server (ADR-0044).
