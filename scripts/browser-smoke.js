'use strict';
// Optional integration test: needs Playwright and Chromium installed in the test runner.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const server=require('./local-server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{
 const pages=await Promise.all([browser.newPage(),browser.newPage()]);const errors=[];
 for(const page of pages){page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.TankEngine&&window.TankSession&&window.CAMPAIGN);}
 const [host,guest]=pages;
 await host.locator('#name').fill('Alpha Test');await guest.locator('#name').fill('Bravo Test');
 await host.locator('#host').click();await host.waitForFunction(()=>/^[A-Z2-9]{6}$/.test(document.querySelector('#lobbyCode').textContent.trim()));
 const code=(await host.locator('#lobbyCode').innerText()).trim();await guest.locator('#code').fill(code);await guest.locator('#join').click();
 await guest.waitForFunction(()=>document.querySelector('#lobbyPlayers').innerText.includes('Alpha Test'));
 await host.waitForFunction(()=>document.querySelector('#lobbyPlayers').innerText.includes('Bravo Test'));
 console.log('Both separate browsers joined private lobby '+code);
 console.log('Host roster: '+(await host.locator('#lobbyPlayers').innerText()).slice(0,300));
 console.log('Guest roster: '+(await guest.locator('#lobbyPlayers').innerText()).slice(0,300));
 assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
