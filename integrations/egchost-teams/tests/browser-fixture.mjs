import catalog from '../catalog.json' with { type:'json' };
import { mountWizard } from '../wizard.mjs';
import { createOnboarding } from '../provisioning.mjs';
import { fixture, verified } from './fixtures.mjs';

const store = fixture(), server = createOnboarding({ enabled:true,store });
const session = verified('A'), root = document.querySelector('#example');
const settings = {
  catalog, theme:new URLSearchParams(location.search).get('theme') || 'light',
  api: { open:()=>server.open(session),saveDraft:(d,r)=>server.saveDraft(session,d,r),confirm:r=>server.confirm(session,r) },
  onDone(id){ window.fixtureWorkspace = store.read('A').workspace; root.dataset.workspace = id; },
  onIneligible(status){ root.dataset.ineligible = status; },
};
let cleanup = await mountWizard(root,settings);
window.resumeFixture = async () => { cleanup(); cleanup=await mountWizard(root,settings); };
