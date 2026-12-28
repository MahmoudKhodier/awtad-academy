import type {Academy} from './types'
import type {LibraryUpload} from '../community/libraryFile'
import {isAcademy,StaleData} from './records'
const key='current'
function open(){
 return new Promise<IDBDatabase>((resolve,reject)=>{
   const request=indexedDB.open('awtad-demo-v1',1)
   request.onupgradeneeded=()=>request.result.createObjectStore('academy')
   request.onsuccess=()=>resolve(request.result)
   request.onerror=()=>reject(request.error)
   request.onblocked=()=>reject(new Error('STORAGE'))
 })
}
export async function loadLocal(){
 const db=await open()
 try{
  return await new Promise<Academy|undefined>((resolve,reject)=>{
    const request=db.transaction('academy').objectStore('academy').get(key)
    request.onsuccess=()=>request.result===undefined||isAcademy(request.result)?resolve(request.result):reject(new Error('STORAGE'))
    request.onerror=()=>reject(request.error)
  })
 }finally{db.close()}
}
export async function readLocalFile(fileKey:string){
 const db=await open()
 try{
   return await new Promise<string>((resolve,reject)=>{
     const req=db.transaction('academy').objectStore('academy').get('library/'+fileKey)
     req.onsuccess=()=>typeof req.result==='string'?resolve(req.result):reject(new Error('STORAGE'))
     req.onerror=()=>reject(req.error)
   })
 }finally{db.close()}
}
export async function storeLocal(data:Academy,expected:number,file?:LibraryUpload){
 const db=await open()
 try{
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('academy','readwrite')
    const store=tx.objectStore('academy')
    const req=store.get(key)
    let conflict=false
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(conflict?new StaleData():tx.error||new Error('STORAGE'))
    req.onsuccess=()=>{
      if((req.result?.revision??0)!==expected){conflict=true;tx.abort();return}
      if(file)store.add(file.attachment,'library/'+file.key)
      const used=new Set(data.entries.map(e=>e.fields.fileKey).filter(Boolean))
      for(const e of (req.result as Academy|undefined)?.entries??[]){
        if(e.fields.fileKey&&!used.has(e.fields.fileKey))store.delete('library/'+e.fields.fileKey)
      }
      store.put(data,key)
    }
  })
 }finally{db.close()}
}
export async function saveToken(_v?:string){}
export async function restoreToken():Promise<string|undefined>{return undefined}
