# Forrådskammer Supabase-opsætning

Denne guide aktiverer login, husstande og cloud-synkronisering.

## 1. Opret projekt

1. Gå til https://supabase.com/dashboard og opret en konto/projekt.
2. Vent på, at databasen er klar.
3. Åbn **SQL Editor** og kør indholdet af `setup.sql`.

Hvis projektet allerede er sat op, skal `setup.sql` køres igen for at oprette tabellen til prepper-indstillinger, tildele de nødvendige databaseadgange, forhindre direkte sletning af synkroniserede varer og aktivere Realtime. Scriptet kan køres igen uden at oprette dublerede policies.

## 2. Hent appoplysninger

Åbn **Project Settings → API** og find:

- **Project URL**
- **anon public** nøgle

Brug aldrig `service_role` nøglen i Forrådskammer.

## 3. Aktiver e-mail-login

I Supabase åbnes:

- **Authentication → Providers → Email**
- Slå e-mail-login til
- Bekræft **Confirm email** afhængigt af hvordan appen skal bruges

Magic-link er den anbefalede metode.

## 4. Indsæt oplysninger i Forrådskammer

På appen **Forrådskammer** under **Sky og familie** indtastes URL og anon-nøgle. Derefter indtastes en e-mailadresse, og der sendes en loginlink.

## 5. Familieadgang

Når den første bruger logger ind, oprettes automatisk en husstand. Appens **Sky**-side viser husstandens invitationkode. Familimedlemmer logger ind og indtaster koden for at tilslutte sig samme lager.

Lager, lokationer, indkøbsliste og prepper-indstillinger synkroniseres mellem enheder, der er logget ind på samme husstand. Temaindstillingen er fortsat lokal for den enkelte enhed.

Lokale ændringer bevares, mens enheden er offline, og synkroniseringen prøves igen, når netværket kommer tilbage. Hvis to enheder ændrer forskellige felter på samme vare samtidigt, flettes ændringerne. Hvis begge ændrer det samme felt, vinder den lokale enheds værdi. Vent på status **Synkroniseret**, før du regner med, at de seneste ændringer er kommet online.

## Sikkerhed

SQL-skemaet bruger Row Level Security. Kun medlemmer af samme husstand kan læse eller redigere dens data. Tilslutning til en husstand sker via invitationsfunktionen, så brugere ikke kan tilføje sig selv direkte til en husstand uden en gyldig kode.
