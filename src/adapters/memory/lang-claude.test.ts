/// <reference types="node" />
import { langClaudeContract } from '../../ports/contract/lang-claude.contract.ts';
import { memoryInbox, memoryLlm } from './lang-claude.ts';

langClaudeContract('memory', (answer, rows) => {
  const llm = memoryLlm(null);
  llm.keys.set('a1', 'claude');
  llm.answers.push(answer);
  const inbox = memoryInbox('u_1');
  for (const r of rows) inbox.table.set(r.key, r);
  return { llm, inbox };
});
