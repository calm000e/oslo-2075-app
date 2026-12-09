# Oslo 2075: innbyggerprofiler

Karakterark til kampanjen Oslo 2075: lag karakterer, gå opp i nivå, hold styr på utstyr, penger og Jante-score.

- Ren HTML, CSS og JavaScript, uten byggesteg. Kjør lokalt med `python3 -m http.server` og åpne http://localhost:8000.
- Profilene lagres i nettleseren (localStorage). De kan eksporteres som JSON og deles som lenke.
- `js/vault-data.js` er generert fra kampanjens vault (bakgrunner, origin-feats, Oslo-underklasser, utstyr). Ikke rediger den for hånd.
- `js/rules.js` har klasser og arter fra SRD 5.2 og Jante-reglene.
- `js/calc.js` har utregningene som arket og spilleder-delen deler.
- `js/gm.js` er spilleder-delen (`#/kampanjer` og `#/kampanje/<id>`): kampanjer med invitasjonskode, mannskapsoversikt, avvik med grunn, «Avslutt økta» og «+1 avvik til alle» for hele mannskapet, og hemmelige notater. Notatene ligger bare i databasen (`gm_notes`).
- Database: kjør `supabase/schema.sql` og så de nummererte filene i rekkefølge (`002_gm.sql`, `003_grants.sql`, `004_handouts.sql`, `005_campaigns.sql`, `006_sessions.sql` …) i Supabase → SQL Editor. Alle kan kjøres flere ganger.
- Økter: «Avslutt økta» (spilleder) gir brev til den som steg, og +1 avvik én gang for hver bot som har ligget ubetalt i over en uke. Spillederen ser tidligere økter på mannskapssiden.
- Dokumenter: spillederen skriver dem på mannskapssiden og deler dem med hele mannskapet eller én spiller. Spillerne finner dem under Kampanjer → Dokumenter. Et låst dokument ligger bare i databasen.

## Tester

Testene ligger i `tests/` og trenger Node.js (ikke Supabase og ikke Postgres). Første gang:

```
cd tests
npm install
npx playwright install chromium
```

Så `npm test` i `tests/`. Det kjører to ting:

- `npm run test:sql`: migrasjonene i `supabase/` mot en ekte Postgres i Node (PGlite), med en liten etterligning av Supabase-auth og uten standard-grants. Sjekker at alle filer kan kjøres to ganger, at alle tabeller har grants til innloggede brukere, og tilgangsreglene.
- `npm run test:e2e`: appen i Chromium med Playwright. supabase-js byttes ut med `tests/fake-supabase.js`, som sender spørringene til den samme Postgres-en, så tilgangsreglene og sanntid testes også. Spilleder og spillere har hver sin nettleserkontekst.

PGlite kjører en nyere Postgres enn Supabase, så hold SQL-en til ting som finnes i Postgres 15.

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
