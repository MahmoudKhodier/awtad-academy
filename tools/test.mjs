import {readdirSync} from 'node:fs'
import {join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
const root=fileURLToPath(new URL('..',import.meta.url))
function tests(dir){
 return readdirSync(join(root,dir),{withFileTypes:true}).flatMap(ent=>{
  if(ent.name.startsWith('.')||['node_modules','dist','artifacts'].includes(ent.name))return []
  const path=join(dir,ent.name)
  if(ent.isDirectory())return tests(path)
  return /\.test\.(?:ts|tsx|cjs|mjs|js)$/.test(ent.name)?[path]:[]
 })
}
const files=['tests','src','packages','server','tools/web','tools/guide','tools/pages','tools/school'].flatMap(tests).sort()
console.log('Checking '+files.length+' test files on '+process.version)
const result=spawnSync(process.execPath,['--import','tsx','--test','--test-concurrency=1',...files],{cwd:root,stdio:'inherit',windowsHide:true})
if(result.error)throw result.error
process.exitCode=result.status??1
