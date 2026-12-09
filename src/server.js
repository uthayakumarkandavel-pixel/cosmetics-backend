require('dotenv').config({path:require('path').join(__dirname,'..','.env')});
const app=require('./app');
const port=Number(process.env.PORT||5000);

async function start(){
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.includes('replace-with')) {
    throw new Error('JWT_SECRET must be set to at least 32 characters');
  }
  const server=app.listen(port,'0.0.0.0',()=>console.log(`Velora API listening on http://localhost:${port}`));
  server.on('error',(error)=>{console.error(error);process.exit(1);});
}

start();
