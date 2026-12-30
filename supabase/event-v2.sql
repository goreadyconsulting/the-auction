-- Name-only single-event mode. The original auction_game schema is untouched.
create schema auction_event;
revoke all on schema auction_event from public,anon,authenticated;
grant usage on schema auction_event to service_role;
create table auction_event.events (
 id uuid primary key default gen_random_uuid(),
 status text not null default 'waiting' check(status in ('waiting','rules','bidding','sold','finished')),
 round_count int not null check(round_count in (12,18,24,32)),
 lot_no int not null default 0,
 high_bid int not null default 0,
 high_player uuid,
 phase_end timestamptz,
 revision bigint not null default 0,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours'
);
create table auction_event.config (
 id int primary key check(id=1), admin_digest text not null, active_event uuid references auction_event.events(id)
);
create table auction_event.players (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references auction_event.events(id) on delete cascade,
 token_digest text not null,
 name text not null check(char_length(name) between 1 and 24),
 cash int not null default 1000 check(cash>=0),
 owned int not null default 0 check(owned>=0),
 created_at timestamptz not null default now(),
 unique(event_id,token_digest)
);
create unique index event_player_name_ci on auction_event.players(event_id,lower(name));
create table auction_event.catalog (
 art int primary key check(art between 0 and 31),
 title text not null, description text not null,
 opening int not null check(opening>=25 and opening%25=0)
);
create table auction_event.lots (
 event_id uuid not null references auction_event.events(id) on delete cascade,
 lot_no int not null, art int not null references auction_event.catalog(art),
 sold boolean not null default false, winner uuid references auction_event.players(id), paid int not null default 0,
 primary key(event_id,lot_no)
);
create table auction_event.bids (
 event_id uuid not null references auction_event.events(id) on delete cascade,
 lot_no int not null, player_id uuid not null references auction_event.players(id) on delete cascade,
 amount int not null, made_at timestamptz not null default clock_timestamp()
);
create index event_bids_lookup on auction_event.bids(event_id,lot_no,made_at);
alter table auction_event.events enable row level security;
alter table auction_event.config enable row level security;
alter table auction_event.players enable row level security;
alter table auction_event.catalog enable row level security;
alter table auction_event.lots enable row level security;
alter table auction_event.bids enable row level security;
revoke all on all tables in schema auction_event from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema auction_event to service_role;
insert into auction_event.catalog(art,title,description,opening) values
 (0,'A Toothbrush','For the distinguished collector of aggressively ordinary things.',25),
 (1,'The Taj Mahal','An entire marble masterpiece. In your completely imaginary empire.',200),
 (2,'A Rubber Duck','An internationally renowned bathtub consultant.',25),
 (3,'A Solid Gold Toilet','The throne you never knew you needed.',125),
 (4,'The Royal Crown','Instantly become royalty. Kingdom not included.',100),
 (5,'The Moon','One small purchase for you; one giant claim for your collection.',200),
 (6,'A Vintage Scooter','Two wheels, endless main-character energy.',75),
 (7,'A Giant Pizza Slice','No sharing required. Calories are virtual too.',25),
 (8,'A Vending Machine','Become the mayor of snacks.',75),
 (9,'A Flying Carpet','No traffic, no parking, absolutely no warranty.',100),
 (10,'A Huge Diamond','Shiny enough to cause arguments at family gatherings.',125),
 (11,'A Pirate Ship','A seafaring mansion with surprisingly spacious sails.',150),
 (12,'A Packet of Chips','Mostly air. Entirely iconic.',25),
 (13,'The Ultimate Office Chair','Executive status without the meetings.',50),
 (14,'A Golden Goose','It looks expensive. It probably is.',100),
 (15,'A Potted Cactus','A low-maintenance, high-attitude property.',25),
 (16,'A Traffic Cone','A surprisingly powerful symbol of authority.',25),
 (17,'A Private Island','Palm trees, privacy and imaginary tax benefits.',175),
 (18,'An Astronaut Helmet','For buyers who are out of this world.',75),
 (19,'A Dinosaur Skull','A conversation starter from approximately forever ago.',125),
 (20,'A Genie Lamp','Three wishes not guaranteed. Rubbing encouraged.',100),
 (21,'A Chocolate Fountain','Own the centrepiece of every buffet.',50),
 (22,'A Table Fan','The coolest investment in the room.',25),
 (23,'A Glass Skyscraper','An instant skyline upgrade for your portfolio.',150),
 (24,'A Racing Car','Very fast. Extremely impractical for the office commute.',125),
 (25,'A Red Telephone Booth','For dramatic phone calls and questionable time travel.',50),
 (26,'A Mysterious Golden Key','Unlocks something. We are just not sure what.',50),
 (27,'A Massive Donut','A round, highly unnecessary masterpiece.',25),
 (28,'A Treasure Chest','Pirate-grade storage for your other ridiculous purchases.',100),
 (29,'A Retro Alarm Clock','The only thing more alarming than your bidding strategy.',25),
 (30,'A Retro Fridge','Keeps your virtual leftovers exceptionally stylish.',50),
 (31,'A UFO','Intergalactic parking fees not included.',175);
