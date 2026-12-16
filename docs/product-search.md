# Product search and recommendations

The booking search and Meta catalog fallback share the rules in
`src/app/services/productSearch.logic.js`.

- Search uses all meaningful query words across product name, description,
  brand, category, subcategory, size and color. It no longer checks only the
  first two words or searches opaque retailer IDs.
- Literal matches rank before related recommendations. Numeric specifications
  use complete tokens: `160` does not count as a literal match for `1600`.
  Alternative specifications can appear in the related section.
- Synonym groups cover tarpaulins, fertilizers, seeds, pipes/hoses, sprayers and
  tractors, including selected Hindi and Telugu names. Common English spelling
  mistakes and singular/plural names are also supported.
- Related recommendations come from actual catalog products. For example,
  `GSM` first finds products such as `160 GSM-18*24`; their tarpaulin descriptions
  also identify related tarps. Variants with the same source `product_id` can be
  recommended too. Expansion is one step and never pads results with unrelated
  products.
- Results contain at most **28 distinct retailer IDs total**, across the
  **Matching products** and **Related recommendations** sections. Deleted,
  rejected, failed and explicitly unavailable products are excluded when that
  metadata is present. The local database search stays within the requested
  catalog and loads searchable metadata before ranking.

Add future product vocabulary to `RELATED_TERMS`; this is a deterministic
catalog search, without an external AI service or generated product listings.

`POST /v1/auth/check-category` keeps the existing `data` array of retailer IDs
and adds `search_term`, `catalog_id` and `product_matches` with names and
`matching`/`recommended` classifications. The product node reuses this ranked
response when the catalog and query match, avoiding another catalog download.
It also reads catalog IDs from the existing nested flow message configuration.
No flow reimport or database migration is required.

## Refresh WhatsApp products

Use **Sync to WhatsApp** in Product Variant Management. The Super Admin
session authorizes `POST /v1/whatsapp/catalog/sync` on the Console API.
The server reads the complete Farmer Service marketplace snapshot through
`GET /api/integrations/whatsapp/product-variants`. The admin page reads
`GET /api/admin/product-variants`. Both routes use the `marketplace`
collection. The sync never trusts product data or catalog IDs from the browser.

The sync uses the connected WhatsApp number to scope `product_groups`
and `product_variants` in MongoDB. Configure `META_PHONE_NUMBER_ID`
if several numbers are connected. It reconciles Meta retailer IDs, names
and prices, and only submits new or changed items. Inactive, unapproved,
deleted and out-of-stock variants leave booking search on the next sync.
The sync leaves unrelated Meta products alone.

Products with expired browser-only photos stay off WhatsApp, including
search, recommendations and checkout. The sync report lists the affected
products. Edit their images in Catalogue Products and sync again through
Product Variant Management.
Run the sync again to check items awaiting Meta processing.

## Tests

```sh
node --test tests/catalog-sync.test.js tests/order-processing.test.js
npm run test:product-search
npm run build
```

Tests cover GSM and related tarps, spelling/synonym matches, numeric specs,
empty/unknown queries, catalog isolation, the combined 28-item limit, and actual
booking flows in English, Hindi and Telugu. Database and Meta calls are stubbed;
tests do not send WhatsApp messages.
