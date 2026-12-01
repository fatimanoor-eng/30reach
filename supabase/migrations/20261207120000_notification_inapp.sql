-- Settings → Notifications (1 Dec 2026): in-app on / off per type, per person. Email stays on the shelf (N4).
--
-- notification_settings  gains one inapp_<type> column per notification type. All on by default, so nothing
--                        changes for anyone until they switch a type off. No row = everything on.
-- notifications_respect_settings
--                        BEFORE INSERT on notifications: a type the recipient switched off is never created
--                        (returns null, so the row is skipped). One place for every writer: the comment and
--                        send_card triggers (N2 / N3) and the server functions (pull-finish, credits).
--                        A mention switched off isn't turned into a reply / comment notice instead: the
--                        comment triggers already leave mentioned people out of those.

alter table public.notification_settings
  add column inapp_mention boolean not null default true,
  add column inapp_comment boolean not null default true,
  add column inapp_reply boolean not null default true,
  add column inapp_card_sent boolean not null default true,
  add column inapp_pull_finished boolean not null default true,
  add column inapp_credits_low boolean not null default true;

-- People change only their own row (the existing "own: create" / "own: change" policies).
grant insert (inapp_mention, inapp_comment, inapp_reply, inapp_card_sent, inapp_pull_finished,
  inapp_credits_low) on public.notification_settings to authenticated;
grant update (inapp_mention, inapp_comment, inapp_reply, inapp_card_sent, inapp_pull_finished,
  inapp_credits_low) on public.notification_settings to authenticated;

-- security definer: reads the recipient's settings whoever inserts (triggers run as their owner anyway).
create function public.notifications_respect_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.notification_settings;
begin
  select * into s from public.notification_settings where user_id = new.recipient_id;
  if not found then
    return new;
  end if;
  if (new.type = 'mention' and not s.inapp_mention)
     or (new.type = 'comment' and not s.inapp_comment)
     or (new.type = 'reply' and not s.inapp_reply)
     or (new.type = 'card_sent' and not s.inapp_card_sent)
     or (new.type = 'pull_finished' and not s.inapp_pull_finished)
     or (new.type = 'credits_low' and not s.inapp_credits_low) then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function public.notifications_respect_settings() from public, anon, authenticated;

create trigger notifications_respect_settings
  before insert on public.notifications
  for each row execute function public.notifications_respect_settings();
