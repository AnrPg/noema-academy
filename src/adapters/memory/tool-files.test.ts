/// <reference types="node" />
/** The published tool files in memory: the ToolFiles contract. */
import { toolFilesContract } from '../../ports/contract/tool-files.contract.ts';
import { memoryToolFiles } from './tool-files.ts';

toolFilesContract('memory', files => {
  const m = memoryToolFiles();
  for (const [key, list] of Object.entries(files)) {
    const [publisher, subject] = key.split('/') as [string, string];
    for (const b of list) m.put(publisher, subject, b);
  }
  return m;
});
