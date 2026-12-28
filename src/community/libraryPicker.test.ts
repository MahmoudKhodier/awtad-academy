import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxLibraryBytes } from './attachment'
import { sampleWorksheet } from './librarySample'
import { pcmWave } from './voiceFormat'

test('device and web pickers respect formats, cache ownership and stale exports without opening other applications', async t => {
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{ if (old) require.cache[id]=old; else delete require.cache[id] })
  }
  function replace(name:string,value:unknown) {
    const old = Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>{ if (old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name) })
  }
  t.mock.timers.enable({apis:['setTimeout']})
  const word = sampleWorksheet((ar,_en)=>ar)
  const wave = Buffer.from(pcmWave(new Float32Array(16000)))
  const audio = 'data:audio/wav;base64,'+wave.toString('base64')
  const platform = {OS:'android'}
  const cache = 'file:///app/cache/'
  const removed:string[] = [], writes:string[]=[], plays:string[]=[], shares:string[]=[]
  let source=word.data.split(',')[1]
  const asset = {name:word.fields.fileName,mimeType:word.fields.fileMime,uri:cache+'DocumentPicker/copy.docx',size:1,file:undefined as File|undefined}
  let actualSize=Number(word.fields.fileBytes),filters:string[]=[],cancel=false
  let firstByteRead=0
  mock('react-native',{Platform:platform})
  mock('expo-image-picker',{})
  mock('expo-image-manipulator',{})
  mock('expo-document-picker',{getDocumentAsync:async({type}:{type:string[]})=>{
    filters=type
    return cancel?{assets:null}:{assets:[asset]}
  }})
  mock('expo-file-system/legacy',{
    cacheDirectory:cache,
    getInfoAsync:async()=>({exists:true,isDirectory:false,size:actualSize}),
    readAsStringAsync:async()=>{firstByteRead++;return source},
    writeAsStringAsync:async(uri:string)=>{writes.push(uri)},
    deleteAsync:async(uri:string)=>{removed.push(uri)},
  })
  mock('expo-sharing',{isAvailableAsync:async()=>true, shareAsync:async(uri:string,{mimeType}:{mimeType:string})=>{
    shares.push(uri);assert.equal(mimeType,word.fields.fileMime)
  }})
  mock('expo-audio',{
    setAudioModeAsync:async()=>{},
    createAudioPlayer:()=>({addListener:()=>({remove(){}}),play(){plays.push('play')},pause(){plays.push('pause')},remove(){plays.push('close')}}),
  })
  const {pickLibraryFile,pickFile,exportFile,playLibraryAudio}=require('./files') as typeof import('./files')
  assert.equal((await pickLibraryFile())?.data,word.data)
  assert.ok(filters.includes(word.fields.fileMime))
  assert.deepEqual(removed,[asset.uri])
  assert.deepEqual(shares,[])
  assert.equal(firstByteRead,1)
  actualSize=maxLibraryBytes+1
  await assert.rejects(pickLibraryFile(),/size/)
  assert.equal(firstByteRead,1)
  actualSize=Number(word.fields.fileBytes)
  asset.uri='content://example/original'
  await assert.rejects(pickLibraryFile(true),/format/)
  assert.ok(!removed.includes(asset.uri))
  assert.ok(!filters.includes(word.fields.fileMime))
  asset.name='legacy.doc'
  await assert.rejects(pickLibraryFile(),/office/)
  asset.name='lesson.wav'
  asset.mimeType='audio/x-wav'
  await assert.rejects(pickLibraryFile(),/format/)
  source=wave.toString('base64')
  actualSize=wave.length
  assert.equal((await pickLibraryFile(true))?.data,audio)
  await assert.rejects(pickFile(),/format/)
  assert.deepEqual(filters,['application/pdf','image/jpeg','image/png'])
  cancel=true
  assert.equal(await pickLibraryFile(),undefined)
  cancel=false
  await assert.rejects(exportFile(word.data,'Save'),/format/)
  await exportFile(word.data,'Save',true,()=>writes.length===0)
  assert.equal(shares.length,0)
  assert.ok(removed.includes(writes[0]))
  await exportFile(word.data,'Save',true)
  assert.equal(shares.length,1)
  assert.match(shares[0],/\/awtad-[a-z0-9-]+\.docx$/)
  assert.ok(!removed.includes(shares[0]))
  t.mock.timers.tick(15*60*1000)
  assert.ok(removed.includes(shares[0]))
  const interrupted=playLibraryAudio(audio,()=>assert.fail('cancelled player'),()=>{})
  interrupted.close()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(plays.length,0)
  assert.ok(removed.includes(writes.at(-1)!))
  const active=playLibraryAudio(audio,()=>assert.fail('unexpected event'),()=>{})
  await new Promise(resolve=>setImmediate(resolve))
  active.pause()
  active.resume()
  active.close()
  assert.deepEqual(plays,['play','pause','play','close'])
  assert.ok(removed.includes(writes.at(-1)!))
  assert.throws(()=>playLibraryAudio(word.data,()=>{},()=>{}),/format/)

  platform.OS='web'
  const downloads:Blob[] = [], clicked:string[] = []
  const revoked:string[] = []
  t.mock.method(URL,'createObjectURL',(blob:Blob)=>{downloads.push(blob);return 'blob:temporary'})
  t.mock.method(URL,'revokeObjectURL',(url:string)=>{revoked.push(url)})
  replace('document',{body:{appendChild(){}},createElement:()=>({
    download:'',click(){clicked.push(this.download)},remove(){},
  })})
  replace('FileReader',class {
    result=''
    onload?:()=>void
    async readAsDataURL(file:Blob) {
      this.result='data:;base64,'+Buffer.from(await file.arrayBuffer()).toString('base64')
      this.onload?.()
    }
  })
  asset.uri='blob:picked'
  asset.file=new File([new Uint8Array(wave)],'lesson.wav')
  assert.equal((await pickLibraryFile())?.data,audio)
  assert.ok(filters.includes('.wav') && filters.includes('.docx'))
  assert.deepEqual(revoked,[asset.uri])
  await exportFile(word.data,'Save',true)
  assert.equal(downloads[0].type,word.fields.fileMime)
  assert.equal(Buffer.from(await downloads[0].arrayBuffer()).toString('base64'),word.data.split(',')[1])
  assert.match(clicked[0],/^awtad-[a-z0-9-]+\.docx$/)
  t.mock.timers.tick(30000)
  assert.ok(revoked.includes('blob:temporary'))
  const html = require('./libraryPlayer.web') as typeof import('./libraryPlayer.web')
  replace('Audio',class {
    async play(){plays.push('web play')}
    pause(){plays.push('web pause')}
    removeAttribute(){plays.push('web release')}
    load(){}
  })
  const listen = html.playLibraryAudio(audio,()=>assert.fail('unexpected playback failure'),()=>{})
  listen.pause()
  listen.resume()
  listen.close()
  assert.deepEqual(plays.slice(4),['web play','web pause','web play','web pause','web release'])
  assert.throws(()=>html.playLibraryAudio('https://example.invalid/',()=>{},()=>{}),/format/)
})
