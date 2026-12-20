BEGIN;

-- Identity is transaction-local. Anonymous catalog requests have a reserved,
-- non-Clerk identity and can only see the public projection of published jobs.
CREATE FUNCTION aj_actor() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '') $$;
REVOKE ALL ON FUNCTION aj_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aj_actor() TO anti_jobster_member;

CREATE TABLE aj_team (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id varchar(128) NOT NULL,
  name varchar(90) NOT NULL CHECK (length(trim(name)) >= 2),
  website varchar(240) NOT NULL DEFAULT '',
  about varchar(1200) NOT NULL DEFAULT '',
  created timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id,owner_id)
);
CREATE TABLE aj_member (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  owner_id varchar(128) NOT NULL,
  user_id varchar(128) NOT NULL,
  name varchar(60) NOT NULL CHECK(length(trim(name)) > 0),
  role text NOT NULL CHECK ((role='owner' AND owner_id=user_id) OR (role='recruiter' AND owner_id<>user_id)),
  FOREIGN KEY(team_id,owner_id) REFERENCES aj_team(id,owner_id),
  UNIQUE (team_id,id), UNIQUE (user_id,team_id)
);
CREATE TABLE aj_invite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  owner_id varchar(128) NOT NULL,
  name varchar(60) NOT NULL CHECK (length(trim(name))>0),
  digest char(64) UNIQUE NOT NULL,
  expires timestamptz NOT NULL DEFAULT (now()+interval '48 hours'),
  FOREIGN KEY(team_id,owner_id) REFERENCES aj_team(id,owner_id)
);
CREATE INDEX aj_pending ON aj_invite(team_id,expires);
CREATE TABLE aj_opening (
  id text PRIMARY KEY DEFAULT ('native-'||gen_random_uuid()),
  team_id uuid NOT NULL,
  owner_id varchar(128) NOT NULL,
  assignee uuid,
  title varchar(120) NOT NULL,
  location varchar(120) NOT NULL,
  mode text NOT NULL CHECK (mode IN ('Remote','Hybrid','On-site')),
  type text NOT NULL CHECK(type IN ('Full-time','Part-time','Contract','Internship','Temporary')),
  salary varchar(100) NOT NULL DEFAULT '',
  description varchar(5000) NOT NULL CHECK(length(description)>=20),
  skills text[] NOT NULL CHECK(cardinality(skills)<=20),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
  published timestamptz,
  created timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,owner_id) REFERENCES aj_team(id,owner_id),
  FOREIGN KEY(team_id,assignee) REFERENCES aj_member(team_id,id) ON DELETE SET NULL (assignee),
  UNIQUE(team_id,id), CHECK(status<>'published' OR published IS NOT NULL)
);
CREATE INDEX aj_listed ON aj_opening(published DESC) WHERE status='published';
CREATE TABLE aj_thread (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  job_id text NOT NULL,
  seeker varchar(128) NOT NULL,
  alias varchar(60) NOT NULL CHECK(length(trim(alias))>0),
  blocked boolean NOT NULL DEFAULT false,
  created timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,job_id) REFERENCES aj_opening(team_id,id),
  UNIQUE (seeker,job_id)
);
CREATE INDEX aj_for_role ON aj_thread(team_id, job_id);
CREATE TABLE aj_message (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES aj_thread(id),
  sender varchar(128) NOT NULL,
  side text NOT NULL CHECK(side IN ('seeker','company')),
  body varchar(2000) NOT NULL CHECK(length(trim(body))>0),
  request_id uuid NOT NULL,
  sent timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(sender,request_id)
);
CREATE INDEX aj_history ON aj_message(thread_id,seq DESC);
CREATE INDEX aj_recent ON aj_message(sender,sent);
CREATE TABLE aj_receipt (
  thread_id uuid NOT NULL REFERENCES aj_thread(id),
  reader varchar(128) NOT NULL,
  side text NOT NULL CHECK(side IN ('seeker','company')),
  seq bigint NOT NULL REFERENCES aj_message(seq),
  PRIMARY KEY(thread_id, reader)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['aj_team','aj_member','aj_invite','aj_opening','aj_thread','aj_message','aj_receipt'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    -- Only the non-runtime migration role can redeem a token in the guarded
    -- function below. All other tables force RLS even on their owner.
    IF t NOT IN ('aj_member','aj_invite') THEN
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    END IF;
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO anti_jobster_member',t);
  END LOOP;
END $$;
GRANT UPDATE(name,website,about) ON aj_team TO anti_jobster_member;
GRANT DELETE ON aj_invite,aj_member TO anti_jobster_member;
GRANT UPDATE(title,location,mode,type,salary,description,skills,status,published,assignee) ON aj_opening TO anti_jobster_member;
GRANT UPDATE(blocked) ON aj_thread TO anti_jobster_member;
GRANT UPDATE(seq) ON aj_receipt TO anti_jobster_member;

CREATE POLICY member_read ON aj_member FOR SELECT TO anti_jobster_member
  USING (user_id=aj_actor() OR owner_id=aj_actor());
CREATE POLICY register_owner ON aj_member FOR INSERT TO anti_jobster_member
  WITH CHECK (owner_id=aj_actor() AND role='owner');
CREATE POLICY revoke_recruiter ON aj_member FOR DELETE TO anti_jobster_member
  USING (owner_id=aj_actor() AND role='recruiter');
CREATE POLICY manage_invites ON aj_invite TO anti_jobster_member
  USING (owner_id=aj_actor()) WITH CHECK (owner_id=aj_actor());

-- No raw tokens are saved. DELETE ... RETURNING serializes concurrent claims.
-- Existing membership, missing identity and expired links cannot consume an invite.
CREATE FUNCTION aj_accept_invite(token_digest text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE who text := public.aj_actor(); link public.aj_invite%ROWTYPE;
BEGIN
  IF who IS NULL OR who = 'public-feed' THEN RETURN NULL; END IF;
  DELETE FROM public.aj_invite i WHERE i.digest=token_digest AND expires>clock_timestamp()
    AND NOT EXISTS (SELECT FROM public.aj_member m WHERE m.user_id=who AND m.team_id=i.team_id)
    RETURNING i.* INTO link;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.aj_member(team_id,owner_id,user_id,name,role)
    VALUES(link.team_id,link.owner_id,who,link.name,'recruiter');
  RETURN link.team_id;
END $$;
REVOKE ALL ON FUNCTION aj_accept_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aj_accept_invite(text) TO anti_jobster_member;

CREATE POLICY owner_team ON aj_team TO anti_jobster_member
  USING (owner_id=aj_actor()) WITH CHECK(owner_id=aj_actor());
CREATE POLICY owner_opening ON aj_opening TO anti_jobster_member
  USING (owner_id=aj_actor()) WITH CHECK(owner_id=aj_actor());
CREATE POLICY visible_opening ON aj_opening FOR SELECT TO anti_jobster_member
  USING ((status='published' AND aj_actor() IS NOT NULL)
    OR EXISTS (SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=aj_opening.team_id AND m.id=aj_opening.assignee));
CREATE POLICY visible_team ON aj_team FOR SELECT TO anti_jobster_member
  USING (EXISTS (SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=aj_team.id)
    OR EXISTS (SELECT FROM aj_opening j WHERE j.team_id=aj_team.id AND j.status='published'));

CREATE POLICY participant ON aj_thread FOR SELECT TO anti_jobster_member
  USING (seeker=aj_actor() OR EXISTS (
    SELECT FROM aj_member m JOIN aj_opening j ON j.team_id=m.team_id
    WHERE j.id=aj_thread.job_id AND m.user_id=aj_actor() AND (m.role='owner' OR m.id=j.assignee)));
CREATE POLICY start_thread ON aj_thread FOR INSERT TO anti_jobster_member
  WITH CHECK (seeker=aj_actor() AND EXISTS (SELECT FROM aj_opening j WHERE j.id=aj_thread.job_id AND j.status='published')
    AND NOT EXISTS (SELECT FROM aj_member m WHERE m.team_id=aj_thread.team_id AND m.user_id=aj_actor()));
CREATE POLICY stop_thread ON aj_thread FOR UPDATE TO anti_jobster_member
  USING (seeker=aj_actor()) WITH CHECK(seeker=aj_actor());
CREATE POLICY history ON aj_message FOR SELECT TO anti_jobster_member
  USING (EXISTS (SELECT FROM aj_thread t WHERE t.id=aj_message.thread_id));
CREATE POLICY reply ON aj_message FOR INSERT TO anti_jobster_member
  WITH CHECK (sender=aj_actor() AND EXISTS (SELECT FROM aj_thread t WHERE t.id=aj_message.thread_id
    AND NOT t.blocked AND (t.seeker=aj_actor())=(side='seeker')));
CREATE POLICY receipts ON aj_receipt FOR SELECT TO anti_jobster_member
  USING (EXISTS (SELECT FROM aj_thread t WHERE t.id=aj_receipt.thread_id));
CREATE POLICY record_read ON aj_receipt TO anti_jobster_member
  USING (reader=aj_actor() AND EXISTS (SELECT FROM aj_thread t WHERE t.id=aj_receipt.thread_id))
  WITH CHECK (reader=aj_actor() AND EXISTS (SELECT FROM aj_thread t JOIN aj_message m ON m.thread_id=t.id
    WHERE t.id=aj_receipt.thread_id AND m.seq=aj_receipt.seq AND (t.seeker=aj_actor())=(aj_receipt.side='seeker')));

-- A candidate still needs the name and role in history after a listing closes.
-- Use immutable snapshots (no access to the private draft, notes or members).
ALTER TABLE aj_thread ADD COLUMN company varchar(90) NOT NULL, ADD COLUMN title varchar(120) NOT NULL;
COMMIT;
