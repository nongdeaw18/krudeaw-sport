const CFG_KEY='stride.firebase.v1'
// สามารถใส่ค่า firebaseConfig จาก Firebase Console ตรงนี้ได้ทันทีก่อนอัปขึ้น GitHub Pages
export const DEFAULT_FIREBASE_CONFIG=null

let appMod,fsMod,db=null,initKey=''

export function getFirebaseConfig(){
 if(DEFAULT_FIREBASE_CONFIG?.projectId)return DEFAULT_FIREBASE_CONFIG
 try{
  const raw=localStorage.getItem(CFG_KEY)
  const parsed=raw?JSON.parse(raw):null
  return parsed?.projectId?parsed:null
 }catch{return null}
}

export function setFirebaseConfig(cfg){
 if(!cfg||!cfg.projectId||!cfg.apiKey)throw new Error('ต้องมี apiKey และ projectId')
 localStorage.setItem(CFG_KEY,JSON.stringify(cfg))
 db=null;initKey=''
}

export function clearFirebaseConfig(){
 localStorage.removeItem(CFG_KEY)
 db=null;initKey=''
}

async function getDb(){
 const cfg=getFirebaseConfig()
 if(!cfg)return null
 const key=cfg.projectId+':'+cfg.apiKey
 if(db&&initKey===key)return db
 if(!appMod)appMod=await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js')
 if(!fsMod)fsMod=await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js')
 const app=appMod.getApps().length?appMod.getApp():appMod.initializeApp(cfg)
 db=fsMod.getFirestore(app)
 initKey=key
 return db
}

export async function saveSessionToCloud(report){
 const store=await getDb()
 if(!store)return {saved:false,reason:'not_configured'}
 const payload={...report,createdAt:fsMod.serverTimestamp()}
 const ref=await fsMod.addDoc(fsMod.collection(store,'stride_sessions'),payload)
 return {saved:true,id:ref.id}
}

export async function fetchCloudSessions(max=50){
 const store=await getDb()
 if(!store)return []
 const q=fsMod.query(fsMod.collection(store,'stride_sessions'),fsMod.orderBy('createdAt','desc'),fsMod.limit(max))
 const snap=await fsMod.getDocs(q)
 return snap.docs.map(d=>({id:d.id,...d.data()}))
}
