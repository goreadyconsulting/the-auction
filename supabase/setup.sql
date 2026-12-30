-- The Auction | isolated game data. No existing schemas or Auth settings are changed.
create schema auction_game;
revoke all on schema auction_game from public, anon, authenticated;
grant usage on schema auction_game to service_role;

create table auction_game.rooms (
 id uuid primary key default gen_random_uuid(),
 code text unique not null,
 host_digest text not null,
 status text not null default 'lobby' check (status in ('lobby','bidding','reveal','finished')),
 round_count int not null check (round_count in (12,18,24)),
 seconds_per_round int not null check (seconds_per_round in (20,30,45)),
 lot_no int not null default 0,
 high_bid int not null default 0,
 high_player uuid,
 ends_at timestamptz,
 hard_end timestamptz,
 revision bigint not null default 0,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '3 hours'
);
create table auction_game.players (
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references auction_game.rooms(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 24),
 token_digest text not null,
 cash int not null default 1000 check(cash >= 0),
 assets int not null default 0 check(assets >= 0),
 created_at timestamptz not null default now(),
 unique(room_id,token_digest)
);
create unique index auction_players_name_ci on auction_game.players(room_id,lower(name));
create table auction_game.catalog (
 id int generated always as identity primary key,
 title text not null,
 category text not null,
 clue text not null,
 value_low int not null,
 value_high int not null check(value_high>=value_low)
);
create table auction_game.lots (
 room_id uuid not null references auction_game.rooms(id) on delete cascade,
 lot_no int not null,
 title text not null,
 category text not null,
 clue text not null,
 value int not null check(value>=0),
 winner uuid references auction_game.players(id),
 paid int not null default 0,
 sold boolean not null default false,
 primary key(room_id,lot_no)
);
create table auction_game.bids (
 room_id uuid not null references auction_game.rooms(id) on delete cascade,
 lot_no int not null,
 player_id uuid not null references auction_game.players(id) on delete cascade,
 amount int not null check(amount>=50),
 made_at timestamptz not null default clock_timestamp()
);
create index auction_bids_by_lot on auction_game.bids(room_id,lot_no,made_at desc);
create index auction_rooms_expiry on auction_game.rooms(expires_at);
alter table auction_game.rooms enable row level security;
alter table auction_game.players enable row level security;
alter table auction_game.catalog enable row level security;
alter table auction_game.lots enable row level security;
alter table auction_game.bids enable row level security;
revoke all on all tables in schema auction_game from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema auction_game to service_role;
grant usage,select on all sequences in schema auction_game to service_role;

insert into auction_game.catalog(title,category,clue,value_low,value_high) values
 ('Unmarked oil painting','Art','A signature hides under the frame. The canvas smells of old varnish.',175,625),
 ('Sealed collector tin','Collectible','It has never been opened. The maker is no longer in business.',150,500),
 ('Pocket watch','Antique','It ticks beautifully, but the gold finish looks suspiciously new.',50,400),
 ('Moon rock sample','Curiosity','An official-looking certificate comes with the specimen.',0,525),
 ('Rare houseplant','Nature','A specialist nursery labelled it as a limited variety.',100,475),
 ('Vintage camera','Collectible','The shutter works and a roll of undeveloped film is inside.',150,500),
 ('Locked velvet case','Mystery','Something rattles when the case is shaken. No key included.',25,700),
 ('First edition novel','Collectible','The dust jacket is missing, but the pages look pristine.',125,600),
 ('Mystery suitcase','Mystery','A luggage tag reads a long-discontinued luxury hotel.',0,525),
 ('Signed cricket bat','Sport','Several signatures are visible; one may be from a legendary player.',75,550),
 ('Retro arcade console','Tech','Powers on, with a rare cartridge installed.',175,550),
 ('Handwritten recipe book','Antique','It belonged to a baker who once supplied the royal household.',50,350),
 ('Ceramic vase','Art','The underside carries a small maker mark and one hairline crack.',75,500),
 ('Tiny wooden sculpture','Art','A gallery receipt is tucked into its box.',125,475),
 ('Meteorite pendant','Curiosity','A laboratory note says genuine iron-nickel alloy.',100,450),
 ('Signed vinyl record','Collectible','A mint sleeve, an unusual pressing, and an ambiguous signature.',100,550),
 ('Box of old stamps','Collectible','A single stamp is marked with a very unusual printing error.',25,650),
 ('Mechanical keyboard','Tech','A prototype number is engraved on the aluminium case.',100,400),
 ('Marble chess set','Antique','All the pieces are present; the queen is heavier than expected.',125,500),
 ('Sunken treasure coin','Curiosity','It came from a maritime auction with mixed reviews.',25,600),
 ('Miniature racing car','Sport','A limited production number is embossed underneath.',75,400),
 ('Gilded map','Art','A handwritten landmark appears where no town exists today.',150,575),
 ('Designer lamp','Design','The label is intact, and the glass is hand-blown.',125,525),
 ('Sealed perfume bottle','Collectible','The manufacturer discontinued this fragrance decades ago.',100,425),
 ('Festival ticket collection','Collectible','A backstage pass is folded inside the oldest envelope.',0,450),
 ('Crystal paperweight','Design','Under light, a tiny engraving appears in the centre.',50,350),
 ('Antique compass','Antique','The needle points true and the case is marked with initials.',100,450),
 ('Prototype smart ring','Tech','One of just fifty made. No charging cable included.',75,425),
 ('Gold-painted trophy','Sport','An old winner name has been carefully removed.',0,325),
 ('Mystery envelope','Mystery','A collector wrote “do not open until the auction” on the back.',0,700),
 ('Silk scarf','Design','The pattern was printed for a one-off fashion exhibition.',100,425),
 ('Glass time capsule','Mystery','A rolled note, an old key, and a tiny gemstone are visible.',50,625);

