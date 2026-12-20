BEGIN;
CREATE TABLE aj_card(
 user_id varchar(128) PRIMARY KEY,
 alias text NOT NULL DEFAULT ('Candidate '||upper(left(replace(gen_random_uuid()::text,'-',''),8))),
 enabled boolean NOT NULL DEFAULT false,
 nonce uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 headline varchar(100) NOT NULL DEFAULT '',
 skills text[] NOT NULL DEFAULT '{}',
 filters jsonb NOT NULL DEFAULT '{}', prefs jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 0,
 CHECK (cardinality(skills)<=24 AND (NOT enabled OR length(trim(headline))>0))
);
CREATE TABLE aj_block(
 team_id uuid NOT NULL REFERENCES aj_team(id),seeker varchar(128) NOT NULL,
 PRIMARY KEY(team_id,seeker)
);
CREATE TABLE aj_meter(
 team_id uuid NOT NULL REFERENCES aj_team(id),actor varchar(128) NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX aj_meter_staff ON aj_meter(actor,created);
CREATE INDEX aj_meter_team ON aj_meter(team_id,created);
ALTER TABLE aj_thread ADD COLUMN introduced_by varchar(128), ADD COLUMN intro_request uuid,
 ADD COLUMN pending boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT aj_origin CHECK ((introduced_by IS NULL)=(intro_request IS NULL) AND (NOT pending OR introduced_by IS NOT NULL));
CREATE UNIQUE INDEX aj_one_intro ON aj_thread(team_id,seeker) WHERE pending;
ALTER TABLE aj_message ADD COLUMN application boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX aj_one_application ON aj_message(thread_id) WHERE application;
GRANT UPDATE(pending) ON aj_thread TO anti_jobster_member;
-- Respect every block recorded before company-wide controls existed.
CREATE POLICY upgrade_block_scope ON aj_thread TO CURRENT_USER USING (true) WITH CHECK(true);
INSERT INTO aj_block(team_id,seeker) SELECT DISTINCT team_id,seeker FROM aj_thread WHERE blocked;
UPDATE aj_thread t SET blocked=true WHERE EXISTS (SELECT FROM aj_block b WHERE b.team_id=t.team_id AND b.seeker=t.seeker);
DROP POLICY upgrade_block_scope ON aj_thread;
ALTER TABLE aj_card ENABLE ROW LEVEL SECURITY;
ALTER TABLE aj_card FORCE ROW LEVEL SECURITY;
ALTER TABLE aj_block ENABLE ROW LEVEL SECURITY;
ALTER TABLE aj_block FORCE ROW LEVEL SECURITY;
ALTER TABLE aj_meter ENABLE ROW LEVEL SECURITY;
ALTER TABLE aj_meter FORCE ROW LEVEL SECURITY;
REVOKE ALL ON aj_card,aj_block,aj_meter FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON aj_card TO anti_jobster_member;
GRANT SELECT,INSERT,DELETE ON aj_block TO anti_jobster_member;
GRANT SELECT,INSERT ON aj_meter TO anti_jobster_member;

CREATE POLICY manage_block ON aj_block TO anti_jobster_member
 USING(seeker=aj_actor()) WITH CHECK(seeker=aj_actor());
CREATE POLICY team_block ON aj_block FOR SELECT TO anti_jobster_member
 USING(EXISTS(SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=aj_block.team_id));
CREATE POLICY read_meter ON aj_meter FOR SELECT TO anti_jobster_member
 USING(actor=aj_actor() OR EXISTS(SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=aj_meter.team_id));
CREATE POLICY record_meter ON aj_meter FOR INSERT TO anti_jobster_member
 WITH CHECK(actor=aj_actor() AND EXISTS(SELECT FROM aj_member m WHERE m.user_id=aj_actor() AND m.team_id=aj_meter.team_id));

CREATE POLICY own_card ON aj_card TO anti_jobster_member
 USING(user_id=aj_actor()) WITH CHECK(user_id=aj_actor());
-- The function only reports whether an account is *excluded* from a particular team's discovery pool.
CREATE FUNCTION aj_staff(team uuid,identity_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM public.aj_member m WHERE m.team_id=team AND m.user_id=identity_key)
$$;
REVOKE ALL ON FUNCTION aj_staff(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aj_staff(uuid,text) TO anti_jobster_member;
CREATE POLICY discover ON aj_card FOR SELECT TO anti_jobster_member
 USING(enabled AND user_id<>aj_actor() AND EXISTS(
 SELECT FROM aj_opening j JOIN aj_member m ON m.team_id=j.team_id
 WHERE j.id=nullif(current_setting('app.opening_id',true),'') AND j.status='published'
 AND m.user_id=aj_actor() AND (m.role='owner' OR j.assignee=m.id)
 AND NOT aj_staff(j.team_id,aj_card.user_id)
 AND NOT EXISTS(SELECT FROM aj_block b WHERE b.seeker=aj_card.user_id AND b.team_id=j.team_id)));
CREATE POLICY invite_candidate ON aj_thread FOR INSERT TO anti_jobster_member
 WITH CHECK(introduced_by=aj_actor() AND pending AND seeker<>aj_actor()
   AND job_id=nullif(current_setting('app.opening_id',true),'')
   AND EXISTS(SELECT FROM aj_card c WHERE c.user_id=aj_thread.seeker AND c.enabled AND c.alias=aj_thread.alias));
CREATE POLICY check_block ON aj_thread AS RESTRICTIVE FOR INSERT TO anti_jobster_member
 WITH CHECK(NOT EXISTS(SELECT FROM aj_block b WHERE b.team_id=aj_thread.team_id AND b.seeker=aj_thread.seeker)
 AND (seeker<>aj_actor() OR introduced_by IS NULL));
CREATE POLICY limit_replies ON aj_message AS RESTRICTIVE FOR INSERT TO anti_jobster_member
 WITH CHECK((NOT application OR side='seeker') AND EXISTS (
 SELECT FROM aj_thread t WHERE t.id=aj_message.thread_id AND
 (NOT t.pending OR side='seeker' OR (t.intro_request=aj_message.request_id AND t.introduced_by=aj_actor()))
 AND NOT EXISTS(SELECT FROM aj_block b WHERE b.team_id=t.team_id AND b.seeker=t.seeker)));
-- Copy only the allow/deny constraints needed by the server, never the rest
-- of a profile. No choices, saves, applications or history feed this table.
CREATE FUNCTION aj_sync_constraints() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='Seeker' THEN
   UPDATE public.aj_card SET filters=coalesce(NEW.preferences,'{}'::jsonb) WHERE user_id=NEW."userId" AND enabled;
 ELSE
   UPDATE public.aj_card SET prefs=jsonb_strip_nulls(jsonb_build_object('locations',NEW.preferences->'locations',
    'modes',NEW.preferences->'modes','types',NEW.preferences->'types')) WHERE user_id=NEW."userId" AND enabled;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aj_sync_filters AFTER INSERT OR UPDATE OF preferences ON "Seeker" FOR EACH ROW EXECUTE FUNCTION aj_sync_constraints();
CREATE TRIGGER aj_sync_setup AFTER INSERT OR UPDATE OF preferences ON "SeekerSetup" FOR EACH ROW EXECUTE FUNCTION aj_sync_constraints();
COMMIT;
