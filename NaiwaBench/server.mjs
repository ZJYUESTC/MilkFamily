import http from 'node:http'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT||8791),base=process.env.BASE_URL||'http://127.0.0.1:'+port
const local=base==='http://127.0.0.1:'+port,owner=Number(process.env.OWNER_ID||183108765)
if(!local&&!base.startsWith('https://'))throw Error('Configure HTTPS')
const tasks=JSON.parse(fs.readFileSync('tasks.json','utf8'))
fs.mkdirSync('private',{recursive:true})
const db=new DatabaseSync('private/data.sqlite')
db.exec(`CREATE TABLE IF NOT EXISTS sessions(s TEXT PRIMARY KEY,id INTEGER,name TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,task TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY,work TEXT,uid INTEGER,name TEXT,marks TEXT,note TEXT,score INTEGER,status TEXT DEFAULT '待复核',UNIQUE(work,uid));`)
const sql=q=>db.prepare(q),rand=()=>randomBytes(32).toString('base64url')
let auth=process.env.GITHUB_CLIENT_ID?{client_id:process.env.GITHUB_CLIENT_ID,client_secret:process.env.GITHUB_CLIENT_SECRET}:fs.existsSync('private/auth.json')?JSON.parse(fs.readFileSync('private/auth.json')):null
const pending=new Map()
function check(ok,status=400){if(!ok)throw Object.assign(Error(),{status})}
async function github(url,data,token){
 const res=await fetch(url,{method:data?'POST':'GET',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'NaiwaBench',...(token?{Authorization:'Bearer '+token}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(20000)})
 check(res.ok,502);return await res.json()
}
async function body(req,max=8192){
 let chunks=[],size=0
 for await(const chunk of req){size+=chunk.length;check(size<=max,413);chunks.push(chunk)}
 return Buffer.concat(chunks)
}
const server=http.createServer(async(req,res)=>{
 const cookie=(key,value,age)=>res.setHeader('Set-Cookie',key+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(local?'':'; Secure'))
 const send=(v,type='application/json; charset=utf-8')=>{res.setHeader('Content-Type',type);res.end(typeof v==='string'||Buffer.isBuffer(v)?v:JSON.stringify(v))}
 const redirect=url=>{res.writeHead(302,{Location:url});res.end()}
 const file=(path,mime)=>{check(fs.existsSync(path),404);res.setHeader('Content-Type',mime);fs.createReadStream(path).pipe(res)}
 try{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
 check(req.headers.host===new URL(base).host,403)
 const url=new URL(req.url,base),path=url.pathname,params=url.searchParams
 const cookies=Object.fromEntries((req.headers.cookie||'').split('; ').map(x=>x.split('=')))
 const now=Date.now(),user=sql('SELECT id,name FROM sessions WHERE s=? AND expires>?').get(cookies.sid||'',now)
 const admin=user?.id===owner
 if(req.method==='POST')check(req.headers.origin===base&&req.headers['x-naiwa']==='1',403)
 if(path==='/')return file('review.html','text/html; charset=utf-8')
 if(path==='/app.js')return file('app.js','text/javascript; charset=utf-8')
 if(path==='/session')return send({user,admin,configured:!!auth,setup:local&&!auth})
 if(path==='/login'||path==='/setup'){
  const setup=path==='/setup';check(setup?local&&!auth:!!auth,403)
  for(const [key,data] of pending)if(data.until<now)pending.delete(key)
  const state=rand(),verifier=rand();pending.set(state,{verifier,until:now+600000,setup});cookie('state',state,600)
  if(setup){
   const manifest={name:'NaiwaBench-'+state.slice(0,7),url:base,redirect_url:base+'/registered',callback_urls:[base+'/callback'],hook_attributes:{active:false},public:true,default_permissions:{}}
   return send('<meta charset=utf-8><form action="https://github.com/settings/apps/new?state='+state+'" method=post><input type=hidden name=manifest value="'+JSON.stringify(manifest).replaceAll('"','&quot;')+'"><button style="font-size:20px;padding:18px">在 GitHub 确认创建登录应用</button></form>','text/html; charset=utf-8')
  }
  return redirect('https://github.com/login/oauth/authorize?'+new URLSearchParams({client_id:auth.client_id,redirect_uri:base+'/callback',state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}))
 }
 if(path==='/registered'||path==='/callback'){
  const state=params.get('state'),data=pending.get(state),code=params.get('code')
  check(data&&data.until>now&&state===cookies.state&&data.setup===(path==='/registered')&&code,403);pending.delete(state)
  if(data.setup){
   check(local&&!auth,403)
   const app=await github('https://api.github.com/app-manifests/'+encodeURIComponent(code)+'/conversions',{})
   check(app.owner.id===owner&&app.client_secret,403)
   const config={client_id:app.client_id,client_secret:app.client_secret}
   fs.writeFileSync('private/auth.json',JSON.stringify(config),{flag:'wx',mode:0o600});auth=config;return redirect('/login')
  }
  const tok=await github('https://github.com/login/oauth/access_token',{...auth,code,code_verifier:data.verifier,redirect_uri:base+'/callback'})
  check(tok.access_token,403)
  const me=await github('https://api.github.com/user',null,tok.access_token)
  check(Number.isSafeInteger(me.id)&&me.login,403)
  const id=rand();sql('DELETE FROM sessions WHERE expires<=?').run(now)
  sql('INSERT INTO sessions VALUES(?,?,?,?)').run(id,me.id,me.login,now+86400000)
  cookie('sid',id,86400);return redirect('/')
 }
 check(user,401)
 if(path==='/data'){
  const works=sql('SELECT w.*,r.status FROM works w LEFT JOIN reviews r ON w.id=r.work AND r.uid=? ORDER BY w.created DESC').all(user.id)
  const board=sql("SELECT uid,max(name) name,count(*)*10 pts FROM reviews WHERE status='已采纳' GROUP BY uid ORDER BY pts DESC,uid").all()
  return send({works,board,tasks,queue:admin?sql('SELECT * FROM reviews ORDER BY id DESC').all():[]})
 }
 if(path.startsWith('/ref/')){
  const t=tasks.find(t=>t.id===path.slice(5));check(t,404)
  return file(t.file,t.file.endsWith('gif')?'image/gif':'image/webp')
 }
 if(path.startsWith('/video/')){
  const w=sql('SELECT id FROM works WHERE id=?').get(path.slice(7));check(w,404)
  return file('private/'+w.id+'.mp4','video/mp4')
 }
 check(req.method==='POST',405)
 if(path==='/logout'){sql('DELETE FROM sessions WHERE s=?').run(cookies.sid);cookie('sid','',0);return send({ok:true})}
 if(path==='/upload'){
  check(admin,403);const task=params.get('task');check(tasks.some(t=>t.id===task))
  const bytes=await body(req,50*1024*1024);check(bytes.toString('ascii',4,8)==='ftyp')
  const id=createHash('sha256').update(bytes).digest('hex').slice(0,20)
  check(!sql('SELECT id FROM works WHERE id=?').get(id),409)
  fs.writeFileSync('private/'+id+'.mp4',bytes);sql('INSERT INTO works VALUES(?,?,?)').run(id,task,now);return send({id})
 }
 const {work,note,marks,id,accept}=JSON.parse(await body(req))
 if(path==='/judge'){
  check(admin,403);check(Number.isInteger(id)&&typeof accept==='boolean')
  check(sql("UPDATE reviews SET status=? WHERE id=? AND uid<>? AND status='待复核'").run(accept?'已采纳':'已退回',id,owner).changes,409)
 }else if(path==='/review'){
  check(!admin,403);check(typeof work==='string'&&sql('SELECT id FROM works WHERE id=?').get(work))
  check(Array.isArray(marks)&&marks.length===7&&marks.every(x=>[0,1,2].includes(x))&&typeof note==='string'&&note.trim().length>=12&&note.length<=500)
  const score=marks.reduce((a,x,i)=>a+x*[20,15,15,15,15,10,10][i]/2,0)
  check(sql('INSERT OR IGNORE INTO reviews(work,uid,name,marks,note,score) VALUES(?,?,?,?,?,?)').run(work,user.id,user.name,JSON.stringify(marks),note.trim(),score).changes,409)
 }else check(false,404)
 send({ok:true})
 }catch(e){res.statusCode=e.status||500;send({error:res.statusCode})}
})
server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(base))
