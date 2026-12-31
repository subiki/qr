import QRCode from 'qrcode';
import { publicLink } from './health.js';

export const DEFAULT_DESIGN = Object.freeze({template:'plain',shape:'square',foreground:'#000000',background:'#ffffff',accent:'#245f51',title:'SCAN ME',subtitle:'',ecc:'auto',logo:null,photo:null});
const templates = new Set(['plain','frame','circle','ticket','photo','photo-card']);
const shapes = new Set(['square','rounded','dot','diamond']);
const HEX=/^#[0-9a-f]{6}$/i;
const esc = value => String(value).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[s]));
const num = value => Number(value.toFixed(4));
export function luminance(hex) {
  const rgb=hex.slice(1).match(/.{2}/g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
export function contrast(fg,bg) { const a=luminance(fg),b=luminance(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05); }
function imageDimensions(data,mime) {
  if(mime==='png') {
    const signature=[137,80,78,71,13,10,26,10];
    if(data.length<24||!signature.every((v,i)=>data[i]===v)||String.fromCharCode(...data.slice(12,16))!=='IHDR')return null;
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength);return [view.getUint32(16),view.getUint32(20)];
  }
  if(data.length<12||data[0]!==255||data[1]!==216)return null;
  let i=2;while(i+4<data.length){if(data[i++]!==255)return null;while(data[i]===255)i++;const m=data[i++];if(m===217||m===218)return null;const len=(data[i]<<8)|data[i+1];if(len<2||i+len>data.length)return null;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m)){if(len<7)return null;return [(data[i+5]<<8)|data[i+6],(data[i+3]<<8)|data[i+4]];}i+=len;}return null;
}
function image(value,kind) {
  if(value===null||value===undefined||value==='')return null;
  if(typeof value!=='string'||value.length>(kind==='logo'?270000:460000))throw Error(`${kind==='logo'?'Logo':'Photo'} is too large. Choose a smaller image.`);
  const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match)throw Error('Images must be normalized PNG or JPEG files.');
  let bytes;try{bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));}catch{throw Error('Invalid image.');}
  const dims=imageDimensions(bytes,match[1]);const limit=kind==='logo'?512:1200;
  if(!dims||dims.some(v=>!v||v>limit))throw Error(`Invalid ${kind} dimensions. Maximum ${limit}px per side.`);
  return value;
}
export function normalizeDesign(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Choose a design.');
  const d={...DEFAULT_DESIGN,...input};
  if(!templates.has(d.template)||!shapes.has(d.shape)||!['auto','M','Q','H'].includes(d.ecc))throw Error('Unknown template, module shape, or correction level.');
  for(const key of ['foreground','background','accent']){if(typeof d[key]!=='string'||!HEX.test(d[key]))throw Error('Choose a valid six-digit color.');d[key]=d[key].toLowerCase();}
  // Conservative product guardrail, not an ISO contrast-grade measurement.
  if(luminance(d.foreground)>.17||luminance(d.background)<.75||contrast(d.foreground,d.background)<7)throw Error('For scan reliability, use dark modules and a very light background with at least 7:1 contrast.');
  const clean=(value,length)=>{if(typeof value!=='string'||value.length>length||/[\u0000-\u001f\u007f]/.test(value))throw Error('Sticker captions are too long or contain invalid characters.');return value;};
  return {template:d.template,shape:d.shape,foreground:d.foreground,background:d.background,accent:d.accent,title:clean(d.title,32),subtitle:clean(d.subtitle,48),ecc:d.ecc,logo:image(d.logo,'logo'),photo:image(d.photo,'photo')};
}
const ranks={M:0,Q:1,H:2};
export function correction(d) {
  const minimum=d.logo||d.shape==='diamond'?'H':d.shape!=='square'?'Q':'M';
  return d.ecc==='auto'||ranks[d.ecc]<ranks[minimum]?minimum:d.ecc;
}
const rect=(x,y,w,h,fill,rx=0)=>`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${fill}"${rx?` rx="${num(rx)}"`:''}/>`;
const circle=(x,y,r,fill)=>`<circle cx="${num(x)}" cy="${num(y)}" r="${num(r)}" fill="${fill}"/>`;
const text=(value,x,y,max,size,fill,weight=700)=>value?`<text x="${x}" y="${y}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${Math.min(size,max/(Math.max(value.length,1)*.64))}" font-weight="${weight}" fill="${fill}">${esc(value)}</text>`:'';
function layout(d) {
  const ink=luminance(d.accent)>.35?'#101816':'#ffffff';
  switch(d.template){
    case 'frame':return {w:1000,h:1120,x:60,y:45,p:880,art:`${rect(0,0,1000,1120,d.accent,64)}${text(d.title,500,1008,900,64,ink)}${text(d.subtitle,500,1073,900,35,ink,400)}`};
    case 'circle':return {w:1000,h:1000,x:172,y:130,p:656,art:`${circle(500,500,495,d.accent)}${circle(500,500,470,ink)}${circle(500,500,460,d.accent)}${text(d.title,500,856,610,57,ink)}${text(d.subtitle,500,899,520,28,ink,400)}`};
    case 'ticket':return {w:1000,h:1280,x:90,y:185,p:820,art:`${rect(0,0,1000,1280,d.accent,34)}${rect(45,45,910,1190,ink,22)}${rect(58,58,884,1164,d.accent,18)}${text(d.title,500,135,810,65,ink)}${text(d.subtitle,500,1130,790,37,ink,400)}${text('qr.subikistudios.com',500,1177,780,30,ink,400)}`};
    case 'photo':return {w:1000,h:1400,x:150,y:460,p:700,art:`${rect(0,0,1000,1400,d.accent)}${d.photo?`<image x="0" y="0" width="1000" height="1400" href="${d.photo}" preserveAspectRatio="xMidYMid slice"/>`:`<rect width="1000" height="1400" fill="url(#photo-mat)"/>${circle(800,240,380,'#00000022')}${circle(120,1350,620,'#ffffff22')}`}${rect(0,1200,1000,200,d.accent)}${text(d.title,500,1285,900,62,ink)}${text(d.subtitle,500,1345,880,34,ink,400)}`};
    case 'photo-card':return {w:1000,h:1190,x:190,y:510,p:620,art:`${rect(0,0,1000,1190,d.accent,30)}${rect(35,35,930,410,'#e8ece8',16)}${d.photo?`<image x="35" y="35" width="930" height="410" href="${d.photo}" preserveAspectRatio="xMidYMid slice" clip-path="url(#photo-mask)"/>`:`<rect x="35" y="35" width="930" height="410" fill="url(#photo-mat)" rx="16"/>${circle(780,180,140,'#ffffff22')}`}${text(d.title,500,483,880,49,ink)}${text(d.subtitle,500,1163,880,29,ink,400)}`};
    default:return {w:1000,h:1000,x:0,y:0,p:1000,art:''};
  }
}
export function logoBox(matrix) {
  const n=matrix.size;let max=Math.floor(n*.17);if(max%2===0)max--;
  for(let w=Math.max(3,max);w>=3;w-=2){
    const center=Math.floor((n-w)/2);const radius=Math.max(3,Math.floor(n*.18));const positions=[];
    for(let y=Math.max(8,center-radius);y<=Math.min(n-w-8,center+radius);y++)for(let x=Math.max(8,center-radius);x<=Math.min(n-w-8,center+radius);x++)positions.push({x,y,w,d:(x-center)**2+(y-center)**2});
    positions.sort((a,b)=>a.d-b.d);
    for(const p of positions){let ok=true;for(let y=p.y;y<p.y+w;y++)for(let x=p.x;x<p.x+w;x++)if(matrix.isReserved(y,x))ok=false;if(ok)return p;}
  }
  return null;
}
export function renderDesign(slug,input) {
  const design=normalizeDesign(input);const url=publicLink(slug);const ecc=correction(design);
  const qr=QRCode.create(url,{errorCorrectionLevel:ecc});const m=qr.modules,n=m.size;
  const l=layout(design);const q=4;const unit=l.p/(n+q*2);const startX=l.x+q*unit,startY=l.y+q*unit;
  const box=design.logo?logoBox(m):null;if(design.logo&&!box)throw Error('There is no safe space for a logo without covering QR function patterns. Use a photo frame instead.');
  let qrArt=rect(l.x,l.y,l.p,l.p,design.background);const fg=design.foreground;
  // Keep finder, separator, timing, alignment, format and version function modules exactly square.
  // Style only data modules; use a joined, non-gapped square path to prevent hairline seams.
  let path='';const decorations=[];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(!m.get(y,x))continue;
    if(box&&x>=box.x&&x<box.x+box.w&&y>=box.y&&y<box.y+box.w)continue;
    const left=startX+x*unit,top=startY+y*unit;
    if(m.isReserved(y,x)||design.shape==='square')path+=`M${num(left)} ${num(top)}h${num(unit+.005)}v${num(unit+.005)}h-${num(unit+.005)}z`;
    else if(design.shape==='rounded')decorations.push(rect(left,top,unit,unit,fg,unit*.23));
    else if(design.shape==='dot')decorations.push(circle(left+unit/2,top+unit/2,unit*.48,fg));
    else decorations.push(`<path d="M${num(left+unit/2)} ${num(top)}l${num(unit/2)} ${num(unit/2)}-${num(unit/2)} ${num(unit/2)}-${num(unit/2)} -${num(unit/2)}z" fill="${fg}"/>`);
  }
  qrArt+=`<path fill="${fg}" d="${path}"/>${decorations.join('')}`;
  if(box){const x=startX+box.x*unit,y=startY+box.y*unit,w=box.w*unit;qrArt+=rect(x,y,w,w,design.background);const pad=unit*.4;qrArt+=`<image x="${num(x+pad)}" y="${num(y+pad)}" width="${num(w-pad*2)}" height="${num(w-pad*2)}" href="${design.logo}" preserveAspectRatio="xMidYMid meet"/>`;}
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l.w} ${l.h}" width="${l.w}" height="${l.h}" role="img" aria-label="QR code for ${esc(slug)}"><title>${esc(url)}</title><defs><linearGradient id="photo-mat" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${design.accent}"/><stop offset="1" stop-color="#111d21"/></linearGradient><clipPath id="photo-mask"><rect x="35" y="35" width="930" height="410" rx="16"/></clipPath></defs>${l.art}${qrArt}</svg>`;
  const ratio=contrast(design.foreground,design.background);const minWidthIn=(0.5*l.w/unit/25.4);
  return {svg,design,url,ecc,modules:n,version:qr.version,quietZone:q,width:l.w,height:l.h,panelWidth:l.p,moduleUnits:unit,minWidthIn:Number(minWidthIn.toFixed(2)),contrast:Number(ratio.toFixed(1)),logoModules:box?.w||0};
}
