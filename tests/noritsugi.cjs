const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const url=process.env.TEST_URL||'http://127.0.0.1:8014';

// 正解カードの位置（0=左, 1=右）を、出題中の区間データから求める
async function correctSide(page){
  return page.evaluate(()=>{
    const N=window.NORITSUGI,route=document.getElementById('qRoute').textContent.replace(/駅/g,'').split('→');
    const e=N.EDGES.find(x=>(x[0]===route[0]&&x[1]===route[1])||(x[1]===route[0]&&x[0]===route[1]));
    const okName=N.LN[e[2]].n.split('（')[0];
    return document.querySelector('#card0 .lname').textContent===okName?0:1;
  });
}
async function waitForQuestion(page){
  await page.waitForFunction(()=>!document.getElementById('legOverlay').classList.contains('show')&&!document.getElementById('card0').disabled&&!document.getElementById('gameScreen').classList.contains('hidden'));
}
async function start(page){
  await page.goto(url+'/noritsugi.html');
  await page.click('#startBtn');
  await page.waitForSelector('#legOverlay.show');
  await page.click('#legOverlay');
  await waitForQuestion(page);
}

test('東京乗り継ぎモード',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    await t.test('home has a card that opens the mode',async()=>{
      const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      await page.click('.noritsugi-start');
      await page.waitForURL(/noritsugi\.html(\?go=1)?$/);
      assert.equal(await page.title(),'乗り換えRUSH 東京乗り継ぎモード');
      // トップの「出発進行！」からはスタート画面を飛ばしてすぐ1問目へ
      await page.waitForSelector('#legOverlay.show');
      assert.equal(await page.locator('#startScreen').isVisible(),false);
      assert.deepEqual(errors,[]);
      await page.close();
    });

    await t.test('top page leads with the mode; other modes are secondary',async()=>{
      const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      const start=await page.locator('.noritsugi-start').boundingBox();
      assert(start.y+start.height<=844,'start button is above the fold on a phone');
      assert.equal(await page.locator('.tp-mode-btn').count(),3);
      assert.equal(await page.locator('#tpDiff').isVisible(),false);
      await page.click('.tp-mode-normal .tp-mode-btn');
      assert.equal(await page.locator('#tpDiff .mode-btn').count(),3);
      assert.equal(await page.locator('#tpDiff').isVisible(),true);
      await page.evaluate(()=>localStorage.setItem('noritsugiBest','7'));await page.reload();
      assert.equal(await page.locator('#homeNoriBest').textContent(),'7駅');
      await page.click('#tpDiff .mode-btn.beginner').catch(async()=>{await page.click('.tp-mode-normal .tp-mode-btn');await page.click('#tpDiff .mode-btn.beginner')});
      await page.waitForSelector('#game.active');
      assert.deepEqual(errors,[]);
      await page.close();
    });

    await t.test('route data is consistent, connected and every station has an illustration',async()=>{
      const page=await browser.newPage();await page.goto(url+'/noritsugi.html');
      const r=await page.evaluate(()=>{
        const {EDGES,LN,STN}=window.NORITSUGI,bad=[],adj={};
        for(const e of EDGES){
          const [a,b,ok,okMin,ng,ngMin]=e;
          if(!STN[a]||!STN[b])bad.push('station '+a+'-'+b);
          if(!window.ICONS[a]||!window.ICONS[b])bad.push('icon '+a+'-'+b);
          if(!LN[ok]||!LN[ng])bad.push('line '+ok+'/'+ng);
          if(ok===ng)bad.push('same line '+a+'-'+b);
          if(ngMin!==null&&!(ngMin>okMin))bad.push('not slower '+a+'-'+b);
          if(/歩/.test(LN[ng]?.n||''))bad.push('walk '+a+'-'+b);
          (adj[a]=adj[a]||[]).push(b);(adj[b]=adj[b]||[]).push(a);
        }
        const seen=new Set(['新宿']),stack=['新宿'];
        while(stack.length)for(const n of adj[stack.pop()]||[])if(!seen.has(n)){seen.add(n);stack.push(n)}
        return {bad,stations:Object.keys(adj).length,reached:seen.size};
      });
      assert.deepEqual(r.bad,[]);
      assert.equal(r.reached,r.stations);
      await page.close();
    });

    await t.test('the station card shows only before the first question',async()=>{
      const page=await browser.newPage();await start(page);
      await page.click('#card'+await correctSide(page));
      await waitForQuestion(page);
      assert.equal(await page.isVisible('#legOverlay'),false);
      await page.close();
    });

    await t.test('a wrong answer costs 5 seconds and keeps the station count',async()=>{
      const page=await browser.newPage();await start(page);
      await page.click('#card'+await correctSide(page));
      await waitForQuestion(page);
      const side=await correctSide(page);
      const before=await page.evaluate(()=>parseFloat(document.getElementById('clock').textContent));
      await page.click('#card'+(1-side));
      await waitForQuestion(page);
      const after=await page.evaluate(()=>({t:parseFloat(document.getElementById('clock').textContent),n:document.querySelector('.streak .lbl b').textContent}));
      assert.equal(after.n,'1');
      assert(before-after.t>=4.9&&before-after.t<=5.8,`clock ${before} -> ${after.t}`);
      await page.close();
    });

    await t.test('ten correct stations clear the mode',async()=>{
      const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await start(page);
      for(let i=0;i<10;i++){
        await page.click('#card'+await correctSide(page));
        if(i<9)await waitForQuestion(page);
      }
      await page.waitForSelector('#resultScreen:not(.hidden)');
      assert.equal(await page.textContent('#resTitle'),'10駅制覇！ クリア');
      assert.equal(await page.textContent('#statLeft'),'10');
      assert.deepEqual(errors,[]);
      await page.close();
    });
  }finally{await browser.close()}
});
