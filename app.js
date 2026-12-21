import {measure,draw,Steps,Reps,BallTracker,joints,mean} from './motion.js'
import {getFirebaseConfig,setFirebaseConfig,clearFirebaseConfig,saveSessionToCloud,fetchCloudSessions} from './firebase.js'
const $=s=>document.querySelector(s),id=s=>$('#'+s),v=$('video'),screen=id('screen')
const show=(s,b)=>id(s).hidden=!b,txt=(s,x)=>id(s).textContent=x,click=(s,f)=>id(s).onclick=f
const fmt=(n,u='')=>Number.isFinite(n)?Math.round(n)+u:'—'
const time=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
const PROFILES={
 run:{name:'วิ่ง',engine:'run'},
 squat:{name:'สควอท',engine:'squat',tip:'ตั้งกล้องด้านข้างระดับสะโพก ให้เห็นศีรษะถึงเท้า ย่อเข่าให้สะโพกต่ำกว่าหรือระดับเข่า',primaryLbl:'มุมเข่า',formLbl:'โน้มตัว'},
 pushup:{name:'วิดพื้น',engine:'pushup',tip:'ตั้งกล้องด้านข้างระดับพื้น ให้เห็นศีรษะถึงปลายเท้า รักษาลำตัวตรงขณะงอศอก',primaryLbl:'มุมศอก',formLbl:'ลำตัวตรง'},
 situp:{name:'ซิทอัพ',engine:'situp',tip:'ตั้งกล้องด้านข้างระดับพื้น ให้เห็นศีรษะ สะโพก และเข่าชัดเจน',primaryLbl:'มุมสะโพก',formLbl:'มุมเข่า'},
 pullup:{name:'ดึงข้อ',engine:'pullup',tip:'ตั้งกล้องด้านหน้าหรือด้านหลัง ให้เห็นบาร์ ศีรษะ ไหล่ และข้อศอกชัดเจน',primaryLbl:'มุมศอก',formLbl:'โน้มตัว'},
 ball:{name:'บาส / บอล',engine:'ball',tip:'ตั้งกล้องให้เห็นทั้งผู้เล่นและลูกบาส/ลูกบอลชัดเจน ระบบจะจับทั้งท่าทางและลูกบอลพร้อมกัน',primaryLbl:'มุมศอก',formLbl:'ความสูงบอล'}
}
const profKey='stride.profiles.v1'
function loadCustomProfiles(){try{return JSON.parse(localStorage.getItem(profKey)||'[]')}catch{return []}}
function saveCustomProfiles(list){localStorage.setItem(profKey,JSON.stringify(list))}
function getProfileDef(p){
 if(PROFILES[p])return PROFILES[p]
 const c=loadCustomProfiles().find(x=>x.id===p)
 if(!c)return PROFILES.run
 const base=PROFILES[c.engine]||PROFILES.squat
 return {name:c.name,engine:c.engine,tip:'ตั้งกล้องให้นิ่ง เห็นเต็มตัวชัดเจนสำหรับ '+c.name,primaryLbl:base.primaryLbl||'ระยะก้าว',formLbl:base.formLbl||'โน้มตัว'}
}
const activeEngine=()=>getProfileDef(profile).engine
let ai,ballAi,filesetRef,epoch=0,state='home',facing='environment',url,rec,style=0,steps,data,liveBuf=[],chartMetric='all',report,source,profile='run',mode,view,last,stamp=0,raf,current,currentBall=null,ballOn=false,frameIdx=0,duration,hasCamera,currentUser='',adminUnlocked=false,pinCb=null
const ADMIN_PIN='12345'
function requireAdmin(fn){
 if(adminUnlocked){fn();return}
 pinCb=fn;id('pinInput').value='';txt('pinErr','');show('pinModal',true);id('pinInput').focus()
}
click('pinCancel',()=>{pinCb=null;show('pinModal',false)})
function checkPin(){
 if(id('pinInput').value===ADMIN_PIN){adminUnlocked=true;show('pinModal',false);const f=pinCb;pinCb=null;if(f)f()}
 else{txt('pinErr','รหัสผ่านไม่ถูกต้อง');id('pinInput').select()}
}
click('pinOk',checkPin)
id('pinInput').onkeydown=e=>{if(e.key==='Enter')checkPin()}
const userKey='stride.user.v1'
function page(s){
 for(const x of ['login','home','session','history'])show(x,x===s)
 show('menu',s!=='session');show('userBadge',!!currentUser&&s!=='session')
 document.body.classList.remove('big');window.scrollTo(0,0)
}
function renderCustomProfiles(){
 const box=id('profileList'),list=loadCustomProfiles()
 box.querySelectorAll('[data-custom]').forEach(x=>x.remove())
 const sel=id('lbFilter'),curFilter=sel.value
 sel.querySelectorAll('[data-custom]').forEach(x=>x.remove())
 for(const c of list){
  const b=document.createElement('button');b.dataset.p=c.id;b.dataset.custom='1'
  b.textContent=c.icon+' '+c.name
  const del=document.createElement('span');del.className='prof-del';del.textContent='×';del.title='ลบโปรไฟล์'
  del.onclick=ev=>{ev.stopPropagation();requireAdmin(()=>{saveCustomProfiles(loadCustomProfiles().filter(x=>x.id!==c.id));if(profile===c.id)profile='run';renderCustomProfiles();setup()})}
  b.append(del);box.append(b)
  const opt=document.createElement('option');opt.value=c.name;opt.textContent=c.name;opt.dataset.custom='1';sel.append(opt)
 }
 if([...sel.options].some(o=>o.value===curFilter))sel.value=curFilter
 bindButtons()
}
function bindButtons(){
 for(const g of ['.tabs','.profiles','.modes','.views'])for(const b of document.querySelectorAll(g+' button'))b.onclick=()=>{
  $(g+' .on')?.classList.remove('on');b.classList.add('on');setup()
 }
}
function setup(){
 source=$('.tabs .on').textContent;profile=$('.profiles .on')?.dataset.p||'run';mode=$('.modes .on').textContent;view=$('.views .on').textContent
 show('runModes',profile==='run')
 $('#open span').textContent=source==='กล้องสด'?'เปิดกล้อง':'เลือกวิดีโอ'
 const P=getProfileDef(profile)
 txt('tip',profile!=='run'?P.tip:mode==='สนามจริง'?'ตั้งกล้องนิ่ง ให้เห็นเต็มตัวตลอดช่วงที่วิ่งผ่าน':view==='ด้านข้าง'?'ตั้งกล้องระดับสะโพก ให้เห็นศีรษะถึงเท้า':'ตั้งกล้องตรงกลาง ให้เห็นไหล่และเท้าทั้งสองข้าง')
}
click('addProfBtn',()=>requireAdmin(()=>{show('customProfBox',id('customProfBox').hidden);if(!id('customProfBox').hidden)id('cpName').focus()}))
click('cpCancel',()=>show('customProfBox',false))
click('cpSave',()=>{
 const name=id('cpName').value.trim();if(!name){id('cpName').focus();return}
 const newProf={id:'custom_'+Date.now(),name,icon:'🏅',engine:'squat'}
 saveCustomProfiles([...loadCustomProfiles(),newProf])
 id('cpName').value='';show('customProfBox',false)
 renderCustomProfiles()
 $('.profiles .on')?.classList.remove('on')
 const btn=id('profileList').querySelector('[data-p="'+newProf.id+'"]')
 if(btn)btn.classList.add('on')
 setup()
})
renderCustomProfiles();setup()
async function load(){
 if(!ai)ai=(async()=>{
  const {FilesetResolver,PoseLandmarker}=await import('./vendor/vision.js')
  filesetRef=await FilesetResolver.forVisionTasks('./vendor')
  try{return await PoseLandmarker.createFromOptions(filesetRef,{baseOptions:{modelAssetPath:'./vendor/pose.task',delegate:'GPU'},runningMode:'VIDEO',numPoses:1})}
  catch{return PoseLandmarker.createFromOptions(filesetRef,{baseOptions:{modelAssetPath:'./vendor/pose.task'},runningMode:'VIDEO',numPoses:1})}
 })().catch(e=>{ai=null;throw e})
 return ai
}
async function loadBall(){
 if(!ballAi)ballAi=(async()=>{
  const {FilesetResolver,ObjectDetector}=await import('./vendor/vision.js')
  if(!filesetRef)filesetRef=await FilesetResolver.forVisionTasks('./vendor')
  return ObjectDetector.createFromOptions(filesetRef,{baseOptions:{modelAssetPath:'./vendor/ball.tflite'},runningMode:'VIDEO',maxResults:3,scoreThreshold:0.18,categoryAllowlist:['sports ball']})
 })().catch(e=>{ballAi=null;throw e})
 return ballAi
}
let detector,ballDetector
function stopCamera(){v.srcObject?.getTracks().forEach(x=>x.stop());v.srcObject=null}
function makeTracker(){const e=activeEngine();return e==='run'?new Steps():e==='ball'?new BallTracker():new Reps(e)}
function reset(){
 epoch++;cancelAnimationFrame(raf);state='home';v.pause()
 if(rec?.state==='recording')rec.stop()
 stopCamera();v.removeAttribute('src');v.load();if(url)URL.revokeObjectURL(url);url=null
 screen.width=1;data=[];liveBuf=[];current=null;currentBall=null;style=0;duration=0;last=-1;steps=makeTracker();clearLive()
}
function clearLive(){const c=id('liveChart').getContext('2d');c.clearRect(0,0,600,150)}
for(const b of document.querySelectorAll('#chartTabs button'))b.onclick=()=>{
 $('#chartTabs .on').classList.remove('on');b.classList.add('on');chartMetric=b.dataset.m;drawLive(liveBuf.at(-1)?.t||0)
}
click('back',()=>{reset();page('home')})
click('return',()=>page('home'))
click('expand',()=>document.body.classList.toggle('big'))
click('open',()=>source==='กล้องสด'?start():id('file').click())
id('file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)start(f)}
click('flip',()=>{facing=facing==='environment'?'user':'environment';start()})
function fail(message){
 state='failed';cancelAnimationFrame(raf);v.pause();stopCamera();show('controls',false);txt('status',message);txt('warning','')
}
async function start(file){
 reset();const e=epoch;page('session');state='loading';hasCamera=!file
 for(const x of ['results','controls','playback','download'])show(x,false)
 const isRun=activeEngine()==='run',isBall=activeEngine()==='ball',P=getProfileDef(profile)
 ballOn=isBall
 id('ballToggle').textContent=ballOn?'⚽ จับบอล: เปิด':'⚽ จับบอล: ปิด'
 id('ballToggle').classList.toggle('on',ballOn)
 txt('mode',(profile==='run'?mode:P.name)+' • '+view)
 txt('lblCad',isRun?'ก้าว/นาที':'ครั้ง/นาที');txt('lblCount',isRun?'จำนวนก้าว':'จำนวนครั้ง')
 txt('lblStride',isRun?'ระยะก้าว (ซม.)':isBall?'มุมศอก':P.primaryLbl)
 txt('lean',isRun?(view==='ด้านข้าง'?'โน้มตัว':'เอียงลำตัว'):isBall?'ความแรง (ม./วิ)':'จุดลึกสุด')
 txt('lblBounce',isRun?'เด้งตัว (ซม.)':isBall?'มุม / ทิศบอล':P.formLbl)
 txt('lblSym','สมดุล ซ/ข')
 const tabs=[...document.querySelectorAll('#chartTabs button')]
 ;['ทั้งหมด',isRun?'ความถี่':'มุมหลัก',isRun?'ระยะก้าว':isBall?'ความสูง':'ฟอร์ม',isRun?'เด้งตัว':'จังหวะ'].forEach((t,i)=>{if(tabs[i])tabs[i].textContent=t})
 txt('leg1',isRun?'ความถี่ก้าว':P.primaryLbl);txt('leg2',isRun?'จังหวะ/ระยะก้าว':isBall?'ความสูงบอล':P.formLbl);txt('leg3',isRun?'เด้งตัว':'ครั้ง/นาที')
 txt('cad','—');txt('cadZone','');txt('stepCount','0');txt('strideLen','—');txt('tilt','—');txt('bounce','—');txt('symmetry','—');txt('warning','');txt('clock','');txt('status','กำลังโหลดโมเดลวิเคราะห์…')
 id('record').className='';id('record').setAttribute('aria-label','เริ่มบันทึก');id('record').disabled=false;id('flip').disabled=false;txt('bones','ภาพ + เส้น');txt('overlay','เส้น')
 id('speed').selectedIndex=0;v.playbackRate=1
 try{
  detector=await load();if(e!==epoch)return
  if(ballOn){txt('status','กำลังโหลดโมเดลตรวจจับลูกบอล…');ballDetector=await loadBall();if(e!==epoch)return}else{ballDetector=null}
  if(file){
   txt('status','กำลังเปิดวิดีโอ…');url=URL.createObjectURL(file);v.src=url
  }else{
   txt('status','กรุณาอนุญาตให้ใช้กล้อง')
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:640},height:{ideal:480}},audio:false})
   if(e!==epoch){stream.getTracks().forEach(t=>t.stop());return}
   v.srcObject=stream
  }
  await v.play();if(e!==epoch)return
  state=file?'analyze':'preview';show('controls',!file)
  txt('status',file?'กำลังวิเคราะห์ • เปิดหน้านี้ไว้จนจบคลิป':'จัดให้เห็นเต็มตัว แล้วกดปุ่มแดงเพื่อเริ่ม')
  loop()
 }catch(err){if(e===epoch){console.error(err);fail(!detector?'โหลด AI ไม่สำเร็จ ตรวจสอบโฟลเดอร์ vendor และอินเทอร์เน็ต':file?'เปิดไฟล์ไม่ได้ ลองวิดีโอ MP4 แบบ H.264':'เปิดกล้องไม่ได้ ตรวจสอบ HTTPS สิทธิ์กล้อง และปิดแอปอื่นที่ใช้กล้อง')}}
}
function detect(){
 const w=v.videoWidth,h=v.videoHeight
 if(screen.width!==w||screen.height!==h){screen.width=w;screen.height=h}
 stamp=Math.max(stamp+1,Math.round(performance.now()))
 frameIdx++
 if(!ballOn){currentBall=null}
 else if(ballDetector&&frameIdx%5===0){
  const dets=ballDetector.detectForVideo(v,stamp).detections||[]
  if(dets.length){
   const best=dets.reduce((a,b)=>((b.categories?.[0]?.score||0)>(a.categories?.[0]?.score||0)?b:a))
   const bb=best.boundingBox
   currentBall={x:bb.originX,y:bb.originY,w:bb.width,h:bb.height,score:best.categories?.[0]?.score||0,speed:steps?.speed}
  }else{currentBall=null}
 }
 return measure(detector.detectForVideo(v,stamp).landmarks[0],w,h)
}
function zone(r){
 if(r==null)return ''
 if(activeEngine()!=='run')return r<15?'ช้า':r<=30?'จังหวะดี':'เร็ว'
 return r<150?'เบา':r<170?'ปานกลาง':r<=185?'ดีเยี่ยม':'เร็วมาก'
}
function display(m,rate,extra={}){
 const isRun=activeEngine()==='run',isBall=activeEngine()==='ball'
 current=m;draw(screen,m,style,view==='ด้านข้าง'||!isRun,ballOn?currentBall:null,ballOn&&isBall?steps.trail:null)
 txt('warning',m.full?'':m.hip?'เห็นร่างกายไม่ครบหรือขาถูกบัง':isRun?'ไม่พบผู้วิ่งเต็มตัว':'ไม่พบร่างกายชัดเจน')
 txt('cad',fmt(rate));txt('cadZone',ballOn&&!isBall?(currentBall?'จับลูกบอลแล้ว ✓':extra.quality||zone(rate)):(extra.quality||zone(rate)))
 txt('stepCount',extra.count??0)
 if(isRun){
  txt('strideLen',fmt(extra.stride));txt('tilt',fmt(m.lean,'°'));txt('bounce',fmt(extra.bounce));txt('symmetry',fmt(extra.sym,'%'))
 }else if(isBall){
  txt('strideLen',fmt(extra.stride,'°'))
  txt('tilt',extra.speed!=null?extra.speed.toFixed(1):'—')
  txt('bounce',extra.ballAngle!=null?(extra.ballAngle+'° '+extra.dirText):'—')
  txt('symmetry',fmt(extra.sym,'%'))
 }else{
  txt('strideLen',fmt(extra.stride,'°'));txt('tilt',fmt(extra.peak,'°'));txt('bounce',fmt(extra.bounce,'°'));txt('symmetry',fmt(extra.sym,'%'))
 }
}
function drawLive(now){
 const cv=id('liveChart'),c=cv.getContext('2d'),W=cv.width,H=cv.height,padL=42,padR=10,padT=12,padB=18,pw=W-padL-padR,ph=H-padT-padB
 c.clearRect(0,0,W,H)
 c.strokeStyle='#26292e';c.lineWidth=1;c.font='12px sans-serif';c.fillStyle='#8b9198'
 for(let i=0;i<=3;i++){const y=padT+ph*i/3;c.beginPath();c.moveTo(padL,y);c.lineTo(W-padR,y);c.stroke()}
 const span=12,t0=Math.max(0,now-span),t1=Math.max(span,now)
 c.textAlign='left';c.fillText(time(t0),padL,H-3)
 c.textAlign='right';c.fillText(time(t1),W-padR,H-3)
 const pts=liveBuf.filter(x=>x.t>=t0)
 const isRun=activeEngine()==='run'
 const hasAny=pts.some(x=>x.rate!=null||x.stride!=null||x.swing!=null||x.bounce!=null||x.primary!=null||x.form!=null)
 if(!hasAny){c.textAlign='center';c.fillStyle='#788088';c.fillText(isRun?'ขยับตัวหรือเริ่มวิ่งเพื่อดูกราฟเรียลไทม์':'เริ่มท่าทางเพื่อดูกราฟมุมและจังหวะ',padL+pw/2,padT+ph/2+4);return}
 const series=isRun?{
  cad:{get:x=>x.rate,min:110,max:210,color:'#c2ff2e',unit:''},
  stride:{get:x=>x.stride??x.swing,min:0,max:160,color:'#28e6ff',unit:' ซม.'},
  bounce:{get:x=>x.bounce,min:0,max:25,color:'#ffb84d',unit:' ซม.'}
 }:{
  cad:{get:x=>x.primary,min:20,max:180,color:'#c2ff2e',unit:'°'},
  stride:{get:x=>x.form,min:0,max:180,color:'#28e6ff',unit:'°'},
  bounce:{get:x=>x.rate,min:0,max:60,color:'#ffb84d',unit:''}
 }
 const keys=chartMetric==='all'?['cad','stride','bounce']:[chartMetric]
 if(chartMetric!=='all'){
  const s=series[chartMetric]
  c.textAlign='right';c.fillStyle='#9aa0a8'
  for(let i=0;i<=3;i++)c.fillText(Math.round(s.max-(s.max-s.min)*i/3),padL-6,padT+ph*i/3+4)
 }else{
  c.textAlign='right';c.fillStyle='#788088';c.fillText('สูง',padL-6,padT+6);c.fillText('ต่ำ',padL-6,padT+ph+2)
 }
 for(const k of keys){
  const s=series[k];c.strokeStyle=s.color;c.lineWidth=2.5;c.beginPath()
  let gap=true
  for(const x of pts){
   const v=s.get(x);if(v==null){gap=true;continue}
   const px=padL+pw*(x.t-t0)/(t1-t0),norm=Math.max(0,Math.min(1,(v-s.min)/(s.max-s.min))),py=padT+ph*(1-norm)
   c[gap?'moveTo':'lineTo'](px,py);gap=false
  }
  c.stroke()
 }
}
let origin=0
function loop(){
 if(!['preview','record','analyze','review'].includes(state))return
 const t=v.currentTime
 if(v.readyState>=2&&!v.seeking&&v.videoWidth&&(last<0||Math.abs(t-last)>=.042)){
  last=t
  try{
   const m=detect(),elapsed=state==='record'?Math.max(0,t-origin):t
   const ref=state==='review'?closest(t):null
   if(activeEngine()==='run'){
    const rate=state==='review'?ref?.rate:steps.add(elapsed,m.legs,m.spread,m.hipY)
    const stride=state==='review'?ref?.stride:steps.strideCm()
    const bounce=state==='review'?ref?.bounce:steps.bounceCm()
    const sym=state==='review'?ref?.sym:steps.symmetry()
    const count=state==='review'?(ref?.count??steps.count):steps.count
    const swing=m.spread!=null?Math.min(180,m.spread*52):null
    if(state==='analyze'||state==='record')data.push({t:elapsed,lean:m.lean,angles:m.angles,rate,stride,bounce,sym,count,full:m.full})
    liveBuf.push({t:elapsed,rate,stride,swing,bounce,lean:m.lean})
    display(m,rate,{count,stride,bounce,sym})
   }else{
    const res=state==='review'?ref:(activeEngine()==='ball'?steps.add(elapsed,m,currentBall,v.videoHeight):steps.add(elapsed,m))
    const rate=res?.rate,count=res?.count??steps.count
    if(state==='analyze'||state==='record')data.push({t:elapsed,lean:m.lean,angles:m.angles,rate,primary:res?.primary,form:res?.form,peak:res?.peak,sym:res?.sym,count,full:m.full})
    liveBuf.push({t:elapsed,primary:res?.primary,form:res?.form,rate})
    display(m,rate,{count,stride:res?.primary,speed:res?.speed,ballAngle:res?.ballAngle,dirText:res?.dirText,peak:res?.peak,bounce:res?.form,sym:res?.sym,quality:res?.quality})
   }
   while(liveBuf.length>320||(liveBuf.length&&elapsed-liveBuf[0].t>13))liveBuf.shift()
   drawLive(elapsed)
   txt('clock',state==='preview'?'กล้องสด':(state==='record'?'🔴 ':'')+time(elapsed)+(state==='analyze'?' / '+time(v.duration):''))
   if(state==='review')id('seek').value=t
  }catch(err){console.error(err);fail('วิเคราะห์ไม่ได้ ลองโหลดหน้าใหม่');return}
 }
 raf=requestAnimationFrame(loop)
}
function toggle(){
 style=(style+1)%3;txt('bones',['ภาพ + เส้น','เฉพาะเส้น','ภาพจริง'][style]);txt('overlay',['เส้น','โครง','ภาพ'][style])
 if(current)draw(screen,current,style,view==='ด้านข้าง'||activeEngine()!=='run',currentBall,activeEngine()==='ball'?steps.trail:null)
}
click('bones',toggle);click('overlay',toggle)
click('ballToggle',async()=>{
 ballOn=!ballOn
 id('ballToggle').textContent=ballOn?'⚽ จับบอล: เปิด':'⚽ จับบอล: ปิด'
 id('ballToggle').classList.toggle('on',ballOn)
 if(!ballOn){currentBall=null;return}
 if(!ballDetector){txt('status','กำลังโหลดโมเดลตรวจจับลูกบอล…');ballDetector=await loadBall();txt('status','จัดให้เห็นเต็มตัว แล้วกดปุ่มแดงเพื่อเริ่ม')}
})
click('record',()=>{
 if(state==='record'){
  state='finishing';id('record').disabled=true;txt('status','กำลังสรุปผล…')
  if(rec?.state==='recording')rec.stop();else finish()
  return
 }
 if(state!=='preview')return
 const e=epoch,chunks=[];rec=null
 try{
  rec=new MediaRecorder(v.srcObject,{videoBitsPerSecond:3500000})
  rec.ondataavailable=ev=>{if(ev.data.size)chunks.push(ev.data)}
  rec.onstop=()=>{
   if(e!==epoch||state==='failed')return
   if(chunks.length){
    const blob=new Blob(chunks,{type:chunks[0].type})
    url=URL.createObjectURL(blob);id('download').href=url;id('download').download='krudeaw-sport.'+(blob.type.includes('mp4')?'mp4':'webm');show('download',true)
   }
   finish()
  }
  rec.start(1000)
 }catch{rec=null}
 origin=v.currentTime;steps=makeTracker();liveBuf=[];clearLive();state='record';id('flip').disabled=true;id('record').className='stop';id('record').setAttribute('aria-label','หยุดบันทึก')
 txt('status',rec?'กำลังบันทึก • กดอีกครั้งเพื่อหยุด':'เครื่องนี้บันทึกเฉพาะข้อมูล ไม่มีวิดีโอย้อนหลัง')
})
v.onended=()=>{if(state==='analyze')finish();else if(state==='review')txt('play','▶ เล่น')}
function closest(t){
 let lo=0,hi=data.length-1
 while(lo<hi){const i=(lo+hi)>>1;if(data[i].t<t)lo=i+1;else hi=i}
 return data[lo]
}
function finish(){
 cancelAnimationFrame(raf);state='review';document.body.classList.remove('big');show('controls',false)
 duration=hasCamera?(data.at(-1)?.t||0):v.duration
 if(hasCamera){stopCamera();if(url)v.src=url}
 show('playback',!!url);show('results',true);last=-1
 if(url){v.pause();v.currentTime=0;id('seek').max=duration;id('seek').value=0;txt('play','▶ เล่น');loop()}
 txt('status',url?'ย้อนดู • เลื่อนทีละตัวอย่างที่วิเคราะห์':'สรุปจากข้อมูลสด')
 const valid=data.filter(x=>x.full).length,isRun=activeEngine()==='run',P=getProfileDef(profile)
 const avg=f=>mean(data.map(f).filter(Number.isFinite))
 const modeName=profile==='run'?mode:P.name
 report={user:currentUser||'ไม่ระบุชื่อ',date:new Date().toLocaleString('th-TH'),mode:modeName,view,duration,valid,total:data.length,rate:avg(x=>x.rate),stride:avg(x=>x.stride),bounce:avg(x=>x.bounce),sym:avg(x=>x.sym),primary:avg(x=>x.primary),peak:mean(steps.peaks||[]),form:avg(x=>x.form),lean:avg(x=>x.lean),angles:Array.from({length:8},(_,i)=>avg(x=>x.angles[i])),steps:steps.count}
 txt('resTitle','สรุปผลการฝึก • '+modeName)
 txt('summary',isRun?(fmt(report.rate)+' ก้าว/นาที • '+(valid?steps.count:'—')+' ก้าวโดยประมาณ'):(steps.count+' ครั้ง • '+fmt(report.rate)+' ครั้ง/นาที'))
 if(!valid||report.rate==null)txt('status',!valid?'ไม่พบภาพเต็มตัวชัดเจน ลองจัดกล้องใหม่':isRun?'ยังจับจังหวะก้าวต่อเนื่องไม่ได้':'บันทึกเสร็จสิ้น • ดูสถิติและกราฟด้านล่าง')
 const cards=isRun?[
  [fmt(report.rate),'ความถี่เฉลี่ย (ก้าว/นาที)'],
  [steps.count,'จำนวนก้าวทั้งหมด'],
  [fmt(report.stride,' ซม.'),'ระยะก้าวเฉลี่ย'],
  [fmt(report.lean,'°'),id('lean').textContent+'เฉลี่ย'],
  [fmt(report.bounce,' ซม.'),'เด้งตัวเฉลี่ย'],
  [fmt(report.sym,'%'),'สมดุลซ้าย-ขวา']
 ]:[
  [steps.count,'จำนวนครั้งทั้งหมด'],
  [fmt(report.rate),'ความเร็วเฉลี่ย (ครั้ง/นาที)'],
  [fmt(report.primary,'°'),P.primaryLbl+'เฉลี่ย'],
  [fmt(mean(steps.peaks||[]),'°'),'จุดลึกสุดเฉลี่ย'],
  [fmt(report.form,'°'),P.formLbl+'เฉลี่ย'],
  [fmt(report.sym,'%'),'สมดุลซ้าย-ขวา']
 ]
 id('resCards').innerHTML=cards.map(([v,l])=>'<div><strong>'+v+'</strong><span>'+l+'</span></div>').join('')
 const extraInfo=isRun?' • ระยะก้าวเฉลี่ย '+fmt(report.stride,' ซม.')+' • เด้งตัวเฉลี่ย '+fmt(report.bounce,' ซม.'):' • มุมต่ำสุดเฉลี่ย '+fmt(mean(steps.peaks||[]),'°')
 id('angles').innerHTML='<p>เห็นเต็มตัว '+valid+' / '+data.length+' ตัวอย่าง • โน้มตัวเฉลี่ย '+fmt(report.lean,'°')+extraInfo+'</p>'+(view==='ด้านข้าง'||!isRun?table('มุมเฉลี่ย','ซ้าย','ขวา',joints.map((j,i)=>[j,...report.angles.slice(i*2,i*2+2).map(n=>fmt(n,'°'))])):'<p>ใช้มุมด้านข้างหากต้องการวัดการงอข้อ</p>')
 graph();txt('save','บันทึกผล (เครื่อง + Firebase)');txt('cloudNote','');id('save').disabled=!data.some(x=>x.lean!=null||x.primary!=null||x.rate!=null)
}
function table(a,b,c,rows){return '<table><tr><th>'+a+'</th><th>'+b+'</th><th>'+c+'</th></tr>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</table>'}
function drawChartCard(container,title,unit,lines){
 const hasData=lines.some(l=>data.some(x=>Number.isFinite(l.get(x))))
 const card=document.createElement('div');card.className='gcard'
 const vals=lines[0]?data.map(lines[0].get).filter(Number.isFinite):[]
 const avgVal=vals.length?fmt(mean(vals),unit):'—'
 const minVal=vals.length?fmt(Math.min(...vals),unit):'—'
 const maxVal=vals.length?fmt(Math.max(...vals),unit):'—'
 const statTxt=vals.length?'เฉลี่ย '+avgVal+' • ต่ำสุด '+minVal+' • สูงสุด '+maxVal:'ไม่มีข้อมูลเพียงพอ'
 card.innerHTML='<div class="ghead"><span>'+title+'</span><small>'+statTxt+'</small></div><canvas width="600" height="170"></canvas>'
 container.append(card)
 const c=card.querySelector('canvas').getContext('2d'),W=600,H=170,padL=46,padR=12,padT=14,padB=22,pw=W-padL-padR,ph=H-padT-padB
 c.font='14px sans-serif';c.strokeStyle='#26292e';c.lineWidth=1
 for(let i=0;i<=3;i++){const y=padT+ph*i/3;c.beginPath();c.moveTo(padL,y);c.lineTo(W-padR,y);c.stroke()}
 if(!hasData){c.fillStyle='#788088';c.textAlign='center';c.fillText('ยังไม่มีข้อมูลสำหรับกราฟนี้',padL+pw/2,padT+ph/2+5);return}
 const allVals=lines.flatMap(l=>data.map(l.get).filter(Number.isFinite))
 let min=Math.floor(Math.min(...allVals)/5)*5,max=Math.ceil(Math.max(...allVals)/5)*5
 if(max<=min){min-=5;max+=5}
 c.fillStyle='#9aa0a8';c.textAlign='right'
 for(let i=0;i<=3;i++)c.fillText(Math.round(max-(max-min)*i/3),padL-6,padT+ph*i/3+5)
 c.textAlign='left';c.fillText('0:00',padL,H-4)
 c.textAlign='right';c.fillText(time(duration),W-padR,H-4)
 const dur=Math.max(duration,.1)
 for(const l of lines){
  c.strokeStyle=l.color;c.lineWidth=3;c.beginPath();let gap=true
  for(const x of data){
   const v=l.get(x);if(!Number.isFinite(v)){gap=true;continue}
   const px=padL+pw*x.t/dur,py=padT+ph*(1-(v-min)/(max-min))
   c[gap?'moveTo':'lineTo'](px,py);gap=false
  }
  c.stroke()
 }
}
function graph(){
 const box=id('resGraphs');box.innerHTML=''
 const isRun=activeEngine()==='run',P=getProfileDef(profile)
 const specs=isRun?[
  ['ความถี่ก้าว (ก้าว/นาที)','',[{get:x=>x.rate,color:'#c2ff2e'}]],
  ['ระยะก้าว (ซม.)',' ซม.',[{get:x=>x.stride,color:'#28e6ff'}]],
  ['การโน้มตัว / เอียงลำตัว (°)','°',[{get:x=>x.lean,color:'#ffb84d'}]],
  ['การเด้งตัวขึ้น-ลง (ซม.)',' ซม.',[{get:x=>x.bounce,color:'#ff6b9d'}]],
  ['ความสมดุลซ้าย-ขวา (%)','%',[{get:x=>x.sym,color:'#a78bfa'}]],
  ['มุมเข่า ซ้าย (ฟ้า) vs ขวา (เขียว)','°',[{get:x=>x.angles[4],color:'#28e6ff'},{get:x=>x.angles[5],color:'#c2ff2e'}]]
 ]:[
  ['ความเร็วการทำท่า (ครั้ง/นาที)','',[{get:x=>x.rate,color:'#c2ff2e'}]],
  [P.primaryLbl+' (°)','°',[{get:x=>x.primary,color:'#28e6ff'}]],
  [P.formLbl+' (°)','°',[{get:x=>x.form,color:'#ffb84d'}]],
  ['ความสมดุลซ้าย-ขวา (%)','%',[{get:x=>x.sym,color:'#ff6b9d'}]],
  ['มุมศอก ซ้าย (ฟ้า) vs ขวา (เขียว)','°',[{get:x=>x.angles[0],color:'#28e6ff'},{get:x=>x.angles[1],color:'#c2ff2e'}]],
  ['มุมเข่า ซ้าย (ฟ้า) vs ขวา (เขียว)','°',[{get:x=>x.angles[4],color:'#28e6ff'},{get:x=>x.angles[5],color:'#c2ff2e'}]]
 ]
 for(const [title,unit,lines] of specs)drawChartCard(box,title,unit,lines)
}
function seek(t){v.pause();txt('play','▶ เล่น');v.currentTime=Math.max(0,Math.min(duration,t));last=-1}
id('seek').oninput=e=>seek(+e.target.value)
click('prev',()=>seek(data.findLast(x=>x.t<v.currentTime-.005)?.t||0))
click('next',()=>seek(data.find(x=>x.t>v.currentTime+.005)?.t??duration))
click('play',async()=>{if(v.paused){if(v.ended)v.currentTime=0;await v.play();txt('play','Ⅱ หยุด')}else seek(v.currentTime)})
id('speed').onchange=e=>v.playbackRate=parseFloat(e.target.value)
const key='stride.runs.v1'
function history(){try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}}
click('save',async()=>{
 id('save').disabled=true
 let localOk=false
 try{localStorage.setItem(key,JSON.stringify([report,...history()].slice(0,100)));localOk=true}catch{}
 txt('cloudNote','กำลังบันทึกข้อมูล…')
 try{
  const res=await saveSessionToCloud(report)
  if(res.saved){
   txt('save','บันทึกแล้ว ✓ (เครื่อง + Firebase)')
   txt('cloudNote','ซิงก์ขึ้น Firestore (stride_sessions) เรียบร้อย')
  }else{
   txt('save',localOk?'บันทึกในเครื่องแล้ว ✓':'บันทึกไม่ได้')
   txt('cloudNote','ยังไม่ได้ตั้งค่า Firebase • ตั้งค่าได้ที่ ☰ > ตั้งค่า Firebase')
  }
 }catch(err){
  console.error(err)
  txt('save',localOk?'บันทึกในเครื่องแล้ว ✓':'บันทึกไม่ได้')
  txt('cloudNote','ส่งขึ้น Firebase ไม่สำเร็จ: '+(err.message||'ตรวจสอบสิทธิ์ Firestore Rules'))
 }
})
const SUMMARY_HEADERS=['ผู้ใช้งาน','วันที่','โปรไฟล์','มุมกล้อง','ระยะเวลา_วินาที','จำนวนครั้ง_หรือ_ก้าว','ความถี่เฉลี่ย','ระยะก้าวเฉลี่ย_ซม','เด้งตัวเฉลี่ย_ซม','สมดุลซ้ายขวา_เปอร์เซ็นต์','โน้มตัวเฉลี่ย_องศา','มุมหลักเฉลี่ย_องศา','จุดลึกสุดเฉลี่ย_องศา','ฟอร์มเฉลี่ย_องศา','ศอกซ้าย','ศอกขวา','สะโพกซ้าย','สะโพกขวา','เข่าซ้าย','เข่าขวา','ข้อเท้าซ้าย','ข้อเท้าขวา']
const numCell=(v,d=2)=>Number.isFinite(v)?v.toFixed(d):''
function summaryRow(r){
 const a=r.angles||[]
 return [r.user||'ไม่ระบุชื่อ',r.date||'',r.mode||'',r.view||'',numCell(r.duration,1),r.steps??'',numCell(r.rate,1),numCell(r.stride,1),numCell(r.bounce,1),numCell(r.sym,1),numCell(r.lean,1),numCell(r.primary,1),numCell(r.peak,1),numCell(r.form,1),...Array.from({length:8},(_,i)=>numCell(a[i],1))]
}
function downloadCsv(filename,rows){
 const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\n')
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
click('csv',()=>downloadCsv('stride-summary.csv',[SUMMARY_HEADERS,summaryRow(report)]))
click('rawCsv',()=>{
 const side=view==='ด้านข้าง'||profile!=='run'
 const lines=['seconds,cadence_or_rpm,stride_cm,bounce_cm,symmetry_pct,primary_deg,form_deg,tilt_deg,full_body'+(side?',elbow_L,elbow_R,hip_L,hip_R,knee_L,knee_R,ankle_L,ankle_R':'')]
 for(const r of data)lines.push([r.t,r.rate,r.stride,r.bounce,r.sym,r.primary,r.form,r.lean,+r.full,...(side?r.angles:[])].map(n=>n==null?'':n.toFixed(3)).join(','))
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv'}));a.download='stride-raw.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
})
let mergedRecords=[]
function renderFbStatus(){
 const cfg=getFirebaseConfig()
 txt('fbStatus',cfg?'เชื่อมต่อแล้ว: '+cfg.projectId+' (คอลเลกชัน stride_sessions)':'ยังไม่ได้ตั้งค่า Firebase — วาง Config JSON ด้านล่างเพื่อเปิดซิงก์คลาวด์')
 if(cfg&&!id('fbInput').value)id('fbInput').value=JSON.stringify(cfg,null,2)
}
click('fbSave',()=>{
 try{
  const parsed=JSON.parse(id('fbInput').value.trim())
  setFirebaseConfig(parsed);renderFbStatus();txt('fbStatus','บันทึกแล้ว ✓ เชื่อมต่อ: '+parsed.projectId)
 }catch(e){txt('fbStatus','รูปแบบ JSON ไม่ถูกต้อง: '+e.message)}
})
click('fbClear',()=>{clearFirebaseConfig();id('fbInput').value='';renderFbStatus()})
click('historyCsv',()=>{
 if(!mergedRecords.length)return
 downloadCsv('stride-history-summary.csv',[SUMMARY_HEADERS,...mergedRecords.map(summaryRow)])
})
click('menu',()=>requireAdmin(async()=>{
 page('history');renderFbStatus();txt('compare','')
 const local=history()
 mergedRecords=local
 renderRows(mergedRecords)
 if(getFirebaseConfig()){
  try{
   const cloud=await fetchCloudSessions()
   if(cloud.length){
    const seen=new Set(cloud.map(x=>x.date+'|'+x.mode+'|'+x.steps))
    mergedRecords=[...cloud.map(x=>({...x,_cloud:true})),...local.filter(x=>!seen.has(x.date+'|'+x.mode+'|'+x.steps))]
    renderRows(mergedRecords)
   }
  }catch(err){console.error(err)}
 }
}))
function renderRows(records){
 txt('rows',records.length?'':'ยังไม่มีรายการ');txt('compare','')
 records.forEach((r,i)=>{
  const row=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.value=i
  const unit=r.mode==='วิ่ง'?' ก้าว/นาที':' ครั้ง/นาที'
  row.append(box,' '+(r._cloud?'☁️ ':'')+r.date+' • '+r.mode+' '+r.view+' • '+fmt(r.rate)+unit);id('rows').append(row)
 })
 id('rows').onchange=()=>{
  const selected=[...document.querySelectorAll('#rows input:checked')]
  document.querySelectorAll('#rows input').forEach(x=>x.disabled=selected.length>=2&&!x.checked)
  const [a,b]=selected.map(x=>records[x.value]);txt('compare','')
  if(!b)return
  if(a.mode!==b.mode||a.view!==b.view){txt('compare','เลือกประเภทและมุมกล้องเดียวกัน');return}
  const fields=[['ความถี่',fmt(a.rate),fmt(b.rate)],['จำนวน',String(a.steps??'—'),String(b.steps??'—')],['ระยะเวลา',time(a.duration),time(b.duration)],['ลำตัว',fmt(a.lean,'°'),fmt(b.lean,'°')]]
  if(a.view==='ด้านข้าง')a.angles.forEach((v,i)=>fields.push([joints[i>>1]+(i%2?' ขวา':' ซ้าย'),fmt(v,'°'),fmt(b.angles[i],'°')]))
  id('compare').innerHTML=table('ค่าเฉลี่ย','ล่าสุด','ก่อนหน้า',fields)
 }
}
window.addEventListener('pagehide',()=>{reset();page(currentUser?'home':'login')})
async function loadAllSessions(){
 const local=history()
 if(!getFirebaseConfig())return local
 try{
  const cloud=await fetchCloudSessions(100)
  if(!cloud.length)return local
  const seen=new Set(cloud.map(x=>(x.user||'')+'|'+x.date+'|'+x.mode+'|'+x.steps))
  return [...cloud.map(x=>({...x,_cloud:true})),...local.filter(x=>!seen.has((x.user||'')+'|'+x.date+'|'+x.mode+'|'+x.steps))]
 }catch(err){console.error(err);return local}
}
async function renderLeaderboard(){
 const box=id('lbRows');txt('lbRows','กำลังโหลดอันดับ…')
 const all=await loadAllSessions(),f=id('lbFilter').value
 const filtered=f==='all'?all:all.filter(x=>x.mode===f)
 const byUser=new Map()
 for(const r of filtered){
  const u=(r.user||'ไม่ระบุชื่อ').trim()||'ไม่ระบุชื่อ'
  if(!byUser.has(u))byUser.set(u,{user:u,sessions:0,total:0,rates:[],syms:[]})
  const g=byUser.get(u)
  g.sessions++;g.total+=(Number(r.steps)||0)
  if(Number.isFinite(r.rate))g.rates.push(r.rate)
  if(Number.isFinite(r.sym))g.syms.push(r.sym)
 }
 const list=[...byUser.values()].sort((a,b)=>b.total-a.total||b.sessions-a.sessions)
 box.innerHTML=''
 if(!list.length){txt('lbRows','ยังไม่มีสถิติ — เข้าสู่ระบบแล้วเริ่มอัดเพื่อขึ้นอันดับ!');return}
 const medals=['🥇','🥈','🥉']
 list.forEach((g,i)=>{
  const row=document.createElement('div');row.className='lb-row'
  const rAvg=fmt(mean(g.rates)),sAvg=fmt(mean(g.syms),'%')
  row.innerHTML='<span class="lb-rank">'+(medals[i]||'#'+(i+1))+'</span><span class="lb-name"></span><span class="lb-stat"><b>'+g.total+'</b> ครั้ง/ก้าว • '+g.sessions+' เซต<br>ความถี่เฉลี่ย '+rAvg+' • สมดุล '+sAvg+'</span>'
  row.querySelector('.lb-name').textContent=g.user+' ('+g.sessions+' ครั้ง)'
  box.append(row)
 })
}
function enterUser(name){
 const clean=name.trim()
 if(!clean){id('loginName').focus();return}
 currentUser=clean;localStorage.setItem(userKey,clean)
 txt('userBadge','👤 '+clean+' • เปลี่ยน')
 page('home')
}
click('loginBtn',()=>enterUser(id('loginName').value))
id('loginName').onkeydown=e=>{if(e.key==='Enter')enterUser(id('loginName').value)}
click('userBadge',()=>{reset();currentUser='';adminUnlocked=false;localStorage.removeItem(userKey);id('loginName').value='';page('login');renderLeaderboard()})
id('lbFilter').onchange=renderLeaderboard
currentUser=localStorage.getItem(userKey)||''
if(currentUser){txt('userBadge','👤 '+currentUser+' • เปลี่ยน');page('home')}else{page('login');renderLeaderboard()}
