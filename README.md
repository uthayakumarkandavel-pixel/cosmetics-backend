# Velora API

Express.js + MySQL REST API for the Angular cosmetics storefront.

## Setup

1. Copy `.env.example` to `.env` and set local database credentials and a unique JWT secret.
2. Create or confirm the MySQL database credentials.
3. Run `npm ci`.
4. Run `npm run setup:db`.
5. Run `npm start`.

Use MySQL 8.0.16 or later. Replace the JWT and initial admin placeholders in `.env`; the server refuses the example JWT placeholder. Guest cart requests must include a stable, random `x-session-key`; authenticated cart requests use the account token instead.

The API listens on `http://localhost:5000` by default. Set `CORS_ORIGIN` to the frontend origin (default `http://localhost:4200`). The Angular app uses `http://localhost:5000/api`; `/api/v1` remains available for compatibility.

## Response format

Successful responses use:

```json
{ "success": true, "data": {} }
```

Validation and server errors use:

```json
{ "success": false, "message": "...", "errors": [] }
```

## Public endpoints

- `GET /health`
- `GET /api/v1/catalog/categories`
- `GET /api/v1/catalog/products`
- `GET /api/v1/catalog/products/:identifier`
- `GET /api/v1/catalog/banners`
- `GET /api/v1/catalog/external-catalogues`
- `GET /api/v1/settings/whatsapp`
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `GET /api/v1/cart`
- `POST /api/v1/cart/items`
- `PUT /api/v1/cart/items/:productId/:variantId`
- `DELETE /api/v1/cart/items/:productId/:variantId`
- `DELETE /api/v1/cart`
- `POST /api/v1/orders`

## Protected endpoints

Send `Authorization: Bearer <token>`.

- `GET /api/v1/addresses`
- `POST /api/v1/addresses`
- `PUT /api/v1/addresses/:id`
- `DELETE /api/v1/addresses/:id`
- `GET /api/v1/orders/history`
- `GET /api/v1/orders/:id`
- `GET /api/v1/orders/admin/all` - admin/staff
- `POST /api/v1/catalog/admin/products` - admin/staff
- `PUT /api/v1/catalog/admin/products/:id` - admin/staff
- `DELETE /api/v1/catalog/admin/products/:id` - admin
- `POST /api/v1/catalog/admin/categories` - admin/staff
- `POST /api/v1/catalog/admin/banners` - admin/staff
- `GET /api/v1/catalog/admin/external-catalogues` - admin/staff
- `POST /api/v1/catalog/admin/external-catalogues` - admin/staff
- `PUT /api/v1/catalog/admin/external-catalogues/:id` - admin/staff
- `DELETE /api/v1/catalog/admin/external-catalogues/:id` - admin
- `PUT /api/v1/settings/whatsapp` - admin

## Sample requests

Register:

```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Demo Customer","email":"customer@example.com","phone":"9876543210","password":"Password123"}'
```

Login:

```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"identifier":"customer@example.com","password":"Password123"}'
```

Filter products:

```bash
curl "http://localhost:5000/api/catalog/products?category=Makeup&sort=price-low"
```

Add cart item:

```bash
curl -X POST http://localhost:5000/api/cart/items \
  -H "Content-Type: application/json" \
  -H "x-session-key: demo-session-001" \
  -d '{"productId":1,"variantId":"rosewood","quantity":1}'
```

For authenticated customers, send `Authorization: Bearer <accessToken>` instead of `x-session-key`.

Create order:

```bash
curl -X POST http://localhost:5000/api/orders \
  -H "Content-Type: application/json" \
  -d '{"fullName":"Demo Customer","phone":"9876543210","email":"customer@example.com","address":"123 Demo Street","city":"Mumbai","state":"Maharashtra","pinCode":"400001","items":[{"productId":1,"variantId":"rosewood","quantity":1}]}'
```

## Database setup

The normalized schema is in `database/schema.sql`. Seed catalogue and configuration data are in `database/seed.sql`. `npm run setup:db` imports both through mysql2.

The setup script creates the initial admin using `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from `.env`. No administrator credential is stored in the repository seed file.
