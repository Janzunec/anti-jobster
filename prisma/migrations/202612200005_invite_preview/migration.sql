BEGIN;
-- Only authenticated holders of the 256-bit invitation can preview the team.
-- This setting is scoped to the current transaction, just like app.user_id.
CREATE POLICY preview_invite ON aj_invite FOR SELECT TO anti_jobster_member
  USING (aj_actor() IS NOT NULL AND digest=nullif(current_setting('app.invite_digest',true),'')
    AND expires>now());
CREATE POLICY preview_team ON aj_team FOR SELECT TO anti_jobster_member
  USING (EXISTS (SELECT FROM aj_invite i WHERE i.team_id=aj_team.id AND i.expires>now()
    AND i.digest=nullif(current_setting('app.invite_digest',true),'')));
COMMIT;
