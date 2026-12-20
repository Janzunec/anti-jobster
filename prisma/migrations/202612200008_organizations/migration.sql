BEGIN;
ALTER TABLE aj_team ADD COLUMN clerk_org_id varchar(128) UNIQUE;
ALTER TABLE aj_member ADD COLUMN clerk_membership_id varchar(128) UNIQUE;
CREATE POLICY clerk_backfill ON aj_team FOR ALL TO CURRENT_USER USING (true) WITH CHECK(true);
-- Runtime bindings may be established once, during creation or after locked
-- single-use acceptance. An existing binding cannot be swapped or adopted.
GRANT UPDATE(clerk_org_id) ON aj_team TO anti_jobster_member;
GRANT UPDATE(clerk_membership_id) ON aj_member TO anti_jobster_member;
CREATE POLICY link_membership ON aj_member FOR UPDATE TO anti_jobster_member
 USING(user_id=aj_actor() AND clerk_membership_id IS NULL) WITH CHECK(user_id=aj_actor());
CREATE FUNCTION aj_immutable_org() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF OLD.clerk_org_id IS NOT NULL AND NEW.clerk_org_id IS DISTINCT FROM OLD.clerk_org_id THEN
  RAISE EXCEPTION 'Immutable organization' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aj_immutable_org BEFORE UPDATE OF clerk_org_id ON aj_team FOR EACH ROW EXECUTE FUNCTION aj_immutable_org();
COMMIT;
