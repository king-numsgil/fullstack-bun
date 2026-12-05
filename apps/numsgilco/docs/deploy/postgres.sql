-- numsgil.co's database on the droplet's Postgres: a role and a database of its own, apart
-- from the Worker's and OpenWebUI's. Run once, as the postgres superuser:
--
--   sudo -u postgres psql -v password='<a long random password>' -f postgres.sql
--
-- (The same password goes into DATABASE_URL in /etc/numsgilco/env.) The app's migrations
-- need no superuser (no extensions): the owner runs them (deploy.sh).

create role numsgilco login password :'password';

-- Text sorts and compares as in dev and tests, whatever the OS locale: the builtin C.UTF-8
-- locale (Postgres 17 and later). On Postgres 16 or older, replace the last line with
--     encoding 'UTF8' lc_collate 'C.UTF-8' lc_ctype 'C.UTF-8' template template0;
create database numsgilco owner numsgilco
    encoding 'UTF8' locale_provider builtin builtin_locale 'C.UTF-8' template template0;

-- Only its owner connects (Postgres lets every role connect to a new database by default).
revoke connect on database numsgilco from public;
