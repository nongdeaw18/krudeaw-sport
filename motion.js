export const joints=['ข้อศอก','สะโพก','เข่า','ข้อเท้า']
const triplets=[[11,13,15],[11,23,25],[23,25,27],[25,27,31]]
export const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null
export function angle(a,b,c){
 if(!a||!b||!c)return null
 const x=a.x-b.x,y=a.y-b.y,u=c.x-b.x,v=c.y-b.y
 if(Math.min(Math.hypot(x,y),Math.hypot(u,v))<3)return null
 return Math.atan2(Math.abs(x*v-y*u),x*u+y*v)*180/Math.PI
}
export function measure(raw,w,h){
 const p=(raw||[]).map(({x,y,visibility})=>visibility>=.4&&x>=0&&x<=1&&y>=0&&y<=1?{x:x*w,y:y*h}:null)
 const mid=i=>p[i]&&p[i+1]?{x:(p[i].x+p[i+1].x)/2,y:(p[i].y+p[i+1].y)/2}:p[i]||p[i+1]
 const hip=mid(23),shoulder=mid(11)
 const body=hip&&shoulder?Math.hypot(hip.x-shoulder.x,hip.y-shoulder.y):0
 const lean=body>8?Math.abs(Math.atan2(shoulder.x-hip.x,hip.y-shoulder.y)*180/Math.PI):null
 const pairPts=p[27]&&p[28]?[p[27],p[28]]:p[25]&&p[26]?[p[25],p[26]]:p[15]&&p[16]?[p[15],p[16]]:null
 const legs=body>8&&pairPts?(pairPts[0].y-pairPts[1].y)/body:null
 const spread=body>8&&pairPts?Math.abs(pairPts[0].x-pairPts[1].x)/body:null
 const hipY=body>8&&hip?hip.y/body:null
 const angles=triplets.flatMap(ids=>[0,1].map(side=>angle(...ids.map(i=>p[i+side]))))
 const plank=mean([angle(p[11],p[23],p[27]),angle(p[12],p[24],p[28])].filter(Number.isFinite))
 const wrist=mid(15)
 const chinUp=!!(p[0]&&wrist&&p[0].y<wrist.y)
 return {p,hip,shoulder,lean,legs,spread,hipY,plank,chinUp,angles,full:legs!==null&&!!p[0]&&!!mid(31)}
}
// Alternating ankle heights, normalized by torso length (~52cm). Reset after tracking losses.
export class Steps{
 side=0;last=null;seen=-1;intervals=[];left=[];right=[];strides=[];peakSpread=0;hipWindow=[];count=0
 add(t,d,spread=null,hipY=null){
  if(hipY!=null){
   this.hipWindow.push({t,y:hipY})
   while(this.hipWindow.length&&t-this.hipWindow[0].t>.9)this.hipWindow.shift()
  }
  if(d==null)return null
  if(t-this.seen>.55){this.side=0;this.last=null;this.intervals=[];this.left=[];this.right=[];this.strides=[];this.peakSpread=0;this.hipWindow=[]}
  this.seen=t
  if(spread!=null&&spread>this.peakSpread)this.peakSpread=spread
  const s=Math.abs(d)>.105?Math.sign(d):0
  if(s&&s!==this.side){
   if(this.last!==null&&t-this.last<.18)return this.rate(t)
   if(this.side){
    const dt=this.last!==null?t-this.last:null
    if(dt!==null&&dt<=.86){
     this.intervals.push(dt);this.intervals=this.intervals.slice(-10)
     const bucket=s>0?this.left:this.right
     bucket.push(dt);if(bucket.length>6)bucket.shift()
    }else{this.intervals=[];this.left=[];this.right=[]}
    if(this.peakSpread>0){this.strides.push(this.peakSpread);this.strides=this.strides.slice(-6)}
    this.peakSpread=spread||0
    this.last=t;this.count++
   }
   this.side=s
  }
  return this.rate(t)
 }
 rate(t){return this.intervals.length>=2&&t-this.last<.86?60/mean(this.intervals):null}
 strideCm(){return this.strides.length?mean(this.strides)*52:null}
 bounceCm(){
  if(this.hipWindow.length<4)return null
  let lo=Infinity,hi=-Infinity
  for(const q of this.hipWindow){if(q.y<lo)lo=q.y;if(q.y>hi)hi=q.y}
  const cm=(hi-lo)*52
  return cm<=35?cm:null
 }
 symmetry(){
  if(this.left.length<1||this.right.length<1)return null
  const l=mean(this.left),r=mean(this.right),m=Math.max(l,r)
  return m>0?Math.max(0,100-Math.abs(l-r)/m*100):null
 }
}
export class Reps{
 constructor(kind){this.kind=kind;this.phase='idle';this.count=0;this.lastRep=null;this.intervals=[];this.minAng=180;this.peaks=[];this.lastPeak=null;this.quality=''}
 add(t,m){
  const a=m.angles,pair=(i)=>mean([a[i],a[i+1]].filter(Number.isFinite))
  const symPair=(i)=>a[i]!=null&&a[i+1]!=null?Math.max(0,100-Math.abs(a[i]-a[i+1])/Math.max(a[i],a[i+1],1)*100):null
  let primary=null,form=null,sym=null,hi=145,lo=100,upFirst=true
  if(this.kind==='squat'){primary=pair(4);form=m.lean;sym=symPair(4);hi=145;lo=105;upFirst=true}
  else if(this.kind==='pushup'){primary=pair(0);form=m.plank;sym=symPair(0);hi=145;lo=100;upFirst=true}
  else if(this.kind==='situp'){primary=pair(2);form=pair(4);sym=symPair(2);hi=125;lo=80;upFirst=false}
  else if(this.kind==='pullup'){primary=pair(0);form=m.lean;sym=symPair(0);hi=145;lo=95;upFirst=false}
  if(primary!=null){
   if(primary<this.minAng)this.minAng=primary
   if(upFirst){
    if(this.phase==='idle'&&primary>hi){this.phase='ready';this.minAng=primary}
    else if(this.phase==='ready'&&primary<lo){this.phase='active'}
    else if(this.phase==='active'&&primary>hi){this.complete(t);this.phase='ready'}
   }else{
    const atTop=this.kind==='pullup'?(primary<lo||(m.chinUp&&primary<110)):primary<lo
    if(this.phase==='idle'&&primary>hi){this.phase='ready';this.minAng=primary}
    else if(this.phase==='ready'&&atTop){this.complete(t);this.phase='top'}
    else if(this.phase==='top'&&primary>hi){this.phase='ready';this.minAng=primary}
   }
  }
  const rate=this.intervals.length>=2&&this.lastRep!=null&&t-this.lastRep<6?60/mean(this.intervals):null
  return {count:this.count,rate,primary,form,peak:this.lastPeak,sym,quality:this.quality}
 }
 complete(t){
  if(this.lastRep!==null&&t-this.lastRep<.45)return
  if(this.lastRep!==null&&t-this.lastRep<=8){this.intervals.push(t-this.lastRep);this.intervals=this.intervals.slice(-8)}
  this.lastRep=t;this.count++
  this.lastPeak=this.minAng<180?this.minAng:null
  if(this.lastPeak!=null)this.peaks.push(this.lastPeak)
  this.quality=this.lastPeak==null?'':this.lastPeak<=95?'ครบช่วง ✓':this.lastPeak<=115?'ปานกลาง':'ตื้น'
  this.minAng=180
 }
}
export class BallTracker{
 constructor(){this.count=0;this.lastBounce=null;this.intervals=[];this.trail=[];this.dir=0;this.lastY=null;this.lastPt=null;this.maxH=0;this.peaks=[];this.speed=null;this.angle=null;this.dirText='—'}
 add(t,m,ball,h){
  const a=m.angles,pair=i=>mean([a[i],a[i+1]].filter(Number.isFinite))
  const sym=a[0]!=null&&a[1]!=null?Math.max(0,100-Math.abs(a[0]-a[1])/Math.max(a[0],a[1],1)*100):null
  const elbow=pair(0)
  let ballH=null
  if(ball){
   const cx=ball.x+ball.w/2,cy=ball.y+ball.h/2
   ballH=Math.max(0,Math.min(100,(1-cy/h)*100))
   if(ballH>this.maxH)this.maxH=ballH
   this.trail.push({x:cx,y:cy})
   if(this.trail.length>18)this.trail.shift()
   if(this.lastPt&&t-this.lastPt.t>=0.02){
    const dt=t-this.lastPt.t,vx=(cx-this.lastPt.x)/dt,vy=(cy-this.lastPt.y)/dt
    const spd=(Math.hypot(vx,vy)/Math.max(h,1))*2.2
    this.speed=spd>0.15?spd:0
    if(spd>0.25){
     const deg=Math.round(Math.atan2(-vy,vx)*180/Math.PI)
     this.angle=deg
     this.dirText=(vy<-h*.08?'ขึ้น ':vy>h*.08?'ลง ':'')+(vx>h*.08?'ขวา →':vx<-h*.08?'ซ้าย ←':vy<-h*.08?'↑':vy>h*.08?'↓':'นิ่ง')
    }else{this.dirText='นิ่ง'}
   }
   this.lastPt={x:cx,y:cy,t}
   if(this.lastY!=null){
    const dy=cy-this.lastY
    if(Math.abs(dy)>h*.018){
     const d=Math.sign(dy)
     if(this.dir>0&&d<0&&(this.lastBounce==null||t-this.lastBounce>.25)){
      if(this.lastBounce!=null&&t-this.lastBounce<=4){this.intervals.push(t-this.lastBounce);this.intervals=this.intervals.slice(-8)}
      this.lastBounce=t;this.count++;if(elbow!=null)this.peaks.push(elbow)
     }
     this.dir=d
    }
   }
   this.lastY=cy
  }
  const rate=this.intervals.length>=2&&this.lastBounce!=null&&t-this.lastBounce<4?60/mean(this.intervals):null
  return {count:this.count,rate,primary:elbow,speed:this.speed,ballAngle:this.angle,dirText:this.dirText,form:ballH,peak:this.angle,sym,quality:ball?'จับลูกบอลแล้ว ✓':'ไม่พบลูกบอล'}
 }
}
export function draw(canvas,m,style,side,ball=null,trail=null){
 const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height
 c.clearRect(0,0,w,h)
 if(style===2)return
 if(style===1){c.fillStyle='#060809';c.fillRect(0,0,w,h)}
 const {p,hip,shoulder,lean,angles}=m
 const k=Math.min(Math.max(w,h)/460,Math.min(w,h)/275)
 c.lineCap='round'
 function line(a,b,color,size=3){
  if(!a||!b)return
  c.strokeStyle=color;c.lineWidth=size*k;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke()
 }
 const occupied=[]
 function label(point,num,color,dir){
  if(!point||num==null)return
  let x=Math.max(3*k,Math.min(w-49*k,point.x+dir*56*k-22*k)),y=Math.max(14*k,Math.min(h-14*k,point.y))
  const base=y
  for(const delta of [0,-26,26,-52,52,-78,78]){
   const candidate=base+delta*k
   if(candidate>=12*k&&candidate<=h-12*k&&!occupied.some(q=>Math.abs(q.x-x)<49*k&&Math.abs(q.y-candidate)<24*k)){y=candidate;break}
  }
  occupied.push({x,y})
  line(point,{x:x+22*k,y},color,1)
  c.fillStyle='#090b10e8';c.fillRect(x,y-11*k,46*k,22*k)
  c.fillStyle=color;c.textAlign='center';c.font='bold '+14*k+'px Arial';c.fillText(Math.round(num)+'°',x+23*k,y+5*k)
 }
 if(hip){c.setLineDash([6*k,5*k]);line({x:hip.x,y:0},{x:hip.x,y:h},'#ffffff90',1);c.setLineDash([])}
 line(hip,shoulder,'white',2);line(p[11],p[12],'#ddd');line(p[23],p[24],'#ddd')
 const head=p[7]&&p[8]?{x:(p[7].x+p[8].x)/2,y:(p[7].y+p[8].y)/2}:p[7]||p[8]||p[0]
 if(head&&shoulder){
  const radius=Math.max(5*k,Math.hypot(head.x-shoulder.x,head.y-shoulder.y)*.52)
  line(shoulder,head,'#ddd',2)
  c.beginPath();c.arc(head.x,head.y,radius,0,Math.PI*2);c.strokeStyle='white';c.lineWidth=1.5*k;c.stroke()
  line(head,p[0],'#ddd',1)
 }
 const colors=['#28e6ff','#c2ff2e']
 for(let i=0;i<2;i++){
  for(const [a,b] of [[11,13],[13,15],[11,23],[23,25],[25,27],[27,29],[29,31],[27,31]])line(p[a+i],p[b+i],colors[i])
  for(const j of [11,13,15,23,25,27,29,31]){
   const q=p[j+i];if(!q)continue
   c.fillStyle='white';c.strokeStyle=colors[i];c.lineWidth=1.7*k;c.beginPath();c.arc(q.x,q.y,3.8*k,0,7);c.fill();c.stroke()
  }
 }
 if(side)for(let i=0;i<2;i++){
  label(p[13+i],angles[i],colors[i],p[13+i]?.x<shoulder?.x?-1:1)
  label(p[25+i],angles[4+i],colors[i],p[25+i]?.x<hip?.x?-1:1)
 }
 label(hip,lean,'white',-1)
 if(trail&&trail.length>1){
  c.strokeStyle='#ff8c24aa';c.lineWidth=3*k;c.beginPath()
  trail.forEach((pt,idx)=>c[idx?'lineTo':'moveTo'](pt.x,pt.y))
  c.stroke()
 }
 if(ball){
  const cx=ball.x+ball.w/2,cy=ball.y+ball.h/2,r=Math.max(12*k,Math.max(ball.w,ball.h)/2)
  c.strokeStyle='#ff8c24';c.lineWidth=3*k;c.beginPath();c.arc(cx,cy,r,0,Math.PI*2);c.stroke()
  const lbl='🏀 '+Math.round(ball.score*100)+'%'+(ball.speed!=null?' • '+ball.speed.toFixed(1)+'m/s':'')
  c.fillStyle='#090b10e8';c.fillRect(cx-52*k,ball.y-22*k,104*k,18*k)
  c.fillStyle='#ff8c24';c.textAlign='center';c.font='bold '+11*k+'px Arial';c.fillText(lbl,cx,ball.y-9*k)
 }
}
