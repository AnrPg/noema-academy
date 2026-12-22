import { tenancyContract } from '../../ports/contract/tenancy.contract.ts';
import { memoryOutbox } from './dispatch.ts';
import { memoryTenancy } from './tenancy.ts';

tenancyContract('memory', () => memoryTenancy(memoryOutbox(() => Date.UTC(2026, 11, 22))).transact);
