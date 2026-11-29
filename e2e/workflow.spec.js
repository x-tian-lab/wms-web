import {test,expect} from '@playwright/test';
const password=process.env.E2E_PASSWORD;
test.describe.configure({mode:'serial'});
async function login(page,username,navigate=true){if(navigate)await page.goto('/');await page.getByLabel('用户名',{exact:true}).fill(username);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录工作台'}).click();await expect(page.getByRole('button',{name:'退出登录'})).toBeVisible();}
async function logout(page){await page.getByRole('button',{name:'退出登录'}).click();await expect(page.getByRole('button',{name:'登录工作台'})).toBeVisible();}

test('operator creates/submits, auditor approves, inventory and dashboard agree',async({page})=>{
 await login(page,'e2e-operator');await page.getByRole('button',{name:'业务单据',exact:true}).click();
 await page.getByRole('button',{name:'新建草稿',exact:true}).click();const dialog=page.locator('form.dialog.wide');
 await dialog.getByRole('combobox',{name:'仓库',exact:true}).selectOption({label:'自动化主仓'});
 await dialog.getByRole('combobox',{name:'供应商',exact:true}).selectOption({label:'自动化供应商'});
 await dialog.getByRole('combobox',{name:'商品',exact:true}).selectOption(process.env.E2E_PRODUCT);
 await dialog.getByRole('combobox',{name:'库位',exact:true}).selectOption(process.env.E2E_LOCATION);
 await dialog.getByLabel('数量',{exact:true}).fill('100');await dialog.getByRole('button',{name:'保存草稿',exact:true}).click();
 await expect(dialog).not.toBeVisible();let row=page.locator('tbody tr').filter({hasText:'DRAFT'}).first();await expect(row).toContainText('采购入库');await row.getByRole('button',{name:'提交',exact:true}).click();
 await expect(page.locator('tbody tr').first()).toContainText('SUBMITTED');await expect(page.getByRole('button',{name:'审核通过',exact:true})).toHaveCount(0);
 await logout(page);await login(page,'e2e-auditor');await page.getByRole('button',{name:'业务单据',exact:true}).click();await expect(page.getByRole('button',{name:'新建草稿',exact:true})).toHaveCount(0);
 await page.locator('tbody tr').filter({hasText:'SUBMITTED'}).first().getByRole('button',{name:'审核通过',exact:true}).click();await expect(page.locator('tbody tr').first()).toContainText('APPROVED');
 await page.getByRole('button',{name:'库存与流水',exact:true}).click();await expect(page.locator('tbody tr').first()).toContainText('100');
 await page.getByRole('button',{name:'总览',exact:true}).click();await expect(page.locator('tbody')).toContainText('100');await expect(page.getByRole('img',{name:'每日正向和负向库存流水趋势'})).toBeVisible();
 await page.screenshot({path:process.env.E2E_SCREENSHOT_PATH||'test-results/workflow.png',fullPage:true});
});

test('chat usage, interrupted network and account isolation',async({page})=>{
 await login(page,'e2e-operator');await page.getByRole('button',{name:'仓储 Agent',exact:true}).click();const input=page.getByPlaceholder('输入问题；草稿须人工审核后生效');
 await input.fill('当前库存有哪些？');await page.getByRole('button',{name:'发送',exact:true}).click();await expect(page.getByTestId('usage')).toContainText('模型 0 次');await expect(page.locator('.message.assistant')).toContainText('自动化商品');
 let intercepted;const received=new Promise(r=>intercepted=r);let release;const gate=new Promise(r=>release=r);
 await page.route('**/agent/conversations/*/chat',async route=>{intercepted();await gate;await route.abort('aborted').catch(()=>{});});
 await input.fill('库存列表');await page.getByRole('button',{name:'发送',exact:true}).click();await received;await page.getByRole('button',{name:'停止',exact:true}).click();release();
 await expect(page.getByText('已中断生成；已发生的工具操作请到业务单据页核对')).toBeVisible();await expect(input).toBeEnabled();await page.unroute('**/agent/conversations/*/chat');
 await logout(page);await login(page,'e2e-viewer');await page.getByRole('button',{name:'仓储 Agent',exact:true}).click();await expect(page.locator('.message')).toHaveCount(0);await expect(page.locator('.conversation-list .quiet')).toHaveCount(0);
 await page.reload();await expect(page.locator('.identity')).toContainText('e2e-viewer');await expect(page.locator('.message')).toHaveCount(0);
});

test('proposal fixture is confirmed through real backend without changing inventory',async({page})=>{
 await login(page,'e2e-operator');await page.getByRole('button',{name:'仓储 Agent',exact:true}).click();await page.getByRole('button',{name:'方案验收',exact:true}).click();const proposal=page.getByTestId('draft-proposal');
 await expect(proposal).toContainText('自动化商品');await proposal.getByRole('button',{name:'确认创建草稿',exact:true}).click();await expect(proposal.getByRole('button',{name:/已创建草稿/})).toBeDisabled();
 await page.getByRole('button',{name:'业务单据',exact:true}).click();await expect(page.locator('tbody tr').first()).toContainText('DRAFT');await page.getByRole('button',{name:'库存与流水',exact:true}).click();await expect(page.locator('tbody tr').first()).toContainText('100');
});

test('late events from a previous account cannot enter the next account workspace',async({page})=>{
 await page.addInitScript(()=>{
  const original=window.fetch.bind(window);
  window.fetch=async(input,options)=>{
   if(String(input).includes('/chat')){
    const stream=new ReadableStream({start(controller){window.__emitLate=()=>{const event={type:'draft_proposal',proposal_id:'late-private-event',draft:{kind:'INBOUND',businessType:'OTHER',warehouseId:1,lines:[{productId:1,locationId:1,quantity:999}]}};controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));controller.close();};}});
    const getReader=stream.getReader.bind(stream);stream.getReader=()=>{const reader=getReader(),read=reader.read.bind(reader);reader.read=async()=>{const value=await read();if(!value.done)window.__oldChunkRead=true;return value;};return reader;};
    return new Response(stream,{headers:{'Content-Type':'text/event-stream'}});
   }
   return original(input,options);
  };
 });
 await login(page,'e2e-operator');await page.getByRole('button',{name:'仓储 Agent',exact:true}).click();await page.getByPlaceholder('输入问题；草稿须人工审核后生效').fill('库存');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>typeof window.__emitLate==='function');
 // Deliberately ignore AbortSignal in the mock transport, so identity checks must protect the UI.
 await logout(page);await login(page,'e2e-viewer',false);await page.getByRole('button',{name:'仓储 Agent',exact:true}).click();
 await page.evaluate(()=>window.__emitLate());await expect.poll(()=>page.evaluate(()=>window.__oldChunkRead)).toBe(true);await page.evaluate(()=>new Promise(requestAnimationFrame));
 await expect(page.getByTestId('draft-proposal')).toHaveCount(0);await expect(page.locator('.message')).toHaveCount(0);await expect(page.getByRole('button',{name:'发送',exact:true})).toBeVisible();
});
