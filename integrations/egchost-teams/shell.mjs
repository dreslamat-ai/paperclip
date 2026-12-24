const logo = new URL('./assets/logo.svg', import.meta.url).href;
const areas = [
  ['مساحة الشغل', [['home','نظرة عامة','⌂'],['projects','المشاريع','▱'],['board','لوحة المهام','▤'],['inbox','صندوق الوارد','▣'],['chat','المحادثات','♧']]],
  ['الفريق', [['members','الأعضاء','♙'],['roles','الأدوار والصلاحيات','◇'],['agents','الوكلاء','✧'],['wizard','ويزارد أول دخول','⟡'],['catalog','الفرق الجاهزة','▦']]],
  ['إدارة المساحة', [['reports','التقارير','▥'],['notifications','التنبيهات','◉'],['import','استيراد المهام','↓'],['portal','بوابة العميل','▣'],['settings','الإعدادات','⚙']]],
];
const esc = s => String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);

/** Existing app decides route and permission. Missing routes are hidden; visual navigation grants nothing. */
export function shellRoutes(routes, origin) {
  return areas.map(([name,pages])=>({ name, pages:pages.flatMap(([id,label,icon])=>{
    const target = Object.hasOwn(routes,id)?routes[id]:null;
    if(typeof target!=='string'||!/^\/(?!\/)[^\\\s]*$/u.test(target)) return [];
    try { const uri=new URL(target,origin); if(uri.origin!==origin)return[]; return[{ id,label,icon,url:uri.pathname+uri.search+uri.hash }]; } catch { return []; }
  }) })).filter(g=>g.pages.length);
}

/** Preserve an existing view element with its children/listeners, rather than rebuilding its content as a demo. */
export function mountShell(root,{ view, links, workspaceName, active, theme='light' }) {
  const groups=shellRoutes(links,root.ownerDocument.defaultView.location.origin);
  const flat=groups.flatMap(g=>g.pages);
  const title=flat.find(p=>p.id===active)?.label || 'مساحة العمل';
  const item=(page)=>`<a class="eg-route" href="${esc(page.url)}" ${page.id===active?'aria-current="page"':''}><span aria-hidden="true">${esc(page.icon)}</span>${esc(page.label)}</a>`;
  root.classList.add('eg-shell');root.dir='rtl';root.lang='ar-EG';root.dataset.theme=theme;
  root.innerHTML=`<aside class="eg-rail" aria-label="قائمة Teams"><div class="eg-brand"><img alt="EGCHOST" src="${esc(logo)}"><bdi>Teams</bdi></div><div class="eg-space"><b>${esc(workspaceName)}</b><small>مساحة العمل</small></div>${groups.map(({name,pages})=>`<div class="eg-rail-group"><p>${esc(name)}</p><nav aria-label="${esc(name)}">${pages.map(item).join('')}</nav></div>`).join('')}</aside><div class="eg-main"><header class="eg-toolbar">${flat.length?'<button type="button" class="eg-open" aria-expanded="false" aria-label="فتح القائمة">☰</button>':''}<b>${esc(title)}</b><span>${esc(workspaceName)}</span></header><div class="eg-content-host"></div></div>${flat.length?`<button class="eg-mask" type="button" tabindex="-1" aria-label="اقفل القائمة" hidden></button><nav class="eg-dock" aria-label="التنقل السريع">${['home','board','inbox'].map(id=>flat.find(p=>p.id===id)).filter(Boolean).map(item).join('')}<button class="eg-open" type="button" aria-expanded="false" aria-label="المزيد">⋯</button></nav>`:''}`;
  root.querySelector('.eg-content-host').append(view);
  let toggle;
  function setMenu(open){
    root.classList.toggle('eg-menu-shown',open);
    const mask=root.querySelector('.eg-mask'); if(mask)mask.hidden=!open;
    root.querySelectorAll('.eg-open').forEach(button=>button.setAttribute('aria-expanded',String(open)));
    if(open)root.querySelector('.eg-rail a')?.focus();else toggle?.focus();
  }
  const click=event=>{const b=event.target.closest('.eg-open');if(b){toggle=b;setMenu(!root.classList.contains('eg-menu-shown'));}else if(event.target.closest('.eg-mask'))setMenu(false);};
  const keys=event=>{if(event.key==='Escape'&&root.classList.contains('eg-menu-shown'))setMenu(false);};
  root.addEventListener('click',click);root.addEventListener('keydown',keys);
  return ()=>{root.removeEventListener('click',click);root.removeEventListener('keydown',keys);};
}
