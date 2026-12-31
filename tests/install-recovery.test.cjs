const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');

test('Windows setup, safe reinstall, interrupted registration and removal use isolated fixtures', {skip:process.platform!=='win32'},t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codexoshi-setup-'));
  t.after(()=>{
    assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));
    assert.match(path.basename(root),/^codexoshi-setup-[a-z0-9]+$/i);
    fs.rmSync(root,{force:true,recursive:true});
  });
  const env={...process.env,USERPROFILE:path.join(root,'用户 home'),CODEX_HOME:path.join(root,'自定义 data'),
    APPDATA:path.join(root,'appdata'),LOCALAPPDATA:path.join(root,'local'),TEMP:root,TMP:root,
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(root,'gitconfig'),GIT_ALLOW_PROTOCOL:'file'};
  const run=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
    '-File',path.join(__dirname,'install-recovery.ps1'),'-Root',root],{cwd:root,env,encoding:'utf8',windowsHide:true,timeout:180000});
  assert.equal(run.status,0,[run.error?.message,run.stdout,run.stderr].filter(Boolean).join('\n'));
  assert.match(run.stdout,/isolated install tests passed/);
});
