#!/usr/bin/env python3
"""The noema-academy plugin packages (docs/RAG.md §10, docs/CLAUDE_CONNECTOR.md): the connector + every skill in one install.

  python3 tools/build.py plugins      → dist/plugins/noema-academy-claude-plugin.zip   (Claude Code / Claude Desktop plugin)
                                        dist/plugins/noema-academy-codex-plugin.zip    (OpenAI Codex plugin + a local marketplace)
  (python3 tools/build.py site puts both in the website's downloads/ too)

Each holds the MCP connector (https://noema-academy.com/mcp — sign-in by OAuth on first use) and the skills
noema-pack-builder, noema-language-builder (both as tools/build.py builds them), noema-sources (skill/noema-sources +
the extraction script scripts/source_pages.py), noema-tutor (skill/noema-tutor), noema-corpus-roadmap (skill/noema-corpus-roadmap + references/CORPUS_ROADMAP.md) and noema-media-scout (skill/noema-media-scout + scripts/media_scout.py and
scripts/svgkit.py).
"""
import json, os, zipfile

PLUGIN_VERSION = '1.7.0'
DESCRIPTION = ('Noema Academy: a demanding personal tutor over your own sources in this chat (tutor mode), turn study sources into '
               'interactive subject packs and Roadmaps, index large books once on the server '
               '(search, chunk-by-chunk reading, a checked coverage ledger), and add languages to language courses — saved straight '
               'into your noema-academy account through the noema-academy connector.')


def _skill_files(zip_path, name):
    """(path inside the skill folder, bytes) of a built skill zip whose top folder is `name`."""
    out = []
    with zipfile.ZipFile(zip_path) as z:
        for n in z.namelist():
            if n.endswith('/') or not n.startswith(name + '/'): continue
            out.append((n[len(name) + 1:], z.read(n)))
    return out


def _sources_skill(root):
    src = os.path.join(root, 'skill', 'noema-sources')
    files = []
    for dp, _, fs in os.walk(src):
        for f in fs:
            p = os.path.join(dp, f)
            files.append((os.path.relpath(p, src).replace(os.sep, '/'), open(p, 'rb').read()))
    files.append(('scripts/source_pages.py', open(os.path.join(root, 'skill', 'noema-pack-builder', 'scripts', 'source_pages.py'), 'rb').read()))
    return files


def _media_skill(root):
    """noema-media-scout (docs/MULTIMEDIA.md §5): its SKILL.md, the helper and the animation kit beside it."""
    src = os.path.join(root, 'skill', 'noema-media-scout')
    files = [(os.path.relpath(os.path.join(dp, f), src).replace(os.sep, '/'), open(os.path.join(dp, f), 'rb').read()) for dp, _, fs in os.walk(src) for f in fs]
    for t in ('media_scout.py', 'svgkit.py', 'noema_lib.py'): files.append(('scripts/' + t, open(os.path.join(root, 'tools', t), 'rb').read()))   # noema_lib: the audit reads chapters merged with their patches
    return files


def _tutor_skill(root):
    src = os.path.join(root, 'skill', 'noema-tutor')
    return [(os.path.relpath(os.path.join(dp, f), src).replace(os.sep, '/'), open(os.path.join(dp, f), 'rb').read())
            for dp, _, fs in os.walk(src) for f in sorted(fs)]


def _corpus_skill(root):
    """noema-corpus-roadmap (docs/CORPUS_ROADMAP.md): its SKILL.md (a router) and the doc whose sections it opens one at a time."""
    src = os.path.join(root, 'skill', 'noema-corpus-roadmap')
    files = [(os.path.relpath(os.path.join(dp, f), src).replace(os.sep, '/'), open(os.path.join(dp, f), 'rb').read()) for dp, _, fs in os.walk(src) for f in sorted(fs)]
    files.append(('references/CORPUS_ROADMAP.md', open(os.path.join(root, 'docs', 'CORPUS_ROADMAP.md'), 'rb').read()))
    return files


def build_corpus_skill(root, out_zip):
    """The skill noema-corpus-roadmap on its own: claude.ai › Settings › Skills › upload."""
    os.makedirs(os.path.dirname(out_zip), exist_ok=True)
    with zipfile.ZipFile(out_zip + '.tmp', 'w') as z:
        for rel, data in _corpus_skill(root): _write(z, 'noema-corpus-roadmap/' + rel, data)
    os.replace(out_zip + '.tmp', out_zip)
    print('skill →', os.path.relpath(out_zip, root))
    return out_zip


def build_tutor_skill(root, out_zip):
    """The skill noema-tutor on its own (docs/TUTOR_MODE.md): claude.ai › Settings › Skills › upload."""
    os.makedirs(os.path.dirname(out_zip), exist_ok=True)
    with zipfile.ZipFile(out_zip + '.tmp', 'w') as z:
        for rel, data in _tutor_skill(root): _write(z, 'noema-tutor/' + rel, data)
    os.replace(out_zip + '.tmp', out_zip)
    print('skill →', os.path.relpath(out_zip, root))
    return out_zip


