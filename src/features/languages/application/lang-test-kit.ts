/// <reference types="node" />
/** The mini course of the tests (tests/fixtures/lang-mini: ar, he, zh, de) for the application services' tests. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as N from '../domain/lang-api.ts';
import type { Course, Learner } from '../domain/lang-types.ts';

const MINI = path.join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'fixtures', 'lang-mini');
const read = (rel: string): unknown => {
  const p = path.join(MINI, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as unknown) : null;
};
const list = (rel: string): string[] => {
  const p = path.join(MINI, rel);
  return existsSync(p)
    ? readdirSync(p)
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
};

export const LANG = N;
export const miniCourse = (): Course => N.course(N.readCourse(read, list));
export const miniLearner = (C: Course): Learner => N.newLearner(C);
