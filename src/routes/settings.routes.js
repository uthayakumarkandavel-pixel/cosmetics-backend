const express=require('express');
const {body}=require('express-validator');
const validate=require('../middleware/validate');
const {authenticate,authorize}=require('../middleware/auth');
const {pool}=require('../config/database');
const router=express.Router();

router.get('/public',async(req,res,next)=>{try{const [rows]=await pool.execute("SELECT setting_key,setting_value FROM store_settings WHERE setting_key IN ('announcement','whatsapp_number','delivery_charge','free_delivery_minimum')");const settings=Object.fromEntries(rows.map((row)=>[row.setting_key,row.setting_value]));res.json({success:true,data:{announcement:settings.announcement||'',whatsappNumber:settings.whatsapp_number||process.env.WHATSAPP_NUMBER||'',deliveryCharge:Number(settings.delivery_charge||0),freeDeliveryMinimum:Number(settings.free_delivery_minimum||0)}});}catch(error){next(error)}});
router.get('/whatsapp',async(req,res,next)=>{try{const [rows]=await pool.execute("SELECT setting_value FROM store_settings WHERE setting_key='whatsapp_number' LIMIT 1");res.json({success:true,data:{whatsappNumber:rows[0]?.setting_value||process.env.WHATSAPP_NUMBER||'',configurable:true}});}catch(error){next(error)}});
router.put('/whatsapp',[authenticate,authorize('admin'),body('whatsappNumber').trim().matches(/^\d{8,15}$/),validate],async(req,res,next)=>{try{await pool.execute('INSERT INTO store_settings(setting_key,setting_value) VALUES (\'whatsapp_number\',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',[req.body.whatsappNumber]);res.json({success:true,data:{whatsappNumber:req.body.whatsappNumber}});}catch(error){next(error)}});
module.exports=router;
