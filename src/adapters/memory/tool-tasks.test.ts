/// <reference types="node" />
/** The published tool tasks in memory pass the ToolTaskSource contract (the bucket's adapter: src/adapters/storage). */
import { toolTaskSourceContract } from '../../ports/contract/tool-task-source.contract.ts';
import { memoryToolTasks } from './tool-tasks.ts';

toolTaskSourceContract('memory', memoryToolTasks);
