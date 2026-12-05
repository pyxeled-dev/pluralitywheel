// Optional accounts, server sync, public profiles. Loaded after the main script.
(()=>{
const st=document.createElement('style');st.textContent=`
dialog.acc{background:var(--solid);color:var(--text);border:1px solid var(--line);border-radius:22px;padding:22px;width:min(380px,calc(100% - 32px))}
dialog.acc::backdrop{background:rgba(0,0,0,.35)}dialog.acc h2{margin:0 0 6px}
.acc .m{color:var(--muted);margin:6px 0 12px;font-size:14px}
.acc input[type=text],.acc input[type=password],.acc input[readonly]{width:100%;margin:0 0 10px;padding:10px 14px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:inherit;font:inherit}
.acc .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.acc .err{color:#c84f68;margin:0 0 8px;min-height:1.2em;font-size:14px}
.acc .chk{display:flex;gap:8px;align-items:center;font-weight:700}
.pubmsg{padding:120px 6vw;max-width:640px}.pubm{padding:0 6vw;color:var(--muted);font-weight:700}`;
document.head.append(st);
let me=null,timer=null;
const dirty=v=>{try{v?localStorage.setItem('sl-dirty','1'):localStorage.removeItem('sl-dirty')}catch(e){}};
const api=async(m,p,b)=>{const r=await fetch('/api'+p,{method:m,headers:b?{'content-type':'application/json'}:{},body:b?JSON.stringify(b):undefined});const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(d.error||'Request failed'),{status:r.status});return d};
const _save=save;
async function push(){if(!me)return;try{await api('PUT','/sync',{name:S.name,alters:S.alters});dirty(false)}catch(e){if(e.status===401){me=null;toast('Signed out. Log in again to sync.')}else toast(e.status===413?'Too much data to sync (images too large).':'Sync failed. Will retry on next save.')}}
save=function(){const ok=_save();if(ok&&me){dirty(true);clearTimeout(timer);timer=setTimeout(push,1200)}return ok};
async function pull(){const d=await api('GET','/sync');S.name=d.name||S.name;S.alters=d.alters;_save();route()}
async function afterAuth(){
  const d=await api('GET','/sync'),srv=d.alters.length||d.name,loc=S.alters.length;
  if(srv&&loc){if(confirm('This device and your account both have data.\n\nOK = use the account data (replaces this device)\nCancel = upload this device\'s data over the account'))await pull();else await push()}
  else if(srv)await pull();else await push();
}
// editor: per-member "hide from public profile"
const _ed=editor;
editor=function(){_ed();const l=$('f-front').closest('label');l.insertAdjacentHTML('afterend','<label class="chk"><input type="checkbox" id="f-hid" '+(draft.hidden?'checked':'')+'> Hide from public profile</label>');$('f-hid').onchange=e=>draft.hidden=e.target.checked};
// account dialog
const dlg=document.createElement('dialog');dlg.className='acc';document.body.append(dlg);
const link=()=>location.origin+'/#/u/'+me.username;
function panel(err=''){
  dlg.innerHTML=me?`<h2>@${esc(me.username)}</h2>
<label class="chk"><input type="checkbox" id="apub" ${me.is_public?'checked':''}> Public profile</label>
<p class="m">${me.is_public?'Anyone with this link can see your system and its members, except the ones you hide:':'Private. Only you can see your system.'}</p>${me.is_public?`<input readonly id="alink" value="${esc(link())}">`:''}
<p class="m">Hide single members from the public in their edit page.</p><p class="err">${esc(err)}</p>
<div class="row"><button id="asy">Sync now</button><button id="alo">Log out</button><button id="acl">Close</button></div>
<div class="row"><button class="danger" id="adel">Delete account</button></div>`
  :`<h2>Account</h2><p class="m">Optional. Without one, everything stays on this device.</p>
<input type="text" id="au" placeholder="username" autocomplete="username" autocapitalize="none"><input type="password" id="ap" placeholder="password (8+ characters)" autocomplete="current-password">
<p class="err">${esc(err)}</p><div class="row"><button class="primary" id="ali">Log in</button><button id="asu">Create account</button><button id="acl">Close</button></div>`;
  const g=id=>dlg.querySelector('#'+id),on=(id,f)=>g(id)&&(g(id).onclick=f);
  on('acl',()=>dlg.close());
  const auth=kind=>async()=>{try{me=await api('POST','/'+kind,{username:g('au').value,password:g('ap').value});await afterAuth();panel()}catch(e){me=null;panel(e.message)}};
  on('ali',auth('login'));on('asu',auth('signup'));
  on('alo',async()=>{try{await api('POST','/logout')}catch(e){}me=null;dirty(false);panel()});
  on('asy',async()=>{await push();toast('Synced')});
  on('adel',async()=>{if(!confirm('Delete your account and all synced data? Data on this device stays.'))return;try{await api('DELETE','/me');me=null;dirty(false);panel()}catch(e){panel(e.message)}});
  if(g('apub'))g('apub').onchange=async e=>{try{await push();me.is_public=(await api('POST','/public',{is_public:e.target.checked})).is_public}catch(x){}panel()};
  if(g('alink'))g('alink').onclick=e=>e.target.select();
}
const ab=document.createElement('button');ab.id='acc';ab.textContent='Account';
document.querySelector('.pop').prepend(ab);
ab.onclick=()=>{ab.closest('details').open=false;panel();dlg.showModal()};
// public profile pages: #/u/name and #/u/name/memberId
async function pub(){
  const bar=document.querySelector('.bar'),m=/^#\/u\/([A-Za-z0-9_-]+)(?:\/([\w-]+))?$/.exec(location.hash);
  bar.style.display=m?'none':'';if(!m)return;
  const u=m[1];tint(null);
  try{
    const d=await api('GET','/u/'+u),A=d.alters.map(a=>({...a,images:a.images||[]})).sort((a,b)=>(a.name||'').localeCompare(b.name||'',undefined,{sensitivity:'base',numeric:true})),one=A.find(a=>a.id===m[2]);
    if(one){view(one);document.querySelector('.profile-actions')?.remove();document.querySelector('.acont').insertAdjacentHTML('afterbegin',`<p><a href="#/u/${esc(u)}">← All members</a></p>`)}
    else $('main').innerHTML=`<section class="members" style="padding-top:90px"><h2>${esc(d.name)}</h2><p class="pubm" style="padding:0">${A.length} member${A.length==1?'':'s'} · shared by @${esc(d.username)}</p><div class="cards">${A.map(a=>`<a class="card" href="#/u/${esc(u)}/${a.id}"><div class="box">${tileHTML(a)}</div><b>${esc(a.name||'Unnamed')}</b><small>${esc(a.pronouns)}</small></a>`).join('')}</div></section>`;
  }catch(e){$('main').innerHTML='<div class="pubmsg"><h1>Not found</h1><p>This profile does not exist or is private.</p><a href="#">Open the log</a></div>'}
  window.scrollTo(0,0);
}
addEventListener('hashchange',pub);pub();
// restore session on load
api('GET','/me').then(async d=>{me=d;let dr;try{dr=localStorage.getItem('sl-dirty')}catch(e){}if(dr)await push();else await pull()}).catch(()=>{});
})();
