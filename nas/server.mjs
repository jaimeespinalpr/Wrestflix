import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root=fs.realpathSync(process.env.VIDEO_DIR || '/videos');
const origin=process.env.FRONTEND_ORIGIN || 'https://jaimeespinalpr.github.io';
const code=process.env.ACCESS_CODE || '';
const secret=process.env.SIGNING_SECRET || '';
const pinMode=/^[0-9]{4}$/.test(code);
if((!pinMode && code.length<20) || secret.length<32) throw Error('Configure ACCESS_CODE (4 digits or 20+ characters) and SIGNING_SECRET (32+ characters).');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const mac=s=>crypto.createHmac('sha256',secret).update(s).digest('base64url');
const equal=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const issue=(kind,id,ttl)=>{const p=Buffer.from(JSON.stringify({kind,id,exp:Date.now()+ttl,nonce:crypto.randomBytes(12).toString('hex')})).toString('base64url');return p+'.'+mac(p)};
function check(token,kind,id){try{const [p,m,...rest]=String(token||'').split('.');if(rest.length||!p||!m||!equal(mac(p),m))return false;const x=JSON.parse(Buffer.from(p,'base64url'));return x.kind===kind&&x.exp>Date.now()&&(id===undefined||x.id===id)}catch{return false}}
const types={'.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm','.mov':'video/quicktime'};
let cache=new Map(),last=0;
function library(){if(Date.now()-last<5000)return cache;const out=new Map();function walk(dir,depth=0){if(depth>15)return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(e.name.startsWith('.')||e.isSymbolicLink())continue;const file=path.join(dir,e.name);if(e.isDirectory())walk(file,depth+1);else if(e.isFile()&&types[path.extname(e.name).toLowerCase()]){const rel=path.relative(root,file);const id=hash(rel);const title=path.basename(file,path.extname(file)).replace(/[_-]+/g,' ');const category=path.dirname(rel)==='.'?'General':rel.split(path.sep)[0];let poster=null;for(const ext of ['.jpg','.jpeg','.png']){const p=file.slice(0,-path.extname(file).length)+ext;try{if(fs.lstatSync(p).isFile()){poster=p;break}}catch{}}out.set(id,{id,title,category,file,poster})}}}walk(root);cache=out;last=Date.now();return cache}
function realFile(file){const resolved=fs.realpathSync(file);if(!resolved.startsWith(root+path.sep)||!fs.statSync(resolved).isFile())throw Error('Invalid file');return resolved}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
// Global failed-attempt budget: never trust client-supplied forwarding headers.
// No successful login resets the budget. In-memory counters reset on restart.
let failures=[];
function limit(){const now=Date.now();failures=failures.filter(t=>t>now-86400000);return failures.length<20 && failures.filter(t=>t>now-3600000).length<5}
function failedLogin(){failures.push(Date.now())}
async function body(req){let n=0,parts=[];for await(const p of req){n+=p.length;if(n>4096)throw Error('Body too large');parts.push(p)}return JSON.parse(Buffer.concat(parts).toString('utf8'))}
function stream(req,res,file,type){const safe=realFile(file),size=fs.statSync(safe).size;let start=0,end=size-1,status=200;const range=req.headers.range;const headers={'Content-Type':type,'Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])||!size){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}if(!m[1]){const suffix=Number(m[2]);start=Math.max(0,size-suffix)}else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}status=206;headers['Content-Range']='bytes '+start+'-'+end+'/'+size}headers['Content-Length']=size?end-start+1:0;res.writeHead(status,headers);if(req.method==='HEAD'||!size)return res.end();const input=fs.createReadStream(safe,{start,end});input.on('error',()=>res.destroy());res.on('close',()=>input.destroy());input.pipe(res)}
http.createServer(async(req,res)=>{try{
 const requestedOrigin=req.headers.origin;
 if(requestedOrigin===origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, Range');res.setHeader('Access-Control-Allow-Methods','GET, HEAD, POST, OPTIONS')}
 if(req.method==='OPTIONS'){res.writeHead(requestedOrigin===origin?204:403);return res.end()}
 const u=new URL(req.url,'http://localhost'),p=u.pathname,method=req.method;
 if(p==='/health'&&method==='GET')return json(res,200,{status:'ok'});
 if(p==='/api/login'&&method==='POST'){if(requestedOrigin&&requestedOrigin!==origin)return json(res,403,{error:'Forbidden'});let b;try{b=await body(req)}catch{return json(res,400,{error:'Invalid request'})}if(!limit()){res.setHeader('Retry-After','3600');return json(res,429,{error:'Too many failed attempts. Try again later.'})}if(typeof b?.code!=='string'||!equal(hash(b.code),hash(code))){failedLogin();return json(res,401,{error:'Unauthorized'})}return json(res,200,{token:issue('session','viewer',8*3600000)})}
 const session=String(req.headers.authorization||'').replace(/^Bearer /,'');
 if(p==='/api/videos'&&method==='GET'){if(!check(session,'session'))return json(res,401,{error:'Unauthorized'});return json(res,200,{videos:[...library().values()].sort((a,b)=>a.title.localeCompare(b.title)).map(v=>({id:v.id,title:v.title,category:v.category,poster:v.poster?'/poster/'+v.id+'?t='+encodeURIComponent(issue('poster',v.id,8*3600000)):null}))})}
 const play=/^\/api\/play\/([a-f0-9]{64})$/.exec(p);
 if(play&&method==='POST'){if(!check(session,'session'))return json(res,401,{error:'Unauthorized'});if(!library().has(play[1]))return json(res,404,{error:'Not found'});return json(res,200,{url:'/media/'+play[1]+'?t='+encodeURIComponent(issue('media',play[1],2*3600000))})}
 const match=/^\/(media|poster)\/([a-f0-9]{64})$/.exec(p);
 if(match&&['GET','HEAD'].includes(method)){const [,kind,id]=match;if(!check(u.searchParams.get('t'),kind,id))return json(res,401,{error:'Unauthorized'});const v=library().get(id),file=kind==='media'?v?.file:v?.poster;if(!file)return json(res,404,{error:'Not found'});return stream(req,res,file,kind==='media'?types[path.extname(file).toLowerCase()]:(path.extname(file)==='.png'?'image/png':'image/jpeg'))}
 return json(res,404,{error:'Not found'});
 }catch{if(!res.headersSent)json(res,500,{error:'Server error'});else res.destroy()}
}).listen(8080,'0.0.0.0',()=>console.log('WrestFlix API listening on port 8080'));
