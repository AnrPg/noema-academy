/** ToolPlaces in memory (src/ports/tool-places.ts): the reference adapter and the tests' stand-in. */
import { readToolPlaces, withToolPlace, type ToolPlaces } from '../../ports/tool-places.ts';

export function memoryToolPlaces(): ToolPlaces {
  let all: Record<string, Record<string, 'emulator' | 'account'>> = {};
  return {
    all: () => readToolPlaces(all),
    set(subject, tool, place) {
      all = withToolPlace(all, subject, tool, place);
    },
  };
}
