<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Music integration
- Keep the music store synchronous for readers, with per-account IndexedDB caches and a persisted mutation queue; Cloud rows are private and timestamp-guarded so offline edits can sync safely.
- Store complete song and setlist DTOs in entity JSON columns; per-setlist song overrides live with the setlist to keep ordered repertoire updates atomic.
- Run web search and extraction only in authenticated server functions; treat scraped pages as untrusted data and reject extracted content without valid chords.
- Keep stage controls in a dedicated show route and shared browser hooks so the ordinary reader and live performance use the same scrolling behavior.
- Use the pure shared chord formatter for saving, extraction and rendering, and keep chord inspection in ChordSheet with bundled diagrams so cached songs and all readers behave consistently without network requests.
- Songs and artists share one search field: the typed text is checked as an artist name with the strict `sameArtist` rule in parallel with the song search, so a song title never opens an unrelated artist.
- Voice-following scroll matches browser speech recognition against the lyric words in the pure `src/lib/voice-follow.ts` and moves the page only from that match, so the reader and the show share one tested rule and nothing scrolls on noise.
- The tuner's pitch detection and note math live in the pure `src/lib/tuner.ts` (YIN on raw microphone samples, no voice filters), and `src/components/Tuner.tsx` only captures audio and draws, so accuracy stays covered by tests.
- Voice-following is forward-only and prefers the line below: `follow` never returns a position before the cursor, follows the next line on little evidence and reaches lines further down only on a clearly matched phrase (stricter with distance, and never on an echo of a passage already sung), because the singer reads top to bottom and the page must not stay stuck when lines were not heard.
- Search results open in the read-only preview route `src/routes/ver.tsx`, which loads the sheet through `importWeb` and saves it with `saveImported`; only saved songs live in the offline library and get the full reader.
- Band sessions use BandProvider across reader/show navigation, a persisted revisioned snapshot and database-authored private Realtime broadcasts; guest access requires the complete invitation capability, while only the authenticated owner writes commands. Presence uses a separate capability-named room containing names only, because guests need no account and must never be able to spoof authoritative sheet state.
- Offline opening uses the `vite-plugin-pwa` generated `/sw.js` (network-first pages, precached build files), registered only by `src/lib/offline.ts`, which refuses dev, iframes and preview hosts; never hand-write a worker or register elsewhere, because a worker in the editor preview serves stale builds. The manifest keeps root scope and navigate-existing launch handling; do not promise automatic external-link capture on every mobile platform.
- Audio support is isolated from scrolling and band state: shared links and the first community playback live with the catalog entry, personal alternate files stay in the device blob store, and the floating player must fail without affecting sheet reading.
- Audio-to-sheet sync is a list of line/time marks on the song, with its rules in the pure `src/lib/audio-sync.ts`; `useAudioFollow` only reads the player and scrolls to the marked line, so automatic and voice scrolling never depend on audio and band guests follow through the leader's scroll position.
