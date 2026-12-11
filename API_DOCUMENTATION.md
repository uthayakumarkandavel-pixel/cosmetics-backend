# Velora API reference

## Base URLs and responses

Use `http://localhost:5000/api` in development and `https://<api-host>/api` in production. All API paths also work under `/api/v1`. Health is at `GET /health` outside either prefix. Requests with a JSON body use `Content-Type: application/json`.

```json
{ "success": true, "data": [] }
```

Creates ordinarily return 201. Deletes return 204 where indicated. List endpoints return arrays in `data`. Errors include `success: false` and a message. Validation errors include field details.

```json
{
  "success": false,
  "message": "Request validation failed",
  "errors": [{ "field": "quantity", "message": "Invalid value" }]
}
```

| Status | Meaning                                                                        |
| ------ | ------------------------------------------------------------------------------ |
| 400    | Malformed request or missing guest session key                                 |
| 401    | Missing, invalid or expired token, invalid login, or inactive account          |
| 403    | Role cannot perform this action                                                |
| 404    | Resource absent or outside the caller’s ownership                              |
| 409    | Identifiers conflict, stock is insufficient, or order transition is disallowed |
| 413    | Request body exceeds size limit                                                |
| 415    | Unsupported upload format                                                      |
| 422    | Invalid field, unavailable item, or incompatible product and variant           |
| 429    | Authentication rate limit reached                                              |
| 500    | Unexpected server or database failure                                          |
| 503    | Health check could not confirm database readiness                              |

## Authentication and roles

Send `Authorization: Bearer <accessToken>`. The API checks the current role and account status on authenticated requests. Registration always creates a customer. For customer registration and login, the bearer token expires after 15 minutes by default. The API also sends a persistent, Secure, HttpOnly, SameSite=Lax refresh cookie. Use HTTPS and a same-site frontend and API. Refresh rotates the cookie without extending the 30-day session expiry. Logout revokes the current session and clears the browser cookie. Apply the session table with the backend database migration before deployment.

