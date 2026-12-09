USE cosmetics_ecommerce;

INSERT IGNORE INTO categories (id,name,slug,image,sort_order) VALUES
(1,'Makeup','makeup','/product-1.svg',1),(2,'Skincare','skincare','/product-2.svg',2),(3,'Fragrance','fragrance','/product-5.svg',3),(4,'Tools','tools','/product-6.svg',4);

INSERT IGNORE INTO subcategories (id,category_id,name,slug,sort_order) VALUES
(1,1,'Lip','lip',1),(2,1,'Face','face',2),(3,1,'Eyes','eyes',3),(4,2,'Serums','serums',1),(5,2,'Moisturisers','moisturisers',2),(6,2,'Cleansers','cleansers',3),(7,3,'Mist','mist',1),(8,3,'Perfume','perfume',2),(9,4,'Brushes','brushes',1),(10,4,'Accessories','accessories',2);

INSERT IGNORE INTO concerns (id,name,slug) VALUES (1,'Everyday colour','everyday-colour'),(2,'Dullness','dullness'),(3,'Dryness','dryness'),(4,'Natural finish','natural-finish'),(5,'Sensitive skin','sensitive-skin'),(6,'Fresh scent','fresh-scent'),(7,'Application','application');

INSERT IGNORE INTO store_settings(setting_key,setting_value) VALUES ('whatsapp_number',''),('delivery_charge','49'),('free_delivery_minimum','799'),('announcement','Free delivery on prepaid orders above ₹799');

INSERT IGNORE INTO homepage_banners (id,title,subtitle,image,link_url,sort_order,is_active) VALUES
(1,'Beauty in your own way','Makeup and skincare for modern, effortless rituals','/hero.svg','/products',1,TRUE),(2,'Build your daily ritual','Discover thoughtful skincare essentials','/product-2.svg','/products?category=Skincare',2,TRUE);

INSERT IGNORE INTO products (id,category_id,subcategory_id,name,slug,description,ingredients,usage,price,original_price,stock,rating,review_count,badge,is_featured,is_new) VALUES
(1,1,1,'Velvet Matte Lipstick','velvet-matte-lipstick','A soft-matte lipstick with concentrated colour and a comfortable everyday finish.','Vitamin E, jojoba oil and skin-conditioning waxes.','Apply directly to clean lips, starting at the centre and blending outward.',399,499,18,4.8,124,'Best seller',TRUE,FALSE),(2,2,4,'Daily Glow Serum','daily-glow-serum','A lightweight hydrating serum formulated for a fresh, luminous daily finish.','Niacinamide, hyaluronic acid and botanical extracts.','Press 2-3 drops onto cleansed skin before moisturiser.',649,749,12,4.7,89,'New',TRUE,TRUE),(3,1,2,'Silk Touch Blush','silk-touch-blush','A buildable, finely milled blush that blends into a natural wash of colour.','Silica, mica and emollient esters.','Sweep onto cheeks with a soft brush and build as desired.',449,NULL,20,4.6,67,NULL,TRUE,FALSE),(4,2,5,'Hydra Face Cream','hydra-face-cream','A comforting face cream that helps maintain lasting moisture without heaviness.','Ceramides, glycerin and squalane.','Massage a small amount onto face and neck morning and evening.',549,649,9,4.9,156,'Save 15%',TRUE,TRUE),(5,3,7,'Soft Bloom Mist','soft-bloom-mist','A delicate floral mist with soft citrus and warm musk notes.','Alcohol, fragrance and skin-conditioning agents.','Spritz lightly onto pulse points from an arm-length distance.',599,NULL,14,4.5,43,NULL,FALSE,TRUE),(6,4,9,'Everyday Brush Set','everyday-brush-set','A coordinated set of everyday makeup brushes for a polished, effortless routine.','Soft synthetic fibres with reusable storage pouch.','Use each brush according to your preferred makeup texture.',799,999,7,4.8,71,'Limited',TRUE,FALSE);

INSERT IGNORE INTO product_images(product_id,url,alt_text,sort_order) SELECT id, CONCAT('/product-',id,'.svg'),name,1 FROM products;

INSERT IGNORE INTO product_variants(product_id,code,name,label,price_delta,available) VALUES
(1,'rosewood','Rosewood','Rosewood',0,TRUE),(1,'bare-pink','Bare Pink','Bare Pink',0,TRUE),(1,'berry','Berry','Berry',0,FALSE),(2,'30ml','30 ml','30 ml',0,TRUE),(2,'50ml','50 ml','50 ml',0,TRUE),(3,'peach','Peach Veil','Peach Veil',0,TRUE),(3,'soft-rose','Soft Rose','Soft Rose',0,TRUE),(4,'50g','50 g','50 g',0,TRUE),(4,'100g','100 g','100 g',0,FALSE),(5,'50ml','50 ml','50 ml',0,TRUE),(5,'100ml','100 ml','100 ml',0,TRUE),(6,'set','5-piece set','5-piece set',0,TRUE);

INSERT IGNORE INTO product_concerns(product_id,concern_id) VALUES (1,1),(2,2),(2,3),(3,4),(4,3),(4,5),(5,6),(6,7);
