// The stage label of an issue (ADR 0017): `agent:handover`, the one `agent:*` label an executor writes, when it hands
// the issue to a person. Every other `agent:*` label is removed when the work on the issue goes on or is merged.
// A label is a hint, never an authorization: a person can set it.

export const STAGES = ['handover'] as const;
export type Stage = (typeof STAGES)[number];

export const LABEL_PREFIX = 'agent:';
export const labelOf = (stage: Stage): string => `${LABEL_PREFIX}${stage}`;

export const STAGE_LABELS: Record<Stage, { color: string; description: string }> = {
  handover: { color: '5319e7', description: 'deliver: handed to a person' },
};

export type StageEvent = 'goes-on' | 'set-aside' | 'handed-over' | 'merged';

const AFTER: Record<StageEvent, Stage | undefined> = {
  'goes-on': undefined,
  'set-aside': 'handover',
  'handed-over': 'handover',
  merged: undefined,
};

/** The stage of an issue after the event; `undefined`: no `agent:*` label is left. */
export const stageAfter = (event: StageEvent): Stage | undefined => AFTER[event];

/** The stage the labels name; another `agent:*` label names none. */
export const stageOf = (labels: string[]): Stage | undefined => {
  const names = labels.map((name) => name.toLowerCase());
  return STAGES.find((stage) => names.includes(labelOf(stage)));
};
