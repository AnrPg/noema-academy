/// <reference types="node" />
/** The memory pedagogy catalogue passes the PedagogyCatalogStore contract. */
import { pedagogyContract } from '../../ports/contract/pedagogy.contract.ts';
import { memoryOutbox } from './dispatch.ts';
import { memoryPedagogyCatalog, memoryPedagogyTx } from './pedagogy.ts';

pedagogyContract('memory', () =>
  Promise.resolve(
    memoryPedagogyTx(
      memoryPedagogyCatalog(),
      memoryOutbox(() => 0),
    ),
  ),
);
