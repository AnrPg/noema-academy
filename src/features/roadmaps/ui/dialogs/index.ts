/**
 * The Roadmap dialogs (from engine/curmap.js): a new Roadmap and its planning, subjects the learner already has on steps,
 * a step's editor and its sources, importing a map, a Roadmap's settings and export, the Claude setup. `roadmapDialogs(data)`
 * is their API (NoemaShell.roadmaps; window.NoemaCurMap while the older screens call it by that name).
 */
import type { I18n } from '../../../../ports/i18n.ts';
import type { SubjectChoice } from '../../domain/dialogs.ts';
import type { Roadmap, Step } from '../../domain/model.ts';
import type { StepStatus } from '../../domain/status.ts';
import type { RoadmapsData } from '../data.ts';
import { NoemaRoadmapAiPick, NoemaRoadmapClaudeSetup, NoemaRoadmapKeys } from './ai-pick.ts';
import { NoemaRoadmapAttach, NoemaRoadmapAttachMany, type AttachDone } from './attach.ts';
import { NoemaRoadmapImport } from './import-map.ts';
import { NoemaRoadmapNew } from './new-roadmap.ts';
import { stepAttach } from './open.ts';
import { NoemaRoadmapProgress } from './progress.ts';
import { exportRoadmap, NoemaRoadmapSettings } from './settings.ts';
import { NoemaRoadmapStepEditor } from './step-editor.ts';
import { NoemaRoadmapStepSources } from './step-sources.ts';

export const DIALOG_ELEMENTS = {
  'noema-roadmap-keys': NoemaRoadmapKeys,
  'noema-roadmap-ai-pick': NoemaRoadmapAiPick,
  'noema-roadmap-claude-setup': NoemaRoadmapClaudeSetup,
  'noema-roadmap-new': NoemaRoadmapNew,
  'noema-roadmap-progress': NoemaRoadmapProgress,
  'noema-roadmap-attach': NoemaRoadmapAttach,
  'noema-roadmap-attach-many': NoemaRoadmapAttachMany,
  'noema-roadmap-step-editor': NoemaRoadmapStepEditor,
  'noema-roadmap-step-sources': NoemaRoadmapStepSources,
  'noema-roadmap-import': NoemaRoadmapImport,
  'noema-roadmap-settings': NoemaRoadmapSettings,
} as const;

declare global {
  interface HTMLElementTagNameMap {
    'noema-roadmap-keys': NoemaRoadmapKeys;
    'noema-roadmap-ai-pick': NoemaRoadmapAiPick;
    'noema-roadmap-claude-setup': NoemaRoadmapClaudeSetup;
    'noema-roadmap-new': NoemaRoadmapNew;
    'noema-roadmap-progress': NoemaRoadmapProgress;
    'noema-roadmap-attach': NoemaRoadmapAttach;
    'noema-roadmap-attach-many': NoemaRoadmapAttachMany;
    'noema-roadmap-step-editor': NoemaRoadmapStepEditor;
    'noema-roadmap-step-sources': NoemaRoadmapStepSources;
    'noema-roadmap-import': NoemaRoadmapImport;
    'noema-roadmap-settings': NoemaRoadmapSettings;
  }
}

/** The dialogs' API (the names and arguments window.NoemaCurMap keeps). */
export interface RoadmapDialogs {
  create(account: string): void;
  importMap(account: string): void;
  progress(account: string, c: Roadmap, o?: { start?: boolean }): void;
  planNow(account: string, roadmapId: string): void;
  /** in a step's subject: its Roadmap, the step and its status (null: not a step of a Roadmap here) */
  nodeInfo(
    account: string,
    ref: { id?: string; node?: string } | null | undefined,
  ): { c: Roadmap; n: Step; st: StepStatus | undefined } | null;
  editStep(
    account: string,
    roadmapId: string,
    id: string | null,
    o?: { mode?: 'edit' | 'review' | 'add'; onDone?: (id?: string | null) => void },
  ): void;
  attachDialog(
    account: string,
    o?: { cid?: string | null; nid?: string | null; subject?: SubjectChoice | null; onDone?: (d: AttachDone) => void },
  ): Promise<void>;
  attachMany(account: string, roadmapId: string, o?: { onDone?: (attached: number) => void }): Promise<void>;
  replanNow(account: string, roadmapId: string, stepId: string): Promise<void>;
  stepSources(account: string, roadmapId: string, stepId: string): void;
  setupClaude(account: string): void;
  settings(account: string, roadmapId: string, o?: { onGone?: () => void }): void;
  exportMap(account: string, roadmapId: string): void;
}

/** Defines the dialogs' elements once (again: nothing happens). */
export function defineRoadmapDialogs(registry: CustomElementRegistry = customElements): void {
  for (const [tag, ctor] of Object.entries(DIALOG_ELEMENTS)) if (!registry.get(tag)) registry.define(tag, ctor);
}

export function roadmapDialogs(data: RoadmapsData, i18n: I18n): RoadmapDialogs {
  const P = (): RoadmapsData['dialogs'] => data.dialogs;
  const api: RoadmapDialogs = {
    create: acc => {
      NoemaRoadmapNew.open(P(), acc);
    },
    importMap: acc => {
      NoemaRoadmapImport.open(P(), acc);
    },
    progress: (acc, c, o = {}) => {
      NoemaRoadmapProgress.open(P(), acc, c, o);
    },
    planNow: (acc, cid) => {
      NoemaRoadmapProgress.planNow(P(), k => i18n.t(k), acc, data.roadmap(acc, cid));
    },
    nodeInfo: (acc, ref) => {
      const c = ref?.id ? data.roadmap(acc, ref.id) : null,
        n = c && ref?.node ? c.nodes[ref.node] : undefined;
      return c && n && ref?.node ? { c, n, st: P().nodeStatus(acc, c, ref.node) } : null;
    },
    editStep: (acc, cid, id, o = {}) => {
      NoemaRoadmapStepEditor.open(P(), acc, cid, id, o);
    },
    attachDialog: async (acc, o = {}) => {
      await NoemaRoadmapAttach.open(P(), acc, o);
    },
    attachMany: (acc, cid, o = {}) => NoemaRoadmapAttachMany.open(P(), acc, cid, o),
    replanNow: (acc, cid, nid) => stepAttach(data, i18n).replanNow(acc, cid, nid),
    stepSources: (acc, cid, id) => {
      NoemaRoadmapStepSources.open(P(), acc, cid, id, data.roadmap(acc, cid));
    },
    setupClaude: acc => {
      NoemaRoadmapClaudeSetup.open(P(), acc);
    },
    settings: (acc, cid, o = {}) => {
      NoemaRoadmapSettings.open(P(), acc, data.roadmap(acc, cid), o);
    },
    exportMap: (acc, cid) => {
      exportRoadmap(P(), data.roadmap(acc, cid), cid);
    },
  };
  return Object.freeze(api);
}

export type { AttachDone };
export {
  NoemaRoadmapAiPick,
  NoemaRoadmapAttach,
  NoemaRoadmapAttachMany,
  NoemaRoadmapClaudeSetup,
  NoemaRoadmapImport,
  NoemaRoadmapKeys,
  NoemaRoadmapNew,
  NoemaRoadmapProgress,
  NoemaRoadmapSettings,
  NoemaRoadmapStepEditor,
  NoemaRoadmapStepSources,
};
