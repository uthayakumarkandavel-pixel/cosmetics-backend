const http=require('http');

function request(port,path){return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path,method:'GET'},(res)=>{let body='';res.on('data',(chunk)=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,body:body?JSON.parse(body):null}));});req.on('error',reject);req.end();});}

async function main(){const port=Number(process.env.PORT||3000);for(const path of ['/health','/api/v1/catalog/categories','/api/v1/catalog/products','/api/v1/catalog/banners']){const result=await request(port,path);console.log(`${path} ${result.status}`);} }
main().catch((error)=>{console.error(error);process.exit(1);});