| Method | Path             | Body                                                                     |
| ------ | ---------------- | ------------------------------------------------------------------------ |
| POST   | `/auth/register` | `name`, `email`, Indian mobile `phone`, and `password` |
| POST   | `/auth/login`    | `identifier` containing email or phone, and `password`                   |
| POST   | `/auth/refresh` | Browser refresh cookie. Returns a new customer access token. |
| POST   | `/auth/logout` | Revokes the current customer session. Returns 204. |
| GET    | `/auth/profile` | Customer bearer token. Returns the current profile. |
| PATCH  | `/auth/profile` | Customer bearer token and `name`. Changing email or phone requires `currentPassword`. |

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 12,
      "name": "Sample Customer",
      "email": "customer@example.org",
      "phone": "9876543210",
      "role": "customer"
    },
    "accessToken": "<accessToken>"
  }
}
```

## Storefront and customer routes

| Method | Path                                | Access and input                                                                                         |
| ------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| GET    | `/catalog/categories`               | Public. Lists active categories and subcategory names.                                                   |
| GET    | `/catalog/concerns`                 | Public. Returns `id`, `name`, `slug`, `image`, `description`, and `productCount` for concerns mapped to visible products. |
| GET    | `/catalog/products`                 | Public. Query by category, subcategory, concern, search, minPrice, maxPrice, inStock, sort, page, limit. |
| GET    | `/catalog/products/:identifier`     | Public. Identifier is a product slug or ID.                                                              |
| GET    | `/catalog/banners`                  | Public. Active banners in sort order.                                                                    |
| GET    | `/catalog/external-catalogues`      | Public. Active external catalogue links, subject to the store setting.                                   |
| GET    | `/settings/public`                  | Public. Allowlisted store, contact, delivery, announcement and catalogue settings.                       |
| GET    | `/settings/whatsapp`                | Public. Returns `whatsappNumber` and `configurable`.                                                     |
| GET    | `/addresses`                        | Authenticated. Lists saved addresses.                                                                    |
| POST   | `/addresses`                        | Authenticated. Creates a saved address.                                                                  |
| PUT    | `/addresses/:id`                    | Authenticated. Replaces an owned address.                                                                |
| DELETE | `/addresses/:id`                    | Authenticated. Deletes an owned address and returns 204.                                                 |
| GET    | `/cart`                             | Guest session or authenticated cart. Returns a cart snapshot.                                            |
| POST   | `/cart/items`                       | Adds the requested quantity for a product and variant.                                                   |
| PUT    | `/cart/items/:productId/:variantId` | Sets `quantity`. Zero removes the line.                                                                  |
| DELETE | `/cart/items/:productId/:variantId` | Removes the line and returns the cart snapshot.                                                          |
| DELETE | `/cart`                             | Clears the cart and returns 204.                                                                         |
| POST   | `/cart/merge`                       | Bearer token and guest session key. Returns the merged cart.                                             |
| POST   | `/orders`                           | Authenticated checkout. Returns 503 when the store WhatsApp recipient is missing or invalid; no order or stock update occurs.                                                                         |
| GET    | `/orders/history`                   | Authenticated. Lists orders belonging to the account.                                                    |
| GET    | `/orders/:id`                       | Authenticated. Customer sees owned order only. Staff and admin may read any order.                       |

Catalogue price filters apply to base price and accept zero. Filters for category, subcategory and concern accept names or slugs. Sort values are `featured`, `bestseller`, `new`, `price-low`, and `price-high`. Bestseller prioritizes the explicit product flag. `inStock=true` requires stock and an enabled variant. Supplying page or limit opts into pagination. The default page is 1 and the default page size is 24, with a maximum of 100. The storefront keeps an array response when pagination is omitted.

Concern links use the concern slug, which takes precedence if it matches another concern's name. The product filter uses the existing `product_concerns` relationships. Store approved artwork URLs and optional descriptions in the nullable `concerns.image` and `concerns.description` columns. Run `npm run migrate:db` to add these columns to an existing schema.

A guest cart uses a stable, unguessable `X-Session-Key` of at most 100 characters. The key is a bearer credential for that cart. Signed-in sessions use the account cart. Send the guest key when merging. A stock conflict or unavailable guest item rolls back the whole merge so the guest can adjust the cart and retry. Stock is shared across variants.

Add-to-cart example

```json
{ "productId": 15, "variantId": "standard", "quantity": 2 }
```

Empty cart example

```json
{ "success": true, "data": { "cartId": 7, "items": [], "itemCount": 0, "subtotal": 0 } }
```

Address and checkout example. Omit `items` for address requests, and optionally send `isDefault`.

```json
{
  "fullName": "Sample Customer",
  "phone": "9876543210",
  "email": "customer@example.org",
  "address": "123 Sample Street",
  "city": "Mumbai",
  "state": "Maharashtra",
  "pinCode": "400001",
  "items": [{ "productId": 15, "variantId": "standard", "quantity": 2 }]
}
```

Checkout prices come from the catalogue and store settings. Successful checkout deducts stock and removes purchased quantities from the signed-in cart. An optional `Idempotency-Key` with 16–100 URL-safe characters can be reused to retry the same checkout. Generate a fresh random key for a new checkout. A successful response includes `id`, `orderNumber`, `status`, delivery/contact fields, `subtotal`, `deliveryCharge`, `total`, `whatsappUrl`, `createdAt`, and persisted `items`. The URL opens a WhatsApp draft and does not send a message or record payment.

## Admin routes

All routes under `/admin` require a current staff or admin account. Admin-only operations are marked in the table. Paginated lists accept `page`, `limit` and `search`, default to 24 rows, and accept up to 100. Order lists also accept `status`.

| Method | Path                                              | Input and result                                                                                                                                                                                 |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/admin/dashboard`                                | Product, customer and order counts, status aggregates, 10 recent orders, and up to 20 active catalogue products with stock at or below five. `orderValue` sums requested order totals by status. |
| GET    | `/admin/products`                                 | Paginated list including inactive products.                                                                                                                                                      |
| GET    | `/admin/products/:id`                             | Product detail including flags, category IDs, images and variants.                                                                                                                               |
| POST   | `/admin/products`                                 | Product body below.                                                                                                                                                                              |
| PUT    | `/admin/products/:id`                             | Product body below. Omitted optional fields are preserved.                                                                                                                                       |
| PATCH  | `/admin/products/:id`                             | Set stock and product flags. Only administrators can set isApproved.                                                                                                                                          |
| DELETE | `/admin/products/:id`                             | Deactivates and returns 204. Admin only.                                                                                                                                                         |
| GET    | `/admin/categories`                               | Includes inactive categories and their subcategories.                                                                                                                                            |
| POST   | `/admin/categories`                               | `name`, `slug`, optional `image`, `sortOrder`, `isActive`, `subcategories`.                                                                                                                      |
| PATCH  | `/admin/categories/:id`                           | Updates supplied category fields.                                                                                                                                                                |
| DELETE | `/admin/categories/:id`                           | Deactivates and returns 204. Admin only.                                                                                                                                                         |
| POST   | `/admin/categories/:categoryId/subcategories`     | `name`, `slug`, optional `sortOrder`, `isActive`.                                                                                                                                                |
| PATCH  | `/admin/categories/:categoryId/subcategories/:id` | Updates supplied subcategory fields.                                                                                                                                                             |
| DELETE | `/admin/categories/:categoryId/subcategories/:id` | Deactivates and returns 204. Admin only.                                                                                                                                                         |
| GET    | `/admin/banners`                                  | Includes inactive banners, sorted by order and ID.                                                                                                                                               |
| POST   | `/admin/banners`                                  | `title`, optional `subtitle`, `image`, `linkUrl`, `sortOrder`, `isActive`.                                                                                                                       |
| PATCH  | `/admin/banners/:id`                              | Updates supplied banner fields.                                                                                                                                                                  |
| DELETE | `/admin/banners/:id`                              | Returns 204. Admin only.                                                                                                                                                                         |
| GET    | `/admin/customers`                                | Paginated customer directory.                                                                                                                                                                    |
| GET    | `/admin/customers/:id`                            | Customer profile.                                                                                                                                                                                |
| PATCH  | `/admin/customers/:id`                            | `{"isActive":false}`. Admin only.                                                                                                                                                                |
| GET    | `/admin/customers/:id/orders`                     | Paginated order summaries for a customer.                                                                                                                                                        |
| GET    | `/admin/orders`                                   | Paginated order list. Search matches order number, name or phone.                                                                                                                                |
| GET    | `/admin/orders/:id`                               | Order and line-item details.                                                                                                                                                                     |
| PATCH  | `/admin/orders/:id/status`                        | `{"status":"processing"}`.                                                                                                                                                                       |
| GET    | `/admin/settings`                                 | Reads approved business settings.                                                                                                                                                                |
| PATCH  | `/admin/settings`                                 | Updates supplied business settings. Admin only.                                                                                                                                                  |
| POST   | `/admin/images`                                   | Raw image upload.                                                                                                                                                                                |
| DELETE | `/admin/images/:filename`                         | Deletes an unreferenced uploaded file and returns 204. Admin only.                                                                                                                               |

