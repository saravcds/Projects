-- Agility Tender Portal: demo database
-- Run once in the Supabase SQL editor. Re-running is safe.

create table if not exists vendors (
  id bigserial primary key,
  name text not null,
  legal text,
  country text,
  reg text,
  vat text,
  web text,
  phone text,
  contact_email text unique,
  contact_name text,
  status text not null default 'In review',   -- In review | Qualified | Conditionally qualified | Not qualified | Rejected
  cat text,                                     -- main category, for the buyer's panel
  rating numeric,
  risk text default 'Medium',
  doc_state text default 'Valid',
  bids_count int default 0,
  wins int default 0,
  qual jsonb not null default '[]',             -- [{u,c,st}]
  areas jsonb not null default '[]',            -- ["Saudi Arabia", ...]
  docs jsonb not null default '[]',             -- [{n,x,ai,f}]
  owners jsonb not null default '[]',
  decl jsonb not null default '{}',
  created_at timestamptz default now()
);

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text,
  role text not null default 'vendor',          -- employee | head | procurement | vendor
  company text,
  department text,
  title text,
  vendor_id bigint references vendors(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists requests (
  id bigserial primary key,
  ref text unique,
  company text,
  department text,
  title text,
  description text,
  category text,
  est numeric,
  need_by date,
  urgent boolean default false,
  stage int not null default 1,                 -- 0 submitted,1 dept approval,2 finance,3 procurement,4 tender,5 awarded,6 PO
  returned text,
  rejected text,
  triaged boolean default false,
  created_by uuid,
  created_by_name text,
  approvals jsonb not null default '[]',        -- [[name, role, date]]
  messages jsonb not null default '[]',         -- [[name, role, date, text]]
  buyer text,
  tender_code text,
  framework text,
  po text,
  created_at timestamptz default now()
);

create table if not exists tenders (
  code text primary key,
  title text not null,
  bu text,
  cat text,
  country text,
  city text,
  route text,
  access text default 'Open to qualified vendors',
  invited_ok boolean default true,
  invited int default 0,
  cur text default 'USD',
  est numeric,
  stage text not null default 'Draft',          -- Draft | Published | Q&A open | Sealed | Evaluating | Awarded
  qa_close date,
  deadline date,
  open_date date,
  items jsonb not null default '[]',
  scope text,
  request_ref text,
  created_at timestamptz default now()
);

create table if not exists bids (
  id bigserial primary key,
  tender_code text references tenders(code) on delete cascade,
  vendor_id bigint references vendors(id) on delete cascade,
  vendor_name text,
  prices jsonb default '{}',
  total numeric,
  exclusions text,
  validity int default 120,
  files jsonb default '[]',
  status text default 'Sealed',                 -- Sealed | Under evaluation | Clarification requested | Awarded | Not successful
  receipt text,
  clar text,
  clar_answer text,
  tech int,
  months int,
  adj jsonb default '[]',
  flags jsonb default '[]',
  note text,
  submitted_at timestamptz default now(),
  unique (tender_code, vendor_id)
);

create table if not exists questions (
  id bigserial primary key,
  tender_code text references tenders(code) on delete cascade,
  question text,
  answer text,
  asked_by text,
  created_at timestamptz default now()
);

create table if not exists awards (
  id bigserial primary key,
  tender_code text,
  vendor_id bigint references vendors(id) on delete set null,
  vendor_name text,
  value numeric,
  steps int default 0,
  contract int default 0,
  po text,
  dev text,
  created_at timestamptz default now()
);

create table if not exists activity (
  id bigserial primary key,
  at timestamptz default now(),
  actor text,
  text text
);

-- Access: demo-grade. Every signed-in user can read and write; nobody else can.
do $$ declare t text; begin
  foreach t in array array['vendors','profiles','requests','tenders','bids','questions','awards','activity'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists demo_all on %I', t);
    execute format('create policy demo_all on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- New account -> profile, filled from sign-up details; vendors link to their company by email
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role, company, department, title, vendor_id)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
    coalesce(new.raw_user_meta_data->>'role', 'vendor'),
    new.raw_user_meta_data->>'company',
    new.raw_user_meta_data->>'department',
    new.raw_user_meta_data->>'title',
    (select id from public.vendors v where lower(v.contact_email) = lower(new.email) limit 1)
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Reset all demo data (accounts are kept)
create or replace function public.reset_demo() returns void
language plpgsql security definer set search_path = public as $$
declare v1 bigint; v2 bigint; v3 bigint; v4 bigint; v5 bigint; v6 bigint; v7 bigint; v9 bigint; v10 bigint; v11 bigint; v12 bigint; v13 bigint; v14 bigint; v15 bigint; v16 bigint;
begin
  truncate activity, awards, questions, bids, requests, tenders restart identity cascade;
  update profiles set vendor_id = null;
  delete from vendors;
  perform setval(pg_get_serial_sequence('vendors','id'), 1, false);

  insert into vendors (name,legal,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,contact_email,contact_name,reg,vat,web,docs) values
  ('Gulf Crest Electromechanical',null,'Saudi Arabia','Construction & MEP','Qualified',4.3,'Low','Valid',9,3,'[{"u":"ALP","c":"Construction & MEP","st":"Qualified"}]','["Saudi Arabia"]',null,null,null,null,null,'[{"n":"ISO 9001 certificate","x":"2028-02-10","ai":"Verified"}]')
  returning id into v1;
  insert into vendors (name,legal,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,contact_email,contact_name,reg,vat,web,docs) values
  ('Al Noor MEP Contracting','Al Noor Mechanical & Electrical Contracting Co.','Saudi Arabia','Construction & MEP','Qualified',4.6,'Low','Expiring',12,5,
   '[{"u":"ALP","c":"Construction & MEP","st":"Qualified"},{"u":"ALP","c":"Facility management","st":"Qualified"},{"u":"ALL","c":"Construction & MEP","st":"Qualified"}]','["Saudi Arabia"]',
   'vendor@agility-demo.com','Omar Haddad','4030 2xx xxx','3100 xxxx xxxx 003','alnoor-mep.example',
   '[{"n":"Commercial registration (CR)","x":"2027-08-14","ai":"Verified"},{"n":"ZATCA VAT certificate","x":"2027-05-01","ai":"Verified"},{"n":"GOSI certificate","x":"2026-12-30","ai":"Verified"},{"n":"Saudization (Nitaqat) certificate","x":"2027-03-01","ai":"Verified"},{"n":"Chamber of Commerce membership","x":"2027-04-30","ai":"Verified"},{"n":"Public liability insurance","x":"2027-06-30","ai":"Verified"},{"n":"Contractor all-risk insurance","x":"2027-02-28","ai":"Verified"},{"n":"Contractor classification certificate","x":"2028-01-15","ai":"Verified"},{"n":"ISO 45001 (health & safety)","x":"2027-09-20","ai":"Verified"},{"n":"Bank letter (account in company name)","x":null,"ai":"Verified"},{"n":"Audited financial statements, last 2 years","x":null,"ai":"Verified"}]')
  returning id into v2;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('Red Sea Building Systems','Saudi Arabia','Construction & MEP','Conditionally qualified',3.4,'Medium','Expiring',6,1,'[{"u":"ALP","c":"Construction & MEP","st":"Qualified"}]','["Saudi Arabia"]','[{"n":"Contractor all-risk insurance","x":"2026-12-14","ai":"Verified"},{"n":"Saudization (Nitaqat) certificate","x":"2027-03-01","ai":"Verified"}]') returning id into v3;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Najd Power & Cooling','Saudi Arabia','Construction & MEP','Qualified',4.5,'Low','Valid',8,2,'[{"u":"ALP","c":"Construction & MEP","st":"Qualified"}]','["Saudi Arabia"]') returning id into v4;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Orbis MEP Arabia','UAE','Construction & MEP','Qualified',3.9,'Low','Valid',5,1,'[{"u":"ALP","c":"Construction & MEP","st":"Qualified"}]','["UAE","Saudi Arabia"]') returning id into v5;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('Voltra GSE','United Kingdom','Ground support equipment','Qualified',4.4,'Low','Valid',7,2,'[{"u":"MNZ","c":"Ground support equipment","st":"Qualified"}]','["United Kingdom","UAE"]','[{"n":"CE conformity, EV tractors","x":"2029-01-01","ai":"Verified"}]') returning id into v6;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('AeroMotive Ground Systems','Germany','Ground support equipment','Qualified',4.1,'Low','Valid',4,1,'[{"u":"MNZ","c":"Ground support equipment","st":"Qualified"}]','["United Kingdom","Germany","UAE"]') returning id into v7;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('TowLine Electric Vehicles','Netherlands','Ground support equipment','In review',null,'Medium','Flagged',0,0,'[{"u":"MNZ","c":"Ground support equipment","st":"In review"}]','["Netherlands"]','[{"n":"Public liability insurance","x":"2026-12-28","ai":"Name mismatch"}]');
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Workwear Gulf LLC','UAE','Uniforms & PPE','Qualified',4.0,'Low','Valid',3,1,'[{"u":"MNZ","c":"Uniforms & PPE","st":"Qualified"}]','["UAE"]') returning id into v9;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Northline Uniforms Ltd','United Kingdom','Uniforms & PPE','Qualified',4.5,'Low','Valid',5,2,'[{"u":"MNZ","c":"Uniforms & PPE","st":"Qualified"}]','["United Kingdom","UAE"]') returning id into v10;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('SafeKit Supplies','India','Uniforms & PPE','Conditionally qualified',3.2,'Medium','Expired',2,0,'[{"u":"MNZ","c":"Uniforms & PPE","st":"Qualified"}]','["India","UAE"]','[{"n":"ISO 45001 certificate","x":"2026-11-20","ai":"Verified"},{"n":"EN ISO 11612 test report","x":null,"ai":"Not on file"}]') returning id into v11;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Apex Corporate Apparel','UAE','Uniforms & PPE','Qualified',4.2,'Low','Valid',4,1,'[{"u":"MNZ","c":"Uniforms & PPE","st":"Qualified"}]','["UAE"]') returning id into v12;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('Kuwait Steel Fabricators Co.','Kuwait','Steel & materials','Qualified',4.4,'Low','Valid',6,3,'[{"u":"ALL","c":"Steel & materials","st":"Qualified"}]','["Kuwait"]') returning id into v13;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas) values
  ('RackLine Australia','Australia','Warehouse racking','Qualified',4.3,'Low','Valid',3,1,'[{"u":"ALP","c":"Warehouse racking","st":"Qualified"}]','["Australia"]') returning id into v14;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('Desert Sun Solar EPC','Saudi Arabia','Energy & solar','In review',null,'Medium','Flagged',1,0,'[{"u":"ALP","c":"Energy & solar","st":"In review"}]','["Saudi Arabia"]','[{"n":"SEC contractor classification","x":"2027-06-30","ai":"Unreadable scan"}]') returning id into v15;
  insert into vendors (name,country,cat,status,rating,risk,doc_state,bids_count,wins,qual,areas,docs) values
  ('Sentinel Facility Services','Saudi Arabia','Facility management','Qualified',4.0,'Low','Valid',6,2,'[{"u":"ALP","c":"Facility management","st":"Qualified"}]','["Saudi Arabia"]','[{"n":"HCIS security licence","x":"2027-02-15","ai":"Verified"}]') returning id into v16;
  insert into vendors (name,country,cat,status,risk,doc_state,qual,areas,docs) values
  ('TrakGrid Telematics','UAE','IT & telematics','Not qualified','High','Expired','[{"u":"AGS","c":"IT & telematics","st":"Not qualified"}]','["UAE"]','[{"n":"Trade licence","x":"2026-10-31","ai":"Verified"}]'),
  ('Coastline Security Services','Saudi Arabia','Security services','Rejected','High','Expired','[{"u":"ALP","c":"Security services","st":"Rejected"}]','["Saudi Arabia"]','[{"n":"Commercial registration","x":"2026-09-10","ai":"Verified"}]');

  update profiles p set vendor_id = v.id from vendors v where lower(v.contact_email) = lower(p.email);

  insert into tenders (code,title,bu,cat,country,city,route,access,invited,cur,est,stage,qa_close,deadline,open_date,items,scope,request_ref) values
  ('ALP-JED-014','MEP works, Jeddah logistics park phase 1','ALP','Construction & MEP','Saudi Arabia','Jeddah','RFP, two-envelope','Open to qualified vendors',7,'SAR',18400000,'Evaluating','2026-11-10','2026-11-24','2026-11-25','[["HVAC","lot",1],["Electrical","lot",1],["Fire fighting","lot",1],["Plumbing and drainage","lot",1]]','MEP package for phase 1 of the Jeddah logistics park.',null),
  ('MNZ-UNI-040','Uniforms & PPE supply, Europe & Middle East (3 years)','MNZ','Uniforms & PPE','UAE','Multi-country','RFP','Open to qualified vendors',6,'USD',2400000,'Evaluating','2026-11-15','2026-11-27','2026-11-28','[["Uniform sets","set",9000],["PPE kits","kit",6000]]','Three-year framework for uniforms and PPE.',null),
  ('MNZ-LHR-022','Electric baggage tractors (40 units), London Heathrow','MNZ','Ground support equipment','United Kingdom','London','RFP','Open to qualified vendors',5,'GBP',3200000,'Q&A open','2026-12-09','2026-12-16','2026-12-16','[["Electric baggage tractors","unit",40],["Chargers","unit",20],["Spare parts, 3 years","lot",1]]','Supply of 40 electric baggage tractors with chargers, spares and training.',null),
  ('MNZ-GRP-031','GSE maintenance framework 2027 to 2029','MNZ','GSE maintenance','United Kingdom','Global','Framework, rate contract','Open to qualified vendors',9,'USD',12000000,'Published','2026-12-28','2027-01-12','2027-01-12','[["Planned maintenance","year",3],["Reactive repairs","call-out",900]]','Global framework for ground support equipment maintenance.',null),
  ('ALP-RUH-009','Facility management, Riyadh parks','ALP','Facility management','Saudi Arabia','Riyadh','RFP','Open to qualified vendors',6,'SAR',2100000,'Sealed','2026-11-20','2026-11-30','2026-12-04','[["Soft services","month",24],["Hard services","month",24]]','Integrated facility management for the Riyadh parks.',null),
  ('ALP-DAM-003','Rooftop solar PV, Dammam park','ALP','Energy & solar','Saudi Arabia','Dammam','RFP, two-envelope','Open to qualified vendors',5,'SAR',4500000,'Q&A open','2026-12-09','2026-12-20','2026-12-21','[["PV modules and mounting, 2.4 MWp","lot",1],["Inverters","unit",8],["Grid connection works","lot",1],["Monitoring and 2-year O&M","lot",1]]','Design, supply and install a 2.4 MWp rooftop PV system with grid connection and monitoring.','REQ-1029'),
  ('ALP-RUH-011','Chiller plant replacement, Riyadh park','ALP','Construction & MEP','Saudi Arabia','Riyadh','RFQ','Open to qualified vendors',4,'SAR',1250000,'Published','2026-12-08','2026-12-14','2026-12-14','[["Water-cooled chillers, 1,000 TR","unit",3],["Chilled water pumps","unit",6],["BMS integration","lot",1],["Testing and commissioning","lot",1]]','Remove three end-of-life chillers and supply, install and commission three water-cooled chillers with new pumps, controls and BMS integration. Work happens in a live warehouse, so night shifts and a phased shutdown plan are required.',null),
  ('ALP-JED-016','HVAC maintenance, Jeddah park (2 years)','ALP','Construction & MEP','Saudi Arabia','Jeddah','RFP, two-envelope','Open to qualified vendors',5,'SAR',1200000,'Q&A open','2026-12-10','2026-12-21','2026-12-22','[["Planned preventive maintenance, year 1","lot",1],["Planned preventive maintenance, year 2","lot",1],["Reactive call-outs (estimated 120 per year)","call-out",240],["Spare parts allowance","lot",1]]','Two-year planned and reactive maintenance of HVAC systems across 6 warehouses (about 140,000 m2). 4-hour response for critical faults, monthly reporting through the Agility CMMS.','REQ-1053'),
  ('ALP-JED-017','Fire life safety upgrade, Jeddah park','ALP','Construction & MEP','Saudi Arabia','Jeddah','RFP','Invite only',3,'SAR',900000,'Published','2026-12-12','2026-12-23','2026-12-23','[["Fire alarm replacement","lot",1],["Sprinkler extension","lot",1]]','Upgrade of fire alarm and sprinkler systems in two warehouses to current civil defence code.',null),
  ('ALL-KWT-007','MEP works, Alliad warehouse, Shuwaikh','ALL','Construction & MEP','Kuwait','Shuwaikh','RFP','Open to qualified vendors',4,'KWD',3100000,'Published','2026-12-15','2026-12-28','2026-12-28','[["HVAC","lot",1],["Electrical","lot",1],["Plumbing and drainage","lot",1]]','MEP package for a 22,000 m2 warehouse.',null),
  ('ALP-JED-015','Security services, Jeddah park','ALP','Security services','Saudi Arabia','Jeddah','RFQ','Open to qualified vendors',3,'SAR',750000,'Published','2027-01-10','2027-01-25','2027-01-25','[["Guarding, 24/7, 12 posts","month",24],["CCTV monitoring","month",24]]','Manned guarding and CCTV monitoring for the Jeddah park.',null),
  ('MNZ-DXB-019','Aircraft pushback tugs (6 units), Middle East','MNZ','Ground support equipment','UAE','Dubai','RFQ + e-auction','Open to qualified vendors',5,'AED',1900000,'Published','2026-12-05','2026-12-08','2026-12-08','[["Towbarless pushback tugs","unit",6]]','Supply of six towbarless pushback tugs.','REQ-1049'),
  ('AGS-FLT-008','Fleet telematics and tracking','AGS','IT & telematics','Kuwait','Kuwait City','RFP','Open to qualified vendors',4,'USD',600000,'Published','2026-12-06','2026-12-11','2026-12-11','[["Telematics units","unit",450],["Platform licence, 3 years","lot",1]]','Telematics hardware and platform for 450 vehicles.',null),
  ('ALL-KWT-005','Structural steel supply, Kuwait warehouse','ALL','Steel & materials','Kuwait','Kuwait','RFQ + e-auction','Open to qualified vendors',5,'KWD',1600000,'Awarded','2026-10-20','2026-10-28','2026-10-28','[["Structural steel","tonne",900]]','Structural steel supply.',null),
  ('MNZ-SYD-012','Cargo terminal racking, Western Sydney','MNZ','Warehouse racking','Australia','Sydney','RFQ','Open to qualified vendors',4,'AUD',900000,'Awarded','2026-09-20','2026-09-30','2026-09-30','[["Pallet racking","bay",400]]','Racking for the Western Sydney cargo terminal.',null),
  ('ALP-RUH-004','BMS upgrade, Riyadh park','ALP','Construction & MEP','Saudi Arabia','Riyadh','RFQ','Open to qualified vendors',4,'SAR',700000,'Awarded','2026-08-01','2026-08-12','2026-08-12','[["BMS upgrade","lot",1]]','Building management system upgrade.',null),
  ('ALL-KWT-002','HVAC supply, Alliad warehouse, Kuwait','ALL','Construction & MEP','Kuwait','Kuwait','RFP','Open to qualified vendors',5,'KWD',2400000,'Awarded','2026-06-20','2026-06-30','2026-06-30','[["HVAC supply","lot",1]]','HVAC equipment supply.',null),
  ('GRP-IT-017','Cloud data platform and managed services','GRP','IT services','UAE','Group','RFP','Open to qualified vendors',0,'USD',1100000,'Draft','2027-01-06','2027-01-20','2027-01-20','[]','Group data platform to consolidate reporting.','REQ-1047');

  insert into bids (tender_code,vendor_id,vendor_name,total,tech,months,adj,flags,status,clar,note,submitted_at) values
  ('ALP-JED-014',v1,'Gulf Crest Electromechanical',17200000,82,14,'[[420000,"BMS commissioning excluded"]]','[]','Under evaluation',null,null,'2026-11-23'),
  ('ALP-JED-014',v2,'Al Noor MEP Contracting',17850000,88,13,'[[100000,"Temporary site power excluded"]]','[]','Clarification requested','Your bid excludes temporary site power. Please confirm, and price it as an option.',null,'2026-11-24'),
  ('ALP-JED-014',v3,'Red Sea Building Systems',16400000,71,15,'[[950000,"Fire-fighting scope missing"],[400000,"Chiller spec below tender (COP 5.6 vs 6.1)"]]','["Price 11% below estimate","Insurance expires in 12 days"]','Under evaluation',null,null,'2026-11-22'),
  ('ALP-JED-014',v4,'Najd Power & Cooling',18900000,91,12,'[[-200000,"Includes 2-year O&M not requested"]]','[]','Under evaluation',null,null,'2026-11-24'),
  ('ALP-JED-014',v5,'Orbis MEP Arabia',19600000,79,15,'[]','[]','Under evaluation',null,null,'2026-11-21'),
  ('MNZ-UNI-040',v9,'Workwear Gulf LLC',2180000,84,2,'[[60000,"Freight to 4 airports excluded"]]','[]','Under evaluation',null,null,'2026-11-26'),
  ('MNZ-UNI-040',v10,'Northline Uniforms Ltd',2310000,90,2,'[]','[]','Under evaluation',null,null,'2026-11-27'),
  ('MNZ-UNI-040',v11,'SafeKit Supplies',1960000,68,3,'[[240000,"Flame-resistant garments not offered"]]','["ISO 45001 expired 20 Nov","FR test report not on file"]','Under evaluation',null,null,'2026-11-25'),
  ('MNZ-UNI-040',v12,'Apex Corporate Apparel',2450000,87,2,'[[-40000,"Includes laundry service not requested"]]','[]','Under evaluation',null,null,'2026-11-27'),
  ('ALP-RUH-009',v2,'Al Noor MEP Contracting',1980000,null,null,'[]','[]','Sealed',null,'Opens 4 Dec 2026','2026-11-29'),
  ('ALP-RUH-009',v16,'Sentinel Facility Services',2040000,null,null,'[]','[]','Sealed',null,null,'2026-11-28'),
  ('ALP-DAM-003',v15,'Desert Sun Solar EPC',4350000,null,null,'[]','[]','Sealed',null,null,'2026-12-01'),
  ('MNZ-DXB-019',v7,'AeroMotive Ground Systems',1840000,null,null,'[]','[]','Sealed',null,null,'2026-12-02'),
  ('ALL-KWT-005',v13,'Kuwait Steel Fabricators Co.',1430000,86,2,'[]','[]','Awarded',null,null,'2026-10-27'),
  ('MNZ-SYD-012',v14,'RackLine Australia',842000,84,3,'[]','[]','Awarded',null,null,'2026-09-29'),
  ('ALP-RUH-004',v2,'Al Noor MEP Contracting',640000,88,4,'[]','[]','Awarded',null,'Contract signed 2 Oct 2026','2026-08-12'),
  ('ALL-KWT-002',v2,'Al Noor MEP Contracting',2300000,84,6,'[]','[]','Not successful',null,'Ranked 2nd of 5. Technical 84/100, price 6% above the winning bid.','2026-06-30');

  insert into questions (tender_code,question,answer,asked_by) values
  ('ALP-RUH-011','Can the existing chiller foundations be reused?','Yes, subject to a structural check by the contractor. Include the check in your price.','Bidder'),
  ('ALP-RUH-011','Are night shifts allowed?','Yes, 20:00 to 06:00, with 48 hours notice to the park manager.','Bidder'),
  ('ALP-JED-016','Is the CMMS licence provided by Agility?','Yes. The contractor gets user accounts at no cost.','Bidder'),
  ('MNZ-LHR-022','Is charging infrastructure in scope?',null,'Voltra GSE'),
  ('MNZ-LHR-022','Can we offer lithium iron phosphate batteries?','Yes. LFP is accepted if cycle life is at least 3,000 cycles at 80% depth of discharge.','AeroMotive Ground Systems'),
  ('ALP-DAM-003','Is the roof load survey available?','Yes, added as Annex 7 on 30 Nov 2026.','Desert Sun Solar EPC');

  insert into awards (tender_code,vendor_id,vendor_name,value,steps,contract,po) values
  ('ALL-KWT-005',v13,'Kuwait Steel Fabricators Co.',1430000,2,4,'PO-ALL-30112'),
  ('MNZ-SYD-012',v14,'RackLine Australia',842000,2,3,null);

  insert into requests (ref,company,department,title,description,category,est,need_by,stage,triaged,created_by_name,approvals,messages,buyer,tender_code,framework,po,rejected,created_at) values
  ('REQ-1051','MNZ','Dubai station · Ground operations','Electric belt loaders (12) to replace diesel units','Replace 12 diesel belt loaders at DXB with electric units and chargers, in line with the station emissions target.','Ground support equipment',1500000,'2027-04-01',3,false,'Ahmed Al-Mansoori','[["Layla Haddad","Department head","2026-11-19"],["Finance","Above $1M check","2026-11-21"]]','[["Hamad Al-Sabah","Procurement","2026-11-25","Thanks Ahmed. Do you need the chargers installed, or supply only?"],["Ahmed Al-Mansoori","Requester","2026-11-25","Installed please. Power points exist at stand 41 to 44."]]','Hamad Al-Sabah',null,null,null,null,'2026-11-18'),
  ('REQ-1049','MNZ','Dubai station · Ground operations','Pushback tugs (6) for Middle East stations','Six towbarless tugs for A320 and B737 operations at DXB, DOH and BAH.','Ground support equipment',1900000,'2027-02-15',4,true,'Ahmed Al-Mansoori','[["Layla Haddad","Department head","2026-10-31"],["Finance","Above $1M check","2026-11-02"]]','[]','Hamad Al-Sabah','MNZ-DXB-019',null,null,null,'2026-10-30'),
  ('REQ-1038','MNZ','Dubai station · Ground operations','Summer uniforms for ramp staff (220 sets)','Lightweight summer sets, sizes per attached list.','Uniforms & PPE',85000,'2027-03-01',6,false,'Ahmed Al-Mansoori','[["Layla Haddad","Department head","2026-10-12"]]','[]',null,null,'MNZ-FW-UNI-24','PO-MNZ-55120',null,'2026-10-12'),
  ('REQ-1058','MNZ','Dubai station · Ground operations','Ground power units (4) for remote stands','Four 90 kVA diesel-free ground power units for stands 60 to 63.','Ground support equipment',320000,'2027-03-15',1,false,'Yusuf Karimi','[]','[]',null,null,null,null,null,'2026-12-01'),
  ('REQ-1059','MNZ','Dubai station · Ground operations','Wheel chocks and safety cones restock','Annual restock for 48 stands.','Uniforms & PPE',24000,'2027-01-20',1,false,'Yusuf Karimi','[]','[]',null,null,null,null,null,'2026-12-02'),
  ('REQ-1044','ALP','Development & projects','Fit-out of tenant office block, Jeddah park','Office fit-out for a new anchor tenant, 3 floors.','Construction & MEP',2800000,'2027-05-15',3,true,'Nadia Rahman','[["Nadia Rahman","Department head","2026-11-20"],["Finance","Above $1M check","2026-11-22"]]','[]','Reem Al-Harbi',null,null,null,null,'2026-11-20'),
  ('REQ-1053','ALP','Jeddah park · Facilities','HVAC maintenance, Jeddah park (2 years)','Planned and reactive maintenance for HVAC in 6 warehouses.','Construction & MEP',1200000,'2027-01-15',4,true,'Khalid Noor','[["Sara Khalil","Department head","2026-11-11"],["Finance","Above $1M check","2026-11-13"]]','[]','Reem Al-Harbi','ALP-JED-016',null,null,null,'2026-11-10'),
  ('REQ-1055','ALP','Jeddah park · Facilities','Fire life safety upgrade, warehouses 3 and 4','Civil defence inspection found the fire alarm panels end-of-life.','Construction & MEP',680000,'2027-03-31',1,false,'Khalid Noor','[]','[]',null,null,null,null,null,'2026-12-01'),
  ('REQ-1029','ALP','Sustainability','Rooftop solar PV, Dammam park','2.4 MWp rooftop PV to cut grid power use.','Energy & solar',4500000,'2027-06-01',4,true,'Hana Saleh','[["Hana Saleh","Department head","2026-10-02"],["Finance","Above $1M check","2026-10-05"]]','[]','Reem Al-Harbi','ALP-DAM-003',null,null,null,'2026-10-01'),
  ('REQ-1041','ALL','Projects','Ready-mix concrete supply, Kuwait (12 months)','Ready-mix for two warehouse projects.','Steel & materials',950000,'2027-01-15',3,true,'Tariq Aziz','[["Tariq Aziz","Department head","2026-11-14"]]','[]','Hamad Al-Sabah',null,null,null,null,'2026-11-14'),
  ('REQ-1036','AGS','Fleet operations','Armoured vehicle maintenance','Quarterly maintenance for 40 vehicles.','Maintenance services',400000,'2027-03-01',3,true,'David Moore','[["David Moore","Department head","2026-11-03"]]','[]','Hamad Al-Sabah',null,null,null,'Already covered by framework AGS-FW-002. Call-off raised instead.','2026-11-03'),
  ('REQ-1047','GRP','Group IT','Cloud data platform and managed services','Group data platform to consolidate reporting from Menzies, ALP and Alliad.','IT services',1100000,'2027-03-01',3,true,'Rohan Mehta','[["Rohan Mehta","Department head","2026-11-05"],["Finance","Above $1M check","2026-11-08"]]','[]','Laila Mansour','GRP-IT-017',null,null,null,'2026-11-05'),
  ('REQ-1057','GRP','Group legal','AI contract review tool licence','Licence for 25 users of an AI contract review tool.','IT services',180000,'2027-02-01',3,false,'Dana Kassem','[["Dana Kassem","Department head","2026-11-28"]]','[]',null,null,null,null,null,'2026-11-28');

  insert into activity (actor,text,at) values
  ('Bid analysis agent','levelled 5 bids on ALP-JED-014 (7 adjustments)','2026-12-02'),
  ('Document check agent','verified 14 documents, flagged 2','2026-12-01'),
  ('Procurement','published a clarification answer on ALP-DAM-003 to 5 bidders','2026-11-30'),
  ('Alliad BU CFO','approved the award for ALL-KWT-005','2026-11-28');
end $$;

grant execute on function public.reset_demo() to authenticated;

select public.reset_demo();
