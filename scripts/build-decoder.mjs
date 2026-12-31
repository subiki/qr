import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
const require=createRequire(import.meta.url);
const file=require.resolve('jsqr');
const license=await readFile(join(dirname(file),'../LICENSE'),'utf8');
const code=await readFile(file,'utf8');
await mkdir('src/generated',{recursive:true});
await writeFile('src/generated/decoder.js','// Generated local jsQR browser distribution; see bundled license.\nexport default '+JSON.stringify('/*\n'+license+'\n*/\n'+code)+';\n');
