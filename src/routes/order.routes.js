const express=require('express');
const {body}=require('express-validator');
const validate=require('../middleware/validate');
const {authenticate,optionalAuthenticate,authorize}=require('../middleware/auth');
const orders=require('../services/orderService');
const router=express.Router();

const checkoutValidation=[body('fullName').trim().isLength({min:2}),body('phone').matches(/^[6-9]\d{9}$/),body('email').optional({checkFalsy:true}).isEmail(),body('address').trim().isLength({min:8}),body('city').trim().notEmpty(),body('state').trim().notEmpty(),body('pinCode').matches(/^\d{6}$/),body('items').isArray({min:1}),body('items.*.productId').isInt({min:1}),body('items.*.variantId').isString().trim().isLength({min:1,max:100}),body('items.*.quantity').isInt({min:1}),validate];
router.post('/',optionalAuthenticate,checkoutValidation,async(req,res,next)=>{try{res.status(201).json({success:true,data:await orders.createOrder(req.user?.sub||null,req.body)});}catch(error){next(error)}});
router.get('/history',authenticate,async(req,res,next)=>{try{res.json({success:true,data:await orders.history(req.user.sub)});}catch(error){next(error)}});
router.get('/admin/all',[authenticate,authorize('admin','staff')],async(req,res,next)=>{try{res.json({success:true,data:await orders.listAll()});}catch(error){next(error)}});
router.get('/:id',authenticate,async(req,res,next)=>{try{const order=await orders.getOrder(req.params.id,req.user.role==='admin'||req.user.role==='staff'?null:req.user.sub);if(!order)return res.status(404).json({success:false,message:'Order not found'});res.json({success:true,data:order});}catch(error){next(error)}});
module.exports=router;
