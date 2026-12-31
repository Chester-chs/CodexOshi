const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

test('runtime updates prefer the bundled Node installation without a system Node',async t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'codi-portable-node-'));
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}));
  const node=path.join(data,'node-runtime','node.exe');
  const npm=path.join(data,'node-runtime','node_modules','npm','bin','npm-cli.js');
  fs.mkdirSync(path.dirname(npm),{recursive:true});
  fs.writeFileSync(node,'fixture');
  fs.writeFileSync(npm,'fixture');
  const {findInstallNode}=require('../runtime/update-service.cjs');
  const found=await findInstallNode(data,async()=>{throw Error('where.exe must not be needed');});
  assert.equal(found,node);
});

test('runtime repair installs the locked Electron dev dependency even with production npm defaults',async t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'oshi-production-'));
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}));
  const appRoot=path.join(data,'app'),jobDir=path.join(data,'job');
  const node=path.join(data,'node-runtime','node.exe');
  const npm=path.join(path.dirname(node),'node_modules','npm','bin','npm-cli.js');
  for(const folder of [appRoot,jobDir,path.dirname(npm)])fs.mkdirSync(folder,{recursive:true});
  for(const file of [node,npm])fs.writeFileSync(file,'fixture');
  for(const file of ['package.json','package-lock.json'])fs.copyFileSync(path.resolve(__dirname,'..',file),path.join(appRoot,file));
  const {prepareRuntime}=require('../runtime/update-service.cjs');
  let installed=false;
  const runtime=await prepareRuntime({data,appRoot,jobDir,execute:async(bin,args)=>{
    assert.equal(bin,node);
    if(args[0]==='-p')return {stdout:'24'};
    if(args[0]===npm){
      assert.ok(args.includes('ci')&&args.includes('--include=dev')&&args.includes('--ignore-scripts'));
      installed=true;return;
    }
    assert.ok(installed);
    assert.equal(args[0],path.join(jobDir,'runtime','node_modules','electron','install.js'));
    const dist=path.join(path.dirname(args[0]),'dist');
    fs.mkdirSync(dist,{recursive:true});fs.writeFileSync(path.join(dist,'electron.exe'),'fixture');
  }});
  assert.equal(runtime,path.join(jobDir,'runtime'));
});
