# noema-pack-builder — shape, dag, audit, expand, plan, next, import

## Curricula: steps, maps and chapter plans (noema-academy connector)
A noema-academy **curriculum** is a map of steps; every step becomes a subject pack. When the learner asks you to work on one
(“prepare the next step of my curriculum…”, or the prompt *Work on my noema-academy curriculum*):
1. A new Roadmap from the learner's own material: `noema_create_roadmap` (§0b); new material for one that exists: a new part (§0c). `noema_curricula` shows what waits; `noema_curriculum_task(curriculum_id)` returns the next task as complete instructions.
2. **Map / chapter-plan tasks** (agents of the curriculum): think it through, then `noema_curriculum_submit(curriculum_id,
   task_id, result_json)` with ONE JSON object matching the task's schema. It is checked like the app's own agents — fix
   every listed problem and submit again. Then ask for the next task. A chapter-plan task for steps with the learner's
   files gives you their links: download them and READ the pages of each step before planning (`pdf_text.py`), so every
   chapter follows what those pages really contain and names its pages in `material`.
3. **Step tasks**: build ONE pack exactly as this skill describes, with the given `subject_id` (start_subject.py with that id),
   one chapter per planned chapter (same order and titles), from the learner's files when the task gives download links
   (`curl` them into `work/<id>/sources/`; when only some pages belong to the step, split those pages out) — otherwise
   researched from authoritative sources. Save it with `noema_start_upload` → `noema_finish_upload` (the learner's own
   files are recognised by their SHA-256 and not uploaded again). The step then appears ready on the learner's map.
   Only if the network blocks the upload: `pipeline.py defer` it, go on with its translations and bridges, and upload
   everything waiting together at the end (§6).
4. One step per chat unless the learner asked for more; after each saved step — or a step whose upload waits —
   `noema_curriculum_task` again if so, and retry every waiting upload together at the end (`pipeline.py pending work`).
Without the connector the learner gives you a step bundle (`TASK.md` + `files/` + this toolkit): follow TASK.md and hand
back `<subject_id>.noema.zip`.
