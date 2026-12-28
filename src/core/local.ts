import { File,Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import type {Academy} from './types'
import {libraryKey, type LibraryUpload} from '../community/libraryFile'
import {isAcademy,StaleData} from './records'

const snapshots=()=>[new File(Paths.document,'demo-0.json'),new File(Paths.document,'demo-1.json')]
export async function loadLocal():Promise<Academy|undefined>{
 const candidates:Academy[]=[]
 let exists=false
 for(const file of snapshots()){
  if(!file.exists)continue
  exists=true
  try{
    const doc=JSON.parse(await file.text())
    if(isAcademy(doc))candidates.push(doc)
  }catch{/* The previous fully written snapshot is still available. */}
 }
 if(exists&&!candidates.length)throw new Error('STORAGE')
 return candidates.sort((a,b)=>b.revision-a.revision)[0]
}
// Serialize the revision check and write for all sessions sharing this runtime.
// A completed write always leaves the previous snapshot intact.
let writes=Promise.resolve()
function libraryDocument(key:string){
 if(!libraryKey(key))throw new Error('INVALID')
 return new File(Paths.document,'library-'+key+'.txt')
}
export async function readLocalFile(key:string){return libraryDocument(key).text()}
export function storeLocal(data:Academy,expected:number,file?:LibraryUpload){
 const result=writes.then(()=>writeSnapshot(data,expected,file))
 writes=result.catch(()=>{})
 return result
}
async function writeSnapshot(data:Academy,expected:number,file?:LibraryUpload){
 const previous=await loadLocal()
 if((previous?.revision??0)!==expected)throw new StaleData()
 const dest=snapshots()[data.revision%2]
 // Keep files referenced by the fallback snapshot until the next successful rotation.
 let prior:Academy|undefined
 if(dest.exists)try{const old=JSON.parse(await dest.text());if(isAcademy(old))prior=old}catch{}
 if(file){
   const target=libraryDocument(file.key)
   if(target.exists){
     if(await target.text()!==file.attachment)throw new Error('STORAGE')
   } else target.write(file.attachment)
 }
 dest.write(JSON.stringify(data))
 if(prior){
   const used=new Set([...data.entries,...(previous?.entries??[])].map(e=>e.fields.fileKey).filter(Boolean))
   for(const e of prior.entries){
     const key=e.fields.fileKey
     if(key&&!used.has(key))try{libraryDocument(key).delete()}catch{/* Cache cleanup is best effort. */}
   }
 }
}
const key='awtad-session-v1'
export async function saveToken(value?:string){
 if(!value)return SecureStore.deleteItemAsync(key)
 return SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY})
}
export async function restoreToken(){return (await SecureStore.getItemAsync(key))??undefined}
