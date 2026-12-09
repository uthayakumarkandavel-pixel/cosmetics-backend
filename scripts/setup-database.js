require('dotenv').config({path:require('path').join(__dirname,'..','.env')});
const fs=require('fs');
const path=require('path');
const mysql=require('mysql2/promise');
const bcrypt=require('bcrypt');

async function runFile(connection,file){
  const sql=fs.readFileSync(file,'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  const statements=sql.split(/;\s*(?:\r?\n|$)/).map((statement)=>statement.trim()).filter(Boolean);
  for(const statement of statements)await connection.query(statement);
}

async function main(){
  const connection=await mysql.createConnection({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER,password:process.env.DB_PASSWORD,multipleStatements:true});
  await runFile(connection,path.join(__dirname,'..','database','schema.sql'));
  await runFile(connection,path.join(__dirname,'..','database','seed.sql'));
  if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD||process.env.ADMIN_PASSWORD.length<12){
    throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in backend/.env');
  }
  const passwordHash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12);
  await connection.execute(`INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,'admin')
    ON DUPLICATE KEY UPDATE name=VALUES(name),password_hash=VALUES(password_hash),role='admin',is_active=TRUE`,[process.env.ADMIN_NAME||'Store Administrator',process.env.ADMIN_EMAIL.trim().toLowerCase(),passwordHash]);
  await connection.end();
  console.log('Database schema, catalogue seed, and initial admin setup completed.');
}
main().catch((error)=>{console.error(error.message);process.exit(1);});
