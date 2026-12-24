import { commandFromDraft, onboardingPlan, recommend, restoreDraft, stepNames } from './team-model.mjs';

const illustr = new URL('./assets/cloud.svg', import.meta.url).href;
const logo = new URL('./assets/logo.svg', import.meta.url).href;
const baseIntro = 'اختار النشاط والهدف، وابدأ بالطريقة اللي تريحك.';
const messages = {
  sign_in_required: 'سجّل دخول من جديد علشان تكمل. اختيارك المحفوظ هيفضل موجود.',
  draft_conflict: 'في تعديل من نافذة تانية. افتح آخر نسخة محفوظة علشان تكمل.',
  duplicate_role: 'كل دور لازم يكون له اسم مختلف.',
  invalid_input: 'راجع اسم المساحة والأدوار. الاسم لحد ٨٠ حرف، وكل دور لحد ٤٠ حرف.',
  already_completed: 'المساحة اتعملت من نافذة تانية. افتح آخر نسخة محفوظة.',
  catalog_changed: 'الفرق الجاهزة اتحدّثت. افتح آخر نسخة علشان تراجع الاختيار.',
  ineligible: 'الحساب ده مش محتاج إعداد مساحة جديدة.',
  unavailable: 'الويزارد مش متاح دلوقتي. جرّب تاني.',
};
const arabic = n => n.toLocaleString('ar-EG');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (name) => `<span class="eg-icon" aria-hidden="true">${name}</span>`;
const action = (key, label, primary = false) => `<button type="button" class="eg-button${primary ? ' eg-primary' : ''}" data-action="${esc(key)}">${esc(label)}</button>`;
const option = (key, label, chosen, hint = '', mark = '○') => `<button type="button" data-action="${esc(key)}" class="eg-choice" aria-pressed="${chosen}">${icon(mark)}<span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span><span class="eg-radio" aria-hidden="true"></span></button>`;

