export type LocalCapture = { id: string; title: string; createdAt: number; updatedAt?: number; mime: string; state: 'recording' | 'saved' | 'interrupted'; bytes: number };
const DB = 'meetivox-local-captures';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('captures', {keyPath:'id'});
      const chunks = request.result.createObjectStore('chunks', {keyPath:['id','sequence']});
      chunks.createIndex('capture', 'id');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close other recording-library tabs and retry.'));
  });
}
async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction, result: (value:T)=>void)=>void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve,reject) => {
    const tx = db.transaction(stores,mode); let value:T;
    tx.oncomplete = () => {db.close();resolve(value);};
    tx.onabort = tx.onerror = () => {db.close();reject(tx.error || new Error('Browser storage could not save this recording.'));};
    try {run(tx,result=>{value=result;});} catch(error) {tx.abort();db.close();reject(error);}
  });
}
export function createCapture(capture:LocalCapture) {return transact<void>(['captures'],'readwrite',tx=>{tx.objectStore('captures').add(capture);});}
export function writeChunk(id:string,sequence:number,blob:Blob) {
  return transact<void>(['captures','chunks'],'readwrite',tx=>{
    tx.objectStore('chunks').add({id,sequence,blob});
    const request=tx.objectStore('captures').get(id);
    request.onsuccess=()=>{if(!request.result){tx.abort();return;}tx.objectStore('captures').put({...request.result,bytes:request.result.bytes+blob.size,updatedAt:Date.now()});};
  });
}
export function finishCapture(id:string,state:LocalCapture['state']) {
  return transact<void>(['captures'],'readwrite',tx=>{const request=tx.objectStore('captures').get(id);request.onsuccess=()=>{if(request.result)tx.objectStore('captures').put({...request.result,state});};});
}
export function listCaptures() {return transact<LocalCapture[]>(['captures'],'readonly',(tx,result)=>{const r=tx.objectStore('captures').getAll();r.onsuccess=()=>result(r.result.sort((a:LocalCapture,b:LocalCapture)=>b.createdAt-a.createdAt));});}
export function captureBlob(id:string,mime:string) {return transact<Blob>(['chunks'],'readonly',(tx,result)=>{const r=tx.objectStore('chunks').index('capture').getAll(id);r.onsuccess=()=>result(new Blob(r.result.sort((a,b)=>a.sequence-b.sequence).map(row=>row.blob),{type:mime}));});}
export function deleteCapture(id:string) {return transact<void>(['captures','chunks'],'readwrite',tx=>{
  tx.objectStore('captures').delete(id);const r=tx.objectStore('chunks').index('capture').openKeyCursor(IDBKeyRange.only(id));
  r.onsuccess=()=>{const cursor=r.result;if(cursor){tx.objectStore('chunks').delete(cursor.primaryKey);cursor.continue();}};
});}
export function downloadCapture(blob:Blob,id:string) {
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`meetivox-${id}.${blob.type.includes('mp4')?'mp4':'webm'}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
