import catalog from './catalog.json' with { type: 'json' };
import { onboardingPlan, restoreDraft, WizardProblem } from './team-model.mjs';

export const outcome = Object.freeze({ wizard: 'wizard', completed: 'completed', ineligible: 'ineligible', unavailable: 'unavailable' });
const actorId = session => {
  if (session?.authenticated !== true || session.verifiedEmail !== true || session.kind !== 'human' || typeof session.principalId !== 'string' || !session.principalId) {
    throw new WizardProblem('sign_in_required');
  }
  return session.principalId;
};
const validKey = key => typeof key === 'string' && /^[a-zA-Z0-9_-]{20,96}$/.test(key);
const eligible = state => state?.kind === 'new_owner' && state.hasWorkspace === false && state.hasInvite === false;

/** These methods are not a route. The verified-enrollment overlay supplies session and a locked DB adapter. */
export function createOnboarding({ enabled = false, store } = {}) {
  function run(session, transaction) {
    if (enabled !== true || !store) throw new WizardProblem('unavailable');
    return store.withLockedEnrollment(actorId(session), transaction);
  }
  return Object.freeze({
    open(session) {
      return run(session, async tx => {
        const state = await tx.getEnrollmentState();
        const receipt = await tx.getReceipt();
        if (receipt && state?.kind === 'completed_owner' && state.workspaceId === receipt.workspaceId) return { status: outcome.completed, workspaceId: receipt.workspaceId };
        // A receipt whose workspace is no longer this owner's cannot start a second setup; save and confirm refuse it too.
        if (receipt || !eligible(state)) return { status: outcome.ineligible };
        const stored = await tx.getDraft();
        return { status: outcome.wizard, draft: restoreDraft(catalog, stored?.draft), revision: stored?.revision ?? 0 };
      });
    },
    saveDraft(session, draft, revision) {
      return run(session, async tx => {
        if (!eligible(await tx.getEnrollmentState()) || await tx.getReceipt()) throw new WizardProblem('ineligible');
        if (!Number.isSafeInteger(revision) || revision < 0) throw new WizardProblem('invalid_input');
        const stored = await tx.getDraft();
        if ((stored?.revision ?? 0) !== revision) throw new WizardProblem('draft_conflict');
        await tx.saveDraft({ draft: restoreDraft(catalog, draft), revision: revision + 1 });
        return { revision: revision + 1 };
      });
    },
    confirm(session, request) {
      return run(session, async tx => {
        if (!request || !validKey(request.confirmationId) || !Number.isSafeInteger(request.revision) || request.revision < 0) throw new WizardProblem('invalid_input');
        const plan = onboardingPlan(catalog, request.command);
        const canonical = JSON.stringify(plan);
        const state = await tx.getEnrollmentState();
        const receipt = await tx.getReceipt();
        if (receipt) {
          if (state?.kind !== 'completed_owner' || state.workspaceId !== receipt.workspaceId) throw new WizardProblem('ineligible');
          if (receipt.canonical === canonical) return { workspaceId: receipt.workspaceId, replayed: true };
          throw new WizardProblem('already_completed');
        }
        if (!eligible(state)) throw new WizardProblem('ineligible');
        const draftRevision = (await tx.getDraft())?.revision ?? 0;
        if (request.revision !== draftRevision) throw new WizardProblem('draft_conflict');

        // Every method below must use the same DB transaction. No existing workspace is accepted as input.
        const workspaceId = await tx.createFirstWorkspace({ name: plan.name, activity: plan.activity, goal: plan.goal });
        await tx.saveRoleNotes(workspaceId, plan.roleNotes);
        if (plan.project) {
          const projectId = await tx.createStarterProject(workspaceId, plan.project.name);
          await tx.createUnassignedTasks(workspaceId, projectId, plan.project.tasks);
        }
        await tx.recordReceipt({ workspaceId, confirmationId: request.confirmationId, canonical, catalogVersion: plan.version, templateId: plan.templateId });
        await tx.clearDraft();
        return { workspaceId, replayed: false };
      });
    },
  });
}
