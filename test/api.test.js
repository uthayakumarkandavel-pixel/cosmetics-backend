const test=require('node:test');
const assert=require('node:assert/strict');
const jwt=require('jsonwebtoken');
process.env.NODE_ENV='test';
process.env.JWT_SECRET='a-test-only-secret-that-is-long-enough-for-jwt-signing';
const app=require('../src/app');

let server;
let baseUrl;
test.before(async()=>{server=app.listen(0,'127.0.0.1');await new Promise((resolve)=>server.once('listening',resolve));baseUrl=`http://127.0.0.1:${server.address().port}`;});
test.after(async()=>{await new Promise((resolve)=>server.close(resolve));});

test('unknown API route returns centralized JSON 404',async()=>{const response=await fetch(`${baseUrl}/api/v1/not-real`);assert.equal(response.status,404);assert.deepEqual(await response.json(),{success:false,message:'API route not found'});});
test('malformed JSON uses centralized 400 response',async()=>{const response=await fetch(`${baseUrl}/api/v1/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:'{' });assert.equal(response.status,400);assert.equal((await response.json()).success,false);});
test('invalid catalogue sort is rejected before database access',async()=>{const response=await fetch(`${baseUrl}/api/v1/catalog/products?sort=price;drop`);assert.equal(response.status,422);const body=await response.json();assert.equal(body.success,false);assert.equal(body.message,'Request validation failed');});
test('requested unversioned /api prefix is mounted',async()=>{const response=await fetch(`${baseUrl}/api/catalog/products?sort=price;drop`);assert.equal(response.status,422);assert.equal((await response.json()).message,'Request validation failed');});
test('customer address API requires a valid bearer token',async()=>{const response=await fetch(`${baseUrl}/api/v1/addresses`);assert.equal(response.status,401);assert.equal((await response.json()).message,'Authentication required');});
test('cart merge requires an authenticated customer',async()=>{const response=await fetch(`${baseUrl}/api/cart/merge`,{method:'POST'});assert.equal(response.status,401);assert.equal((await response.json()).message,'Authentication required');});
test('admin catalogue API rejects unauthenticated access',async()=>{const response=await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`);assert.equal(response.status,401);});
test('customer token cannot access admin catalogue routes',async()=>{const token=jwt.sign({sub:9,role:'customer'},process.env.JWT_SECRET);const response=await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`,{headers:{authorization:`Bearer ${token}`}});assert.equal(response.status,403);});
test('CORS only reflects configured local Angular origin',async()=>{const allowed=await fetch(`${baseUrl}/api/v1/catalog/products?sort=invalid`,{headers:{Origin:'http://localhost:4200'}});assert.equal(allowed.headers.get('access-control-allow-origin'),'http://localhost:4200');const blocked=await fetch(`${baseUrl}/api/v1/catalog/products?sort=invalid`,{headers:{Origin:'https://untrusted.example'}});assert.equal(blocked.headers.get('access-control-allow-origin'),null);});
test('external catalogue URLs reject unsafe protocols',async()=>{const token=jwt.sign({sub:1,role:'admin'},process.env.JWT_SECRET);const response=await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify({name:'Unsafe',url:'javascript:alert(1)'})});assert.equal(response.status,422);});
test('admin product route rejects malformed nested variants before database access',async()=>{const token=jwt.sign({sub:1,role:'admin'},process.env.JWT_SECRET);const response=await fetch(`${baseUrl}/api/v1/catalog/admin/products`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify({name:'Test Product',slug:'test-product',categoryId:1,description:'Test',price:10,variants:[{id:'shade'}]})});assert.equal(response.status,422);assert.equal((await response.json()).message,'Request validation failed');});
