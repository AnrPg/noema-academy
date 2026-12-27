/**
 * The quality-assurance template of the Hellenic Authority for Higher Education (HAHE, ΕΘΑΑΕ) for an undergraduate
 * programme in operation (U1-QA, docs/adr/106): the twelve sections of HAHE's "Standards for Quality Accreditation of New
 * Undergraduate Programmes in Operation" (July 2021), each with what the app can count — intake, progression, success and
 * drop-out, satisfaction, pass rates, graduates, the staff-student ratio (section 8's key performance indicators) — and
 * what the department writes itself (manual fields, listed by the gap check). Its titles in Greek, the standard's own
 * language, and in the other languages of the app.
 */
import type { QaField, QaTemplate } from '../../contracts/qa-exports.ts';

const f = (section: string, key: string, measure: QaField['measure'], required = true): QaField => ({
  key: `p${section}.${key}`,
  section,
  measure,
  required,
});

export const HAHE_PROGRAMME: QaTemplate = {
  id: 'hahe-programme@1',
  version: '1.0.0',
  standard: {
    name: 'HAHE',
    version: '2021-07',
    url: 'https://www.ethaae.gr/images/articles/protypa_pistopoiisis/Standards_-_New_Undergraduate_Programmes_in_Operation.pdf',
  },
  title: {
    el: 'ΕΘΑΑΕ: πιστοποίηση ποιότητας προγράμματος προπτυχιακών σπουδών σε λειτουργία',
    en: 'HAHE: quality accreditation of an undergraduate programme in operation',
    ru: 'HAHE (Греция): аккредитация качества действующей программы бакалавриата',
    de: 'HAHE (Griechenland): Qualitätsakkreditierung eines laufenden Bachelorstudiengangs',
    fr: 'HAHE (Grèce) : accréditation qualité d’un programme de licence en fonctionnement',
  },
  sections: [
    {
      id: '1',
      title: {
        el: 'Στρατηγικός σχεδιασμός, βιωσιμότητα και αειφορία του ακαδημαϊκού τμήματος',
        en: 'Strategic planning, feasibility and sustainability of the academic unit',
        ru: 'Стратегическое планирование, осуществимость и устойчивость академического подразделения',
        de: 'Strategische Planung, Machbarkeit und Nachhaltigkeit der akademischen Einheit',
        fr: 'Planification stratégique, faisabilité et pérennité de l’unité académique',
      },
    },
    {
      id: '2',
      title: {
        el: 'Πολιτική διασφάλισης ποιότητας του ιδρύματος και του ακαδημαϊκού τμήματος',
        en: 'Quality assurance policy of the institution and the academic unit',
        ru: 'Политика обеспечения качества учреждения и академического подразделения',
        de: 'Qualitätssicherungspolitik der Hochschule und der akademischen Einheit',
        fr: 'Politique d’assurance qualité de l’établissement et de l’unité académique',
      },
    },
    {
      id: '3',
      title: {
        el: 'Σχεδιασμός, έγκριση και παρακολούθηση της ποιότητας του προγράμματος',
        en: 'Design, approval and monitoring of the quality of the programme',
        ru: 'Разработка, утверждение и мониторинг качества программы',
        de: 'Gestaltung, Genehmigung und Beobachtung der Qualität des Studiengangs',
        fr: 'Élaboration, approbation et suivi de la qualité du programme',
      },
    },
    {
      id: '4',
      title: {
        el: 'Φοιτητοκεντρική μάθηση, διδασκαλία και αξιολόγηση των φοιτητών',
        en: 'Student-centred approach in learning, teaching and assessment of students',
        ru: 'Студентоцентрированный подход к обучению, преподаванию и оцениванию',
        de: 'Studierendenzentrierter Ansatz in Lernen, Lehre und Prüfung',
        fr: 'Approche centrée sur l’étudiant dans l’apprentissage, l’enseignement et l’évaluation',
      },
    },
    {
      id: '5',
      title: {
        el: 'Εισαγωγή, εξέλιξη, αναγνώριση ακαδημαϊκών προσόντων και απονομή τίτλων',
        en: 'Student admission, progression, recognition of academic qualifications and award of degrees',
        ru: 'Приём, продвижение, признание квалификаций и присвоение степеней',
        de: 'Zulassung, Studienverlauf, Anerkennung von Qualifikationen und Verleihung der Abschlüsse',
        fr: 'Admission, progression, reconnaissance des qualifications et délivrance des diplômes',
      },
    },
    {
      id: '6',
      title: {
        el: 'Επάρκεια και ποιότητα του διδακτικού προσωπικού',
        en: 'Competence and quality of the teaching staff',
        ru: 'Компетентность и качество преподавательского состава',
        de: 'Kompetenz und Qualität der Lehrenden',
        fr: 'Compétence et qualité du personnel enseignant',
      },
    },
    {
      id: '7',
      title: {
        el: 'Μαθησιακοί πόροι και υποστήριξη των φοιτητών',
        en: 'Learning resources and student support',
        ru: 'Учебные ресурсы и поддержка студентов',
        de: 'Lernressourcen und Betreuung der Studierenden',
        fr: 'Ressources pédagogiques et accompagnement des étudiants',
      },
    },
    {
      id: '8',
      title: {
        el: 'Συλλογή, ανάλυση και χρήση πληροφοριών για την οργάνωση και λειτουργία του προγράμματος',
        en: 'Collection, analysis and use of information for the organisation and operation of the programme',
        ru: 'Сбор, анализ и использование информации для организации и работы программы',
        de: 'Erhebung, Analyse und Nutzung von Informationen für Organisation und Betrieb des Studiengangs',
        fr: 'Collecte, analyse et utilisation de l’information pour l’organisation et le fonctionnement du programme',
      },
    },
    {
      id: '9',
      title: {
        el: 'Δημόσια πληροφόρηση για το πρόγραμμα',
        en: 'Public information concerning the programme',
        ru: 'Публичная информация о программе',
        de: 'Öffentliche Informationen zum Studiengang',
        fr: 'Information publique sur le programme',
      },
    },
    {
      id: '10',
      title: {
        el: 'Περιοδική εσωτερική αξιολόγηση του προγράμματος',
        en: 'Periodic internal review of the programme',
        ru: 'Периодическая внутренняя оценка программы',
        de: 'Regelmäßige interne Überprüfung des Studiengangs',
        fr: 'Évaluation interne périodique du programme',
      },
    },
    {
      id: '11',
      title: {
        el: 'Τακτική εξωτερική αξιολόγηση και πιστοποίηση του προγράμματος',
        en: 'Regular external evaluation and accreditation of the programme',
        ru: 'Регулярная внешняя оценка и аккредитация программы',
        de: 'Regelmäßige externe Evaluation und Akkreditierung des Studiengangs',
        fr: 'Évaluation externe et accréditation régulières du programme',
      },
    },
    {
      id: '12',
      title: {
        el: 'Παρακολούθηση της μετάβασης από το προηγούμενο πρόγραμμα στο νέο',
        en: 'Monitoring the transition from the previous programme to the new one',
        ru: 'Мониторинг перехода от прежней программы к новой',
        de: 'Begleitung des Übergangs vom bisherigen zum neuen Studiengang',
        fr: 'Suivi de la transition de l’ancien programme vers le nouveau',
      },
    },
  ],
  fields: [
    f('1', 'business_plan', 'manual'),
    f('1', 'learners_admitted', 'learners_admitted'),
    f('2', 'quality_policy', 'manual'),
    f('3', 'ects_required', 'ects_required'),
    f('3', 'courses_compulsory', 'courses_compulsory'),
    f('3', 'courses_elective', 'courses_elective'),
    f('3', 'ects_compulsory', 'ects_compulsory'),
    f('3', 'ects_elective', 'ects_elective'),
    f('3', 'max_term_ects', 'max_term_ects', false),
    f('4', 'grade_distribution', 'grade_distribution'),
    f('4', 'grade_mean', 'grade_mean'),
    f('4', 'attendance_rate', 'attendance_rate', false),
    f('5', 'learners_active', 'learners_active'),
    f('5', 'course_registrations', 'course_registrations'),
    f('5', 'ects_earned_per_learner', 'ects_earned_per_learner'),
    f('5', 'graduation_rule_published', 'graduation_rule_published'),
    f('5', 'graduates', 'graduates'),
    f('5', 'time_to_degree_months', 'time_to_degree_months'),
    f('6', 'teaching_staff', 'teaching_staff'),
    f('6', 'learners_per_teacher', 'learners_per_teacher'),
    f('7', 'resources', 'manual'),
    f('8', 'intake', 'learners_admitted'),
    f('8', 'progression', 'course_completion_rate'),
    f('8', 'success', 'pass_rate'),
    f('8', 'left', 'learners_left'),
    f('8', 'satisfaction', 'evaluation_likert_mean'),
    f('8', 'evaluation_answers', 'evaluation_answers'),
    f('8', 'sections_offered', 'sections_offered', false),
    f('8', 'lessons_held', 'lessons_held', false),
    f('9', 'pass_rate', 'pass_rate'),
    f('9', 'public_information', 'manual'),
    f('10', 'evaluations_held', 'evaluations_held'),
    f('10', 'evaluations_shown', 'evaluations_shown'),
    f('10', 'internal_review', 'manual'),
    f('11', 'external_evaluation', 'manual'),
    f('12', 'graduation_rule_versions', 'graduation_rule_versions', false),
    f('12', 'transition', 'manual'),
  ],
};
