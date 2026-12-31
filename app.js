/* OSOUL web client - same API as the mobile app */
(function(){
"use strict";
var GIST="https://gist.githubusercontent.com/osoulnewdamietta-cell/5f164b782f63716e93b99b8568953c9f/raw/osoul-api-base.txt";
var FALLBACK="https://osoulrealestate-lqntieny.back4.app/api/v1";
var K={tok:"osoul_token",user:"osoul_user",fav:"osoul_favs"};
var BASE=null;
var S={
  token:localStorage.getItem(K.tok)||"",
  user:JSON.parse(localStorage.getItem(K.user)||"null"),
  favs:JSON.parse(localStorage.getItem(K.fav)||"[]"),
  filters:{q:"",type:"",governorate_id:"",min_price:"",max_price:"",sort:"newest"},
  page:1,last:1,items:[],loading:false,meta:{},chat:[],pending:""
};
function el(id){return document.getElementById(id);}

/* خريطة مجانية بدون مفتاح: Leaflet + بلاطات Esri */
var _leafletP=null;
function leafletLoad(cb){
  if(window.L){cb(window.L);return;}
  if(!_leafletP){
    _leafletP=new Promise(function(res,rej){
      var l=document.createElement("link");l.rel="stylesheet";l.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";document.head.appendChild(l);
      var sc=document.createElement("script");sc.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";sc.async=true;
      sc.onload=function(){res(window.L);};sc.onerror=function(){rej(new Error("leaflet"));};document.head.appendChild(sc);
    });
  }
  _leafletP.then(cb).catch(function(){});
}
function osoulMap(boxId,lat,lng,onPick){
  leafletLoad(function(L){
    var box=document.getElementById(boxId);
    if(!box||box.getAttribute("data-ready"))return;
    box.setAttribute("data-ready","1");
    var has=isFinite(lat)&&isFinite(lng)&&lat!==0&&lng!==0;
    var m=L.map(box).setView(has?[lat,lng]:[31.4375,31.675],has?16:12);
    L.tileLayer("https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,attribution:"Tiles © Esri — OpenStreetMap contributors"}).addTo(m);
    var mk=has?L.marker([lat,lng],{draggable:!!onPick}).addTo(m):null;
    if(onPick){
      m.on("click",function(e){
        var la=e.latlng.lat,ln=e.latlng.lng;
        if(mk)mk.setLatLng([la,ln]);else mk=L.marker([la,ln],{draggable:true}).addTo(m);
        mk.off("dragend");
        mk.on("dragend",function(){var q=mk.getLatLng();onPick(q.lat,q.lng);});
        onPick(la,ln);
      });
    }
    setTimeout(function(){m.invalidateSize();},250);
  });
}
/* موقع العقار: رابط خرائط Google + تحديد الموقع الحالي، بدون خريطة مدمجة */
function parseLatLng(s){
  if(!s)return null;
  s=String(s).trim();
  var m=s.match(/[?&](?:q|ll|query|daddr|center|destination)=(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i)
      ||s.match(/@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/)
      ||s.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/)
      ||s.match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if(!m)return null;
  var la=parseFloat(m[1]),ln=parseFloat(m[2]);
  return (isFinite(la)&&isFinite(ln)&&Math.abs(la)<=90&&Math.abs(ln)<=180)?[la,ln]:null;
}
function mapsHref(p){
  var u=txt(p.map_url);
  if(u)return u;
  var la=txt(p.latitude),ln=txt(p.longitude);
  if(la&&ln)return "https://www.google.com/maps?q="+encodeURIComponent(la)+","+encodeURIComponent(ln);
  var q=[txt(p.title),txt(p.address),txt(p.city),txt(p.area)].filter(Boolean).join(" ");
  return q?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(q):"";
}
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function obj(v){return (v&&typeof v==="object"&&!Array.isArray(v))?v:{};}
function arr(v){return Array.isArray(v)?v:[];}
function txt(v,f){return (v==null||String(v).trim()==="")?(f||""):String(v);}
function digits(p){return String(p||"").replace(/[^0-9]/g,"");}
function money(v){
  if(v==null||v==="")return "—";
  var n=Number(String(v).replace(/[^0-9.\-]/g,""));
  return isFinite(n)?n.toLocaleString("en-US")+" ج.م":esc(v);
}
function num(v){if(v==null||v==="")return "—";var n=Number(v);return isFinite(n)?n.toLocaleString("en-US"):esc(v);}
function toast(m){var t=el("toast");if(!t)return;t.textContent=m;t.classList.add("on");clearTimeout(t._h);t._h=setTimeout(function(){t.classList.remove("on");},2400);}
/* ---- offline copy of the last listings we saw ---------------------------- */
var CK="osoul_cache_v1:",CKX="osoul_cache_index_v1",CK_MAX=80;
function cacheable(path,method){
  if((method||"GET")!=="GET")return false;
  if(path.indexOf("catalog/")===0)return true;
  if(path==="properties"||path.indexOf("properties?")===0)return true;
  if(/^properties\/[^\/?]+$/.test(path))return true;
  return path==="my-properties"||path.indexOf("my-properties?")===0||path==="favorites"||path==="bookings";
}
function stripPrivate(v,depth){
  if(depth>12)return null;
  if(Array.isArray(v))return v.map(function(x){return stripPrivate(x,depth+1);});
  if(v&&typeof v==="object"){
    var o={};
    Object.keys(v).forEach(function(k){if(/^owner_/i.test(k))return;o[k]=stripPrivate(v[k],depth+1);});
    return o;
  }
  return v;
}
function cacheIndex(){try{return JSON.parse(localStorage.getItem(CKX)||"[]")||[];}catch(e){return [];}}
function cacheTouch(key){
  var idx=cacheIndex().filter(function(k){return k!==key;});
  idx.push(key);
  while(idx.length>CK_MAX){try{localStorage.removeItem(CK+idx.shift());}catch(e){}}
  try{localStorage.setItem(CKX,JSON.stringify(idx));}catch(e){}
}
function cachePut(key,data){
  try{
    localStorage.setItem(CK+key,JSON.stringify({t:Date.now(),d:stripPrivate(data,0)}));
    cacheTouch(key);
  }catch(e){/* التخزين ممتلي أو ممنوع: نكمل من غير نسخة محفوظة */}
}
function cacheGet(key){
  try{var raw=localStorage.getItem(CK+key);if(!raw)return null;var o=JSON.parse(raw);return o&&o.d?o:null;}catch(e){return null;}
}
function cacheClear(){
  cacheIndex().forEach(function(k){try{localStorage.removeItem(CK+k);}catch(e){}});
  try{localStorage.removeItem(CKX);}catch(e){}
  if(navigator.serviceWorker&&navigator.serviceWorker.controller){
    navigator.serviceWorker.controller.postMessage({type:"clear-data"});
  }
}
function cacheNewest(){
  var best=0;
  cacheIndex().forEach(function(k){var c=cacheGet(k);if(c&&c.t>best)best=c.t;});
  return best;
}
function stamp(ts){
  try{return new Date(ts).toLocaleString("ar-EG",{day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"});}catch(e){return "";}
}
function savedBanner(ts){
  var b=el("savedBanner");if(!b)return;
  if(!ts){b.hidden=true;b.innerHTML="";return;}
  b.hidden=false;
  b.innerHTML='<b>بتشوف نسخة محفوظة</b> · آخر تحديث '+esc(stamp(ts))+' — الإضافة والتعديل محتاجين إنترنت';
}
window.addEventListener("offline",function(){var t=cacheNewest();if(t)savedBanner(t);});
window.addEventListener("online",function(){savedBanner(null);});
function hideSplash(){
  if(window.__spGone)return; window.__spGone=1;
  var sp=document.getElementById("splash"); if(!sp)return;
  sp.classList.add("off");
  setTimeout(function(){ if(sp.parentNode)sp.parentNode.removeChild(sp); },400);
}
function shell(html){el("app").innerHTML=html;hideSplash();}
function loading(){return '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';}
function errBox(e,retry){return '<div class="err">'+esc(e&&e.message?e.message:"حصل خطأ")+'</div>'+(retry?'<button class="btn ghost block" data-go="'+esc(retry)+'">حاول تاني</button>':'');}
function setTab(n){["home","list","broker","account"].forEach(function(k){var b=el("t-"+k);if(b)b.classList.toggle("on",k===n);});}
function go(h){if(location.hash===h)route();else location.hash=h;}
function perms(){return arr(obj(S.user).permissions).map(String);}
function can(p){var u=obj(S.user);if(!u.role)return false;if(u.role==="admin")return true;return perms().indexOf(p)>=0;}
function canBroker(){return can("properties.write");}
function canLocations(){return can("crm.manage");}

async function resolveBase(){
  var saved=null;
  try{saved=localStorage.getItem("osoul_api_base");}catch(e){}
  try{
    var r=await fetch(GIST,{cache:"no-store"});
    if(r.ok){
      var v=(await r.text()).trim();
      if(/^https:\/\/[^\s]+$/.test(v)){
        var b=v.replace(/\/+$/,"")+"/";
        try{localStorage.setItem("osoul_api_base",b);}catch(e){}
        return b;
      }
    }
  }catch(e){}
  if(saved&&/^https:\/\/[^\s]+$/.test(saved))return saved.replace(/\/+$/,"")+"/";
  return FALLBACK.replace(/\/+$/,"")+"/";
}
async function api(path,opt){
  opt=opt||{};
  var method=opt.method||"GET";
  var h={"Accept":"application/json"};
  if(opt.body)h["Content-Type"]="application/json";
  if(S.token)h["Authorization"]="Bearer "+S.token;
  var r;
  try{
    r=await fetch(BASE+path,{method:method,headers:h,body:opt.body?JSON.stringify(opt.body):undefined});
  }catch(net){
    var cached=cacheable(path,method)?cacheGet(path):null;
    if(cached){savedBanner(cached.t);return cached.d;}
    var off=new Error("مفيش اتصال بالإنترنت، ودي حاجة محتاجة نت.");
    off.offline=true;
    throw off;
  }
  var raw=await r.text(),d=null;
  try{d=raw?JSON.parse(raw):null;}catch(e){}
  if(!r.ok){
    var msg=(d&&(d.message||d.error))||("خطأ "+r.status);
    if(d&&d.errors){var first=Object.keys(d.errors)[0];if(first&&d.errors[first]&&d.errors[first][0])msg=d.errors[first][0];}
    var err=new Error(msg);err.status=r.status;err.body=d;throw err;
  }
  if(cacheable(path,method)){cachePut(path,d);savedBanner(null);}
  return d;
}
async function uploadPhoto(code,file){
  var fd=new FormData();fd.append("photo",file,file.name||"photo.jpg");
  var r=await fetch(BASE+"admin/properties/"+encodeURIComponent(code)+"/photos",{method:"POST",headers:{Accept:"application/json",Authorization:"Bearer "+S.token},body:fd});
  var raw=await r.text(),d=null;try{d=raw?JSON.parse(raw):null;}catch(e){}
  if(!r.ok){throw new Error((d&&d.message)||("فشل رفع الصورة "+r.status));}
  return d;
}
function pick(p){return obj(p&&p.data!==undefined&&!Array.isArray(p.data)?p.data:p);}
function meOf(r){if(!r)return {};if(r.user)return obj(r.user);var d=obj(r.data);if(d.user)return obj(d.user);return obj(r.data!==undefined?d:r);}
function listOf(p){
  if(Array.isArray(p))return {items:p,last:1};
  var d=p||{},items=Array.isArray(d.data)?d.data:arr(d.items);
  var m=obj(d.meta||d);
  return {items:items,last:Number(m.last_page||m.pages||1)||1};
}
function isFav(code){return S.favs.some(function(f){return f.code===code;});}
function setFav(f){S.favs=f;localStorage.setItem(K.fav,JSON.stringify(f));}
function photoURL(x){
  if(x==null)return "";
  if(typeof x==="string"){
    if(/^https:\/\//.test(x))return x;
    if(x.charAt(0)==="/")return BASE.replace(/\/$/,"")+x;
    return BASE+x;
  }
  if(typeof x==="object"){
    if(x.url)return photoURL(x.url);
    if(x.path)return photoURL(x.path);
  }
  return "";
}
function photoOf(p){
  var ph=arr(obj(p).photos);
  for(var i=0;i<ph.length;i++){var u=photoURL(ph[i]);if(u)return u;}
  if(obj(p).cover_photo)return photoURL(obj(p).cover_photo);
  return "";
}
function cardHTML(p){
  var code=txt(p.code),photo=photoOf(p);
  var loc=[txt(p.governorate),txt(p.city),txt(p.area)].filter(Boolean).filter(function(v,i,a){return a.indexOf(v)===i;}).join(" · ");
  return '<article class="card" data-code="'+esc(code)+'"><div class="ph">'+
    (photo?'<img loading="lazy" src="'+esc(photo)+'" alt="">':'<div class="noimg">لا توجد صورة</div>')+
    (txt(p.type_label_ar)?'<span class="badge">'+esc(txt(p.type_label_ar))+'</span>':'')+
    '<button class="fav '+(isFav(code)?"on":"")+'" data-fav="'+esc(code)+'"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-9.2A4 4 0 0 1 12 8a4 4 0 0 1 7 2.8C19 15.6 12 20 12 20z"/></svg></button></div>'+
    '<div class="body"><h3>'+esc(txt(p.title,"عقار"))+'</h3>'+(loc?'<div class="loc">'+esc(loc)+'</div>':'')+
    '<div class="price">'+money(p.price_egp)+'</div><div class="meta">'+
    (p.area_m2?'<span>'+num(p.area_m2)+' م²</span>':'')+(p.rooms?'<span>'+num(p.rooms)+' غرف</span>':'')+
    (txt(p.status_label_ar)?'<span>'+esc(txt(p.status_label_ar))+'</span>':'')+'</div></div></article>';
}
async function viewHome(){
  setTab("home");shell(loading());
  try{
    var r=await Promise.all([api("catalog/home"),api("catalog/filters")]);
    var home=obj(r[0]&&r[0].data),meta=obj(r[1]&&r[1].data);
    S.meta=meta;
    var types=obj(meta.types),chips=Object.keys(types).slice(0,8).map(function(k){return '<button class="chip" data-type="'+esc(k)+'">'+esc(types[k])+'</button>';}).join("");
    var h='<div class="hero"><div><small>أصول • دمياط الجديدة</small><h1>ابحث عن<br>منزلك القادم</h1></div></div>'+
      '<div class="searchbar"><input id="q" inputmode="search" placeholder="ابحث باسم العقار أو الكود…"><button class="btn" id="qBtn">ابحث</button></div>'+
      (chips?'<div class="chips">'+chips+'</div>':'');
    function sec(t,items){return items.length?'<div class="sec-title"><h2>'+esc(t)+'</h2><a href="#/list">الكل</a></div><div class="hscroll">'+items.slice(0,8).map(cardHTML).join("")+'</div>':'';}
    h+=sec("عقارات مميزة",arr(home.featured))+sec("أحدث العقارات",arr(home.latest))+sec("الأكثر مشاهدة",arr(home.most_viewed));
    if(!arr(home.featured).length&&!arr(home.latest).length)h+='<div class="state">مفيش عقارات منشورة دلوقتي.</div>';
    shell(h);
    el("qBtn").onclick=function(){S.filters.q=el("q").value.trim();go("#/list");};
    el("q").addEventListener("keydown",function(e){if(e.key==="Enter"){S.filters.q=el("q").value.trim();go("#/list");}});
  }catch(e){shell(errBox(e,"#/home"));}
}
async function viewList(){
  setTab("list");S.page=1;S.items=[];shell(loading());
  try{var fr=await api("catalog/filters");S.meta=obj(fr&&fr.data);}catch(e){}
  var types=obj(S.meta.types),govs=arr(S.meta.governorates);
  var h='<div class="searchbar" style="margin-top:14px"><input id="q2" value="'+esc(S.filters.q)+'" inputmode="search" placeholder="ابحث…"><button class="btn" id="q2Btn">ابحث</button></div>'+
    '<div class="chips"><button class="chip '+(S.filters.type===""?"on":"")+'" data-type="">الكل</button>'+
    Object.keys(types).map(function(k){return '<button class="chip '+(S.filters.type===k?"on":"")+'" data-type="'+esc(k)+'">'+esc(types[k])+'</button>';}).join("")+'</div>'+
    (govs.length?'<div class="field"><label>المحافظة</label><select id="gov"><option value="">كل المحافظات</option>'+govs.map(function(g){return '<option value="'+esc(g.id)+'">'+esc(txt(g.name_ar||g.name))+'</option>';}).join("")+'</select></div>':'')+
    '<div class="two"><div class="field"><label>أقل سعر</label><input id="minp" inputmode="numeric" value="'+esc(S.filters.min_price)+'"></div>'+
    '<div class="field"><label>أعلى سعر</label><input id="maxp" inputmode="numeric" value="'+esc(S.filters.max_price)+'"></div></div>'+
    '<div class="field"><label>الترتيب</label><select id="sort"><option value="newest">الأحدث</option><option value="price_asc">الأرخص</option><option value="price_desc">الأغلى</option><option value="area_desc">الأكبر مساحة</option></select></div>'+
    '<div id="results">'+loading()+'</div>';
  shell(h);
  el("sort").value=S.filters.sort||"newest";
  if(govs.length)el("gov").value=S.filters.governorate_id||"";
  el("q2Btn").onclick=function(){S.filters.q=el("q2").value.trim();loadResults(true);};
  el("q2").addEventListener("keydown",function(e){if(e.key==="Enter"){S.filters.q=el("q2").value.trim();loadResults(true);}});
  el("sort").onchange=function(){S.filters.sort=el("sort").value;loadResults(true);};
  if(govs.length)el("gov").onchange=function(){S.filters.governorate_id=el("gov").value;loadResults(true);};
  el("minp").onchange=el("maxp").onchange=function(){S.filters.min_price=el("minp").value.replace(/[^0-9]/g,"");S.filters.max_price=el("maxp").value.replace(/[^0-9]/g,"");loadResults(true);};
  loadResults(true);
}
async function loadResults(reset){
  var box=el("results");if(!box)return;if(S.loading)return;
  if(reset){S.page=1;S.items=[];box.innerHTML=loading();}
  S.loading=true;
  var f=S.filters,qs=["available_only=1","per_page=12","page="+S.page,"sort="+encodeURIComponent(f.sort||"newest")];
  if(f.q)qs.push("q="+encodeURIComponent(f.q));
  if(f.type)qs.push("type="+encodeURIComponent(f.type));
  if(f.governorate_id)qs.push("governorate_id="+encodeURIComponent(f.governorate_id));
  if(f.min_price)qs.push("min_price="+encodeURIComponent(f.min_price));
  if(f.max_price)qs.push("max_price="+encodeURIComponent(f.max_price));
  try{
    var r=await api("properties?"+qs.join("&")),p=listOf(r);
    S.items=S.items.concat(p.items);S.last=p.last;
    var more=S.page<S.last;
    box.innerHTML=S.items.length?'<div class="grid">'+S.items.map(cardHTML).join("")+'</div>'+
      (more?'<button class="btn ghost block" id="more" style="margin:14px 0">عرض المزيد</button>':'<div class="center muted" style="padding:14px;font-size:12px">— خلصت النتائج —</div>')
      :'<div class="state">مفيش نتايج مطابقة.<br>جرّب فلتر أوسع.</div>';
    var m=el("more");if(m)m.onclick=function(){S.page++;loadResults(false);};
  }catch(e){box.innerHTML=errBox(e,"");}finally{S.loading=false;}
}
async function viewDetail(code){
  setTab("list");shell(loading());
  try{
    api("properties/"+encodeURIComponent(code)+"/view",{method:"POST"}).catch(function(){});
    var p=pick(await api("properties/"+encodeURIComponent(code)));
    var photos=arr(p.photos).map(photoURL).filter(function(s){return /^https:\/\//.test(s);});
    var addr=[txt(p.governorate),txt(p.city),txt(p.area),txt(p.address)].filter(Boolean).filter(function(v,i,a){return a.indexOf(v)===i;}).join("، ");
    var phone=digits(txt(p.contact_phone,txt(p.company_phone,"")));
    var waMsg="مرحباً، أود الاستفسار عن "+txt(p.title)+" ("+txt(p.code)+").";
    var h='<button class="btn dark sm" data-back="1" style="margin:12px 0">→ رجوع</button>';
    h+=photos.length?'<div class="gallery">'+photos.slice(0,10).map(function(s){return '<img src="'+esc(s)+'" alt="">';}).join("")+'</div>'
      :'<div class="card"><div class="ph"><div class="noimg">لا توجد صور لهذا العقار</div></div></div>';
    h+='<h1 style="font-size:19px;margin:12px 0 4px">'+esc(txt(p.title,"عقار"))+'</h1>'+
      '<div class="muted" style="font-size:12.5px">'+esc(addr||"—")+' · كود '+esc(txt(p.code))+'</div>'+
      '<div style="color:var(--gold);font-weight:800;font-size:21px;margin:10px 0">'+money(p.price_egp)+'</div>'+
      '<div class="specs"><div class="spec"><span>المساحة</span><b>'+num(p.area_m2)+' م²</b></div>'+
      '<div class="spec"><span>الغرف</span><b>'+num(p.rooms)+'</b></div>'+
      '<div class="spec"><span>الحمامات</span><b>'+num(p.bathrooms)+'</b></div>'+
      '<div class="spec"><span>سعر المتر</span><b>'+money(p.price_per_m2_egp)+'</b></div></div>';
    if(txt(p.type_label_ar)||txt(p.status_label_ar))h+='<div class="row-line"><span>النوع</span><b>'+esc([txt(p.type_label_ar),txt(p.status_label_ar)].filter(Boolean).join(" · "))+'</b></div>';
    if(txt(p.finish_label_ar))h+='<div class="row-line"><span>التشطيب</span><b>'+esc(txt(p.finish_label_ar))+'</b></div>';
    if(p.down_payment_egp||p.installment_egp||p.installment_months)
      h+='<div class="row-line"><span>المقدم</span><b>'+money(p.down_payment_egp)+'</b></div>'+
         '<div class="row-line"><span>القسط الشهري</span><b>'+money(p.installment_egp)+(p.installment_months?' / '+num(p.installment_months)+' شهر':'')+'</b></div>';
    if(txt(p.video_url))h+='<div class="row-line"><span>فيديو</span><b><a href="'+esc(txt(p.video_url))+'" target="_blank" rel="noopener">فتح الرابط</a></b></div>';
    if(txt(p.description))h+='<div class="note" style="margin:12px 0;line-height:1.9">'+esc(txt(p.description)).replace(/\n/g,"<br>")+'</div>';
    h+='<div class="actions">'+(phone?'<a class="btn" href="tel:+'+esc(phone)+'">اتصل بالبروكر</a>':'')+
      (phone?'<a class="btn ghost" data-contact="'+esc(txt(p.code))+'&whatsapp" href="https://wa.me/'+esc(phone)+'?text='+encodeURIComponent(waMsg)+'" target="_blank" rel="noopener">واتساب</a>':'')+'</div>'+
      '<div class="actions"><button class="btn ghost" id="share">مشاركة</button><button class="btn ghost" id="favd">'+(isFav(txt(p.code))?"★ في المفضلة":"☆ أضف للمفضلة")+'</button></div>'+
      '<button class="btn block" id="bookBtn" style="margin-top:6px">اطلب معاينة</button>'+
      (mapsHref(p)?'<a class="btn ghost block" style="margin-top:10px" href="'+esc(mapsHref(p))+'" target="_blank" rel="noopener">افتح الموقع في خرائط Google</a>':'');
    shell(h);
    el("share").onclick=async function(){
      var url=location.origin+location.pathname+"#/p/"+encodeURIComponent(txt(p.code));
      var t=txt(p.title)+" — "+money(p.price_egp)+"\n"+url;
      try{if(navigator.share){await navigator.share({title:txt(p.title),text:t,url:url});}else{await navigator.clipboard.writeText(t);toast("الرابط اتنسخ");}}catch(e){}
    };
    el("favd").onclick=function(){toggleFav(p);viewDetail(code);};
    el("bookBtn").onclick=function(){bookingSheet(p);};
  }catch(e){shell(errBox(e,"#/list"));}
}
function toggleFav(p){
  var code=txt(p.code);if(!code)return;
  var on=!isFav(code);
  if(on)S.favs=[{code:code,title:txt(p.title),price:p.price_egp,photo:photoOf(p),city:txt(p.city||p.area||p.governorate)}].concat(S.favs.filter(function(f){return f.code!==code;}));
  else S.favs=S.favs.filter(function(f){return f.code!==code;});
  setFav(S.favs.slice(0,200));
  if(S.token){ (on?api("favorites/"+encodeURIComponent(code),{method:"PUT"}):api("favorites/"+encodeURIComponent(code),{method:"DELETE"})).catch(function(){toast("اتحفظت على الجهاز، وهتتزامن لما النت يرجع");}); }
  toast(on?"أضيف للمفضلة":"اتشال من المفضلة");
}
function viewFavs(){
  setTab("");var items=S.favs;
  var h='<div class="sec-title"><h2>المفضلة</h2><a href="#/list">تصفح العقارات</a></div>';
  h+=items.length?'<div class="grid">'+items.map(function(f){return '<article class="card" data-code="'+esc(f.code)+'"><div class="ph">'+
    (f.photo?'<img loading="lazy" src="'+esc(f.photo)+'" alt="">':'<div class="noimg">لا توجد صورة</div>')+
    '<button class="fav on" data-fav="'+esc(f.code)+'"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-9.2A4 4 0 0 1 12 8a4 4 0 0 1 7 2.8C19 15.6 12 20 12 20z"/></svg></button></div>'+
    '<div class="body"><h3>'+esc(txt(f.title,"عقار"))+'</h3>'+(f.city?'<div class="loc">'+esc(f.city)+'</div>':'')+'<div class="price">'+money(f.price)+'</div></div></article>';}).join("")+'</div>'
    :'<div class="state">لسه مضفتش عقارات للمفضلة.</div>';
  shell(h);
}
function bookingSheet(p){
  var today=new Date(Date.now()+864e5).toISOString().slice(0,10);
  var b=el("sheetBack"),s=el("sheet");
  s.innerHTML='<div class="sec-title" style="margin-top:0"><h2>طلب معاينة</h2><button data-close="1" class="muted">إغلاق</button></div>'+
    '<div class="note" style="margin-bottom:12px">'+esc(txt(p.title))+' · '+esc(txt(p.code))+'</div>'+
    '<div class="field"><label>الاسم</label><input id="bkName" value="'+esc(txt(obj(S.user).name))+'"></div>'+
    '<div class="field"><label>الهاتف</label><input id="bkPhone" inputmode="tel" value="'+esc(txt(obj(S.user).phone))+'"></div>'+
    '<div class="two"><div class="field"><label>التاريخ</label><input id="bkDate" type="date" value="'+today+'"></div>'+
    '<div class="field"><label>الوقت</label><input id="bkTime" type="time" value="11:00"></div></div>'+
    '<div class="field"><label>ملاحظات (اختياري)</label><textarea id="bkNotes" rows="2"></textarea></div>'+
    '<div id="bkErr"></div><button class="btn block" id="bkGo">تأكيد الطلب</button>';
  b.classList.add("on");s.classList.add("on");
  el("bkGo").onclick=async function(){
    var body={full_name:el("bkName").value.trim(),phone:el("bkPhone").value.trim(),property_code:txt(p.code),
      date:el("bkDate").value,time:el("bkTime").value,notes:el("bkNotes").value.trim()||null,
      request_id:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2))};
    if(!body.full_name||!body.phone){el("bkErr").innerHTML='<div class="err">اكتب الاسم والهاتف.</div>';return;}
    if(navigator.onLine===false){el("bkErr").innerHTML='<div class="err">طلب المعاينة محتاج إنترنت. جرّب لما الاتصال يرجع.</div>';return;}
    el("bkGo").disabled=true;
    try{
      var r=await api("bookings",{method:"POST",body:body});
      var wa=obj(obj(r).data).whatsapp||obj(r).whatsapp||{};
      var link=wa.click_to_chat_url||wa.web_url||"";
      s.innerHTML='<div class="okmsg">تم حفظ طلب المعاينة. الحالة: جديد.</div>'+
        (link?'<a class="btn block" href="'+esc(link)+'" target="_blank" rel="noopener">إرسال التفاصيل على واتساب</a>':'<div class="note">الطلب محفوظ وهيظهر في حسابك.</div>')+
        '<button class="btn ghost block" data-close="1" style="margin-top:10px">تمام</button>';
    }catch(e){el("bkErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';el("bkGo").disabled=false;}
  };
}
function viewBookings(){
  setTab("account");shell('<div class="sec-title"><h2>حجوزاتي</h2><a href="#/list">عقارات</a></div><div id="bks">'+loading()+'</div>');
  api("bookings").then(function(r){
    var items=listOf(r).items,box=el("bks");if(!box)return;
    box.innerHTML=items.length?items.map(function(b){
      return '<div class="list-row" data-book="'+esc(txt(b.id))+'"><div class="grow"><b>'+esc(txt(b.property_title||b.property_code,"طلب"))+'</b>'+
        '<small>'+esc(txt(b.date||b.scheduled_date,""))+' '+esc(txt(b.time||b.scheduled_time,""))+'</small></div>'+
        '<span class="pill">'+esc(txt(b.status_label_ar||b.status,"جديد"))+'</span></div>';
    }).join(""):'<div class="state">مفيش حجوزات.</div>';
  }).catch(function(e){var b=el("bks");if(b)b.innerHTML=errBox(e,"");});
}
function viewAssistant(){
  setTab("account");
  var msgs=S.chat.map(function(m){return '<div class="msg '+(m.role==="user"?"me":"ai")+'">'+esc(m.text)+'</div>';}).join("");
  shell('<div class="sec-title"><h2>مساعد أصول</h2><a href="#/account">حسابي</a></div>'+
    '<div class="chat" id="chat">'+(msgs||'<div class="msg ai">أهلاً، اسألني عن أي عقار في الكتالوج.</div>')+'</div>'+
    '<div class="searchbar" style="margin-top:10px"><input id="chatIn" placeholder="اكتب سؤالك…"><button class="btn" id="chatGo">إرسال</button></div>');
  el("chatGo").onclick=async function(){
    var v=el("chatIn").value.trim();if(!v)return;
    S.chat.push({role:"user",text:v});el("chatIn").value="";
    el("chat").innerHTML+= '<div class="msg me">'+esc(v)+'</div>';
    try{
      var r=await api("assistant/chat",{method:"POST",body:{message:v}});
      var d=obj(r&&r.data!==undefined?r.data:r);
      var reply=txt(d.reply||d.answer||d.message||d.text,"");
      if(!reply)reply=JSON.stringify(d).slice(0,400);
      S.chat.push({role:"ai",text:reply});
      el("chat").innerHTML+='<div class="msg ai">'+esc(reply)+'</div>';
      el("chat").scrollTop=el("chat").scrollHeight;
    }catch(e){el("chat").innerHTML+='<div class="err">'+esc(e.message)+'</div>';}
  };
}
function viewAccount(){
  setTab("account");
  if(!S.token){
    shell('<div class="pad">'+(S.pending?'<div class="note" style="margin-bottom:12px">سجّل الدخول أو أنشئ حساب عشان تشوف العقارات.</div>':'')+'<div class="seg" id="segAuth"><button class="on" data-auth="login">دخول</button><button data-auth="register">حساب جديد</button></div><div id="authBox"></div></div>');
    authForm("login");
    el("segAuth").onclick=function(e){var b=e.target.closest("[data-auth]");if(!b)return;
      Array.prototype.forEach.call(el("segAuth").children,function(x){x.classList.toggle("on",x===b);});
      authForm(b.getAttribute("data-auth"));};
    return;
  }
  var u=obj(S.user);
  var h='<div class="pad"><div class="card" style="padding:16px"><b>'+esc(txt(u.name,"حسابي"))+'</b>'+
    '<div class="muted" style="font-size:12.5px;margin-top:4px">'+esc(txt(u.email))+'</div>'+
    '<div style="margin-top:8px"><span class="pill">'+esc(txt(u.role_label_ar||u.role,"عميل"))+'</span> '+
    (u.email_verified?'<span class="pill">بريد موثّق</span>':'<span class="pill gray">بريد غير موثّق</span>')+'</div></div>';
  h+='<div class="sec-title"><h2>حسابي</h2></div>'+
    '<button class="btn dark block" data-go="#/bookings" style="margin-bottom:8px">حجوزاتي</button>'+
    '<button class="btn dark block" data-go="#/assistant" style="margin-bottom:8px">مساعد أصول</button>'+
    (canBroker()?'<button class="btn dark block" data-go="#/broker" style="margin-bottom:8px">عقاراتي (بروكر)</button>':'')+
    (canLocations()?'<button class="btn dark block" data-go="#/locations" style="margin-bottom:8px">المدن والمناطق والمشروعات</button>':'')+
    '<div class="sec-title"><h2>الأمان</h2></div>'+
    (!u.email_verified?'<button class="btn block" id="verifyBtn" style="margin-bottom:8px">توثيق البريد بكود</button>':'')+
    '<button class="btn ghost block" id="pwBtn" style="margin-bottom:8px">تغيير كلمة السر</button>'+
    '<button class="btn danger block" id="out" style="margin-top:8px">تسجيل الخروج</button></div>';
  shell(h);
  if(el("verifyBtn"))el("verifyBtn").onclick=async function(){
    try{await api("auth/email/verification",{method:"POST"});toast("اتبعت كود على بريدك");}
    catch(e){toast(e.message);}
    go("#/verify");
  };
  el("pwBtn").onclick=function(){
    var s=el("sheet"),b=el("sheetBack");
    s.innerHTML='<div class="sec-title" style="margin-top:0"><h2>تغيير كلمة السر</h2><button data-close="1" class="muted">إغلاق</button></div>'+
      '<div class="field"><label>كلمة السر الحالية</label><input id="cpOld" type="password"></div>'+
      '<div class="field"><label>الجديدة (12 حرفاً على الأقل)</label><input id="cpNew" type="password"></div>'+
      '<div class="field"><label>تأكيد الجديدة</label><input id="cpNew2" type="password"></div><div id="cpErr"></div>'+
      '<button class="btn block" id="cpGo">حفظ</button>';
    b.classList.add("on");s.classList.add("on");
    el("cpGo").onclick=async function(){
      var o=el("cpOld").value,n=el("cpNew").value,n2=el("cpNew2").value;
      if(n!==n2){el("cpErr").innerHTML='<div class="err">التأكيد مش مطابق.</div>';return;}
      try{await api("auth/change-password",{method:"POST",body:{current_password:o,password:n,password_confirmation:n2}});
        toast("كلمة السر اتغيرت");b.classList.remove("on");s.classList.remove("on");}
      catch(e){el("cpErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
  };
  el("out").onclick=async function(){try{await api("auth/logout",{method:"POST"});}catch(e){}logout();};
}
function logout(){S.token="";S.user=null;localStorage.removeItem(K.tok);localStorage.removeItem(K.user);cacheClear();savedBanner(null);go("#/account");}
function authForm(kind){
  var box=el("authBox");if(!box)return;
  if(kind==="register"){
    box.innerHTML='<div class="field"><label>الاسم</label><input id="rgName" autocomplete="name"></div>'+
      '<div class="field"><label>البريد الإلكتروني</label><input id="rgEmail" type="email" inputmode="email" autocomplete="email"></div>'+
      '<div class="field"><label>الهاتف (اختياري)</label><input id="rgPhone" inputmode="tel" placeholder="+201000000000"></div>'+
      '<div class="field"><label>كلمة السر (12 حرفاً على الأقل)</label><input id="rgPw" type="password" autocomplete="new-password"></div>'+
      '<div class="field"><label>تأكيد كلمة السر</label><input id="rgPw2" type="password" autocomplete="new-password"></div>'+
      '<div id="rgErr"></div><button class="btn block" id="rgGo">إنشاء الحساب</button>'+
      '<div class="note" style="margin-top:14px">حساب البروكر ليه تسجيل منفصل: <a href="#/broker-register" style="color:var(--gold)">تسجيل بروكر</a></div>';
    el("rgGo").onclick=async function(){
      var b={name:el("rgName").value.trim(),email:el("rgEmail").value.trim(),password:el("rgPw").value,
        password_confirmation:el("rgPw2").value,device_name:"osoul-web"};
      var ph=el("rgPhone").value.trim();if(ph)b.phone=ph;
      if(!b.name||!b.email||!b.password){el("rgErr").innerHTML='<div class="err">املأ الاسم والبريد وكلمة السر.</div>';return;}
      el("rgGo").disabled=true;
      try{
        var r=await api("auth/register",{method:"POST",body:b});
        var d=obj(r&&r.data!==undefined?r.data:r);
        var tok=d.token||(r&&r.token);
        if(!tok){
          /* التسجيل بيرجع بيانات الحساب بس؛ بنعمل دخول مباشرة بنفس البيانات. */
          try{
            var lr=await api("auth/login",{method:"POST",body:{email:b.email,password:b.password,device_name:"osoul-web"}});
            var ld=obj(lr&&lr.data!==undefined?lr.data:lr);
            tok=ld.token||(lr&&lr.token)||ld.access_token;
          }catch(e0){}
        }
        if(tok){S.token=tok;localStorage.setItem(K.tok,tok);}
        try{var me=await api("auth/me");S.user=meOf(me);localStorage.setItem(K.user,JSON.stringify(S.user));}catch(e2){}
        toast("الحساب اتعمل");
        try{await api("auth/email/verification",{method:"POST"});}catch(e3){}
        go("#/verify");
      }catch(e){el("rgErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';el("rgGo").disabled=false;}
    };
    return;
  }
  box.innerHTML='<div class="field"><label>البريد الإلكتروني</label><input id="em" type="email" inputmode="email" autocomplete="username"></div>'+
    '<div class="field"><label>كلمة السر</label><input id="pw" type="password" autocomplete="current-password"></div>'+
    '<div id="lerr"></div><button class="btn block" id="login">دخول</button>'+
    '<div class="center" style="margin-top:12px;font-size:12.5px"><a href="#/forgot" style="color:var(--gold)">نسيت كلمة السر؟</a></div>';
  el("login").onclick=async function(){
    var email=el("em").value.trim(),pw=el("pw").value;
    if(!email||!pw){el("lerr").innerHTML='<div class="err">اكتب البريد وكلمة السر.</div>';return;}
    el("login").disabled=true;
    try{
      var r=await api("auth/login",{method:"POST",body:{email:email,password:pw,device_name:"osoul-web"}});
      var d=obj(r&&r.data!==undefined?r.data:r),tok=d.token||(r&&r.token)||d.access_token;
      if(!tok)throw new Error("لم يصل رمز الدخول");
      S.token=tok;localStorage.setItem(K.tok,tok);
      var me=await api("auth/me");S.user=meOf(me);localStorage.setItem(K.user,JSON.stringify(S.user));
      var back=S.pending;S.pending="";
      if(S.user&&S.user.email_verified===false){go("#/verify");}
      else{go(back||"#/account");}
    }catch(e){el("lerr").innerHTML='<div class="err">'+esc(e.message||"فشل الدخول")+'</div>';el("login").disabled=false;}
  };
}
function viewForgot(){
  setTab("account");
  shell('<div class="pad"><h2 style="font-size:18px;margin:6px 0 14px">استعادة كلمة السر</h2>'+
    '<div class="field"><label>البريد الإلكتروني</label><input id="fgEmail" type="email" inputmode="email"></div>'+
    '<button class="btn block" id="fgGo">ابعت كود الاستعادة</button><div id="fgMsg"></div>'+
    '<div id="fgStep2" style="display:none;margin-top:16px"><div class="field"><label>الكود من البريد</label><input id="fgTok" inputmode="numeric"></div>'+
    '<div class="field"><label>كلمة السر الجديدة</label><input id="fgPw" type="password"></div>'+
    '<div class="field"><label>تأكيد كلمة السر</label><input id="fgPw2" type="password"></div>'+
    '<button class="btn block" id="fgReset">تعيين كلمة السر</button></div>'+
    '<div class="center" style="margin-top:14px;font-size:12.5px"><a href="#/account" style="color:var(--gold)">رجوع للدخول</a></div></div>');
  el("fgGo").onclick=async function(){
    try{await api("auth/forgot-password",{method:"POST",body:{email:el("fgEmail").value.trim()}});
      el("fgMsg").innerHTML='<div class="okmsg">لو البريد مسجل وموثّق، هيوصلك كود على بريدك.</div>';
      el("fgStep2").style.display="block";}
    catch(e){el("fgMsg").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
  };
  el("fgReset").onclick=async function(){
    var b={email:el("fgEmail").value.trim(),token:el("fgTok").value.trim(),password:el("fgPw").value,password_confirmation:el("fgPw2").value};
    try{await api("auth/reset-password",{method:"POST",body:b});toast("كلمة السر اتغيرت، سجّل الدخول");go("#/account");}
    catch(e){el("fgMsg").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
  };
}
function viewVerify(){
  setTab("account");
  var u=obj(S.user);
  shell('<div class="pad"><h2 style="font-size:18px;margin:6px 0 10px">توثيق البريد</h2>'+
    '<div class="note" style="margin-bottom:12px">'+(u.email?('بعتنالك كود 6 أرقام على '+esc(txt(u.email))+'. لو مش لاقيه اضغط «ابعت الكود تاني».'):'اكتب الكود اللي وصلك على بريدك.')+'</div>'+
    '<div class="field"><label>كود التوثيق (6 أرقام)</label><input id="vfTok" inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="letter-spacing:6px;font-size:20px;text-align:center"></div>'+
    '<button class="btn block" id="vfGo">تأكيد</button><div id="vfMsg"></div>'+
    '<button class="btn ghost block" id="vfAgain" style="margin-top:10px">ابعت الكود تاني</button>'+
    '<button class="btn dark block" id="vfLater" style="margin-top:8px">بعدين</button></div>');
  el("vfGo").onclick=async function(){
    var v=el("vfTok").value.trim();
    if(!v){el("vfMsg").innerHTML='<div class="err">اكتب الكود.</div>';return;}
    var body=(v.length>6)?{token:v}:{code:v};
    el("vfGo").disabled=true;
    try{await api("auth/email/verify",{method:"POST",body:body});
      toast("البريد اتوثّق");try{var me=await api("auth/me");S.user=meOf(me);localStorage.setItem(K.user,JSON.stringify(S.user));}catch(e2){}
      var back=S.pending;S.pending="";go(back||"#/account");}
    catch(e){el("vfMsg").innerHTML='<div class="err">'+esc(e.message)+'</div>';el("vfGo").disabled=false;}
  };
  el("vfAgain").onclick=async function(){
    el("vfAgain").disabled=true;
    try{await api("auth/email/verification",{method:"POST"});el("vfMsg").innerHTML='<div class="okmsg">اتبعت كود جديد على بريدك.</div>';}
    catch(e){el("vfMsg").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    setTimeout(function(){el("vfAgain").disabled=false;},5000);
  };
  el("vfLater").onclick=function(){var back=S.pending;S.pending="";go(back||"#/account");};
}
function viewBrokerRegister(){
  setTab("account");
  shell('<div class="pad"><h2 style="font-size:18px;margin:6px 0 14px">تسجيل بروكر</h2>'+
    '<div class="note" style="margin-bottom:12px">حساب البروكر يفتح إضافة وتعديل العقارات بعد موافقة الإدارة.</div>'+
    '<div class="field"><label>الاسم</label><input id="brName"></div>'+
    '<div class="field"><label>البريد الإلكتروني</label><input id="brEmail" type="email" inputmode="email"></div>'+
    '<div class="field"><label>الهاتف</label><input id="brPhone" inputmode="tel" placeholder="+201000000000"></div>'+
    '<div class="field"><label>كلمة السر (12 حرفاً على الأقل)</label><input id="brPw" type="password"></div>'+
    '<div class="field"><label>تأكيد كلمة السر</label><input id="brPw2" type="password"></div>'+
    '<div id="brErr"></div><button class="btn block" id="brGo">إرسال طلب التسجيل</button></div>');
  el("brGo").onclick=async function(){
    var b={name:el("brName").value.trim(),email:el("brEmail").value.trim(),phone:el("brPhone").value.trim(),
      password:el("brPw").value,password_confirmation:el("brPw2").value};
    if(!b.name||!b.email||!b.password){el("brErr").innerHTML='<div class="err">املأ الاسم والبريد وكلمة السر.</div>';return;}
    el("brGo").disabled=true;
    try{
      var r=await api("broker/register",{method:"POST",body:b});
      var d=obj(r&&r.data!==undefined?r.data:r),tok=d.token||(r&&r.token);
      if(tok){S.token=tok;localStorage.setItem(K.tok,tok);try{var me=await api("auth/me");S.user=meOf(me);localStorage.setItem(K.user,JSON.stringify(S.user));}catch(e2){}}
      el("brErr").innerHTML='<div class="okmsg">تم إرسال الطلب. لو الحساب محتاج موافقة الإدارة، هنبلغك بعد المراجعة.</div>';
    }catch(e){el("brErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';el("brGo").disabled=false;}
  };
}
async function viewBroker(){
  setTab("broker");
  shell('<div class="sec-title"><h2>عقاراتي</h2><button class="btn sm" data-go="#/broker-new">+ عقار جديد</button></div><div id="mine">'+loading()+'</div>');
  try{
    var r=await api("my-properties"),p=listOf(r);
    var box=el("mine");if(!box)return;
    box.innerHTML=p.items.length?p.items.map(function(x){
      var ph=photoOf(x);
      return '<div class="list-row"><img class="thumb" loading="lazy" src="'+(ph?esc(ph):"icon-180.png")+'" alt="">'+
        '<div class="grow"><b>'+esc(txt(x.title,"عقار"))+'</b><small>'+esc(txt(x.code))+' · '+money(x.price_egp)+'</small></div>'+
        '<button class="btn dark sm" data-edit="'+esc(txt(x.code))+'">تعديل</button></div>';
    }).join(""):'<div class="state">مفيش عقارات على حسابك.</div>';
  }catch(e){var b2=el("mine");if(b2)b2.innerHTML=errBox(e,"");}
}
var FINISH_OPTS=[["كامل","تشطيب كامل"],["نص","نص تشطيب"],["ربع","ربع تشطيب"],["بدون تشطيب","بدون تشطيب"]];
function finishHTML(val){
  var v=String(val==null?"":val),opts=FINISH_OPTS.slice();
  if(v&&!opts.some(function(o){return o[0]===v;}))opts.push([v,v]);
  return '<select id="fFinish"><option value="">بدون</option>'+opts.map(function(o){
    return '<option value="'+esc(o[0])+'"'+(v===o[0]?" selected":"")+'>'+esc(o[1])+'</option>';}).join("")+'</select>';
}
function selectHTML(id,rows,val,label){
  return '<select id="'+id+'"><option value="">'+label+'</option>'+rows.map(function(r){
    var v=txt(r.id),n=txt(r.name_ar||r.name);
    return '<option value="'+esc(v)+'"'+(String(val||"")===v?" selected":"")+'>'+esc(n)+'</option>';
  }).join("")+'</select>';
}
function mapHTML(objMap,val,label){
  var ks=Object.keys(objMap||{});
  return '<select id="'+label.id+'"><option value="">'+label.text+'</option>'+ks.map(function(k){
    return '<option value="'+esc(k)+'"'+(String(val||"")===k?" selected":"")+'>'+esc(objMap[k])+'</option>';
  }).join("")+'</select>';
}
async function ownListing(code){
  var want=String(code).replace(/^\/+/,"").trim();
  for(var page=1;page<=20;page++){
    var l=listOf(await api("my-properties?per_page=50&page="+page));
    for(var i=0;i<l.items.length;i++){if(txt(l.items[i].code)===want)return l.items[i];}
    if(page>=l.last)break;
  }
  throw new Error("العقار مش موجود في عقاراتك.");
}
async function viewBrokerForm(code){
  setTab("broker");
  shell(loading());
  var meta=S.meta;
  try{if(!meta||!meta.types){var fr=await api("catalog/filters");meta=obj(fr&&fr.data);S.meta=meta;}}catch(e){}
  var p={},loaded=false;
  if(code){
    if(obj(S.user).role==="admin"){
      try{p=pick(await api("admin/properties/"+encodeURIComponent(code)));loaded=true;}catch(e){}
    }
    if(!loaded){
      try{p=pick(await ownListing(code));loaded=true;}
      catch(e){shell(errBox(e,"#/broker"));return;}
    }
  }
  var types=obj(meta.types),cities=arr(meta.cities),areas=arr(meta.areas),projects=arr(meta.projects);
  var pays=obj(meta.payment_methods);
  var h='<button class="btn dark sm" data-go="#/broker" style="margin:12px 0">→ رجوع</button>'+
    '<h2 style="font-size:17px;margin:0 0 12px">'+(code?"تعديل عقار "+esc(code):"عقار جديد")+'</h2>'+
    '<div class="field"><label>العنوان *</label><input id="fTitle" value="'+esc(txt(p.title))+'"></div>'+
    '<div class="two"><div class="field"><label>النوع *</label>'+mapHTML(types,p.type,{id:"fType",text:"اختر"})+'</div>'+
    '<div class="field"><label>المدينة *</label>'+selectHTML("fCity",cities,p.city_id,"اختر")+'</div></div>'+
    '<div class="two"><div class="field"><label>المنطقة</label>'+selectHTML("fArea",areas,p.area_id,"بدون")+'</div>'+
    '<div class="field"><label>المشروع</label>'+selectHTML("fProject",projects,p.project_id,"بدون")+'</div></div>'+
    '<div class="field"><label>العنوان التفصيلي</label><input id="fAddr" value="'+esc(txt(p.address))+'"></div>'+
    '<input type="hidden" id="fLat" value="'+esc(txt(p.latitude))+'"><input type="hidden" id="fLng" value="'+esc(txt(p.longitude))+'">'+
    '<div class="field"><label>موقع العقار</label>'+
    '<button type="button" class="btn block" id="fGeo">حدد موقعي الحالي</button>'+
    '<input id="fMapUrl" inputmode="url" placeholder="أو الصق رابط الموقع من خرائط Google" style="margin-top:8px" value="'+esc(txt(p.map_url))+'">'+
    '<small class="muted" id="fMapInfo">اضغط الزرار وأنت واقف عند العقار، أو الصق رابط المكان من خرائط Google.</small></div>'+
    '<div class="two"><div class="field"><label>المساحة م² *</label><input id="fAreaM2" inputmode="decimal" value="'+esc(txt(p.area_m2))+'"></div>'+
    '<div class="field"><label>السعر ج.م *</label><input id="fPrice" inputmode="decimal" value="'+esc(txt(p.price_egp))+'"></div></div>'+
    '<div class="two"><div class="field"><label>الغرف</label><input id="fRooms" inputmode="numeric" value="'+esc(txt(p.rooms))+'"></div>'+
    '<div class="field"><label>الحمامات</label><input id="fBaths" inputmode="numeric" value="'+esc(txt(p.bathrooms))+'"></div></div>'+
    '<div class="two"><div class="field"><label>الدور</label><input id="fFloor" inputmode="numeric" value="'+esc(txt(p.floor))+'"></div>'+
    '<div class="field"><label>رقم الشقة</label><input id="fApt" value="'+esc(txt(p.apartment_no))+'"></div></div>'+
    '<div class="two"><div class="field"><label>التشطيب</label>'+finishHTML(p.finish)+'</div>'+
    '<div class="field"><label>السداد</label>'+mapHTML(pays,p.payment_method,{id:"fPay",text:"بدون"})+'</div></div>'+
    '<div id="instBox" style="display:none"><div class="two"><div class="field"><label>المقدم ج.م</label><input id="fDown" inputmode="decimal" value="'+esc(txt(p.down_payment_egp))+'"></div>'+
    '<div class="field"><label>عدد الشهور</label><input id="fMonths" inputmode="numeric" value="'+esc(txt(p.installment_months))+'"></div></div></div>'+
    '<div class="field"><label>رابط الفيديو</label><input id="fVideo" inputmode="url" placeholder="https://" value="'+esc(txt(p.video_url))+'"></div>'+
    '<div class="field"><label>الوصف</label><textarea id="fDesc" rows="3">'+esc(txt(p.description))+'</textarea></div>'+
    '<div class="sec-title"><h2 style="font-size:14px">بيانات المالك (تظهر لك وللإدارة فقط)</h2></div>'+
    '<div class="two"><div class="field"><label>اسم المالك</label><input id="fOwnName" value="'+esc(txt(p.owner_name))+'"></div>'+
    '<div class="field"><label>هاتف المالك</label><input id="fOwnPhone" inputmode="tel" value="'+esc(txt(p.owner_phone))+'"></div></div>'+
    '<div class="field"><label>ملاحظات المالك</label><input id="fOwnNotes" value="'+esc(txt(p.owner_notes))+'"></div>'+
    '<div class="sec-title"><h2 style="font-size:14px">الصور</h2></div>'+
    '<div class="photos-edit" id="photoList">'+arr(p.photos).map(function(x){
      var u=photoURL(x);var id=typeof x==="object"&&x?x.id:"";
      return '<div class="pe"><img src="'+esc(u)+'" alt="">'+(id?'<button class="del" data-delphoto="'+esc(id)+'">×</button>':'')+'</div>';
    }).join("")+'</div>'+
    '<div class="field"><label>أضف صور</label><input id="fPhotos" type="file" accept="image/*" multiple></div>'+
    '<div id="fErr"></div><button class="btn block" id="fSave">'+(code?"حفظ التعديلات":"نشر العقار")+'</button>'+
    (code?'<button class="btn danger block" id="fArchive" style="margin-top:10px">أرشفة العقار</button>':'');
  shell(h);
  var orig={};
  ["fTitle","fType","fCity","fArea","fProject","fAddr","fAreaM2","fPrice","fRooms","fBaths","fFloor","fApt","fFinish","fPay","fDown","fMonths","fVideo","fDesc","fOwnName","fOwnPhone","fOwnNotes","fLat","fLng","fMapUrl"].forEach(function(id){var e=el(id);if(e)orig[id]=e.value;});
  function syncInst(){var v=el("fPay").value;el("instBox").style.display=(v==="installments"||v==="both")?"block":"none";}
  el("fPay").onchange=syncInst;syncInst();
  function setCoords(la,ln,msg){
    if(el("fLat"))el("fLat").value=la.toFixed(6);
    if(el("fLng"))el("fLng").value=ln.toFixed(6);
    if(el("fMapInfo"))el("fMapInfo").textContent=msg||("الإحداثيات: "+la.toFixed(5)+" , "+ln.toFixed(5));
  }
  if(el("fGeo"))el("fGeo").onclick=function(){
    if(!navigator.geolocation){toast("الجهاز لا يدعم تحديد الموقع");return;}
    if(el("fMapInfo"))el("fMapInfo").textContent="بنجيب موقعك…";
    navigator.geolocation.getCurrentPosition(function(pos){
      setCoords(pos.coords.latitude,pos.coords.longitude,"تم تحديد موقعك الحالي. اضغط حفظ.");
    },function(){
      if(el("fMapInfo"))el("fMapInfo").textContent="مقدرناش نجيب موقعك. اسمح للموقع بمعرفة مكانك أو الصق رابط من خرائط Google.";
    },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  };
  if(el("fMapUrl"))el("fMapUrl").oninput=function(){
    var v=String(el("fMapUrl").value||"").trim();
    if(!v){if(el("fMapInfo"))el("fMapInfo").textContent="اضغط الزرار وأنت واقف عند العقار، أو الصق رابط المكان من خرائط Google.";return;}
    var c=parseLatLng(v);
    if(c)setCoords(c[0],c[1],"اتقرأ الموقع من الرابط: "+c[0].toFixed(5)+" , "+c[1].toFixed(5));
    else if(el("fMapInfo"))el("fMapInfo").textContent="الرابط محفوظ، وهيظهر كزرار «افتح الموقع في خرائط Google» على صفحة العقار.";
  };
  if(code)el("fArchive").onclick=async function(){
    if(!confirm("أرشفة العقار؟ هيختفي من الكتالوج."))return;
    try{await api("admin/properties/"+encodeURIComponent(code),{method:"DELETE"});toast("اتأرشف");go("#/broker");}
    catch(e){el("fErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
  };
  el("photoList").onclick=async function(e){
    var b=e.target.closest("[data-delphoto]");if(!b)return;
    var id=b.getAttribute("data-delphoto");
    try{await api("admin/properties/"+encodeURIComponent(code)+"/photos/"+encodeURIComponent(id),{method:"DELETE"});
      b.parentNode.remove();toast("الصورة اتشالت");}
    catch(err){toast("تعذر حذف الصورة");}
  };
  el("fSave").onclick=async function(){
    if(navigator.onLine===false){el("fErr").innerHTML='<div class="err">إضافة وتعديل العقارات محتاجين إنترنت. اللي بتشوفه دلوقتي نسخة محفوظة للعرض.</div>';return;}
    function val(id){var e=el(id);return e?e.value:"";}
    function ch(id){return code?String(val(id))!==String(orig[id]):true;}
    function numOrNull(id){var v=String(val(id)).trim();return v===""?null:Number(v);}
    function strOrNull(id){var v=String(val(id)).trim();return v===""?null:v;}
    var body={};
    if(ch("fTitle"))body.title=String(val("fTitle")).trim();
    if(ch("fType"))body.type=val("fType");
    if(ch("fCity"))body.city_id=val("fCity")?Number(val("fCity")):null;
    if(ch("fArea"))body.area_id=val("fArea")?Number(val("fArea")):null;
    if(ch("fProject"))body.project_id=val("fProject")?Number(val("fProject")):null;
    if(ch("fAddr"))body.address=strOrNull("fAddr");
    if(ch("fAreaM2"))body.area_m2=numOrNull("fAreaM2");
    if(ch("fPrice"))body.price_egp=numOrNull("fPrice");
    if(ch("fRooms"))body.rooms=numOrNull("fRooms");
    if(ch("fBaths"))body.bathrooms=numOrNull("fBaths");
    if(ch("fFloor"))body.floor=numOrNull("fFloor");
    if(ch("fApt"))body.apartment_no=strOrNull("fApt");
    if(ch("fLat"))body.latitude=numOrNull("fLat");
    if(ch("fLng"))body.longitude=numOrNull("fLng");
    if(ch("fMapUrl"))body.map_url=strOrNull("fMapUrl");
    if(ch("fFinish"))body.finish=val("fFinish")||null;
    if(ch("fPay")&&val("fPay"))body.payment_method=val("fPay");
    if(ch("fDesc"))body.description=strOrNull("fDesc");
    if(ch("fVideo"))body.video_url=strOrNull("fVideo");
    if(ch("fOwnName"))body.owner_name=strOrNull("fOwnName");
    if(ch("fOwnPhone"))body.owner_phone=strOrNull("fOwnPhone");
    if(ch("fOwnNotes"))body.owner_notes=strOrNull("fOwnNotes");
    var pay=val("fPay")||txt(p.payment_method);
    if(pay==="installments"||pay==="both"){
      if(ch("fDown"))body.down_payment_egp=numOrNull("fDown");
      if(ch("fMonths"))body.installment_months=numOrNull("fMonths");
    }
    if(!String(val("fTitle")).trim()||!val("fType")||!val("fCity")||!val("fAreaM2")||!val("fPrice")){
      el("fErr").innerHTML='<div class="err">اكتب العنوان والسعر والمساحة واختر النوع والمدينة.</div>';return;}
    el("fSave").disabled=true;
    try{
      var target=code;
      if(code){
        if(Object.keys(body).length){await api("admin/properties/"+encodeURIComponent(code),{method:"PATCH",body:body});}
      }else{
        body.code="OS"+String(Date.now()).slice(-8);
        var created=await api("admin/properties",{method:"POST",body:body});
        target=txt(obj(obj(created).data).code,body.code);
      }
      var files=el("fPhotos").files,ok=0,bad=0;
      for(var i=0;i<files.length;i++){try{await uploadPhoto(target,files[i]);ok++;}catch(e){bad++;}}
      el("fErr").innerHTML='<div class="okmsg">تم الحفظ'+(ok?' ورفع '+ok+' صورة':'')+(bad?' · فشل '+bad+' صورة':'')+'.</div>';
      setTimeout(function(){go("#/broker");},900);
    }catch(e){el("fErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';el("fSave").disabled=false;}
  };
}
function viewLocations(){
  setTab("account");
  var m=S.meta||{},govs=arr(m.governorates),cities=arr(m.cities),areas=arr(m.areas),projects=arr(m.projects);
  var h='<div class="sec-title"><h2>المواقع</h2><button class="btn sm" id="reloadLoc">تحديث</button></div>'+
    '<div class="note" style="margin-bottom:12px">إضافة مدينة أو منطقة أو مشروع جديد للكتالوج.</div>'+
    '<div class="seg" id="locSeg"><button class="on" data-loc="cities">مدن</button><button data-loc="areas">مناطق</button><button data-loc="projects">مشروعات</button></div>'+
    '<div id="locBody"></div>';
  shell(h);
  var kind="cities";
  function render(){
    var rows=kind==="cities"?cities:(kind==="areas"?areas:projects);
    var form='<div class="field"><label>اسم جديد</label><input id="locName"></div>';
    if(kind==="cities")form+='<div class="field"><label>المحافظة</label>'+selectHTML("locGov",govs,"",'اختر')+'</div>';
    else if(kind==="areas")form+='<div class="field"><label>المدينة</label>'+selectHTML("locCity",cities,"",'اختر')+'</div>';
    else form+='<div class="field"><label>المدينة</label>'+selectHTML("locCity",cities,"",'اختر')+'</div>';
    form+='<button class="btn block" id="locAdd">إضافة</button><div id="locErr"></div>';
    el("locBody").innerHTML=form+'<div class="sec-title"><h2 style="font-size:14px">القائمة ('+rows.length+')</h2></div>'+
      rows.map(function(r){return '<div class="list-row"><div class="grow"><b>'+esc(txt(r.name_ar||r.name))+'</b>'+
        '<small>#'+esc(txt(r.id))+(r.city_name_ar?' · '+esc(txt(r.city_name_ar)):'')+'</small></div>'+
        '<button class="btn dark sm" data-ren="'+esc(txt(r.id))+'">تعديل</button>'+
        '<button class="btn danger sm" data-del="'+esc(txt(r.id))+'">حذف</button></div>';}).join("");
    el("locAdd").onclick=async function(){
      var b={name_ar:el("locName").value.trim()};
      if(!b.name_ar){el("locErr").innerHTML='<div class="err">اكتب الاسم.</div>';return;}
      if(kind==="cities"){if(!el("locGov").value){el("locErr").innerHTML='<div class="err">اختر المحافظة.</div>';return;}b.governorate_id=Number(el("locGov").value);}
      else{if(!el("locCity").value){el("locErr").innerHTML='<div class="err">اختر المدينة.</div>';return;}b.city_id=Number(el("locCity").value);}
      try{await api("catalog/"+kind,{method:"POST",body:b});toast("تمت الإضافة");await refresh();render();}
      catch(e){el("locErr").innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
    el("locBody").onclick=async function(ev){
      var ren=ev.target.closest("[data-ren]"),del=ev.target.closest("[data-del]");
      if(ren){
        var id=ren.getAttribute("data-ren");
        var name=prompt("الاسم الجديد");
        if(!name)return;
        try{await api("catalog/"+kind+"/"+encodeURIComponent(id),{method:"PATCH",body:{name_ar:name}});toast("تم التعديل");await refresh();render();}
        catch(e){toast(e.message);}
      }
      if(del){
        var id2=del.getAttribute("data-del");
        if(!confirm("حذف السجل؟"))return;
        try{await api("catalog/"+kind+"/"+encodeURIComponent(id2),{method:"DELETE"});toast("اتحذف");await refresh();render();}
        catch(e){toast(e.message);}
      }
    };
  }
  async function refresh(){try{var fr=await api("catalog/filters");S.meta=obj(fr&&fr.data);m=S.meta;govs=arr(m.governorates);cities=arr(m.cities);areas=arr(m.areas);projects=arr(m.projects);}catch(e){}}
  el("locSeg").onclick=function(e){var b=e.target.closest("[data-loc]");if(!b)return;
    Array.prototype.forEach.call(el("locSeg").children,function(x){x.classList.toggle("on",x===b);});
    kind=b.getAttribute("data-loc");render();};
  el("reloadLoc").onclick=async function(){await refresh();render();};
  render();
}
function publicRoute(h){
  return h==="#/account"||h==="#/forgot"||h==="#/verify"||h==="#/broker-register";
}
function route(){
  var h=location.hash||"#/home";
  /* لا عقارات ولا صفحات داخلية قبل تسجيل الدخول أو إنشاء حساب. */
  if(!S.token&&!publicRoute(h)){
    if(h!=="#/account")S.pending=h;
    if(location.hash!=="#/account"){location.hash="#/account";return;}
  }
  if(h.indexOf("#/p/")===0)return viewDetail(decodeURIComponent(h.slice(4)));
  if(h.indexOf("#/broker-edit/")===0)return viewBrokerForm(decodeURIComponent(h.slice(14)).replace(/^\/+/,""));
  if(h==="#/list")return viewList();
  if(h==="#/favs")return viewFavs();
  if(h==="#/account")return viewAccount();
  if(h==="#/bookings")return viewBookings();
  if(h==="#/assistant")return viewAssistant();
  if(h==="#/broker")return viewBroker();
  if(h==="#/broker-new")return viewBrokerForm("");
  if(h==="#/broker-register")return viewBrokerRegister();
  if(h==="#/locations")return viewLocations();
  if(h==="#/forgot")return viewForgot();
  if(h==="#/verify")return viewVerify();
  return viewHome();
}
document.addEventListener("click",function(e){
  var t=e.target.closest("[data-code]"),fav=e.target.closest("[data-fav]");
  if(fav){e.preventDefault();e.stopPropagation();
    var code=fav.getAttribute("data-fav");
    var found=S.items.filter(function(p){return txt(p.code)===code;})[0]||S.favs.filter(function(f){return f.code===code;})[0];
    if(found){toggleFav(found);fav.classList.toggle("on",isFav(code));if(location.hash.indexOf("#/favs")===0)viewFavs();}
    return;}
  if(t){go("#/p/"+encodeURIComponent(t.getAttribute("data-code")));return;}
  var ed=e.target.closest("[data-edit]");
  if(ed){go("#/broker-edit/"+encodeURIComponent(ed.getAttribute("data-edit")));return;}
  var chip=e.target.closest("[data-type]");
  if(chip){S.filters.type=chip.getAttribute("data-type");go("#/list");return;}
  var nav=e.target.closest("[data-nav]");
  if(nav){go(nav.getAttribute("data-nav"));return;}
  var gg=e.target.closest("[data-go]");
  if(gg){go(gg.getAttribute("data-go"));return;}
  if(e.target.closest("[data-close]")){el("sheet").classList.remove("on");el("sheetBack").classList.remove("on");return;}
  if(e.target.closest("[data-back]")){history.length>1?history.back():go("#/list");return;}
  var ct=e.target.closest("[data-contact]");
  if(ct&&S.token){var v=ct.getAttribute("data-contact").split("&");
    api("contact-attempts",{method:"POST",body:{channel:v[1]||"phone",property_code:v[0]}}).catch(function(){});}
});
el("sheetBack").onclick=function(){el("sheet").classList.remove("on");el("sheetBack").classList.remove("on");};
el("favBtn").onclick=function(){go("#/favs");};
window.addEventListener("hashchange",route);
function paintTabs(){
  var tb=el("t-broker");
  if(tb)tb.style.display=canBroker()?"flex":"none";
}
resolveBase().then(function(b){
  BASE=b;
  var boot=function(){paintTabs();route();};
  if(S.token){
    api("auth/me").then(function(me){S.user=meOf(me);localStorage.setItem(K.user,JSON.stringify(S.user));boot();})
      .catch(function(e){if(e&&e.status===401){logout();}boot();});
  }else boot();
}).catch(function(){BASE=FALLBACK.replace(/\/+$/,"")+"/";route();});
})();
