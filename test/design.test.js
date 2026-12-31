import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import jsQR from 'jsqr';
import zxing from '@zxing/library';
const {RGBLuminanceSource,BinaryBitmap,HybridBinarizer,QRCodeReader}=zxing;
import QRCode from 'qrcode';
import {DEFAULT_DESIGN, normalizeDesign, renderDesign, correction, logoBox} from '../src/design.js';
import {publicLink} from '../src/health.js';
const logo='data:image/png;base64,'+(await sharp(Buffer.from('<svg width="120" height="120" xmlns="http://www.w3.org/2000/svg"><rect width="120" height="120" rx="20" fill="#245f51"/><circle cx="60" cy="60" r="31" fill="#fff"/><path d="M40 60l14 14 28-29" stroke="#245f51" fill="none" stroke-width="9"/></svg>')).png().toBuffer()).toString('base64');
const photo='data:image/jpeg;base64,'+(await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g"><stop stop-color="#101419"/><stop offset="1" stop-color="#dfb17a"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="300" cy="180" r="180" fill="#eaeaef"/><path d="M0 600L360 230L800 600z" fill="#2b4c43"/><path d="M0 300L800 500" stroke="#fff" stroke-width="12"/></svg>')).jpeg().toBuffer()).toString('base64');
async function decode(r,width,{degraded=false}={}) {
  let pipeline=sharp(Buffer.from(r.svg)).resize({width}).flatten({background:'#fff'});
  if(degraded) pipeline=sharp(await pipeline.blur(.55).jpeg({quality:55}).toBuffer());
  const {data,info}=await pipeline.ensureAlpha().raw().toBuffer({resolveWithObject:true});
  return jsQR(new Uint8ClampedArray(data),info.width,info.height,{inversionAttempts:'dontInvert'})?.data;
}
const styles=[
  ['classic',{}],['soft',{shape:'rounded',foreground:'#173b34',background:'#fafbf7'}],['dot',{shape:'dot',foreground:'#153b34',background:'#f9fcfa'}],['diamond',{shape:'diamond'}],['round frame',{template:'frame',shape:'rounded'}],['circle',{template:'circle',shape:'rounded'}],['ticket+logo',{template:'ticket',logo}],['photo card+logo',{template:'photo-card',photo,shape:'rounded',logo}],['poster',{template:'photo',photo}],
];
test('styles decode to the exact permanent URL across short and long identifiers at 300 and 600 pixels',async()=>{
  for(const slug of ['dogs','4bs','a'.repeat(64)])for(const [name,style] of styles){const r=renderDesign(slug,{...DEFAULT_DESIGN,...style});assert.equal(r.quietZone,4);for(const width of [300,600])assert.equal(await decode(r,width),publicLink(slug),name+' '+slug.length+' chars at '+width+'px');}
});
test('representative sticker layouts tolerate mild blur and JPEG compression',async()=>{for(const [name,style] of styles.filter(([name])=>name!=='diamond')){const r=renderDesign('fremont',{...DEFAULT_DESIGN,...style});assert.equal(await decode(r,400,{degraded:true}),r.url,name);}});
test('logo cover never crosses protected QR function patterns, including central alignment',()=>{for(const slug of ['dogs','a'.repeat(64)]){const qr=QRCode.create(publicLink(slug),{errorCorrectionLevel:'H'});const box=logoBox(qr.modules);assert.ok(box);assert.ok(box.w<=qr.modules.size*.17);for(let y=box.y;y<box.y+box.w;y++)for(let x=box.x;x<box.x+box.w;x++)assert.equal(Boolean(qr.modules.isReserved(y,x)),false);}});
test('constraints reject weak contrast, raw SVG images, invalid colors and inappropriate correction',()=>{for(const invalid of [{foreground:'#ffffff'},{foreground:'#888888'},{background:'#111111'},{accent:'url(javascript:alert(1))'},{logo:'data:image/svg+xml;base64,PHN2Zz4='},{photo:'https://example.com/photo.jpg'},{title:'x'.repeat(33)}])assert.throws(()=>normalizeDesign({...DEFAULT_DESIGN,...invalid}));assert.equal(correction(normalizeDesign({...DEFAULT_DESIGN,logo,ecc:'M'})),'H');assert.equal(correction(normalizeDesign({...DEFAULT_DESIGN,shape:'dot',ecc:'M'})),'Q');assert.equal(correction(normalizeDesign({...DEFAULT_DESIGN,ecc:'H'})),'H');});
test('captions are escaped, printed size accounts for the whole sticker, photo panels are opaque',()=>{const r=renderDesign('dogs',{...DEFAULT_DESIGN,template:'photo',photo,title:'<Scan & see>'});assert.match(r.svg,/&lt;Scan &amp; see&gt;/);assert.doesNotMatch(r.svg,/<Scan & see>/);assert.match(r.svg,/<rect x="150" y="460" width="700" height="700" fill="#ffffff"/);assert.ok(r.minWidthIn>renderDesign('dogs',DEFAULT_DESIGN).minWidthIn);});

test('independent ZXing decoder recognizes all nine short-alias styles at 300 and 600 pixels',async()=>{
  for(const slug of ['dogs'])for(const [name,style] of styles)for(const width of [300,600]){
    const r=renderDesign(slug,{...DEFAULT_DESIGN,...style});
    const {data,info}=await sharp(Buffer.from(r.svg)).resize({width}).flatten({background:'#fff'}).greyscale().raw().toBuffer({resolveWithObject:true});
    const reader=new QRCodeReader();
    const result=reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(new Uint8ClampedArray(data),info.width,info.height))));
    assert.equal(result.getText(),r.url,name+' '+slug.length+' chars at '+width+'px');
  }
});
