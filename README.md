# FlightElevate pilot app

Mobile app (Expo SDK 58, React Native) for pilots using FlightElevate on their own or with a
school. It is a second frontend on the same backend as the website
(`https://api.flightelevate.com`); backend rules live in `FlightElevate/Backend/app/PilotApp`.

## Run it

    npm install
    npx expo start

Scan the QR code with the Expo Go app (iOS: Camera app). Sign in with a FlightElevate account.

## Folders

Routes in `src/app` are one line each; everything else lives in a module.

| Folder | What it does |
| --- | --- |
| `src/app/` | Expo Router routes only (tabs, login, modals). |
| `src/config.ts` | Backend and website addresses. |
| `src/modules/core/` | API client (token, error handling), device storage, online/offline. |
| `src/modules/auth/` | Login, secure token, signed-in user, account screen. |
| `src/modules/logbook/` | Logbook list, log a flight, offline queue (entries saved on the phone are sent when back online). |
| `src/modules/aircraft/` | My aircraft (personal profiles, no meters) and the school fleet (read-only). |
| `src/modules/maps/` | Map tab. Behind the same switch as the website (`can_use_map` / `MAP_ALLOWED_USERS`); everyone sees "coming soon" while maps are in testing. |
| `src/modules/billing/` | Free-hours / plan status. Buying plans (Stripe, in-app purchase) comes later. |
| `src/modules/documents/` | My Documents: the pilot's own files, kept only on the phone. Separate from the school Documents on the website. |
| `src/modules/ui/` | Shared components and colors (large touch targets, light/dark). |

## Rules (same as the backend)

- One logbook per pilot across every school. Entries keep their own copy of the aircraft details.
- An entry uses a personal aircraft or a school aircraft, never both, and shows which.
- Personal aircraft have no Hobbs/tach, maintenance or squawks.
- Pilots with no school: free up to 300 logged hours, then a plan is needed to add entries.
  Viewing and existing entries are never blocked.

## Next

- In-app sign-up with an email code
- Native map (MapLibre; needs a development build, not Expo Go)
- Plans: Stripe + in-app purchase
