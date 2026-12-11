import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir,copyFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(root,'build/ui');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
const entries=['ui/engineBootstrap.js','ui/workbench.js','ui/workbench.css','node_modules/@xterm/xterm/css/xterm.css'];
const result=await build({absWorkingDir:root,entryPoints:entries,bundle:true,format:'esm',platform:'browser',target:['es2022'],splitting:true,outdir:out,entryNames:'[name]-[hash]',assetNames:'[name]-[hash]',metafile:true,write:true,legalComments:'none'});
const assets=[];
for(const f of Object.keys(result.metafile.outputs)){const p=path.join(root,f);const b=await readFile(p);assets.push({file:path.basename(f),bytes:b.length,sha256:createHash('sha256').update(b).digest('hex'),entryPoint:result.metafile.outputs[f].entryPoint??null});}
const py=path.join(root,'node_modules/pyodide');
for(const name of ['pyodide.js','pyodide.mjs','pyodide.asm.mjs','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json']){try{const src=path.join(py,name),dest=path.join(out,name);await copyFile(src,dest);const b=await readFile(dest);assets.push({file:name,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});}catch{}}
// The compiler is loaded only when a project needs linking or tests.
{const src=await readFile(path.join(root,'node_modules/typescript/lib/typescript.js'),'utf8');const small=Buffer.from((await transform(src,{minify:true,target:'es2022',legalComments:'none'})).code);await writeFile(path.join(out,'typescript.js'),small);assets.push({file:'typescript.js',bytes:small.length,sha256:createHash('sha256').update(small).digest('hex'),entryPoint:null});}
const html=await readFile(path.join(root,'ui/index.html'),'utf8');
const scripts=assets.filter(x=>['ui/engineBootstrap.js','ui/workbench.js'].includes(x.entryPoint) && x.file.endsWith('.js')).map(x=>`<script type="module" src="./${x.file}"></script>`).join('\n');
const css=assets.filter(x=>x.file.endsWith('.css'));
let clean=html.replace(/<script type="importmap">[\s\S]*?<\/script>/,'').replace(/<script type="module" src="\.\/engineBootstrap\.js"><\/script>\s*/,'').replace(/<script type="module" src="\.\/workbench\.js"><\/script>/,'');
clean=clean.replace(/<link rel="stylesheet" href="\.\/workbench\.css">/,'').replace(/<link rel="stylesheet" href="\.\.\/node_modules\/@xterm\/xterm\/css\/xterm\.css">/,'');
clean=clean.replace('</head>',`${css.map(x=>`<link rel="stylesheet" href="./${x.file}">`).join('\n')}\n</head>`).replace('</body>',`${scripts}\n</body>`);
await writeFile(path.join(out,'index.html'),clean);
const total=assets.reduce((n,a)=>n+a.bytes,0);
// Python is an optional download, not part of the app (decision D2), so the app and the pack are limited separately.
const pythonPackBytes=assets.filter(a=>/^(pyodide|python_stdlib)/.test(a.file)).reduce((n,a)=>n+a.bytes,0);const appBytes=total-pythonPackBytes;
const report={schemaVersion:2,budgetBytes:16*1024*1024,appBytes,pythonPackBytes,totalBytes:total,withinBudget:appBytes<=16*1024*1024&&pythonPackBytes<=16*1024*1024,assets};
await writeFile(path.join(out,'size-report.json'),JSON.stringify(report,null,2)+'\n');
if(!report.withinBudget)throw new Error(`UI bundle exceeds its budget: app ${appBytes}, Python pack ${pythonPackBytes}`);
console.log(JSON.stringify(report));
