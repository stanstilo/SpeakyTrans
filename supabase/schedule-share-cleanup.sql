select cron.unschedule(jobid)
from cron.job
where jobname = 'speakytrans-expired-share-cleanup';

select cron.schedule(
  'speakytrans-expired-share-cleanup',
  '*/60 * * * *',
  $cron$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'speakytrans_cleanup_url'
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'speakytrans_cleanup_anon_key'
        ),
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'speakytrans_cleanup_secret'
        )
      ),
      body := jsonb_build_object('source', 'scheduled-cleanup')
    );
  $cron$
);
