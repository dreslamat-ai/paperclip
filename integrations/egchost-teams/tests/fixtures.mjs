export const newOwner = { kind: 'new_owner', hasWorkspace: false, hasInvite: false };
export const verified = principalId => ({ authenticated: true, verifiedEmail: true, kind: 'human', principalId });

/** Test-only enrollment store. Models locking and rollback; does not simulate production auth or SQL. */
export function fixture(accounts = { A: newOwner, B: newOwner }) {
  const rows = new Map(Object.entries(accounts).map(([id,state]) => [id,{ state, draft: null, receipt: null, workspace: null, activities: [] }]));
  const queues = new Map();
  const control = { failTaskInsert: false };
  function withLockedEnrollment(id, call) {
    const work = (queues.get(id) || Promise.resolve()).then(async () => {
      const row = structuredClone(rows.get(id) || {});
      const requireWorkspace = wid => { if (!wid || row.workspace?.id !== wid) throw Error('Cross-workspace writes are disallowed'); };
      const result = await call({
        getEnrollmentState: () => row.state,
        getReceipt: () => row.receipt,
        getDraft: () => row.draft,
        saveDraft: draft => { row.draft = draft; }, clearDraft: () => { row.draft = null; },
        createFirstWorkspace: setup => {
          if (row.workspace) throw Error('Duplicate workspace');
          const wid = `work-${id}`; row.workspace = { id:wid, ...setup, notes: [], project: null };
          row.state = { kind:'completed_owner',workspaceId:wid }; row.activities.push('workspace'); return wid;
        },
        saveRoleNotes: (wid,notes) => { requireWorkspace(wid); row.workspace.notes = notes; },
        createStarterProject: (wid,name) => { requireWorkspace(wid); row.workspace.project = { id:`project-${id}`,name,tasks:[] }; return row.workspace.project.id; },
        createUnassignedTasks: (wid,pid,tasks) => {
          requireWorkspace(wid); if (row.workspace.project?.id !== pid) throw Error('Wrong project');
          if (control.failTaskInsert) throw Error('Write rolled back');
          row.workspace.project.tasks = tasks.map(task=>({ ...task,assigneeId:null }));
        },
        recordReceipt: receipt => { requireWorkspace(receipt.workspaceId); if (row.receipt) throw Error('Duplicate receipt'); row.receipt=receipt; row.activities.push('receipt'); },
      });
      if (rows.has(id)) rows.set(id,row);
      return result;
    });
    queues.set(id, work.catch(()=>{}));
    return work;
  }
  return { withLockedEnrollment, control, read: id=>structuredClone(rows.get(id)) };
}
