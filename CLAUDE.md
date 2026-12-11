# Notes for Claude

## Reading the users' feedback

Users send bugs and ideas from *More → Feedback* in the app. The server lists them for Claude:

- `GET https://<server>/api/admin/feedback?status=open&format=md`: the open feedback as Markdown
  (who, when, page, platform, app version, text, screenshot link). `status=all|done`, or JSON without `format`.
- `GET /api/admin/feedback/<id>/image`: the screenshot (JPEG), if there is one.
- `PATCH /api/admin/feedback/<id>` with `{"status":"done","reply":"what changed"}` once the fix is pushed.
  The sender then gets a "your feedback is done" message in the app, showing `reply`. Write the reply in
  the sender's language (`lang` in the Markdown), short and plain.

Auth is `Authorization: Bearer sfk_...` (the feedback key the admin makes in the app). In a cloud session
the key is stored as a network secret for the server's host and added by the proxy, so requests need no
header of their own. If the host is blocked or a request returns 401, ask the user to allow the host and
save the key (never ask for the key in the chat).

Only mark feedback done after the fix is committed and pushed (and CI is green).
