// Pages Function: /api/*  (needs a D1 binding named DB)
const J=(o,s=200,h={})=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json','cache-control':'no-store',...h}});
const enc=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function hashPw(pw,salt){const k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);return b64(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},k,256))}
async function newSession(env,uid){const t=hex(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').bind(await sha(t),uid,Date.now()+30*864e5).run();return `sl=${t}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`}
async function authed(req,env){const m=/(?:^|; )sl=([0-9a-f]{64})/.exec(req.headers.get('cookie')||'');if(!m)return null;return env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').bind(await sha(m[1]),Date.now()).first()}
// Everything stored is rebuilt from a whitelist, so a viewer's browser never receives unvalidated markup/CSS.
const T=(v,n)=>String(v??'').slice(0,n),IMG=/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+\/=]+$/,COL=/^#[0-9a-f]{6}$/i;
function clean(a){
  if(!a||!/^[\w-]{1,40}$/.test(a.id))return null;
  const img=v=>typeof v==='string'&&IMG.test(v)?v:'';
  return{id:a.id,name:T(a.name,80),pronouns:T(a.pronouns,60),desc:T(a.desc,5000),c1:COL.test(a.c1)?a.c1:'#a99bd0',c2:COL.test(a.c2)?a.c2:'#ece7f5',avatar:img(a.avatar),images:(Array.isArray(a.images)?a.images:[]).slice(0,30).map(img).filter(Boolean),front:!!a.front,hidden:!!a.hidden};
}
export async function onRequest({request:req,env,params}){
  const path='/'+[].concat(params.path||[]).join('/'),m=req.method;
  if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)return J({error:'Bad origin'},403);
  try{
    // Public profile: 404 for both "no such user" and "private", so private accounts can't be discovered.
    let r=/^\/u\/([A-Za-z0-9_-]{1,24})$/.exec(path);
    if(r&&m==='GET'){
      const u=await env.DB.prepare('SELECT id,username,sys_name,is_public FROM users WHERE username=?').bind(r[1].toLowerCase()).first();
      if(!u||!u.is_public)return J({error:'Not found'},404);
      const {results}=await env.DB.prepare('SELECT data FROM members WHERE user_id=? AND hidden=0').bind(u.id).all();
      return J({username:u.username,name:u.sys_name||'A system',alters:results.map(x=>{const a=JSON.parse(x.data);delete a.front;delete a.hidden;return a})});
    }
    if(path==='/signup'&&m==='POST'){
      const b=await req.json().catch(()=>({})),name=String(b.username||'').toLowerCase(),pw=String(b.password||'');
      if(!/^[a-z0-9_-]{3,24}$/.test(name)||pw.length<8||pw.length>200)return J({error:'Username: 3–24 letters, numbers, _ or -. Password: at least 8 characters.'},400);
      const salt=crypto.getRandomValues(new Uint8Array(16)),id=crypto.randomUUID();
      try{await env.DB.prepare('INSERT INTO users(id,username,salt,hash,created) VALUES(?,?,?,?,?)').bind(id,name,b64(salt),await hashPw(pw,salt),Date.now()).run()}catch(e){return J({error:'That username is taken.'},409)}
      return J({username:name,is_public:false},200,{'set-cookie':await newSession(env,id)});
    }
    if(path==='/login'&&m==='POST'){
      const b=await req.json().catch(()=>({})),u=await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(String(b.username||'').toLowerCase()).first();
      const h=await hashPw(String(b.password||'').slice(0,200),u?unb64(u.salt):new Uint8Array(16));
      if(!u||h!==u.hash)return J({error:'Wrong username or password.'},401);
      await env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()).run();
      return J({username:u.username,is_public:!!u.is_public},200,{'set-cookie':await newSession(env,u.id)});
    }
    const dead='sl=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
    if(path==='/logout'&&m==='POST'){
      const c=/(?:^|; )sl=([0-9a-f]{64})/.exec(req.headers.get('cookie')||'');
      if(c)await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(await sha(c[1])).run();
      return J({ok:true},200,{'set-cookie':dead});
    }
    const u=await authed(req,env);
    if(!u)return J({error:'Not signed in'},401);
    if(path==='/me'&&m==='GET')return J({username:u.username,is_public:!!u.is_public});
    if(path==='/me'&&m==='DELETE'){
      await env.DB.batch(['DELETE FROM members WHERE user_id=?','DELETE FROM sessions WHERE user_id=?','DELETE FROM users WHERE id=?'].map(q=>env.DB.prepare(q).bind(u.id)));
      return J({ok:true},200,{'set-cookie':dead});
    }
    if(path==='/public'&&m==='POST'){
      const b=await req.json().catch(()=>({}));
      await env.DB.prepare('UPDATE users SET is_public=? WHERE id=?').bind(b.is_public?1:0,u.id).run();
      return J({is_public:!!b.is_public});
    }
    if(path==='/sync'&&m==='GET'){
      const {results}=await env.DB.prepare('SELECT data FROM members WHERE user_id=?').bind(u.id).all();
      return J({name:u.sys_name,alters:results.map(x=>JSON.parse(x.data))});
    }
    if(path==='/sync'&&m==='PUT'){
      const b=await req.json().catch(()=>null);
      if(!b||!Array.isArray(b.alters)||b.alters.length>200)return J({error:'Bad data'},400);
      const rows=b.alters.map(clean).filter(Boolean).map(a=>[a,JSON.stringify(a)]);
      if(rows.some(([,j])=>j.length>1.5e6))return J({error:'A member is too large'},413);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM members WHERE user_id=?').bind(u.id),
        env.DB.prepare('UPDATE users SET sys_name=? WHERE id=?').bind(T(b.name,80),u.id),
        ...rows.map(([a,j])=>env.DB.prepare('INSERT OR REPLACE INTO members(user_id,id,hidden,data) VALUES(?,?,?,?)').bind(u.id,a.id,a.hidden?1:0,j))
      ]);
      return J({ok:true});
    }
    return J({error:'Not found'},404);
  }catch(e){return J({error:'Server error'},500)}
}
