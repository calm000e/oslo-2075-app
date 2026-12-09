# Oslo 2075: innbyggerprofiler

Karakterark til kampanjen Oslo 2075: lag karakterer, gå opp i nivå, hold styr på utstyr, penger og Jante-score.

- Ren HTML, CSS og JavaScript, uten byggesteg. Kjør lokalt med `python3 -m http.server` og åpne http://localhost:8000.
- Profilene lagres i nettleseren (localStorage). De kan eksporteres som JSON og deles som lenke.
- `js/vault-data.js` er generert fra kampanjens vault (bakgrunner, origin-feats, Oslo-underklasser, utstyr). Ikke rediger den for hånd.
- `js/rules.js` har klasser og arter fra SRD 5.2 og Jante-reglene.
- `js/calc.js` har utregningene som arket og spilleder-delen deler.
- `js/gm.js` er spilleder-delen (`#/kampanjer` og `#/kampanje/<id>`): kampanjer med invitasjonskode, mannskapsoversikt, avvik med grunn, «Avslutt økta» og «+1 avvik til alle» for hele mannskapet, og hemmelige notater. Notatene ligger bare i databasen (`gm_notes`).
- Database: kjør `supabase/schema.sql` , så `supabase/002_gm.sql` og så `supabase/003_grants.sql` i Supabase → SQL Editor. Begge kan kjøres flere ganger.

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
