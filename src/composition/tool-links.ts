/**
 * The learner's linked tools as the screens get them (src/ports/tool.ts ToolLinks): the application service
 * (src/features/tool-tasks/application/links.ts, over DeviceSecrets, ToolPlaces and the check through our API) with what only
 * the composition knows — how to open Settings › Linked tools (`manage`, an address of the frame).
 */
import { createToolLinksService, type ToolLinksDeps, type ToolLinksService } from '../features/tool-tasks/application/links.ts';

export {
  LINK_TEST_ACTIVITY,
  LOCALSTACK_DEFAULT,
  hostOf,
  linkLabel,
  linkProblem,
  maskSecret,
  originOf,
  storageError,
  tokenExpiry,
} from '../features/tool-tasks/application/links.ts';

export interface ToolLinksImpl extends ToolLinksService {
  manage?(tool?: string): void;
}

export function createToolLinks(d: ToolLinksDeps & { readonly manage?: (tool?: string) => void }): ToolLinksImpl {
  const s = createToolLinksService(d);
  return d.manage ? { ...s, manage: d.manage } : s;
}
