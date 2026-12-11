# Velora API

CommonJS Express 5 API backed by MySQL for the Angular cosmetics storefront and admin panel. The development API is at `http://localhost:5000/api` and also accepts `/api/v1`. Angular development runs at `http://localhost:4200`.

## Run locally

1. Use Node.js 20.9 or later and MySQL 8.0.16 or later.
2. Copy `.env.example` to `.env`. Set your MySQL credentials, a database name, a random JWT secret, and unique initial admin credentials. Generate a secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`.
3. Install dependencies and initialize the schema.

```sh
npm ci
npm run setup:db
npm start
```

`npm run seed:db` optionally loads the existing demo data into an empty development database. For verification, use a separate `DB_NAME` from your store. `npm run dev` starts the watch process. `npm test` runs automated tests. Run `npm run smoke` while the API is running to check health and public catalogue reads.

For a client review, set `DEMO_CATALOG_ENABLED=true` in the local backend environment and restart Express. Demo mode serves only active products marked `products.is_demo` and skips product approval for those records. Set the flag to `false` and restart to serve only active, approved client products. Production always uses the client catalogue.

Development requires `DB_HOST=127.0.0.1` and allows automatic RSA public-key retrieval when neither TLS nor a pinned key is configured. Production requires verified TLS (`DB_SSL=true`, with `DB_SSL_CA` for a private CA) or a trusted RSA public key pinned with `DB_SERVER_PUBLIC_KEY`.

Set the store WhatsApp number and delivery policy through the admin settings before accepting orders. Delivery and free-delivery limits default to zero in an unconfigured database. A zero free-delivery minimum applies free delivery to all orders. Set a positive minimum to charge for orders below it. Checkout calculates the final amount and returns a WhatsApp URL for the customer to open. Payment confirmation and GPay instructions are handled manually.

For the full database-backed API journey, point the environment at a disposable schema named `velora_integration_<suffix>`, run `npm run setup:db`, then `npm run test:mysql`. The test creates isolated fixtures and leaves them in that disposable schema for inspection.

## Production deployment and maintenance

- Set `NODE_ENV=production`, a unique JWT secret, dedicated MySQL credentials, and explicit HTTPS origins in `CORS_ORIGIN`. Set `PORT` for the deployment. Keep admin provisioning and database migration credentials in the deployment secret store. Run the service behind HTTPS.
- Use a migration account with the required DDL privileges. The runtime account needs data access on the store schema. Use `npm run migrate:db` for schema-only upgrades. `npm run setup:db` also provisions the specified initial admin if the email is unused. It preserves existing passwords, roles and account states.
- Before deploying an upgrade, take a MySQL backup and verify that it can be restored to a separate schema. Back up uploaded images with the database. Run migrations during a maintenance window when needed since MySQL DDL may lock tables. Schema upgrades are additive and check whether each column or index has already been applied.
- Image bytes and metadata live in MySQL in `image_assets`. Include that table in database backups. Product galleries reference assets via `product_images.asset_id`. The API serves image bytes at `/uploads`. Set `IMAGE_PUBLIC_BASE_URL` only if that mount uses a separate public origin or proxy path.
- Monitor `GET /health` for database failures. Configure the process supervisor to allow at least ten seconds for graceful shutdown.
- If a trusted reverse proxy terminates HTTPS, set `TRUST_PROXY_HOPS` to the exact number of proxy hops before relying on per-client rate limits behind the proxy.

See [API documentation](API_DOCUMENTATION.md) and [project status](PROJECT_STATUS.md).
