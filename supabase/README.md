# Forrådskammer Supabase-opsætning

Denne guide aktiverer login, husstande og cloud-synkronisering.

## 1. Opret projekt

1. Gå til https://supabase.com/dashboard og opret en konto/projekt.
2. Vent på, at databasen er klar.
3. Åbn **SQL Editor** og kør indholdet af `setup.sql`.

Hvis projektet allerede er sat op, skal `setup.sql` køres igen for at oprette tabellen til prepper-indstillinger, tildele de nødvendige databaseadgange, forhindre direkte sletning af synkroniserede varer, aktivere Realtime og tilføje oprydning af tomme husstande ved kontosletning. Scriptet kan køres igen uden at oprette dublerede policies.

## 2. Hent appoplysninger

Åbn **Project Settings → API** og find:

- **Project URL**
- **anon/public** eller **publishable** nøgle

Brug aldrig `service_role` nøglen i Forrådskammer eller i browserkode.

## 3. Konfigurer e-mail-login og adgangskoder

I Supabase åbnes:

- **Authentication → Providers → Email**
- Slå e-mail-login til
- Vælg, om **Confirm email** skal være slået til. Hvis det er aktiveret, skal nye brugere bekræfte deres e-mail, før de kan logge ind.
- Under **Authentication → URL Configuration** tilføjes appens produktionsadresse samt `https://gonggongdk.github.io/Lagerklar/?type=recovery` til **Redirect URLs**, så bekræftelses- og nulstillingslinks kan sende brugeren tilbage til appen.

Brugere kan oprette en konto med e-mail og adgangskode, logge ind på flere enheder og nulstille en glemt adgangskode. Eksisterende brugere, der tidligere kun har brugt loginlink, kan vælge **Glemt adgangskode?** for at sætte en adgangskode på deres konto. Login med e-mail-link er fortsat tilgængeligt. Supabase Auth håndterer adgangskoderne; appen gemmer dem ikke.

## 4. Appens forbindelse til Supabase

Appens projekt-URL og publishable-nøgle ligger allerede i `cloud.js`. De er beregnet til browserbrug. Tilføj aldrig `service_role`-nøglen til appen. Under **Sky og familie** kan brugeren oprette konto eller logge ind.

## 5. Konto på flere enheder og familieadgang

Når en bruger opretter en konto eller logger ind første gang, oprettes automatisk en husstand til kontoen. Log ind med samme konto på andre enheder for at hente det samme lager; invitationskoden skal ikke bruges mellem brugerens egne enheder.

Appens **Sky**-side viser husstandens invitationkode. Andre personer opretter deres egne konti og indtaster koden for at tilslutte sig og dele husstandens lager.

Lager, lokationer, indkøbsliste og prepper-indstillinger synkroniseres mellem enheder, der er logget ind på samme husstand. Temaindstillingen er fortsat lokal for den enkelte enhed.

Lokale ændringer bevares, mens enheden er offline, og synkroniseringen prøves igen, når netværket kommer tilbage. Hvis to enheder ændrer forskellige felter på samme vare samtidigt, flettes ændringerne. Hvis begge ændrer det samme felt, vinder den lokale enheds værdi. Vent på status **Synkroniseret**, før du regner med, at de seneste ændringer er kommet online.

## 6. Kontosletning

`setup.sql` opretter den begrænsede databasefunktion, der sletter husstande uden medlemmer. Deploy derefter Edge Function fra projektroden:

```text
supabase login
supabase link --project-ref <projekt-reference>
supabase functions deploy delete-account
```

Projekt-referencen er den første del af projektets Supabase-URL, før `.supabase.co`. Edge Function bruger Supabase' server-side `SUPABASE_SERVICE_ROLE_KEY`; den skal aldrig kopieres til appen eller deles. Produktions-origin `https://gonggongdk.github.io` er altid tilladt. Ved lokal test kan ekstra origins sættes med Edge Function secret `APP_ORIGINS`, adskilt af kommaer. Angiv kun origin uden sti, fx `http://localhost:5500` — ikke `file://` eller `null`.

Når en konto slettes, fjernes dens medlemskab. Husstandens data bevares, hvis andre medlemmer stadig er med; en husstand uden medlemmer og dens data slettes.

## 7. Backup og gendannelse

Fuld JSON-backup indeholder varer, lokationer, indkøbsliste, beredskabsindstillinger og tema, men ikke adgangskoder eller login-sessioner. Gendannelse erstatter data i den aktuelle husstand og kan derfor påvirke alle dens medlemmer. Appen viser en forhåndsvisning og kræver en ekstra bekræftelse.

## Sikkerhed

SQL-skemaet bruger Row Level Security. Kun medlemmer af samme husstand kan læse eller redigere dens data. Tilslutning til en husstand sker via invitationsfunktionen, så brugere ikke kan tilføje sig selv direkte til en husstand uden en gyldig kode.

Appens privatlivsoversigt beskriver data, der gemmes lokalt og synkroniseres via Supabase. Før offentlig launch skal ejeren tilføje kontaktoplysninger og gennemgå en fuld privatlivspolitik for den valgte drift og målgruppe.
