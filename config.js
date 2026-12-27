/* noema-academy — public configuration (committed to git, deployed to the website).
   Never put secrets here (no database password, no secret/service_role key). The Supabase publishable key is designed to be public: every table is protected by row-level security. */
window.NOEMA_CONFIG = {
  appName: 'Noema Academy',   // the app's display name (the identifiers: docs/adr/059)
  siteUrl: 'https://noema-academy.com',   // the website address (shown in the setup guides)
  supportEmail: 'support@noema-academy.com',   // where people write to the team for help (e.g. a school's domain record, Organisation › Branding)
  supabaseUrl: 'https://auth.noema-academy.com',              // Supabase project URL (= https://<project-ref>.supabase.co)
  supabaseKey: 'sb_publishable_S_atGDBBQBhEMyhOvFaXFE_rcCmG2UM',         // the project's PUBLISHABLE key (public by design; RLS protects data)
  autoBackupMinutes: 5,     // folder auto-backup interval (Chrome/Edge)
  askSubjectOnStart: false, // true: show the subject picker every time the app opens (each profile can change this)
  // onboarding: false,     // skip the first-time questions (what do you learn, which character)
  // shell: false,          // start on the subject picker instead of the frame's Today (a subject and a language course always open in the frame)
  // institutions: true, apiUrl: 'https://api.example.org',   // the institutions area (#/inst) and noema-api's address (docs/adr/054); noema-web sets both from NOEMA_INSTITUTIONS and NOEMA_API_URL
  // character: 'prism', lockCharacter: true,   // an organisation fixes the character (and the tutor) for everybody
};
