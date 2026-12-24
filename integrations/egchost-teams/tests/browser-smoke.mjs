import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(),'eg-teams-browser-'));
const classes = { '.html':'text/html', '.css':'text/css', '.mjs':'text/javascript', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.json':'application/json' };
const server = createServer(async (req,res)=>{
  const reqPath = new URL(req.url,'http://localhost').pathname;
  const path = resolve(base,`.${reqPath}`);
  if(!path.startsWith(resolve(base)+sep)||!classes[extname(path)]) {res.writeHead(404).end();return;}
  try {res.writeHead(200,{'content-type':classes[extname(path)]}).end(await readFile(path));} catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const fixtureUrl = `http://127.0.0.1:${server.address().port}/tests/browser-fixture.html`;
const chrome = spawn(process.env.CHROME_BIN || 'google-chrome-stable',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--remote-debugging-port=0',`--user-data-dir=${temp}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
let ws;
try {
  let port;
  for(let i=0;i<120&&!port;i++){try{port=(await readFile(join(temp,'DevToolsActivePort'),'utf8')).split('\n')[0];}catch{await pause(50);}}
  assert.ok(port,'Chrome did not boot');
  const [target]=(await fetch(`http://127.0.0.1:${port}/json/list`).then(x=>x.json())).filter(x=>x.type==='page');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let n=0;
  const pending=new Map(), exceptions=[];
  ws.onmessage=({data})=>{const msg=JSON.parse(data);if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails.text);const p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);if(msg.error)p.reject(msg.error);else p.resolve(msg.result);};
  const c=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  const js=async expression=>{const r=await c('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async (expression)=>{for(let i=0;i<65;i++){if(await js(expression))return;await pause(40);}throw Error(`Condition not met: ${expression}`);};
  const button=async name=>{const s=`[data-action="${name}"]`;await wait(`!!document.querySelector(${JSON.stringify(s)}) && !document.querySelector(${JSON.stringify(s)}).disabled`);assert.equal(await js(`(()=>{const e=document.querySelector(${JSON.stringify(s)});e.click();return true})()`),true);};
  const edit=async(selector,value)=>js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));return e.value})()`);
  const stage=async i=>wait(`document.querySelector('.eg-steps li[aria-current=step]') === document.querySelectorAll('.eg-steps li')[${i}]`);
  const out=process.env.TEAMS_BROWSER_OUT;
  if(out) await mkdir(out,{recursive:true});
  const capture=async name=>{
    await js('document.fonts.ready.then(()=>true)');
    assert.equal(await js('document.documentElement.scrollWidth'),await js('document.documentElement.clientWidth'),name);
    if(!out)return;
    const m=await c('Page.getLayoutMetrics'); const {width,height}=m.cssContentSize;
    await c('Emulation.setDeviceMetricsOverride',{width,height:Math.max(height,900),deviceScaleFactor:1,mobile:false});
    await js('window.scrollTo(0,0);new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const image=await c('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await c('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await writeFile(join(out,`${name}.png`),Buffer.from(image.data,'base64'));
  };
  await c('Runtime.enable');await c('Page.enable');
  for (const [width,theme,route] of [[390,'light','ready'],[320,'dark','custom'],[1280,'dark','empty']]) {
    await c('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await c('Page.navigate',{url:`${fixtureUrl}?theme=${theme}&case=${route}`});
    await stage(0);await capture(`${width}-${theme}-1-activity`);
    if(route==='empty') {await button('skip');await stage(3);}
    else {
      await button('activity:hosting');await button('next');await stage(1);await capture(`${width}-${theme}-2-goal`);
      await button('goal:support');await button('next');await stage(2);
      if (route==='ready') {await button('browse');await wait('document.querySelectorAll(".eg-template").length===8');await capture(`${width}-${theme}-3-catalog`);await button('template:helpdesk');}
      else {await button('mode:custom');await wait('!!document.querySelector("[data-role=\\"0\\"]")');await edit('[data-role="0"]','مسؤول الدعم');}
      await button('next');await stage(3);
    }
    await edit('[data-name]','مساحة اختبار');await button('save');
    await wait('document.querySelector(".eg-error").textContent.includes("اتحفظت")');
    await js('window.resumeFixture().then(()=>true)');await stage(3);
    assert.equal(await js('document.querySelector("[data-name]").value'),'مساحة اختبار');
    await capture(`${width}-${theme}-4-${route}`);
    await button('confirm');await wait('!!window.fixtureWorkspace');
    assert.equal(await js('window.fixtureWorkspace.name'),'مساحة اختبار');
    assert.equal(await js('window.fixtureWorkspace.project?.tasks.length || 0'),route==='ready'?3:0);
    assert.equal(await js('window.fixtureWorkspace.notes.length'),route==='ready'?3:route==='custom'?1:0);
    console.log(`${width}px ${theme}: ${route}, persisted resume, confirmed locally`);
  }
  assert.deepEqual(exceptions,[]);
} finally {
  ws?.close();chrome.kill();server.close();await rm(temp,{recursive:true,force:true,maxRetries:3});
}
