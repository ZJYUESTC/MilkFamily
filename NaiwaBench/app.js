const $=q=>document.querySelector(q),main=$('#main')
let session,data,item
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
async function api(path,body){
 $('#msg').textContent=''
 let res=await fetch(path,body===undefined?{}:{method:'POST',headers:{'X-Naiwa':'1'},body:body instanceof File?body:JSON.stringify(body)})
 if(!res.ok)throw Error(({409:'记录已存在或已处理',413:'文件超过 50 MB',401:'登录已过期，请刷新',403:'当前账号无权限'})[res.status]||'请求未完成，请检查文件或输入')
 return res.json()
}
window.onunhandledrejection=e=>$('#msg').textContent=e.reason.message
async function refresh(){
 data=await api('/data')
 let points=data.board.find(x=>x.uid===session.user.id)?.pts||0
 $('#account').innerHTML='<b>@'+esc(session.user.name)+'</b> '+(session.admin?'管理员':points+' 分 · '+(points>=90?'首席观察员':points>=30?'动作侦探':'见习观察员'))+' <button id="logout">退出</button>'
 $('#logout').onclick=async()=>{await api('/logout',{});location.reload()}
 let options=data.tasks.map(t=>'<option value="'+t.id+'">'+t.id+' '+t.title+'</option>').join('')
 let admin=session.admin
 main.innerHTML='<nav><button id="jobs" class="active">'+(admin?'复核队列':'核查任务')+'</button><button id="rank">贡献榜</button></nav><div id="work"></div>'
 const pane=$('#work')
 $('#rank').onclick=()=>{
 $('#rank').className='active';$('#jobs').className=''
 pane.innerHTML='<article><h2>贡献榜</h2><p>每份被采纳的评审获得 10 分。累计 30 分成为动作侦探，90 分成为首席观察员。</p>'+ (data.board.map((x,i)=>'<label>'+(i+1)+'　@'+esc(x.name)+'<b>'+x.pts+' 分</b></label>').join('')||'暂时还没有获采纳的评审。')+'</article>'}
 $('#jobs').onclick=refresh
 pane.innerHTML=(admin?'<article><h2>发布盲评作品</h2><p>仅上传已通过代码复现和三维检查的 MP4。文件名对评审员隐藏。</p><select id="task">'+options+'</select> <input type="file" id="file" accept="video/mp4"><button id="publish" class="mint">发布作品</button><small>　上限 50 MB</small></article>':'')+'<article><h2>作品队列</h2><nav id="list"></nav></article><div id="panel"></div>'
 if(admin)$('#publish').onclick=async()=>{const file=$('#file').files[0];if(!file)return $('#msg').textContent='请选择 MP4';item=(await api('/upload?task='+$('#task').value,file)).id;await refresh()}
 if(!data.works.length){$('#list').textContent='暂无待测作品。候选视频发布后会出现在这里。';return}
 for(const w of data.works){
 const btn=document.createElement('button');btn.textContent=w.task+' · '+w.id.slice(0,5)+'  '+(admin?data.queue.filter(x=>x.work===w.id&&x.status==='待复核').length+' 待复核':w.status||'待评')
 btn.id='w'+w.id;btn.onclick=()=>view(w);$('#list').append(btn)}
 view(data.works.find(w=>w.id===item)||data.works.find(w=>!w.status)||data.works[0])
}
function view(w){
 item=w.id
 for(let b of $('#list').children)b.classList.toggle('active',b.id==='w'+item)
 const t=data.tasks.find(t=>t.id===w.task),admin=session.admin
 const dims=['体型、眼位与皮肤',...t.checks,'镜头与构图','跨帧稳定','动作节奏']
 $('#panel').innerHTML='<section><div><b>参考原片</b><img src="/ref/'+t.id+'"><b>候选渲染</b><video src="/video/'+item+'" controls muted loop playsinline></video></div><div><h2>'+t.title+'</h2><p>'+t.prompt+'</p><div id="form"></div></div></section>'
 let form=$('#form')
 if(admin){
  form.innerHTML='<b>逐项核查</b><p>'+dims.join(' · ')+'</p><small>采纳应依据描述是否具体、是否能在视频中核实，与评分高低无关。复核决定即时生效。</small>'
  for(const r of data.queue.filter(r=>r.work===item)){
   const a=document.createElement('article')
   a.innerHTML='<b>#'+r.id+'　'+r.score+' 分　'+r.status+'</b><p>各项 '+JSON.parse(r.marks).join(' / ')+'</p><pre>'+esc(r.note)+'</pre>'
   if(r.status==='待复核')for(const yes of [true,false]){const b=document.createElement('button');b.textContent=yes?'采纳 +10':'退回';b.onclick=async()=>{if(confirm('确认'+b.textContent+'？')){await api('/judge',{id:r.id,accept:yes});await refresh()}};a.append(b)}
   form.append(a)
  }
 }else if(w.status)form.textContent='本作品已提交 · '+w.status
 else{
  form.innerHTML='<small>对照原片独立判断。请指出一个能复核的时间点和细节。</small>'+dims.map(d=>'<label>'+d+'<select required><option value="">请选择</option><option value="0">未达成</option><option value="1">部分达成</option><option value="2">达成</option></select></label>').join('')+'<textarea minlength="12" maxlength="500" placeholder="例如 00:02 前脚落地后仍向前滑动，重心没有跟上。"></textarea><button class="active">提交核查</button>'
  $('section button').onclick=async()=>{let marks=[...form.querySelectorAll('select')].map(x=>x.value),note=$('textarea').value.trim()
  if(marks.includes('')||note.length<12)return $('#msg').textContent='请完成所有评分，并填写至少 12 个字符的依据。'
  await api('/review',{work:item,marks:marks.map(Number),note});await refresh()}
 }
}
async function init(){
 session=await api('/session')
 if(session.user)return refresh()
 main.append($('#welcome').content.cloneNode(true))
 $('#entry').innerHTML=session.configured?'<a class="active" href="/login">使用 GitHub 登录</a>':session.setup?'<a class="active" href="/setup">首次配置 GitHub 登录</a>':'等待管理员配置 GitHub 登录'
}
init()
