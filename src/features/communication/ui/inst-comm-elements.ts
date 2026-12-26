/**
 * The elements of the institutions area's screens of "comm" (docs/adr/082, 088): the lazy piece build/inst-comm.js
 * (src/composition/inst-comm-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "comm" opens. The screens' entries (path, roles, nav) are in ./inst-comm.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { CommAnnounce } from './inst-comm-announce.ts';
import { CommConversation, CommMessages } from './inst-comm-messages.ts';
import { CommOffice } from './inst-comm-office.ts';
import { CommProfile, CommProfileCard, CommStaffProfile } from './inst-comm-profile.ts';

export const COMM_ELEMENTS: InstElements = {
  'noema-inst-comm-messages': CommMessages,
  'noema-inst-comm-conversation': CommConversation,
  'noema-inst-comm-announce': CommAnnounce,
  'noema-inst-comm-office': CommOffice,
  'noema-inst-comm-profile': CommProfile,
  'noema-inst-comm-staff': CommStaffProfile,
  'noema-inst-comm-card': CommProfileCard,
};
