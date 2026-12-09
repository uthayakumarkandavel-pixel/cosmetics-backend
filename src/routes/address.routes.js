const express=require('express');
const {body,param}=require('express-validator');
const validate=require('../middleware/validate');
const {authenticate}=require('../middleware/auth');
const address=require('../services/addressService');
const router=express.Router();

const addressValidation=[body('fullName').trim().isLength({min:2}),body('phone').matches(/^[6-9]\d{9}$/),body('email').optional({checkFalsy:true}).isEmail(),body('address').trim().isLength({min:8}),body('city').trim().notEmpty(),body('state').trim().notEmpty(),body('pinCode').matches(/^\d{6}$/),body('isDefault').optional().isBoolean().toBoolean(),validate];
router.use(authenticate);
router.get('/',async(req,res,next)=>{try{res.json({success:true,data:await address.list(req.user.sub)});}catch(error){next(error)}});
router.post('/',addressValidation,async(req,res,next)=>{try{res.status(201).json({success:true,data:await address.create(req.user.sub,req.body)});}catch(error){next(error)}});
router.put('/:id',[param('id').isInt({min:1}),...addressValidation],async(req,res,next)=>{try{res.json({success:true,data:await address.update(req.user.sub,req.params.id,req.body)});}catch(error){next(error)}});
router.delete('/:id',[param('id').isInt({min:1}),validate],async(req,res,next)=>{try{await address.remove(req.user.sub,req.params.id);res.status(204).send();}catch(error){next(error)}});
module.exports=router;
