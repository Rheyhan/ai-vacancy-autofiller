import { form } from './form.js';
import { agentDecide, exact } from './suggest.js';

let activeRun = null;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function saveAgentState(state) {
  await chrome.storage.local.set({ agentState: state });
}

async function runAgentLoop(run, { tabId, settings, profile, useAi }) {
  const maxSteps = 8;
  const filledItems = [];
  const history = [];
  const failedSignatures = new Set();
  const skippedKeys = new Set();
  const buttonClicks = new Map();
  let lastHost = '';
  let lastUnfilled = [];
  let finalNote = '';

  const stateBase = () => ({
    runId: run.id,
    tabId,
    host: lastHost,
    filledItems,
    unfilledFields: lastUnfilled,
    history,
    maxSteps,
  });

  try {
    for (let step = 1; step <= maxSteps; step++) {
      if (run.aborted) break;

      const [obsDoc] = await chrome.scripting.executeScript({
        target: { tabId },
        func: form,
        args: [{ mode: 'observe' }],
      });

      const obs = obsDoc?.result;
      if (!obs) break;
      lastHost = obs.host || lastHost;

      const allFields = obs.fields || [];
      const buttons = (obs.buttons || []).filter(b => (buttonClicks.get(`${b.section}::${b.label}`) || 0) < 3);
      const openOptions = obs.openOptions || [];

      lastUnfilled = allFields.map(f => ({ label: f.label, section: f.section, type: f.type }));

      if (!allFields.length && !buttons.length && !openOptions.length) {
        finalNote = 'No more fillable fields on the page.';
        break;
      }

      await saveAgentState({
        ...stateBase(),
        status: 'running',
        step,
        message: `Step ${step}: Observing ${allFields.length} open fields on ${lastHost}...`,
      });

      if (run.aborted) break;

      // 1. Exact-match fast pass on visible fields
      const exactActions = [];
      const exactIds = new Set();
      for (const f of allFields) {
        const val = exact(profile, f);
        if (!val) continue;
        const sig = `${f.section}::${f.label}::${val}`;
        if (failedSignatures.has(sig)) continue;
        exactActions.push({
          action: 'fill',
          id: f.id,
          value: val,
          label: f.label,
          section: f.section,
          source: 'exact',
        });
        exactIds.add(f.id);
      }

      // 2. Filter unresolved fields not previously skipped in this pass
      const unresolvedAll = allFields.filter(f => !exactIds.has(f.id));
      const candidateFields = unresolvedAll.filter(
        f => !skippedKeys.has(`${f.section}::${f.label}::${f.type}`)
      );

      let aiActions = [];
      let aiNote = '';
      let aiDone = false;

      if (useAi && (candidateFields.length > 0 || buttons.length > 0 || openOptions.length > 0)) {
        await saveAgentState({
          ...stateBase(),
          status: 'running',
          step,
          message: `Step ${step}: AI planning (${Math.min(candidateFields.length, 20)} of ${unresolvedAll.length} fields)...`,
        });

        const decision = await agentDecide(
          settings,
          profile,
          { ...obs, fields: candidateFields, buttons, openOptions },
          history
        );

        aiNote = decision.note || '';
        aiDone = decision.done;

        const actedFieldIds = new Set();
        for (const act of decision.actions) {
          if (act.action === 'fill') {
            const sig = `${act.section || ''}::${act.label}::${act.value}`;
            if (!failedSignatures.has(sig)) {
              aiActions.push(act);
              actedFieldIds.add(act.id);
            }
          } else if (act.action === 'click') {
            const sig = `click::${act.label}`;
            if (!failedSignatures.has(sig)) aiActions.push(act);
          }
        }

        // Mark fields from the inspected 20-field slice that AI skipped so next step advances further down the form.
        for (const f of candidateFields.slice(0, 20)) {
          if (!actedFieldIds.has(f.id)) {
            skippedKeys.add(`${f.section}::${f.label}::${f.type}`);
          }
        }
      }

      const actions = [...exactActions, ...aiActions];
      if (!actions.length) {
        if (useAi && candidateFields.length > 20) {
          // More uninspected fields remain beyond the 20-field slice; advance to them.
          continue;
        }
        finalNote = aiNote || 'Finished matching supported fields.';
        break;
      }

      if (run.aborted) break;

      await saveAgentState({
        ...stateBase(),
        status: 'running',
        step,
        message: `Step ${step}: Applying ${actions.length} actions to ${lastHost}...`,
      });

      const [actDoc] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [obsDoc.documentId] },
        func: form,
        args: [{ mode: 'act', token: obs.token, actions }],
      });

      if (actDoc?.result === -1) {
        finalNote = 'Page changed mid-step. Re-run agent if needed.';
        break;
      }

      const results = Array.isArray(actDoc?.result) ? actDoc.result : [];
      let anyProgress = false;

      for (let i = 0; i < actions.length; i++) {
        const act = actions[i];
        const res = results[i] || { ok: false };
        history.push({
          step,
          action: act.action,
          label: act.label,
          value: act.value,
          ok: !!res.ok,
        });

        if (res.ok) {
          anyProgress = true;
          if (act.action === 'fill') {
            filledItems.push({
              label: act.label,
              section: act.section || '',
              value: act.value,
              source: act.source || 'AI',
              step,
            });
          } else if (act.action === 'click') {
            const btnKey = `${act.section || ''}::${act.label}`;
            buttonClicks.set(btnKey, (buttonClicks.get(btnKey) || 0) + 1);
            // Reset skippedKeys when new DOM content may have appeared from Add/Save/Option click
            skippedKeys.clear();
          }
        } else {
          const sig =
            act.action === 'click'
              ? `click::${act.label}`
              : `${act.section || ''}::${act.label}::${act.value}`;
          failedSignatures.add(sig);
        }
      }

      // Allow Vue/React/Workday conditional fields & cascading dropdowns to settle
      await sleep(450);

      // Re-observe once if no more actions or if AI signaled done and no more uninspected fields remain
      const remainingCandidateCount = unresolvedAll.filter(
        f => !skippedKeys.has(`${f.section}::${f.label}::${f.type}`)
      ).length;

      if (!anyProgress && remainingCandidateCount <= 20) {
        finalNote = aiNote || 'No further changes could be applied.';
        break;
      }
      if (aiDone && remainingCandidateCount === 0 && exactActions.length === 0) {
        finalNote = aiNote || 'Completed all supported fields.';
        break;
      }
    }

    // Final observation snapshot so unfilledFields is completely up to date
    if (!run.aborted) {
      try {
        const [finalObs] = await chrome.scripting.executeScript({
          target: { tabId },
          func: form,
          args: [{ mode: 'observe' }],
        });
        if (finalObs?.result?.fields) {
          lastUnfilled = finalObs.result.fields.map(f => ({
            label: f.label,
            section: f.section,
            type: f.type,
          }));
        }
      } catch {
        // Keep last known unfilled list.
      }
    }

    await saveAgentState({
      ...stateBase(),
      status: run.aborted ? 'stopped' : 'done',
      step: history.length ? history[history.length - 1].step : 1,
      message: run.aborted
        ? `Stopped. Filled ${filledItems.length} fields.`
        : finalNote || `Filled ${filledItems.length} fields. Review the page before submitting.`,
      finishedAt: Date.now(),
    });
  } catch (err) {
    await saveAgentState({
      ...stateBase(),
      status: 'error',
      message: err?.message || 'Agent encountered an error.',
      finishedAt: Date.now(),
    });
  } finally {
    if (activeRun?.id === run.id) activeRun = null;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  // UI opens via action default_popup.
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'START_AGENT') {
    if (activeRun) activeRun.aborted = true;
    const run = { id: crypto.randomUUID(), aborted: false };
    activeRun = run;
    runAgentLoop(run, msg);
    sendResponse({ started: true, runId: run.id });
    return false;
  }
  if (msg?.type === 'STOP_AGENT') {
    if (activeRun) activeRun.aborted = true;
    sendResponse({ stopping: true });
    return false;
  }
});