Product write example

```json
{
  "name": "Sample Product",
  "slug": "sample-product",
  "categoryId": 1,
  "subcategoryId": null,
  "description": "Sample catalogue entry",
  "price": 129,
  "stock": 15,
  "isActive": true,
  "isFeatured": false,
  "isNew": true,
  "isBestseller": false,
  "images": [{ "url": "/uploads/example.webp", "altText": "Sample Product" }],
  "variants": [
    {
      "id": "standard",
      "name": "Standard",
      "label": "Standard",
      "priceDelta": 0,
      "available": true
    }
  ]
}
```

Optional product fields also include `ingredients`, `usage`, `originalPrice`, `badge`, `rating` and `reviewCount`. Only submit verified ratings data. Passing `images` replaces the image list. Passing `variants` updates by variant code and makes omitted variants unavailable while preserving historical rows. Omit either array to preserve its records. Subcategory must belong to the selected category. Inactive categories and subcategories hide their products from the storefront.

The client catalogue exposes active, approved products with `is_demo=FALSE`. Products default to unapproved. An administrator can approve a verified product through the existing `PATCH /api/admin/products/:id` with `{ "isApproved": true }`. Staff full-product edits return the product to review. When `DEMO_CATALOG_ENABLED=true` outside production, customer catalogue and purchasing instead use active demo products and skip approval.

Existing admin paths remain available with their original methods.

| Method                 | Path                                                                 |
| ---------------------- | -------------------------------------------------------------------- |
| POST, PUT, DELETE      | `/catalog/admin/products` (use `/:id` for PUT and DELETE)            |
| POST                   | `/catalog/admin/categories`                                          |
| POST                   | `/catalog/admin/banners`                                             |
| GET, POST, PUT, DELETE | `/catalog/admin/external-catalogues` (use `/:id` for PUT and DELETE) |
| GET                    | `/orders/admin/all` (defaults to up to 500 orders for legacy calls)  |
| PUT                    | `/settings/whatsapp` (admin only)                                    |