def _write(z, path, data):
    zi = zipfile.ZipInfo(path, date_time=(2026, 12, 15, 0, 0, 0))
    zi.compress_type = zipfile.ZIP_DEFLATED
    zi.external_attr = (0o755 if path.endswith('.py') else 0o644) << 16
    z.writestr(zi, data if isinstance(data, bytes) else data.encode('utf-8'))


SKILL_OF = {'lang-architect': 'noema-language-builder', 'lang-writer': 'noema-language-builder', 'media-scout': 'noema-media-scout', 'corpus-surveyor': 'noema-corpus-roadmap'}


def agent_files(root):
    """The role subagents of the Claude Code plugin (docs/PIPELINES.md §3b): one agents/<role>.md per role of
    tools/pipelines/steps.json (the orchestrator is the main conversation), each pinned to its tier's model, so a run with
    `pipeline.py start … --handoff subagents` follows the model split without stops. → [(path, text)]"""
    sj = json.load(open(os.path.join(root, 'tools', 'pipelines', 'steps.json'), encoding='utf-8'))
    out = []
    for role, r in sj.get('roles', {}).items():
        if role == 'orchestrator': continue
        mine = [sid for sid, st in sj['steps'].items() if st.get('role') == role]
        skill = SKILL_OF.get(role, 'noema-pack-builder')
        desc = f"noema-academy pipeline role {role} — {r['what']} Steps: {', '.join(mine)}. Use for these steps of a noema-academy run started with --handoff subagents."
        body = (f"---\nname: {role}\ndescription: {json.dumps(desc, ensure_ascii=False)}\nmodel: {r['tier']}\n---\n\n"
                f"You are the noema-academy role **{role}** ({'Opus' if r['tier'] == 'opus' else 'Sonnet'}): {r['what']}\n\n"
                f"Follow the skill `{skill}` (its rules apply in full) for the step you are given ({', '.join(mine)}), in the work folder "
                "the orchestrator names. Do only that step: when its check passes (`python3 scripts/pipeline.py check <dir> <step>`, "
                "or the connector call the step names), report what you did, the check's output and anything left open. Never upload "
                "and never start another step: the orchestrator does.\n")
        if role == 'blind-solver':
            body += ("\nYou solve each exercise WITHOUT its answer: read only the questions and options the orchestrator gives you "
                     "(never the answers, the explanations or chapters/ with keys), answer each, then compare and record every "
                     "mismatch in review/chNN.json. Picture exercises: solve each from its PNG of scripts/visual_render.js (the masks on, no key) "
                     "and record review/chNN.json visual (Q5d). Solve from build/blind/chNN.json of scripts/blind_view.py (no key in it; "
                     "fill each exercise's \"answer\" shape there), then run `python3 scripts/blind_view.py check <dir> chNN`.\n")
        out.append((f'agents/{role}.md', body))
    return out


