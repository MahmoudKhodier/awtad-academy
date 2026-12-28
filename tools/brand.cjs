const sharp=require('sharp')
const fs=require('node:fs')
fs.mkdirSync('assets',{recursive:true})
const mark = `<path d="M50 22 C39 22 32 28 30 36 L30 51 L41 56 L41 39 Q41 32 50 32 Q59 32 59 39 L59 56 L70 51 L70 36 C68 28 61 22 50 22Z" fill="#94DEC0"/>
<path d="M50 10 L54.8 16 L50 22 L45.2 16 Z" fill="#F7CC7F"/>
<path d="M16 41 Q30 42 46 54 L46 70 Q30 59 16 57 Z M84 41 Q70 42 54 54 L54 70 Q70 59 84 57 Z" fill="white"/>
<path d="M16 63 Q34 65 50 77 Q66 65 84 63 L84 70 Q67 72 50 86 Q33 72 16 70Z" fill="#F7CC7F"/>`
fs.writeFileSync('assets/mark.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${mark}</svg>`)
for (const [name,size,scale,fill] of [['icon',1024,1,true],['favicon',128,1,true],['adaptive-icon',1024,.78,false],['splash',1024,.39,false],['icon-192',192,1,true],['icon-512',512,1,true]]) {
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${fill?'<rect width="100" height="100" fill="#0D3B34"/>':''}<g transform="translate(${50-scale*50} ${50-scale*50}) scale(${scale})">${mark}</g></svg>`
 sharp(Buffer.from(svg)).png().toFile('assets/'+name+'.png')
}
