/**
 * The generic quality-assurance template (U1-QA, docs/adr/106): Part 1 of the Standards and Guidelines for Quality
 * Assurance in the European Higher Education Area (ESG), adopted by the ministers of the EHEA in Yerevan, May 2015 — the
 * ten standards of internal quality assurance, each with what the app can count for a programme and what the institution
 * writes itself (manual fields, listed by the gap check). The standards' titles in the five languages of the app.
 */
import type { QaField, QaTemplate } from '../../contracts/qa-exports.ts';

const f = (section: string, key: string, measure: QaField['measure'], required = true): QaField => ({
  key: `s${section.replace('.', '_')}.${key}`,
  section,
  measure,
  required,
});

export const ESG_2015: QaTemplate = {
  id: 'esg-2015@1',
  version: '1.0.0',
  standard: {
    name: 'ESG',
    version: '2015',
    url: 'https://www.enqa.eu/esg-standards-and-guidelines-for-quality-assurance-in-the-european-higher-education-area/',
  },
  title: {
    en: 'ESG 2015, Part 1: internal quality assurance of a programme',
    el: 'ESG 2015, Μέρος 1: εσωτερική διασφάλιση ποιότητας ενός προγράμματος',
    ru: 'ESG 2015, часть 1: внутреннее обеспечение качества программы',
    de: 'ESG 2015, Teil 1: interne Qualitätssicherung eines Studiengangs',
    fr: 'ESG 2015, partie 1 : assurance qualité interne d’un programme',
  },
  sections: [
    {
      id: '1.1',
      title: {
        en: 'Policy for quality assurance',
        el: 'Πολιτική διασφάλισης ποιότητας',
        ru: 'Политика обеспечения качества',
        de: 'Strategie zur Qualitätssicherung',
        fr: 'Politique d’assurance qualité',
      },
    },
    {
      id: '1.2',
      title: {
        en: 'Design and approval of programmes',
        el: 'Σχεδιασμός και έγκριση προγραμμάτων',
        ru: 'Разработка и утверждение программ',
        de: 'Gestaltung und Genehmigung von Studiengängen',
        fr: 'Élaboration et approbation des programmes',
      },
    },
    {
      id: '1.3',
      title: {
        en: 'Student-centred learning, teaching and assessment',
        el: 'Φοιτητοκεντρική μάθηση, διδασκαλία και αξιολόγηση',
        ru: 'Студентоцентрированное обучение, преподавание и оценивание',
        de: 'Studierendenzentriertes Lernen, Lehren und Prüfen',
        fr: 'Apprentissage, enseignement et évaluation centrés sur l’étudiant',
      },
    },
    {
      id: '1.4',
      title: {
        en: 'Student admission, progression, recognition and certification',
        el: 'Εισαγωγή, εξέλιξη, αναγνώριση και πιστοποίηση φοιτητών',
        ru: 'Приём, продвижение, признание и сертификация студентов',
        de: 'Zulassung, Studienverlauf, Anerkennung und Studienabschluss',
        fr: 'Admission, progression, reconnaissance et certification des étudiants',
      },
    },
    {
      id: '1.5',
      title: {
        en: 'Teaching staff',
        el: 'Διδακτικό προσωπικό',
        ru: 'Преподавательский состав',
        de: 'Lehrende',
        fr: 'Personnel enseignant',
      },
    },
    {
      id: '1.6',
      title: {
        en: 'Learning resources and student support',
        el: 'Μαθησιακοί πόροι και υποστήριξη φοιτητών',
        ru: 'Учебные ресурсы и поддержка студентов',
        de: 'Lernumgebung und Betreuung der Studierenden',
        fr: 'Ressources pour l’apprentissage et accompagnement des étudiants',
      },
    },
    {
      id: '1.7',
      title: {
        en: 'Information management',
        el: 'Διαχείριση πληροφοριών',
        ru: 'Управление информацией',
        de: 'Informationsmanagement',
        fr: 'Gestion de l’information',
      },
    },
    {
      id: '1.8',
      title: {
        en: 'Public information',
        el: 'Δημόσια πληροφόρηση',
        ru: 'Информирование общественности',
        de: 'Öffentliche Informationen',
        fr: 'Information du public',
      },
    },
    {
      id: '1.9',
      title: {
        en: 'On-going monitoring and periodic review of programmes',
        el: 'Συνεχής παρακολούθηση και περιοδική αναθεώρηση των προγραμμάτων',
        ru: 'Постоянный мониторинг и периодический пересмотр программ',
        de: 'Fortlaufende Beobachtung und regelmäßige Überprüfung der Studiengänge',
        fr: 'Suivi continu et évaluation périodique des programmes',
      },
    },
    {
      id: '1.10',
      title: {
        en: 'Cyclical external quality assurance',
        el: 'Περιοδική εξωτερική διασφάλιση ποιότητας',
        ru: 'Периодическое внешнее обеспечение качества',
        de: 'Regelmäßige externe Qualitätssicherung',
        fr: 'Processus externes d’assurance qualité réguliers',
      },
    },
  ],
  fields: [
    f('1.1', 'policy', 'manual'),
    f('1.2', 'ects_required', 'ects_required'),
    f('1.2', 'courses_compulsory', 'courses_compulsory'),
    f('1.2', 'courses_elective', 'courses_elective'),
    f('1.2', 'ects_compulsory', 'ects_compulsory'),
    f('1.2', 'ects_elective', 'ects_elective'),
    f('1.2', 'max_term_ects', 'max_term_ects', false),
    f('1.2', 'graduation_rule_published', 'graduation_rule_published'),
    f('1.3', 'final_grades', 'final_grades'),
    f('1.3', 'pass_rate', 'pass_rate'),
    f('1.3', 'grade_mean', 'grade_mean', false),
    f('1.3', 'grade_distribution', 'grade_distribution'),
    f('1.3', 'attendance_rate', 'attendance_rate', false),
    f('1.3', 'evaluation_answers', 'evaluation_answers'),
    f('1.3', 'evaluation_likert_mean', 'evaluation_likert_mean'),
    f('1.4', 'learners_admitted', 'learners_admitted'),
    f('1.4', 'learners_active', 'learners_active'),
    f('1.4', 'learners_left', 'learners_left'),
    f('1.4', 'course_registrations', 'course_registrations'),
    f('1.4', 'course_completion_rate', 'course_completion_rate'),
    f('1.4', 'ects_earned_per_learner', 'ects_earned_per_learner'),
    f('1.4', 'graduates', 'graduates'),
    f('1.4', 'time_to_degree_months', 'time_to_degree_months'),
    f('1.5', 'teaching_staff', 'teaching_staff'),
    f('1.5', 'learners_per_teacher', 'learners_per_teacher'),
    f('1.6', 'resources', 'manual'),
    f('1.7', 'sections_offered', 'sections_offered'),
    f('1.7', 'lessons_held', 'lessons_held', false),
    f('1.8', 'public_information', 'manual'),
    f('1.9', 'evaluations_held', 'evaluations_held'),
    f('1.9', 'evaluations_shown', 'evaluations_shown'),
    f('1.9', 'graduation_rule_versions', 'graduation_rule_versions', false),
    f('1.9', 'review', 'manual'),
    f('1.10', 'external_review', 'manual'),
  ],
};
