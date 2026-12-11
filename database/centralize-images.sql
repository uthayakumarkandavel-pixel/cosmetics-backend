ALTER TABLE product_images MODIFY COLUMN url VARCHAR(500) NULL;

START TRANSACTION;

SET @legacy_images = '^/(product-[1-6]|hero)[.]svg$';

UPDATE product_images SET url = NULL WHERE REGEXP_LIKE(url, @legacy_images, 'c');
UPDATE categories SET image = NULL WHERE REGEXP_LIKE(image, @legacy_images, 'c');
UPDATE homepage_banners SET image = NULL WHERE REGEXP_LIKE(image, @legacy_images, 'c');
UPDATE concerns SET image = NULL WHERE REGEXP_LIKE(image, @legacy_images, 'c');

COMMIT;
