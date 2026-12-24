/**
 * The learner's linked tools as the screens get them (src/ports/tool.ts ToolLinks): the application service
 * (src/features/tool-tasks/application/links.ts, over DeviceSecrets, ToolPlaces and the check through our API). How to open
 * Settings › Accounts (an address of the frame) is not the port's: the runtime gets it as its own option (review T15,
 * src/composition/tools-piece.ts).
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

export type ToolLinksImpl = ToolLinksService;

export function createToolLinks(d: ToolLinksDeps): ToolLinksImpl {
  return createToolLinksService(d);
}
