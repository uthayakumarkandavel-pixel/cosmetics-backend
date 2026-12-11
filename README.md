# Velora API

CommonJS Express 5 API backed by MySQL for the Angular cosmetics storefront and admin panel. The development API is at `http://localhost:5000/api` and also accepts `/api/v1`. Angular development runs at `http://localhost:4200`.

## Fresh MySQL demo and local startup

1. Install Node.js 22.12+ (22.x) or 24.x, and MySQL 8.0.16 or later.
2. Copy .env.example to .env. Set DB_HOST=127.0.0.1, DB_USER, DB_PASSWORD and a new DB_NAME for the demo, separate from client inventory. The setup account needs schema-creation privileges. Set a unique random JWT_SECRET of at least 32 characters.
3. Keep NODE_ENV=development and set DEMO_CATALOG_ENABLED=true. For checkout, configure WHATSAPP_STORE_NUMBER with the approved store number in international format, including country code. A leading plus is optional. Leave it blank to review browsing without enabling checkout. The existing database setting and legacy WHATSAPP_NUMBER remain fallbacks.
4. Install, seed, and start from the backend directory.

```sh
npm ci
npm run seed:db
npm start
```

The seed runs database/schema.sql, database/auth-sessions.sql and the additive migrations. It adds six demo products, categories, subcategories, concerns, banners and their relationships. The 20 reviewed WebP files in database/demo-images are verified against the manifest and imported as MySQL BLOBs. The importer stores relative /uploads paths. Use npm run import:demo-images to repeat the import in the same demo database. Repeats reuse matching hashes and preserve existing image assignments. Demo import rejects databases containing client inventory.

For a non-demo installation, leave DEMO_CATALOG_ENABLED=false and use npm run migrate:db with a migration account. npm run setup:db also provisions an initial administrator if the configured email is unused. That command requires private ADMIN_EMAIL and ADMIN_PASSWORD values. Production serves only approved, active client inventory.

The default front end is http://localhost:4200 and the API is http://localhost:5000/api. Use matching loopback names. The example CORS_ORIGIN allows both localhost:4200 and 127.0.0.1:4200. A custom setting must list each exact frontend origin.

## Verification and troubleshooting

- npm test runs the automated backend tests. npm run smoke checks the running API.
- npm run test:mysql uses a separate disposable velora_integration_<suffix> database initialized with npm run setup:db. It creates test orders and accounts. Keep it separate from the store and demo databases.
- Empty catalogue: check that the backend is running in development with DEMO_CATALOG_ENABLED=true and that the seed ran against the same DB_NAME.
- Missing artwork: rerun npm run import:demo-images. Verify that /uploads is reachable. Leave IMAGE_PUBLIC_BASE_URL unset for relative paths, or set it to the public HTTPS image base on the host.
- Login does not persist: use the same hostname across local frontend and API. In production use HTTPS and a same-site API, preferably a same-origin reverse proxy. Credentials remain enabled for explicitly allowed CORS origins.
- Checkout returns 503 before creating an order when the effective store recipient is missing or invalid. Set WHATSAPP_STORE_NUMBER and restart Express, or configure the store setting. Orders are sent manually through WhatsApp and are not marked paid by checkout.
- If MySQL login fails, check DB_HOST, the schema, permissions and TLS settings. See [API documentation](API_DOCUMENTATION.md) for routes.

## Production deployment and maintenance

- Set `NODE_ENV=production`, a unique JWT secret, dedicated MySQL credentials, and explicit HTTPS origins in `CORS_ORIGIN`. Set `PORT` for the deployment. Keep admin provisioning and database migration credentials in the deployment secret store. Run the service behind HTTPS.
- Use a migration account with the required DDL privileges. The runtime account needs data access on the store schema. Use `npm run migrate:db` for schema-only upgrades. `npm run setup:db` also provisions the specified initial admin if the email is unused. It preserves existing passwords, roles and account states.
- Before deploying an upgrade, take a MySQL backup and verify that it can be restored to a separate schema. Back up uploaded images with the database. Run migrations during a maintenance window when needed since MySQL DDL may lock tables. Schema upgrades are additive and check whether each column or index has already been applied.
- Image bytes and metadata live in MySQL in `image_assets`. Include that table in database backups. Product galleries reference assets via `product_images.asset_id`. For a same-origin deployment, proxy both `/api` and `/uploads` to Express. Set `IMAGE_PUBLIC_BASE_URL` only for a separate public origin or proxy path.
- Monitor `GET /health` for database failures. Configure the process supervisor to allow at least ten seconds for graceful shutdown.
- If a trusted reverse proxy terminates HTTPS, set `TRUST_PROXY_HOPS` to the exact number of proxy hops before relying on per-client rate limits behind the proxy.

See [API documentation](API_DOCUMENTATION.md) and [project status](PROJECT_STATUS.md).
