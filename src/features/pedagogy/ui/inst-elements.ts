/**
 * The elements of the institutions area's screens of "catalog" (docs/adr/054): the lazy piece build/inst-catalog.js
 * (src/composition/inst-catalog-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "catalog" opens. The screens' entries (path, roles, parent) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { CatalogAxis } from './inst-axis.ts';
import { CatalogHome } from './inst-home.ts';
import { CatalogSearch } from './inst-search.ts';
import { CatalogTerm } from './inst-term.ts';

export const CATALOG_ELEMENTS: InstElements = {
  'noema-inst-catalog-home': CatalogHome,
  'noema-inst-catalog-search': CatalogSearch,
  'noema-inst-catalog-axis': CatalogAxis,
  'noema-inst-catalog-term': CatalogTerm,
};
