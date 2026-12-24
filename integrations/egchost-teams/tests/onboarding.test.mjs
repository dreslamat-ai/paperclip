import { test } from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../catalog.json' with { type:'json' };
import { createOnboarding } from '../provisioning.mjs';
import { commandFromDraft, initialDraft, onboardingPlan, recommend, restoreDraft } from '../team-model.mjs';
import { fixture, newOwner, verified } from './fixtures.mjs';

const enabled = store => createOnboarding({ enabled:true,store });
const A = verified('A'); const B = verified('B');
const blank = { catalogVersion:1,name:'مساحة أطلس',mode:'blank' };
const ready = { catalogVersion:1,name:'مساحة أطلس',mode:'ready',activity:'hosting',goal:'support',templateId:'helpdesk',includeStarter:true };
const custom = { catalogVersion:1,name:'مساحة أطلس',mode:'custom',activity:'hosting',goal:'support',roleLabels:['المالك','مسؤول الدعم'] };
const request = (command,revision=0,n=1) => ({ command,revision,confirmationId:`a-local-confirmation-${n}` });
const rejects = (promise, code) => assert.rejects(promise, { code });

test('catalog is complete and accepts all 42 goal/activity pairs', () => {
  assert.equal(catalog.templates.length,8);
  assert.equal(new Set(catalog.templates.map(t=>t.id)).size,8);
  for(const t of catalog.templates) {
    assert.equal(t.roles.length,3); assert.equal(t.tasks.length,3);
    for(const [,role,done] of t.tasks) { assert.ok(t.roles.some(([r])=>r===role)); assert.ok(done.trim()); }
  }
  const pairs = Object.keys(catalog.activities).flatMap(a=>Object.keys(catalog.goals).map(g=>[a,g]));
  assert.equal(pairs.length,42);
  for (const [a,g] of pairs) assert.equal(recommend(catalog,a,g).template.goal,g);
  assert.equal(recommend(catalog,'hosting','support').template.id,'helpdesk');
  assert.equal(recommend(catalog,'shop','operations').template.id,'store-ops');
  assert.equal(recommend(catalog,'software','delivery').template.id,'software-delivery');
  assert.equal(recommend(catalog,'other','delivery').basis,'goal');
});
test('payload cannot supply target company, permissions, assignees or executable roles',()=>{
  for(const fields of [{ companyId:'B' }, { agentId:'z' }, { roles:['admin'] }, { assigneeId:'z' }, { mode:'ADMIN' }, { templateId:'constructor' }]) assert.throws(()=>onboardingPlan(catalog,{ ...ready,...fields }),{ code:'invalid_input' });
  assert.throws(()=>onboardingPlan(catalog,{ ...custom,roleLabels:['A','a'] }),{ code:'duplicate_role' });
  assert.throws(()=>onboardingPlan(catalog,{ ...custom,roleLabels:Array(6).fill('مهندس') }),{ code:'invalid_input' });
  assert.throws(()=>onboardingPlan(catalog,{ ...blank,name:'   ' }),{ code:'invalid_input' });
  assert.throws(()=>onboardingPlan(catalog,{ ...blank,catalogVersion:0 }),{ code:'catalog_changed' });
  assert.equal(commandFromDraft({ ...initialDraft(),...blank }).mode,'blank');
  assert.equal(restoreDraft(catalog,{ version:1,step:3,activity:'unknown',goal:'sales' }).step,0);
});
test('disabled by default and only verified human sessions are eligible',async()=>{
  const store = fixture();
  assert.throws(()=>createOnboarding({store}).open(A),{code:'unavailable'});
  for (const s of [null,{ ...A,verifiedEmail:false },{ ...A,kind:'agent' },{ ...A,authenticated:false }]) assert.throws(()=>enabled(store).open(s),{ code:'sign_in_required' });
  assert.equal(store.read('A').workspace,null);
});
test('invitees, members and unknown principals bypass; cannot save or confirm',async()=>{
  const store=fixture({ A:{ ...newOwner,hasInvite:true }, B:{ ...newOwner,hasWorkspace:true }, M:{ kind:'member' } });
  const service=enabled(store);
  for(const id of ['A','B','M','unknown']) {
    const s=verified(id); assert.equal((await service.open(s)).status,'ineligible');
    await rejects(service.saveDraft(s,initialDraft(),0),'ineligible');
    await rejects(service.confirm(s,request(blank)),'ineligible');
  }
});
test('draft remains on refresh and is isolated per account; stale writes and commits fail',async()=>{
  const store=fixture(), service=enabled(store);
  const draft={ ...initialDraft(), step:2,activity:'hosting',goal:'support',name:'فريقنا' };
  assert.equal((await service.open(A)).revision,0);
  assert.deepEqual(await service.saveDraft(A,draft,0),{ revision:1 });
  assert.equal((await service.open(A)).draft.name,'فريقنا');
  assert.equal((await service.open(B)).draft.name,'');
  await rejects(service.saveDraft(A,draft,0),'draft_conflict');
  await rejects(service.confirm(A,request(ready)),'draft_conflict');
  assert.equal(store.read('A').workspace,null);
});
test('parallel same setup creates once; a different later setup cannot replace it',async()=>{
  const store=fixture(), service=enabled(store);
  const results=await Promise.all([service.confirm(A,request(ready,0,1)),service.confirm(A,request(ready,0,2))]);
  assert.deepEqual(results,[{workspaceId:'work-A',replayed:false},{workspaceId:'work-A',replayed:true}]);
  const a=store.read('A'); assert.deepEqual(a.activities,['workspace','receipt']); assert.equal(a.workspace.notes.length,3); assert.equal(a.workspace.project.tasks.length,3);
  assert.ok(a.workspace.project.tasks.every(t=>t.assigneeId===null));
  assert.equal(a.workspace.notes.filter(t=>t.kind==='draft_agent_suggestion').length,1);
  assert.equal(store.read('B').workspace,null);
  await rejects(service.confirm(A,request(custom,0,3)),'already_completed');
  assert.deepEqual(await service.open(A),{ status:'completed',workspaceId:'work-A' });
});
test('racing different templates leaves one workspace; different account unaffected',async()=>{
  const store=fixture(), service=enabled(store);
  const [first,second,other]=await Promise.allSettled([service.confirm(A,request(blank)),service.confirm(A,request(ready,0,2)),service.confirm(B,request(custom))]);
  assert.equal(first.value.workspaceId,'work-A'); assert.equal(second.reason.code,'already_completed'); assert.equal(other.value.workspaceId,'work-B');
  assert.equal(store.read('A').workspace.project,null); assert.equal(store.read('A').workspace.notes.length,0);
  assert.equal(store.read('B').workspace.project,null); assert.equal(store.read('B').workspace.notes.length,2);
});
test('failure during task insert rolls back workspace, project and receipt; retry is safe',async()=>{
  const store=fixture(), service=enabled(store); store.control.failTaskInsert=true;
  await service.saveDraft(A,initialDraft(),0);
  await assert.rejects(service.confirm(A,request(ready,1)),/rolled back/);
  assert.equal(store.read('A').workspace,null); assert.equal(store.read('A').receipt,null); assert.equal((await service.open(A)).revision,1);
  store.control.failTaskInsert=false;
  assert.equal((await service.confirm(A,request(ready,1))).replayed,false);
  assert.equal(store.read('A').draft,null);
});
test('an old receipt never reopens the wizard after ownership is reset',async()=>{
  const base=fixture(), service=enabled(base); await service.confirm(A,request(blank));
  for (const state of [newOwner,{ kind:'completed_owner',workspaceId:'work-other' }]) {
    const reset=enabled({ withLockedEnrollment:(id,call)=>base.withLockedEnrollment(id,tx=>call({ ...tx,getEnrollmentState:()=>state })) });
    assert.deepEqual(await reset.open(A),{ status:'ineligible' });
    await rejects(reset.saveDraft(A,initialDraft(),0),'ineligible');
    await rejects(reset.confirm(A,request(blank)),'ineligible');
  }
  assert.deepEqual(await service.open(A),{ status:'completed',workspaceId:'work-A' });
  assert.equal((await service.open(B)).status,'wizard');
});
test('toggle excludes the starter project and tasks without losing role notes',async()=>{
  const store=fixture(), service=enabled(store); await service.confirm(A,request({ ...ready,includeStarter:false }));
  assert.equal(store.read('A').workspace.project,null); assert.equal(store.read('A').workspace.notes.length,3);
});

test('brand shell shows only explicit, same-origin route links from the owning overlay',async()=>{
  const { shellRoutes }=await import('../shell.mjs');
  const r=shellRoutes({ home:'/acme/home',board:'//unknown.test/board',chat:'https://unknown.test/chat',reports:'/acme/reports?start=2026-12-20',wizard:'/\\unknown.test',settings:'/acme/config with space' },'https://teams.egchost.com');
  assert.deepEqual(r.flatMap(g=>g.pages.map(p=>p.url)),['/acme/home','/acme/reports?start=2026-12-20']);
});
