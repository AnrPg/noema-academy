/**
 * The elements of the institutions area's screens of "grad" (docs/adr/103): the lazy piece build/inst-grad.js
 * (src/composition/inst-grad-piece.ts) hands them to the area's frame. Their entries (path, roles, nav) are in ./grad-inst.ts.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { GradAudit } from './grad-audit.ts';
import { GradRules } from './grad-rules.ts';
import { GradTranscript } from './grad-transcript.ts';
import { GradTranscripts } from './grad-transcripts.ts';
import { GradWhatIf } from './grad-whatif.ts';

export const GRAD_ELEMENTS: InstElements = {
  'noema-inst-grad-rules': GradRules,
  'noema-inst-grad-transcripts': GradTranscripts,
  'noema-inst-grad-audit': GradAudit,
  'noema-inst-grad-whatif': GradWhatIf,
  'noema-inst-grad-transcript': GradTranscript,
};
