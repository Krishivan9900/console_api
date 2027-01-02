# Registration and services on one WhatsApp number

## Kannada (ಕನ್ನಡ)

Both registration and returning-user language menus now offer English, Hindi, Telugu and Kannada. These are WhatsApp lists, which support four choices; existing reply IDs remain valid. Kannada covers all nine roles, name/email/location/photo questions, Skip, GST retries, registration failures, welcome/account labels, booking and AI prompts, product results, FPO/VLE upload instructions, import progress/completion/errors and order confirmations. Names, addresses, IDs, product names, prices and spreadsheet column names retain their original values. The canonical stored language is `kannada`; `kn`, `kan` and `ಕನ್ನಡ` are accepted aliases. AI requests include `native_language: "kannada"`; the external AI service still controls the returned answer.

The translated upload question sets `leadImportTemplate: true`. The message builder resolves its FPO/VLE role as internal metadata so sample delivery does not depend on English prompt matching. The sender strips that metadata from the Meta payload. Queued imports snapshot the selected language for delayed notifications. This update needs both the backend release and a saved-flow update; changing a JSON file alone does not change the published bot. No database schema migration is needed for Kannada.

For a fresh combined flow, run `node scripts/build-unified-flow.js`. For an existing service bot, export its current flow and run:

```sh
node scripts/add-kannada-to-saved-flow.js current-export.json kannada-export.json
```

This adds 70 Kannada nodes and updates only the two language-menu nodes. It preserves the existing node IDs, edges, keywords, receiving number and configured API/catalog. Use a fresh export from the intended bot: `krishivan-vle.flow.json` is a historical snapshot, not a current production export. Deploy the runtime first, then apply the addition transactionally while retaining existing IDs and sessions. A second application to an already updated export is unchanged; partially updated exports are rejected for review.

Validation: the production build and complete offline suite pass (266 tests). Coverage includes all 36 role/language combinations, both list menus, optional-field skips, GST retries, import sample attachments, role-based upload access, Kannada confirmation/expiration, delayed Kannada notifications, translated order confirmations, existing saved-flow preservation and existing language regressions. Tests mock transport and persistence; they send no WhatsApp messages or registrations.

## Earlier flow history

Import or save [`krishivan-unified.flow.json`](../krishivan-unified.flow.json) into the existing **Krishivan service chatbot**, ID `407fe203-a3a8-49bf-85d7-ea5e675b76d9`. The file uses only phone number ID **760184003848443** (`+91 83411 02043`).

The standalone [`customer-registration.fixed.json`](../customer-registration.fixed.json) also offers **VLE** immediately after FPO in English, Hindi, and Telugu, using the name → email → location → photo registration path without GST verification. It retains its existing receiving number and registration behavior. The combined-flow generator reuses this selection and its connection, so VLE appears once in each menu. An already saved chatbot must have its flow updated before WhatsApp shows the new role; use the combined JSON for the registration-and-services chatbot above.

The VLE update applied to the published chatbot on November 23, 2026 is exported as [`krishivan-vle.flow.json`](../krishivan-vle.flow.json), with a [save/read request](../krishivan-vle.flow.http). This snapshot preserves the existing 159 node IDs and 13 trigger assignments, adds VLE in all three menus, and gives VLE its name → optional email → location → optional photo → registration → Excel upload route. Other saved registration and service paths retain their existing behavior. The update was backed up and saved in one database transaction without resetting chat sessions. Offline checks exercised VLE registration and import continuation in all three languages, and a database read verified the saved selections; an actual WhatsApp acceptance test remains outstanding.

If saving to `/chatbot/flow/407fe203-a3a8-49bf-85d7-ea5e675b76d9` returns "Some trigger keywords are already assigned to another chatbot", check the receiving number in the payload. The standalone file's `758960730637985` belongs to the published **Test chatbot**, which owns `hi`, `hii`, and `hello` on that number. This service chatbot uses **760184003848443** in both `phoneNumberIds` and the trigger's `receiverIds`; the VLE snapshot and combined JSON use that number. Its existing VLE migration was verified as applied. Keep the other chatbot's keyword assignments intact.

