export function createPanelScript(channel) {
  return `
const LIFECYCLE_KEY = '__DSH_CONTEXT_KIT_EDITOR_LIFECYCLE__';
const INITIAL_HOST = document.getElementById('dsh-context-kit-editor');
const HAS_PAGE_OWNER = typeof window !== 'undefined' && window[LIFECYCLE_KEY];
if ((INITIAL_HOST && (INITIAL_HOST.shadowRoot === null || typeof window !== 'undefined')) || HAS_PAGE_OWNER) {
  window[LIFECYCLE_KEY]?.dispose?.();
  let HOST = INITIAL_HOST?.isConnected ? INITIAL_HOST : null;
  // A page can retain a shadow host from an older script that predates page-level disposal.
  if (HOST && HOST.shadowRoot !== null) { HOST.remove(); HOST = null; }
  if (HOST === null) {
    HOST = document.createElement('div');
    HOST.id = 'dsh-context-kit-editor';
    HOST.setAttribute('data-context-kit', 'editor');
    document.body.append(HOST);
  }
  const OWNER = {};
  HOST.__dshContextKitEditorOwner = OWNER;
  const LIFECYCLE = {
    host: HOST,
    owner: OWNER,
    disposed: false,
    dispose() {
      if (LIFECYCLE.disposed) return;
      LIFECYCLE.disposed = true;
      if (window[LIFECYCLE_KEY] === LIFECYCLE) delete window[LIFECYCLE_KEY];
      if (HOST.__dshContextKitEditorOwner === OWNER) HOST.remove();
    }
  };
  window[LIFECYCLE_KEY] = LIFECYCLE;
  const ownsRevision = () => !LIFECYCLE.disposed && window[LIFECYCLE_KEY] === LIFECYCLE
    && HOST.__dshContextKitEditorOwner === OWNER;
  const ownsPage = () => ownsRevision() && HOST.isConnected;
  const STATE = { sessionId: '', epoch: 0, request: 0, open: false, listed: false, entries: [], transcript: [], events: [], hidden: [], operations: [], draft: null, pending: null };
  const drafts = new Map();
  // Do not let a retained control from another session retarget its destructive request.
  const entryOwners = new WeakMap();
  const ownsEntry = (entry) => {
    const owner = entry && entryOwners.get(entry);
    syncSession();
    if (owner && owner.sessionId === STATE.sessionId && owner.epoch === STATE.epoch) return true;
    say('This element belongs to an earlier session view; reopen the panel.', 'err');
    return false;
  };
  // Open shadow roots isolate CSS while keeping the mount guard and browser checks usable.
  const root = HOST.attachShadow({ mode: 'open' });
  /**
   * Draw a control as a glyph.
   *
   * Same language as the rest of the panel's art: a 16px drawing that inherits the button's
   * colour, filled with nothing and stroked with currentColor. The name travels in the button's
   * aria-label, so the drawing itself is hidden from assistive technology.
   */
  const icon = (button, name, path) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('d', path);
    svg.append(line);
    button.textContent = '';
    button.append(svg);
    button.setAttribute('aria-label', name);
    return button;
  };
  const CHECK_PATH = 'm5 12.6 4.3 4.4L19 7.6';
  const CROSS_PATH = 'm6.4 6.4 11.2 11.2M17.6 6.4 6.4 17.6';
  const EDIT_PATH = 'm16 3 5 5M4 20l4-1L21 6l-5-5L3 14l-1 7z';
  const TRASH_PATH = 'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5m4-5v5';
  const TRUNCATE_PATH = 'M5 6h8M5 12h5M5 18h2M17 5v14m-3-3 3 3 3-3';
  // A page with lines: the tool result edit sits next to the pencil of the call itself, so the two
  // must not look alike.
  const RESULT_PATH = 'M14 3H6v18h12V9zM14 3v6h6M9 14h6M9 17h4';
  const css = document.createElement('style');
  css.textContent = [
    // The all: initial reset sets color-scheme to normal; follow the page so native scrollbars and
    // form controls inside the panel match its theme instead of staying light on a dark panel.
    ':host { all: initial; color-scheme: inherit; font: 13px/1.45 "Segoe UI", system-ui, sans-serif; }',
    '* { box-sizing: border-box; font-family: inherit; }',
    '.launch { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; display: flex; gap: 8px; align-items: center;',
    '  padding: 7px 10px; border: 1px solid var(--studio-line, #303a32); border-radius: 7px; corner-shape: round; background: var(--studio-panel, #191e1b); color: var(--studio-muted, #a0aca2);',
    '  cursor: pointer; box-shadow: none; font-size: 11px; }',
    '.launch:hover { color: var(--dsw-alias-label-primary, #e5ebe4); }',
    '.launch[data-has-deletions]::after { content: ""; position: absolute; right: 0; top: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-brand-primary, #fab283); }',
    '.notice { position: fixed; left: 50%; transform: translateX(-50%); bottom: max(24px, env(safe-area-inset-bottom)); z-index: 2147483002; width: max-content; max-width: min(460px, 92vw); padding: 12px 44px 12px 16px; border: 1px solid var(--dsw-alias-border-l1, #3d3d3d); border-radius: 14px; background: var(--dsw-alias-bg-layer-2, #1f1f1f); color: var(--dsw-alias-label-primary, #eeeeee); box-shadow: 0 8px 32px #0003; overflow-wrap: anywhere; }',
    '.notice[data-kind="good"] { border-left: 3px solid var(--dsw-alias-state-success-primary, #55a57a); } .notice[data-kind="err"] { border-left: 3px solid var(--dsw-alias-state-error-primary, #d67869); }',
    '.notice button { position: absolute; right: 8px; top: 8px; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 6px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary, #808080); cursor: pointer; }',
    '.notice button:hover { background: transparent; color: var(--dsw-alias-label-primary, #eeeeee); } .notice button svg { display: block; width: 16px; height: 16px; }',
    '.notice[hidden] { display: none; }',
    '.confirm { box-sizing: border-box; width: min(400px, 92vw); max-height: 85dvh; padding: 24px; border: 1px solid var(--dsw-alias-border-l1, #3d3d3d); border-radius: 16px; background: var(--dsw-alias-bg-layer-2, #1f1f1f); color: var(--dsw-alias-label-primary, #eeeeee); box-shadow: 0 20px 80px #0005; }',
    '.confirm::backdrop { background: #090d1666; backdrop-filter: blur(3px); } .confirm h3 { margin: 0 0 8px; font-size: 17px; font-weight: 650; } .confirm p { margin: 0 0 24px; color: var(--dsw-alias-label-secondary, #808080); }',
    '.confirm.with-original { width: min(560px, 92vw); } .confirm.with-original p { margin-bottom: 12px; }',
    '.confirm .original { box-sizing: border-box; margin: 0 0 24px; padding: 10px 12px; max-height: min(40dvh, 320px); overflow: auto; border: 1px solid var(--dsw-alias-border-l1, #3d3d3d); border-radius: 8px; background: var(--dsw-alias-bg-overlay, #252b34); color: var(--dsw-alias-label-primary, #eeeeee); font: 12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.confirm .original:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #fab283); outline-offset: 2px; }',
    '.confirm .acts { justify-content: flex-end; } .confirm button { padding: 8px 14px; } .confirm .keep { border: 1px solid var(--dsw-alias-border-l1, #3d3d3d); border-radius: 8px; background: transparent; color: inherit; cursor: pointer; }',
    '.wrap { position: fixed; inset: 0; z-index: 2147483001; display: none; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: transparent; }',
    '.wrap.open { display: block; }',
    '.wrap::backdrop { background: transparent; }',
    '.scrim { position: absolute; inset: 0; background: rgba(8,10,14,.55); }',
    '.panel { position: absolute; top: 4vh; right: 4vw; bottom: 4vh; width: min(760px, 92vw); display: flex; flex-direction: column;',
    '  background: var(--studio-panel, #16191f); color: var(--studio-ink, #e8eaed); border: 1px solid var(--studio-line, rgba(255,255,255,.14)); border-radius: 14px; overflow: hidden;',
    '  box-shadow: 0 24px 60px rgba(0,0,0,.6); }',
    'header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; padding: 14px 16px; border-bottom: 1px solid rgba(255,255,255,.1); }',
    'header h2 { margin: 0; font-size: 15px; font-weight: 650; }',
    'header .sub { color: #9aa3b2; }',
    'header .spacer { flex: 1; }',
    'button { font-family: inherit; line-height: inherit; }',
    '.x, .edit, .delete { display: inline-flex; align-items: center; justify-content: center; min-width: 32px; min-height: 32px; padding: 4px 10px; border: 1px solid transparent; border-radius: 8px; corner-shape: round; background: transparent; color: var(--dsw-alias-label-secondary, #808080); cursor: pointer; }',
    '.x:hover, .edit:hover, .delete:hover { background: transparent; color: var(--dsw-alias-label-primary, #eeeeee); }',
    'header .x { width: 28px; height: 28px; min-width: 28px; min-height: 28px; padding: 6px; border: 0; }',
    '.delete { color: var(--dsw-alias-state-error-primary, #d67869); }',
    '.note { margin: 0; padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,.08); color: #b9c0cc; }',
    '.doctrine { margin: 0; padding: 10px 16px 10px 32px; border-bottom: 1px solid rgba(255,255,255,.08); color: #8f98a8; font-size: 12px; }',
    'ul.list { list-style: none; margin: 0; padding: 8px; overflow: auto; flex: 1; }',
    'li.row { padding: 10px 12px; border: 1px solid rgba(255,255,255,.08); border-radius: 10px; margin-bottom: 8px; background: #1a1e25; }',
    'li.row.refused { opacity: .62; }',
    '.meta { display: flex; flex-wrap: wrap; gap: 10px; align-items: baseline; color: #8f98a8; font-size: 12px; margin-bottom: 6px; }',
    '.badge { color: #8ee0a8; } .badge.refused { color: #ffb58f; }',
    '.meta .n { color: #e8eaed; font-weight: 650; }',
    '.text { white-space: pre-wrap; word-break: break-word; max-height: 7.5em; overflow: hidden; }',
    '.row.open .text, .row.open .edit, .row.open .delete { display: none; }',
    'textarea { width: 100%; min-height: 8em; resize: vertical; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18);',
    '  background: #0f1216; color: #e8eaed; font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; }',
    'select.target { max-width: 100%; padding: 5px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18); background: #0f1216; color: #e8eaed; }',
    '.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; align-items: center; }',
    '.acts .why { flex-basis: 100%; min-width: 0; overflow-wrap: anywhere; color: #9aa3b2; font-size: 12px; }',
    '.acts .why.err { color: #ff9a9a; } .acts .why.good { color: #8ee0a8; }',
    '.save { display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-brand-primary, #fab283); cursor: pointer; }',
    '.save:not(.accept), .cancel { width: 28px; height: 28px; min-width: 28px; min-height: 28px; padding: 6px; background: transparent; }',
    '.cancel { color: var(--dsw-alias-label-secondary, #808080); }',
    '.save:disabled:not(.accept) { width: auto; min-width: 0; padding: 4px 10px; }',
    '.save:hover { background: transparent; color: var(--dsw-alias-brand-primary, #fab283); } .cancel:hover { background: transparent; color: var(--dsw-alias-label-primary, #eeeeee); }',
    '.save svg, .x svg { display: block; width: 16px; height: 16px; }',
    'button:disabled { opacity: .5; cursor: default; }',
    'button:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #fab283); outline-offset: 2px; }',
    '@media (pointer: coarse) { button, select.target { min-width: 44px; min-height: 44px; } .save, .x, .edit, .delete, .cancel, .restore { min-width: 44px; min-height: 44px; } .save:not(.accept), .cancel, header .x, .notice button { width: 44px; height: 44px; min-width: 44px; min-height: 44px; } textarea, select.target { font-size: 16px; } }',
    'footer { padding: 10px 16px; border-top: 1px solid rgba(255,255,255,.1); color: #9aa3b2; font-size: 12px; min-height: 38px; }',
    'footer.err { color: #ff9a9a; }',
    'footer.good { color: var(--dsw-alias-state-success-primary, #77c79a); }',
    '.launch { width: 32px; height: 32px; padding: 7px; border-radius: 50%; border-color: var(--dsw-alias-border-l1, #333940); background: var(--dsw-alias-bg-layer-1, #16191f); color: var(--dsw-alias-label-secondary, #a0a6b0); } .launch svg { width: 18px; height: 18px; }',
    '.panel { background: var(--dsw-alias-bg-layer-1, #16191f); color: var(--dsw-alias-label-primary, #eeeeee); border-color: var(--dsw-alias-border-l1, #333940); box-shadow: 0 16px 64px #0003; }',
    'header, .note, .doctrine, footer { border-color: var(--dsw-alias-border-l1, #333940); } .note, .doctrine, footer, .meta, header .sub { color: var(--dsw-alias-label-secondary, #a0a6b0); }',
    'li.row { background: var(--dsw-alias-bg-layer-2, #1f242c); border-color: var(--dsw-alias-border-l1, #333940); } .meta .n { color: var(--dsw-alias-label-primary, #eeeeee); }',
    'textarea, select.target { background: var(--dsw-alias-bg-base, #101318); color: var(--dsw-alias-label-primary, #eeeeee); border-color: var(--dsw-alias-border-l2, #444c56); }',
    '.badge, .acts .why.good { color: var(--dsw-alias-state-success-primary, #77c79a); } .badge.refused, .acts .why.err, footer.err { color: var(--dsw-alias-state-error-primary, #d67869); }',
    '.recovery { flex-shrink: 0; max-height: 30dvh; overflow: auto; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1, #333940); color: var(--dsw-alias-label-secondary, #a0a6b0); } .recovery[hidden] { display: none; } .recovery summary { cursor: pointer; }',
    '.recovery-row { display: flex; gap: 12px; align-items: center; margin-top: 8px; } .recovery-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '[hidden] { display: none !important; }',
    '.panel { top: 16px; right: 16px; bottom: 16px; width: min(620px, calc(100vw - 32px)); min-width: 0; }',
    'header { flex-wrap: nowrap; align-items: center; gap: 12px; padding: 18px 20px 14px; border: 0; } header h2 { font-size: 18px; letter-spacing: -.02em; } header .heading { flex: 1; min-width: 0; } header .sub { display: block; margin-top: 3px; font-size: 12px; }',
    '.tabs { display: flex; gap: 4px; padding: 0 20px; border-bottom: 1px solid var(--dsw-alias-border-l1, #3d3d3d); } .tabs button { flex: 1; padding: 10px 8px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary, #aaa); cursor: pointer; } .tabs button[aria-selected="true"] { border-color: var(--dsw-alias-brand-primary, #fab283); color: var(--dsw-alias-label-primary, #eee); font-weight: 600; }',
    '.view { flex: 1; min-height: 0; display: flex; flex-direction: column; } .browse-tools { padding: 14px 20px 10px; display: flex; flex-wrap: wrap; gap: 8px; }',
    '.search { flex: 1 1 220px; display: flex; align-items: center; border: 1px solid var(--dsw-alias-border-l2, #444); border-radius: 9px; background: var(--dsw-alias-bg-base, #111); min-width: 0; } .search:focus-within { border-color: var(--dsw-alias-brand-primary, #fab283); } .search input { flex: 1; width: 0; min-width: 0; border: 0; outline: 0; padding: 9px 12px; background: transparent; color: inherit; font: inherit; } .search button { flex-shrink: 0; }',
    '.browse-tools select { min-width: 0; max-width: 100%; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, #444); border-radius: 9px; background: var(--dsw-alias-bg-base, #111); color: inherit; font: inherit; } .result-count { margin: 0; padding: 0 20px 8px; color: var(--dsw-alias-label-secondary, #aaa); font-size: 12px; }',
    'ul.list { padding: 0 16px 16px; overscroll-behavior: contain; scrollbar-gutter: stable; } li.row { padding: 14px; margin-bottom: 10px; border-radius: 12px; } li.row.refused { opacity: 1; } .meta { gap: 8px; font-size: 11px; margin-bottom: 10px; } .meta .n { font-size: 13px; margin-right: auto; } .meta .identity { font-variant-numeric: tabular-nums; } .text { max-height: 6em; font-size: 13px; line-height: 1.55; }',
    '.row > .acts { justify-content: flex-end; gap: 4px; } .row > .acts > .edit { margin-right: auto; border: 1px solid var(--dsw-alias-border-l1, #3d3d3d); color: var(--dsw-alias-label-primary, #eee); } .actions-menu { position: relative; } .actions-menu > summary { padding: 6px 10px; cursor: pointer; color: var(--dsw-alias-label-secondary, #aaa); border-radius: 8px; } .actions-menu[open] > summary { color: var(--dsw-alias-label-primary, #eee); background: var(--dsw-alias-bg-layer-2, #222); } .action-options { display: flex; flex-direction: column; align-items: stretch; padding: 4px 0; } .action-options .delete { justify-content: flex-start; text-align: left; white-space: normal; }',
    '.elements { margin-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1, #333); padding-top: 10px; } .elements > summary { cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary, #aaa); } .element.acts { display: flex; gap: 6px; padding: 10px 0; margin: 0; border-bottom: 1px solid var(--dsw-alias-border-l1, #333); } .element:last-child { border-bottom: 0; } .element-info { flex: 1 0 100%; min-width: 0; } .element-name { display: block; font-weight: 600; font-size: 12px; } .element-preview { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; white-space: pre-wrap; font-size: 12px; color: var(--dsw-alias-label-secondary, #aaa); margin-top: 4px; } .element .delete { min-height: 28px; font-size: 12px; padding: 4px 8px; } .element .edit { margin-right: auto; font-size: 12px; padding: 4px 8px; }',
    '.row > .why { margin-top: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary, #aaa); overflow-wrap: anywhere; } .row.open > .elements, .row.open .actions-menu { display: none; } .row.open textarea { margin-top: 10px; }',
    '.help { flex-shrink: 0; padding: 10px 20px; border-top: 1px solid var(--dsw-alias-border-l1, #333); font-size: 12px; color: var(--dsw-alias-label-secondary, #aaa); } .help summary { cursor: pointer; } .help .note { padding: 10px 0 0; border: 0; font-size: 12px; } .help .doctrine { padding: 8px 0 0 18px; border: 0; max-height: 14dvh; overflow: auto; }',
    '.recovery { max-height: none; flex: 1; padding: 16px 20px; border: 0; overscroll-behavior: contain; } .recovery summary { list-style: none; font-weight: 600; color: var(--dsw-alias-label-primary, #eee); } .recovery summary::-webkit-details-marker { display: none; } .recovery-row { align-items: flex-start; padding: 12px; border: 1px solid var(--dsw-alias-border-l1, #333); border-radius: 10px; } .recovery-row span { white-space: normal; overflow-wrap: anywhere; } .recovery-row .restore { flex-shrink: 0; border: 1px solid var(--dsw-alias-border-l1, #333); color: var(--dsw-alias-label-primary, #eee); } .recovery-row .restore svg { margin-right: 6px; } .recovery-help { margin: 8px 0 16px; font-size: 12px; }',
    '.empty { padding: 48px 20px; text-align: center; color: var(--dsw-alias-label-secondary, #aaa); list-style: none; } .empty strong { display: block; margin-bottom: 6px; color: var(--dsw-alias-label-primary, #eee); } .earlier { list-style: none; text-align: center; margin: 0 0 12px; } .earlier .x { border: 1px solid var(--dsw-alias-border-l1, #333); }',
    '.generation-note { margin: 10px 20px 0; padding: 8px 12px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #222); color: var(--dsw-alias-label-secondary, #aaa); font-size: 12px; } footer { padding: 10px 20px; font-size: 12px; overflow-wrap: anywhere; }',
    '@media (max-width: 600px) { .panel { inset: 0; width: 100%; border-radius: 0; border: 0; padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); } header { padding: 14px 16px 10px; } .tabs { padding: 0 16px; } .browse-tools { padding: 12px 16px 8px; } .search { flex-basis: 100%; } .search input, .browse-tools select { font-size: 16px; } .browse-tools select { width: 100%; } ul.list { padding: 0 12px 12px; } .result-count, .help, footer { padding-left: 16px; padding-right: 16px; } }',
    '@media (prefers-reduced-motion: reduce) { * { transition: none !important; scroll-behavior: auto !important; } }'
  ].join('\\n');
  const wrap = document.createElement('dialog');
  wrap.className = 'wrap';
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'editor-title');
  wrap.innerHTML = [
    '<div class="scrim"></div>',
    '<div class="panel">',
    '  <header><div class="heading"><h2 id="editor-title">Edit history</h2><span class="sub"></span></div><button class="x" type="button"></button></header>',
    '  <nav class="tabs" role="tablist" aria-label="History views"><button id="history-tab" type="button" role="tab" aria-controls="history-view" aria-selected="true">History</button><button id="deleted-tab" type="button" role="tab" aria-controls="deleted-view" aria-selected="false" tabindex="-1">Deleted <span class="deleted-count">0</span></button></nav>',
    '  <p class="generation-note" role="status" hidden>Generation is running. Stop it before changing history.</p>',
    '  <section id="history-view" class="view" role="tabpanel" aria-labelledby="history-tab"><div class="browse-tools"><div class="search"><input type="search" aria-label="Search history" placeholder="Search messages, tools and errors"><button class="x clear-search" type="button" aria-label="Clear search" hidden></button></div><select aria-label="Filter history"><option value="all">All elements</option><option value="user">Your messages</option><option value="assistant">Assistant messages</option><option value="tools">Tool calls &amp; results</option><option value="events">Errors &amp; events</option></select></div><p class="result-count" aria-live="polite"></p><ul class="list" aria-label="History elements"></ul></section>',
    '  <section id="deleted-view" class="view" role="tabpanel" aria-labelledby="deleted-tab" hidden><details class="recovery" open hidden></details><div class="deleted-empty empty"><strong>No deleted history.</strong>Deleted elements will appear here. The original log is always preserved.</div></section>',
    '  <details class="help"><summary>How history changes work</summary><p class="note"></p><ul class="doctrine"></ul></details>',
    '  <footer role="status" aria-live="polite"></footer>',
    '</div>'
  ].join('\\n');
  const launch = document.createElement('button');
  launch.className = 'launch';
  launch.type = 'button';
  launch.title = 'Edit a message the model already received';
  icon(launch, 'Edit history and restore deleted items', 'M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 2');
  root.append(css, launch, wrap);
  icon(wrap.querySelector('header .x'), 'Close', CROSS_PATH);
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const noticeText = document.createElement('span');
  const dismissNotice = document.createElement('button');
  dismissNotice.type = 'button';
  icon(dismissNotice, 'Dismiss notification', CROSS_PATH);
  dismissNotice.addEventListener('click', () => { notice.hidden = true; });
  notice.append(noticeText, dismissNotice);
  root.append(notice);
  let noticeTimer;
  const confirmation = document.createElement('dialog');
  confirmation.className = 'confirm';
  confirmation.setAttribute('role', 'alertdialog');
  confirmation.setAttribute('aria-labelledby', 'confirm-title');
  confirmation.setAttribute('aria-describedby', 'confirm-copy');
  confirmation.innerHTML = '<h3 id="confirm-title"></h3><p id="confirm-copy"></p><pre class="original" tabindex="0" role="region" aria-label="Original text" hidden></pre><div class="acts"><button class="keep" type="button">Keep editing</button><button class="save accept" type="button"></button></div>';
  root.append(confirmation);
  let confirming = null;
  const settleConfirmation = (accepted = false) => {
    const pending = confirming;
    if (!pending) return;
    confirming = null;
    confirmation.close();
    if (pending.focus?.isConnected) pending.focus.focus({ preventScroll: true });
    if (accepted && pending.session === currentSessionId() && pending.epoch === STATE.epoch
      && pending.draft === STATE.draft && !STATE.draft?.save.disabled) pending.accept();
  };
  // A restore shows the text it brings back inside the dialog (the optional original), so the
  // reader confirms against the real text instead of a bare question.
  const askConfirmation = (title, message, action, accept, cancel = 'Keep editing', original = null) => {
    if (confirming) return;
    let focus = document.activeElement;
    while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
    confirming = { accept, focus, session: STATE.sessionId, epoch: STATE.epoch, draft: STATE.draft };
    confirmation.querySelector('h3').textContent = title;
    confirmation.querySelector('p').textContent = message;
    const shown = confirmation.querySelector('.original');
    shown.textContent = typeof original === 'string' ? original : '';
    shown.hidden = typeof original !== 'string';
    shown.scrollTop = 0;
    confirmation.classList.toggle('with-original', typeof original === 'string');
    confirmation.querySelector('.accept').textContent = action;
    confirmation.querySelector('.keep').textContent = cancel;
    confirmation.showModal();
    updateMutationControls();
    confirmation.querySelector('.keep').focus({ preventScroll: true });
  };
  confirmation.querySelector('.keep').addEventListener('click', () => settleConfirmation());
  confirmation.querySelector('.accept').addEventListener('click', () => settleConfirmation(true));
  confirmation.addEventListener('cancel', (event) => { event.preventDefault(); settleConfirmation(); });

  const el = (selector) => wrap.querySelector(selector);
  const list = el('ul.list');
  const footer = el('footer');
  const sub = el('header .sub');
  const note = el('p.note');
  const doctrine = el('ul.doctrine');
  const browse = { view: 'history', query: '', filter: 'all', limit: 60 };
  const search = el('input[type="search"]');
  const filter = el('select[aria-label="Filter history"]');
  icon(el('.clear-search'), 'Clear search', CROSS_PATH);
  const setHistoryView = (view, checkDraft = true) => {
    if (checkDraft && view === browse.view) return;
    if (checkDraft && !leaveDraft(() => setHistoryView(view, false))) return;
    browse.view = view;
    for (const tab of wrap.querySelectorAll('[role="tab"]')) {
      const selected = tab.id === view + '-tab';
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    el('#history-view').hidden = view !== 'history';
    el('#deleted-view').hidden = view !== 'deleted';
  };
  for (const tab of wrap.querySelectorAll('[role="tab"]')) {
    tab.addEventListener('click', () => setHistoryView(tab.id === 'history-tab' ? 'history' : 'deleted'));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 'history' : event.key === 'End' ? 'deleted'
        : browse.view === 'history' ? 'deleted' : 'history';
      setHistoryView(next);
      el('#' + browse.view + '-tab').focus();
    });
  }
  const changeBrowse = (key, value) => {
    const apply = () => {
      browse[key] = value; browse.limit = 60;
      search.value = browse.query; filter.value = browse.filter;
      render();
    };
    search.value = browse.query; filter.value = browse.filter;
    if (leaveDraft(apply)) apply();
  };
  search.addEventListener('input', (event) => changeBrowse('query', event.target.value));
  filter.addEventListener('change', (event) => changeBrowse('filter', event.target.value));
  el('.clear-search').addEventListener('click', () => { changeBrowse('query', ''); search.focus(); });
  const resetHistoryBrowse = () => {
    browse.query = ''; browse.filter = 'all'; browse.limit = 60;
    search.value = ''; filter.value = 'all'; el('.clear-search').hidden = true;
    el('.result-count').textContent = '';
    setHistoryView('history', false);
  };
  let returnFocus = null;
  const clearList = () => {
    if (STATE.open && list.contains(root.activeElement)) el('header .x').focus();
    list.replaceChildren();
  };

  const say = (message, kind) => {
    footer.textContent = message || '';
    footer.className = kind || '';
    if (!kind) notice.hidden = true;
    if (STATE.draft?.inline) {
      STATE.draft.hint.textContent = message || '';
      STATE.draft.hint.className = 'why ' + (kind || '');
      STATE.draft.inline.source.setAttribute('aria-description', message || 'Ctrl or Cmd+Enter saves. Escape cancels.');
    }
    if (!STATE.open && kind && !STATE.draft?.inline) {
      noticeText.textContent = message;
      notice.dataset.kind = kind;
      notice.hidden = false;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { if (ownsPage()) notice.hidden = true; }, 4500);
    }
  };

  const targetsOf = (entry) => (Array.isArray(entry.targets) ? entry.targets : []);
  // The Chat draws the RAW log, so a block keeps the seat of its raw type: an edited signed thinking
  // is a text block on the wire but is still drawn as a Think. Every lookup of a block's seat in
  // the Chat tree asks this, never the wire kind.
  const seatKind = (target) => (typeof target.nativeKind === 'string' ? target.nativeKind : target.kind);
  const labelOf = (target) => String(target.label || 'Answer').toLowerCase();
  const optionValue = (target) => (Number.isInteger(target.at) ? String(target.at) : '');
  const fallbackTarget = (entry) => ({ ...entry, at: undefined, kind: 'text', label: entry.type === 'user/message' ? 'Message' : 'Answer' });
  const badgeText = (target) => {
    let status = '';
    if (target.editStatus === 'refused') status = 'Edit refused';
    else if (target.editStatus === 'mixed') status = 'Edited; some edits refused';
    else if (target.changed === true) status = 'Edited';
    // Restoring the original is a transient confirmation, not permanent transcript content.
    return status;
  };
  const canRestoreOriginal = (target) => typeof target.originalText === 'string'
    && target.originalText.trim().length > 0 && target.originalText !== target.text;
  // Every restore, from the toolbar, the Chat fallback or the editor, goes through this one dialog
  // that shows the original text, and nothing is brought back before it is confirmed.
  const askRestore = (target, accept) => askConfirmation('Restore original ' + labelOf(target) + '?',
    'The current ' + labelOf(target) + ' is replaced with the original text shown below. Edit history is kept.',
    'Restore original', accept, 'Cancel', target.originalText);
  const finishDraft = (draft) => {
    const restoreView = draft.inline?.anchorView?.();
    draft.row.classList.remove('open');
    draft.box.hidden = true;
    if (draft.inline) {
      draft.inline.cleanup?.();
      for (const hidden of draft.inline.hidden) restoreDisplay(hidden);
      draft.inline.host.remove();
    }
    if (restoreView) requestAnimationFrame(() => { if (ownsPage()) restoreView(); });
  };
  const leaveDraft = (resume = () => {}) => {
    const draft = STATE.draft;
    if (!draft) return true;
    if (draft.save.disabled) { say('Wait for this save to finish.'); return false; }
    if (draft.area.value !== draft.target.text) {
      askConfirmation('Discard changes?', 'Your unsaved ' + labelOf(draft.target) + ' changes will be lost. The saved text stays unchanged.', 'Discard', () => {
        finishDraft(draft); STATE.draft = null; drafts.delete(STATE.sessionId); decorateTranscript(); resume();
      });
      return false;
    }
    finishDraft(draft);
    STATE.draft = null;
    drafts.delete(STATE.sessionId);
    decorateTranscript();
    return true;
  };

  const decorate = (entry) => {
    const row = document.createElement('li');
    row.className = 'row' + (entry.editStatus === 'refused' ? ' refused' : '');
    row.dataset.seq = String(entry.seq);
    const meta = document.createElement('div');
    meta.className = 'meta';
    const n = document.createElement('span');
    n.className = 'n';
    const eventNames = { 'turn/end': 'Error', 'turn/interrupted': 'Interrupted', 'llm/retry': 'Retry',
      'llm/retry-started': 'Retry started', 'assistant/attempt': 'Model attempt' };
    n.textContent = entry.event === true ? eventNames[entry.type] || 'Event'
      : entry.type === 'user/message' ? 'You' : entry.type === 'assistant/message' ? 'Assistant' : 'Tool result';
    const id = document.createElement('span'); id.className = 'identity';
    id.textContent = 'seq ' + entry.seq + (entry.turn === undefined ? '' : ' · turn ' + entry.turn);
    id.title = entry.type + ' · ' + entry.id + (entry.step === undefined ? '' : ' · step ' + entry.step);
    const chars = document.createElement('span');
    chars.textContent = entry.chars + ' chars';
    const badge = document.createElement('span');
    const showMeta = (target) => {
      chars.textContent = target.chars + ' chars';
      badge.textContent = badgeText(target);
      badge.className = 'badge' + (target.editable === false || ['refused', 'mixed'].includes(target.editStatus) ? ' refused' : '');
    };
    showMeta(entry);
    meta.append(n, id, chars, badge);
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = entry.text || (entry.event ? entry.type : 'Non-text content · expand Elements to inspect it');
    row.append(meta, text);
    const acts = document.createElement('div');
    acts.className = 'acts';
    const menu = document.createElement('details'); menu.className = 'actions-menu';
    const menuTitle = document.createElement('summary'); menuTitle.textContent = 'Actions';
    const options = document.createElement('div'); options.className = 'action-options';
    menu.append(menuTitle, options); acts.append(menu);
    for (const action of deletionActions(entry)) {
      const button = document.createElement('button');
      button.className = 'delete'; button.type = 'button'; button.textContent = action.title;
      button.addEventListener('click', () => action.run(entry, button));
      options.append(button);
    }
    // Deleting a block does not require its provider payload to be text-editable.
    const blocks = document.createElement('details'); blocks.className = 'elements';
    if (entry.event !== true && targetsOf(entry).length) {
      const summary = document.createElement('summary'); summary.textContent = 'Individual elements · ' + targetsOf(entry).length; blocks.append(summary);
      for (const target of targetsOf(entry)) {
        const line = document.createElement('div'); line.className = 'element acts';
        const info = document.createElement('div'); info.className = 'element-info';
        const name = document.createElement('span'); name.className = 'element-name';
        name.textContent = (target.label || target.kind) + ' [block ' + target.at + ']';
        const preview = document.createElement('span'); preview.className = 'element-preview';
        preview.textContent = target.text || target.reason || 'Non-text ' + target.kind + ' element';
        info.append(name, preview); line.append(info);
        if (entry.editable !== false && target.editable === true) {
          const editBlock = document.createElement('button'); editBlock.type = 'button'; editBlock.className = 'edit'; editBlock.textContent = 'Edit element';
          editBlock.addEventListener('click', () => row.openEditor(target.at)); line.append(editBlock);
        }
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete'; remove.textContent = 'Delete element';
        remove.addEventListener('click', () => requestBlockDeletion(entry, target, remove)); line.append(remove);
        // The final block shares the message boundary: keep just one suffix action there.
        if (blockSuffixNeeded(entry, target)) {
          const after = document.createElement('button'); after.type = 'button'; after.className = 'delete'; after.textContent = 'Delete everything after';
          after.addEventListener('click', () => requestTruncateAfter(entry, after, target)); line.append(after);
        }
        blocks.append(line);
      }
      row.append(blocks);
    }
    if (entry.editable === false) {
      row.append(acts);
      const why = document.createElement('div');
      why.className = 'why';
      why.textContent = entry.event ? 'Events can be deleted and restored, but not rewritten.'
        : 'Text editing unavailable: ' + (entry.reason || 'this content cannot be rewritten safely') + '. Element deletion is still available.';
      row.append(why);
      return row;
    }
    // Prefer the displayed answer, not an earlier reasoning block in the content array.
    // Refused targets stay visible in the picker and below the row, so redacted provider
    // state does not disappear as though the message never contained it.
    const targets = targetsOf(entry);
    const offers = targets.filter((target) => target.editable === true);
    const unavailable = targets.filter((target) => target.editable === false);
    if (offers.length === 0) offers.push(fallbackTarget(entry));
    const edit = document.createElement('button');
    edit.className = 'edit';
    edit.type = 'button';
    edit.textContent = 'Edit';
    acts.prepend(edit);
    const picker = document.createElement('select');
    picker.className = 'target';
    picker.setAttribute('aria-label', 'Edit target for seq ' + entry.seq);
    for (const target of [...offers, ...unavailable]) {
      const option = document.createElement('option');
      option.value = optionValue(target);
      option.disabled = target.editable === false;
      option.textContent = target.label + (targets.length > 1 ? ' [block ' + target.at + ']' : '')
        + (target.editable === false ? ' — unavailable: ' + (target.reason || 'refused') : ' (' + target.chars + ' chars)');
      picker.append(option);
    }
    if (targets.length > 1) acts.append(picker);
    picker.value = optionValue(offers.find((offer) => seatKind(offer) === 'text') || offers[0]);
    const chosen = () => offers.find((offer) => optionValue(offer) === picker.value) || offers[0];
    showMeta(chosen());
    const box = document.createElement('div');
    box.hidden = true;
    const area = document.createElement('textarea');
    area.value = chosen().text;
    area.setAttribute('aria-label', chosen().label + ' text for seq ' + entry.seq);
    const save = document.createElement('button');
    save.className = 'save';
    save.type = 'button';
    // The row is a checkmark and a cross rather than two words: the meaning is in the drawing, and
    // the name a screen reader announces comes from the label kept beside it.
    icon(save, 'Save', CHECK_PATH);
    save.title = 'Save (Ctrl+Enter / Cmd+Enter)';
    save.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    const cancel = document.createElement('button');
    cancel.className = 'x cancel';
    cancel.type = 'button';
    icon(cancel, 'Cancel', CROSS_PATH);
    const restore = document.createElement('button');
    restore.className = 'x restore';
    restore.type = 'button';
    restore.textContent = 'Restore original';
    restore.disabled = !canRestoreOriginal(chosen());
    const hint = document.createElement('span');
    hint.className = 'why';
    hint.id = 'edit-hint-' + entry.seq;
    area.setAttribute('aria-describedby', hint.id);
    const bar = document.createElement('div');
    bar.className = 'acts';
    hint.setAttribute('role', 'status');
    bar.append(cancel, restore, save, hint);
    box.append(area, bar);
    row.append(acts);
    // An image or a file has no text to rewrite, which is not a refusal: it is listed among the
    // individual elements, so it must not paint a red warning on every message that carries one.
    const refused = unavailable.filter((target) => !['image', 'file'].includes(target.kind));
    if (refused.length > 0) {
      const unavailableNote = document.createElement('div');
      unavailableNote.className = 'why err';
      unavailableNote.textContent = refused.map((target) => 'Unavailable: '
        + (target.reason || 'the provider state cannot be edited safely')).join(' ');
      row.append(unavailableNote);
    }
    row.append(box);
    row.focusEditor = () => (row.inline?.inPlace ? row.inline.source : area).focus({ preventScroll: !!row.inline?.inPlace });
    row.openEditor = (at) => {
      syncSession();
      if (!row.isConnected) return;
      if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
      const target = Number.isInteger(at) ? offers.find((offer) => offer.at === at) : chosen();
      if (!target) return;
      if (STATE.draft?.row === row && optionValue(STATE.draft.target) === optionValue(target)) { row.focusEditor(); return; }
      if (!leaveDraft(() => row.openEditor(at))) return;
      const latest = entryByIdentity(STATE.transcript, editIdentity(entry));
      if (!latest) { say('This message is no longer available; reopen the panel.', 'err'); return; }
      if (JSON.stringify(latest) !== JSON.stringify(entry)) {
        render();
        focusRow(latest.seq, target.at);
        return;
      }
      picker.value = optionValue(target);
      row.classList.add('open');
      box.hidden = false;
      area.value = target.text;
      if (entry.type !== 'user/message') text.textContent = target.text;
      area.setAttribute('aria-label', target.label + ' text for seq ' + entry.seq);
      hint.textContent = '';
      restore.disabled = !canRestoreOriginal(target);
      showMeta(target);
      STATE.draft = { row, box, area, target, entry, save, hint, inline: row.inline };
      row.inline?.start?.(target.text);
      say('Editing seq ' + entry.seq + ', ' + labelOf(target) + '. The original stays in the log.');
      if (STATE.open || row.inline) {
        row.focusEditor();
        if (STATE.open) box.scrollIntoView({ block: 'end' });
      }
    };
    edit.addEventListener('click', () => row.openEditor());
    picker.addEventListener('change', () => {
      const next = chosen();
      if (STATE.draft?.row === row) {
        picker.value = optionValue(STATE.draft.target);
        if (row.inline) { openAt(entry.seq, next.at); return; }
        row.openEditor(next.at);
        return;
      }
      showMeta(next);
      if (entry.type !== 'user/message') text.textContent = next.text;
      area.value = next.text;
      restore.disabled = !canRestoreOriginal(next);
      hint.textContent = '';
    });
    cancel.addEventListener('click', () => {
      const focus = STATE.draft?.inline?.returnFocus || edit;
      const done = () => { say(''); if (focus.isConnected) focus.focus({ preventScroll: true }); };
      if (leaveDraft(done)) done();
    });
    row.editorKeydown = (event) => {
      if (row.inline) event.stopPropagation();
      if (event.isComposing) return;
      if (row.inline && event.key === 'Escape') { event.preventDefault(); cancel.click(); }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault(); event.stopPropagation(); save.click();
      }
    };
    row.addEventListener('keydown', row.editorKeydown);
    const commit = async (restoring = false, confirmed = false) => {
      syncSession();
      const draft = STATE.draft;
      if (!draft || draft.row !== row || save.disabled) return;
      const target = draft.target;
      if (restoring && !canRestoreOriginal(target)) return;
      if (restoring && !confirmed) {
        askRestore(target, () => void commit(true, true));
        return;
      }
      const next = restoring ? target.originalText : area.value;
      if (next === target.text) { hint.textContent = 'nothing changed'; return; }
      const sessionId = STATE.sessionId;
      const epoch = STATE.epoch;
      STATE.request += 1;
      save.disabled = true;
      save.textContent = 'Saving...';
      save.setAttribute('aria-label', 'Saving...');
      row.setAttribute('aria-busy', 'true');
      cancel.disabled = true;
      picker.disabled = true;
      edit.disabled = true;
      restore.disabled = true;
      area.readOnly = true;
      draft.inline?.setReadOnly?.(true);
      hint.textContent = '';
      say('Saving...');
      try {
        // Block index disambiguates identical texts; expected guards concurrent edits.
        const payload = { sessionId, seq: entry.seq, id: entry.id, expected: target.text };
        if (restoring) payload.restore = true;
        else payload.text = next;
        if (Number.isInteger(target.at)) payload.block = target.at;
        const value = await call('contextKit.edit.commit', payload);
        if (!isCurrent(sessionId, epoch)) return;
        if (value.ok !== true) {
          const message = 'Not saved. ' + (value.reason || 'The server refused the edit.');
          hint.textContent = message;
          hint.className = 'why err';
          say(message, 'err');
          return;
        }
        const action = restoring ? 'Restored original ' : 'Saved ';
        const done = value.report && value.report.branch === 'wire'
          ? action + labelOf(target) + '. Applies to the next model request.'
          : action + labelOf(target) + '. Later messages are unchanged.';
        // Keep the native body steady until its refreshed text is available.
        const inPlace = !!draft.inline?.inPlace;
        if (!inPlace) {
          finishDraft(draft);
          STATE.draft = null;
          drafts.delete(sessionId);
        }
        const loaded = await load(true);
        if (inPlace && isCurrent(sessionId, epoch) && STATE.draft === draft) {
          finishDraft(draft);
          STATE.draft = null;
          drafts.delete(sessionId);
          render();
          decorateTranscript();
        }
        // Keep the target-specific confirmation visible after refreshing the list.
        if (isCurrent(sessionId, epoch) && loaded) {
          say(done, 'good');
          if (draft.inline && !STATE.draft) {
            const latest = entryByIdentity(STATE.transcript, editIdentity(entry));
            const pin = draft.inline.node.querySelector('[data-ctxkit-for="' + keyOf(latest?.seq, target.at)
              + '"], [data-ctxkit-for="' + latest?.seq + '"]');
            (pin?.shadowRoot?.querySelector('button') || launch).focus({ preventScroll: true });
          }
          if (STATE.open && !STATE.draft && (!root.activeElement || root.activeElement === wrap)) el('header .x').focus();
        }
      } catch (error) {
        if (!isCurrent(sessionId, epoch)) return;
        const message = 'The request failed. ' + String(error && error.message || error);
        hint.textContent = message;
        hint.className = 'why err';
        say(message, 'err');
      } finally {
        save.disabled = false;
        // The busy word lives in the button only while the request is in flight; the checkmark
        // comes back, so the resting control is never a word again.
        icon(save, 'Save', CHECK_PATH);
        row.removeAttribute('aria-busy');
        cancel.disabled = false;
        picker.disabled = false;
        edit.disabled = false;
        restore.disabled = !canRestoreOriginal(target);
        area.readOnly = false;
        if (STATE.draft === draft) draft.inline?.setReadOnly?.(false);
      }
    };
    save.addEventListener('click', () => void commit());
    restore.addEventListener('click', () => void commit(true));
    return row;
  };

  const renderRecovery = () => {
    const recovery = el('.recovery');
    recovery.replaceChildren();
    recovery.hidden = STATE.operations.length === 0;
    recovery.open = STATE.operations.length > 0;
    el('.deleted-count').textContent = String(STATE.operations.length);
    el('.deleted-empty').hidden = STATE.operations.length > 0;
    launch.title = STATE.operations.length ? 'Edit history · Restore deleted items (' + STATE.operations.length + ')' : 'Edit history';
    launch.setAttribute('aria-label', launch.title);
    launch.toggleAttribute('data-has-deletions', STATE.operations.length > 0);
    if (!STATE.operations.length) return;
    const summary = document.createElement('summary');
    summary.textContent = 'Deleted history · ' + STATE.operations.length;
    recovery.append(summary);
    const help = document.createElement('p'); help.className = 'recovery-help';
    help.textContent = 'Restore an operation to bring its messages and events back. Nothing is permanently erased.';
    recovery.append(help);
    for (const operation of [...STATE.operations].reverse()) {
      const row = document.createElement('div');
      row.className = 'recovery-row';
      const label = document.createElement('span');
      label.textContent = operation.kind === 'delete-turn' ? 'Turn' : operation.kind === 'truncate-after' ? 'Later history'
        : operation.kind === 'delete-event' ? 'Event' : operation.block !== undefined ? 'Block' : 'Message';
      const preview = typeof operation.before === 'string' ? operation.before
        : operation.before?.text || operation.messageId || '';
      label.title = String(preview);
      label.textContent += ' · ' + String(preview).slice(0, 100);
      const restore = document.createElement('button');
      restore.className = 'x restore'; restore.type = 'button';
      restore.title = 'Restore deleted ' + label.textContent;
      icon(restore, restore.title, 'M3 10a9 9 0 1 1 2 8M3 4v6h6');
      const restoreLabel = document.createElement('b'); restoreLabel.textContent = 'Restore'; restore.append(restoreLabel);
      restore.disabled = operation.restorable === false;
      if (restore.disabled) label.textContent += ' · Cannot restore safely in this view';
      restore.addEventListener('click', () => {
        if (ownsEntry(operation)) void mutateHistory('contextKit.edit.restore', { operationId: operation.id }, restore, 'Deleted history restored.');
      });
      row.append(label, restore);
      recovery.append(row);
    }
  };

  const render = () => {
    const focused = root.activeElement;
    const seq = focused?.closest('li.row')?.dataset.seq;
    const selector = focused?.matches('select.target') ? 'select.target' : 'button.edit';
    clearList();
    renderRecovery();
    // Search the effective transcript, not the server's short recent-entry preview.
    const all = [...STATE.transcript, ...STATE.events.filter((event) => !event.hidden)]
      .sort((a, b) => (a.originSeq ?? a.seq) - (b.originSeq ?? b.seq));
    const query = browse.query.trim().toLocaleLowerCase();
    const visible = all.filter((entry) => {
      const targets = targetsOf(entry);
      const category = browse.filter === 'all' || browse.filter === 'events' && entry.event === true
        || browse.filter === 'user' && entry.type === 'user/message'
        || browse.filter === 'assistant' && entry.type === 'assistant/message'
        || browse.filter === 'tools' && (entry.type === 'tool/result' || targets.some((target) => String(target.kind).startsWith('tool')));
      return category && (!query || [entry.type, entry.text, entry.id, ...targets.map((target) => target.text)]
        .join(' ').toLocaleLowerCase().includes(query));
    });
    el('.clear-search').hidden = browse.query.length === 0;
    el('.result-count').textContent = visible.length + ' of ' + all.length + ' elements'
      + (visible.length > browse.limit ? ' · newest ' + browse.limit + ' shown' : '');
    if (visible.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      const title = document.createElement('strong'); title.textContent = all.length ? 'No matching elements.' : 'No messages yet.';
      const help = document.createElement('span'); help.textContent = all.length ? 'Try another search or choose All elements.'
        : STATE.operations.length ? 'Deleted content is available in the Deleted tab.' : 'Messages and events will appear here.';
      empty.append(title, help); list.append(empty);
    }
    if (visible.length > browse.limit) {
      const earlier = document.createElement('li'); earlier.className = 'earlier';
      const more = document.createElement('button'); more.type = 'button'; more.className = 'x';
      more.textContent = 'Show earlier elements (' + (visible.length - browse.limit) + ')';
      more.addEventListener('click', () => {
        const reveal = () => { browse.limit += 60; render(); list.querySelector('li.row .edit, li.row summary')?.focus(); };
        if (leaveDraft(reveal)) reveal();
      });
      earlier.append(more); list.append(earlier);
    }
    for (const entry of visible.slice(-browse.limit)) list.append(decorate(entry));
    updateMutationControls();
    if (STATE.open && seq) (list.querySelector('li[data-seq="' + seq + '"] ' + selector) || el('header .x')).focus();
  };

  const rpcId = () => 'ctxkit-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);

  const call = async (method, payload, signal) => {
    // The generic channel requires the method in both the URL and the envelope.
    const response = await fetch('${channel}/' + method, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: rpcId(), method, payload }),
      signal
    });
    if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + (await response.text()).slice(0, 200));
    const body = await response.json();
    const result = body && body.result;
    if (!result) throw new Error('the server answered without a result');
    if (result.ok !== true) throw new Error((result.error && result.error.message) || 'the channel refused the call');
    return result.value;
  };

  const mutateHistory = async (method, payload, control, message) => {
    syncSession();
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return false; }
    if (!leaveDraft(() => void mutateHistory(method, payload, control, message))) return false;
    const sessionId = STATE.sessionId;
    const epoch = STATE.epoch;
    STATE.request += 1;
    if (control) control.disabled = true;
    try {
      const value = await call(method, { ...payload, sessionId });
      if (!isCurrent(sessionId, epoch)) return false;
      if (value.ok !== true) { say(value.reason || 'The change was refused.', 'err'); return false; }
      moveFocusBeforeHiding();
      const loaded = await load(true);
      if (loaded && isCurrent(sessionId, epoch)) say(message, 'good');
      return loaded;
    } catch (error) {
      if (isCurrent(sessionId, epoch)) say('The request failed. ' + String(error?.message || error), 'err');
      return false;
    } finally { if (control) control.disabled = false; }
  };
  const requestOriginalRestore = (entry, target, control) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!canRestoreOriginal(target)) return;
    const payload = { seq: entry.seq, id: entry.id, block: target.at, expected: target.text, restore: true };
    // The dialog shows the original and waits: restoring used to apply at the first click.
    askRestore(target, () => void mutateHistory('contextKit.edit.commit', payload, control, 'Original ' + labelOf(target) + ' restored.'));
  };
  const requestBlockDeletion = (entry, target, control) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => requestBlockDeletion(entry, target, control))) return;
    askConfirmation('Delete ' + labelOf(target) + '?', target.kind === 'tool-call'
      ? 'The tool call and its result will be removed together from future model requests. This does not undo what the tool did. You can restore them from Deleted history.'
      : 'Only this block will be removed from future model requests. You can restore it from Deleted history.', 'Delete block', () => {
      void mutateHistory('contextKit.edit.deleteBlock', { seq: entry.seq, id: entry.id, block: target.at, expected: target.text }, control, 'Block deleted. Restore it from Deleted history.');
    }, 'Cancel');
  };

  const canDeleteTurn = (entry) => entry?.type === 'user/message' && entry.directUser === true;
  const canDeleteMessage = (entry) => entry?.type === 'assistant/message' || entry?.type === 'user/message';
  const moveFocusBeforeHiding = () => {
    const destination = STATE.open ? el('header .x') : launch;
    destination?.focus?.({ preventScroll: true });
  };
  const requestTurnDeletion = (entry, control) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => requestTurnDeletion(entry, control))) return;
    const latest = entryFor(STATE.transcript, entry.originId);
    if (!canDeleteTurn(latest)) {
      say('This turn is no longer available; reopen the panel.', 'err');
      return;
    }
    askConfirmation('Delete this turn?', 'The selected user message and all assistant work in its turn will be hidden from future model requests. The session log stays unchanged.', 'Delete turn', async () => {
      syncSession();
      if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
      const current = entryFor(STATE.transcript, latest.originId);
      if (!canDeleteTurn(current)) {
        say('This turn is no longer available; reopen the panel.', 'err');
        return;
      }
      const sessionId = STATE.sessionId;
      const epoch = STATE.epoch;
      STATE.request += 1;
      if (control?.isConnected) control.disabled = true;
      say('Deleting turn...');
      try {
        const value = await call('contextKit.edit.deleteTurn', {
          sessionId,
          seq: current.seq,
          id: current.id,
          expected: current.text
        });
        if (!isCurrent(sessionId, epoch)) return;
        if (value.ok !== true) {
          say('Not deleted. ' + (value.reason || 'The server refused the deletion.'), 'err');
          return;
        }
        moveFocusBeforeHiding();
        const loaded = await load(true);
        if (isCurrent(sessionId, epoch) && loaded) {
          say('Turn hidden from future model requests. The session log is unchanged.', 'good');
        }
      } catch (error) {
        if (isCurrent(sessionId, epoch)) say('The request failed. ' + String(error && error.message || error), 'err');
      } finally {
        if (control?.isConnected) control.disabled = false;
      }
    }, 'Cancel');
  };

  const requestTruncateAfter = (entry, control, target) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => requestTruncateAfter(entry, control, target))) return;
    const latest = [...STATE.transcript, ...STATE.events].find((candidate) => !candidate.hidden
      && candidate.seq === entry?.seq && candidate.id === entry?.id);
    if (!latest) { say('This element is no longer available; reopen the panel.', 'err'); return; }
    const block = Number.isInteger(target?.at) ? target.at : undefined;
    askConfirmation('Delete all history after this element?',
      'Keep the selected element, but remove all later blocks, messages and errors. Tool calls keep their paired results. The original log is preserved; use Deleted history to restore this operation.',
      'Delete later history', () => mutateHistory('contextKit.edit.truncateAfter', { seq: latest.seq, id: latest.id,
        ...(block === undefined ? {} : { block }), expected: block === undefined ? latest.text : target.text }, control,
        'Later history deleted. Restore it from Deleted history.'), 'Cancel');
  };
  const requestEventDeletion = (entry, control) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => requestEventDeletion(entry, control))) return;
    askConfirmation(entry.eventGroup ? 'Delete this retry group?' : 'Delete this event?',
      entry.eventGroup ? 'Remove all attempts in this retry group from Chat. Restore them from Deleted history.'
        : 'Remove this event from Chat. The original log is preserved; you can restore it from Deleted history.',
      'Delete event', () => void mutateHistory('contextKit.edit.deleteEvent',
        { seq: entry.seq, id: entry.id, expected: entry.text, ...(entry.eventGroup ? { group: true } : {}) }, control,
        'Event deleted. Restore it from Deleted history.'), 'Cancel');
  };

  // An assistant message is found again by its turn and step, every other message by its verified
  // origin id. A user envelope (a context injection, a plugin message) has no turn or step, so a
  // lookup by position always missed it and reported a message that was still there as gone: the
  // Delete message action of every such message failed before it asked anything.
  const currentMessage = (entry) => entry?.type === 'assistant/message'
    ? entryFor(STATE.transcript, { turn: entry.turn, step: entry.step })
    : entryFor(STATE.transcript, entry?.originId);
  const requestMessageDeletion = (entry, control) => {
    if (!ownsEntry(entry)) return;
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => requestMessageDeletion(entry, control))) return;
    const latest = currentMessage(entry);
    if (!canDeleteMessage(latest)) {
      say('This message is no longer available; reopen the panel.', 'err');
      return;
    }
    const assistant = latest.type === 'assistant/message';
    askConfirmation(assistant ? 'Delete this assistant message?' : 'Delete this user message?', assistant
      ? 'Only this assistant message and any immediately following tool results that belong to it will be hidden from future model requests. The session log stays unchanged.'
      : 'Only this message will be hidden from future model requests; the turn around it stays. The session log stays unchanged and you can restore it from Deleted history.', 'Delete message', async () => {
      syncSession();
      if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
      const current = currentMessage(latest);
      if (!canDeleteMessage(current)) {
        say('This message is no longer available; reopen the panel.', 'err');
        return;
      }
      const sessionId = STATE.sessionId;
      const epoch = STATE.epoch;
      STATE.request += 1;
      if (control?.isConnected) control.disabled = true;
      say('Deleting message...');
      try {
        const value = await call('contextKit.edit.deleteMessage', {
          sessionId,
          seq: current.seq,
          id: current.id,
          expected: current.text
        });
        if (!isCurrent(sessionId, epoch)) return;
        if (value.ok !== true) {
          say('Not deleted. ' + (value.reason || 'The server refused the deletion.'), 'err');
          return;
        }
        moveFocusBeforeHiding();
        const loaded = await load(true);
        if (isCurrent(sessionId, epoch) && loaded) {
          say('Message hidden from future model requests. The session log is unchanged.', 'good');
        }
      } catch (error) {
        if (isCurrent(sessionId, epoch)) say('The request failed. ' + String(error && error.message || error), 'err');
      } finally {
        if (control?.isConnected) control.disabled = false;
      }
    }, 'Cancel');
  };

  const isCurrent = (sessionId, epoch) => ownsPage() && STATE.sessionId === sessionId && STATE.epoch === epoch && currentSessionId() === sessionId;
  const performLoad = async (foreground = false, signal) => {
    syncSession();
    const sessionId = STATE.sessionId;
    const epoch = STATE.epoch;
    const request = ++STATE.request;
    const valid = () => !signal?.aborted && isCurrent(sessionId, epoch) && STATE.request === request;
    // Selection is normally absent while the native controller starts or reconnects.
    if (sessionId === '') { say('Waiting for a conversation to load or be selected.'); return false; }
    if (signal?.aborted) return false;
    try {
      const value = await call('contextKit.edit.list', { sessionId }, signal);
      if (!valid()) return false;
      if (value.ok !== true || (value.sessionId && value.sessionId !== sessionId)) {
        if (foreground || STATE.open) say(value.reason || 'the list is unavailable', 'err');
        STATE.entries = [];
        STATE.transcript = [];
        STATE.hidden = [];
        STATE.events = [];
        STATE.operations = [];
        STATE.listed = false;
        if (!STATE.draft) clearList();
        sub.textContent = '';
        decorateTranscript();
        return false;
      }
      STATE.entries = Array.isArray(value.entries) ? value.entries : [];
      STATE.transcript = Array.isArray(value.transcript) ? value.transcript : STATE.entries;
      STATE.hidden = Array.isArray(value.hidden) ? value.hidden : [];
      STATE.events = Array.isArray(value.events) ? value.events.map((event) => ({ ...event, event: true, editable: false,
        chars: event.text?.length || 0, reason: 'This event can be deleted or restored, but not rewritten.' })) : [];
      STATE.operations = Array.isArray(value.operations) ? value.operations : [];
      for (const entry of [...STATE.entries, ...STATE.transcript, ...STATE.events, ...STATE.hidden, ...STATE.operations]) {
        entryOwners.set(entry, { sessionId, epoch });
      }
      STATE.listed = true;
      const cleanDraft = STATE.draft;
      const latestDraft = cleanDraft && entryByIdentity(STATE.transcript, editIdentity(cleanDraft.entry));
      if (cleanDraft && !cleanDraft.save.disabled && cleanDraft.area.value === cleanDraft.target.text
        && JSON.stringify(latestDraft) !== JSON.stringify(cleanDraft.entry)) {
        STATE.pending ??= { seq: cleanDraft.entry.seq, at: cleanDraft.target.at,
          inline: !!cleanDraft.inline, returnFocus: cleanDraft.inline?.returnFocus,
          identity: editIdentity(cleanDraft.entry) };
        leaveDraft();
      }
      sub.textContent = value.counts.total + ' messages · ' + STATE.events.filter((event) => !event.hidden).length + ' events';
      note.textContent = 'Edit text or use Actions to delete a message, turn or everything after an element. Expand Individual elements for tools, images and individual blocks. Restore deletions in the Deleted tab. Changes affect future requests; the original log is preserved.';
      doctrine.replaceChildren();
      for (const line of value.doctrine || []) {
        const item = document.createElement('li');
        item.textContent = line;
        doctrine.append(item);
      }
      if (value.editor && value.editor.enabled !== true) say('The editor is disabled in dcp.jsonc, so saving will be refused.', 'err');
      else if (!STATE.draft) say('Ready.');
      if (!STATE.draft) render();
      decorateTranscript();
      if (STATE.pending && !drafts.has(sessionId)) {
        const wanted = STATE.pending;
        STATE.pending = null;
        const latest = entryByIdentity(STATE.transcript, wanted.identity);
        const seq = latest?.seq ?? wanted.seq;
        const inline = wanted.inline && !STATE.open && await focusInline(seq, wanted.at, wanted.returnFocus);
        if (!valid()) return false;
        if (!inline) {
          if (wanted.inline) say('This block is not visible in Chat. Expand its turn and try again.', 'err');
          else focusRow(seq, wanted.at);
        }
      } else if (!STATE.draft && drafts.has(sessionId) && (STATE.open || STATE.pending)) {
        const saved = drafts.get(sessionId);
        STATE.pending = null;
        showPanel();
        focusRow(saved.seq, saved.at);
        if (STATE.draft && STATE.draft.entry.id === saved.id) {
          STATE.draft.target = { ...STATE.draft.target, text: saved.expected };
          STATE.draft.area.value = saved.text;
          say('Unsaved ' + labelOf(STATE.draft.target) + ' draft restored. Saving checks the text it originally opened.');
        } else {
          // A durable replacement may have changed seq while this session was away.
          // Keep the draft reachable without silently rebasing its expected text.
          say('An unsaved draft belongs to a replaced message. Copy it before continuing.', 'err');
          const recovery = document.createElement('textarea');
          recovery.value = saved.text;
          recovery.readOnly = true;
          recovery.setAttribute('aria-label', 'Unsaved draft from replaced message');
          list.prepend(recovery);
        }
      }
      // LIST is the single editor surface read. It already carries editor state and counts,
      // so a foreground refresh must not duplicate the work with a STATUS request.
      return true;
    } catch (error) {
      if (valid()) {
        STATE.entries = [];
        STATE.transcript = [];
        STATE.hidden = [];
        STATE.events = [];
        STATE.operations = [];
        STATE.listed = false;
        if (!STATE.draft) clearList();
        sub.textContent = '';
        decorateTranscript();
        if (foreground || STATE.open) say(String(error && error.message || error), 'err');
      }
      return false;
    }
  };

  // While one fetch is active, later refreshes for the same session generation collapse
  // into one follow-up. Every flight owns an abortable lease: a hung request releases the
  // scheduler, and changing sessions aborts the old generation immediately.
  const createLoadScheduler = (perform, generationKey, leaseMs = 10000) => {
    let generation = null;
    const abort = (owner) => {
      if (owner?.controller && !owner.controller.signal.aborted) owner.controller.abort();
    };
    const start = (owner, foreground) => {
      const controller = new AbortController();
      owner.controller = controller;
      let lease;
      let onAbort;
      const stopped = new Promise((resolve) => {
        onAbort = () => resolve(false);
        controller.signal.addEventListener('abort', onAbort, { once: true });
        lease = setTimeout(() => controller.abort(), leaseMs);
      });
      // Normalizing through a microtask gives synchronous throws and asynchronous rejections
      // the same cleanup and queued-continuation path.
      const performed = Promise.resolve().then(() => perform(foreground, controller.signal));
      const observed = performed.then(
        (value) => controller.signal.aborted ? false : value,
        (error) => {
          if (controller.signal.aborted) return false;
          throw error;
        }
      );
      const flight = Promise.race([observed, stopped]).finally(() => {
        clearTimeout(lease);
        controller.signal.removeEventListener('abort', onAbort);
        if (owner.controller === controller) owner.controller = null;
        if (owner.flight === flight) owner.flight = null;
      });
      owner.flight = flight;
      return flight;
    };
    const schedule = (foreground = false) => {
      const key = generationKey();
      if (generation === null || generation.key !== key) {
        const obsolete = generation;
        generation = null;
        if (obsolete) {
          obsolete.queuedForeground = false;
          abort(obsolete);
        }
        generation = { key, flight: null, queued: null, queuedForeground: false, controller: null };
        return start(generation, foreground);
      }
      if (generation.flight === null) return start(generation, foreground);
      const owner = generation;
      owner.queuedForeground ||= foreground;
      if (owner.queued === null) {
        const continueQueued = () => {
          owner.queued = null;
          if (generation !== owner) {
            owner.queuedForeground = false;
            return false;
          }
          const nextForeground = owner.queuedForeground;
          owner.queuedForeground = false;
          return start(owner, nextForeground);
        };
        owner.queued = owner.flight.then(continueQueued, continueQueued);
      }
      return owner.queued;
    };
    schedule.abort = () => {
      const obsolete = generation;
      generation = null;
      if (!obsolete) return;
      obsolete.queuedForeground = false;
      abort(obsolete);
    };
    return schedule;
  };
  const load = createLoadScheduler(performLoad, () => String(STATE.epoch) + '\u0000' + STATE.sessionId);

  // This getter belongs to the page-local sessions controller, never shared persistence.
  const currentSessionId = () => {
    try {
      const selected = window.__DSH_CONTEXT_KIT_SESSION__?.();
      return typeof selected === 'string' && selected.length > 0 ? selected : '';
    } catch {
      return '';
    }
  };

  // Chat keys: 13:input-message<originId> and 14:assistant-step<turn>:<step>.
  // The prefix is the definition-name LENGTH, not render order or log position.
  // From 0.2.1 the flow column wraps its rows in a conversation.chat.flow slot, so a row is
  // still inside [data-chat-flow] but is no longer its child: a child-only selector decorated
  // only nested blocks (tool calls) and left every user message and reply invisible to editing.
  const FLOW_SELECTOR = '[data-chat-flow] [data-chat-flow-key]';
  const PENCIL_ATTR = 'data-ctxkit-pencil';
  const DELETE_ACTION_ATTR = 'data-ctxkit-delete';
  const DELETE_REGION_ATTR = 'data-ctxkit-delete-region';
  const DELETE_STRIP_ATTR = 'data-ctxkit-delete-strip';
  const DELETE_HOVER_ATTR = 'data-ctxkit-delete-row-hover';
  const HIDDEN_TURN_ATTR = 'data-ctxkit-deleted-turn';
  const POINTER_FOCUS_ATTR = 'data-ctxkit-pointer-focus';
  // An explicit icon toolbar floats over each editable region. Text gestures stay native,
  // and the absolutely positioned controls contribute no resting layout or message height.
  const EDIT_ATTR = 'data-ctxkit-edit';
  const AFFORDANCE_ATTR = 'data-ctxkit-affordance';
  // Clicks that belong to the shell or to a reader's own gesture never open the editor: no
  // right-click, no click on a link, code, control or disclosure inside the text, and no click
  // once text is selected.
  const INNER_CONTROL = 'a, button, input, textarea, select, summary, code, pre, [contenteditable], [role="button"], [data-tool], [data-code-block], svg';
  // Kept as an exported script invariant: zero means there is no click-to-edit timer.
  const GESTURE_GRACE = 0;
  // A shadow stylesheet cannot reach the shell's native text nodes. The document rule is kept
  // only for keyboard focus and for action strips that live in the following turn-tail row.
  // Pointer hover paint remains entirely native, preventing a second outline around the message.
  let affordanceStyle = null;
  const installAffordance = () => {
    if (document.head.querySelector('style[' + AFFORDANCE_ATTR + ']') !== null) return;
    const affordance = document.createElement('style');
    affordance.setAttribute(AFFORDANCE_ATTR, '');
    affordance.textContent = [
      FLOW_SELECTOR + ':has([' + PENCIL_ATTR + ']:focus-within:not([' + POINTER_FOCUS_ATTR + '])) [' + EDIT_ATTR + '] { outline: 2px solid var(--studio-accent, var(--dsw-alias-brand-primary, #4d6bfe)); outline-offset: 2px; border-radius: 8px; }',
      // The shell owns the action strip, so never fade or disable that container. Only Context Kit's
      // destructive host stays out of sight until its message, following tail, or control is active.
      '[' + DELETE_ACTION_ATTR + '] { opacity: 0 !important; pointer-events: none !important; }',
      '[' + DELETE_REGION_ATTR + ']:hover [' + DELETE_ACTION_ATTR + '], [' + DELETE_ACTION_ATTR + '][' + DELETE_HOVER_ATTR + '], [data-chat-flow-kind="turn-tail"]:hover [' + DELETE_ACTION_ATTR + '], [' + DELETE_ACTION_ATTR + ']:focus-within:not([' + POINTER_FOCUS_ATTR + ']) { opacity: 1 !important; pointer-events: auto !important; }',
      '@media (hover: none), (pointer: coarse) { [' + DELETE_ACTION_ATTR + '] { opacity: 1 !important; pointer-events: auto !important; } }',
      // A host that found no native action strip lives in the message body. At rest it is
      // invisible, so it must not leave a blank band under the text either: the negative margins
      // cancel its own height and the row gap that placeDeleteAction records in --ctxkit-gap, and
      // the icon floats over the gap on hover, on its own chip. A host followed by another one
      // steps aside so the pair sits side by side, in DOM order. Touch keeps the visible, in-flow
      // icons, because there is no hover to reveal a floating one.
      '@media (hover: hover) and (pointer: fine) {',
      '  [' + DELETE_ACTION_ATTR + ']:not([data-native-strip]) { position: relative; z-index: 5; margin: calc(4px - var(--ctxkit-gap, 0px)) 0 -32px !important; border-radius: 8px; background: var(--dsw-alias-bg-overlay, #252b34); }',
      '  [' + DELETE_ACTION_ATTR + ']:not([data-native-strip]):has(+ [' + DELETE_ACTION_ATTR + ']:not([data-native-strip])) { margin-right: 28px !important; }',
      '}',
      // The audit log remains untouched; deleted content leaves Chat and can be restored
      // using the persistent launcher and the Deleted history section.
      '[' + HIDDEN_TURN_ATTR + '], [data-ctxkit-empty-turn-shell] { display: none !important; }'
    ].join('\\n');
    affordanceStyle = affordance;
    document.head.append(affordance);
  };
  const flowRows = () => [...document.querySelectorAll(FLOW_SELECTOR)].filter((node) => !node.closest('[data-trajectory-scroll]'));
  const chatRows = () => flowRows().filter((node) =>
    ['user', 'steering', 'assistant-step'].includes(node.getAttribute('data-chat-flow-kind')));
  const running = (node) => !!(node.closest('[data-streaming]:not([data-streaming="false"]), [data-state="running"]')
    || node.querySelector('[data-streaming]:not([data-streaming="false"]), [data-state="running"], [data-pending-steering], [data-submission-echo]'));
  const STOP_GENERATION = 'Generation is running. Stop generation before editing or deleting history.';
  const selectedGenerationRunning = () => {
    try { return window.__DSH_CONTEXT_KIT_GENERATING__?.() === true; } catch { return false; }
  };
  const generationRunning = () => selectedGenerationRunning() || chatRows().some(running);
  const generationLocks = new Map();
  const updateMutationControls = () => {
    const busy = generationRunning();
    el('.generation-note').hidden = !busy;
    const buttons = [...root.querySelectorAll('.delete, .restore, .save.accept')];
    for (const host of document.querySelectorAll('[data-ctxkit-pencil], [data-ctxkit-delete], [data-ctxkit-tool-action], [data-ctxkit-restore-row]')) {
      buttons.push(...(host.shadowRoot?.querySelectorAll('.danger, button[title^="Restore"], button[title^="Delete"]') || []));
    }
    for (const [button, previous] of generationLocks) {
      if (!button.isConnected || !busy) {
        if (button.isConnected) button.disabled = previous;
        generationLocks.delete(button);
      }
    }
    if (busy) for (const button of buttons) {
      if (!generationLocks.has(button)) generationLocks.set(button, button.disabled);
      button.disabled = true;
    }
  };
  const flowBody = (node) => {
    return String(node.getAttribute('data-chat-node-key') || node.getAttribute('data-chat-flow-key') || '').replace(/^[0-9]+:/u, '');
  };
  const messageIdOf = (node) => {
    const body = flowBody(node);
    const prefix = ['input-message', 'steering-message', 'developer-message'].find((value) => body.startsWith(value));
    return prefix ? body.slice(prefix.length) : '';
  };
  const turnOf = (node) => {
    const value = node.getAttribute('data-chat-turn');
    return typeof value === 'string' && /^[0-9]+$/u.test(value) ? Number(value) : undefined;
  };
  const stepPrefix = 'assistant-step';
  const stepOf = (node) => {
    const body = flowBody(node);
    if (body.indexOf(stepPrefix) !== 0) return undefined;
    const parts = body.slice(stepPrefix.length).split(':');
    if (parts.length !== 2) return undefined;
    if (!/^[0-9]+$/u.test(parts[0]) || !/^[0-9]+$/u.test(parts[1])) return undefined;
    return { turn: Number(parts[0]), step: Number(parts[1]) };
  };
  // Focus that arrived through the pointer must paint nothing. A closing editor hands focus back
  // to its toolbar control; for a mouse reader that would leave the toolbar open and a ring
  // around the message until the next click elsewhere. Keyboard focus keeps both.
  const trackFocusSource = (host, shadow) => {
    shadow.addEventListener('focusin', (event) => {
      const target = event.target;
      host.toggleAttribute(POINTER_FOCUS_ATTR, !(target instanceof Element && target.matches(':focus-visible')));
    });
    shadow.addEventListener('focusout', () => host.removeAttribute(POINTER_FOCUS_ATTR));
  };
  const pinCss = [
    // The lift (set by placePencil) raises the toolbar over the top edge of its block, so the
    // overlay never sits on the first line of text.
    ':host { position: absolute; display: flex; inset: calc(var(--ctxkit-lift, 0px) * -1) 0 auto auto; align-items: center; width: max-content; height: 28px; z-index: 6; opacity: 0; pointer-events: none; border-radius: 8px; background: var(--dsw-alias-bg-overlay, #252b34); box-shadow: 0 2px 8px #0002; transition: opacity .12s ease; }',
    'button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 6px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary, #a0a6b0); cursor: pointer; }',
    'button:hover { background: var(--dsw-alias-bg-layer-2, #1f242c); color: var(--dsw-alias-label-primary, #eeeeee); }',
    'button svg { width: 16px; height: 16px; } button[hidden] { display: none; }',
    'button.danger:hover { color: var(--dsw-alias-state-error-primary, #d67869); }',
    ':host(:focus-within:not([' + POINTER_FOCUS_ATTR + '])), :host([data-hover]), :host([data-editing]) { opacity: 1; pointer-events: auto; }',
    ':host([data-editing]) { position: relative; inset: auto; width: 100%; height: auto; background: transparent; box-shadow: none; }',
    ':host([data-editing]) > button { display: none; }',
    'button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #fab283); outline-offset: -2px; }',
    '@media (hover: none), (pointer: coarse) { :host { opacity: 1; pointer-events: auto; } }',
    '@media (pointer: coarse) { :host { height: 44px; } button { min-height: 44px; min-width: 44px; } }',
    // Touch has no hover, so the toolbar stays visible. Keep it in the flow after the text it
    // edits: a floating copy would sit on the words for as long as the message is on screen.
    '@media (hover: none), (pointer: coarse) { :host([data-ctxkit-pencil]:not([data-editing])) { position: relative; inset: auto; margin-left: auto; background: transparent; box-shadow: none; } }',
    '@media (prefers-reduced-motion: reduce) { :host { transition: none; } }'
  ].join('\\n');

  // Bare seq markers from the first release still mean the default block.
  const parseKey = (value) => {
    const text = String(value || '');
    const parts = text.split(':');
    if (parts.length === 1 && /^[0-9]+$/u.test(parts[0])) return { seq: Number(parts[0]), at: undefined };
    if (parts.length === 2 && /^[0-9]+$/u.test(parts[0]) && /^[0-9]+$/u.test(parts[1])) {
      return { seq: Number(parts[0]), at: Number(parts[1]) };
    }
    return undefined;
  };
  const keyOf = (seq, at) => (Number.isInteger(at) && at >= 0
    ? String(seq) + ':' + String(at)
    : String(seq));

  // One listener pair per row, including rows whose pencils get replaced.
  const hovered = new WeakSet();
  const hoverOnce = (node) => {
    if (hovered.has(node)) return;
    hovered.add(node);
    const show = (opacity) => {
      if (!ownsPage()) return;
      for (const pin of node.querySelectorAll('[' + PENCIL_ATTR + ']')) pin.style.opacity = opacity;
    };
    node.addEventListener('mouseenter', () => show('1'));
    node.addEventListener('mouseleave', () => show('1'));
  };

  // One pointer listener per row, beside the hover pair above. The press flag matters because the
  // browser collapses an existing selection as the press completes: by the time the click arrives
  // the selection is gone, so whether the reader had one has to be read at press time.
  const pointed = new WeakSet();
  const pressed = { selected: false };
  const regionOwners = new WeakMap();
  const markRegion = (region) => {
    const owners = (regionOwners.get(region) || 0) + 1;
    regionOwners.set(region, owners);
    region.setAttribute(EDIT_ATTR, '');
  };
  const unmarkRegion = (region) => {
    const owners = (regionOwners.get(region) || 0) - 1;
    if (owners > 0) { regionOwners.set(region, owners); return; }
    regionOwners.delete(region);
    region.removeAttribute(EDIT_ATTR);
  };

  /**
   * The pin whose region the click landed in, deepest region first.
   *
   * Regions overlap by design: a chooser answers for the whole message, while a block pin answers
   * for its own block inside it. The innermost match wins, so clicking the answer of a message
   * with a chooser can never be answered by the chooser's outer region.
   */
  const pinAt = (node, target) => {
    let best;
    for (const pin of node.querySelectorAll('[' + PENCIL_ATTR + ']')) {
      for (const region of pin.regions || []) {
        if (!region.contains(target)) continue;
        if (best === undefined) { best = { pin, region }; continue; }
        if (best.region.contains(region)) best = { pin, region };
        else if (region.contains(best.region)) continue;
      }
    }
    return best?.pin;
  };

  // Text gestures belong exclusively to the reader: selection, links and disclosures.
  // Kept inert for older cached clients; only the explicit, keyboard-accessible icon edits.
  const pointerEdit = () => {};

  const pointerOnce = (node) => {
    if (pointed.has(node)) return;
    pointed.add(node);
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const selection = document.getSelection?.();
      pressed.selected = !!(selection && selection.isCollapsed === false);
    });
    node.addEventListener('click', (event) => pointerEdit(node, event));
  };

  /**
   * Where a reader may click to edit this target.
   *
   * One region for a target that names a block: the very element placePencil anchored to. A
   * chooser names no block, so it answers for every text region of its message - never for the
   * whole row, which would put the timestamp and the images in the target too.
   */
  const regionsFor = (node, entry, target, anchor) => {
    if (entry?.type === 'user/message') {
      // The reader clicks the words. The hover actions sit in a strip below the bubble, and that
      // strip is empty space - never the target.
      const { containers } = textLayout(node, entry);
      if (containers.length > 0) return containers;
    }
    if (target.chooser !== true) return [anchor];
    const { containers, thinks } = textLayout(node, entry);
    const regions = [...new Set([...containers, ...thinks])];
    return regions.length > 0 ? regions : [anchor];
  };

  const addPencil = (node, entry, target) => {
    const pin = document.createElement('span');
    pin.setAttribute('data-ctxkit-for', keyOf(entry.seq, target.at));
    const pinRoot = pin.attachShadow({ mode: 'open' });
    trackFocusSource(pin, pinRoot);
    const style = document.createElement('style');
    style.textContent = pinCss;
    pin.setAttribute(PENCIL_ATTR, '1');
    pin.signature = JSON.stringify(target);
    pin.entry = entry;
    pin.target = target;
    const button = document.createElement('button');
    button.type = 'button';
    button.title = 'Edit ' + labelOf(target) + ' (seq ' + entry.seq
      + (Number.isInteger(target.at) ? ', block ' + target.at : '') + ')';
    button.className = labelOf(target);
    // The icon's accessible name identifies the exact raw block, including split Chat seats.
    button.textContent = 'Edit ' + labelOf(target);
    if (target.chooser) {
      button.textContent = 'Edit message';
      button.className = 'chooser';
      button.title = 'Edit message (choose a block)';
    }
    button.setAttribute('aria-label', button.title);
    // Pointer and keyboard activation use the same explicit control, never the message text.
    const open = (at) => {
      if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
      openAt(pin.entry.seq, Number.isInteger(at) ? at : pin.target.at);
    };
    pin.open = open;
    // Regions this pin answers for, filled in by placePencil. Until then it answers for nothing.
    pin.regions = [];
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      open();
    });
    icon(button, button.title, 'm16 3 5 5M4 20l4-1L21 6l-5-5L3 14l-1 7z');
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.title = 'Restore original ' + labelOf(target);
    restore.hidden = target.changed !== true || !canRestoreOriginal(target);
    icon(restore, restore.title, 'M3 10a9 9 0 1 1 2 8M3 4v6h6');
    restore.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation();
      requestOriginalRestore(pin.entry, pin.target, restore);
    });
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'danger';
    // A direct user message is removed as a whole turn by the turn control, never block by block.
    remove.hidden = entry.type === 'user/message';
    remove.title = 'Delete ' + labelOf(target);
    icon(remove, remove.title, 'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5m4-5v5');
    remove.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation();
      requestBlockDeletion(pin.entry, pin.target, remove);
    });
    const copy = document.createElement('button');
    copy.type = 'button'; copy.title = 'Copy ' + labelOf(target);
    const copyPath = 'M8 8h12v12H8zM4 16H3V3h13v1';
    icon(copy, copy.title, copyPath);
    copy.addEventListener('click', async (event) => {
      event.preventDefault(); event.stopPropagation();
      try {
        await navigator.clipboard.writeText(pin.target.text);
        if (!ownsPage()) return;
        icon(copy, 'Copied', CHECK_PATH);
        clearTimeout(pin.copyTimer);
        pin.copyTimer = setTimeout(() => { if (ownsPage()) icon(copy, copy.title, copyPath); }, 1800);
      } catch { say('Copy failed. Select and copy the text.', 'err'); }
    });
    const after = document.createElement('button'); after.type = 'button'; after.className = 'danger';
    after.title = 'Delete everything after this ' + labelOf(target) + ' block';
    after.setAttribute('data-block-suffix', '');
    after.hidden = !blockSuffixNeeded(entry, target);
    icon(after, after.title, 'M5 6h8M5 12h5M5 18h2M17 5v14m-3-3 3 3 3-3');
    after.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation(); requestTruncateAfter(pin.entry, after, pin.target);
    });
    pinRoot.append(style, button, restore, copy, remove, after, document.createElement('slot'));
    node.append(pin);
    return pin;
  };

  // Only verified origin ids or unique assistant positions; never guess id suffixes.
  const MESSAGE_ENVELOPES = ['user/message', 'developer/message'];
  const entryFor = (entries, target) => {
    if (typeof target === 'string') {
      const exact = entries.filter((candidate) => MESSAGE_ENVELOPES.includes(candidate.type) && candidate.originId === target);
      return exact.length === 1 ? exact[0] : undefined;
    }
    if (target === null || typeof target !== 'object') return undefined;
    if (!Number.isInteger(target.turn) || !Number.isInteger(target.step)) return undefined;
    const atStep = entries.filter((candidate) => candidate.type === 'assistant/message'
      && candidate.turn === target.turn && candidate.step === target.step);
    return atStep.length === 1 ? atStep[0] : undefined;
  };

  // Native assistant seats use turn/step. Tool results share that position but
  // are different envelopes, so panel editing must keep their stable origin.
  const editIdentity = (entry) => entry?.type === 'user/message' ? entry.originId
    : entry?.type === 'assistant/message' ? { turn: entry.turn, step: entry.step }
      : { type: entry?.type, originId: entry?.originId ?? entry?.id, originSeq: entry?.originSeq ?? entry?.seq };
  const entryByIdentity = (entries, identity) => {
    if (!identity || typeof identity !== 'object' || !identity.type) return entryFor(entries, identity);
    const exact = entries.filter((entry) => entry.type === identity.type
      && (entry.originId ?? entry.id) === identity.originId && (entry.originSeq ?? entry.seq) === identity.originSeq);
    return exact.length === 1 ? exact[0] : undefined;
  };

  // A context injection (runtime context, skill catalog, model change, tool registry) is a real
  // user or developer envelope: its Chat row carries the same verified origin id as the entry.
  const targetOf = (node) => {
    if (node.getAttribute('data-chat-flow-kind') === 'assistant-step') return stepOf(node);
    if (!['user', 'steering', 'context'].includes(node.getAttribute('data-chat-flow-kind'))) return undefined;
    const id = messageIdOf(node);
    return id === '' ? undefined : id;
  };
  const deletedTurnsOf = (entries) => new Set(entries.filter((entry) => entry?.deletedTurn === true)
    .map((entry) => entry.turn).filter(Number.isInteger));
  const deletedEntryFor = (entries, turns, node, visible = []) => {
    if (node.getAttribute('data-chat-flow-kind') === 'tool-call') {
      const callId = flowBody(node).replace(/^tool-call/u, '');
      const callIds = (entry) => Array.isArray(entry.toolCallIds) ? entry.toolCallIds
        : targetsOf(entry).filter((target) => target.kind === 'tool-call').map((target) => target.toolCallId);
      const owners = entries.flatMap((entry) => callIds(entry).filter((id) => id === callId).map(() => entry));
      if (callId !== '' && owners.length === 1 && !visible.some((entry) => callIds(entry).includes(callId))) return owners[0];
    }
    const exact = entryFor(entries, targetOf(node));
    // Every hidden entry is an applied whole-envelope tombstone, including a
    // steering/user message whose removal did not delete a complete human turn.
    if (exact) return exact;
    // A deleted message is not proof that its native siblings (errors, retries,
    // plugin events, or process groups) were deleted. Empty chrome is handled
    // separately by decorateTurnShells, after exact row visibility is known.
    return undefined;
  };

  // Transcript controls exist only for usable targets. Refused provider state remains explained
  // inside the editor panel, but it never creates a dead or warning-shaped control in the chat.
  // Missing targets retain the shipped implicit target.
  const pinTargets = (entry) => {
    const targets = targetsOf(entry);
    if (targets.length === 0) return entry.editable === true ? [fallbackTarget(entry)] : [];
    return targets.filter((target) => ['text', 'reasoning'].includes(target.kind) && target.editable !== false && target.editStatus !== 'refused');
  };

  // The final raw block and its whole message retain the same suffix boundary. Give
  // that action to the message strip; keep block controls only for earlier boundaries.
  const blockSuffixNeeded = (entry, target) => Number.isInteger(target.at)
    && targetsOf(entry).some((candidate) => candidate.at > target.at);
  const sameTarget = (target, parsed) => (Number.isInteger(target.at) ? Number(target.at) === parsed.at : parsed.at === undefined);

  const pinSeats = new WeakMap();
  const projections = new Map();
  const deleteHosts = new WeakMap();
  const deleteHoverRows = new WeakSet();
  const setDeleteHover = (node, active) => {
    for (const host of deleteHosts.get(node) || []) {
      if (host.ownerRow !== node) continue;
      if (active) host.setAttribute(DELETE_HOVER_ATTR, '');
      else host.removeAttribute(DELETE_HOVER_ATTR);
    }
  };
  const bindDeleteHover = (node) => {
    if (!deleteHoverRows.has(node)) {
      node.addEventListener('mouseenter', () => setDeleteHover(node, true));
      node.addEventListener('mouseleave', () => setDeleteHover(node, false));
      deleteHoverRows.add(node);
    }
    setDeleteHover(node, node.matches?.(':hover') === true);
  };
  const hasToken = (node, suffix) => [...node.classList].some((token) => {
    const match = /^(?:[A-Za-z0-9]+_([A-Za-z]+)|_([A-Za-z]+)_[A-Za-z0-9]+_[0-9]+)$/u.exec(token);
    return match !== null && (match[1] || match[2]) === suffix;
  });
  const embeddedContent = (source) => [...source.querySelectorAll('img, picture, video, audio, svg, canvas, iframe, button, input, textarea, select, [data-tool], [data-variant], [contenteditable]')].some((part) => {
    // Exempt Context Kit controls
    if (part.matches('[data-ctxkit-pencil], [data-ctxkit-delete], [data-ctxkit-projection]')) return false;
    // Exempt any button/svg inside [data-code-block-banner] of a .md-code-block. closest() yields
    // null for a missing ancestor, so an optional chain must be tested for truthiness: a
    // comparison with null would also pass an undefined result and exempt every embedded part.
    if (part.closest('[data-code-block-banner]')?.closest('.md-code-block')) return false;

    // The upstream Markdown code banner's Copy button is decoration, not a separate content block.
    if (!hasToken(source, 'markdown') || !part.matches('button, svg')) return true;
    // A link carries its own glyph inside the anchor: that icon is decoration, not content.
    if (part.matches('svg') && part.closest('a') !== null) return false;
    const button = part.closest('button');
    const block = button?.closest('.md-code-block');
    return !button || !hasToken(button, 'copyButton') || !button.closest('[data-code-block-banner]')
      || !source.contains(block) || !block.querySelector('[data-code-block-content] pre code');
  });
  const restoreDisplay = (record) => {
    if (record.source && record.source.style.getPropertyValue('display') === 'none'
      && record.source.style.getPropertyPriority('display') === 'important') {
      if (record.display) record.source.style.setProperty('display', record.display, record.priority);
      else record.source.style.removeProperty('display');
    }
  };
  const ownedControl = (node) => node.matches?.('[data-ctxkit-pencil], [data-ctxkit-delete], [data-ctxkit-tool-action], [data-ctxkit-restore-row]') === true;
  const projectionCurrent = (record) => record.source.innerHTML === record.html || !!(record.projectedNode
    && record.projectedNode.parentNode === record.source && record.projectedNode.textContent === record.text
    && [...record.source.childNodes].every((node) => node === record.projectedNode || ownedControl(node)));
  const restoreProjection = (record) => {
    if (record.inPlace) {
      if (projectionCurrent(record)) {
        const controls = [...record.source.childNodes].filter(ownedControl);
        record.source.replaceChildren(...record.original.filter((node) => !ownedControl(node)), ...controls);
      }
      record.cleanup();
    } else restoreDisplay(record);
    record.host.remove();
  };
  const textLayout = (node, entry) => {
    const targets = entry ? targetsOf(entry) : [];
    // The native Chat tree still has raw block positions. Tombstones must participate in
    // layout matching, otherwise deleting block zero would map block one onto the wrong text.
    const rawTargets = [...targets, ...(entry?.hiddenBlocks || [])].sort((a, b) => a.at - b.at);
    const texts = rawTargets.filter((target) => seatKind(target) === 'text');
    const thoughts = rawTargets.filter((target) => seatKind(target) === 'reasoning');
    // Slot wrappers are part of the public renderer boundary. Never search arbitrary descendants.
    const slots = [...node.children].filter((child) => child.getAttribute('data-slot') === 'conversation.chat.node');
    const children = slots.length === 1 ? [...slots[0].children] : [];
    const bodies = children.filter((child) => hasToken(child, 'root') && !child.matches('[data-tool], [data-variant]'))
      .flatMap((child) => [...child.children].filter((part) => hasToken(part, 'body')));
    const body = bodies.length === 1 ? bodies[0] : null;
    let containers = [], attachments = [];
    const attachmentTargets = rawTargets.filter((target) => ['image', 'file'].includes(target.kind));
    if (entry?.type === 'user/message') {
      const stacks = children.filter((part) => hasToken(part, 'userRow'))
        .flatMap((part) => [...part.children].filter((stack) => hasToken(stack, 'userStack')));
      containers = stacks.flatMap((stack) => [...stack.children].filter((bubble) => hasToken(bubble, 'bubble')));
      const rows = stacks.flatMap((stack) => [...stack.children].filter((part) => part.hasAttribute('data-message-attachments')));
      if (rows.length === 1 && rows[0].children.length === attachmentTargets.length) attachments = [...rows[0].children];
    } else if (body) containers = [...body.children].filter((part) => hasToken(part, 'markdown'));
    const thinks = body ? [...body.children].flatMap((part) => part.matches('[data-variant="think"]')
      ? [part] : [...part.children].filter((child) => child.matches('[data-variant="think"]'))) : [];
    return { targets, texts, thoughts, containers, thinks, attachments, attachmentTargets };
  };
  const userActionStrip = (node, entry) => {
    const kind = node.getAttribute('data-chat-flow-kind');
    if (entry?.type !== 'user/message' && !['user', 'steering'].includes(kind)) return null;
    const layoutEntry = entry?.type === 'user/message' ? entry : { type: 'user/message', targets: [] };
    const { containers } = textLayout(node, layoutEntry);
    const user = containers[0]?.closest('[class]')?.parentElement?.parentElement;
    return user ? [...user.children].find((part) => hasToken(part, 'actions')) || null : null;
  };
  const assistantActionStrip = (node, entry) => {
    if (node.getAttribute('data-chat-flow-kind') !== 'assistant-step') return null;
    const position = Number.isInteger(entry?.turn) && Number.isInteger(entry?.step)
      ? { turn: entry.turn, step: entry.step }
      : stepOf(node);
    if (!position) return null;
    for (let tail = node.nextElementSibling; tail; tail = tail.nextElementSibling) {
      const kind = tail.getAttribute('data-chat-flow-kind');
      if (kind === 'assistant-step') {
        const sibling = stepOf(tail);
        if (!sibling || sibling.turn !== position.turn || sibling.step !== position.step) return null;
        continue;
      }
      if (kind !== 'turn-tail') return null;
      const tailTurn = turnOf(tail);
      if (!Number.isInteger(tailTurn) || tailTurn !== position.turn) return null;
      return [...tail.querySelectorAll('[class]')].find((part) => hasToken(part, 'actions')) || null;
    }
    return null;
  };
  const releaseDeleteStrip = (strip) => {
    if (strip && strip.querySelector('[' + DELETE_ACTION_ATTR + ']') === null) strip.removeAttribute(DELETE_STRIP_ATTR);
  };
  const deleteLabel = (entry) => entry.type === 'user/message' ? 'Delete this user message' : 'Delete this assistant message';
  const deletionActions = (entry) => {
    if (!entry || entry.hidden) return [];
    const isUserTurn = entry.type === 'user/message' && canDeleteTurn(entry);
    const actions = canDeleteTurn(entry)
      ? [{ key: 'turn:' + entry.seq, label: isUserTurn ? 'Delete this user turn' : 'Delete this assistant turn', title: 'Delete turn', glyph: 'trash', run: requestTurnDeletion }]
      : canDeleteMessage(entry)
        ? [{ key: 'message:' + entry.seq, label: deleteLabel(entry), title: 'Delete message', glyph: 'trash', run: requestMessageDeletion }]
        : entry.event === true
          ? [{ key: 'event:' + entry.seq, label: entry.eventGroup ? 'Delete retry group' : 'Delete this event',
            title: entry.eventGroup ? 'Delete retry group' : 'Delete event', glyph: 'trash', run: requestEventDeletion }] : [];
    actions.push({ key: 'after:' + entry.seq, label: 'Delete everything after this element',
      title: 'Delete everything after this element', glyph: 'truncate', run: requestTruncateAfter });
    return actions;
  };

  const placeDeleteAction = (node, entry) => {
    const strip = userActionStrip(node, entry) || assistantActionStrip(node, entry);
    const tracked = deleteHosts.get(node) || new Set();
    deleteHosts.set(node, tracked);
    const nearby = [
      ...node.querySelectorAll('[' + DELETE_ACTION_ATTR + ']'),
      ...(strip ? strip.querySelectorAll('[' + DELETE_ACTION_ATTR + ']') : [])
    ].filter((host) => host.ownerRow === undefined || host.ownerRow === node);
    for (const host of nearby) {
      host.ownerRow = node;
      tracked.add(host);
    }
    for (const host of [...tracked]) if (!host.isConnected) tracked.delete(host);
    const existing = [...tracked];
    const stripOf = (host) => host.closest?.('[' + DELETE_STRIP_ATTR + ']')
      || (host.parentNode?.hasAttribute?.(DELETE_STRIP_ATTR) ? host.parentNode : null);
    const discard = (host) => {
      const previousStrip = stripOf(host);
      host.remove();
      tracked.delete(host);
      releaseDeleteStrip(previousStrip);
    };
    const actions = deletionActions(entry);
    if (!actions.length) {
      setDeleteHover(node, false);
      for (const host of existing) discard(host);
      for (const ownedStrip of node.querySelectorAll('[' + DELETE_STRIP_ATTR + ']')) releaseDeleteStrip(ownedStrip);
      releaseDeleteStrip(strip);
      deleteHosts.delete(node);
      node.removeAttribute(DELETE_REGION_ATTR);
      return;
    }
    installAffordance();
    node.setAttribute(DELETE_REGION_ATTR, '');
    const wanted = new Set(actions.map((action) => action.key));
    const byKey = new Map();
    for (const host of existing) {
      const key = host.getAttribute(DELETE_ACTION_ATTR);
      if (!wanted.has(key) || byKey.has(key)) discard(host);
      else byKey.set(key, host);
    }
    strip?.setAttribute(DELETE_STRIP_ATTR, '');
    const { containers, thinks } = textLayout(node, entry);
    let fallbackAfter = containers[containers.length - 1] || thinks[thinks.length - 1] || null;
    const place = (host) => {
      const previousStrip = stripOf(host);
      if (strip) {
        host.setAttribute('data-native-strip', '');
        host.style.removeProperty('--ctxkit-gap');
        if (host.parentNode !== strip) strip.append(host);
      } else {
        host.removeAttribute('data-native-strip');
        if (fallbackAfter) fallbackAfter.after(host);
        else if (host.parentNode !== node) node.append(host);
        fallbackAfter = host;
        // A column with a row gap adds that gap for every item, even one of zero height. Record it
        // so the stylesheet can cancel it for the floating host.
        const gap = Number.parseFloat(getComputedStyle(host.parentElement).rowGap) || 0;
        host.style.setProperty('--ctxkit-gap', gap + 'px');
      }
      if (previousStrip !== strip) releaseDeleteStrip(previousStrip);
    };
    for (const action of actions) {
      let host = byKey.get(action.key);
      if (host) {
        host.ownerRow = node;
        host.entry = entry;
        host.action = action;
        const existingButton = host.shadowRoot?.querySelector('button');
        if (existingButton) existingButton.title = action.title;
        place(host);
        continue;
      }
      host = document.createElement('span');
      host.ownerRow = node;
      host.entry = entry;
      host.action = action;
      host.setAttribute(DELETE_ACTION_ATTR, action.key);
      tracked.add(host);
      const actionRoot = host.attachShadow({ mode: 'open' });
      trackFocusSource(host, actionRoot);
      const style = document.createElement('style');
      style.textContent = ':host{display:inline-flex;align-items:center;align-self:flex-end;transition:opacity .12s ease}'
        + 'button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:6px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary, #a0a6b0);cursor:pointer}'
        + 'button:hover{background:var(--dsw-alias-bg-layer-2, #1f242c);color:var(--dsw-alias-state-error-primary, #d67869)}button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary, #fab283);outline-offset:-2px}'
        + 'svg{width:16px;height:16px}'
        + '@media(pointer:coarse){button{min-height:44px;min-width:44px}}';
      const button = document.createElement('button');
      button.type = 'button';
      icon(button, action.label, action.glyph === 'truncate'
        ? 'M5 6h8M5 12h5M5 18h2M17 5v14m-3-3 3 3 3-3'
        : 'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5m4-5v5');
      button.title = action.title;
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        host.action.run(host.entry, button);
      });
      actionRoot.append(style, button);
      place(host);
    }
    bindDeleteHover(node);
  };

  // Decorating a transcript reads the same entry list from several loops. Index it once
  // per pass so a row lookup is a Map read: the unindexed scans ran rows x entries (and
  // rows x rows x entries for tool rows), which is why a long session got slower with
  // every turn instead of staying flat.
  const createTranscriptIndex = (entries) => {
    const byIdentity = new Map();
    const callOwners = new Map();
    const hiddenCallIds = new Set();
    const resultBuckets = new Map();
    const addUnique = (key, entry) => {
      const previous = byIdentity.get(key);
      byIdentity.set(key, previous === undefined ? entry : null);
    };
    for (const entry of entries) {
      if (entry === null || typeof entry !== 'object') continue;
      if (entry.type === 'tool/result' && Number.isInteger(entry.turn) && Number.isInteger(entry.step)) {
        const key = entry.turn + ':' + entry.step;
        const bucket = resultBuckets.get(key);
        if (bucket === undefined) resultBuckets.set(key, [entry]);
        else bucket.push(entry);
      }
      if (MESSAGE_ENVELOPES.includes(entry.type) && typeof entry.originId === 'string' && entry.originId !== '') {
        addUnique('u:' + entry.originId, entry);
      } else if (entry.type === 'assistant/message' && Number.isInteger(entry.turn) && Number.isInteger(entry.step)) {
        addUnique('a:' + entry.turn + ':' + entry.step, entry);
      }
      for (const target of targetsOf(entry)) {
        if (target === null || typeof target !== 'object' || target.kind !== 'tool-call') continue;
        if (typeof target.toolCallId !== 'string' || target.toolCallId === '') continue;
        const bucket = callOwners.get(target.toolCallId);
        if (bucket === undefined) callOwners.set(target.toolCallId, [{ entry, target }]);
        else bucket.push({ entry, target });
      }
      for (const block of entry.hiddenBlocks || []) {
        if (block !== null && typeof block === 'object' && typeof block.toolCallId === 'string' && block.toolCallId !== '') {
          hiddenCallIds.add(block.toolCallId);
        }
      }
    }
    const entryOf = (target) => {
      if (typeof target === 'string') {
        const hit = byIdentity.get('u:' + target);
        return hit === undefined || hit === null ? undefined : hit;
      }
      if (target === null || typeof target !== 'object') return undefined;
      if (!Number.isInteger(target.turn) || !Number.isInteger(target.step)) return undefined;
      const hit = byIdentity.get('a:' + target.turn + ':' + target.step);
      return hit === undefined || hit === null ? undefined : hit;
    };
    const resultsAt = (turn, step) => resultBuckets.get(turn + ':' + step) || [];
    return { entryOf, callOwners, hiddenCallIds, resultsAt };
  };
  // A tool row shows one call and its result, but the listing links neither by id: a result only
  // shares the turn and step of the assistant message that made the call. The pairing is certain
  // when that message holds exactly one call and exactly one result sits at its step. With parallel
  // calls the order would be a guess, and an edit aimed at the wrong result is worse than none.
  const soleToolResult = (owner, lookup) => {
    if (owner?.type !== 'assistant/message') return undefined;
    if (targetsOf(owner).filter((part) => part.kind === 'tool-call').length !== 1) return undefined;
    const results = lookup.resultsAt(owner.turn, owner.step);
    if (results.length !== 1) return undefined;
    const parts = targetsOf(results[0]).filter((part) => part.kind === 'text' && part.editable === true);
    return parts.length === 1 && results[0].editable !== false ? { entry: results[0], at: parts[0].at } : undefined;
  };
  const deleteOwnership = (rows, hiddenFor, index) => {
    const lookup = index || createTranscriptIndex(STATE.transcript);
    const rowState = new Map();
    const ownerCandidate = new Map();
    for (const node of rows) {
      const hidden = hiddenFor(node);
      const entry = lookup.entryOf(targetOf(node));
      rowState.set(node, { hidden, entry });
      if (hidden) continue;
      const actions = deletionActions(entry);
      if (!actions.length) continue;
      const primary = actions[0].key;
      const native = !!(userActionStrip(node, entry) || assistantActionStrip(node, entry));
      const previous = ownerCandidate.get(primary);
      if (!previous || native || !previous.native) ownerCandidate.set(primary, { node, native, actions });
    }
    const deleteOwner = new Map();
    for (const candidate of ownerCandidate.values()) {
      for (const action of candidate.actions) deleteOwner.set(action.key, candidate.node);
    }
    return { rowState, deleteOwner };
  };

  /**
   * Anchor the pin, and mark the regions a reader may click to edit.
   *
   * The pin itself is invisible: it is left as the block's next sibling only so that its
   * keyboard button lives beside the text it edits, and its real work is done by the marks.
   * Marking writes one attribute onto the shell's nodes and never a layout property, so a marked
   * block keeps its own containing block and its own flow. The marks are cleaned up whenever the
   * pin is re-placed or removed, so a row that stops being editable stops accepting clicks.
   */
  const placePencil = (pin, node, entry, target) => {
    installAffordance();
    const { texts, thoughts, containers, thinks } = textLayout(node, entry);
    const think = seatKind(target) === 'reasoning' && thinks.length === thoughts.length ? thinks[thoughts.indexOf(target)] : null;
    const source = entry.type === 'user/message' ? containers[0]
      : containers.length === texts.length ? containers[texts.findIndex((item) => item.at === target.at)] : null;
    const projected = [...(projections.get(node)?.values() || [])].find((record) => record.source === source && !record.inPlace);
    const anchor = think || projected?.host || source || node;
    const parent = anchor;
    // Re-seat after inline editing: the editor moves the pin out of the native block so
    // the block's children can be replaced, and the pin must return to its seat after.
    if (pin.anchor === anchor && pin.isConnected && pin.parentNode === parent) return;
    pin.cleanup?.(); pin.style.cssText = ''; pin.anchor = anchor;
    pin.cleanup = null;
    const regions = regionsFor(node, entry, target, anchor);
    pin.regions = regions;
    // A chooser answers for a whole message, but the reader still clicked one block of it:
    // resolving that block here is what keeps the click on the text instead of throwing the panel
    // open to ask which block was meant.
    pin.blockAt = (element) => {
      if (target.chooser !== true || element === undefined || element === null) return undefined;
      const { texts, thoughts, containers, thinks } = textLayout(node, entry);
      const inPart = (part) => part === element || part.contains(element);
      if (containers.length > 0 && containers.length === texts.length) {
        const index = containers.findIndex(inPart);
        if (index >= 0) return texts[index].at;
      }
      if (thinks.length > 0 && thinks.length === thoughts.length) {
        const index = thinks.findIndex(inPart);
        if (index >= 0) return thoughts[index].at;
      }
      return undefined;
    };
    for (const region of regions) markRegion(region);
    // Shared chooser/block regions retain the mark until their final pin is removed.
    let seat = pinSeats.get(parent);
    if (!seat) {
      const position = parent.style.getPropertyValue('position');
      const priority = parent.style.getPropertyPriority('position');
      const changed = getComputedStyle(parent).position === 'static';
      if (changed) parent.style.setProperty('position', 'relative');
      seat = { owners: 0, position, priority, changed };
      pinSeats.set(parent, seat);
    }
    seat.owners += 1;
    // Float the toolbar over the block's top edge instead of over its first line. The block's own
    // top padding hosts the part that overlaps (a bubble has 10px); a block without padding keeps
    // a 2px overlap so the pointer can travel from the text to the toolbar without leaving it.
    const padding = Number.parseFloat(getComputedStyle(parent).paddingTop) || 0;
    const baseLift = 28 - Math.min(10, Math.max(2, padding));
    pin.style.setProperty('--ctxkit-lift', baseLift + 'px');
    // A block flush with the top of a box that clips its overflow (the body of a folded group, which
    // holds the first Think) cannot float its toolbar over that edge: the box cuts the toolbar off
    // and a few pixels are left, so the reader sees no Edit and no Delete. The room above the block
    // is measured when the reader points at it, because a folded block has no layout before that.
    const fitLift = () => {
      const box = parent.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) return;
      let room = baseLift;
      for (let up = parent.parentElement; up && up !== document.documentElement; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.overflowY === 'visible' || style.display === 'contents') continue;
        room = Math.min(room, Math.max(0, box.top - up.getBoundingClientRect().top));
      }
      pin.style.setProperty('--ctxkit-lift', room + 'px');
    };
    const enter = () => { fitLift(); pin.setAttribute('data-hover', ''); };
    const leave = () => pin.removeAttribute('data-hover');
    for (const region of regions) {
      region.addEventListener('mouseenter', enter);
      region.addEventListener('mouseleave', leave);
    }
    pin.addEventListener('mouseenter', enter);
    pin.addEventListener('mouseleave', leave);
    pin.addEventListener('focusin', fitLift);
    pin.cleanup = () => {
      clearTimeout(pin.copyTimer);
      for (const region of pin.regions || []) {
        unmarkRegion(region);
        region.removeEventListener('mouseenter', enter);
        region.removeEventListener('mouseleave', leave);
      }
      pin.removeEventListener('mouseenter', enter);
      pin.removeEventListener('mouseleave', leave);
      pin.removeEventListener('focusin', fitLift);
      pin.regions = [];
      seat.owners -= 1;
      if (!seat.owners) {
        if (seat.changed && parent.style.getPropertyValue('position') === 'relative') {
          if (seat.position) parent.style.setProperty('position', seat.position, seat.priority);
          else parent.style.removeProperty('position');
        }
        pinSeats.delete(parent);
      }
    };
    pin.style.right = '0px';
    parent.append(pin);
  };
  const projectRow = (node, entry) => {
    if (STATE.draft?.inline?.node === node) return;
    const wanted = [];
    const { targets, texts, thoughts, containers, thinks } = textLayout(node, entry);
    const add = (target, key, source, text, preview = false, anchor = null, includeControls = false) => {
      // Never hide media or independent actions embedded in a familiar container.
      if (source && (source.closest('[data-chat-flow-key]') !== node || source.closest('[data-trajectory-scroll]'))) source = null;
      if (source && embeddedContent(source)) source = null;
      wanted.push({ target, key, source, text, preview, anchor, includeControls, fallback: !source && !includeControls });
    };
    // UserStyleBubble combines all text blocks. Keep per-block editors, but project once.
    if (entry?.type === 'user/message' && entry.editable === true && targets.some((target) => target.kind === 'text')
      && [...targets, ...(entry.hiddenBlocks || [])].every((target) => ['text', 'image', 'file'].includes(target.kind))
      && containers.length === 1 && badgeText(entry)) {
      const message = { ...entry, kind: 'text', label: 'Message' };
      if (entry.changed !== true || entry.editStatus === 'refused' || entry.editStatus === 'mixed') add(message, 'message', null, null);
      else add(message, 'message', containers[0], entry.text);
    }
    for (const target of entry?.type === 'user/message' ? [] : targets) {
      if (!badgeText(target)) continue;
      if (target.changed !== true || target.editStatus === 'refused') {
        add(target, String(target.at), null, null);
      } else if (seatKind(target) === 'text') {
        const source = containers.length === texts.length ? containers[texts.indexOf(target)] : null;
        add(target, String(target.at), source, target.text);
      } else {
        const think = thinks.length === thoughts.length ? thinks[thoughts.indexOf(target)] : null;
        const summaries = think ? [...think.querySelectorAll('[class]')].filter((part) => hasToken(part, 'summaryText')) : [];
        const expanded = think ? [...think.querySelectorAll('[class]')].filter((part) => hasToken(part, 'thinkBody')) : [];
        if (think?.hasAttribute('data-expanded') && expanded.length === 1) {
          add(target, target.at + ':body', expanded[0], target.text);
        } else if (think && !think.hasAttribute('data-expanded') && summaries.length === 1) {
          add(target, target.at + ':summary', summaries[0], target.text.split('\\n')[0].replaceAll('**', ''), true, null, true);
        } else add(target, String(target.at), null, target.text);
      }
    }
    const records = projections.get(node) || new Map();
    const signature = (item) => JSON.stringify([STATE.sessionId, entry?.seq, entry?.id, item.target.at,
      item.text, item.target.text, badgeText(item.target), item.preview, item.fallback, item.includeControls]);
    for (const [key, record] of records) {
      const item = wanted.find((item) => item.key === key);
      if (!item || item.source !== record.source || item.anchor !== record.anchor || signature(item) !== record.signature
        || !record.host.isConnected || (record.inPlace ? !projectionCurrent(record)
          : record.source && (record.source.nextSibling !== record.host || record.source.style.getPropertyValue('display') !== 'none'))) {
        restoreProjection(record);
        records.delete(key);
      }
    }
    for (const item of wanted) {
      if (records.has(item.key)) continue;
      const host = document.createElement('span');
      host.setAttribute('data-ctxkit-projection', item.key);
      const inPlace = item.source && !item.preview && (seatKind(item.target) !== 'reasoning'
        || hasToken(item.source, 'thinkBody') && item.source.children.length === 0);
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = ':host{display:block;max-width:100%;min-width:0;font:inherit;color:inherit}'
        + '.effective-text{white-space:pre-wrap;overflow-wrap:anywhere}.badge,button,summary{font:12px/1.4 system-ui}'
        + '.badge{color:#438361} .refused{color:#b96a25}button{box-sizing:border-box;max-width:100%;margin:4px 8px 4px 0;padding:5px 9px;border:1px solid #ffffff24;border-radius:7px;background:#1d2129;color:#e8eaed;overflow-wrap:anywhere;cursor:pointer}'
        + 'button:focus-visible{outline:2px solid var(--studio-accent,#8caaff);outline-offset:2px}button:disabled{opacity:.5}@media(pointer:coarse){button{min-width:44px;min-height:44px}}'
        + (item.preview ? '.effective-text{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' : '');
      shadow.append(style);
      // Where the Chat layout is not recognised the host keeps its own display, and the effective
      // text is not painted beside it: an original and an edited copy of one answer read as two
      // answers and leave the reader to guess which one the model receives. Such an edit shows a
      // status when part of it was refused, and otherwise only a Restore button.
      const restorable = item.fallback && item.target.changed === true && item.target.editable !== false
        && item.target.editStatus !== 'refused' && canRestoreOriginal(item.target);
      if ((!item.preview || item.includeControls)
        && (['refused', 'mixed'].includes(item.target.editStatus) || (item.fallback && !restorable))) {
        const badge = document.createElement('span');
        badge.className = 'badge' + (item.target.editable === false || ['refused', 'mixed'].includes(item.target.editStatus) ? ' refused' : '');
        badge.textContent = (inPlace ? '' : item.target.label + ': ') + badgeText(item.target);
        shadow.append(badge);
      }
      if (item.text !== null && !inPlace && !item.fallback) {
        const text = document.createElement('div');
        text.className = 'effective-text';
        text.textContent = item.text;
        shadow.append(text);
      }
      if (restorable) {
        const restore = document.createElement('button');
        restore.type = 'button';
        restore.textContent = 'Restore original ' + labelOf(item.target);
        restore.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          requestOriginalRestore(entry, item.target, restore);
        });
        shadow.append(restore);
      }
      const source = item.source;
      const record = { host, source, anchor: item.anchor, signature: signature(item),
        display: source?.style.getPropertyValue('display'), priority: source?.style.getPropertyPriority('display') };
      if (inPlace) {
        record.inPlace = true;
        record.original = [...source.childNodes];
        const whiteSpace = source.style.getPropertyValue('white-space');
        const priority = source.style.getPropertyPriority('white-space');
        record.text = item.text;
        record.projectedNode = document.createTextNode(item.text);
        source.replaceChildren(record.projectedNode);
        source.style.setProperty('white-space', 'pre-wrap');
        record.html = source.innerHTML;
        source.after(host);
        record.cleanup = () => {
          if (source.style.getPropertyValue('white-space') !== 'pre-wrap') return;
          if (whiteSpace) source.style.setProperty('white-space', whiteSpace, priority);
          else source.style.removeProperty('white-space');
        };
      } else if (source) { source.after(host); source.style.setProperty('display', 'none', 'important'); }
      else if (item.anchor) item.anchor.after(host);
      else node.append(host);
      records.set(item.key, record);
    }
    if (records.size) projections.set(node, records);
    else projections.delete(node);
  };
  const blockViews = new Set();
  const toolControls = new Map();
  // Rows with no text surface of their own in Chat (a tool row, a collapsed context injection) get
  // their controls on a small toolbar over the row's top right corner: shown while the row is
  // hovered or focused, always on touch. Editing opens the editor the History drawer uses.
  const openInPanel = (seq, at) => {
    syncSession();
    if (generationRunning()) { say(STOP_GENERATION, 'err'); return; }
    if (!leaveDraft(() => openInPanel(seq, at))) return;
    setHistoryView('history', false);
    showPanel();
    focusRow(seq, at);
  };
  const actionButton = (title, path, danger, run) => {
    const button = document.createElement('button');
    button.type = 'button';
    if (danger) button.className = 'danger';
    button.title = title;
    icon(button, title, path);
    button.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); run(button); });
    return button;
  };
  const mountRowActions = (node, buttons) => {
    const host = document.createElement('span');
    host.setAttribute('data-ctxkit-tool-action', '');
    const shadow = host.attachShadow({ mode: 'open' });
    trackFocusSource(host, shadow);
    const style = document.createElement('style');
    // Touch has no hover and a 44px toolbar, which a 24px collapsed row cannot hold: the row clips a
    // floating toolbar to a sliver. There it sits in the flow under the row, at the right.
    style.textContent = pinCss + ':host{inset:0 0 auto auto}'
      + '@media (hover: none), (pointer: coarse) { :host { position: relative; inset: auto; margin-left: auto; background: transparent; box-shadow: none; } }';
    shadow.append(style, ...buttons);
    const position = node.style.getPropertyValue('position');
    const changed = getComputedStyle(node).position === 'static';
    if (changed) node.style.setProperty('position', 'relative');
    const enter = () => host.setAttribute('data-hover', '');
    const leave = () => host.removeAttribute('data-hover');
    node.addEventListener('mouseenter', enter); node.addEventListener('mouseleave', leave);
    node.append(host);
    return () => {
      host.remove(); node.removeEventListener('mouseenter', enter); node.removeEventListener('mouseleave', leave);
      if (changed && node.style.getPropertyValue('position') === 'relative') {
        if (position) node.style.setProperty('position', position); else node.style.removeProperty('position');
      }
    };
  };
  const decorateBlocks = (ownedRows, hiddenFor, index) => {
    const lookup = index || createTranscriptIndex(STATE.transcript);
    // One walk over the chat rows answers the "does this owner still have a Chat seat"
    // question for every tool row instead of asking it per tool row.
    const chatOwnerIds = new Set();
    for (const row of chatRows()) {
      const owner = lookup.entryOf(targetOf(row));
      if (owner) chatOwnerIds.add(owner.id);
    }
    const wanted = new Set();
    for (const node of ownedRows) {
      if (hiddenFor(node)) continue;
      const entry = lookup.entryOf(targetOf(node));
      if (entry) {
        const layout = textLayout(node, entry);
        for (const block of entry.hiddenBlocks || []) {
          let source;
          if (block.kind === 'reasoning') source = layout.thinks[layout.thoughts.findIndex((target) => target.at === block.at)];
          else if (['image', 'file'].includes(block.kind)) {
            source = layout.attachments?.[layout.attachmentTargets?.findIndex((target) => target.at === block.at)];
          } else if (block.kind === 'text') {
            // UserStyleBubble merges raw texts. A partial deletion is projected as the
            // surviving combined text; never hide its remaining siblings or attachments.
            if (entry.type === 'user/message' && layout.containers.length === 1) {
              if (!layout.targets.some((target) => target.kind === 'text')
                && [...layout.targets, ...(entry.hiddenBlocks || [])].every((target) => ['text', 'image', 'file'].includes(target.kind))) {
                source = layout.containers[0];
              }
            } else source = layout.containers[layout.texts.findIndex((target) => target.at === block.at)];
          }
          if (source) { setDeletedVisibility(source, true); blockViews.add(source); }
        }
      }
      const kind = node.getAttribute('data-chat-flow-kind');
      if (kind === 'context') {
        // A context injection (runtime context, skill catalog, model change) is a collapsed
        // disclosure with no text surface to edit in place, so its controls ride on the row.
        const part = entry && entry.editable !== false
          ? targetsOf(entry).find((candidate) => candidate.kind === 'text' && candidate.editable === true) : undefined;
        const deletable = !!entry && MESSAGE_ENVELOPES.includes(entry.type) && canDeleteMessage(entry);
        if (!entry || running(node) || (!part && !deletable)) continue;
        wanted.add(node);
        const contextSignature = JSON.stringify([entry.id, entry.seq, part ? part.at : null, deletable]);
        const existingContext = toolControls.get(node);
        if (existingContext?.signature === contextSignature) { existingContext.entry = entry; continue; }
        existingContext?.cleanup();
        const contextControl = { signature: contextSignature, entry, cleanup: undefined };
        const contextButtons = [];
        if (part) contextButtons.push(actionButton('Edit ' + labelOf(part), EDIT_PATH, false, () => openInPanel(contextControl.entry.seq, part.at)));
        if (deletable) contextButtons.push(actionButton(deleteLabel(entry), TRASH_PATH, true, (button) => requestMessageDeletion(contextControl.entry, button)));
        contextControl.cleanup = mountRowActions(node, contextButtons);
        toolControls.set(node, contextControl);
        continue;
      }
      if (kind !== 'tool-call') continue;
      const callId = flowBody(node).replace(/^tool-call/u, '');
      const deleted = lookup.hiddenCallIds.has(callId);
      if (deleted) { setDeletedVisibility(node, true); blockViews.add(node); continue; }
      const owners = lookup.callOwners.get(callId) || [];
      if (owners.length !== 1 || running(node)) continue;
      wanted.add(node);
      const { entry: owner, target } = owners[0];
      // Tool-only steps may have no assistant message seat: keep their only suffix control.
      const suffixNeeded = blockSuffixNeeded(owner, target)
        || !chatOwnerIds.has(owner.id);
      const result = soleToolResult(owner, lookup);
      const signature = JSON.stringify([owner.id, target, suffixNeeded, result ? [result.entry.id, result.at] : null]);
      const existingTool = toolControls.get(node);
      if (existingTool?.signature === signature) {
        existingTool.owner = owner;
        existingTool.target = target;
        existingTool.result = result;
        continue;
      }
      existingTool?.cleanup();
      const control = { signature, owner, target, result, cleanup: undefined };
      const buttons = [];
      if (target.editable !== false) {
        buttons.push(actionButton('Edit tool call', EDIT_PATH, false, () => openInPanel(control.owner.seq, control.target.at)));
      }
      if (result) {
        buttons.push(actionButton('Edit tool result', RESULT_PATH, false, () => openInPanel(control.result.entry.seq, control.result.at)));
      }
      buttons.push(actionButton('Delete tool call and result', TRASH_PATH, true,
        (button) => requestBlockDeletion(control.owner, { ...control.target, label: 'Tool call' }, button)));
      const after = actionButton('Delete everything after this tool interaction', TRUNCATE_PATH, true,
        (button) => requestTruncateAfter(control.owner, button, control.target));
      after.hidden = !suffixNeeded;
      buttons.push(after);
      control.cleanup = mountRowActions(node, buttons);
      toolControls.set(node, control);
    }
    for (const [node, control] of toolControls) if (!wanted.has(node)) { control.cleanup(); toolControls.delete(node); }
  };

  const rowRestores = new Map();
  const turnShells = new Set();
  const TURN_SHELL_ATTR = 'data-ctxkit-empty-turn-shell';
  // ChatNodeSeat and ChatGroupSeat publish location.turn.turn here. Neither
  // synthetic node keys nor event seqs are turn numbers. Never infer one.
  const isGroup = (node) => node.hasAttribute('data-chat-group-key') && node.hasAttribute('data-step-process');
  const isShell = (node) => isGroup(node)
    || ['turn-head', 'turn-process', 'turn-tail'].includes(node.getAttribute('data-chat-flow-kind'));
  // Turns that still own a visible message or event. Offscreen retained messages and events are
  // evidence too, so this reads the whole listing and not only the rows on screen.
  const retainedTurnsOf = () => new Set([...STATE.transcript.map((entry) => entry.turn),
    ...STATE.events.filter((event) => event.hidden !== true).map((event) => event.turn)]);
  // A deleted turn removes every envelope it owned, but Chat also renders rows that have no entry
  // of their own: injected context rows whose message was not matched, process wrappers, rows of
  // history that was compacted away. Once no message or event of the turn survives, such a row is
  // residue of the deletion and must go with the turn instead of hanging in an empty gap.
  const orphanedByDeletion = (node, hiddenTurns, retainedTurns) => {
    const turn = turnOf(node);
    if (turn === undefined || !hiddenTurns.has(turn) || retainedTurns.has(turn)) return false;
    return !isShell(node) && !running(node);
  };
  const decorateTurnShells = (ownedRows) => {
    const wanted = new Set();
    const deleted = (node) => hiddenRows.has(node) && node.hasAttribute(HIDDEN_TURN_ATTR) && !running(node);
    const outerFlow = (node) => {
      let flow = node.closest('[data-chat-flow]');
      for (let parent = flow?.parentElement?.closest('[data-chat-flow]'); parent;
        parent = flow.parentElement?.closest('[data-chat-flow]')) flow = parent;
      return flow;
    };
    if (!generationRunning()) {
      const rows = new Set(ownedRows);
      const retainedTurns = retainedTurnsOf();
      const byFlow = new Map();
      for (const node of flowRows()) {
        const flow = outerFlow(node);
        const turn = turnOf(node);
        if (!byFlow.has(flow)) byFlow.set(flow, new Map());
        const turns = byFlow.get(flow);
        if (!turns.has(turn)) turns.set(turn, []);
        turns.get(turn).push(node);
      }
      // Prove nested process groups first; an unverified group is surviving
      // content for the turn even if its children have no turn attribution.
      const candidates = [...ownedRows.filter(isGroup).reverse(), ...ownedRows.filter((node) => !isGroup(node))];
      for (const node of candidates) {
        if (!isShell(node) || running(node)) continue;
        const turn = turnOf(node);
        if (!Number.isSafeInteger(turn)) continue;
        const group = isGroup(node);
        if (group) {
          const bodies = [...node.querySelectorAll('[data-step-process-content]')]
            .filter((body) => body.closest('[data-chat-group-key]') === node);
          // Native GroupMembers emits flow seats directly. Extra raw/plugin
          // content is not proof of deletion, even when it lacks a flow key.
          if (bodies.length !== 1 || [...bodies[0].childNodes].some((part) => part.nodeType === 1
            ? !part.hasAttribute('data-chat-flow-key') : part.nodeType === 3 && part.textContent.trim() !== '')) continue;
        }
        const members = group
          ? [...node.querySelectorAll('[data-chat-flow-key]')]
          : (byFlow.get(outerFlow(node))?.get(turn) || []);
        // A wrapper with an unowned/recycled child must never make that child
        // disappear. Native collapsed/hidden content is still surviving content.
        if (members.some((row) => !rows.has(row) || turnOf(row) !== turn || running(row))) continue;
        const content = members.filter((row) => !isShell(row) || isGroup(row) && !wanted.has(row));
        if (content.length === 0 || !content.every(deleted)) continue;
        // Offscreen retained messages/events are evidence too. For a nested
        // process group its explicit children, not the whole Turn, own the seat.
        if (!group && retainedTurns.has(turn)) continue;
        wanted.add(node);
      }
    }
    // Stable attribute ownership avoids observer churn and preserves React's
    // native hidden/until-found/process state, including on Restore and reuse.
    for (const node of turnShells) if (!wanted.has(node)) {
      node.removeAttribute(TURN_SHELL_ATTR);
      turnShells.delete(node);
    }
    for (const node of wanted) {
      if (!node.hasAttribute(TURN_SHELL_ATTR)) node.setAttribute(TURN_SHELL_ATTR, '');
      turnShells.add(node);
    }
  };
  const operationForRow = (node, entry) => {
    if (entry?.operationId) {
      const exact = STATE.operations.find((operation) => operation.id === entry.operationId);
      if (exact) return exact;
    }
    const ids = new Set();
    if (entry?.id !== undefined) ids.add(String(entry.id));
    const rawId = messageIdOf(node);
    if (rawId !== '') ids.add(String(rawId));
    if (ids.size === 0 && Number.isInteger(entry?.turn)) {
      for (const hidden of STATE.hidden) {
        if (hidden.turn === entry.turn && hidden.id !== undefined) ids.add(String(hidden.id));
      }
    }
    return STATE.operations.find((operation) => (operation.removedIds ?? []).some((id) => ids.has(String(id)))
      || (operation.messageId !== undefined && ids.has(String(operation.messageId))));
  };
  const decorateRowRestores = (ownedRows, hiddenFor) => {
    const wanted = new Set();
    for (const node of ownedRows) {
      const entry = hiddenFor(node);
      if (!entry) continue;
      const operation = operationForRow(node, entry);
      if (!operation) continue;
      wanted.add(node);
      const signature = operation.id;
      const existingRestore = rowRestores.get(node);
      if (existingRestore?.signature === signature) {
        existingRestore.operation = operation;
        continue;
      }
      existingRestore?.cleanup();
      const host = document.createElement('span');
      host.setAttribute('data-ctxkit-restore-row', operation.id);
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = pinCss + ':host{position:absolute;right:4px;top:4px;z-index:7}';
      const control = { signature, operation, cleanup: undefined };
      const button = document.createElement('button');
      button.type = 'button';
      button.title = operation.kind === 'delete-turn' ? 'Restore this turn'
        : operation.kind === 'truncate-after' ? 'Restore later history' : 'Restore this message';
      icon(button, button.title, 'M3 10a9 9 0 1 1 2 8M3 4v6h6');
      button.addEventListener('click', (event) => {
        event.preventDefault(); event.stopPropagation();
        if (!ownsEntry(control.operation)) return;
        void mutateHistory('contextKit.edit.restore', { operationId: control.operation.id }, button,
          control.operation.kind === 'delete-turn' ? 'Turn restored.' : 'Deleted history restored.');
      });
      shadow.append(style, button);
      const parent = node;
      const position = parent.style.getPropertyValue('position');
      const changed = getComputedStyle(parent).position === 'static';
      if (changed) parent.style.setProperty('position', 'relative');
      const enter = () => host.setAttribute('data-hover', '');
      const leave = () => host.removeAttribute('data-hover');
      parent.addEventListener('mouseenter', enter); parent.addEventListener('mouseleave', leave);
      parent.append(host);
      control.cleanup = () => {
        host.remove();
        parent.removeEventListener('mouseenter', enter); parent.removeEventListener('mouseleave', leave);
        if (changed && parent.style.getPropertyValue('position') === 'relative') {
          if (position) parent.style.setProperty('position', position); else parent.style.removeProperty('position');
        }
      };
      rowRestores.set(node, control);
    }
    for (const [node, control] of rowRestores) if (!wanted.has(node)) { control.cleanup(); rowRestores.delete(node); }
  };

  const pinnedRows = new Set();
  const rowOwners = new WeakMap();
  const hiddenRows = new WeakSet();
  const setDeletedVisibility = (node, hidden) => {
    if (hidden) {
      if (!node.hasAttribute(HIDDEN_TURN_ATTR)) {
        node.setAttribute(HIDDEN_TURN_ATTR, '');
        hiddenRows.add(node);
      }
      return;
    }
    if (hiddenRows.has(node)) {
      node.removeAttribute(HIDDEN_TURN_ATTR);
      hiddenRows.delete(node);
    }
  };
  const restoreDeletedVisibility = () => {
    for (const node of document.querySelectorAll('[' + HIDDEN_TURN_ATTR + ']')) setDeletedVisibility(node, false);
  };
  const decorateTranscript = () => {
    const draft = STATE.draft;
    if (draft?.inline && (!draft.inline.host.isConnected || !draft.inline.source.isConnected
      || (draft.inline.inPlace && (draft.inline.source.innerHTML !== draft.inline.html
        || draft.inline.source.checkVisibility?.() === false
        || draft.inline.think && draft.inline.think.hasAttribute('data-expanded') !== draft.inline.expanded))
      || running(draft.inline.node) || !draft.save.disabled && entryFor(STATE.transcript, targetOf(draft.inline.node))?.id !== draft.entry.id)) {
      // React may unmount a bubble or disclosure. Move the existing editor, never lose its draft.
      draft.inline.cleanup?.();
      for (const hidden of draft.inline.hidden) restoreDisplay(hidden);
      draft.inline.host.remove();
      draft.inline = null;
      draft.row.inline = null;
      list.querySelector('li[data-seq="' + draft.entry.seq + '"]')?.remove();
      list.prepend(draft.row);
      showPanel();
      draft.area.focus();
      say('The Chat block moved. Your draft is kept here; saving still checks the original target.', 'err');
    }
    installAffordance();
    const ownedRows = flowRows().filter((node) => {
      if (STATE.sessionId === '') return false;
      if (!rowOwners.has(node)) rowOwners.set(node, STATE.sessionId);
      return rowOwners.get(node) === STATE.sessionId;
    });
    const rows = ownedRows.filter((node) =>
      ['user', 'steering', 'assistant-step'].includes(node.getAttribute('data-chat-flow-kind')));
    const rowSet = new Set(rows);
    const index = createTranscriptIndex(STATE.transcript);
    const hiddenTurns = deletedTurnsOf(STATE.hidden);
    // Index the event list once per decoration instead of once per row. The old shape
    // called flowBody(node) inside the filter, so a pass over N rows and E events cost
    // N * E DOM reads: cheap on a fresh transcript, hundreds of milliseconds once a long
    // session carries a few thousand events, and it grows with every turn.
    const eventsByBody = new Map();
    for (const event of STATE.events) {
      if (typeof event.flowBody !== 'string') continue;
      const bucket = eventsByBody.get(event.flowBody);
      if (bucket === undefined) eventsByBody.set(event.flowBody, [event]);
      else bucket.push(event);
    }
    const eventFor = (node) => {
      const matches = eventsByBody.get(flowBody(node)) || [];
      if (!matches.length) return undefined;
      if (!flowBody(node).startsWith('model-retry')) return matches.length === 1 ? matches[0] : undefined;
      // A native retry row aggregates attempts. Individual panel deletions may hide one
      // attempt, but only deleting the entire correlated group may hide its Chat seat.
      const visible = matches.filter((event) => !event.hidden);
      const last = (visible.length ? visible : matches).reduce((a, b) => a.seq > b.seq ? a : b);
      const group = { ...last, eventGroup: true, hidden: visible.length === 0 };
      entryOwners.set(group, entryOwners.get(last));
      return group;
    };
    const hiddenCache = new Map();
    const hiddenFor = (node) => {
      if (hiddenCache.has(node)) return hiddenCache.get(node);
      const event = eventFor(node);
      const hidden = event?.hidden ? event : deletedEntryFor(STATE.hidden, hiddenTurns, node, STATE.transcript);
      hiddenCache.set(node, hidden);
      return hidden;
    };
    for (const part of blockViews) setDeletedVisibility(part, false);
    blockViews.clear();
    const retainedTurns = retainedTurnsOf();
    for (const node of ownedRows) {
      setDeletedVisibility(node, !!hiddenFor(node) || orphanedByDeletion(node, hiddenTurns, retainedTurns));
    }
    decorateBlocks(ownedRows, hiddenFor, index);
    decorateRowRestores(ownedRows, hiddenFor);

    // Grouped reasoning and answer seats may expose the same canonical assistant position. Pick one
    // DOM owner per destructive action, preferring a row that can use the shell's matching action
    // strip and otherwise the last rendered seat. This also converges stale duplicates after rerender.
    const { rowState, deleteOwner } = deleteOwnership(rows, hiddenFor, index);
    const eventOwners = new Map();
    for (const node of ownedRows) {
      const event = eventFor(node);
      if (event && !event.hidden && !eventOwners.has(event.seq)) eventOwners.set(event.seq, node);
    }
    for (const host of document.querySelectorAll('[' + DELETE_ACTION_ATTR + ']')) {
      const row = host.ownerRow || host.closest(FLOW_SELECTOR);
      const key = host.getAttribute(DELETE_ACTION_ATTR);
      const event = row && eventFor(row);
      if (event && eventOwners.get(event.seq) === row) continue;
      if (!rowSet.has(row) || deleteOwner.get(key) !== row) {
        const strip = host.closest('[' + DELETE_STRIP_ATTR + ']');
        row?.removeAttribute(DELETE_REGION_ATTR);
        for (const ownedStrip of row?.querySelectorAll?.('[' + DELETE_STRIP_ATTR + ']') || []) ownedStrip.removeAttribute(DELETE_STRIP_ATTR);
        host.remove();
        releaseDeleteStrip(strip);
      }
    }
    for (const [node, records] of projections) {
      if (rowSet.has(node) && !running(node) && !hiddenFor(node)) continue;
      for (const record of records.values()) restoreProjection(record);
      projections.delete(node);
    }
    for (const node of pinnedRows) {
      if (rowSet.has(node) && !hiddenFor(node) && index.entryOf(targetOf(node))) continue;
      for (const pin of node.querySelectorAll('[' + PENCIL_ATTR + ']')) { pin.cleanup?.(); pin.remove(); }
      pinnedRows.delete(node);
    }
    for (const node of rows) {
      const { hidden, entry } = rowState.get(node);
      if (hidden) {
        placeDeleteAction(node, undefined);
        continue;
      }
      projectRow(node, running(node) ? undefined : entry);
      const actions = deletionActions(entry);
      const ownsDelete = actions.length > 0 && actions.every((action) => deleteOwner.get(action.key) === node);
      placeDeleteAction(node, ownsDelete ? entry : undefined);
      if (STATE.draft?.inline?.node === node) continue;
      // ONE PENCIL PER EDITABLE TARGET: a reply of [reasoning, text] gets two - the
      // answer and the thinking - a message with one target gets one, and a message that
      // offers none gets none. The markers are read back off the row itself, so a
      // re-decoration adds nothing and a pencil whose target is gone is removed.
      const layout = textLayout(node, entry);
      const offers = entry === undefined ? [] : pinTargets(entry);
      // Split reasoning/response seats share a message id, not the content they render.
      const wanted = offers.filter((target) => seatKind(target) === 'reasoning'
        ? layout.thinks.length > 0
        : layout.containers.length > 0);
      if (wanted.length) pinnedRows.add(node);
      const pinned = new Map();
      for (const pin of node.querySelectorAll('[' + PENCIL_ATTR + ']')) {
        const parsed = parseKey(pin.getAttribute('data-ctxkit-for'));
        const keep = entry !== undefined && parsed !== undefined && parsed.seq === Number(entry.seq)
          && wanted.some((target) => sameTarget(target, parsed) && pin.signature === JSON.stringify(target));
        if (keep) pinned.set(keyOf(parsed.seq, parsed.at), pin);
        else { pin.cleanup?.(); pin.remove(); }
      }
      for (const target of wanted) {
        const key = keyOf(entry.seq, target.at);
        let pin = pinned.get(key);
        if (pin === undefined) {
          pin = addPencil(node, entry, target);
          pinned.set(key, pin);
        } else {
          pin.entry = entry;
          pin.target = target;
        }
        const suffix = pin.shadowRoot?.querySelector('[data-block-suffix]');
        if (suffix) suffix.hidden = !blockSuffixNeeded(entry, target);
        placePencil(pin, node, entry, target);
      }
      if (!wanted.length) pinnedRows.delete(node);
    }
    for (const node of eventOwners.values()) placeDeleteAction(node, eventFor(node));
    decorateTurnShells(ownedRows);
    updateMutationControls();
  };

  // The transcript changes under us: messages stream, sessions switch, nodes are
  // recycled. The SHAPE (which message keys are on screen) decides whether the
  // list has to be fetched again - a streamed token changes the text but not the
  // shape, so typing in a reply costs no requests.
  const syncSession = () => {
    const found = currentSessionId();
    if (found === STATE.sessionId) return;
    // Abort before changing the generation key, so no request for the departing session can
    // retain the scheduler lease or start its queued foreground continuation.
    load.abort();
    // Retained rows still belong to the departing session, even before their first decoration.
    if (STATE.sessionId !== '') {
      for (const node of flowRows()) if (!rowOwners.has(node)) rowOwners.set(node, STATE.sessionId);
    }
    restoreDeletedVisibility();
    const draft = STATE.draft;
    settleConfirmation();
    if (draft && draft.area.value !== draft.target.text) {
      drafts.set(STATE.sessionId, { seq: draft.entry.seq, id: draft.entry.id, at: draft.target.at,
        text: draft.area.value, expected: draft.target.text });
    }
    if (draft) finishDraft(draft);
    STATE.sessionId = found;
    STATE.epoch += 1;
    STATE.request += 1;
    STATE.draft = null;
    STATE.pending = null;
    STATE.entries = [];
    STATE.transcript = [];
    STATE.hidden = [];
    STATE.events = [];
    STATE.operations = [];
    resetHistoryBrowse();
    renderRecovery();
    STATE.listed = false;
    clearList();
    sub.textContent = '';
    doctrine.replaceChildren();
    note.textContent = '';
    say(found ? 'Session changed. Unsaved drafts are kept separately for each session.'
      : 'Waiting for a conversation to load or be selected.');
    decorateTranscript();
  };
  let shape = '';
  const flowShape = () => STATE.sessionId + '|' + flowRows().map((node) => node.getAttribute('data-chat-flow-key')
    + ':' + node.getAttribute('data-chat-flow-kind') + ':' + running(node)).join('|');
  const watch = () => ownsPage() ? load(false) : Promise.resolve(false);
  // A full decoration has to stay cheap on a long session, so keep the last timings on the
  // page: a slow pass can then be diagnosed from the console instead of a profiler run.
  const decorateTimings = [];
  const recordDecorate = (ms) => {
    decorateTimings.push(Math.round(ms * 10) / 10);
    if (decorateTimings.length > 20) decorateTimings.shift();
    try {
      window.__ctxkitPerf = { decorate: decorateTimings.slice(), rows: flowRows().length };
    } catch (error) { /* a frozen window must not break decoration */ }
  };
  let queued = null;
  let forceRefresh = false;
  const schedule = (force = false) => {
    if (!ownsPage()) return;
    syncSession();
    forceRefresh ||= force;
    if (queued !== null) return;
    queued = window.setTimeout(() => {
      queued = null;
      if (!ownsPage()) return;
      const beganAt = performance.now();
      const next = flowShape();
      const refresh = forceRefresh || next !== shape;
      forceRefresh = false;
      shape = next;
      decorateTranscript();
      recordDecorate(performance.now() - beganAt);
      if (refresh) void watch();
    }, 120);
  };
  // Attribute changes catch recycled identities and streaming completion. Ignore our
  // own insertions; shadow mutations never cross this observer boundary.
  const owned = (node) => node.nodeType === 1 && (node.hasAttribute(PENCIL_ATTR) || node.hasAttribute(DELETE_ACTION_ATTR) || node.hasAttribute('data-ctxkit-surface') || node.hasAttribute('data-ctxkit-projection') || node.hasAttribute('data-ctxkit-inline'));
  const bodyObserver = new MutationObserver((records) => {
    if (ownsRevision() && !HOST.isConnected) { LIFECYCLE.dispose(); return; }
    if (!ownsPage()) return;
    if (records.some((record) => record.type !== 'childList' || record.removedNodes.length > 0
      || [...record.addedNodes, ...record.removedNodes].some((node) => !owned(node)))) schedule();
  });
  bodyObserver.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ['data-chat-flow-key', 'data-chat-flow-kind', 'data-streaming', 'data-state', 'data-expanded', 'class', 'hidden'] });
  const onFocus = () => schedule(STATE.open);
  const onSession = () => schedule(true);
  const onBeforeUnload = (event) => {
    if (!ownsPage()) return;
    if (drafts.size || (STATE.draft && (STATE.draft.save.disabled || STATE.draft.area.value !== STATE.draft.target.text))) {
      event.preventDefault();
      event.returnValue = '';
    }
  };
  window.addEventListener('focus', onFocus);
  window.addEventListener('dsh-context-kit:session', onSession);
  window.addEventListener('dsh-context-kit:generation', onSession);
  window.addEventListener('beforeunload', onBeforeUnload);
  LIFECYCLE.dispose = () => {
    if (LIFECYCLE.disposed) return;
    LIFECYCLE.disposed = true;
    bodyObserver.disconnect();
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('dsh-context-kit:session', onSession);
    window.removeEventListener('dsh-context-kit:generation', onSession);
    window.removeEventListener('beforeunload', onBeforeUnload);
    generationLocks.clear();
    if (queued !== null) { clearTimeout(queued); queued = null; }
    clearTimeout(noticeTimer);
    load.abort();
    settleConfirmation();
    if (STATE.draft) { finishDraft(STATE.draft); STATE.draft = null; }
    for (const records of projections.values()) for (const record of records.values()) restoreProjection(record);
    projections.clear();
    for (const control of toolControls.values()) control.cleanup();
    toolControls.clear();
    for (const control of rowRestores.values()) control.cleanup();
    rowRestores.clear();
    for (const node of turnShells) node.removeAttribute(TURN_SHELL_ATTR);
    turnShells.clear();
    blockViews.clear();
    for (const pin of document.querySelectorAll('[' + PENCIL_ATTR + ']')) { pin.cleanup?.(); pin.remove(); }
    for (const host of document.querySelectorAll('[' + DELETE_ACTION_ATTR + ']')) {
      const strip = host.closest('[' + DELETE_STRIP_ATTR + ']');
      host.remove(); releaseDeleteStrip(strip);
    }
    for (const node of document.querySelectorAll('[' + DELETE_REGION_ATTR + ']')) node.removeAttribute(DELETE_REGION_ATTR);
    for (const strip of document.querySelectorAll('[' + DELETE_STRIP_ATTR + ']')) strip.removeAttribute(DELETE_STRIP_ATTR);
    restoreDeletedVisibility();
    affordanceStyle?.remove();
    if (window[LIFECYCLE_KEY] === LIFECYCLE) delete window[LIFECYCLE_KEY];
    if (HOST.__dshContextKitEditorOwner === OWNER) HOST.remove();
  };

  // The pencil knows WHICH BLOCK it was drawn for, so the row is opened on that target:
  // the picker is moved to it first, because opening the row reads the selection. A caller
  // holding the ATTRIBUTE may pass "<seq>:<at>" as one string - the same thing written
  // down - and the bare "<seq>" of the first release still means the default block.
  const targetKey = (seq, at) => {
    const written = typeof seq === 'string' ? parseKey(seq) : undefined;
    if (written !== undefined) return written;
    return { seq, at: Number.isInteger(at) ? at : undefined };
  };

  const focusRow = (seq, at) => {
    const wanted = targetKey(seq, at);
    let row = list.querySelector('li.row[data-seq="' + wanted.seq + '"]');
    if (!row) {
      const entry = STATE.transcript.find((entry) => entry.seq === wanted.seq);
      if (entry) { row = decorate(entry); list.prepend(row); }
    }
    if (row === null) {
      say('seq ' + wanted.seq + ' is not in the list any more; reload it.', 'err');
      return;
    }
    row.scrollIntoView({ block: 'center' });
    row.openEditor?.(wanted.at);
  };

  const focusInline = async (seq, at, returnFocus) => {
    const entry = STATE.transcript.find((entry) => entry.seq === seq);
    if (!entry || drafts.has(STATE.sessionId)) return false;
    const offers = pinTargets(entry);
    const target = Number.isInteger(at) ? offers.find((target) => target.at === at)
      : offers.find((target) => seatKind(target) === 'text') || offers[0];
    if (!target) return false;
    const rows = chatRows().filter((node) => rowOwners.get(node) === STATE.sessionId && !running(node)
      && entryFor(STATE.transcript, targetOf(node)) === entry);
    // A 0.2.1 assistant step renders twice: the message row and a process-block row that carries the
    // same step key. Only the row whose pin names a real region anchors the target being edited.
    const anchors = (row) => {
      const pin = row.querySelector('[' + PENCIL_ATTR + '][data-ctxkit-for="' + keyOf(entry.seq, target.at) + '"]');
      return pin !== null && (pin.regions || []).some((region) => region !== row && region.isConnected);
    };
    const node = rows.find(anchors) ?? (rows.length === 1 ? rows[0] : undefined);
    if (node === undefined) return false;
    const { targets, texts, thoughts, containers, thinks } = textLayout(node, entry);
    let source;
    let think = null;
    let temporary = false;
    // Attachments render in their own row beside the bubble, never inside it, so an image or a
    // file never stops the bubble text from being edited in place. Without this a message with a
    // screenshot fell back to a second editor under the untouched original text.
    const bubbleTargets = targets.filter((part) => !['image', 'file'].includes(part.kind));
    if (entry.type === 'user/message') source = containers.length === 1 && texts.length === 1 && bubbleTargets.length === 1 ? containers[0] : null;
    else if (seatKind(target) === 'text') source = containers.length === texts.length ? containers[texts.indexOf(target)] : null;
    else {
      think = thinks.length === thoughts.length ? thinks[thoughts.indexOf(target)] : null;
      if (!think || think.closest('[hidden]') || think.checkVisibility?.() === false) return false;
      const bodies = [...think.querySelectorAll('[class]')].filter((part) => hasToken(part, 'thinkBody'));
      source = think.hasAttribute('data-expanded') && bodies.length === 1 ? bodies[0] : null;
      // A collapsed disclosure has no editable body. Use an owned surface without toggling React state.
      if (!think.hasAttribute('data-expanded')) {
        temporary = true;
        source = document.createElement('div');
        source.setAttribute('data-ctxkit-surface', '');
        source.style.cssText = 'font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));padding:4px 0 4px 22px;color:inherit';
      }
    }
    const fallback = () => {
      const pin = node.querySelector('[' + PENCIL_ATTR + '][data-ctxkit-for="' + keyOf(entry.seq, target.at) + '"]');
      if (!pin) return false;
      const row = decorate(entry);
      row.querySelector(':scope > .why')?.remove();
      const host = document.createElement('div');
      host.setAttribute('data-ctxkit-inline', keyOf(entry.seq, target.at));
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = css.textContent + ':host{display:block;width:100%;min-width:0}li.row{list-style:none;margin:0;padding:8px 0;border:0;background:transparent}.meta,.text,.row>.acts{display:none}textarea{min-height:120px;max-height:55dvh;font:inherit;line-height:1.6}.restore:disabled{display:none}';
      const area = row.querySelector('textarea');
      const pencil = pin.shadowRoot.querySelector('button');
      pencil.hidden = true;
      pin.setAttribute('data-editing', '');
      pin.style.top = 'auto';
      shadow.append(style, row);
      pin.append(host);
      row.inline = { host, node, source: area, hidden: [], inPlace: false, returnFocus: returnFocus || pencil,
        cleanup: () => { pencil.hidden = false; pin.removeAttribute('data-editing'); pin.removeAttribute('data-hover'); } };
      row.openEditor(target.at);
      return true;
    };
    if (!source || !temporary && source.closest('[data-chat-flow-key]') !== node
      || embeddedContent(source)) return fallback();
    if (!temporary && (!source.getClientRects().length || source.checkVisibility?.() === false)) return false;
    if (seatKind(target) !== 'reasoning' || source.children.length === 0) {
      // Edit raw text in the native container; retain actual renderer nodes for cancellation.
      for (const [key, record] of projections.get(node) || []) {
        if (record.source !== source) continue;
        restoreProjection(record);
        projections.get(node).delete(key);
      }
      const host = document.createElement('div');
      host.setAttribute('data-ctxkit-inline', keyOf(entry.seq, target.at));
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = css.textContent
        + ':host{display:block;flex:1 1 auto;width:100%;max-width:100%;min-width:0}'
        + 'li.row{list-style:none;margin:0;padding:0;border:0;background:transparent}'
        + '.meta,.row>.acts,textarea{display:none}.acts{gap:4px;margin:0;padding:4px;flex-wrap:wrap;justify-content:flex-end}'
        + '.acts button{box-sizing:border-box;font-size:12px;line-height:1.3;min-height:28px;padding:4px 10px}.acts .save:not(.accept),.acts .cancel{width:28px;height:28px;min-width:28px;min-height:28px;padding:6px}.acts .cancel{border:0;background:transparent;color:var(--dsw-alias-label-secondary,#808080)}.acts .save:disabled:not(.accept){width:auto;min-width:0;padding:4px 10px}.acts .cancel:hover{background:transparent;color:var(--dsw-alias-label-primary,#eeeeee)}.restore:disabled{display:none}.why:not(.err){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}'
        + '.why.err{width:100%;max-height:min(160px,25dvh);overflow:auto;padding:8px;color:var(--dsw-alias-label-primary,#253044);border-left:2px solid #d67869;border-radius:4px}'
        + '@media(pointer:coarse){.acts button{min-height:44px;min-width:44px}.acts .save:not(.accept),.acts .cancel{width:44px;height:44px;min-width:44px;min-height:44px}}';
      const row = decorate(entry);
      // The note about blocks that cannot be rewritten belongs to the panel; under a bubble it
      // reads as an error of the edit in progress.
      row.querySelector(':scope > .why')?.remove();
      const area = row.querySelector('textarea');
      const restore = row.querySelector('.restore');
      restore.textContent = 'Restore';
      restore.setAttribute('aria-label', 'Restore original ' + labelOf(target));
      restore.title = 'Restore original ' + labelOf(target);
      shadow.append(style, row);
      const original = [...source.childNodes];
      const scroll = source.scrollTop;
      const attrs = ['contenteditable', 'role', 'aria-label', 'aria-multiline', 'aria-readonly', 'aria-description', 'spellcheck'];
      const previous = attrs.map((name) => [name, source.getAttribute(name)]);
      const properties = ['outline', 'outline-offset', 'border-radius', 'white-space', 'overflow-wrap', 'height', 'max-height', 'min-height', 'overflow-y', 'overscroll-behavior', 'box-sizing', 'width', 'min-width', 'max-width', 'resize'];
      const styles = properties.map((name) => [name, source.style.getPropertyValue(name), source.style.getPropertyPriority(name)]);
      const bounds = (temporary ? think : source).getBoundingClientRect();
      const pin = node.querySelector('[' + PENCIL_ATTR + '][data-ctxkit-for="' + keyOf(entry.seq, target.at) + '"]');
      if (!pin) return false;
      placePencil(pin, node, entry, target);
      // The editor replaces the native block's children; the pin lives inside that block
      // for its overlay seat, so move it out before the children are replaced.
      if (pin.parentNode === source) source.after(pin);
      const anchorView = () => {
        const y = pin.getBoundingClientRect().bottom;
        const session = STATE.sessionId;
        let scroller = pin.parentElement;
        while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        scroller ||= document.scrollingElement;
        const scrollTop = scroller.scrollTop;
        return () => {
          if (session !== currentSessionId() || Math.abs(scroller.scrollTop - scrollTop) > 2) return;
          const current = pin.isConnected ? pin : [...node.querySelectorAll('[' + PENCIL_ATTR + ']')].find((part) => parseKey(part.getAttribute('data-ctxkit-for'))?.at === target.at);
          if (current && y > 0 && y < window.innerHeight) scroller.scrollTop += current.getBoundingClientRect().bottom - y;
        };
      };
      const restoreView = anchorView();
      const thinkStyle = temporary ? think.getAttribute('style') : null;
      if (temporary) {
        think.style.height = 'auto'; think.style.contain = 'none';
        think.append(source);
      }
      const pencil = pin.shadowRoot.querySelector('button');
      pencil.hidden = true;
      pin.setAttribute('data-editing', '');
      pin.append(host);
      const stop = (event) => event.stopPropagation();
      let autoHeight = '';
      let manualSize = false;
      const fit = () => {
        if (autoHeight && source.style.height !== autoHeight) manualSize = true;
        if (manualSize) return;
        const scroll = source.scrollTop;
        source.style.height = 'auto';
        const border = source.offsetHeight - source.clientHeight;
        source.style.height = Math.min(420, window.innerHeight * .45, source.scrollHeight + border) + 'px';
        autoHeight = source.style.height;
        source.scrollTop = scroll;
      };
      const input = () => {
        area.value = source.innerText.replace(/\\r/g, '');
        row.inline.html = source.innerHTML;
        fit();
      };
      const paste = (event) => {
        if (!source.isContentEditable || !event.clipboardData) return;
        event.preventDefault();
        event.stopPropagation();
        // Choose the literal clipboard text, not HTML-to-text conversion; retain native undo.
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain').replace(/\\r\\n?/g, '\\n'));
        input();
      };
      row.inline = { host, node, source, hidden: [], inPlace: true, anchorView, think, expanded: think?.hasAttribute('data-expanded'),
        returnFocus: returnFocus || pencil,
        start: (text) => {
          source.replaceChildren(document.createTextNode(text));
          row.inline.html = source.innerHTML;
          source.contentEditable = 'plaintext-only';
          source.setAttribute('role', 'textbox');
          source.setAttribute('aria-label', target.label + ' text for seq ' + entry.seq);
          source.setAttribute('aria-multiline', 'true');
          source.setAttribute('aria-description', 'Ctrl or Cmd+Enter saves. Escape cancels.');
          source.spellcheck = false;
          source.style.setProperty('outline', '1px solid var(--dsw-alias-border-l1, #8793a64d)');
          source.style.setProperty('outline-offset', '3px');
          source.style.setProperty('border-radius', '4px');
          source.style.setProperty('white-space', 'pre-wrap');
          source.style.setProperty('overflow-wrap', 'anywhere');
          source.style.setProperty('box-sizing', 'border-box');
          source.style.setProperty('width', '100%');
          source.style.setProperty('min-width', '240px');
          source.style.setProperty('max-width', '100%');
          source.style.setProperty('max-height', 'min(720px, 75dvh)');
          source.style.setProperty('min-height', '32px');
          source.style.setProperty('resize', 'vertical');
          source.style.setProperty('overflow-y', 'auto');
          source.style.setProperty('overscroll-behavior', 'contain');
          fit();
        },
        setReadOnly: (busy) => {
          source.contentEditable = busy ? 'false' : 'plaintext-only';
          source.setAttribute('aria-readonly', String(busy));
        },
        cleanup: () => {
          source.removeEventListener('input', input);
          source.removeEventListener('paste', paste);
          source.removeEventListener('keydown', row.editorKeydown);
          source.removeEventListener('click', stop);
          if (source.innerHTML === row.inline.html) source.replaceChildren(...original);
          for (const [name, value] of previous) {
            if (value === null) source.removeAttribute(name);
            else source.setAttribute(name, value);
          }
          for (const [name, value, priority] of styles) {
            if (value) source.style.setProperty(name, value, priority);
            else source.style.removeProperty(name);
          }
          source.scrollTop = scroll;
          if (temporary) {
            source.remove();
            if (thinkStyle === null) think.removeAttribute('style'); else think.setAttribute('style', thinkStyle);
          }
          pencil.hidden = false;
          pin.removeAttribute('data-editing');
          // The pointer last sat on this editor's own buttons, and a node removed under a still
          // pointer never reports mouseleave to the toolbar. Drop the stale hover mark; the block
          // reports mouseenter again if the pointer is still over it.
          pin.removeAttribute('data-hover');
        }
      };
      source.addEventListener('input', input);
      source.addEventListener('paste', paste);
      source.addEventListener('keydown', row.editorKeydown);
      source.addEventListener('click', stop);
      host.addEventListener('click', stop);
      host.addEventListener('keydown', stop);
      row.openEditor(target.at);
      restoreView();
      return true;
    }
    return fallback();
  };

  const openAt = (seq, at) => {
    syncSession();
    const wanted = targetKey(seq, at);
    const draft = STATE.draft;
    if (draft?.inline && draft.entry.seq === Number(wanted.seq)
      && (!Number.isInteger(wanted.at) || draft.target.at === wanted.at)) {
      draft.row.focusEditor();
      return;
    }
    const returnFocus = STATE.draft?.entry.seq === Number(seq) ? STATE.draft.inline?.returnFocus : undefined;
    if (!leaveDraft(() => openAt(seq, at))) return;
    const entry = STATE.transcript.find((entry) => entry.seq === wanted.seq);
    const identity = editIdentity(entry);
    // Open synchronously from the last Host-validated list. Saving retains the original expected
    // text and is revalidated by the Host, while a background refresh catches stale projections.
    if (STATE.listed && entry) {
      const sessionId = STATE.sessionId;
      const epoch = STATE.epoch;
      void focusInline(wanted.seq, wanted.at, returnFocus).then((opened) => {
        if (!isCurrent(sessionId, epoch)) return;
        if (opened) void load(false);
        else {
          STATE.pending = { ...wanted, inline: true, returnFocus, identity };
          void load(true);
        }
      });
      return;
    }
    STATE.pending = { ...wanted, inline: true, returnFocus, identity };
    void load(true);
  };

  const showPanel = () => {
    if (!STATE.open) {
      returnFocus = document.activeElement;
      while (returnFocus?.shadowRoot?.activeElement) returnFocus = returnFocus.shadowRoot.activeElement;
    }
    STATE.open = true;
    notice.hidden = true;
    wrap.classList.add('open');
    if (!wrap.open) { wrap.showModal(); el('header .x').focus(); }
  };
  const openPanel = () => {
    syncSession();
    if (generationRunning()) {
      showPanel();
      say(STOP_GENERATION, 'err');
      return;
    }
    if (STATE.draft?.inline && !leaveDraft(openPanel)) return;
    showPanel();
    if (!STATE.draft) clearList();
    void load(true);
  };

  const close = () => {
    if (!leaveDraft(close)) return;
    STATE.open = false;
    wrap.classList.remove('open');
    wrap.close();
    (returnFocus?.isConnected ? returnFocus : launch).focus();
  };
  launch.addEventListener('click', openPanel);
  el('header .x').addEventListener('click', close);
  el('.scrim').addEventListener('click', close);
  // Native modal isolation makes the rest of the page inert; wrap Tab within our controls.
  wrap.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  wrap.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const controls = [...wrap.querySelectorAll('button, input, select, textarea, summary, [tabindex]')]
      .filter((node) => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length > 0);
    const index = controls.indexOf(root.activeElement);
    const next = event.shiftKey ? index - 1 : index + 1;
    if (index === -1 || next < 0 || next >= controls.length) {
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
    }
  });
  syncSession();
  shape = flowShape();
  void watch();
}
`;
}
