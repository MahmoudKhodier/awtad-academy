import { fstatSync, openSync, closeSync, readFileSync } from 'node:fs'
import { ApiError, check } from './errors.ts'
import { importSchool } from './importSchool.ts'

const usage = 'Use import.ts INPUT.json [--create NEW_ABSOLUTE_PATH.sqlite]. Omit --create to check only.'
const maxBytes=64*1024*1024
async function read(path:string) {
  if(path==='-'){
    const chunks:Buffer[]=[]
    let length=0
    for await(const chunk of process.stdin){
      length+=chunk.length
      check(length<=maxBytes,'Maximum input size is 64 MiB.')
      chunks.push(chunk)
    }
    return decode(Buffer.concat(chunks))
  }
  const fd=openSync(path,'r')
  try {
    const file=fstatSync(fd)
    check(file.isFile() && file.size>0 && file.size<=maxBytes,'Use a nonempty JSON file of up to 64 MiB.')
    const bytes=readFileSync(fd)
    check(bytes.length===file.size,'The file changed during import. Try again.')
    return decode(bytes)
  } finally { closeSync(fd) }
}
function decode(bytes:Buffer) {
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown
  } catch { throw new ApiError(400,'INVALID','Check the JSON syntax and UTF-8 encoding.') }
}

try {
  const args=process.argv.slice(2)
  check(args.length===1 || args.length===3 && args[1]==='--create' && args[2],usage)
  check(args[0] && !args[0].startsWith('--'),usage)
  const summary=importSchool(await read(args[0]),args[2])
  console.log(JSON.stringify({mode:args[2]?'created':'check',...summary}))
} catch(error) {
  console.error(error instanceof ApiError ? error.message :
    'Import failed. Check file access, the destination folder and local hard-link support. No records are printed.')
  process.exitCode=1
}