def build_plugins(root, site_url, pack_zip, lang_zip, out_dir):
    """→ the two zip paths."""
    os.makedirs(out_dir, exist_ok=True)
    mcp_url = site_url.rstrip('/') + '/mcp'
    # Codex hides a plugin's tools past a byte budget of tool definitions (src/connector/listing.ts): it connects to the compact endpoint
    codex_mcp_url = mcp_url + '/compact'
    skills = {
        'noema-pack-builder': _skill_files(pack_zip, 'noema-pack-builder'),
        'noema-language-builder': _skill_files(lang_zip, 'noema-language-builder'),
        'noema-sources': _sources_skill(root),
        'noema-tutor': _tutor_skill(root),
        'noema-media-scout': _media_skill(root),
        'noema-corpus-roadmap': _corpus_skill(root),
    }
    meta = {'name': 'noema-academy', 'version': PLUGIN_VERSION, 'description': DESCRIPTION,
            'author': {'name': 'Noema Academy'}, 'homepage': site_url, 'license': 'proprietary',
            'keywords': ['study', 'education', 'rag', 'flashcards', 'courses']}
    readme = lambda how: (f'# Noema Academy plugin {PLUGIN_VERSION}\n\nThe Noema Academy connector ({mcp_url}) and six skills:\n'
                          '- **noema-tutor** — a demanding personal tutor over your sources, in this chat: a questionnaire on how you '
                          'want to be taught, then teaching with hard exercises after every reply, graded and remembered\n'
                          '- **noema-pack-builder** — sources → interactive subject packs and Roadmaps\n'
                          '- **noema-language-builder** — a whole new language for a language course\n'
                          '- **noema-sources** — the index of study sources: list what is indexed, index a book once, read it completely '
                          'or search it with a checked coverage ledger (mandatory past 20 pages of sources)\n'
                          '- **noema-media-scout** — videos (YouTube first) and an explained animation in every lesson, the search recorded\n'
                          '- **noema-corpus-roadmap** — a large corpus of indexed sources → one Roadmap, its coverage proven page by page\n\n'
                          f'## Install\n{how}\n\nOn first use the connector asks you to sign in to your noema-academy account (OAuth).\n')
    # Claude Code / Claude Desktop: .claude-plugin/plugin.json + .mcp.json + skills/
    claude = os.path.join(out_dir, 'noema-academy-claude-plugin.zip')
    with zipfile.ZipFile(claude + '.tmp', 'w') as z:
        _write(z, 'noema-academy/.claude-plugin/plugin.json', json.dumps(meta, indent=2, ensure_ascii=False) + '\n')
        _write(z, 'noema-academy/.mcp.json', json.dumps({'mcpServers': {'noema-academy': {'type': 'http', 'url': mcp_url}}}, indent=2) + '\n')
        _write(z, 'noema-academy/README.md', readme('Claude Code: unzip, then `/plugin marketplace add ./noema-academy` … or `claude --plugin-dir ./noema-academy`.\n'
                                                 'Claude Desktop / claude.ai: Settings › Connectors › Add custom connector with the URL above, '
                                                 'and Settings › Skills › upload each skill folder (zipped) from skills/.'))
        for name, files in skills.items():
            for rel, data in files: _write(z, f'noema-academy/skills/{name}/{rel}', data)
        for rel, data in agent_files(root): _write(z, f'noema-academy/{rel}', data)   # the pinned role subagents (Claude Code only)
    os.replace(claude + '.tmp', claude)
    # OpenAI Codex: the portable layout (plugin.json + mcp.json + skills/), the .codex-plugin/plugin.json fallback, and a local
    # marketplace (.agents/plugins/marketplace.json) that points at it
    codex = os.path.join(out_dir, 'noema-academy-codex-plugin.zip')
    portable = {'$schema': 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', **meta,
                'repository': 'https://github.com/AnrPg/noema-academy',
                'extensions': {'com.openai': {'interface': {'displayName': 'Noema Academy', 'shortDescription': 'Study packs, Roadmaps and an index of your study sources',
                                                            'category': 'Education', 'websiteURL': site_url}}}}
    mcp_portable = {'$schema': 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
                    'mcpServers': {'noema-academy': {'type': 'streamable-http', 'url': codex_mcp_url}}}
    legacy = {**meta, 'skills': './skills/', 'mcpServers': './.mcp.json',
              'interface': {'displayName': 'Noema Academy', 'shortDescription': 'Study packs, Roadmaps and an index of your study sources', 'category': 'Education'}}
    market = {'name': 'noema-academy-local', 'interface': {'displayName': 'Noema Academy'},
              'plugins': [{'name': 'noema-academy', 'source': {'source': 'local', 'path': './plugins/noema-academy'},
                           'policy': {'installation': 'AVAILABLE', 'authentication': 'ON_INSTALL'}, 'category': 'Education'}]}
    with zipfile.ZipFile(codex + '.tmp', 'w') as z:
        base = 'plugins/noema-academy/'
        _write(z, base + 'plugin.json', json.dumps(portable, indent=2, ensure_ascii=False) + '\n')
        _write(z, base + 'mcp.json', json.dumps(mcp_portable, indent=2) + '\n')
        _write(z, base + '.codex-plugin/plugin.json', json.dumps(legacy, indent=2, ensure_ascii=False) + '\n')
        _write(z, base + '.mcp.json', json.dumps({'mcpServers': {'noema-academy': {'type': 'streamable-http', 'url': codex_mcp_url}}}, indent=2) + '\n')
        _write(z, '.agents/plugins/marketplace.json', json.dumps(market, indent=2) + '\n')
        _write(z, 'README.md', readme('Unzip into your repository (or your home folder: then the marketplace is ~/.agents/plugins/marketplace.json '
                                      'and the plugin ~/.codex/plugins/noema-academy), restart Codex, and enable it in `.codex/config.toml`:\n\n'
                                      '```toml\n[plugins."noema-academy@noema-academy-local"]\nenabled = true\n```\n\n'
                                      'Without plugins: `codex mcp add noema-academy --url ' + codex_mcp_url + '` and copy skills/* into ~/.codex/skills/.'))
        for name, files in skills.items():
            for rel, data in files: _write(z, f'{base}skills/{name}/{rel}', data)
    os.replace(codex + '.tmp', codex)
    for p in (claude, codex): print('plugin →', os.path.relpath(p, root), f'({os.path.getsize(p) / 1e6:.1f} MB)')
    return claude, codex
