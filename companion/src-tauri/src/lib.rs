//! The Noema Companion (docs/adr/083; plan phase 6): a local helper on the learner's computer that lets the Noema web app
//! check work done in programs there (Autodesk Fusion through our add-in, Blender through the same probe as the server).
//! It serves a small HTTP API on loopback to the allowed Noema origins only, after pairing, and never runs a shell, reads
//! outside the folders the learner granted, writes into a design, or holds a tool's credential (§1d).
pub mod api;
pub mod app;
pub mod bridge;
pub mod core;
pub mod error;
pub mod events;
pub mod files;
pub mod headless;
pub mod identity;
pub mod limits;
pub mod origin;
pub mod pair;
pub mod paths;
pub mod probe;
pub mod programs;
pub mod ratelimit;
pub mod schema;
pub mod secrets;
pub mod server;
pub mod shapes;
pub mod store;
pub mod token;

/// The catalogue names to try for a system locale, most general first ("pt-BR" → en, pt, pt-BR); the UI's 15 locales use
/// these names (i18n/companion/*.arb).
pub fn i18n_candidates(loc: &str) -> Vec<String> {
    let loc = loc.replace('_', "-");
    let mut v = vec!["en".to_string()];
    let lang = loc.split('-').next().unwrap_or("en").to_ascii_lowercase();
    let mapped = match lang.as_str() {
        "zh" if loc.contains("Hant") || loc.ends_with("TW") || loc.ends_with("HK") || loc.ends_with("MO") => "zh-Hant",
        "zh" => "zh-Hans",
        "pt" => "pt-PT",
        "es" => "es-ES",
        "ar" => "ar-EG",
        other => other,
    };
    if mapped != "en" {
        v.push(mapped.to_string());
    }
    v
}