```mermaid
flowchart TD
  A[Any first text / saved restart keywords] --> B[Check sender in the users database]
  B -->|Registered| C[Choose service language]
  B -->|Confirmed missing| D[Choose registration language and role]
  B -->|Lookup failed| E[Show lookup error]
  D --> F[Collect registration details; verify GST only for FPO]
  F -->|Invalid GST| F
  F --> G[Save registration on Render]
  G -->|FPO or VLE saved| H[Services menu]
  G -->|Other role saved| H
  G -->|Failed| I[Show registration error]
  C --> H
  H -->|FPO or VLE| R[Add Farmer / Farmer Order / Role-specific farmer list]
  H -->|Other roles| J[Order / Booking or AI services]
  J --> M[Recheck registration and open selected service]
  M --> H
  R --> S[Add Farmer]
  R --> Y[Farmer Order]
  R --> Z[View role-specific Farmers]
  S --> T[Open one-screen farmer registration form]
  T --> W[Submit form to Farmer Service]
  W --> X[After registration, return to farmer actions]
```

The single trigger owns these keywords: `hii`, `hi`, `hello`, `hey`, `hii i need help`, `hii i want to register under`, `register`, `registration`, `menu`, `services`, `order`, `booking`, and `ai`. Every keyword starts the same database check and hub. Typing `menu` restarts that check; it does not submit an order. A keyword such as `order` opens the hub rather than automatically submitting a booking.

Any non-empty first text now starts a published chatbot even when it does not
match a saved keyword. The runtime first checks existing keyword flows, then an
active conversation, and finally the most recently updated published flow with
an active trigger on the receiving WhatsApp number. Deleted or unpublished flows
are excluded from this fallback. Existing menu replies and ordinary answers in
an active flow continue their current step; they do not become new starts. Empty
text and unmatched media/button replies do not start a fallback conversation.
An arbitrary first message containing a phone number is not treated as an FPO
referral; the existing keyword-based referral messages retain that behavior.
This change requires the updated API, with no flow reimport or database migration.

English, Hindi, Telugu and Kannada registration offer nine roles, including **FPO** and **VLE**. FPO verifies GST. VLE asks for name, optional email, location and optional photo, with no GST question or verification. A successful FPO or VLE registration goes to the farmer services menu; neither role is prompted to upload an Excel file. Other roles continue directly from their welcome to services. Existing users choose a service language. GST validation still uses the supplied AWS GST verification endpoint; registration, local user lookup, and catalog search use `https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws`.

After language selection, FPO and VLE users receive a WhatsApp list with **Add Farmer**, **Farmer Order**, the role-specific **View FPO Farmers** or **View VLE Farmers**, **Voice Message**, **Text Message**, **Excel Sheet Upload**, **AI Support** and **FPO purchase** or **Book for farmer**. The existing farmer-list action uses the matching `/api/fpo/farmers` or `/api/vle/farmers` endpoint for the sender.

### Marketplace checkout

The runtime menu action `vle-services/{language}/checkout` opens the connected WhatsApp catalogue. The product-only **Farmer Order** form still records an enquiry without billing anyone. A native cart from a verified FPO or VLE starts checkout even if the sender opened the catalogue directly.

| Action | Buyer | Farmer Service path | Result |
| --- | --- | --- | --- |
| FPO purchase | The verified FPO | `/api/fpo/orders` | The FPO sees the order in Marketplace Orders and the invoice in Purchase Invoices. Confirm receipt after delivery to add FPO stock. |
| Book for farmer | The registered farmer selected by the VLE | `/api/vle/farmers/{mobile}/requirements` | The Krishivan sales invoice names the farmer as buyer. The sale is attributed to the VLE under the configured commission rules. |

The bot maps each retailer ID through the synced catalogue, collects a farmer mobile for VLE sales and asks for a delivery address. It appends `/preview` to the path to get current prices and the total including delivery. **Place order** submits the cart, address and quote ID and deducts company stock. **Cancel** discards the draft. After a timeout, **Check order** retries the same confirmed cart with the same key. Sending a fresh cart starts a new purchase. An active draft is scoped to the sender and receiving WhatsApp number in `whatsapp_checkouts` for 30 minutes.

