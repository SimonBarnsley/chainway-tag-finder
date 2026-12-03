ALTER TABLE public.rfid_scans ADD COLUMN IF NOT EXISTS handheld_hold_until timestamptz;

CREATE OR REPLACE FUNCTION public.hold_handheld_location()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE is_service boolean := coalesce(auth.role(), '') = 'service_role';
BEGIN
  IF NEW.location IS DISTINCT FROM OLD.location THEN
    IF is_service THEN
      IF OLD.handheld_hold_until IS NOT NULL AND OLD.handheld_hold_until > now() THEN
        NEW.location := OLD.location;
        NEW.handheld_hold_until := OLD.handheld_hold_until;
      END IF;
    ELSIF auth.uid() IS NOT NULL THEN
      NEW.handheld_hold_until := now() + interval '10 minutes';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hold_handheld_location ON public.rfid_scans;
CREATE TRIGGER hold_handheld_location BEFORE UPDATE ON public.rfid_scans
FOR EACH ROW EXECUTE FUNCTION public.hold_handheld_location();