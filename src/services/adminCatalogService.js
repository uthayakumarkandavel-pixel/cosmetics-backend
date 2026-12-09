const { pool } = require('../config/database');

async function validateCategory(connection, categoryId, subcategoryId) {
  const [categories] = await connection.execute('SELECT id FROM categories WHERE id=? LIMIT 1', [categoryId]);
  if (!categories[0]) throw Object.assign(new Error('Category not found'), { statusCode: 404 });
  if (subcategoryId) {
    const [subcategories] = await connection.execute('SELECT id FROM subcategories WHERE id=? AND category_id=? LIMIT 1', [subcategoryId, categoryId]);
    if (!subcategories[0]) throw Object.assign(new Error('Subcategory does not belong to the selected category'), { statusCode: 422 });
  }
}

async function createProduct(data) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await validateCategory(connection, data.categoryId, data.subcategoryId);
    const [result] = await connection.execute(`INSERT INTO products(category_id,subcategory_id,name,slug,description,ingredients,usage,price,original_price,stock,rating,review_count,badge,is_featured,is_new,is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [data.categoryId,data.subcategoryId||null,data.name,data.slug,data.description,data.ingredients||null,data.usage||null,data.price,data.originalPrice||null,data.stock||0,data.rating||0,data.reviewCount||0,data.badge||null,Boolean(data.isFeatured),Boolean(data.isNew),data.isActive!==false]);
    if (data.images?.length) await saveImages(connection, result.insertId, data.images);
    if (data.variants?.length) {
      for (const variant of data.variants) {
        await connection.execute('INSERT INTO product_variants(product_id,code,name,label,price_delta,available) VALUES (?,?,?,?,?,?)', [result.insertId,variant.id,variant.name,variant.label,variant.priceDelta||0,variant.available!==false]);
      }
    }
    await connection.commit();
    return { id:result.insertId, ...data };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function saveImages(connection,productId,images){for(let index=0;index<images.length;index++){const image=images[index];await connection.execute('INSERT INTO product_images(product_id,url,alt_text,sort_order) VALUES (?,?,?,?)',[productId,typeof image==='string'?image:image.url,typeof image==='object'?image.altText||null:null,index]);}}

async function updateProduct(id,data){
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute('SELECT id FROM products WHERE id=? FOR UPDATE', [id]);
    if (!existing[0]) throw Object.assign(new Error('Product not found'), { statusCode:404 });
    await validateCategory(connection, data.categoryId, data.subcategoryId);
    await connection.execute(`UPDATE products SET category_id=?,subcategory_id=?,name=?,slug=?,description=?,ingredients=?,usage=?,price=?,original_price=?,stock=?,rating=?,review_count=?,badge=?,is_featured=?,is_new=?,is_active=? WHERE id=?`, [data.categoryId,data.subcategoryId||null,data.name,data.slug,data.description,data.ingredients||null,data.usage||null,data.price,data.originalPrice||null,data.stock||0,data.rating||0,data.reviewCount||0,data.badge||null,Boolean(data.isFeatured),Boolean(data.isNew),data.isActive!==false,id]);
    if (data.images) {
      await connection.execute('DELETE FROM product_images WHERE product_id=?', [id]);
      await saveImages(connection, id, data.images);
    }
    if (data.variants) {
      await connection.execute('DELETE FROM product_variants WHERE product_id=?', [id]);
      for (const variant of data.variants) {
        await connection.execute('INSERT INTO product_variants(product_id,code,name,label,price_delta,available) VALUES (?,?,?,?,?,?)', [id,variant.id,variant.name,variant.label,variant.priceDelta||0,variant.available!==false]);
      }
    }
    await connection.commit();
    return { id:Number(id), ...data };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function deleteProduct(id){const [result]=await pool.execute('DELETE FROM products WHERE id=?',[id]);if(!result.affectedRows)throw Object.assign(new Error('Product not found'),{statusCode:404});}

async function createCategory(data){const [result]=await pool.execute('INSERT INTO categories(name,slug,image,is_active,sort_order) VALUES (?,?,?,?,?)',[data.name,data.slug,data.image||null,data.isActive!==false,data.sortOrder||0]);if(data.subcategories?.length){for(const sub of data.subcategories){await pool.execute('INSERT INTO subcategories(category_id,name,slug) VALUES (?,?,?)',[result.insertId,sub.name||sub,sub.slug||String(sub.name||sub).toLowerCase().replace(/[^a-z0-9]+/g,'-')]);}}return{id:result.insertId,...data};}

async function setBanner(data){const [result]=await pool.execute('INSERT INTO homepage_banners(title,subtitle,image,link_url,sort_order,is_active) VALUES (?,?,?,?,?,?)',[data.title,data.subtitle||null,data.image||null,data.linkUrl||null,data.sortOrder||0,data.isActive!==false]);return{id:result.insertId,...data};}

async function listExternalCatalogues(activeOnly=true){const [rows]=await pool.execute(`SELECT id,name,url,is_active AS isActive,sort_order AS sortOrder FROM external_catalogues ${activeOnly?'WHERE is_active=TRUE':''} ORDER BY sort_order,id`);return rows.map((row)=>({...row,isActive:Boolean(row.isActive)}));}
async function createExternalCatalogue(data){const [result]=await pool.execute('INSERT INTO external_catalogues(name,url,is_active,sort_order) VALUES (?,?,?,?)',[data.name,data.url,data.isActive!==false,data.sortOrder||0]);return{id:result.insertId,...data,isActive:data.isActive!==false};}
async function updateExternalCatalogue(id,data){const [result]=await pool.execute('UPDATE external_catalogues SET name=?,url=?,is_active=?,sort_order=? WHERE id=?',[data.name,data.url,data.isActive!==false,data.sortOrder||0,id]);if(!result.affectedRows)throw Object.assign(new Error('External catalogue not found'),{statusCode:404});return{id:Number(id),...data,isActive:data.isActive!==false};}
async function deleteExternalCatalogue(id){const [result]=await pool.execute('DELETE FROM external_catalogues WHERE id=?',[id]);if(!result.affectedRows)throw Object.assign(new Error('External catalogue not found'),{statusCode:404});}

module.exports={createProduct,updateProduct,deleteProduct,createCategory,setBanner,listExternalCatalogues,createExternalCatalogue,updateExternalCatalogue,deleteExternalCatalogue};
