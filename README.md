# The Auction

A live browser party game for 1 auctioneer and up to 50 individual bidders. Designed for 16+ players, without installation or account creation. Virtual coins only; there is no real-money component.

## Play

1. On a computer or shared display, choose **Host an auction**, a lot count (12, 18 or 24), and a timer (20, 30 or 45 seconds).
2. Share the invite link or six-character code. Players open the game on their phones, enter a display name, and join.
3. Start the auction. Each bidder has 1,000 coins; every lot has a title, clue, and a hidden value.
4. Bid from the available amounts. Opening bid: 50 coins. Bids increase in increments of 25, cannot exceed available cash, and cannot be made against your own leading bid.
5. The database closes the lot when its deadline is reached. A late bid can extend the countdown briefly (15 seconds maximum extra time). The winner pays their bid and receives the actual item value. Unsold lots cost nothing.
6. The host reveals each subsequent lot and the final standings. Scores are cash remaining + total revealed value of won items. Equal scores share the same rank.

Keep the host tab/device available. Refreshing restores the session through browser storage. Choosing Exit forgets that browser's current session. Hosts may end early between lots. The room stops accepting requests three hours after creation.

## Hosting

The frontend is static HTML, CSS and JavaScript. The live backend is the Supabase Edge Function `auction-game-api` in the Free Small Scale Projects project.

Enable GitHub Pages in **Settings → Pages → Build and deployment → Deploy from a branch → main → / (root)**, then Save. Once GitHub publishes it, the expected URL is:

https://goreadyconsulting.github.io/the-auction/

No npm install or build step is required.

## Backend and isolation

- `supabase/setup.sql` creates a dedicated `auction_game` database schema, 32 lot templates, and an atomic server-authoritative game command RPC.
- `supabase/functions/auction-game-api/index.ts` is the authenticated-by-room-capability gateway. It validates inputs, calls just the game RPC using the server-side service role, and never returns internal SQL errors.
- Room and player tokens are random 256-bit values, retained in browser storage and stored as SHA-256 digests in the database. No account, email, or password is collected.
- Direct guest access to game tables and the privileged RPC is revoked. The existing CTI and OmiRemote schemas, functions and Auth configuration are unchanged.
- The site uses lightweight 1-second polling during bids (slower in lobbies, background tabs and finished games), rather than exposing game tables through Realtime. All bid validation, timing, settlement and scoring are done on the server. Network lag may affect how quickly a client sees the latest bid.
- Room codes and game data expire for access after 3 hours. Database records remain for administrative maintenance; remove old test/game rooms from the isolated schema if needed.
- A shared database/API plan still has usage limits. A run with 50 concurrent state requests is a smoke test, not a sustained load guarantee.

The frontend contains the **publishable** Supabase key only. Never place secret or service-role keys in public files.

## Local development

Run `python -m http.server 8000` from the repo root, open `http://localhost:8000/`, and test with separate browser profiles/private windows.

SQL/setup is already applied in the configured live project. Do not blindly re-run it there. To install on a fresh project, run the setup SQL, deploy the Edge Function (JWT verification disabled at the gateway because application-specific room-token authentication is implemented), and update the public URL and publishable key in `app.js`.

