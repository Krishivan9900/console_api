# WhatsApp farmer uploads for FPOs and VLEs

Both roles use the same Krishivan business number. The unified flow and upload
worker share the Meta phone number ID in `src/whatsappNumber.js`.

1. Register the VLE or FPO with their WhatsApp mobile number on the dashboard.
2. From that number send **Hi** to [+91 83411 02043](https://wa.me/918341102043),
   choose a language and tap **VLE farmer upload** for VLEs or **FPO upload** for FPOs.
3. Replace the example rows in the attached workbook and send it in the same
   chat. An existing sheet can also be sent directly.
4. Check the filename and row count, then tap **Confirm upload** within 15 minutes.
   No rows are registered before confirmation. If the button expires, send the file again.

The Farmer Service checks the sender in MongoDB `user_data`. A dashboard VLE has
the role `vle` and an explicit `isActive: true` flag. Micro Entrepreneurs
retain their separate `micro-entrepreneur` role. Only active dashboard VLEs
and FPOs can upload. The bot checks the role before showing the button and
again when it is tapped, including replies to previously sent menus. Selecting a role in the bot does not grant access.

## Required sample format

Keep all six headings in the first worksheet.

```text
name, phone, role, village, state, district
```

- Name and state are required. Phone, village and district can be empty.
- VLEs can add farmers only. A blank role in the VLE template means farmer.
- FPOs must supply a supported role. The allowed values are `farmer`, `trader`,
  `fpo`, `vle`, `agricultural_transport_service`, `micro_entrepreneur`,
  `agricultural_machinery_service_provider`, `agricultural_input_supplier`
  and `livestock_farmer`.
- A row cannot specify an uploader. An existing mobile number is reported as
  a failed row to preserve its current owner. A blank phone becomes null.
  Resending a successful row with no phone in a new file can create a second
  farmer, so retry only the failed rows.

## Ownership and totals

In Farmer Service, `createdById` holds the uploader's `user_id`.
`created_by` is `vle` for VLEs or `fpo` for FPOs.
WhatsApp imports also set `creationSource` to `whatsapp_excel`.
The VLE directory shows the total number of non-deleted farmers recorded
under that VLE and the subset with this WhatsApp source. Historical records
without the source marker contribute only to the total.

The console stores VLE ownership in `vle_user_id`. It reserves
`parent_user_id` for the FPO that receives booking requests.

## Processing and delivery

WhatsApp imports use the existing `META_WEBHOOK_QUEUE_URL` FIFO queue and
Lambda event source. MongoDB `import_jobs` holds the file reference, checksum,
owner, counts and checkpoints. SQS carries a job ID. The worker rechecks the
account, retrieves the same Meta document and processes up to ten rows per
invocation. It resumes from saved checkpoints. Completed jobs ignore repeat
confirmations and redeliveries. A crash between a remote write and its
checkpoint can replay the last row.

Files with more than ten rows receive progress messages at 20% and 50%.
The final summary reports saved roles and up to four failed row numbers and
reasons. A partial import leaves the upload question open. Success advances
only the original upload session.

## Legacy HTTP imports

The separate multipart endpoint supports existing local FPO accounts.
Dashboard-linked uploaders use WhatsApp. HTTP imports over ten rows use
the BullMQ contact import worker with the configured Redis connection.

`POST /v1/auth/fpo-leads/import` accepts multipart `file`, `phone_number_id`
and `fpo_phone_number`. This separate HTTP upload has no Meta sender context, so
its FPO phone is still provided as request metadata, never as an Excel column.
Small files return HTTP 201 and results; larger files return
HTTP 202 with `job_id`, `queued: true` and `total_rows`. API imports do not send
WhatsApp messages.

The authenticated job endpoints are available below.

```text
GET /v1/contacts/import/jobs?job_type=fpo_leads_import
GET /v1/contacts/import/<job_id>/status
```

## Verification

```sh
npm run test:fpo-import
npm run test:redis-import
```

The Redis test covers the legacy HTTP worker. It uses the configured `REDIS_URL` and an isolated random BullMQ
prefix. It sends an 11-row Excel file through a real Redis queue, simulates a
worker interruption, checks that rows resume and each progress update and final
summary is produced once, then removes its own queue. Database writes and WhatsApp sends are
stubbed; production queues, contacts and messages are untouched.

If the Redis connection times out, check that the endpoint and port are reachable
from the API/worker network, then rerun the live test. It reports a failure until
Redis can actually be reached.
