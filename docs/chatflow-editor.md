# Super Admin WhatsApp chatflows

The Super Admin editor uses `/v1/whatsapp/chatflows`. It reuses the Console engine's `chat_bot`, `chat_bot_node`, `chat_bot_edge`, `chatbot_triggers`, and `chat_sessions` collections.

Authentication uses the existing Farmer Service Super Admin verification endpoint, via `requireMarketplaceAdmin`. Console company JWTs do not grant this dashboard access. The configured receiving number (`META_PHONE_NUMBER_ID`, with the existing Krishivan default) identifies the Console owner. Bots are scoped by that owner, including legacy bots whose company ID differs from the receiving number. Available numbers must belong to the owner's current company.

| Method | Path             | Request                                                      |
| ------ | ---------------- | ------------------------------------------------------------ |
| GET    | `/config`        | Returns available WhatsApp numbers                           |
| GET    | `/`              | Returns flow summaries                                       |
| POST   | `/`              | `{name, phoneNumberIds, nodes, edges}` creates a draft       |
| GET    | `/:id`           | Returns `{flow, revision, published, hasDraft, phones, ...}` |
| PUT    | `/:id`           | `{revision, flow}` saves a draft                             |
| POST   | `/:id/publish`   | `{revision}` validates and activates the saved draft         |
| POST   | `/:id/unpublish` | `{revision}` stops triggers and active sessions              |
| DELETE | `/:id`           | `{revision}` soft-deletes an unpublished flow                |

Responses use `{success: true, data: ...}`. Validation returns 400, missing/out-of-scope flows return 404, and stale revisions or keyword conflicts return 409. Missing/unverifiable login returns 401/503; non-Super Admin identities return 403.

Drafts are stored in `chat_bot.editor_draft`. Publication atomically replaces the runtime graph and trigger assignments, clears the draft, and preserves node IDs so existing conversations can continue. Sessions at removed nodes are ended. Publication locks the affected phone records to prevent two editor publications from allocating the same keyword concurrently. A revision covers bot metadata, drafts, runtime nodes, edges and triggers, including changes made by the older Console API.

The frontend accepts `NEXT_PUBLIC_CONSOLE_API_BASE_URL` (origin only). It defaults to the current Console Lambda URL and uses the existing dashboard token refresh behavior. No Console credentials are embedded in the frontend.

Validation: `node --test tests/chatflow-*.test.js` starts a local ephemeral MongoDB replica set, tests transactional rollback/concurrency and owner scoping, and verifies Super Admin authentication. No production database or WhatsApp messages are used by these tests.