-- Provision config once with an independently generated SHA-256 digest of a 64-hex-character
-- administrator capability. Never put the plaintext administrator capability in source control.

create function public.auction_event_command_v2(p_action text,p_token text,p_event uuid default null,p_name text default null,p_amount int default null,p_lot int default null,p_rounds int default 24)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare cfg auction_event.config%rowtype; e auction_event.events%rowtype; me auction_event.players%rowtype;
 d text; host boolean; ts timestamptz; prior_end timestamptz; opening_bid int; minimum_bid int;
 players_json jsonb; results_json jsonb; lot_json jsonb; pc int; uid uuid;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid session'; end if;
 d:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 host:=p_action in ('host_state','open','start','stop');
 if host then
   -- Lock only during admin actions that can change the active event.
   if p_action='open' then select * into cfg from auction_event.config where id=1 for update;
   else select * into cfg from auction_event.config where id=1; end if;
   if not found or cfg.admin_digest<>d then raise exception 'Invalid host access'; end if;
   uid:=cfg.active_event;
 elsif p_action='join' then
   select active_event into uid from auction_event.config where id=1;
 else uid:=p_event; end if;
 if uid is not null then
   select * into e from auction_event.events where id=uid and expires_at>clock_timestamp() for update;
 end if;
 if p_action='open' then
   if e.id is not null and e.status<>'finished' then raise exception 'An auction is already open'; end if;
   if p_rounds is null or p_rounds not in(12,18,24,32) then raise exception 'Invalid lot count'; end if;
   insert into auction_event.events(round_count) values(p_rounds) returning * into e;
   insert into auction_event.lots(event_id,lot_no,art)
     select e.id,row_number() over()::int,art from (select art from auction_event.catalog order by random() limit p_rounds) c;
   update auction_event.config set active_event=e.id where id=1;
 end if;
 if e.id is null then
   if host then return jsonb_build_object('status','idle','role','host','server_time',clock_timestamp()); end if;
   raise exception 'The auction is not open yet. Ask the host to open a lobby.';
 end if;
 if not host then
   select * into me from auction_event.players where event_id=e.id and token_digest=d;
   if not found and p_action<>'join' then raise exception 'Your session is not part of this auction'; end if;
 end if;
 ts:=clock_timestamp();
 -- Authoritative 15s rules, 30s bidding and 5s sold phases. No late-bid extensions.
 -- Advance against prior deadlines, so a lagging client cannot extend a round.
 while e.status in ('rules','bidding','sold') and e.phase_end is not null and ts>=e.phase_end loop
   prior_end:=e.phase_end;
   if e.status='rules' then
     update auction_event.events set status='bidding',lot_no=1,high_bid=0,high_player=null,phase_end=prior_end+interval '30 seconds',revision=revision+1 where id=e.id returning * into e;
   elsif e.status='bidding' then
     if e.high_player is not null then
       update auction_event.players set cash=cash-e.high_bid,owned=owned+1 where event_id=e.id and id=e.high_player;
     end if;
     update auction_event.lots set sold=true,winner=e.high_player,paid=e.high_bid where event_id=e.id and lot_no=e.lot_no;
     update auction_event.events set status='sold',phase_end=prior_end+interval '5 seconds',revision=revision+1 where id=e.id returning * into e;
   elsif e.lot_no>=e.round_count then
     update auction_event.events set status='finished',phase_end=null,revision=revision+1 where id=e.id returning * into e;
   else
     update auction_event.events set status='bidding',lot_no=lot_no+1,high_bid=0,high_player=null,phase_end=prior_end+interval '30 seconds',revision=revision+1 where id=e.id returning * into e;
   end if;
 end loop;
 if p_action='join' and me.id is null then
   if e.status not in ('waiting','rules') then raise exception 'The auction has already started. Wait for the next game.'; end if;
   if p_name is null or char_length(trim(p_name)) not between 1 and 24 or p_name ~ '[[:cntrl:]]' then raise exception 'Enter a name of 1–24 characters'; end if;
   if (select count(*) from auction_event.players where event_id=e.id)>=50 then raise exception 'The auction is full'; end if;
   if exists(select 1 from auction_event.players where event_id=e.id and lower(name)=lower(trim(p_name))) then raise exception 'That name is already taken'; end if;
   insert into auction_event.players(event_id,token_digest,name) values(e.id,d,trim(p_name)) returning * into me;
   update auction_event.events set revision=revision+1 where id=e.id returning * into e;
 elsif p_action='start' then
   if e.status<>'waiting' then raise exception 'Auction already started'; end if;
   if not exists(select 1 from auction_event.players where event_id=e.id) then raise exception 'Wait for players to join'; end if;
   update auction_event.events set status='rules',phase_end=clock_timestamp()+interval '15 seconds',revision=revision+1 where id=e.id returning * into e;
 elsif p_action='stop' then
   if e.status='finished' then raise exception 'Auction already ended'; end if;
   update auction_event.events set status='finished',phase_end=null,revision=revision+1 where id=e.id returning * into e;
 elsif p_action='bid' then
   if e.status<>'bidding' or p_lot is distinct from e.lot_no then raise exception 'This lot has closed'; end if;
   if e.high_player=me.id then raise exception 'You already have the highest bid'; end if;
   select c.opening into opening_bid from auction_event.lots l join auction_event.catalog c on c.art=l.art where l.event_id=e.id and l.lot_no=e.lot_no;
   minimum_bid:=case when e.high_bid=0 then opening_bid else e.high_bid+25 end;
   if p_amount is null or p_amount<minimum_bid or p_amount%25<>0 then raise exception 'The price has changed. Try a higher bid.'; end if;
   if p_amount>me.cash then raise exception 'Not enough coins'; end if;
   if clock_timestamp()>=e.phase_end then raise exception 'This lot has closed'; end if;
   insert into auction_event.bids(event_id,lot_no,player_id,amount) values(e.id,e.lot_no,me.id,p_amount);
   update auction_event.events set high_bid=p_amount,high_player=me.id,revision=revision+1 where id=e.id returning * into e;
 elsif p_action not in ('join','state','host_state','open','start','stop','bid') then raise exception 'Unknown action'; end if;
 if not host then select * into me from auction_event.players where event_id=e.id and token_digest=d; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'cash',cash,'owned',owned) order by created_at,id),'[]'::jsonb),count(*) into players_json,pc from auction_event.players where event_id=e.id;
 select coalesce(jsonb_agg(jsonb_build_object('lot_no',l.lot_no,'art',c.art,'title',c.title,'paid',l.paid,'winner_id',l.winner,'winner',p.name) order by l.lot_no),'[]'::jsonb) into results_json from auction_event.lots l join auction_event.catalog c on c.art=l.art left join auction_event.players p on p.id=l.winner where l.event_id=e.id and l.sold;
 select jsonb_build_object('art',c.art,'title',c.title,'description',c.description,'opening',c.opening) into lot_json from auction_event.lots l join auction_event.catalog c on c.art=l.art where l.event_id=e.id and l.lot_no=e.lot_no;
 return jsonb_build_object('event_id',e.id,'role',case when host then 'host' else 'player' end,'status',e.status,'round_count',e.round_count,'lot_no',e.lot_no,'lot',lot_json,'phase_end',e.phase_end,'revision',e.revision,'server_time',clock_timestamp(),'high_bid',e.high_bid,'high_player',e.high_player,'minimum_bid',case when e.high_bid=0 then coalesce((lot_json->>'opening')::int,25) else e.high_bid+25 end,'players',players_json,'player_count',pc,'me',case when host then null else jsonb_build_object('id',me.id,'name',me.name,'cash',me.cash,'owned',me.owned) end,'results',results_json);
end $$;
revoke all on function public.auction_event_command_v2(text,text,uuid,text,int,int,int) from public,anon,authenticated;
grant execute on function public.auction_event_command_v2(text,text,uuid,text,int,int,int) to service_role;
