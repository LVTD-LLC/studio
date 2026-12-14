// Run from the repository root. See README.md for the two export-only packages.
const { Resvg } = require('@resvg/resvg-js')
const fs = require('node:fs')
const inter = require('fontkit').openSync('crates/core/fonts/InterVariable.ttf')
const ink = '#181411', paper = '#fff8ef', ember = '#ff7845'
const kit = fs.mkdtempSync(require("node:os").tmpdir()+"/studio-kit-")+"/"
const assets = __dirname + '/../assets/'
const svg = (w,h,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
const group = (x,y,s,body) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`
const rect = (w,h,r,c) => `<rect width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
const png = (file,source,width) => fs.writeFileSync(file,new Resvg(source,{fitTo:{mode:'width',value:width}}).render().asPng())
function type(str,x,y,size,weight,color,tracking=-.043) {
    const font = inter.getVariation({wght:weight})
    const {glyphs,positions} = font.layout(str)
    const scale = size/font.unitsPerEm
    return glyphs.map((glyph,i) => {
        const path = `<path fill="${color}" transform="translate(${x} ${y}) scale(${scale} -${scale})" d="${glyph.path.toSVG()}"/>`
        x += scale*positions[i].xAdvance + size*tracking
        return path
    }).join('')
}
// Two opposed portfolio tabs form a continuous S with diagonal terminals.
const ribbon = '<path d="M81 19H38a21 21 0 0 0 0 42h24a4 4 0 0 1 0 8H31L16 86h46a21 21 0 0 0 0-42H38a4 4 0 0 1 0-8h28Z"/>'
const tile = rect(100,100,24,ember)+group(4,2,.92,`<g fill="${ink}">${ribbon}</g>`)
const lock = c => tile+type('Studio',117,84,94,710,c)
const icon = svg(100,100,tile)
fs.writeFileSync(assets+'favicon.svg',icon)
fs.writeFileSync(kit+'mark.svg',icon)
png(kit+'mark.png',icon,1024)
for(const [name,c] of [['light',ink],['dark',paper]]) {
    const logo = svg(420,100,lock(c))
    fs.writeFileSync(kit+'studio-on-'+name+'.svg',logo)
    png(kit+'studio-on-'+name+'.png',logo,1680)
    fs.writeFileSync(kit+'mono-on-'+name+'.svg',svg(100,100,`<g fill="${c}">${ribbon}</g>`))
}
const avatar = svg(100,100,rect(100,100,0,ember)+group(10,8,.8,ribbon.replace('<path','<path fill="'+ink+'"')))
png(kit+'avatar.png',avatar,1024)
png(assets+'apple-touch-icon.png',avatar,180)

// A stack of project folders, drawn in oblique projection.
function stack() {
    return ['#6c2c19','#a53d18','#e45b28',ember].map((c,i) =>
        `<g transform="translate(0 ${(3-i)*58})">
        <path fill="${c}" stroke="${ink}" stroke-width="5" d="M-230 6v-12L0-83 230-6V6Q230 14 219 20L17 132Q0 141-17 132L-219 20Q-230 14-230 6Z"/>
        <g transform="matrix(1 -.55 1 .55 -240 0)">
        <path fill="${c}" stroke="#ffb38a" stroke-width="2" d="M0 22Q0 0 22 0H91L115 20H218Q240 20 240 42V218Q240 240 218 240H22Q0 240 0 218Z"/>
        ${i===3?group(54,58,1.35,`<g fill="${ink}">${ribbon}</g>`):''}</g></g>`
    ).join('')
}
function canvas(w,h,body) {
    let grid=''
    for(let x=14;x<w;x+=28) for(let y=14;y<h;y+=28)
        grid+=`<circle cx="${x}" cy="${y}" r="1.2" fill="#40352e"/>`
    return svg(w,h,rect(w,h,0,ink)+grid+body)
}
const headline = type('Your businesses.',0,0,73,650,paper)+type('One dashboard.',0,84,73,650,ember)
const card = canvas(1200,630,group(74,114,.62,lock(paper))+group(70,332,1,headline)+group(915,225,1,stack()))
png(assets+'og-image.png',card,1200)
png(kit+'social-wide.png',card,1200)
png(kit+'header.png',canvas(1500,500,group(350,183,1.34,lock(paper))+group(1130,176,.85,stack())),1500)
png(kit+'social-square.png',canvas(1080,1080,group(373,78,.82,lock(paper))+group(540,370,1.12,stack())+group(190,868,1.26,headline)),1080)
fs.copyFileSync(kit+'header.png',assets+'studio-header.png')
fs.copyFileSync(__dirname+'/usage.txt',kit+'README.txt')
const files = Object.fromEntries(fs.readdirSync(kit).sort().map(name => [name, fs.readFileSync(kit+name)]))
fs.writeFileSync(assets+'studio-media-kit.zip',require('fflate').zipSync(files,{mtime:new Date(2026,11,14)}))
console.log('Exports:', kit)
