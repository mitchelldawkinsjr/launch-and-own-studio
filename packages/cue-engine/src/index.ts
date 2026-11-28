import {
  AUTOMATIC_CUE_DENYLIST,
  type Cue,
  type CueEngine,
  type CueExecutionPlan,
  type CueMode,
} from '@laos/contracts';

const seen = new Set<string>();

export function resetCueDedupe(): void {
  seen.clear();
}

export const cueEngine: CueEngine = {
  planForSection({ sectionId, visit, cues, mode }) {
    if (mode === 'manual') return null;
    const executionId = `${sectionId}:${visit}`;
    if (seen.has(executionId)) return null;
    seen.add(executionId);

    let list: Cue[] = [...cues];
    if (mode === 'automatic') {
      list = list.filter((c) => !AUTOMATIC_CUE_DENYLIST.has(c.type));
    }
    // Assisted: return plan for explicit Apply; automatic: same allowlisted set
    return { executionId, sectionId, visit, cues: list } satisfies CueExecutionPlan;
  },
};

export function shouldPauseForManualDemo(mode: string | null | undefined): boolean {
  return mode === 'manual-demo';
}
