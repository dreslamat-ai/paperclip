export const catalogVersion = 1;
export const stepNames = ['النشاط', 'الهدف', 'الفريق', 'المراجعة'];
const fallback = { sales: 'b2b-sales', support: 'helpdesk', delivery: 'client-projects', content: 'content-studio', operations: 'team-ops', retention: 'customer-retention' };

export class WizardProblem extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = (code = 'invalid_input') => { throw new WizardProblem(code); };
const keyOf = (map, value) => typeof value === 'string' && Object.hasOwn(map, value);
const templateOf = (catalog, id) => catalog.templates.find(t => t.id === id);
const text = (value, max) => {
  if (typeof value !== 'string') fail();
  const s = value.normalize('NFC').trim().replace(/ +/g, ' ');
  if (!s || [...s].length > max || /[\p{C}\p{Zl}\p{Zp}]/u.test(s)) fail();
  return s;
};

export function recommend(catalog, activity, goal) {
  if (!keyOf(catalog.activities, activity) || !keyOf(catalog.goals, goal)) fail();
  const match = catalog.templates.find(t => t.goal === goal && t.activities.includes(activity));
  const template = match || templateOf(catalog, fallback[goal]);
  if (!template) fail('catalog_unavailable');
  return { template, basis: match ? 'activity_and_goal' : 'goal' };
}

export function initialDraft() {
  return { version: catalogVersion, step: 0, activity: '', goal: '', mode: 'ready', templateId: '', includeStarter: true, customLabels: ['', '', '', '', ''], name: '' };
}

export function restoreDraft(catalog, input) {
  const empty = initialDraft();
  if (!input || input.version !== catalogVersion) return empty;
  const activity = keyOf(catalog.activities, input.activity) ? input.activity : '';
  const goal = activity && keyOf(catalog.goals, input.goal) ? input.goal : '';
  const mode = ['ready', 'custom', 'blank'].includes(input.mode) ? input.mode : empty.mode;
  const rawStep = Number.isInteger(input.step) && input.step >= 0 && input.step <= 3 ? input.step : 0;
  const step = mode === 'blank' && rawStep === 3 ? 3 : !activity ? 0 : !goal ? Math.min(rawStep, 1) : rawStep;
  const customLabels = Array.from({ length: 5 }, (_, i) => typeof input.customLabels?.[i] === 'string' ? input.customLabels[i].slice(0, 80) : '');
  return { ...empty, step, activity, goal, mode, customLabels,
    name: typeof input.name === 'string' ? input.name.slice(0, 128) : '',
    templateId: templateOf(catalog, input.templateId)?.id || (goal ? recommend(catalog, activity, goal).template.id : ''),
    includeStarter: input.includeStarter !== false };
}

export function commandFromDraft(draft) {
  const { mode, activity, goal, templateId, includeStarter, name, customLabels } = draft;
  return { catalogVersion, name, mode, ...(mode !== 'blank' ? { activity, goal } : {}),
    ...(mode === 'ready' ? { templateId, includeStarter } : {}),
    ...(mode === 'custom' ? { roleLabels: customLabels.filter(s => s.trim()) } : {}) };
}

export function onboardingPlan(catalog, command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) fail();
  if (command.catalogVersion !== catalogVersion || catalog.schemaVersion !== catalogVersion) fail('catalog_changed');
  const { mode } = command;
  if (!['ready', 'custom', 'blank'].includes(mode)) fail();
  const allowed = new Set(['catalogVersion', 'name', 'mode', ...(mode !== 'blank' ? ['activity', 'goal'] : []), ...(mode === 'ready' ? ['templateId', 'includeStarter'] : mode === 'custom' ? ['roleLabels'] : [])]);
  if (Object.keys(command).some(k => !allowed.has(k))) fail();
  const name = text(command.name, 80);
  const empty = { version: catalogVersion, mode, name, activity: null, goal: null, templateId: null, project: null, roleNotes: [] };
  if (mode === 'blank') return empty;
  if (!keyOf(catalog.activities, command.activity) || !keyOf(catalog.goals, command.goal)) fail();
  const base = { ...empty, activity: command.activity, goal: command.goal };
  if (mode === 'custom') {
    if (!Array.isArray(command.roleLabels) || command.roleLabels.length > 5) fail();
    const names = Array.from(command.roleLabels, s => text(s, 40));
    if (new Set(names.map(s => s.toLocaleLowerCase('ar-EG'))).size !== names.length) fail('duplicate_role');
    return { ...base, roleNotes: names.map(label => ({ label, kind: 'suggestion', detail: null })) };
  }
  const template = templateOf(catalog, command.templateId);
  if (!template || typeof command.includeStarter !== 'boolean') fail();
  return { ...base, templateId: template.id,
    roleNotes: template.roles.map(([label, kind, detail]) => ({ label, kind: kind === 'بشري' ? 'human_suggestion' : 'draft_agent_suggestion', detail })),
    project: command.includeStarter ? { name: template.project, tasks: template.tasks.map(([title, suggestedRole, doneWhen]) => ({ title, suggestedRole, doneWhen })) } : null };
}
