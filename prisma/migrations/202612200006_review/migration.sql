BEGIN;
ALTER TABLE aj_team ADD COLUMN verified boolean NOT NULL DEFAULT false,
  ADD COLUMN brand_version integer NOT NULL DEFAULT 0;
CREATE FUNCTION aj_review_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(aj_actor()=nullif(current_setting('app.reviewer',true),''),false)
$$;
CREATE POLICY review_admin_team ON aj_team FOR SELECT TO anti_jobster_member USING(aj_review_admin());
CREATE POLICY review_admin_decision ON aj_team FOR UPDATE TO anti_jobster_member
 USING(aj_review_admin()) WITH CHECK(aj_review_admin());
GRANT UPDATE(verified) ON aj_team TO anti_jobster_member;

CREATE TABLE aj_review_event(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 team_id uuid NOT NULL REFERENCES aj_team(id), brand_version int NOT NULL,
 actor varchar(128) NOT NULL, action text NOT NULL CHECK(action IN ('request','approve','reject','revoke','changed')),
 company varchar(90) NOT NULL, website varchar(240) NOT NULL, note varchar(1800) NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX aj_review_order ON aj_review_event(team_id,id DESC);
ALTER TABLE aj_review_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE aj_review_event FORCE ROW LEVEL SECURITY;
REVOKE ALL ON aj_review_event FROM PUBLIC;
GRANT SELECT, INSERT ON aj_review_event TO anti_jobster_member;
CREATE POLICY review_read ON aj_review_event FOR SELECT TO anti_jobster_member
 USING(aj_review_admin() OR EXISTS(SELECT FROM aj_team c WHERE c.id=team_id AND c.owner_id=aj_actor()));
CREATE POLICY review_write ON aj_review_event FOR INSERT TO anti_jobster_member
 WITH CHECK(actor=aj_actor() AND (aj_review_admin() OR (action IN ('request','changed')
  AND EXISTS(SELECT FROM aj_team c WHERE c.id=team_id AND c.owner_id=aj_actor()))));

CREATE FUNCTION aj_protect_badge() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   NEW.verified:=false;
   NEW.brand_version:=0;
   RETURN NEW;
 END IF;
 IF NEW.verified IS DISTINCT FROM OLD.verified AND NOT public.aj_review_admin() THEN
    RAISE EXCEPTION 'Reviewer required' USING ERRCODE='42501';
 END IF;
 IF (NEW.name,NEW.website) IS DISTINCT FROM (OLD.name,OLD.website) THEN
    NEW.verified:=false;
    NEW.brand_version:=OLD.brand_version+1;
    INSERT INTO public.aj_review_event(team_id,brand_version,actor,action,company,website,note)
     VALUES(OLD.id,NEW.brand_version,public.aj_actor(),'changed',NEW.name,NEW.website,'Company name or website changed. Submit a new request.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aj_protect_badge BEFORE INSERT OR UPDATE ON aj_team FOR EACH ROW EXECUTE FUNCTION aj_protect_badge();
COMMIT;