External catalogue writes accept `name`, HTTP(S) `url`, optional `isActive` and `sortOrder`. Deletion is admin-only. Oriflame can be entered as an external link.

Settings patch example

```json
{
  "storeName": "Sample Store",
  "logoUrl": "/uploads/example.webp",
  "contactEmail": "store@example.org",
  "contactPhone": "+91 9876543210",
  "contactAddress": "Sample Road, Mumbai",
  "whatsappNumber": "919876543210",
  "deliveryCharge": 49,
  "freeDeliveryMinimum": 799,
  "externalCataloguesEnabled": true
}
```

`announcement` is also supported. Use the full international WhatsApp number with digits only. Delivery is free once the subtotal reaches the configured free-delivery minimum. A zero minimum applies free delivery to all orders.

### Order status transitions

| Current    | Allowed next status   |
| ---------- | --------------------- |
| received   | processing, cancelled |
| processing | shipped, cancelled    |
| shipped    | delivered             |
| delivered  | Terminal              |
| cancelled  | Terminal              |

Reapplying the current status succeeds without further stock changes. Cancelling before shipment restores stock once to products still referenced by the order, including inactive products. Legacy lines whose product was deleted cannot restore stock. Refunds remain part of the manual payment workflow.

### Image uploads

Send raw JPEG, PNG, or WebP bytes with the corresponding MIME type. Limit input to 5 MiB and 16 megapixels. The API validates a single frame, scales it to at most 1200 pixels per side, and stores optimized WebP bytes in MySQL. Uploading identical optimized bytes returns the existing URL. Save the returned URL using `PUT /api/admin/products/:id` (`images`, in gallery order), `PATCH /api/admin/categories/:id`, `PATCH /api/admin/banners/:id`, or `PATCH /api/admin/concerns/:id/image`. The concern endpoint accepts `{ "image": null }` to clear the field. Remove all references, including concern and store logo references, before deleting an asset.

Product image URLs, alt text, and ordering live in `product_images` under the existing product ID. The first available image becomes `image`, and `gallery` contains the available URLs in order. A product without images returns `image: null` and `gallery: []`. Category, banner, and concern image fields also return `null` when empty or when the referenced managed file is missing. For an existing database with the bundled demo artwork, apply `database/centralize-images.sql` to clear those URLs in place and preserve their rows.

```sh
curl -X POST http://localhost:5000/api/admin/images \
  -H 'Authorization: Bearer <accessToken>' \
  -H 'Content-Type: image/png' \
  --data-binary @image.png
```

```json
{
  "success": true,
  "data": {
    "filename": "bbe9dd00-3960-4f43-93a4-514ad62ea666.webp",
    "url": "/uploads/bbe9dd00-3960-4f43-93a4-514ad62ea666.webp"
  }
}
```

## Environment

| Variable                                 | Purpose                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| PORT, NODE_ENV                           | HTTP port (default 5000) and runtime mode                                               |
| DB_HOST, DB_PORT                         | MySQL host and port, defaulting to loopback and 3306                                    |
| DB_USER, DB_PASSWORD, DB_NAME            | MySQL credentials and selected schema                                                   |
| DB_SSL, DB_SSL_CA                        | Set DB_SSL=true for verified TLS. DB_SSL_CA is the optional CA certificate path.        |
| DB_SERVER_PUBLIC_KEY                     | Optional pinned MySQL RSA public key file for local password authentication without TLS |
| DB_CONNECTION_LIMIT                      | Maximum pooled connections, default 10                                                  |
| JWT_SECRET, JWT_EXPIRES_IN               | Signing secret and positive duration such as 7d                                         |
| TRUST_PROXY_HOPS                         | Optional exact number of trusted reverse proxy hops                                     |
| CORS_ORIGIN                              | Comma-separated frontend origins. Production requires explicit HTTPS origins.           |
| ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME  | Initial admin provisioning                                                              |
| WHATSAPP_STORE_NUMBER                    | Approved international WhatsApp recipient. Overrides the store setting; legacy WHATSAPP_NUMBER is a fallback.                                                          |
| IMAGE_PUBLIC_BASE_URL                    | Optional externally visible base URL for the MySQL-backed upload route                   |
