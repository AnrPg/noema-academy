/**
 * The workshop's examples (#/playground › Examples): two or three small programs per language to start from. An example opens as
 * a new project. Its title and line are words of the interface (engine.workshop.ex.<id>.title / .line in i18n/engine); the code
 * itself has no words a learner must read in their language (names and printed values only).
 */
import type { WorkshopLanguage } from './projects.ts';

export interface Example {
  readonly id: string;
  readonly language: WorkshopLanguage;
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  /** what the Input box starts with */
  readonly stdin?: string;
}

/* i18n-ignore-start (program text, not interface words) */
export const EXAMPLES: readonly Example[] = [
  {
    id: 'pyFact',
    language: 'python',
    entry: 'fact.py',
    files: {
      'fact.py':
        'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\n\nfor k in range(1, 6):\n    print(k, fact(k))\n',
    },
  },
  {
    id: 'pyInput',
    language: 'python',
    entry: 'main.py',
    stdin: 'Ada\n3',
    files: {
      'main.py': 'from helpers import greet\n\nname = input()\ntimes = int(input())\nfor _ in range(times):\n    print(greet(name))\n',
      'helpers.py': 'def greet(name):\n    return f"Hello, {name}!"\n',
    },
  },
  {
    id: 'pyData',
    language: 'python',
    entry: 'main.py',
    files: {
      'main.py':
        'import csv\n\nwith open("scores.csv") as f:\n    rows = list(csv.DictReader(f))\n\nbest = max(rows, key=lambda r: int(r["score"]))\nprint(len(rows), "rows; best:", best["name"], best["score"])\n',
      'scores.csv': 'name,score\nAna,82\nBen,90\nChen,95\n',
    },
  },
  {
    id: 'jsSort',
    language: 'javascript',
    entry: 'main.js',
    files: {
      'main.js':
        'const words = ["kiwi", "banana", "fig", "apple"];\nconst byLength = [...words].sort((a, b) => a.length - b.length);\nconsole.log(byLength.join(", "));\nconsole.log("longest:", byLength.at(-1));\n',
    },
  },
  {
    id: 'jsData',
    language: 'javascript',
    entry: 'main.js',
    files: {
      'main.js':
        'const people = readJson("people.json");\nconst adults = people.filter(p => p.age >= 18).map(p => p.name);\nconsole.log(adults.join(", "));\n',
      'people.json': '[{"name": "Ana", "age": 34}, {"name": "Ben", "age": 12}, {"name": "Chen", "age": 19}]\n',
    },
  },
  {
    id: 'tsPoints',
    language: 'typescript',
    entry: 'main.ts',
    files: {
      'main.ts':
        'type Point = { x: number; y: number };\n\nfunction dist(a: Point, b: Point): number {\n  return Math.hypot(a.x - b.x, a.y - b.y);\n}\n\nconsole.log(dist({ x: 0, y: 0 }, { x: 3, y: 4 }));\n',
    },
  },
  {
    id: 'tsGeneric',
    language: 'typescript',
    entry: 'main.ts',
    files: {
      'main.ts':
        'function firstOr<T>(items: T[], fallback: T): T {\n  return items.length ? items[0] : fallback;\n}\n\nconsole.log(firstOr([3, 1, 2], 0));\nconsole.log(firstOr<string>([], "none"));\n',
    },
  },
  {
    id: 'sqlJoin',
    language: 'sql',
    entry: 'query.sql',
    files: {
      'setup.sql':
        "CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT, year INTEGER);\nCREATE TABLE grades (id INTEGER PRIMARY KEY, student_id INTEGER REFERENCES students(id), course TEXT, score REAL);\nCREATE INDEX idx_grades_student ON grades(student_id);\nINSERT INTO students VALUES (1, 'Ana', 2), (2, 'Ben', 1), (3, 'Chen', 2), (4, 'Dara', 1);\nINSERT INTO grades (student_id, course, score) VALUES\n  (1, 'Algebra', 82), (1, 'Logic', 86), (2, 'Algebra', 75), (2, 'Logic', 90), (3, 'Algebra', 95), (3, 'Logic', 88);\n",
      'query.sql':
        'SELECT s.name, ROUND(AVG(g.score), 1) AS avg_score\nFROM students s\nJOIN grades g ON g.student_id = s.id\nWHERE s.year = 2\nGROUP BY s.id\nORDER BY avg_score DESC;\n',
    },
  },
  {
    id: 'sqlSub',
    language: 'sql',
    entry: 'query.sql',
    files: {
      'setup.sql':
        "CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT);\nCREATE TABLE grades (student_id INTEGER, score REAL);\nINSERT INTO students VALUES (1, 'Ana'), (2, 'Ben'), (3, 'Chen');\nINSERT INTO grades VALUES (1, 82), (2, 90), (3, 95), (3, 70);\n",
      'query.sql': 'SELECT name FROM students\nWHERE id IN (SELECT student_id FROM grades WHERE score >= 90)\nORDER BY name;\n',
    },
  },
];
/* i18n-ignore-end */

export const examplesOf = (lang: WorkshopLanguage): Example[] => EXAMPLES.filter(e => e.language === lang);

/** the SQL files that build the database before the query runs (setup.sql, schema.sql…) */
export const isSqlSetup = (name: string): boolean => /^(setup|schema)(\b.*)?\.sql$/i.test(name);