-- Only the Edge Function's backend role may call this RPC; it is not a guest endpoint.
-- Guest authorization uses a high-entropy per-browser capability, stored only as a SHA-256 digest.
create function public.auction_game_command_v1(p_action text,p_token text,p_room uuid default null,p_code text default null,p_name text default null,p_amount int default null,p_lot int default null,p_rounds int default 18,p_seconds int default 30)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 r auction_game.rooms%rowtype;
 me auction_game.players%rowtype;
 current_lot auction_game.lots%rowtype;
 digest text;
 is_host boolean:=false;
 roomcode text;
 now_ts timestamptz;
 players_json jsonb;
 results_json jsonb;
 lot_json jsonb;
 player_count int;
 min_bid int;
 tries int:=0;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid session token'; end if;
 digest:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if p_action='create' then
   if p_rounds not in (12,18,24) or p_seconds not in (20,30,45) then raise exception 'Invalid game settings'; end if;
   perform pg_advisory_xact_lock(826593328);
   if (select count(*) from auction_game.rooms where expires_at>clock_timestamp())>=40 then raise exception 'Room capacity reached; try later'; end if;
   -- Return the same active room if the create request is replayed.
   select * into r from auction_game.rooms where host_digest=digest and expires_at>clock_timestamp() order by created_at desc limit 1;
   if not found then
     loop
       tries:=tries+1;
       roomcode:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
       begin
         insert into auction_game.rooms(code,host_digest,round_count,seconds_per_round) values(roomcode,digest,p_rounds,p_seconds) returning * into r;
         exit;
       exception when unique_violation then
         if tries>=10 then raise exception 'Unable to generate room code'; end if;
       end;
     end loop;
     insert into auction_game.lots(room_id,lot_no,title,category,clue,value)
     select r.id,row_number() over ()::int,title,category,clue,value_low+25*floor(random()*((value_high-value_low)/25+1))::int
     from (select * from auction_game.catalog order by random() limit p_rounds) random_catalog;
   end if;
   is_host:=true;
 elsif p_action='join' then
   select * into r from auction_game.rooms where code=upper(trim(p_code)) and expires_at>clock_timestamp() for update;
   if not found then raise exception 'Room not found or expired'; end if;
   select * into me from auction_game.players where room_id=r.id and token_digest=digest;
   if not found then
     if r.status<>'lobby' then raise exception 'This auction already started'; end if;
     if p_name is null or char_length(trim(p_name)) not between 1 and 24 or p_name ~ '[[:cntrl:]]' then raise exception 'Enter a name of 1–24 characters'; end if;
     if (select count(*) from auction_game.players where room_id=r.id)>=50 then raise exception 'Room is full'; end if;
     if exists(select 1 from auction_game.players where room_id=r.id and lower(name)=lower(trim(p_name))) then raise exception 'That name is already taken'; end if;
     insert into auction_game.players(room_id,name,token_digest) values(r.id,trim(p_name),digest) returning * into me;
     update auction_game.rooms set revision=revision+1 where id=r.id returning * into r;
   end if;
 else
   select * into r from auction_game.rooms where id=p_room and expires_at>clock_timestamp() for update;
   if not found then raise exception 'Room not found or expired'; end if;
   is_host:=r.host_digest=digest;
   if not is_host then
     select * into me from auction_game.players where room_id=r.id and token_digest=digest;
     if not found then raise exception 'Session is not a member of this room'; end if;
   end if;
 end if;
 now_ts:=clock_timestamp();
 -- A due auction is settled exactly once, within the same room lock as bids.
 if r.status='bidding' and now_ts>=r.ends_at then
   select * into current_lot from auction_game.lots where room_id=r.id and lot_no=r.lot_no;
   if r.high_player is not null then
     update auction_game.players set cash=cash-r.high_bid,assets=assets+current_lot.value where id=r.high_player and room_id=r.id;
   end if;
   update auction_game.lots set sold=true,winner=r.high_player,paid=r.high_bid where room_id=r.id and lot_no=r.lot_no;
   update auction_game.rooms set status='reveal',ends_at=null,hard_end=null,revision=revision+1 where id=r.id returning * into r;
 end if;
 if p_action='start' then
   if not is_host then raise exception 'Host only'; end if;
   if r.status<>'lobby' then raise exception 'Auction already started'; end if;
   if not exists(select 1 from auction_game.players where room_id=r.id) then raise exception 'Wait for at least one player'; end if;
   update auction_game.rooms set status='bidding',lot_no=1,high_bid=0,high_player=null,ends_at=now_ts+make_interval(secs=>r.seconds_per_round),hard_end=now_ts+make_interval(secs=>r.seconds_per_round+15),revision=revision+1 where id=r.id returning * into r;
 elsif p_action='bid' then
   if is_host then raise exception 'The host cannot bid'; end if;
   if r.status<>'bidding' or p_lot is distinct from r.lot_no then raise exception 'This lot is closed'; end if;
   if me.id=r.high_player then raise exception 'You already lead this lot'; end if;
   min_bid:=case when r.high_bid=0 then 50 else r.high_bid+25 end;
   if p_amount is null or p_amount<min_bid or p_amount%25<>0 then raise exception 'Bid too low — the price has changed'; end if;
   if p_amount>me.cash then raise exception 'Not enough coins'; end if;
   insert into auction_game.bids(room_id,lot_no,player_id,amount) values(r.id,r.lot_no,me.id,p_amount);
   update auction_game.rooms set high_bid=p_amount,high_player=me.id,ends_at=greatest(r.ends_at,least(r.hard_end,now_ts+interval '5 seconds')),revision=revision+1 where id=r.id returning * into r;
 elsif p_action='next' then
   if not is_host then raise exception 'Host only'; end if;
   if r.status<>'reveal' then raise exception 'Wait for the lot result'; end if;
   if r.lot_no>=r.round_count then
     update auction_game.rooms set status='finished',revision=revision+1 where id=r.id returning * into r;
   else
     update auction_game.rooms set status='bidding',lot_no=lot_no+1,high_bid=0,high_player=null,ends_at=now_ts+make_interval(secs=>r.seconds_per_round),hard_end=now_ts+make_interval(secs=>r.seconds_per_round+15),revision=revision+1 where id=r.id returning * into r;
   end if;
 elsif p_action='finish' then
   if not is_host then raise exception 'Host only'; end if;
   if r.status='bidding' then raise exception 'Wait for this lot to close before finishing'; end if;
   update auction_game.rooms set status='finished',revision=revision+1 where id=r.id returning * into r;
 elsif p_action not in ('create','join','state') then
   raise exception 'Unknown action';
 end if;
 if not is_host then select * into me from auction_game.players where room_id=r.id and token_digest=digest; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'cash',cash,'assets',assets,'score',cash+assets) order by cash+assets desc,created_at,id),'[]'::jsonb),count(*) into players_json,player_count from auction_game.players where room_id=r.id;
 select coalesce(jsonb_agg(jsonb_build_object('lot_no',l.lot_no,'title',l.title,'value',l.value,'paid',l.paid,'winner_id',l.winner,'winner',p.name) order by l.lot_no desc),'[]'::jsonb) into results_json from auction_game.lots l left join auction_game.players p on p.id=l.winner where l.room_id=r.id and l.sold;
 select jsonb_build_object('title',title,'category',category,'clue',clue,'value',case when sold then value else null end,'winner_id',case when sold then winner else null end,'paid',case when sold then paid else null end) into lot_json from auction_game.lots where room_id=r.id and lot_no=r.lot_no;
 return jsonb_build_object('room_id',r.id,'code',r.code,'role',case when is_host then 'host' else 'player' end,'status',r.status,'revision',r.revision,'server_time',clock_timestamp(),'ends_at',r.ends_at,'round_count',r.round_count,'seconds_per_round',r.seconds_per_round,'lot_no',r.lot_no,'lot',lot_json,'high_bid',r.high_bid,'high_player',r.high_player,'minimum_bid',case when r.high_bid=0 then 50 else r.high_bid+25 end,'me',case when is_host then null else jsonb_build_object('id',me.id,'name',me.name,'cash',me.cash,'assets',me.assets,'score',me.cash+me.assets) end,'players',players_json,'player_count',player_count,'results',results_json);
end $$;
revoke all on function public.auction_game_command_v1(text,text,uuid,text,text,int,int,int,int) from public,anon,authenticated;
grant execute on function public.auction_game_command_v1(text,text,uuid,text,text,int,int,int,int) to service_role;
