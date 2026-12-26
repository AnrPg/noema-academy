/**
 * The teaching simulation engines (docs/adr/062, 063, 092): plugins of kind `simulation` (docs/adr/020). Each has a manifest
 * (data) and an engine (pure code, src/contracts/tdev.ts SimulationEngine). The composition root hands them to the
 * teacher-dev feature (src/features/teacher-dev/application/training.ts); a scenario names the engine it runs on.
 */
import type { PluginManifest } from '../../plugins/index.ts';
import type { EngineId, SimulationEngine } from '../../contracts/tdev.ts';
import { dialogueEngine } from './dialogue.ts';
import { diagnosisEngine } from './diagnosis.ts';
import { classroomEngine } from './classroom.ts';
import { practicumEngine } from './practicum.ts';

const manifest = (id: EngineId): PluginManifest => ({
  id,
  kind: 'simulation',
  version: `${id.slice(id.lastIndexOf('@') + 1)}.0.0`,
  needs: [],
  provides: ['simulation:' + id],
  // its texts come from the scenarios (five languages each); the engine shows none of its own
  locales: [],
});

export const TEACHING_ENGINES: readonly { readonly manifest: PluginManifest; readonly engine: SimulationEngine }[] = Object.freeze([
  { manifest: manifest('dialogue@1'), engine: dialogueEngine },
  { manifest: manifest('diagnosis@1'), engine: diagnosisEngine },
  { manifest: manifest('classroom@1'), engine: classroomEngine },
  { manifest: manifest('practicum@1'), engine: practicumEngine },
]);

/** The engines by id, as the feature takes them. */
export const teachingEngines = (): ReadonlyMap<string, SimulationEngine> => new Map(TEACHING_ENGINES.map(e => [e.engine.id, e.engine]));