Release the Farmer Service checkout routes first. Configure the console with `META_APP_SECRET` from the Meta app, `KRISHIVAN_INTERNAL_API_KEY`, the matching Farmer Service base URL (`FARMER_SERVICE_BASE_URL`), a connected WhatsApp catalogue and synced marketplace variants. The new checkout uses the runtime menu and existing catalogue, with no new published form.

Keep the app secret in server configuration. The webhook subscription token (`META_WEBHOOK_VERIFY_TOKEN`) serves a separate purpose. With the app secret configured, the console checks [Meta's signature](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) on the original JSON bytes before enqueueing any webhook POST. Missing or invalid signatures return `403`. Without the secret, existing unrelated messages still work and partner checkout stays disabled. The worker accepts checkout verification only from the queue metadata set by the HTTP service.

Test locally with `node --test tests/whatsapp-checkout.test.js tests/meta-webhook-queue.test.js tests/unified-chatbot-flow.test.js`.

### Registration and enquiry forms

The backend sends stable reply IDs (`vle-services/{language}/{action}`); Add Farmer, Farmer Order and View Farmers retain their graph connections, while voice/text capture, Excel upload and AI Support are handled directly at runtime. The visible farmer-list title and farmer API routes are selected from the dashboard role. Farmer Order also has a standalone runtime fallback when an older graph lacks its order node or menu edge.

For a verified VLE, farmer registration and listing use `POST` and `GET /api/vle/farmers`. Farmer Order uses `POST /api/vle/farmers/:farmerId/requirements`. For a verified FPO the equivalent paths are `/api/fpo/farmers` and `/api/fpo/farmers/:mobile/requirements`. The FPO order form sends the ten-digit farmer mobile directly. Saving a requirement requires a 2xx response, `success: true` and a nonempty `data.requirement_ids` array. There is no separate registration-with-requirement form. Farmer lists request 10 farmers per page, show creation dates when available and offer Next only when another page exists.

The service checks each submission against a per-form token, validates it and sends the verified sender, a message-based idempotency key and the server-side `KRISHIVAN_INTERNAL_API_KEY`. The Flow JSON and user messages never contain this API key. The FPO registration path can add address details from a PIN lookup and proceeds with a valid PIN if lookup is unavailable.

Publish the localized Flow assets in `meta-flows/` to WhatsApp and configure a Flow ID for each language: `WHATSAPP_VLE_FARMER_REGISTRATION_FLOW_ID` (English), plus its `_HI`, `_TE`, and `_KN` variants for Add Farmer; and `WHATSAPP_VLE_FARMER_ORDER_FLOW_ID` (English), plus its `_HI`, `_TE`, and `_KN` variants for Farmer Order. The published Farmer Order Flow (`1715690416659313`) remains the English default. Non-English chats require their matching localized Flow ID; if it is missing, the bot returns a localized unavailable message instead of silently showing English labels. FPO and VLE use the same localized form assets, while the verified dashboard role still chooses the correct Farmer Service endpoint. Preserve the registration Flow's first-screen ID as `FARMER_REGISTRATION` and the order screen ID as `FARMER_ORDER`, because submission handling depends on them. The backend finds the farmer by the mobile entered in the order Flow and saves the product with category `other`. Set `FARMER_SERVICE_BASE_URL` to your local service URL for local runs. No separate registration-requirement Flow ID or asset is used.

The `FARMER_REGISTRATION` form collects Farmer Name, Mobile Number, Pincode, a required Gender radio selection, and required Total Land in acres. Both partner routes send the selected gender as `gender` (Male, Female or Other) and a numeric `total_land` in acres. Zero and fractional acreage are supported. Farmer Order is a separate `FARMER_ORDER` form containing the farmer's phone number and product name.

### WhatsApp voice message transcription

Incoming WhatsApp voice messages can be transcribed by OpenAI. Selecting **Voice Message** explicitly enables transcription for that capture; otherwise, setting `WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED=true` enables transcription for incoming voice notes generally. If the transcript contains farmer or farm details, a second OpenAI request extracts only explicitly spoken values (farmer name, mobile number, pincode, mandal, district, village, total land, crop areas, requirements, and timing) and sends a formatted preview. **Text Message** uses the same extraction and preview flow. For a verified VLE or FPO sender, the preview offers Create farmer and Cancel buttons when the required farmer name, valid Indian mobile number, and pincode are present. Farmer registration and any input requirements are saved only after Create farmer is selected. Crop and land details remain in the preview because there is no crop-profile endpoint. Incomplete details are not submitted and prompt the sender to provide them again. The audio, transcript, and extracted fields are stored on the inbound `messages` record under `content.transcription`.

Set `OPENAI_API_KEY` in the server or Lambda environment. `OPENAI_AUDIO_TRANSCRIPTION_MODEL` defaults to `gpt-4o-mini-transcribe`; `OPENAI_AUDIO_EXTRACTION_MODEL`, `OPENAI_AI_SUPPORT_MODEL`, and `OPENAI_AI_SUPPORT_IMAGE_MODEL` default to `gpt-4o-mini`. AI Support answers text questions and analyzes crop photos (JPEG, PNG, or WebP up to 10 MB), responding in the selected service language. Image analysis describes visible signs cautiously and avoids unsupported treatment or dosage claims. It retains only recent text summaries in the active chat session; send `menu` to return to the options. Excel uploads use the existing spreadsheet importer and its confirmation flow. Only audio media types supported by the transcription service and files up to 25 MB are accepted. Audio-specific diagnostics do not include transcript contents or credentials. Set the transcription feature flag to `false` to keep unsolicited voice notes on the existing handling path.

All eight roles other than FPO can skip email and profile photo. Their
email and photo questions include a localized **Skip** reply button (`Skip`,
`छोड़ें`, or `దాటవేయి`). Users can still type an email or upload an image normally.
For VLE and the other roles, Email → Skip continues to the location question.
Photo → Skip submits the
registration using the WhatsApp sender's phone, then shows the localized welcome
only after a successful save, followed by the services menu for VLE and other
non-FPO roles. Skipped email/photo values are
saved as null in the registration data and `users.email`/`users.image_url`; the
external registration request uses `photo: null`. The button title is never
stored as an email or photo, and a button from an earlier question is ignored.
Skipping does not change the role, name, phone or location. Deploy the backend
and save the regenerated `krishivan-unified.flow.json` in the existing bot to
enable these buttons. This optional email/photo change needs no database migration.

FPO registration in English, Hindi, and Telugu asks for the GST number immediately after role selection and does not ask for email. VLE does not call GST verification; it uses the name → email (Skip available) → location → photo (Skip available) path. Both use the sender's phone number, and the welcome omits the email line when no email was supplied. Selecting VLE sends `role: "vle"` in `/v1/auth/stored-chat-session`; the backend saves `vle` in `stored_session_data.data.role`, `users.role`, and `users.role_type`, and sends both `role: "vle"` and `userType: "vle"` to the same external registration API used for FPO. Its generated role ID starts with `VLE`. Invalid FPO GST retries the GST question without registering. Other roles retain their existing registration questions. Run `npm run migrate:latest -- --env production` against the deployed database before enabling VLE, then deploy the backend and save the regenerated JSON into the existing chatbot. The existing `20261103000001_allow_vle_registration_role_for_users.ts` migration adds `vle` to PostgreSQL's `users_role_check`, retaining every previously allowed role. Without it, VLE registration fails with PostgreSQL error `23514`. Registration route errors go through Express error middleware instead of becoming unhandled promise rejections. Removing GST from VLE adds no further database migration.

When GST verification returns a usable company contact email, the flow includes it as `session_data.email` in the request to the Render API's `/v1/auth/stored-chat-session`. It is saved in `stored_session_data.data.email` and `users.email` and shown in the welcome. A valid user- or Excel-supplied email takes priority over GST email. GST `email`, `email_address`, and `email_id` fields are supported, including company details and the verification response's data object. Missing, blank, and masked GST emails do not add an email question or generate a substitute email. This fallback requires the backend update; it does not backfill existing registrations.

Registration stores role and language values in English in both the raw registration record and the user record. For example, `किसान` and `రైతు` become `farmer`; `हिंदी` becomes `hindi`, and `తెలుగు`/`తెలుగులో` become `telugu`. The welcome message, account field labels, role display, and login instructions follow the selected Hindi, Telugu, or English language. Company names, GSTIN, PAN, email, phone numbers, and user-entered names or addresses retain their original values. Deploy the changes to `utils.ts` and `auth.service.ts` to enable this behavior; the saved flow uses `{{registration_welcome}}` without requiring another import.

Location fields are taken from the Excel row or address data already supplied during registration. No geocoding service is used. Excel uploads must include exactly **`name, phone, role, village, state, district`**. Name, role and state values are required; phone, village and district values may be blank. Heading matching ignores spaces, underscores, hyphens, and capitalization. Missing, duplicate or extra columns reject the entire file before importing any rows; see [the required sample format](fpo-lead-import-jobs.md#required-sample-format). `phone` maps to the registration payload's `phone_number` and external API's `mobile_number`; each lead retains the supplied normalized role and is linked to the FPO or VLE who uploaded the file. A missing or unsupported role is a row error, never a default farmer assignment. The remaining address fields below remain supported for direct registration and GST payloads, but are not Excel columns.

| Supplied address field | Registration API field | PostgreSQL JSON field |
| --- | --- | --- |
| `state` | `state` | `location.state` |
| `district` | `district` | `location.district` |
| `subdistrict` / `Sub District` | `sub_distric` | `location.subdistrict` |
| `village` | `village` | `location.village` |
| `pincode` | `pincode` | `location.pincode` |
| `address` | `full_address` | `location.full_address` |

The API also receives these fields under `kyc_data.address`; `sub_distric` retains the external API's existing spelling. PostgreSQL stores them in `users.location` and `stored_session_data.data.location`, with state also populated in `users.state`. The existing JSON fields require no new database columns. Supplied coordinates are retained, including zero values, but missing address fields are never inferred from coordinates. Missing fields are omitted from the welcome message. Available fields are shown with English, Hindi, or Telugu labels and the original Excel values. Excel imports keep their existing role-summary response; this update does not add bulk welcome notifications.

Excel phone values are optional for all nine supported roles. Keep the `phone` heading and leave its cell blank when unavailable; the backend sends `mobile_number: null` to the existing MongoDB registration API and saves null phone fields locally after that API returns a user ID. Name, role, village, district, state and FPO/VLE mapping are preserved. Blank village and district values are saved as null. Blank phones never identify or merge users and do not cause rows to be skipped. Run `npm run migrate:latest -- --env production` before deploying this backend version to allow null `stored_session_data.phone_number` values and the VLE role. The remote MongoDB API must also accept missing mobile numbers; its source is outside this repository. Nonblank invalid phone values remain row errors. No chatbot JSON reimport is needed solely for this Excel format change; the WhatsApp sample attachment uses the updated backend generator.

The final request to `POST /prod/farmer-function/register-user` on the AWS API uses the same flat address schema for GST registration, Excel imports, and direct calls to `registerkrishivanUser`. Nested location fields are flattened before sending. Coordinates use GeoJSON `Point` order `[longitude, latitude]`, including when the input already contains a GeoJSON object. For example, the address portion is:

```json
{
  "full_address": "GWVM+V2 Vadapathy, Tamil Nadu, India",
  "pincode": "606108",
  "village": "cuddalore",
  "sub_distric": "Vadapathy",
  "district": "Cuddalore",
  "state": "Tamil Nadu",
  "coordinates": { "type": "Point", "coordinates": [78.93256254, 11.54462829] }
}
```

Database-generated properties such as `_id` and password hashes are not part of this address mapping. Updating this API client does not change the remote AWS Lambda implementation or backfill previously registered accounts.

Each booking, chat, image-detection, and FPO-import entry checks registration again. A click on an earlier WhatsApp service message therefore cannot bypass registration. Lookup errors never count as an unregistered user. Interactive IDs are included in edge JSON so they survive storage and regenerated node IDs.

Replies to a saved menu take priority over start keywords. In particular, clicking **Order / Booking** opens the product question and clicking **AI services** opens the AI options; their visible titles do not restart the welcome or language selection. This requires the backend routing fix in `chatbot.service.ts` and `trigger.logic.ts`. Existing edges using `button_id` or `sourceHandle` are supported. Typed greetings and unmatched keyword buttons can still start a flow. Deploying this fix preserves the stored service connections; no JSON reimport is needed solely to fix the restart loop.

## Store the flow

Deploy the accompanying backend change before saving this version of the flow: the spreadsheet webhook must call `resumeAfterFpoLeadImport` to advance a waiting upload question to services. The existing sample-file sender is reused. Run `npm run build` and deploy through your usual Render process. Preparing these changes did not deploy the backend or modify the live chatbot.

Use the existing bot instead of creating a second bot with the same keywords on this number. That bot already owns the published greeting keywords. Keeping registration and services in one graph avoids keyword conflicts and cross-bot session handoffs.

Send the entire JSON file as the body of:

```http
POST https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws/v1/admin/chatbot/flow/407fe203-a3a8-49bf-85d7-ea5e675b76d9
Authorization: Bearer YOUR_ADMIN_JWT
Content-Type: application/json
```

[`krishivan-unified.flow.http`](../krishivan-unified.flow.http) contains the save and read-back requests. Set `adminToken` and run the save request. **The existing bot is published, so saving replaces its live nodes and edges immediately.** Existing conversations may need to send `Hii` to restart with the new nodes. No database or publishing changes were made while preparing these files.

Alternatively, use your flow editor's import function with the JSON, select number `760184003848443`, and save it into that same bot. If saving into another bot, first remove overlapping published keywords on this number through the normal chatbot controls.

## Booking and service prerequisites

- Booking uses catalog `795853123055079`, which exists for the company owning this number. The customer enters a product name, matching products open in a WhatsApp product list, and the native cart webhook submits the order using the existing order processor. Empty search results ask for another product name. The customer's database record must have a valid `parent_user_id` pointing to the FPO and a `role_id`; the existing order processor rejects incomplete mappings. Ordinary self-registration does not automatically assign an FPO. The existing `Hii I want to register under <FPO phone>` referral path remains available.
- FPO lead import uses the existing sample generator and spreadsheet webhook. A local copy is available at [`samples/fpo_leads_import_sample.xlsx`](samples/fpo_leads_import_sample.xlsx); replace the example rows with your own leads. WhatsApp automatically sends the same generated workbook immediately after the upload prompt. Upload the completed `.xlsx`, `.xls`, or `.csv` in the same conversation. The webhook handles and stores spreadsheet rows; the flow does not POST the file URL to the registration endpoint. On success it stores file metadata in the waiting session and resumes the services menu for the same customer and receiving number. Text, failed imports, and partial imports do not advance the upload question. Users can type `menu` to choose services without uploading immediately.
- **AI is wired but is not live on the selected host.** Live probes returned `404 Route not found` for `POST /api/ai/chat` and `POST /api/ai/image-detection`. This repository has no implementations of those routes. Deploy the AI handlers at those URLs or change their six HTTP nodes to working endpoints. Until then, selecting AI returns an unavailable message and the services menu.
- The AI nodes preserve the supplied request envelope, `{ "data": "{{variable}}" }`, which resolves to an object containing `phone_number`, `native_language`, `chat` or `image_url`, and available session details. The success branch expects `{ "success": true, "data": { "answer": "Text to show" } }`. Adjust the answer node and condition together if your AI API uses another response shape.
- Service results remain in chatbot session variables through the existing HTTP-node persistence. Service branches never call `/stored-chat-session`, which performs user registration. This prevents AI requests from registering the customer again. This change adds no separate service-history table.

## Validation

Rebuild the JSON with `node scripts/build-unified-flow.js`.

Run the focused tests with:

```powershell
node -r ts-node/register/transpile-only --test tests/unified-chatbot-flow.test.js tests/customer-registration-flow.test.js tests/registration-role.test.js tests/chatbot-trigger.test.js tests/chatbot-role-selection.test.js tests/order-processing.test.js tests/fpo-import-sample.test.js tests/fpo-import-continuation.test.js
```

The combined-flow tests execute the real node engine, message builders, and reply handler with mocked HTTP and persistence. They cover all 27 role/language combinations, the FPO/VLE upload step, sample-file message order, successful and failed spreadsheet webhook processing, continuation scoped to the receiving number, booking catalog messages, stale service replies, unavailable AI routes, and routing after storage remaps node IDs. Prior live checks verified the existing-user endpoint and confirmed the missing AI routes. No WhatsApp messages, registrations, or orders were submitted during validation; sample delivery, file uploads, catalog delivery and actual order creation still need a controlled WhatsApp acceptance test after deployment and saving.
