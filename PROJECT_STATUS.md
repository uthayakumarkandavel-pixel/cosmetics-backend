# Backend delivery status

## Delivered

- Existing Express/CommonJS and MySQL backend with both `/api` and `/api/v1` prefixes and storefront response envelopes.
- Current-account checks for JWT requests, validated production configuration, authentication rate limiting, safe error messages, and non-overwriting admin provisioning.
- Batched catalogue reads, optional pagination, zero-price filters, and an explicit admin-managed bestseller flag.
- Dashboard, product, category, subcategory, banner, customer, order, settings and image management. Existing external catalogue endpoints remain available.
- Transactional carts and checkout, shared variant stock validation, all-or-nothing guest merge, optional checkout retry keys, and once-only stock restoration on cancellation before shipment.
- Configurable business details, server-calculated delivery charges, and manual WhatsApp/GPay ordering. Dashboard amounts are requested order values.
- Safe setup and separate development seeding, plus a live integration runner that requires a disposable schema. Migration adds product bestseller, subcategory activation, checkout request keys, and lookup indexes.
- [Deployment and maintenance](README.md) and [API reference](API_DOCUMENTATION.md).

## Changed files

- Runtime, security and database connections are in `src/app.js`, `src/server.js`, `src/config/` and `src/middleware/`.
- Storefront and admin HTTP handlers, shared validators and transaction logic are in `src/routes/`, `src/validators/` and `src/services/`.
- Schema, development data and setup are in `database/schema.sql`, `database/seed.sql` and `scripts/setup-database.js`.
- Verification is in `test/`. Node, Prettier, Sharp and environment configuration are in the root package, formatter and example environment files.

## Verification

| Check                                   | Result                                                                                                                                                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prettier write and check                | Passed                                                                                                                                                                                                                                             |
| Node tests                              | 24 passed                                                                                                                                                                                                                                          |
| Upload                                  | JPEG/PNG/WebP server pipeline exercised with PNG input and WebP output, including malformed content rejection                                                                                                                                      |
| Production configuration                | Placeholder database credentials and admin credentials rejected                                                                                                                                                                                    |
| MySQL API integration and startup smoke | In progress                                                                                                                                                                                                                                        |
| Angular storefront                      | Headless Chrome passed catalogue browsing, guest cart, registration and cart merge, checkout, WhatsApp draft link and order history against the isolated MySQL-backed API. The test served the existing Angular build from a temporary local port. |

The target store's database, public domain, persistent storage and business settings still need deployment configuration. Use the deployment checklist in the README.
