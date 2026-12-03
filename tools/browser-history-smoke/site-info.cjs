'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { app, BrowserWindow, Menu, nativeImage } = require('electron');

const field = '[data-browser-address-field=toolbar]';
const display = '[data-browser-address-display]';
const icon = '[data-browser-site-info]';
const panel = '[data-browser-site-panel]';
const select = selector => 'document.querySelector('+JSON.stringify(selector)+')';
const number = win => Number(win.getMediaSourceId().split(':')[1]);

async function run({ main, origin, phase, directory, js, key, until, nativeClick, sendNativeClick,
  navigate, detach, guestAt, mark, metrics }) {
  const en = phase === 'site-en';
  let owner = main;
  let wc = main.webContents;
  const get = expression => js(wc,expression);
  const addon = require(path.join(directory,'window-click.node'));
  metrics.platform=process.platform+' '+process.arch+' / Electron '+process.versions.electron;
  const value = () => get(select(field)+'.value');
  const fieldState = () => get(`(()=>{const f=${select(field)};return {value:f.value,start:f.selectionStart,end:f.selectionEnd,focus:document.activeElement===f}})()`);
  const activeId = () => get("document.querySelector('.browser-tab-btn.active').dataset.workspaceTabId");
  const editable = () => get(select(field)+'===document.activeElement');
  const child = () => BrowserWindow.getAllWindows().find(win => !win.isDestroyed() && win.isVisible() &&
    /overlay\.html/.test(win.webContents.getURL()) && win.getParentWindow()===owner);
  function findPanel(view='home') {
    return until('visible site panel '+view,async()=>{
      const popup=child();
      if (popup && await js(popup.webContents,select(panel+'[data-browser-site-panel='+view+']')+'?.getClientRects().length').catch(()=>false)) return popup;
      return null;
    });
  }
  async function action(name,next) {
    const popup=child();
    assert.ok(popup,'active site overlay');
    await nativeClick(popup,'[data-site-action='+name+']');
    if (next) return findPanel(next);
    await until('site overlay closes',()=>!child());
  }
  async function photo(popup,label) {
    const dest=path.join(directory,phase+'-'+label+'.png');
    addon.capture(number(owner),popup ? number(popup) : 0,dest);
    await until('own window screenshot '+label,()=>{
      if(existsSync(dest+'.error')) throw Error(readFileSync(dest+'.error','utf8'));
      return existsSync(dest);
    });
    const target=popup??owner, box=popup?panel:field;
    const area=await js(target.webContents,`(()=>{const r=${select(box)}.getBoundingClientRect();
      return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const image=nativeImage.createFromPath(dest), size=image.getSize(), frame=owner.getBounds(), base=target.getContentBounds();
    const x=Math.max(0,area.x+base.x-frame.x-8), y=Math.max(0,area.y+base.y-frame.y-(popup?45:6));
    const w=Math.min(frame.width-x,area.width+16), h=Math.min(frame.height-y,area.height+(popup?61:12));
    const px=size.width/frame.width,py=size.height/frame.height;
    const crop=image.crop({x:Math.floor(x*px),y:Math.floor(y*py),width:Math.floor(w*px),height:Math.floor(h*py)});
    writeFileSync(dest.replace('.png','-detail.png'),crop.toPNG());
  }
  async function openPanel() {
    const anchor=await get(`(()=>{const r=${select(icon)}.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
    await nativeClick(owner,icon);
    const popup=await findPanel();
    const geometry=await js(popup.webContents,`(()=>{const r=${select(panel)}.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
    const frame=popup.getContentBounds(), parent=owner.getContentBounds();
    const x=frame.x-parent.x+geometry.x,y=frame.y-parent.y+geometry.y;
    assert.ok(geometry.w>160 && x<=anchor.x+anchor.w+10 && x+geometry.w>=anchor.x);
    assert.ok(y>=anchor.y+anchor.h-1 && y-anchor.y-anchor.h<28,'panel anchored below site icon, offset '+(y-anchor.y-anchor.h));
    return popup;
  }
  async function security() {
    const id=await activeId();
    return js(main.webContents,'window.electronEmbeddedBrowser.siteSecurity.read('+JSON.stringify(id)+')');
  }

  async function assertStatus(expected, origin) {
    const info=await until('verified state in address bar: '+expected,async()=>{
      const current=await security();
      metrics.lastSecurity={current,actualIcon:await get(select(icon)+'.dataset.browserSiteInfo')};
      return current?.status===expected && current.origin===origin && (expected!=='secure' || current.certificates[0]?.fingerprint256) &&
        await get(select(icon)+'.dataset.browserSiteInfo')===expected && current;
    });
    if (expected==='secure') {
      assert.ok(info.protocol && info.cipher && info.certificates[0]?.issuer);
      assert.match(info.certificates[0].fingerprint256.replaceAll(':',''),/^[0-9a-f]{64}$/i);
    }
    if(expected==='certificate-error') assert.match(info.error,/CERT_AUTHORITY_INVALID/);
    return info;
  }

  async function addressInteraction(url) {
    await until('current URL reaches address input',async()=> (await value()).includes(new URL(url).hostname.replace(/^www\./,'')));
    const visual=await get(`(()=>{const box=${select(display)},f=${select(field)},r=f.getBoundingClientRect(),css=getComputedStyle(f);
      const host=box?.querySelector('.browser-address-host'),tail=box?.querySelector('.browser-address-tail');
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font=css.font;
      const text=f.value;return {compact:box?.textContent,host:host?.textContent,tail:tail?.textContent,
        hostColor:host && getComputedStyle(host).color,tailColor:tail && getComputedStyle(tail).color,
        font:parseFloat(css.fontSize),x:r.x+parseFloat(css.paddingLeft)+ctx.measureText(text.slice(0,4)).width,
        y:r.y+r.height/2};})()`);
    metrics.address=visual;
    assert.ok(visual.host && visual.tail?.includes('?'), 'visible hostname and remaining query');
    assert.notEqual(visual.hostColor,visual.tailColor);
    assert.equal(visual.font,14);
    if (url.startsWith('https://www.')) assert.ok(!visual.compact.startsWith('https://') && !visual.compact.startsWith('www.'));
    await photo(null,'address-idle');
    sendNativeClick(owner,visual.x,visual.y);
    await until('first click selects entire visible URL',async()=>{
      const s=await fieldState();return s.focus && s.value===visual.compact && s.start===0 && s.end===s.value.length;
    });
    await photo(null,'address-selected');
    wc.copy();
    await until('first click full URL copied to isolated pasteboard',()=>addon.privateClipboard()===url);
    sendNativeClick(owner,visual.x,visual.y);
    const cursor=await until('second click expands URL and collapses selection',async()=>{
      const s=await fieldState();return s.focus && s.value===url && s.start===s.end && s.start>0 && s.start<s.value.length && s;
    });
    await photo(null,'address-expanded');
    const shift=url.indexOf(visual.compact);
    if (shift>=0) assert.ok(Math.abs(cursor.start-shift-4)<=2,'caret stays over the clicked characters after expanding');
    const stamp='fixture-paste-'+phase;
    addon.privateClipboard(stamp);
    wc.selectAll();wc.paste();
    await until('native paste into focused field',async()=>await value()===stamp);
    assert.equal((await fieldState()).focus,true);
    wc.selectAll();
    await until('native selection for edit menu',async()=>{const s=await fieldState();return s.start===0 && s.end===stamp.length});
    async function chooseEdit(label,complete) {
      const originalPopup=Menu.prototype.popup;
      let dismissed=false;
      Menu.prototype.popup=function(options) {
        this.once('menu-will-close',()=>{dismissed=true});
        return originalPopup.call(this,options);
      };
      try {
        addon.chooseMenu(label);
        addon.click(number(owner),visual.x,visual.y,true);
        await until('native '+label,complete);
        // AppKit finishes its dismissal animation after dispatching the command.
        await until('native edit menu closed',()=>dismissed);
        await new Promise(resolve=>setTimeout(resolve,120));
      } finally { Menu.prototype.popup=originalPopup; }
    }
    addon.privateClipboard('');
    await chooseEdit(en?'Copy':'复制',()=>addon.privateClipboard()===stamp);
    addon.privateClipboard(stamp+'-menu');
    wc.selectAll();
    await until('selection before menu paste',async()=>{const s=await fieldState();return s.start===0 && s.end===stamp.length});
    await chooseEdit(en?'Paste':'粘贴',async()=>await value()===stamp+'-menu');
    await key(wc,'Tab');
    await until('no-match Tab moves focus',async()=>!(await editable()));
    assert.equal(await get(select(icon)+'===null'),true,'draft has no stale site information button');
    const id=await activeId();
    await nativeClick(owner,'.browser-tab-btn:not(.active) .browser-tab-title');
    await until('workspace settings reselected',async()=>await activeId()!==id);
    await nativeClick(owner,'[data-workspace-tab-id='+JSON.stringify(id)+'] .browser-tab-title');
    await until('committed page URL restored after leaving draft',async()=>await activeId()===id && await get('!!'+select(icon)));
    await assertStatus(url.startsWith('https:')?'secure':'http',new URL(url).origin);
    metrics.address={...visual,caret:cursor.start};
    mark('compact address, full URL copy, second click caret, native paste/context menu and keyboard focus');
  }

  const flags=['ignore-certificate-errors','allow-insecure-localhost','ignore-certificate-errors-spki-list'];
  assert.deepEqual(flags.filter(name=>app.commandLine.hasSwitch(name)),[]);
  const local=origin+'/site-http?query=fixture#reference';
  await navigate(wc,local);
  const guest=await until('HTTP fixture guest',()=>guestAt('/site-http'));
  await until('HTTP control script ran',()=>js(guest,"document.documentElement.dataset.proof==='http:'"));
  if(en) {
    owner=await detach(wc,await activeId());wc=owner.webContents;owner.setSize(450,610);owner.focus();
    await until('narrow detached host',()=>get('innerWidth<=450'));
  }
  const httpInfo=await assertStatus('http',origin);
  const warningLayout=await get(`(()=>{const adjacent=${select(display)}?.getBoundingClientRect().left;
    const button=${select(icon)};return {buttonRight:button.getBoundingClientRect().right, textLeft:adjacent, label:button.textContent}})()`);
  assert.ok(warningLayout.label.trim() && warningLayout.textLeft>=warningLayout.buttonRight,'security warning overlaps URL: '+JSON.stringify(warningLayout));
  metrics.warningLayout=warningLayout;
  await guest.session.cookies.set({url:origin.replace('127.0.0.1','localhost'),name:'siteinfo_other_host',value:'fixture'});
  await guest.session.cookies.set({url:origin+'/elsewhere',path:'/elsewhere',name:'siteinfo_other_path',value:'fixture'});
  await js(guest,"document.cookie='siteinfo_fixture=retained; Path=/; SameSite=Lax'");
  const originalId=await activeId();
  let popup=await openPanel();
  metrics.http=httpInfo;
  assert.equal(await js(popup.webContents,select(panel)+'.dataset.connectionState'),'http');
  await photo(popup,'http');
  await action('connection','connection');
  await action('back','home');
  for(const view of ['cookies','settings','about']) {
    await action(view,view);
    assert.ok((await js(popup.webContents,select(panel)+'.innerText')).includes(origin));
    if(view==='cookies') await until('site cookie count received',()=>js(popup.webContents,`Array.from(document.querySelectorAll('dd'),el=>el.textContent).includes('1')`));
    await action('back','home');
  }
  await key(popup.webContents,'Escape');
  await until('Escape closes overlay',()=>!child());
  for(const view of ['cookies','settings']) {
    await openPanel();
    await action(view,view);
    await action(view==='cookies'?'open-cookies':'open-settings');
    await until('settings tab opened in originating window',async()=>String(await activeId()).startsWith('browser-internal:settings:'));
    if(view==='cookies') {
      const host=new URL(origin).host;
      const title=en?'Cookies for '+host:host+' 的 Cookie';
      await until('site cookie heading',()=>get("document.querySelector('.site-heading-text h1')?.textContent==="+JSON.stringify(title)));
      await nativeClick(owner,'.site-domain-toggle');
      await until('only cookies for this URL appear',()=>get("document.querySelector('.cookie-rows')?.innerText.includes('siteinfo_fixture')"));
      const rows=await get("document.querySelector('.cookie-rows').innerText");
      assert.ok(!rows.includes('siteinfo_other_host') && !rows.includes('siteinfo_other_path'));
      assert.equal(await get("document.querySelector('.site-clear')?.getClientRects().length || 0"),0);
      metrics.cookieHeading=title;
    }
    owner.focus();
    await until('settings owner regains keyboard focus',()=>owner.isFocused());
    await new Promise(resolve=>setTimeout(resolve,120));
    await nativeClick(owner,'[data-workspace-tab-id='+JSON.stringify(originalId)+'] .browser-tab-title');
    await until('original HTTP page restored',async()=>await activeId()===originalId);
  }
  mark('HTTP site information, real cookie count, four subpanels, settings actions, back and Escape');

  const secure='https://www.example.com/?fixture=site-info#reference';
  if(process.env.OMNIFLOW_SITE_PUBLIC_HTTPS==='1') {
    await navigate(wc,secure);
    await until('public HTTPS example page committed',async()=>guest.getURL()===secure && await js(guest,"document.title==='Example Domain'"),15000);
    metrics.trusted=await assertStatus('secure',new URL(secure).origin);
    await addressInteraction(secure);
    popup=await openPanel();
    await photo(popup,'trusted');
    await action('connection','connection');
    await action('certificate','certificate');
    assert.equal(await js(popup.webContents,select(panel)+'.dataset.connectionState'),'secure');
    metrics.trustedCertificateText=(await js(popup.webContents,select(panel)+'.innerText')).slice(0,1000);
    const renderedCertificate = await js(popup.webContents,"Array.from(document.querySelectorAll('dd'),el=>el.textContent)");
    assert.ok(renderedCertificate.includes(metrics.trusted.certificates[0].issuer));
    assert.ok(metrics.trustedCertificateText.includes(metrics.trusted.certificates[0].fingerprint256));
    await photo(popup,'certificate');
    await action('close');
    mark('ordinary trusted TLS navigation and read-only certificate details');
  } else {
    await addressInteraction(local);
  }
  const failures=[];
  const invalid=process.env.OMNIFLOW_SITE_TLS_ORIGIN+'/site-failed';
  guest.on('did-fail-load',(_event,code,description,url,mainFrame)=>{if(mainFrame && url===invalid)failures.push({code,description})});
  await navigate(wc,invalid);
  await until('real authority rejection',()=>failures.some(item=>item.code===-202 && item.description==='ERR_CERT_AUTHORITY_INVALID'));
  metrics.failed=await assertStatus('certificate-error',new URL(invalid).origin);
  popup=await openPanel();
  metrics.failure=failures[0];
  await action('connection','connection');
  assert.equal(await js(popup.webContents,select(panel)+'.dataset.connectionState'),'certificate-error');
  metrics.failedText=(await js(popup.webContents,select(panel)+'.innerText')).slice(0,900);
  assert.match(metrics.failedText,/CERT_AUTHORITY_INVALID/);
  await photo(popup,'rejected');
  const counts=(await (await fetch(origin+'/site-info-counts')).json()).data;
  assert.ok(counts.connections>0);assert.equal(counts.pages,0);assert.equal(counts.scripts,0);
  if(en) {
    owner.close();
    await until('closing detached owner disposes overlay',()=>popup.isDestroyed() || !popup.isVisible());
    assert.ok(!main.isDestroyed());
  } else {
    await action('close');
  }
  mark('untrusted self-signed TLS refused, no page execution, originating window and popup lifecycle');
}
module.exports={run};
