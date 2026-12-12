# Lagerklar Supabase-opsætning

Denne guide aktiverer login, husstande og cloud-synkronisering.

## 1. Opret projekt

1. Gå til https://supabase.com/dashboard og opret en konto/projekt.
2. Vent på, at databasen er klar.
3. Åbn **SQL Editor** og kør indholdet af `setup.sql`.

## 2. Hent appoplysninger

Åbn **Project Settings → API** og find:

- **Project URL**
- **anon public** nøgle

Brug aldrig `service_role` nøglen i Lagerklar.

## 3. Aktiver e-mail-login

I Supabase åbnes:

- **Authentication → Providers → Email**
- Slå e-mail-login til
- Bekræft **Confirm email** afhængigt af hvordan appen skal bruges

Magic-link er den anbefalede metode.

## 4. Indsæt oplysninger i Lagerklar

På appens **Sky**-side indtastes URL og anon-nøgle. Derefter indtastes en e-mailadresse, og der sendes en loginlink.

## 5. Familieadgang

Når den første bruger logger ind, oprettes automatisk en husstand. Appens **Sky**-side viser husstandens invitationkode. Familimedlemmer logger ind og indtaster koden for at tilslutte sig samme lager.

## Sikkerhed

SQL-skemaet bruger Row Level Security. Kun medlemmer af samme husstand kan læse eller redigere husstandens varer, lokationer og indkøbsliste.
