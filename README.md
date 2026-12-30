# The Auction — name-only event edition

A live browser party game for 16–50 individual bidders. Virtual money only, no accounts, no room codes.

## Play

- Open the public game at https://goreadyconsulting.github.io/the-auction/ and enter your name.
- The auctioneer opens a single event from the private host dashboard. After everyone joins, the host starts the synchronized 15-second rules countdown.
- Each bidder gets 1,000 coins. Random lots are advertised with custom illustrations, humorous descriptions, and opening prices. Each auction lasts exactly 30 seconds. Highest valid bidder wins and pays the bid.
- The sold/unsold reveal lasts five seconds, then the next lot opens automatically. No late-bid extensions.
- Two separate leaderboards rank all players by properties owned and coins remaining, with shared ranks for ties. No hidden valuation or combined fortune score.
- At the end, players see their illustrated collection and can export their own detailed property inventory as a CSV. CSV fields include name, lot, property, price, property count, and coins remaining.

## Host

Use the private host link issued by the administrator. The public URL never shows hosting controls. The separate host page is `?host=1` and requires the private 256-bit game-admin capability, which must never be committed to the repository. Choose 12, 18, 24 or all 32 lots; open a lobby; copy the public player link; start when ready. Game progression is automatic. A host can end an event early and open a new event after it finishes. Players can join during the waiting and rules phases, but not after bidding starts.

Each browser stores its own guest token for refresh recovery. The host key is saved on the host device after authentication; use sign out when done. In a single browser profile, host and player keys are stored separately.

## Object art

Two original 4×4 image sheets contain 32 3D-rendered collectible items. The CSS shows each exact square using a background position. WebP encoding keeps the total visual payload below 300 KB. The lot entrance, sold stamp, timer and landing artwork use CSS animations, respecting reduced-motion preferences.

Catalog: toothbrush, Taj Mahal, rubber duck, gold toilet, royal crown, Moon, scooter, pizza, vending machine, flying carpet, diamond, pirate ship, chips, office chair, golden goose, cactus, traffic cone, private island, astronaut helmet, dinosaur skull, genie lamp, chocolate fountain, table fan, skyscraper, racing car, telephone booth, golden key, donut, treasure chest, alarm clock, fridge and UFO.

## Architecture

- GitHub Pages serves static HTML, CSS, JS and art; no build step.
- `supabase/event-v2.sql` adds the isolated `auction_event` schema and the service-only `public.auction_event_command_v2` RPC. The old `auction_game` game is left intact.
- `supabase/functions/auction-event-api/index.ts` is the new Edge Function gateway. JWT verification is disabled only for this function because it validates per-browser random room capabilities and the separate host capability. It forwards only validated actions to the service-role-only RPC.
- Timers, funds, bidding, ownership and phase transitions are enforced transactionally in the database. Polling during the countdown/rounds is approximately 850 ms plus network time. When no devices are connected, the next valid request catches up to the authoritative timeline. This is not a push-based Realtime subscription.
- Guest and host tokens are hashed in the database; no secret API keys or admin credentials are included in public source. The browser uses the project's publishable key only.
- Event access expires after 24 hours. Existing records remain in the isolated schema for maintenance; the app does not auto-delete past inventories.

## Fresh database setup

Apply `event-v2.sql` once in a fresh database, then generate a random 64-character hex admin capability (e.g. 32 random bytes) and insert only the SHA-256 hex digest into `auction_event.config(id,admin_digest)` with id 1. Deploy `auction-event-api` using the Edge Function source, with verify_jwt disabled as described above. Configure the site URL and publishable key in app.js. Use `?host=1#key=<private capability>` for the host dashboard, or enter the private key manually. Keep that link private. The configured live project is already provisioned.

## Local development

Serve the repo root over HTTP, for example `python -m http.server 8000`, and open localhost. The live Supabase backend is configured. Do not open unused live events while another game is in progress.
