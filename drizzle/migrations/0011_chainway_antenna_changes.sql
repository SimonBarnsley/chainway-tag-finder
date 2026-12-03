alter table public.rfid_scans
  add column chainway_reader_id uuid,
  add column chainway_antenna_port integer,
  add column chainway_read_at timestamptz;
--> statement-breakpoint

create function public.record_chainway_antenna_changes(
  p_company_slug text,
  p_reader_id uuid,
  p_device_name text,
  p_reads jsonb
)
returns text[]
language sql
set search_path = ''
as $$
  with recorded as (
    insert into public.rfid_scans as previous
      (company_slug, epc, device_name, location, rssi, scan_count, last_seen,
       chainway_reader_id, chainway_antenna_port, chainway_read_at)
    select p_company_slug, candidate.epc, p_device_name, candidate.location, candidate.rssi,
           1, statement_timestamp(), p_reader_id, candidate.antenna_port, statement_timestamp()
    from jsonb_to_recordset(p_reads) as candidate(
      epc text, location text, rssi numeric, antenna_port integer
    )
    where candidate.antenna_port between 1 and 4
    order by candidate.epc
    on conflict (company_slug, epc) do update
    set device_name = excluded.device_name,
        location = excluded.location,
        rssi = excluded.rssi,
        scan_count = excluded.scan_count,
        last_seen = excluded.last_seen,
        chainway_reader_id = excluded.chainway_reader_id,
        chainway_antenna_port = excluded.chainway_antenna_port,
        chainway_read_at = excluded.chainway_read_at
    where (previous.handheld_hold_until is null or previous.handheld_hold_until <= statement_timestamp())
      and (previous.chainway_reader_id is distinct from excluded.chainway_reader_id
       or previous.chainway_antenna_port is distinct from excluded.chainway_antenna_port
       or previous.last_seen is distinct from previous.chainway_read_at
       or previous.location is distinct from excluded.location)
    returning previous.epc
  )
  select coalesce(array_agg(epc), array[]::text[]) from recorded;
$$;
--> statement-breakpoint

revoke execute on function public.record_chainway_antenna_changes(text, uuid, text, jsonb)
  from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.record_chainway_antenna_changes(text, uuid, text, jsonb)
  to service_role;