/** api is supplied by the authenticated overlay, not this UI. No name/draft is written to browser storage. */
export async function mountWizard(root, { catalog, api, onDone, onIneligible, theme = 'light', confirmationId = () => globalThis.crypto.randomUUID() }) {
  let draft, revision, notice = '', busy = false, browse = false, pendingConfirm = null, gone = false, needsReload = false;
  root.classList.add('eg-wizard');
  root.dir = 'rtl'; root.lang = 'ar-EG'; root.dataset.theme = theme;
  const view = () => {
    if (gone) return;
    if (!draft) {
      root.innerHTML = `<section class="eg-card"><h1>تجهيز مساحة Teams</h1><p role="status">${esc(notice || 'بنحمّل اختياراتك…')}</p>${notice ? action('reload', 'حاول تاني', true) : ''}</section>`;
      return;
    }
    const rec = draft.activity && draft.goal ? recommend(catalog, draft.activity, draft.goal) : null;
    const current = catalog.templates.find(t => t.id === draft.templateId);
    const screen = [() => ({ title: 'شركتك بتشتغل في إيه؟', intro: 'اختار أقرب نشاط لشركتك. ينفع تختار مش محدد.', contents: Object.entries(catalog.activities).map(([k,v]) => option(`activity:${k}`, v, draft.activity === k, '', '◇')).join('') }),
      () => ({ title: 'إيه أهم هدف للفريق؟', intro: 'اختار هدف واحد دلوقتي. تقدر ترجع تغيّره قبل التأكيد.', contents: Object.entries(catalog.goals).map(([k,v]) => option(`goal:${k}`, v, draft.goal === k, '', '◎')).join('') }),
      () => ({ title: 'اختار تبدأ إزاي', intro: 'ده اقتراح على قد هدفك. الاختيار ليك.', contents: `${rec ? `<aside class="eg-hint"><b>الاقتراح ليك: ${esc(rec.template.title)}</b><p>${esc(rec.template.reason)}${rec.basis === 'activity_and_goal' ? ' مناسب لنشاطك وهدفك.' : ' مناسب للهدف اللي اخترته.'}</p></aside>` : ''}
        ${option('mode:ready','ابدأ بفريق جاهز',draft.mode==='ready','قالب بأدوار مقترحة ومهام بداية.','▦')}
        ${option('mode:custom','كوّن فريقك بنفسك',draft.mode==='custom','اختار أسماء الأدوار من غير ما تعيّن ناس.','♧')}
        ${draft.mode==='ready' && current ? `<div class="eg-selected"><div><b>${esc(current.title)}</b><small>${esc(current.project)}</small></div>${action('browse',browse?'اقفل الفرق':'شوف كل الفرق')}</div>` : ''}
        ${draft.mode==='ready' && browse ? `<div class="eg-catalog">${catalog.templates.map(t=>`<article class="eg-template">${option(`template:${t.id}`,t.title,draft.templateId===t.id,t.reason,'▦')}<details><summary>الأدوار ومهام البداية</summary><ul>${[...t.roles,...t.tasks].map(([n, , detail])=>`<li><b>${esc(n)}</b> · ${esc(detail)}</li>`).join('')}</ul></details></article>`).join('')}</div>` : ''}
        ${draft.mode==='custom' ? `<div class="eg-fields">${draft.customLabels.map((r,i)=>`<label>الدور ${arabic(i+1)} (اختياري)<input data-role="${i}" aria-label="الدور ${arabic(i+1)}" value="${esc(r)}" maxlength="40" placeholder="مثلاً: مسؤول الدعم"></label>`).join('')}</div>` : ''}` }),
      () => ({ title: 'راجع اللي هيتضاف', intro: 'مفيش حاجة بتتعمل قبل ما تأكد.', contents: `<div class="eg-fields"><label>اسم المساحة<input data-name value="${esc(draft.name)}" maxlength="80" autocomplete="off" placeholder="مثلاً: فريق أطلس" required></label></div>
        ${draft.mode==='ready' && current ? `<div class="eg-review"><b>${esc(current.title)}</b><h3>أدوار مقترحة فقط</h3><ul>${current.roles.map(([name,kind,detail])=>`<li><b>${esc(name)}</b> · ${esc(kind)}. ${esc(detail)}</li>`).join('')}</ul><label class="eg-check"><input type="checkbox" data-starter ${draft.includeStarter?'checked':''}>أضف مشروع البداية ومهامه</label>${draft.includeStarter?`<h3>${esc(current.project)}</h3><ul>${current.tasks.map(([n,,done])=>`<li><b>${esc(n)}</b> · ${esc(done)}</li>`).join('')}</ul>`:''}</div>` : draft.mode==='custom' ? `<div class="eg-review"><b>فريق بتكوينك</b><ul>${draft.customLabels.filter(s=>s.trim()).map(s=>`<li>${esc(s)} · اقتراح فقط</li>`).join('')}</ul></div>` : '<div class="eg-review"><b>مساحة فاضية</b><p>من غير قوالب أو أدوار أو مهام.</p></div>'}` }),
    ][draft.step]();
    const last = draft.step === 3;
    const blocked = (draft.step === 0 && !draft.activity) || (draft.step === 1 && !draft.goal);
    root.innerHTML = `<div class="eg-stage"> <header class="eg-top"><img src="${esc(logo)}" alt="EGCHOST"><bdi>Teams</bdi><span>تجهيز مساحة جديدة</span></header>
      <div class="eg-hero"><div><p>✧ مساحة شغل جديدة</p><h1>كوّن فريقك من أول يوم.</h1><span>${baseIntro}</span></div><img src="${esc(illustr)}" alt=""></div>
      <div class="eg-grid"><section class="eg-card"><ol class="eg-steps" aria-label="خطوات الإعداد">${stepNames.map((s,i)=>`<li ${i===draft.step?'aria-current="step"':''} class="${i<=draft.step?'eg-reached':''}">${s}</li>`).join('')}</ol>
        <div class="eg-title"><div><h2 tabindex="-1">${screen.title}</h2><p>${screen.intro}</p></div><span>خطوة ${arabic(draft.step+1)} من ٤</span></div>
        <div class="eg-content" ${busy?'aria-busy="true"':''}>${screen.contents}</div>
        <div class="eg-error" role="status">${esc(notice)}</div>
        <div class="eg-actions"><div>${draft.step>0?action('back','رجوع')+' '+action('save','احفظ وكمل بعدين'):action('skip','ابدأ بمساحة فاضية')}</div>
        ${needsReload ? action('reload','افتح آخر نسخة',true) : `<button type="button" class="eg-button eg-primary" data-action="${last?'confirm':'next'}" ${(busy||blocked)?'disabled':''}>${busy?'جاري الحفظ…':last?(draft.mode==='ready'?'أنشئ الفريق وادخل المساحة':'أنشئ المساحة'):'التالي'}</button>`}</div></section>
      <aside class="eg-card eg-before"><h2>قبل ما تبدأ</h2><ul><li>${icon('◇')}<div><b>اختيارك قابل للتعديل</b><small>ارجع لأي خطوة قبل التأكيد.</small></div></li><li>${icon('⌑')}<div><b>الأدوار مقترحات</b><small>مش صلاحيات ولا وكلاء شغّالين.</small></div></li><li>${icon('✓')}<div><b>من غير دعوات</b><small>مهام البداية غير متعيّنة لأي حد.</small></div></li></ul></aside></div></div>`;
  };
  const focus = (selector = '.eg-title h2') => root.querySelector(selector)?.focus({ preventScroll: false });
  const problem = error => {
    const code = error?.code;
    needsReload = ['draft_conflict','already_completed','catalog_changed'].includes(code);
    notice = messages[code] || 'ما قدرناش نحفظ. راجع الاختيارات وجرّب تاني.';
  };
  const load = async () => {
    if (busy) return;
    busy = true;
    try {
      const state = await api.open();
      if (gone) return;
      if (state.status === 'completed') { cleanup(); onDone(state.workspaceId); return; }
      if (state.status !== 'wizard') { cleanup(); onIneligible(state.status); return; }
      draft = restoreDraft(catalog, state.draft); revision = state.revision;
      needsReload = false; notice = ''; pendingConfirm = null;
    } catch (error) { problem(error); }
    finally { busy = false; view(); }
  };
  const persist = async (next, focusSelector, showSaved = false) => {
    if (busy || needsReload) return;
    busy = true; notice = ''; view();
    try { const result = await api.saveDraft(next, revision); draft = next; revision = result.revision; pendingConfirm = null; if (showSaved) notice = 'اتحفظت اختياراتك. تقدر ترجع تكمل من نفس الخطوة.'; }
    catch (error) { problem(error); }
    finally { busy = false; view(); focus(focusSelector); }
  };
  const confirm = async () => {
    if (busy || needsReload || draft.step !== 3) return;
    const command = commandFromDraft(draft);
    try { onboardingPlan(catalog, command); } catch (error) { problem(error); view(); focus('[data-name]'); return; }
    const serialized = JSON.stringify(command);
    if (!pendingConfirm || pendingConfirm.serialized !== serialized) pendingConfirm = { serialized, id: confirmationId() };
    busy = true; notice = ''; view();
    try { const result = await api.confirm({ revision, confirmationId: pendingConfirm.id, command }); if (!gone) { cleanup(); onDone(result.workspaceId); } }
    catch(error) { problem(error); }
    finally { busy = false; view(); }
  };
  const click = e => {
    const key = e.target.closest('[data-action]')?.dataset.action;
    if (!key || busy) return;
    if (key === 'reload') { void load(); return; }
    if (!draft || needsReload) return;
    const [part,value] = key.split(':');
    const next = { ...draft };
    if (part === 'browse') { browse = !browse; view(); focus('[data-action="browse"]'); return; }
    if (part === 'confirm') { void confirm(); return; }
    if (part === 'save') { void persist({ ...draft }, '[data-action="save"]', true); return; }
    if (part === 'next' && draft.step < 3) {
      if (!(draft.step === 0 ? draft.activity : draft.goal)) return;
      if (draft.step === 1 && !draft.templateId) next.templateId = recommend(catalog, draft.activity, draft.goal).template.id;
      next.step++;
    } else if (part === 'back' && draft.step > 0) {
      if (draft.mode === 'blank') { next.step = 0; next.mode = 'ready'; }
      else next.step--;
    } else if (part === 'skip' && draft.step === 0) { next.mode = 'blank'; next.step = 3; }
    else if (part === 'activity' && Object.hasOwn(catalog.activities,value)) { next.activity = value; next.templateId = ''; }
    else if (part === 'goal' && Object.hasOwn(catalog.goals,value)) { next.goal = value; next.templateId = recommend(catalog, draft.activity, value).template.id; }
    else if (part === 'mode' && ['ready','custom'].includes(value)) next.mode = value;
    else if (part === 'template' && catalog.templates.some(t=>t.id===value)) { next.templateId = value; browse = false; }
    else return;
    void persist(next, ['activity','goal','mode'].includes(part) ? `[data-action="${part}:${value}"]` : undefined);
  };
  const update = e => {
    if (!draft || busy || needsReload) return;
    const target = e.target;
    if (target.hasAttribute('data-name')) draft.name = target.value;
    if (target.hasAttribute('data-role')) draft.customLabels[Number(target.dataset.role)] = target.value;
    if (target.hasAttribute('data-starter')) { draft.includeStarter = target.checked; void persist({ ...draft }, '[data-starter]'); }
  };
  const keyboard = e => { if (e.key === 'Enter' && e.target.hasAttribute('data-name')) { e.preventDefault(); void confirm(); } };
  function cleanup(){ gone = true; root.removeEventListener('click',click); root.removeEventListener('input',update); root.removeEventListener('keydown',keyboard); }
  root.addEventListener('click',click); root.addEventListener('input',update); root.addEventListener('keydown',keyboard);
  view(); await load();
  return cleanup;
}
