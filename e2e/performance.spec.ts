// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from "./fixture";

test("sidebar renders a saved quote in under 100 ms on first open", async ({
  article,
}) => {
  await article.locator("p").first().selectText();
  await article.getByRole("button", { name:'Green', exact: true }).click();
  await expect(article.getByText("Saved")).toBeVisible();
  await article.evaluate(() => {
    window.addEventListener(
      "keydown",
      function start(event) {
        if (!event.altKey || event.code !== "KeyS") return;
        performance.mark("shortcut");
        removeEventListener("keydown", start, true);
      },
      true,
    );
  });
  await article.keyboard.press("Alt+s");
  const cdp=await article.context().browser()!.newBrowserCDPSession();
  const target=async()=>(await cdp.send('Target.getTargets',{filter:[{}]})).targetInfos.find(t=>t.type==='page'&&t.url.endsWith('/sidebar.html'));
  await expect.poll(target).toBeTruthy();
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:(await target())!.targetId,flatten:false});
  const paintPromise=new Promise<number>((resolve,reject)=>{
    cdp.on('Target.receivedMessageFromTarget',event=>{
      if(event.sessionId!==sessionId)return;
      const reply=JSON.parse(event.message);
      if(reply.id!==1)return;
      const result=reply.result?.result?.value;
      if(!result?.text?.includes('moss holds water')||!result.paint)reject(Error('Native saved passage did not paint.'));
      else resolve(result.paint);
    })
  });
  await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({
    id:1,method:'Runtime.evaluate',params:{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>{
      function check(){
        const passage=document.querySelector('blockquote');
        const paint=performance.getEntriesByName('first-contentful-paint')[0];
        if(passage&&paint)resolve({text:passage.textContent,paint:performance.timeOrigin+paint.startTime});
        else setTimeout(check,10);
      } check();
    })`}
  })});
  const start = await article.evaluate(
    () =>
      performance.timeOrigin +
      performance.getEntriesByName("shortcut")[0]!.startTime,
  );
  const paint=await paintPromise;
  await cdp.detach();
  const ms = paint - start;
  console.log("Shortcut to first sidebar content", ms, "ms");
  expect(ms).toBeGreaterThan(0);
  expect(ms).toBeLessThan(100);
});
