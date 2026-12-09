const express=require('express');
const {authenticate,authorize}=require('../middleware/auth');
const validate=require('../middleware/validate');
const {body,query,param}=require('express-validator');
const catalog=require('../services/catalogService');
const admin=require('../services/adminCatalogService');
const router=express.Router();
const productValidation=[
	body('name').trim().isLength({min:2,max:180}),
	body('slug').trim().isSlug().isLength({max:220}),
	body('categoryId').isInt({min:1}),
	body('subcategoryId').optional({checkFalsy:true}).isInt({min:1}),
	body('description').trim().notEmpty(),
	body('price').isFloat({min:0,max:99999999.99}),
	body('originalPrice').optional({nullable:true}).isFloat({min:0,max:99999999.99}),
	body('stock').optional().isInt({min:0}),
	body('rating').optional().isFloat({min:0,max:5}),
	body('reviewCount').optional().isInt({min:0}),
	body('isFeatured').optional().isBoolean().toBoolean(),
	body('isNew').optional().isBoolean().toBoolean(),
	body('isActive').optional().isBoolean().toBoolean(),
	body('images').optional().isArray({max:12}),
	body('images.*').custom((image)=>{
		if(typeof image==='string')return image.length>0&&image.length<=500&&(image.startsWith('/')||/^https?:\/\//i.test(image));
		return image&&typeof image==='object'&&typeof image.url==='string'&&image.url.length>0&&image.url.length<=500&&(image.url.startsWith('/')||/^https?:\/\//i.test(image.url))&&(image.altText===undefined||typeof image.altText==='string'&&image.altText.length<=180);
	}),
	body('variants').optional().isArray({max:100}),
	body('variants.*').custom((variant)=>variant&&typeof variant==='object'&&!Array.isArray(variant)&&typeof variant.id==='string'&&variant.id.length>0&&variant.id.length<=100&&typeof variant.name==='string'&&variant.name.length>0&&variant.name.length<=120&&typeof variant.label==='string'&&variant.label.length>0&&variant.label.length<=120&&(variant.priceDelta===undefined||Number.isFinite(Number(variant.priceDelta))&&Number(variant.priceDelta)>=0)&&(variant.available===undefined||typeof variant.available==='boolean')),
];

router.get('/categories',async(req,res,next)=>{try{res.json({success:true,data:await catalog.getCategories()});}catch(error){next(error)}});
router.get('/products',[query('category').optional().isString(),query('subcategory').optional().isString(),query('concern').optional().isString(),query('search').optional().isString(),query('maxPrice').optional().isFloat({min:0}),query('sort').optional().isIn(['featured','bestseller','new','price-low','price-high']),validate],async(req,res,next)=>{try{res.json({success:true,data:await catalog.getProducts(req.query)});}catch(error){next(error)}});
router.get('/banners',async(req,res,next)=>{try{res.json({success:true,data:await catalog.getBanners()});}catch(error){next(error)}});
router.get('/external-catalogues',async(req,res,next)=>{try{res.json({success:true,data:await admin.listExternalCatalogues()});}catch(error){next(error)}});
router.get('/products/:identifier',async(req,res,next)=>{try{const product=await catalog.getProduct(req.params.identifier);if(!product)return res.status(404).json({success:false,message:'Product not found'});res.json({success:true,data:product});}catch(error){next(error)}});

router.post('/admin/products',[authenticate,authorize('admin','staff'),...productValidation,validate],async(req,res,next)=>{try{res.status(201).json({success:true,data:await admin.createProduct(req.body)});}catch(error){next(error)}});
router.put('/admin/products/:id',[authenticate,authorize('admin','staff'),param('id').isInt({min:1}),...productValidation,validate],async(req,res,next)=>{try{res.json({success:true,data:await admin.updateProduct(req.params.id,req.body)});}catch(error){next(error)}});
router.delete('/admin/products/:id',[authenticate,authorize('admin'),param('id').isInt({min:1}),validate],async(req,res,next)=>{try{await admin.deleteProduct(req.params.id);res.status(204).send();}catch(error){next(error)}});
router.post('/admin/categories',[authenticate,authorize('admin','staff'),body('name').trim().isLength({min:2,max:80}),body('slug').trim().isSlug().isLength({max:100}),body('image').optional({nullable:true}).isLength({max:500}),body('sortOrder').optional().isInt().toInt(),body('isActive').optional().isBoolean().toBoolean(),body('subcategories').optional().isArray({max:50}),body('subcategories.*').custom((item)=>typeof item==='string'&&item.trim().length>0&&item.length<=80||item&&typeof item==='object'&&typeof item.name==='string'&&item.name.trim().length>0&&item.name.length<=80),validate],async(req,res,next)=>{try{res.status(201).json({success:true,data:await admin.createCategory(req.body)});}catch(error){next(error)}});
router.post('/admin/banners',[authenticate,authorize('admin','staff'),body('title').trim().notEmpty(),validate],async(req,res,next)=>{try{res.status(201).json({success:true,data:await admin.setBanner(req.body)});}catch(error){next(error)}});
router.get('/admin/external-catalogues',[authenticate,authorize('admin','staff')],async(req,res,next)=>{try{res.json({success:true,data:await admin.listExternalCatalogues(false)});}catch(error){next(error)}});
router.post('/admin/external-catalogues',[authenticate,authorize('admin','staff'),body('name').trim().isLength({min:2,max:120}),body('url').isURL({protocols:['http','https'],require_protocol:true}),body('sortOrder').optional().isInt({min:0}).toInt(),body('isActive').optional().isBoolean().toBoolean(),validate],async(req,res,next)=>{try{res.status(201).json({success:true,data:await admin.createExternalCatalogue(req.body)});}catch(error){next(error)}});
router.put('/admin/external-catalogues/:id',[authenticate,authorize('admin','staff'),param('id').isInt({min:1}),body('name').trim().isLength({min:2,max:120}),body('url').isURL({protocols:['http','https'],require_protocol:true}),body('sortOrder').optional().isInt({min:0}).toInt(),body('isActive').optional().isBoolean().toBoolean(),validate],async(req,res,next)=>{try{res.json({success:true,data:await admin.updateExternalCatalogue(req.params.id,req.body)});}catch(error){next(error)}});
router.delete('/admin/external-catalogues/:id',[authenticate,authorize('admin'),param('id').isInt({min:1}),validate],async(req,res,next)=>{try{await admin.deleteExternalCatalogue(req.params.id);res.status(204).send();}catch(error){next(error)}});
module.exports=router;
